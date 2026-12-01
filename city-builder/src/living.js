import { cellKey } from './terrain.js';
import { getRoadNeighbors } from './world-networks.js';
import { getSewageAffectedSteps, getUtilityOverview } from './utilities.js';
import { recordRoadNoise } from './traffic.js';
import { hasPendingPickup } from './services.js';

const DAY = 2880;
const HOUR = 120;
const SCHOOL_ADMISSIONS = 840;
const SHOP_START = 840;
const SHOP_CLOSE = 2400;
const REST_START = 2040;
const REST_END = 840;

const COMPLAINT_LABELS = {
  water: '供水不足',
  road: '通勤道路不通',
  school: '孩子没有可达学位',
  goods: '买不到日用品',
  pickup: '等待殡仪服务车',
  sewage: '排污积压'
};

export function initializeHouseholdLiving(family) {
  family.relocation = null;
  family.deceased = [];
  family.living = {
    waterSince: null, fullyDrySince: null, waterTicks: 0, waterChangedStep: null,
    joblessDays: 0, goodsSince: null, restPasses: {}, lastRatedRest: null
  };
}

function streetFor(city, lot) {
  const { roadCell, direction } = lot;
  const axis = direction === 'north' || direction === 'south' ? 'x' : 'y';
  let first = roadCell;
  while (city.roads[cellKey(first.x, first.y)]) {
    const previous = getRoadNeighbors(city.roads, first, city.mapId).find(point => point[axis] === first[axis] - 1);
    if (!previous) break;
    first = previous;
  }
  return `${axis}:${first.x},${first.y}`;
}

export function streetRating(city, lot, day) {
  const id = streetFor(city, lot);
  const rows = city.services.ratings.filter(row => row.day >= day - 3 && streetFor(city, row) === id);
  const mean = rows.length ? rows.reduce((sum, row) => sum + row.score, 0) / rows.length : 70;
  const affected = new Map();
  for (const row of rows) {
    for (const [cause, points] of row.causes) affected.set(cause, (affected.get(cause) ?? 0) + points);
  }
  const causes = [...affected].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2);
  return { id, mean, count: rows.length, limit: mean < 50 ? 0 : mean < 70 ? 1 : 2, causes };
}

export function streetAllowsAdmission(city, lot, day) {
  const street = streetRating(city, lot, day);
  const admitted = city.services.lastStreetAdmission[street.id];
  return (admitted?.day === day ? admitted.count : 0) < street.limit;
}

export function countStreetAdmission(city, lot, day) {
  const id = streetFor(city, lot);
  const admitted = city.services.lastStreetAdmission[id];
  city.services.lastStreetAdmission[id] = { day, count: admitted?.day === day ? admitted.count + 1 : 1 };
}

function actualWater(family, home, bridge) {
  const point = bridge.water(home);
  if (!point?.needed) return 0;
  return point.received * family.members.length / point.needed;
}

function updateWater(city, family, home, bridge) {
  const living = family.living;
  if (living.waterSince !== null && living.waterChangedStep !== null) {
    living.waterTicks += city.step - living.waterChangedStep;
  }
  living.waterChangedStep = city.step;
  const supplied = actualWater(family, home, bridge);
  living.waterSince = supplied + 1e-9 < family.members.length ? living.waterSince ?? city.step : null;
  living.fullyDrySince = supplied < 1e-9 ? living.fullyDrySince ?? city.step : null;
}

function schoolHasRoute(member, home, bridge) {
  const school = bridge.building(member.schoolId);
  return school && bridge.route(home.roadCell, school.roadCell);
}

