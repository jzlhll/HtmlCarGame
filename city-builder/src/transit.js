import { cellKey, isMapCell } from './terrain.js';
import { getRoadDistance, getRoadRoute } from './world-networks.js';
import { recordTransaction } from './world.js';
import { getVehicleTravel, getVehicleTravelSteps, lineMaintenance, markLineChange, recordLineTraffic, registerLineTraffic } from './traffic.js';

const HOUR = 120;
const DAY = HOUR * 24;
const START = HOUR * 6;
const END = HOUR * 20;
const INTERVAL = 40;
const DWELL = 2;
const CAPACITY = 8;
const LINE_PRICE = 800;
const STOP_PRICE = 100;
const DAILY_MAINTENANCE = 10;
const routeCaches = new WeakMap();
const scheduleCaches = new WeakMap();

function sameCell(left, right) {
  return left?.x === right?.x && left?.y === right?.y;
}

function nextDeparture(step) {
  const clock = step + START;
  const dayStart = Math.floor(clock / DAY) * DAY - START;
  const first = dayStart + START;
  const next = first + Math.max(0, Math.floor((step - first) / INTERVAL) + 1) * INTERVAL;
  return next < dayStart + END ? next : first + DAY;
}

function route(city, from, to) {
  if (!from || !to) return null;
  let cache = routeCaches.get(city.roads);
  if (!cache) {
    cache = new Map();
    routeCaches.set(city.roads, cache);
  }
  const key = `${cellKey(from.x, from.y)}/${cellKey(to.x, to.y)}`;
  if (!cache.has(key)) cache.set(key, getRoadRoute(city, from, to));
  return cache.get(key);
}

function stationsById(transit) {
  return new Map(transit.stations.map((station) => [station.id, station]));
}

function resolveStops(transit, ids) {
  const stations = stationsById(transit);
  return ids.map((id) => stations.get(id));
}

function checkSegments(city, stops) {
  const paths = [];
  for (let index = 1; index < stops.length; index += 1) {
    const path = route(city, stops[index - 1], stops[index]);
    if (!path) return null;
    paths.push(path);
  }
  return paths;
}

function initialize(city) {
  if (city.mapId === 'benchmark' && city.benchmark?.subset === true) return null;
  if (!city.transit && city.population >= 48) {
    city.transit = { unlockedAt: city.step, step: city.step, nextLineId: 1, nextStationId: 1,
      nextPassengerOrder: 1, stations: [], lines: [], passengers: [] };
  }
  return city.transit;
}

function previewFailure(reason, cells = []) {
  return { ok: false, reason, cells, cost: 0, maintenanceDelta: 0 };
}

export function previewTransit(city, command) {
  const { action, lineId, stops } = command;
  const transit = city.transit;
  if (city.mapId === 'benchmark' && city.benchmark?.subset === true) return previewFailure('该性能场景未启用公交运行');
  if (!transit && city.population < 48) return previewFailure('公交在常住人口达到 48 人时解锁');
  if (action === 'purchase' && lineId != null) return previewFailure('购置线路时请选择新线路');
  if (['stop', 'remove'].includes(action) && stops !== undefined) return previewFailure('停止或移除线路时请选择现有线路');
  const line = action === 'purchase' ? null : transit?.lines.find((item) => item.id === lineId);
  if (action !== 'purchase' && !line) return previewFailure('请选择现有公交线路');
  if (action === 'stop') return line.status === 'stopped' || line.status === 'stopping' ? previewFailure('线路已停止安排发车')
    : { ok: true, reason: '', cells: [], cost: 0, maintenanceDelta: -DAILY_MAINTENANCE };
  if (action === 'remove') return line.status !== 'stopped' ? previewFailure('线路车辆和乘客疏散后才可移除')
    : { ok: true, reason: '', cells: [], cost: 0, maintenanceDelta: 0 };
  if (!['purchase', 'edit'].includes(action)) return previewFailure('请选择公交线路操作');
  if (line && ['stopping', 'stopped'].includes(line.status)) return previewFailure('该线路已停运，请购置运营线路');
  if (!Array.isArray(stops) || stops.length < 2 || stops.length > 4) return previewFailure('请选择 2 至 4 个站点');

  const seen = new Set();
  const stations = [];
  for (const stop of stops) {
    const { x, y } = stop;
    const key = cellKey(x, y);
    if (!isMapCell(x, y) || !city.roads[key]) return previewFailure('站点需要位于现有道路', [{ x, y }]);
    if (seen.has(key)) return previewFailure('线路内的站点必须位于不同道路格', [{ x, y }]);
    seen.add(key);
    stations.push(transit?.stations.find((station) => sameCell(station, stop)) ?? { x, y, paid: STOP_PRICE });
  }

  const paths = checkSegments(city, stations);
  if (!paths) return previewFailure('相邻站点之间没有通路', stops);
  const cells = paths.flatMap((path, index) => index ? path.slice(1) : path);
  const cost = (action === 'purchase' ? LINE_PRICE : 0) + stations.filter((station) => !station.id).length * STOP_PRICE;
  const reason = cost > 0 && city.money < cost ? `余额不足，公交建设需要 ${cost} 元` : '';
  return { ok: !reason, reason, cost, stations, cells, maintenanceDelta: action === 'purchase' ? DAILY_MAINTENANCE : 0 };
}

