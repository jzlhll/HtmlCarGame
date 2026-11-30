import { compareFreightSources } from './traffic.js';

const EPSILON = 1e-9;
const IN_TRANSIT = 0;
const PURCHASE = 1;
const STOCK = 2;
const SERVICE = 3;
const WAKE = 4;

function samePosition(first, second) {
  return first && second && first.x === second.x && first.y === second.y;
}

function eventsBefore(first, second) {
  return first.step - second.step || first.phase - second.phase || first.order - second.order;
}

function eventQueue(close) {
  const events = [];
  let order = 0;
  return {
    add(step, phase, action) {
      if (!Number.isFinite(step) || step > close) return;
      const event = { step, phase, action, order: order++ };
      let first = 0;
      let last = events.length;
      while (first < last) {
        const middle = (first + last) >>> 1;
        if (eventsBefore(events[middle], event) <= 0) first = middle + 1;
        else last = middle;
      }
      events.splice(first, 0, event);
    },
    nextStep() { return events[0]?.step; },
    run(step) {
      while (events[0]?.step === step) events.shift().action(step);
    }
  };
}

function workWindow(row, building, snapshot) {
  const { member } = row;
  const { city, clock, rules } = snapshot;
  const begin = clock.start + rules.workStart[building.type];
  const end = clock.start + rules.workEnd[building.type];
  const shift = member.shift;
  if (shift?.day === clock.day && member.jobId === building.id && shift.status !== 'planned') {
    if (shift.status === 'complete') return null;
    const arrival = shift.status === 'atWork' ? shift.arrivedStep : snapshot.tripArrival(member);
    return arrival < shift.end ? { building, begin: shift.begin, end: shift.end, arrival, credited: shift.credited } : null;
  }
  const commute = row.plans.get(building.id);
  if (!commute) return null;
  const arrival = commute.transit?.arriveStep ?? city.step + commute.duration;
  return arrival < end ? { building, begin, end, arrival, credited: 0 } : null;
}

function schedules(rows, assignments, snapshot) {
  const byMember = new Map();
  const byWorkplace = new Map();
  for (const row of rows) {
    const building = assignments.get(row.member);
    if (!building) continue;
    const work = workWindow(row, building, snapshot);
    if (!work) continue;
    byMember.set(row.member.id, work);
    if (!byWorkplace.has(building.id)) byWorkplace.set(building.id, []);
    byWorkplace.get(building.id).push(work);
  }
  return { byMember, byWorkplace };
}

function workPeriods(shifts, now, supplied) {
  if (!shifts.length || supplied <= 0) return [];
  const changes = new Map();
  for (const shift of shifts) {
    const begin = Math.max(now, shift.begin, shift.arrival);
    if (begin >= shift.end) continue;
    changes.set(begin, (changes.get(begin) ?? 0) + 1);
    changes.set(shift.end, (changes.get(shift.end) ?? 0) - 1);
  }
  const points = [...changes.keys()].sort((a, b) => a - b);
  const periods = [];
  let workers = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    workers += changes.get(start);
    if (workers > 0) periods.push({ start, end: points[index + 1], rate: workers * supplied });
  }
  return periods;
}

function accruedWork(factory, step) {
  let progress = factory.progress;
  for (const period of factory.periods) {
    const first = Math.max(factory.settled, period.start);
    const last = Math.min(step, period.end);
    if (last > first) progress += (last - first) * period.rate;
  }
  return progress;
}

function nextProduct(factory, threshold) {
  let remaining = threshold - factory.progress;
  for (const period of factory.periods) {
    const start = Math.max(factory.settled, period.start);
    if (start >= period.end) continue;
    const work = (period.end - start) * period.rate;
    if (work + EPSILON >= remaining) return start + Math.max(1, Math.ceil((remaining - EPSILON) / period.rate));
    remaining -= work;
  }
  return Infinity;
}

function availablePosition(member, home, snapshot) {
  if (!member.trip) return { position: member.position ?? home, ready: snapshot.city.step };
  if (!['home', 'park'].includes(member.trip.kind)) return null;
  const arrival = snapshot.tripArrival(member);
  if (!Number.isFinite(arrival)) return null;
  if (member.trip.kind === 'home') return { position: home, ready: arrival };
  return { position: home, ready: arrival + snapshot.walk(member.trip.target, home) };
}