export function recordTruckPass(city, trip, position, clock, bridge) {
  if (clock.time >= REST_END && clock.time < REST_START) return;
  const rest = clock.time < REST_END ? clock.day - 1 : clock.day;
  const visited = trip.noticedHomes ??= [];
  const affected = [];
  for (const family of city.simulation.families) {
    if (family.state !== 'resident' || visited.includes(family.id)) continue;
    const home = bridge.building(family.buildingId);
    if (!home || Math.abs(home.entrance.x - position.x) + Math.abs(home.entrance.y - position.y) > 2) continue;
    family.living.restPasses[rest] = (family.living.restPasses[rest] ?? 0) + 1;
    visited.push(family.id);
    affected.push(family.id);
  }
  recordRoadNoise(city, position, rest, affected);
}

export function settleHouseholdRatings(city, residents, day, bridge) {
  for (const family of residents) {
    const house = bridge.building(family.buildingId);
    if (!house) continue;
    const living = family.living;
    updateWater(city, family, house, bridge);
    const causes = [];
    const looking = family.members.some(member => member.role === 'worker' && member.jobId === null);
    living.joblessDays = looking ? living.joblessDays + 1 : 0;
    if (living.waterTicks > 2 * HOUR) causes.push(['供水不足', -20]);
    if (family.boughtDay !== day) causes.push(['未买到日用品', -15]);
    if (family.members.some(member => member.age >= 6 && member.age <= 17 && !schoolHasRoute(member, house, bridge))) {
      causes.push(['缺少可达学位', -10]);
    }
    if (living.joblessDays >= 3) causes.push(['求职未就业', -8]);
    if (getSewageAffectedSteps(city, house.id) > 2 * HOUR) causes.push(['污水积压', -10]);
    if (city.services.pickups.some(job => job.familyId === family.id && job.arrivedStep === null && city.step - job.createdStep > DAY)) {
      causes.push(['接运等待', -5]);
    }
    const rest = day - 1;
    if ((living.restPasses[rest] ?? 0) >= 4 && living.lastRatedRest !== rest) causes.push(['休息时段货车噪声', -5]);
    if (family.members.some(member => member.parkDay === day)) causes.push(['完成游园', 5]);
    city.services.ratings.push({
      day, familyId: family.id, buildingId: house.id, roadCell: house.roadCell,
      direction: house.direction, score: 70 + causes.reduce((count, [, points]) => count + points, 0), causes
    });
    living.waterTicks = 0;
    living.lastRatedRest = rest;
    for (const past of Object.keys(living.restPasses)) if (Number(past) <= rest) delete living.restPasses[past];
  }
  city.services.ratings = city.services.ratings.filter(row => row.day >= day - 2);
}

function complaintEntries(city, clock, bridge) {
  const groups = new Map();
  function report(kind, group, focus, family, home, since, objectId) {
    const id = `${kind}:${group}`;
    const entry = groups.get(id) ?? {
      id, kind, text: COMPLAINT_LABELS[kind], focus, households: [], affected: [], firstStep: since, raisedStep: city.step
    };
    if (family && !entry.households.includes(family.id)) {
      entry.households.push(family.id);
      entry.affected.push({ familyId: family.id, homeId: home.id, address: home.address, position: home.entrance, firstStep: since, objectId });
    }
    if (since < entry.firstStep) {
      entry.firstStep = since;
      entry.focus = focus;
    }
    groups.set(id, entry);
  }
  for (const family of city.simulation.families) {
    if (family.state !== 'resident') continue;
    const home = bridge.building(family.buildingId);
    if (!home) continue;
    const group = () => streetFor(city, home);
    const living = family.living;
    if (living.waterSince !== null && city.step - living.waterSince >= HOUR) {
      const network = bridge.water(home)?.id;
      report('water', network ?? group(), home.entrance, family, home, living.waterSince, network ?? null);
    }
    if (living.goodsSince !== null) report('goods', group(), home.entrance, family, home, living.goodsSince, family.shopId);
    for (const member of family.members) {
      const trip = member.trip;
      if (trip?.kind === 'work' && trip.waiting && city.step - (trip.waitingSince ?? city.step) >= HOUR) {
        report('road', group(), member.position ?? home.entrance, family, home, trip.waitingSince, member.jobId);
      }
      const lastAdmission = city.services.admissionsDay;
      const admissionStep = lastAdmission === null ? -1 : (lastAdmission - 1) * DAY + SCHOOL_ADMISSIONS - 720;
      if (member.age >= 6 && member.age <= 17 && member.schoolRequestedStep !== null &&
        member.schoolRequestedStep <= admissionStep && !schoolHasRoute(member, home, bridge) &&
        !(member.temporarySchoolDay === clock.day && member.schoolDay === clock.day)) {
        report('school', group(), home.entrance, family, home, member.schoolRequestedStep, member.id);
      }
    }
  }
  for (const job of city.services.pickups) {
    if (job.arrivedStep !== null) continue;
    const home = bridge.building(job.homeId);
    const family = city.simulation.families.find(item => item.id === job.familyId);
    if (home && family) report('pickup', streetFor(city, home), home.entrance, family, home, job.createdStep, job.id);
  }
  if (city.utilities) {
    for (const district of getUtilityOverview(city).districts) {
      const previous = city.services.complaints.find(complaint => complaint.id === `sewage:${district.id}`);
      if ((!district.warning && (!previous || district.backlog <= 1e-9)) || !district.cells.length) continue;
      const first = previous?.firstStep ?? city.step;
      report('sewage', district.id, district.cells[0], null, null, first, district.id);
    }
  }
  return [...groups.values()];
}