function createVehicle(id) {
  return { id, position: null, trip: null, status: 'ready', itinerary: [], index: 0, nextIndex: null,
    departure: null, dwellUntil: null, passengers: [], evacuating: false };
}

export function applyTransit(city, command) {
  const preview = previewTransit(city, command);
  if (!preview.ok) return preview;

  const transit = initialize(city);
  scheduleCaches.delete(city);
  const { action, lineId } = command;
  const line = action === 'purchase' ? null : transit.lines.find((item) => item.id === lineId);
  if (action === 'stop') {
    line.status = 'stopping';
    line.nextDepartureStep = null;
    markLineChange(city, line.id, '停止线路');
    synchronizeTransit(city);
  } else if (action === 'remove') {
    markLineChange(city, line.id, '移除线路', true);
    transit.lines = transit.lines.filter((item) => item !== line);
  } else {
    const stopIds = preview.stations.map((station) => {
      if (station.id) return station.id;
      const added = { ...station, id: transit.nextStationId++ };
      transit.stations.push(added);
      return added.id;
    });
    if (line) {
      line.pendingStopIds = stopIds;
      if (stopIds.length !== line.stopIds.length || stopIds.some((id, index) => id !== line.stopIds[index])) {
        markLineChange(city, line.id, '调整站序');
      }
    } else {
      const id = transit.nextLineId++;
      registerLineTraffic(city, id);
      transit.lines.push({ id, status: 'operating', paid: LINE_PRICE, stopIds, pendingStopIds: null,
        nextDepartureStep: nextDeparture(city.step), vehicles: [createVehicle(`${id}-1`), createVehicle(`${id}-2`)],
        recentDepartures: [], statistics: { boarded: 0, delivered: 0, denied: 0, departed: 0, cancelled: 0, late: 0 } });
    }
    recordTransaction(city, { category: 'construction', label: action === 'purchase' ? '购置公交线路和站点' : '增设公交站点',
      amount: -preview.cost });
    synchronizeTransit(city);
  }
  return preview;
}

function itineraryFor(ids) {
  return [...ids.map((stationId, index) => ({ stationId, direction: index === ids.length - 1 ? -1 : 1 })),
    ...ids.slice(0, -1).reverse().map((stationId, index) => ({ stationId, direction: index === ids.length - 2 ? 0 : -1 }))];
}

function legTrip(city, vehicle, target) {
  const path = getVehicleTravel(city, vehicle.position, target).route;
  if (!path) return null;
  return { kind: 'transit', targetId: null, target: { x: target.x, y: target.y }, mode: 'bus', origin: vehicle.position,
    route: path, index: 0, history: [], startedStep: city.step, nextMoveStep: city.step + 1, onRoad: false, waiting: false };
}

function readyVehicle(vehicle) {
  vehicle.status = 'ready';
  vehicle.trip = null;
  vehicle.departure = null;
  vehicle.dwellUntil = null;
  vehicle.itinerary = [];
  vehicle.index = 0;
  vehicle.nextIndex = null;
  vehicle.evacuating = false;
}

function beginWalk(city, passenger, target, phase, offset = 0) {
  passenger.phase = phase;
  passenger.walk = route(city, passenger.position, target) ?? [];
  passenger.walkIndex = 0;
  passenger.walkAt = city.step + offset + (passenger.walk.length > 1 || phase !== 'approach' ? 2 : 0);
  passenger.target = target;
  passenger.waitingForRoad = passenger.walk.length === 0;
}