function purchaseOptions(family, home, byMember, snapshot) {
  const options = [];
  for (const member of family.members) {
    if (member.age < 18) continue;
    const shift = byMember.get(member.id);
    if (!shift || shift.end <= snapshot.now) {
      const free = availablePosition(member, home, snapshot);
      if (free) options.push(free);
      continue;
    }
    const { building, end, arrival } = shift;
    if (building.type === 'commercial') {
      options.push({ position: building.roadCell, ready: arrival, until: end, ownStore: building.id });
    }
    options.push({ position: home, ready: end + snapshot.walk(building.roadCell, home) });
  }
  return options;
}

function bestCheckout(customer, stores, step, snapshot) {
  let best = null;
  for (const option of customer.options) {
    if (option.ready > step || option.until <= step) continue;
    for (const store of stores) {
      if (option.ownStore && option.ownStore !== store.building.id) continue;
      const distance = snapshot.walk(option.position, store.building.roadCell);
      const arrival = step + distance;
      if (arrival > snapshot.close) continue;
      if (!best || arrival < best.arrival || arrival === best.arrival &&
        String(store.building.id).localeCompare(String(best.store.building.id)) < 0) {
        best = { store, arrival };
      }
    }
  }
  return best;
}

function marketSnapshot(city, households, workplaces, access) {
  const { clock, rules, building, water, walkingSteps, freightTravel, routeSteps } = access;
  const now = city.step;
  const storeIds = new Set(workplaces.filter(place => place.type === 'commercial').map(place => place.id));
  const factoryIds = new Set(workplaces.filter(place => place.type === 'industrial').map(place => place.id));
  const trucks = city.simulation.trucks.filter(truck => factoryIds.has(truck.factoryId) || storeIds.has(truck.trip?.targetId) ||
    truck.shipment?.orderId === null);
  const passengers = new Map((city.transit?.passengers ?? []).map(passenger => [passenger.memberId, passenger]));
  const walkDistances = new Map();
  const travelTimes = new Map();
  function distance(cache, from, to, measure) {
    if (!from || !to) return Infinity;
    const signature = `${from.x},${from.y}/${to.x},${to.y}`;
    if (!cache.has(signature)) cache.set(signature, measure(from, to));
    return cache.get(signature);
  }
  const walk = (from, to) => distance(walkDistances, from, to, walkingSteps);
  const freight = (from, to) => from && to ? distance(travelTimes, from, to, freightTravel) : { route: null, steps: Infinity };
  function tripArrival(owner) {
    const { trip } = owner;
    if (!trip) return Infinity;
    if (trip.mode === 'transit') {
      const planned = passengers.get(owner.id)?.plan?.arriveStep;
      return Number.isFinite(planned) && planned >= now ? planned : Infinity;
    }
    if (trip.waiting || trip.route.length === 0) return Infinity;
    const remaining = trip.route.slice(trip.index);
    if (!remaining.every(point => city.roads[`${point.x},${point.y}`])) return Infinity;
    const movetime = trip.mode === 'walk' ? (remaining.length - 1) * 2 : routeSteps(remaining);
    return now + Math.max(1, movetime + Math.max(0, trip.nextMoveStep - now - (trip.mode === 'walk' ? 2 : 1)));
  }
  return {
    city, clock, rules, now, building, walk, freight, tripArrival,
    open: clock.start + rules.open, shopTime: clock.start + rules.shopping, close: clock.start + rules.close,
    stores: workplaces.filter(place => storeIds.has(place.id)),
    factories: workplaces.filter(place => factoryIds.has(place.id)).map(place => ({
      building: place, supplied: water(place), initial: place.stock, progress: place.progress
    })),
    orders: city.simulation.orders.filter(order => storeIds.has(order.storeId)),
    trucks: trucks.map(truck => ({ truck, arrival: tripArrival(truck) })),
    households: households.filter(family => family.boughtDay !== clock.day && !family.trip)
      .map(family => ({ family, home: building(family.buildingId)?.roadCell }))
      .sort((a, b) => b.family.failedDays - a.family.failedDays || (a.family.waitSince ?? now) - (b.family.waitSince ?? now) ||
        a.family.id - b.family.id)
  };
}