export function updateLiving(city, clock, bridge) {
  for (const family of city.simulation.families) {
    if (family.state !== 'resident') continue;
    const home = bridge.building(family.buildingId);
    if (!home) continue;
    updateWater(city, family, home, bridge);
    if (family.boughtDay === clock.day) family.living.goodsSince = null;
    else if (clock.time === SHOP_CLOSE) family.living.goodsSince ??= city.step;
  }
  const previous = new Map(city.services.complaints.map(item => [item.id, item]));
  const next = complaintEntries(city, clock, bridge);
  for (const item of next) {
    item.affected.sort((a, b) => a.firstStep - b.firstStep || a.familyId - b.familyId);
    const existing = previous.get(item.id);
    if (existing) {
      item.firstStep = Math.min(existing.firstStep, item.firstStep);
      item.raisedStep = existing.raisedStep ?? item.raisedStep;
    }
    previous.delete(item.id);
  }
  for (const item of previous.values()) city.services.resolved.push({ ...item, resolvedStep: city.step });
  city.services.resolved = city.services.resolved.slice(-30);
  city.services.complaints = next;
}

function storeAvailable(city, lot, bridge, allowOpening = false) {
  const { time } = bridge.clock();
  if ((time < SHOP_START && !allowOpening) || time >= SHOP_CLOSE) return false;
  return city.buildings.some(store => {
    if (store.type !== 'commercial' || store.status !== 'open') return false;
    const reserved = city.simulation.families.filter(family => family.shopId === store.id).length;
    if (store.stock <= reserved || store.serviceLimit - store.serviceUsed <= reserved) return false;
    const route = bridge.route(lot.roadCell, store.roadCell);
    return route && Math.max(time, SHOP_START) + (route.length - 1) * 2 <= SHOP_CLOSE;
  });
}

export function releaseRecoveredRooms(city, bridge) {
  for (const building of city.buildings) {
    if (building.type !== 'residential') continue;
    for (const [index, vacancy] of building.vacancyReasons.entries()) {
      if (!vacancy) continue;
      if (vacancy.water && (bridge.water(building)?.received > 0 || bridge.capacity(building).free > 0)) vacancy.water = false;
      if (vacancy.goods && storeAvailable(city, building, bridge)) vacancy.goods = false;
      if (!vacancy.water && !vacancy.goods) {
        building.vacancyReasons[index] = null;
        city.services.migrationLog.push({ type: 'reopened', buildingId: building.id, suite: index, step: city.step });
      }
    }
  }
}