function fallbackWalk(city, passenger) {
  passenger.vehicleId = null;
  passenger.queueStep = null;
  passenger.plan = null;
  beginWalk(city, passenger, passenger.destination, 'fallback');
}

function alight(city, transit, line, vehicle, stationId, evacuate = false) {
  vehicle.passengers = vehicle.passengers.filter((memberId) => {
    const passenger = transit.passengers.find((item) => item.memberId === memberId);
    if (!passenger) return false;
    if (!evacuate && passenger.plan.toStopId !== stationId) return true;
    passenger.position = vehicle.position;
    passenger.vehicleId = null;
    if (evacuate) {
      const replacement = choosePlan(city, passenger.position, passenger.destination, { queueStep: city.step });
      if (replacement) startApproach(city, passenger, replacement, 0);
      else fallbackWalk(city, passenger);
    } else {
      passenger.completionLine = line.id;
      beginWalk(city, passenger, passenger.destination, 'egress');
    }
    return false;
  });
}

function furthestBoardingIndex(vehicle, passenger) {
  const current = vehicle.itinerary[vehicle.index];
  for (let index = vehicle.index + 1; index < vehicle.itinerary.length; index += 1) {
    const destination = vehicle.itinerary[index];
    if (destination.stationId === passenger.plan.toStopId) return index;
    if (destination.direction !== current.direction) return -1;
  }
  return -1;
}

function board(city, transit, line, vehicle) {
  const current = vehicle.itinerary[vehicle.index];
  const eligible = transit.passengers.filter((passenger) => passenger.phase === 'waiting'
    && passenger.plan.lineId === line.id && passenger.plan.fromStopId === current.stationId
    && passenger.plan.direction === current.direction && passenger.plan.plannedStep <= vehicle.departure
    && furthestBoardingIndex(vehicle, passenger) > vehicle.index)
    .sort((left, right) => left.queueStep - right.queueStep || left.order - right.order);
  for (const passenger of eligible) {
    if (vehicle.passengers.length < CAPACITY) {
      passenger.phase = 'aboard';
      passenger.vehicleId = vehicle.id;
      passenger.position = vehicle.position;
      passenger.hasBoarded = true;
      vehicle.passengers.push(passenger.memberId);
      line.statistics.boarded += 1;
      recordLineTraffic(city, line.id, 'boarded');
    } else {
      const denied = `${line.id}/${vehicle.departure}/${current.direction}`;
      if (passenger.lastDenied === denied) continue;
      passenger.lastDenied = denied;
      line.statistics.denied += 1;
      recordLineTraffic(city, line.id, 'denied');
      const replacement = choosePlan(city, passenger.position, passenger.destination,
        { queueStep: city.step, afterDeparture: { lineId: line.id, plannedStep: vehicle.departure }, allowEqual: true });
      if (replacement) startApproach(city, passenger, replacement, 0, true);
      else fallbackWalk(city, passenger);
    }
  }
}

function departLeg(city, transit, line, vehicle) {
  const nextIndex = vehicle.index + 1;
  const stationId = vehicle.itinerary[nextIndex]?.stationId;
  const target = transit.stations.find((station) => station.id === stationId);
  const trip = legTrip(city, vehicle, target);
  if (!trip) return false;
  vehicle.status = 'moving';
  vehicle.nextIndex = nextIndex;
  vehicle.trip = trip;
  vehicle.dwellUntil = null;
  scheduleCaches.delete(city);
  board(city, transit, line, vehicle);
  return true;
}

function currentRoad(city, vehicle) {
  const positions = [vehicle.position, ...((vehicle.trip?.route ?? []).slice(0, (vehicle.trip?.index ?? 0) + 1).reverse()),
    ...((vehicle.trip?.history ?? []).slice().reverse())];
  return positions.find((point) => point && city.roads[cellKey(point.x, point.y)]) ?? vehicle.position;
}