function scoreMarket(snapshot, rows, assignments) {
  const { now, open, shopTime, close, rules } = snapshot;
  if (now > close || !snapshot.stores.length || !snapshot.households.length) return 0;
  const { byMember, byWorkplace } = schedules(rows, assignments, snapshot);
  const queue = eventQueue(close);
  const stores = new Map();
  const factories = new Map();
  const idle = new Set();
  const orders = [];
  const orderById = new Map();
  const storesToRestock = new Set();
  let nextOrder = snapshot.city.simulation.nextOrderId;
  let sold = 0;
  const customers = snapshot.households.map(({ family, home }) => ({
    family, options: purchaseOptions(family, home, byMember, snapshot), pending: true, purchase: null
  }));

  function accrue(factory, step) {
    // 满仓时暂停累计，空出的货位从下一步起恢复生产。
    if (factory.stock < rules.factoryCapacity) factory.progress = accruedWork(factory, step);
    factory.settled = step;
  }

  function scheduleProduct(factory) {
    factory.scheduled = null;
    if (factory.stock >= rules.factoryCapacity) return;
    const step = nextProduct(factory, rules.workPerGood);
    const product = { step };
    factory.scheduled = product;
    queue.add(step, STOCK, (time) => {
      if (factory.scheduled !== product) return;
      accrue(factory, time);
      factory.progress = Math.max(0, factory.progress - rules.workPerGood);
      factory.stock += 1;
      scheduleProduct(factory);
    });
  }

  function changeStock(factory, amount, step, arrival = false) {
    const filledAtArrival = arrival && factory.stock < rules.factoryCapacity && factory.stock + amount >= rules.factoryCapacity;
    if (amount < 0 || filledAtArrival) accrue(factory, filledAtArrival ? step - 1 : step);
    factory.stock += amount;
    if (filledAtArrival) factory.settled = step;
    scheduleProduct(factory);
  }

  function completePurchase(customer, store) {
    customer.pending = false;
    if (customer.purchase) {
      store.held -= 1;
      customer.purchase = null;
    }
    store.stock -= 1;
    store.service -= 1;
    sold += 1;
    storesToRestock.add(store);
  }

  function reservePurchase(customer, store, arrival, step) {
    if (arrival <= step) {
      completePurchase(customer, store);
    } else {
      store.held += 1;
      customer.purchase = store;
      queue.add(arrival, PURCHASE, () => completePurchase(customer, store));
    }
  }

  function newOrders(step) {
    if (step < open) return;
    for (const store of storesToRestock) {
      const quantity = rules.shelfTarget - store.stock - store.outstanding;
      if (quantity <= 0) continue;
      const order = { id: nextOrder++, store, remaining: quantity, reserved: 0 };
      store.outstanding += quantity;
      orders.push(order);
      orderById.set(order.id, order);
    }
    storesToRestock.clear();
  }

  function returnToFactory(vehicle, step, unload) {
    const factory = factories.get(vehicle.factoryId);
    if (!factory) return;
    if (!unload && samePosition(vehicle.position, factory.building.roadCell)) {
      idle.add(vehicle);
      return;
    }
    const { steps: time } = snapshot.freight(vehicle.position, factory.building.roadCell);
    if (!Number.isFinite(time)) return;
    idle.delete(vehicle);
    queue.add(step + Math.max(1, time), IN_TRANSIT, (at) => finishReturn(vehicle, factory, unload, at));
  }

  function finishReturn(vehicle, factory, unload, step) {
    if (!factory) return;
    vehicle.position = factory.building.roadCell;
    if (unload && vehicle.quantity && factory.stock + vehicle.quantity <= rules.factoryCapacity) {
      changeStock(factory, vehicle.quantity, step, true);
      vehicle.quantity = 0;
    }
    idle.add(vehicle);
  }

  function deliver(vehicle, order, amount, step) {
    if (!order) return;
    const { store } = order;
    order.remaining -= amount;
    order.reserved -= amount;
    store.outstanding -= amount;
    store.inbound -= amount;
    store.stock += amount;
    vehicle.quantity -= amount;
    vehicle.position = store.building.roadCell;
    if (vehicle.quantity) idle.add(vehicle);
    else returnToFactory(vehicle, step, false);
  }

  function bestShipment(order) {
    let best = null;
    for (const vehicle of idle) {
      const factory = factories.get(vehicle.factoryId);
      if (!vehicle.quantity && (!factory?.stock || !samePosition(vehicle.position, factory.building.roadCell))) continue;
      const { route, steps } = snapshot.freight(vehicle.position, order.store.building.roadCell);
      if (!route || !Number.isFinite(steps)) continue;
      const candidate = { vehicle, factory, steps, loaded: vehicle.quantity > 0, index: vehicle.order };
      if (!best || compareFreightSources(candidate, best) < 0) best = candidate;
    }
    return best;
  }

  function dispatch(step) {
    for (const order of orders) {
      while (order.remaining > order.reserved && idle.size) {
        const shipment = bestShipment(order);
        if (!shipment) break;
        const { vehicle, factory, steps } = shipment;
        const remainingSpace = rules.shelfCapacity - order.store.stock - order.store.inbound;
        const amount = Math.min(order.remaining - order.reserved, vehicle.quantity || factory.stock, rules.truckCapacity, remainingSpace);
        if (amount <= 0) break;
        if (!vehicle.quantity) {
          changeStock(factory, -amount, step);
          vehicle.quantity = amount;
        }
        order.reserved += amount;
        order.store.inbound += amount;
        idle.delete(vehicle);
        // 可达的旧单即使来不及闭店，发车后也会占用这辆车。
        queue.add(step + Math.max(1, steps), IN_TRANSIT, (at) => deliver(vehicle, order, amount, at));
      }
    }
    for (const vehicle of idle) {
      const factory = factories.get(vehicle.factoryId);
      if (vehicle.quantity && factory && factory.stock + vehicle.quantity <= rules.factoryCapacity) {
        returnToFactory(vehicle, step, true);
      }
    }
  }

  for (const building of snapshot.stores) {
    const store = {
      building, stock: building.stock, held: 0, outstanding: 0, inbound: 0,
      service: Math.max(0, building.serviceLimit - building.serviceUsed)
    };
    stores.set(building.id, store);
    storesToRestock.add(store);
    for (const shift of byWorkplace.get(building.id) ?? []) {
      const from = Math.max(now, shift.begin, shift.arrival);
      const remaining = rules.workPerGood - (shift.credited % rules.workPerGood);
      for (let at = from + remaining; at <= shift.end; at += rules.workPerGood) {
        queue.add(at, SERVICE, () => { store.service += 1; });
      }
    }
  }
  for (const plant of snapshot.factories) {
    const factory = {
      building: plant.building, stock: plant.initial, progress: plant.progress, settled: now,
      periods: workPeriods(byWorkplace.get(plant.building.id) ?? [], now, plant.supplied), scheduled: null
    };
    factories.set(plant.building.id, factory);
    scheduleProduct(factory);
  }
  for (const saved of snapshot.orders) {
    const store = stores.get(saved.storeId);
    const order = { id: saved.id, store, remaining: saved.remaining, reserved: saved.reserved };
    store.outstanding += order.remaining;
    store.inbound += order.reserved;
    orderById.set(order.id, order);
    orders.push(order);
  }
  orders.sort((a, b) => a.id - b.id);
  for (const [index, { truck, arrival }] of snapshot.trucks.entries()) {
    const vehicle = { order: index, factoryId: truck.factoryId, position: truck.position, quantity: truck.shipment?.quantity ?? 0 };
    if (!truck.trip) idle.add(vehicle);
    else if (truck.trip.kind === 'delivery') {
      const order = orderById.get(truck.shipment?.orderId);
      if (order) queue.add(arrival, IN_TRANSIT, (at) => deliver(vehicle, order, truck.shipment.deliveryQuantity, at));
    } else {
      queue.add(arrival, IN_TRANSIT, (at) => finishReturn(vehicle, factories.get(truck.factoryId), truck.trip.kind === 'unload', at));
    }
  }
  const wakeups = new Set([now, Math.max(now, open), Math.max(now, shopTime)]);
  for (const customer of customers) {
    const { family } = customer;
    for (const option of customer.options) {
      if (option.ready > shopTime && option.ready > now && option.ready <= close) wakeups.add(option.ready);
    }
    const store = stores.get(family.shopId);
    const shopper = family.members.find(member => member.id === family.shopperId);
    const arrival = shopper ? snapshot.tripArrival(shopper) : Infinity;
    if (store && arrival <= close) reservePurchase(customer, store, arrival, now);
  }
  for (const step of wakeups) queue.add(step, WAKE, () => {});

  while (queue.nextStep() !== undefined && sold < customers.length) {
    const step = queue.nextStep();
    queue.run(step);
    if (step >= shopTime && step < close) {
      const available = [];
      for (const store of stores.values()) {
        if (store.stock > store.held && store.service > store.held) available.push(store);
      }
      if (available.length) {
        for (const customer of customers) {
          if (!customer.pending || customer.purchase) continue;
          const checkout = bestCheckout(customer, available, step, snapshot);
          if (!checkout) continue;
          const { store, arrival } = checkout;
          reservePurchase(customer, store, arrival, step);
          if (store.stock <= store.held || store.service <= store.held) available.splice(available.indexOf(store), 1);
          if (!available.length) break;
        }
      }
    }
    newOrders(step);
    dispatch(step);
  }
  return sold;
}

export function createStaffingForecast(city, households, workplaces, access) {
  const snapshot = marketSnapshot(city, households, workplaces, access);
  return (rows, assignments) => scoreMarket(snapshot, rows, assignments);
}