function candidateRooms(city, family, member, bridge, requireStore) {
  const home = bridge.building(family.buildingId);
  const people = member ? 1 : family.members.length;
  const rooms = [];
  for (const building of city.buildings) {
    if (building.type !== 'residential' || building.status !== 'open' || building.id === home.id) continue;
    if (requireStore && !storeAvailable(city, building, bridge, true)) continue;
    const route = bridge.route(home.roadCell, building.roadCell);
    if (!route) continue;
    const destination = bridge.capacity(building);
    if (!destination.networkId) continue;
    const prevWater = bridge.water(home);
    const sameNetwork = prevWater?.id === destination.networkId;
    const extra = people - (sameNetwork && prevWater.needed ? prevWater.received * people / prevWater.needed : 0);
    if (destination.free + 1e-9 < extra) continue;
    for (const [index, id] of building.suites.entries()) {
      if (id === null && building.reservedSuites[index] === null && building.vacancyReasons[index] === null) {
        rooms.push({ building, index, networkId: destination.networkId, water: extra, distance: route.length });
      }
    }
  }
  return rooms.sort((a, b) => a.distance - b.distance || a.building.id - b.building.id || a.index - b.index);
}

function startRelocation(city, family, member, room, causes, bridge) {
  const home = bridge.building(family.buildingId);
  const kind = member ? 'split' : room ? 'relocate' : 'leave';
  family.relocation = {
    kind, memberId: member?.id ?? null, buildingId: room?.building.id ?? null, suite: room?.index ?? null,
    networkId: room?.networkId ?? null, water: room?.water ?? 0, people: member ? 1 : family.members.length, causes,
    startedStep: city.step
  };
  if (room) room.building.reservedSuites[room.index] = family.id;
  bridge.clearPurchase(family);
  if (member) bridge.stopActivity(family, member, false);
  else for (const person of family.members) bridge.stopActivity(family, person, false);
  if (room) bridge.begin(family, kind, room.building, 'walk', home.roadCell);
  else bridge.startExit(family, home.roadCell);
  bridge.invalidateWater();
}

export function planDailyRelocations(city, clock, bridge) {
  if (clock.time !== 720) return;
  const residents = city.simulation.families.filter(family => family.state === 'resident' && !family.trip && !family.relocation);
  const candidates = [];
  for (const family of residents) {
    if (hasPendingPickup(city, family.id)) continue;
    const drySince = family.living.fullyDrySince;
    const water = drySince !== null && city.step - drySince >= 2 * DAY;
    const goods = family.failedDays >= 3;
    if (water || goods) {
      const due = Math.min(water ? drySince + 2 * DAY : Infinity, goods ? (family.living.goodsSince ?? city.step) + 2 * DAY : Infinity);
      candidates.push({ family, due, water, goods });
    }
  }
  candidates.sort((a, b) => a.due - b.due || a.family.id - b.family.id);
  const used = new Set();
  for (const { family, water, goods } of candidates) {
    const home = bridge.building(family.buildingId);
    const street = streetFor(city, home);
    if (used.has(street) || !family.members.every(member => bridge.samePoint(member.position, home.roadCell))) continue;
    used.add(street);
    const room = candidateRooms(city, family, null, bridge, true)[0];
    startRelocation(city, family, null, room, { water, goods }, bridge);
  }
  for (const family of residents) {
    if (family.relocation || hasPendingPickup(city, family.id) || family.members.length < 2) continue;
    const home = bridge.building(family.buildingId);
    const member = family.members.find(person => person.independenceDay !== null && bridge.samePoint(person.position, home.roadCell));
    if (!member || !family.members.some(person => person !== member && person.age >= 18)) continue;
    const room = candidateRooms(city, family, member, bridge, false)[0];
    if (room) startRelocation(city, family, member, room, { water: false, goods: false }, bridge);
  }
}