function evacuateVehicle(city, transit, line, vehicle) {
  if (vehicle.status === 'ready') return;
  vehicle.position = currentRoad(city, vehicle);
  if (!vehicle.passengers.length) {
    readyVehicle(vehicle);
    return;
  }

  const stations = [...new Set(vehicle.itinerary.map(({ stationId }) => stationId))];
  const options = resolveStops(transit, stations).map((station) => ({ station, trip: legTrip(city, vehicle, station),
    steps: getVehicleTravel(city, vehicle.position, station).steps }))
    .filter(({ trip }) => trip).sort((a, b) => a.steps - b.steps || a.station.id - b.station.id);
  if (!options.length && line.status !== 'stopping') {
    vehicle.status = 'blocked';
    vehicle.trip = null;
    return;
  }
  if (!options.length || options[0].trip.route.length === 1) {
    alight(city, transit, line, vehicle, null, true);
    readyVehicle(vehicle);
    return;
  }

  vehicle.evacuating = true;
  vehicle.status = 'moving';
  vehicle.trip = options[0].trip;
}

export function getTransitVehicles(city) {
  return city.transit?.lines.flatMap((line) => line.vehicles) ?? [];
}

export function arriveTransitVehicle(city, vehicle) {
  const transit = city.transit;
  const line = transit.lines.find((item) => item.vehicles.includes(vehicle));
  scheduleCaches.delete(city);
  if (vehicle.evacuating) {
    alight(city, transit, line, vehicle, null, true);
    readyVehicle(vehicle);
    return;
  }

  vehicle.index = vehicle.nextIndex;
  vehicle.nextIndex = null;
  const current = vehicle.itinerary[vehicle.index];
  alight(city, transit, line, vehicle, current.stationId);
  if (vehicle.index >= vehicle.itinerary.length - 1) readyVehicle(vehicle);
  else {
    vehicle.status = 'dwelling';
    vehicle.dwellUntil = city.step + DWELL;
  }
}

function departureDeadline(planned) {
  const dayStart = Math.floor((planned + START) / DAY) * DAY - START;
  return Math.min(nextDeparture(planned), dayStart + END);
}

function projectTrip(city, transit, itinerary, index, arrival, leave) {
  const stops = resolveStops(transit, itinerary.map(({ stationId }) => stationId));
  const times = [];
  for (let next = index; next < itinerary.length; next += 1) {
    if (next > index) {
      const travel = getVehicleTravel(city, stops[next - 1], stops[next]);
      if (!travel.route) return null;
      arrival = leave + travel.steps;
      leave = arrival + DWELL;
    }
    times.push({ ...itinerary[next], stop: stops[next], arrival, leave });
  }
  return { times, endsAt: times.at(-1).arrival };
}

function forecast(city, transit, line) {
  const trips = [];
  const available = [];
  for (const vehicle of line.vehicles) {
    if (vehicle.status === 'ready') {
      available.push(city.step);
      continue;
    }
    if (vehicle.evacuating || vehicle.status === 'blocked') continue;
    const index = vehicle.status === 'moving' ? vehicle.nextIndex : vehicle.index;
    const trip = vehicle.trip;
    const arrival = trip ? Math.max(city.step, trip.nextMoveStep - 1) + getVehicleTravelSteps(city, trip.route.slice(trip.index))
      : (vehicle.dwellUntil ?? city.step) - DWELL;
    const leave = Math.max(city.step, arrival + DWELL);
    const projected = projectTrip(city, transit, vehicle.itinerary, index, arrival, leave);
    if (!projected) continue;
    available.push(projected.endsAt);
    trips.push({ ...projected, plannedStep: vehicle.departure });
  }

  const itinerary = itineraryFor(line.pendingStopIds ?? line.stopIds);
  for (let planned = line.nextDepartureStep; planned !== null && planned < city.step + DAY && available.length;
    planned = nextDeparture(planned)) {
    available.sort((left, right) => left - right);
    const actual = Math.max(planned, available[0]);
    if (actual >= departureDeadline(planned)) continue;
    const projected = projectTrip(city, transit, itinerary, 0, actual - DWELL, actual);
    if (!projected) break;
    available[0] = projected.endsAt;
    trips.push({ ...projected, plannedStep: planned });
  }
  return trips;
}

function sharedForecast(city, transit, line) {
  let cached = scheduleCaches.get(city);
  if (cached?.step !== city.step || cached.roads !== city.roads) {
    cached = { step: city.step, roads: city.roads, lines: new Map() };
    scheduleCaches.set(city, cached);
  }
  if (!cached.lines.has(line.id)) cached.lines.set(line.id, forecast(city, transit, line));
  return cached.lines.get(line.id);
}