function releaseRoom(bridge, family) {
  const move = family.relocation;
  const house = bridge.building(move.buildingId);
  if (house?.reservedSuites[move.suite] === family.id) house.reservedSuites[move.suite] = null;
  family.relocation = null;
  bridge.invalidateWater();
}

export function synchronizeRelocations(city, bridge) {
  for (const family of city.simulation.families) {
    const move = family.relocation;
    if (!move) continue;
    const home = bridge.building(family.buildingId);
    if (family.state !== 'resident') {
      releaseRoom(bridge, family);
      family.trip = null;
      continue;
    }
    if (!family.trip?.onRoad && move.kind !== 'split' && home) {
      const stillDry = family.living.fullyDrySince !== null && actualWater(family, home, bridge) <= 1e-9;
      if ((!move.causes.water || !stillDry) && (!move.causes.goods || family.failedDays < 3)) {
        releaseRoom(bridge, family);
        family.trip = null;
        continue;
      }
    }
    if (move.buildingId === null) continue;
    if (move.kind !== 'split' && family.members.length < move.people) {
      move.water *= family.members.length / move.people;
      move.people = family.members.length;
      bridge.invalidateWater();
    }
    const destination = bridge.building(move.buildingId);
    const point = destination ? bridge.water(destination) : null;
    if (home && destination && (!move.memberId || family.members.some(member => member.id === move.memberId))) {
      const available = bridge.capacity(destination);
      const previous = bridge.water(home);
      const useFromOrigin = previous?.id === available.networkId && previous.needed
        ? previous.received * move.people / previous.needed : 0;
      const additional = Math.max(0, move.people - useFromOrigin);
      const ownHeld = point?.id === move.networkId ? Math.min(move.water, point.reservedReceived) : 0;
      if (available.capacity > 0 && available.free + ownHeld + 1e-9 >= additional) {
        if (move.networkId !== available.networkId || Math.abs(move.water - additional) > 1e-9) {
          move.networkId = available.networkId;
          move.water = additional;
          bridge.invalidateWater();
        }
        continue;
      }
    }
    const position = family.position ?? home?.roadCell;
    releaseRoom(bridge, family);
    family.trip = null;
    if (family.state === 'resident' && home && !bridge.samePoint(position, home.roadCell)) {
      bridge.begin(family, 'relocateReturn', home, 'walk', position);
    }
  }
}

export function arriveHouseholdMove(city, family, trip, bridge) {
  if (trip.kind === 'relocateReturn') return;
  const move = family.relocation;
  if (!move || family.state !== 'resident') return;
  const from = bridge.building(family.buildingId);
  const destination = bridge.building(move.buildingId);
  if (move.kind !== 'leave' && !destination) {
    releaseRoom(bridge, family);
    return;
  }
  if (move.kind === 'split') {
    const member = family.members.find(person => person.id === move.memberId);
    if (!member) return;
    const childHousehold = bridge.split(family, member, destination, move.suite);
    city.services.migrationLog.push({
      type: 'split', familyId: childHousehold.id, oldFamilyId: family.id, buildingId: destination.id, step: city.step
    });
  } else {
    from.suites[family.suite] = null;
    from.residents -= family.members.length;
    from.vacancyReasons[family.suite] = { ...move.causes, familyId: family.id, step: city.step };
    if (move.kind === 'leave') {
      bridge.leave(family);
      city.services.migrationLog.push({ type: 'left', familyId: family.id, buildingId: from.id, step: city.step });
    } else {
      destination.suites[move.suite] = family.id;
      destination.residents += family.members.length;
      family.buildingId = destination.id;
      family.suite = move.suite;
      for (const member of family.members) {
        member.position = destination.roadCell;
        if (!bridge.route(member.position, bridge.building(member.jobId)?.roadCell)) member.jobId = null;
      }
      if (family.car) family.car.position = destination.roadCell;
      city.services.migrationLog.push({ type: 'moved', familyId: family.id, buildingId: destination.id, fromId: from.id, step: city.step });
    }
  }
  releaseRoom(bridge, family);
}