function choosePlan(city, origin, destination, options) {
  const transit = city.transit;
  if (!transit || !origin || !destination) return null;
  const { earliestStep = city.step, arriveBy, queueStep, afterDeparture, allowEqual = false, groundDuration } = options;
  const directDuration = groundDuration ?? getRoadDistance(city, origin, destination) * 2 + (queueStep === undefined ? 4 : 2);
  const walks = new Map();
  const distances = (station) => {
    if (!walks.has(station.id)) walks.set(station.id, {
      approach: getRoadDistance(city, station, origin) * 2 + (queueStep === undefined ? 2 : 0),
      egress: getRoadDistance(city, station, destination) * 2 + 2,
    });
    return walks.get(station.id);
  };
  let selected = null;
  for (const line of transit.lines) {
    if (line.status !== 'operating') continue;
    for (const { times, plannedStep } of sharedForecast(city, transit, line)) {
      if (line.id === afterDeparture?.lineId && plannedStep <= afterDeparture.plannedStep) continue;
      for (let from = 0; from < times.length - 1; from += 1) {
        const board = times[from];
        const { approach } = distances(board.stop);
        if (!Number.isFinite(approach)) continue;
        const departureStep = queueStep ?? Math.max(earliestStep, board.leave - approach - DWELL);
        if (departureStep + approach > board.leave) continue;
        for (let to = from + 1; to < times.length; to += 1) {
          const alight = times[to];
          const { egress } = distances(alight.stop);
          if (Number.isFinite(egress)) {
            const arriveStep = alight.arrival + egress;
            const duration = arriveStep - departureStep;
            const timely = arriveBy === undefined || arriveStep <= arriveBy;
            const comparisonStart = arriveBy !== undefined && timely ? departureStep : queueStep ?? earliestStep;
            const alternative = comparisonStart + directDuration;
            const preferable = arriveStep < alternative || (allowEqual && arriveStep === alternative);
            if (preferable) {
              const candidate = { lineId: line.id, fromStopId: board.stationId, toStopId: alight.stationId,
                direction: board.direction, plannedStep, departureStep, boardAt: board.leave, arriveStep, duration };
              const better = !selected || (timely && !selected.timely) || (timely === selected.timely
                && (arriveBy === undefined || !timely ? arriveStep < selected.plan.arriveStep : departureStep > selected.plan.departureStep));
              if (better) selected = { plan: candidate, timely };
            }
          }
          if (alight.direction !== board.direction) break;
        }
      }
    }
  }
  return selected?.plan ?? null;
}

export function planTransit(city, origin, destination, options = {}) {
  return choosePlan(city, origin, destination, options);
}

function startApproach(city, passenger, plan, offset, preserveOrder = false) {
  const station = city.transit.stations.find(({ id }) => id === plan.fromStopId);
  passenger.plan = plan;
  passenger.queueStep = preserveOrder ? passenger.queueStep : null;
  if (sameCell(station, passenger.position) && offset === 0) {
    passenger.phase = 'waiting';
    passenger.queueStep ??= city.step;
    return;
  }
  beginWalk(city, passenger, station, 'approach', offset);
}

export function startTransitPassenger(city, { memberId, kind, targetId, position, destination, plan }) {
  if (!plan || !city.transit || city.transit.passengers.some((passenger) => passenger.memberId === memberId)) return false;
  const line = city.transit.lines.find(({ id }) => id === plan.lineId);
  if (line?.status !== 'operating') return false;
  const passenger = { memberId, kind, targetId, position, destination, startedStep: city.step, order: city.transit.nextPassengerOrder++,
    queueStep: null, vehicleId: null, completionLine: null, lastDenied: null, plan: null, arrived: false };
  startApproach(city, passenger, plan, 2 + Math.max(0, plan.departureStep - city.step));
  city.transit.passengers.push(passenger);
  return true;
}

export function cancelTransitPassenger(city, memberId) {
  if (!city.transit) return;
  city.transit.passengers = city.transit.passengers.filter((passenger) => passenger.memberId !== memberId);
  for (const vehicle of getTransitVehicles(city)) vehicle.passengers = vehicle.passengers.filter((id) => id !== memberId);
}

function advancePassenger(city, passenger) {
  if (!['approach', 'egress', 'fallback'].includes(passenger.phase) || passenger.waitingForRoad || city.step < passenger.walkAt) return;
  if (passenger.walkIndex < passenger.walk.length - 1) {
    passenger.walkIndex += 1;
    passenger.position = passenger.walk[passenger.walkIndex];
    passenger.walkAt = city.step + 2;
    if (passenger.walkIndex < passenger.walk.length - 1 || passenger.phase !== 'approach') return;
  }

  if (passenger.phase === 'approach') {
    passenger.phase = 'waiting';
    passenger.queueStep ??= city.step;
  } else {
    passenger.arrived = true;
  }
}

function replanWaiting(city, passenger) {
  const plan = choosePlan(city, passenger.position, passenger.destination, { queueStep: city.step, allowEqual: true });
  if (plan) startApproach(city, passenger, plan, 0, true);
  else fallbackWalk(city, passenger);
}

function planStillRides(city, transit, line, passenger) {
  if (line?.status !== 'operating') return false;
  const { fromStopId, toStopId, direction } = passenger.plan;
  return sharedForecast(city, transit, line).some(({ times }) => {
    const from = times.findIndex((stop) => stop.stationId === fromStopId && stop.direction === direction && stop.leave >= city.step);
    if (from < 0) return false;
    for (const stop of times.slice(from + 1)) {
      if (stop.stationId === toStopId) return true;
      if (stop.direction !== direction) break;
    }
    return false;
  });
}

function addDeparture(line, planned, actual, vehicleId, reason) {
  line.recentDepartures.push({ planned, actual, vehicleId, reason });
  if (line.recentDepartures.length > 32) line.recentDepartures.shift();
  if (actual === null) line.statistics.cancelled += 1;
  else {
    line.statistics.departed += 1;
    if (actual > planned) line.statistics.late += 1;
  }
}

function advanceLine(city, transit, line) {
  for (const vehicle of line.vehicles) {
    if (vehicle.status === 'dwelling' && city.step >= vehicle.dwellUntil && !departLeg(city, transit, line, vehicle)) {
      evacuateVehicle(city, transit, line, vehicle);
    }
  }
  let planned = line.nextDepartureStep;
  while (planned !== null && planned <= city.step) {
    if (departureDeadline(planned) <= city.step) {
      addDeparture(line, planned, null, null, line.status === 'suspended' ? '站点间道路中断' : '下一班到期，车辆尚未归队');
      planned = nextDeparture(planned);
      line.nextDepartureStep = planned;
      scheduleCaches.delete(city);
      continue;
    }
    if (line.status !== 'operating') break;
    const vehicle = line.vehicles.find((item) => item.status === 'ready');
    if (!vehicle) break;

    line.stopIds = line.pendingStopIds ?? line.stopIds;
    line.pendingStopIds = null;
    vehicle.itinerary = itineraryFor(line.stopIds);
    const origin = transit.stations.find(({ id }) => id === line.stopIds[0]);
    vehicle.position = { x: origin.x, y: origin.y };
    vehicle.index = 0;
    vehicle.departure = planned;
    if (!departLeg(city, transit, line, vehicle)) {
      readyVehicle(vehicle);
      line.status = 'suspended';
      break;
    }
    addDeparture(line, planned, city.step, vehicle.id, city.step > planned ? '等候车辆归队' : '');
    recordLineTraffic(city, line.id, 'departures');
    line.nextDepartureStep = nextDeparture(planned);
    scheduleCaches.delete(city);
    break;
  }
  if (line.status === 'stopping' && line.vehicles.every((vehicle) => vehicle.status === 'ready')) line.status = 'stopped';
}

export function synchronizeTransit(city) {
  const transit = initialize(city);
  if (!transit) return;
  scheduleCaches.delete(city);
  for (const line of transit.lines) {
    if (line.status === 'stopped') continue;
    if (line.status !== 'stopping') {
      const stops = resolveStops(transit, line.pendingStopIds ?? line.stopIds);
      line.status = checkSegments(city, stops) ? 'operating' : 'suspended';
    }
    for (const vehicle of line.vehicles) {
      if (vehicle.status === 'ready') continue;
      if (line.status === 'stopping' || vehicle.status === 'blocked' || vehicle.evacuating) {
        evacuateVehicle(city, transit, line, vehicle);
        continue;
      }
      const stops = resolveStops(transit, vehicle.itinerary.slice(vehicle.nextIndex ?? vehicle.index).map(({ stationId }) => stationId));
      vehicle.position = currentRoad(city, vehicle);
      if (!checkSegments(city, stops) || (vehicle.trip && !route(city, vehicle.position, stops[0]))) {
        evacuateVehicle(city, transit, line, vehicle);
      } else if (vehicle.trip && !vehicle.trip.route.slice(vehicle.trip.index).every(({ x, y }) => city.roads[cellKey(x, y)])) {
        vehicle.trip = legTrip(city, vehicle, stops[0]);
      }
    }
    if (line.status === 'stopping' && line.vehicles.every((vehicle) => vehicle.status === 'ready')) line.status = 'stopped';
  }
  for (const passenger of transit.passengers) {
    if (passenger.phase === 'aboard') continue;
    const line = transit.lines.find(({ id }) => id === passenger.plan?.lineId);
    if (['approach', 'waiting'].includes(passenger.phase) && !planStillRides(city, transit, line, passenger)) {
      replanWaiting(city, passenger);
    } else if (passenger.waitingForRoad || ['approach', 'egress', 'fallback'].includes(passenger.phase)
      && !passenger.walk.slice(passenger.walkIndex).every(({ x, y }) => city.roads[cellKey(x, y)])) {
      passenger.position = [passenger.position, ...passenger.walk.slice(0, passenger.walkIndex + 1).reverse()]
        .find((point) => city.roads[cellKey(point.x, point.y)]) ?? passenger.position;
      beginWalk(city, passenger, passenger.target, passenger.phase);
    }
  }
  scheduleCaches.delete(city);
}

export function advanceTransit(city) {
  const transit = initialize(city);
  if (!transit || transit.step >= city.step) return [];
  scheduleCaches.delete(city);
  for (const passenger of transit.passengers) advancePassenger(city, passenger);
  for (const line of transit.lines) advanceLine(city, transit, line);
  const vehicles = getTransitVehicles(city);
  for (const passenger of transit.passengers) {
    if (passenger.phase === 'aboard') passenger.position = vehicles.find(({ id }) => id === passenger.vehicleId).position;
    if (passenger.phase === 'waiting' && passenger.plan.boardAt < city.step) replanWaiting(city, passenger);
    if (!passenger.arrived || !passenger.completionLine) continue;
    const line = transit.lines.find(({ id }) => id === passenger.completionLine);
    if (line) line.statistics.delivered += 1;
  }

  const updates = transit.passengers.map(({ memberId, kind, targetId, position, phase, startedStep, arrived, hasBoarded, completionLine }) => ({
    memberId, kind, targetId, position, startedStep, hasBoarded, lineId: completionLine, status: arrived ? 'arrived' : phase,
  }));
  transit.passengers = transit.passengers.filter((passenger) => !passenger.arrived);
  transit.step = city.step;
  return updates;
}

export function getTransitMaintenance(city) {
  return lineMaintenance(city);
}

export function getTransitOverview(city) {
  const transit = city.transit;
  const enabled = city.mapId !== 'benchmark' || city.benchmark?.subset !== true;
  return { unlocked: enabled && (Boolean(transit) || city.population >= 48), unlockedAt: transit?.unlockedAt ?? null,
    stations: transit?.stations ?? [], lines: transit?.lines ?? [], passengers: transit?.passengers ?? [] };
}

export function validateTransit(city) {
  const transit = city.transit;
  const members = new Map((city.simulation?.families ?? []).filter(({ state }) => state === 'resident')
    .flatMap(({ members: residents }) => residents.filter(({ trip }) => trip?.mode === 'transit').map((member) => [member.id, member])));
  if (!transit) return members.size === 0;
  const integer = (value) => Number.isSafeInteger(value) && value >= 0;
  const validCell = (value) => value && isMapCell(value.x, value.y);
  const validObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  if (!validObject(transit) || !integer(transit.unlockedAt) || transit.unlockedAt > city.step || transit.step !== city.step
    || !integer(transit.nextLineId) || !integer(transit.nextStationId) || !integer(transit.nextPassengerOrder)
    || !Array.isArray(transit.stations) || !Array.isArray(transit.lines) || !Array.isArray(transit.passengers)) return false;
  const stationIds = new Set();
  const coordinates = new Set();
  for (const station of transit.stations) {
    if (!validCell(station) || station.paid !== STOP_PRICE || !integer(station.id) || station.id < 1 || station.id >= transit.nextStationId
      || stationIds.has(station.id) || coordinates.has(cellKey(station.x, station.y))) return false;
    stationIds.add(station.id);
    coordinates.add(cellKey(station.x, station.y));
  }
  const validStops = (stops) => Array.isArray(stops) && stops.length >= 2 && stops.length <= 4
    && new Set(stops).size === stops.length && stops.every((id) => stationIds.has(id));
  const lineIds = new Set();
  const seats = new Map();
  for (const line of transit.lines) {
    if (!validObject(line) || !integer(line.id) || line.id < 1 || line.id >= transit.nextLineId || lineIds.has(line.id)
      || !['operating', 'suspended', 'stopping', 'stopped'].includes(line.status) || line.paid !== LINE_PRICE
      || !validStops(line.stopIds) || (line.pendingStopIds !== null && !validStops(line.pendingStopIds))
      || (line.nextDepartureStep !== null && !integer(line.nextDepartureStep)) || !Array.isArray(line.vehicles) || line.vehicles.length !== 2
      || !Array.isArray(line.recentDepartures) || !validObject(line.statistics)
      || !['boarded', 'delivered', 'denied', 'departed', 'cancelled', 'late'].every((field) => integer(line.statistics[field]))) return false;
    lineIds.add(line.id);
    for (let index = 0; index < line.vehicles.length; index += 1) {
      const vehicle = line.vehicles[index];
      if (!validObject(vehicle) || vehicle.id !== `${line.id}-${index + 1}` || !['ready', 'moving', 'dwelling', 'blocked'].includes(vehicle.status)
        || (vehicle.position !== null && !validCell(vehicle.position)) || !Array.isArray(vehicle.passengers)
        || vehicle.passengers.length > CAPACITY || !Array.isArray(vehicle.itinerary)
        || !vehicle.itinerary.every((item) => stationIds.has(item?.stationId) && [0, 1, -1].includes(item.direction))
        || !integer(vehicle.index) || (vehicle.nextIndex !== null && !integer(vehicle.nextIndex))) return false;
      if (vehicle.status === 'moving') {
        const trip = vehicle.trip;
        if (!validObject(trip) || trip.mode !== 'bus' || trip.kind !== 'transit' || !Array.isArray(trip.route)
          || !integer(trip.index) || trip.index >= trip.route.length || !integer(trip.nextMoveStep)
          || !trip.route.every((cell, routeIndex) => validCell(cell) && (routeIndex < trip.index || city.roads[cellKey(cell.x, cell.y)]))) return false;
      } else if (vehicle.trip !== null || (vehicle.status === 'ready' && vehicle.passengers.length)) return false;
      for (const memberId of vehicle.passengers) {
        if (seats.has(memberId)) return false;
        seats.set(memberId, vehicle.id);
      }
    }
  }
  const passengerIds = new Set();
  for (const passenger of transit.passengers) {
    if (!validObject(passenger) || !members.has(passenger.memberId) || passengerIds.has(passenger.memberId)
      || !validCell(passenger.position) || !validCell(passenger.destination) || !integer(passenger.order)
      || !integer(passenger.startedStep) || passenger.startedStep > city.step || passenger.order >= transit.nextPassengerOrder
      || !['approach', 'waiting', 'aboard', 'egress', 'fallback'].includes(passenger.phase)
      || (passenger.phase === 'aboard' ? seats.get(passenger.memberId) !== passenger.vehicleId || !passenger.vehicleId
        : seats.has(passenger.memberId) || passenger.vehicleId !== null)) return false;
    const member = members.get(passenger.memberId);
    if (passenger.targetId !== member.trip.targetId || passenger.kind !== member.trip.kind) return false;
    if (['approach', 'waiting', 'aboard'].includes(passenger.phase)) {
      const plan = passenger.plan;
      if (!validObject(plan) || !lineIds.has(plan.lineId) || !stationIds.has(plan.fromStopId) || !stationIds.has(plan.toStopId)
        || !integer(plan.plannedStep) || !integer(plan.boardAt) || ![1, -1].includes(plan.direction)) return false;
    }
    passengerIds.add(passenger.memberId);
  }
  return passengerIds.size === members.size && [...seats.keys()].every((id) => passengerIds.has(id));
}
