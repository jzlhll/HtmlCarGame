import { directionalLanes, hasRoad, roadKey, signalColor } from './infrastructure.js';
import {
  getOutsideEntry,
  canFundZone,
  cellKey,
  createBuilding,
  getRoadConnections,
  getRoadRoute,
  getWaterConnection,
  getWaterNetworks,
  getZoneSubsidy,
  recordTransaction, roadMaintenance
} from './world.js';
import { getRoadDistance, getRoadNeighbors } from './world-networks.js';
import { compareFreightSources, freightNeedsDetour, getFreightRoute, getVehicleTravel, getVehicleTravelSteps, recordLineTraffic, recordRoadPass, settleTrafficDay } from './traffic.js';
import { railMode, stationEntrance } from './transit-routes.js';
import { createStaffingForecast } from './staffing-forecast.js';
import { advanceUtilities, synchronizeUtilities } from './utilities.js';
import {
  advanceTransit, arriveTransitVehicle, cancelTransitPassenger, getTransitMaintenance, getTransitVehicles,
  planTransit, railCrossings, startTransitPassenger, synchronizeTransit
} from './transit.js';
import {
  admitStudents, admitTemporaryStudents, arriveAtService, arriveHearse, deceasedInHouse, dispatchPickups, hasPendingPickup,
  initializeMemberServices, initializeServices, scheduleServices, synchronizeServices
} from './services.js';
import {
  arriveHouseholdMove, countStreetAdmission, initializeHouseholdLiving, planDailyRelocations, recordTruckPass,
  releaseRecoveredRooms, settleHouseholdRatings, streetAllowsAdmission, streetRating, synchronizeRelocations, updateLiving
} from './living.js';

import { PLANTS, advanceIndustry, deliverCargo, factoryPower } from './industry.js';

const DAY = 2880;
const INITIAL_TIME = 720;
const ZONING_INTERVAL = 20;
const OPEN_SHOP = 840;
const CLOSE_SHOP = 2400;
const SHOPPING_TIME = 2040;
export const WORK_START = { industrial: 960, commercial: 1200, school: 960 };
const WORK_END = { industrial: 1920, commercial: 2160, school: 1800 };
const WORK_CAPACITY = { industrial: 4, commercial: 2, school: 1 };
const WATER = { industrial: 8, commercial: 2, school: 4, funeral: 4 };
const MAINTENANCE = { ...Object.fromEntries(Object.entries(PLANTS).map(([id, rule]) => [id, rule.maintenance])), pump: 20, industrial: 12, commercial: 8, school: 12, park: 4, funeral: 8, treatment: 8 };
const LABEL = { ...Object.fromEntries(Object.entries(PLANTS).map(([id, rule]) => [id, rule.name])), residential: '住宅', industrial: '工厂', commercial: '商店', pump: '泵站', school: '小学', park: '公园', funeral: '殡仪服务站', treatment: '污水处理站' };
const FACTORY_CAPACITY = 16;
const TRUCK_CAPACITY = 4;
const SHELF_TARGET = 4;
const STORE_PLANNING_CAPACITY = 8;
const WORK_PER_GOOD = 480;
const NEIGHBORS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const caches = new WeakMap();

function period(step) {
  const time = step + INITIAL_TIME;
  return { day: Math.floor(time / DAY) + 1, time: time % DAY, start: step - (time % DAY) };
}

function formatTime(step) {
  const { day, time } = period(step);
  return `第 ${day} 天 ${String(Math.floor(time / 120)).padStart(2, '0')}:${String(Math.floor(time / 2) % 60).padStart(2, '0')}`;
}

function key(position) {
  return position ? cellKey(position.x, position.y) : null;
}

function samePoint(a, b) {
  return Boolean(a && b && a.x === b.x && a.y === b.y && Boolean(a.deck) === Boolean(b.deck));
}

function random(simulation) {
  let seed = simulation.randomState;
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  simulation.randomState = seed >>> 0;
  return simulation.randomState / 4294967296;
}

function makeFamily(simulation, descriptors, initial = false) {
  const id = simulation.nextFamilyId++;
  const family = {
    id, initial, state: 'candidate', buildingId: null, suite: null,
    reservedNetworkId: null, trip: null, car: null, boughtDay: null,
    failedDays: 0, waitSince: null, shopId: null, shopperId: null,
    admittedStep: null, arrivedStep: null, transition: false,
    members: descriptors.map(([age, role, birthday], index) => ({
      id: `${id}-${index + 1}`, age, role,
      birthdayOffset: birthday ?? 1 + Math.floor(random(simulation) * 7),
      birthdayDay: null, jobId: null, shift: null, trip: null, position: null, workHistory: null
    }))
  };
  const hasCar = initial ? descriptors[0][1] === 'worker' : random(simulation) < 0.5;
  if (hasCar) family.car = { position: null, memberId: null };
  initializeHouseholdLiving(family);
  for (const [index, member] of family.members.entries()) {
    const lifespan = 78 + ((simulation.randomState + id * 101 + index * 29) % 15);
    initializeMemberServices(member, Math.max(member.age + 1, lifespan));
    member.parentIds = member.role === 'child' ? [family.members[0].id] : [];
    member.partnerId = null;
  }
  const partner = family.members.find(member => member.role === 'caregiver');
  if (partner && family.members[0].role === 'worker') {
    partner.partnerId = family.members[0].id;
    family.members[0].partnerId = partner.id;
  }
  family.registeredMembers = family.members.map(({ id: memberId, age, role }) => ({ id: memberId, age, role }));
  simulation.families.push(family);
  return family;
}

export function initializeSimulation(city) {
  initializeServices(city);
  if (city.simulation) return city;
  const simulation = {
    completedStep: city.step,
    randomState: (Number(city.seed) >>> 0) || 0x917acff1,
    nextFamilyId: 1,
    nextOrderId: 1,
    families: [],
    orders: [],
    trucks: [],
    days: [],
    junctions: {},
    pendingGroup: [],
    candidateDay: 1,
    lastTransitionStep: null,
    firstDeliveryStep: null,
    firstSaleStep: null,
    firstSale: null,
    positiveDays: 0,
    milestoneStep: null,
    totals: { produced: 0, delivered: 0, sold: 0, cleared: 0 }
  };
  city.simulation = simulation;
  makeFamily(simulation, [[35 + Math.floor(random(simulation) * 15), 'worker'], [17, 'child', 5]], true);
  makeFamily(simulation, [[64, 'worker', 7]], true);
  makeFamily(simulation, [[65 + Math.floor(random(simulation) * 16), 'retired']], true);
  makeFamily(simulation, [[65 + Math.floor(random(simulation) * 16), 'retired']], true);
  return city;
}

function addOrdinaryCandidates(city, day) {
  const simulation = city.simulation;
  if (simulation.candidateDay === day) return;
  simulation.candidateDay = day;
  const waiting = simulation.families.filter(family => family.state === 'candidate' && !family.initial).length;
  for (let i = waiting; i < 2; i += 1) {
    if (simulation.fixtureCandidates) {
      const candidate = simulation.fixtureCandidates.shift();
      if (!candidate) break;
      const family = makeFamily(simulation, candidate.members);
      family.registeredStep = city.step;
      if (candidate.hasCar === false) family.car = null;
      continue;
    }
    if (!simulation.pendingGroup.length) {
      const sizes = [1, 1, 2, 2, 2, 2, 3, 3, 4, 4];
      for (let j = sizes.length - 1; j > 0; j -= 1) {
        const other = Math.floor(random(simulation) * (j + 1));
        [sizes[j], sizes[other]] = [sizes[other], sizes[j]];
      }
      simulation.pendingGroup = sizes;
    }
    const size = simulation.pendingGroup.shift();
    const age = 22 + Math.floor(random(simulation) * 40);
    const members = [[age, 'worker']];
    for (let j = 1; j < size; j += 1) {
      const kind = random(simulation);
      if (kind < 0.55) members.push([Math.floor(random(simulation) * Math.min(18, age - 17)), 'child']);
      else if (kind < 0.8) members.push([18 + Math.floor(random(simulation) * 40), 'caregiver']);
      else members.push([65 + Math.floor(random(simulation) * 16), 'retired']);
    }
    const registered = makeFamily(simulation, members);
    registered.registeredStep = city.step;
  }
}

export function configureFixtureCandidates(city, initial, candidates) {
  initializeSimulation(city);
  if (city.step !== 0 || city.simulation.families.some(family => family.state !== 'candidate')) {
    throw new Error('Fixture candidates must be supplied before the city clock starts');
  }
  city.simulation.families = [];
  city.simulation.nextFamilyId = 1;
  for (const members of initial) makeFamily(city.simulation, members, true);
  city.simulation.fixtureCandidates = structuredClone(candidates);
}

function topology(city) {
  const saved = caches.get(city);
  if (saved?.roads === city.roads && saved?.pipes === city.pipes && saved.canals === city.canals && saved?.buildings === city.buildings) return saved;
  const context = {
    roads: city.roads, pipes: city.pipes, canals: city.canals, buildings: city.buildings,
    connected: getRoadConnections(city), networks: getWaterNetworks(city),
    routes: new Map(), markets: new Map(), degrees: new Map()
  };
  const buildings = new Map(city.buildings.map(building => [building.id, building]));
  context.byId = buildings;
  caches.set(city, context);
  return context;
}

function routeBetween(city, from, to) {
  if (!from || !to || !hasRoad(city.roads, from) || !hasRoad(city.roads, to)) return null;
  const context = topology(city);
  const routeKey = `${roadKey(from)}/${roadKey(to)}`;
  if (!context.routes.has(routeKey)) context.routes.set(routeKey, getRoadRoute(city, from, to));
  return context.routes.get(routeKey);
}

function serviceBridge(city) {
  return {
    building: id => topology(city).byId.get(id),
    route: (from, to) => routeBetween(city, from, to),
    vehicleSteps: (from, to) => getVehicleTravel(city, from, to).steps,
    hasWater: building => (waterState(city).points.get(building.id)?.received ?? 0) > 0,
    schoolSeats: school => Math.floor(12 * (waterState(city).points.get(school.id)?.received ?? 0) / WATER.school),
    begin: (owner, kind, target, mode, from) => {
      const transit = kind === 'park' ? planTransit(city, from, target.roadCell) : null;
      if (!transit || !beginTransitTrip(city, owner, kind, target, transit)) {
        beginTrip(city, owner, kind, target.id, target.roadCell, mode, from);
      }
    },
    sendHome: (family, member) => sendHome(city, family, member),
    clock: () => period(city.step),
    water: building => waterState(city).points.get(building.id),
    capacity: building => capacityAt(city, building),
    invalidateWater: () => { topology(city).water = null; },
    clearPurchase: family => releasePurchase(city, family),
    stopActivity: (family, member, releaseJob) => cancelMemberActivity(city, family, member, releaseJob),
    startExit: (family, from) => beginTrip(city, family, 'leave', null, getOutsideEntry(city), 'walk', from),
    split: (family, member, destination, suite) => splitHousehold(city, family, member, destination, suite),
    leave: family => departHousehold(city, family),
    samePoint
  };
}

function marketFor(city, point) {
  if (!hasRoad(city.roads, point)) return null;
  const { markets } = topology(city);
  const start = roadKey(point);
  if (!markets.has(start)) {
    const pending = [point];
    markets.set(start, start);
    for (const point of pending) {
      for (const cell of getRoadNeighbors(city.roads, point, city.mapId)) {
        const next = roadKey(cell);
        if (markets.has(next)) continue;
        markets.set(next, start);
        pending.push(cell);
      }
    }
  }
  return markets.get(start);
}

function waterState(city) {
  const context = topology(city);
  if (context.water) return context.water;
  const { networks, byId } = context;
  const demand = new Map();
  const points = new Map();
  const quantities = new Map();
  for (const family of city.simulation.families) {
    if (family.state !== 'resident' && family.state !== 'reserved') continue;
    const quantitiesAtAddress = quantities.get(family.buildingId) ?? { actual: 0, reserved: 0 };
    if (family.state === 'resident') quantitiesAtAddress.actual += family.members.length;
    else quantitiesAtAddress.reserved += family.members.length;
    quantities.set(family.buildingId, quantitiesAtAddress);
    const move = family.relocation;
    if (move?.buildingId != null && move.water > 0) {
      const destination = quantities.get(move.buildingId) ?? { actual: 0, reserved: 0 };
      destination.reserved += move.water;
      quantities.set(move.buildingId, destination);
    }
  }
  for (const building of byId.values()) {
    const { actual = 0, reserved = 0 } = quantities.get(building.id) ?? {};
    const needed = WATER[building.type] ?? actual;
    if (!needed && !reserved) continue;
    const connection = getWaterConnection(city, building.entrance, networks, {
      currentNetworkId: building.waterNetworkId,
      demandByNetwork: demand
    });
    const point = { id: connection?.networkId ?? null, needed, reserved, received: 0, reservedReceived: 0 };
    points.set(building.id, point);
    if (connection) demand.set(connection.networkId, (demand.get(connection.networkId) ?? 0) + needed + reserved);
  }
  for (const network of networks.networks) {
    let remaining = network.capacity;
    const suppliedPoints = [...points].filter(([, point]) => point.id === network.id);
    const distribute = (entries, amountField, outputField) => {
      const required = entries.reduce((sum, [, point]) => sum + point[amountField], 0);
      const share = required ? Math.min(1, remaining / required) : 0;
      for (const [, point] of entries) point[outputField] = point[amountField] * share;
      remaining = Math.max(0, remaining - required);
    };
    const residential = suppliedPoints.filter(([id]) => byId.get(id).type === 'residential');
    distribute(residential, 'needed', 'received');
    distribute(residential, 'reserved', 'reservedReceived');
    const businessPoints = ([id]) => ['industrial', 'commercial'].includes(byId.get(id).type);
    distribute(suppliedPoints.filter(entry => byId.get(entry[0]).type !== 'residential' && !businessPoints(entry)), 'needed', 'received');
    distribute(suppliedPoints.filter(businessPoints), 'needed', 'received');
  }
  context.water = { demand, points };
  return context.water;
}

function capacityAt(city, lot, water = waterState(city)) {
  const connection = getWaterConnection(city, lot.entrance, topology(city).networks, {
    currentNetworkId: lot.waterNetworkId,
    demandByNetwork: water.demand
  });
  return {
    networkId: connection?.networkId ?? null,
    capacity: connection?.capacity ?? 0,
    free: connection ? Math.max(0, connection.capacity - (water.demand.get(connection.networkId) ?? 0)) : 0
  };
}

function clearReservation(city, family) {
  const building = topology(city).byId.get(family.buildingId);
  if (building?.suites[family.suite] === family.id) building.suites[family.suite] = null;
  family.state = 'candidate';
  family.buildingId = null;
  family.suite = null;
  family.reservedNetworkId = null;
  family.trip = null;
  family.admittedStep = null;
  family.transition = false;
  topology(city).water = null;
}

function reserveFamily(city, family, building, index, networkId, transition) {
  family.state = 'reserved';
  family.buildingId = building.id;
  family.suite = index;
  family.reservedNetworkId = networkId;
  family.admittedStep = city.step;
  family.transition = transition;
  building.waterNetworkId = networkId;
  building.suites[index] = family.id;
  if (!family.initial) countStreetAdmission(city, building, period(city.step).day);
  topology(city).water = null;
}

function householdDemand(city, market, includeReserved) {
  const { byId } = topology(city);
  return city.simulation.families.filter(family =>
    (family.state === 'resident' || (includeReserved && family.state === 'reserved')) &&
    marketFor(city, byId.get(family.buildingId)?.roadCell) === market
  );
}

function workersIn(city, buildingId) {
  return city.simulation.families.flatMap(family =>
    family.state === 'resident' ? family.members.filter(member => member.jobId === buildingId) : []
  );
}

function availableJobs(city, lot) {
  const { byId } = topology(city);
  const market = marketFor(city, lot.roadCell);
  const railEmployment = city.transit?.lines.some(line => railMode(line.mode) && line.status === 'operating')
    ? employmentMarkets(city) : null;
  const connectedMarket = railEmployment?.(lot.roadCell);
  const reachable = (from, to) => marketFor(city, from) === marketFor(city, to)
    || Boolean(railEmployment && railEmployment(from) === connectedMarket && railEmployment(to) === connectedMarket
      && planTransit(city, from, to, { groundDuration: Infinity }));
  const openings = [];
  let jobs = 0;
  for (const building of byId.values()) {
    if (!WORK_START[building.type] || !reachable(lot.roadCell, building.roadCell)) continue;
    const free = WORK_CAPACITY[building.type] - workersIn(city, building.id).length;
    if (free > 0) {
      jobs += free;
      openings.push(building.roadCell);
    }
  }
  if (!jobs) return 0;
  for (const family of city.simulation.families) {
    if (family.state !== 'resident' && !(family.state === 'reserved' && !family.initial)) continue;
    const seeking = family.members.filter(member => member.role === 'worker' && member.jobId === null).length;
    if (!seeking) continue;
    const home = byId.get(family.buildingId)?.roadCell;
    if (marketFor(city, home) === market || railEmployment && openings.some(point => reachable(home, point))) jobs -= seeking;
    if (jobs <= 0) return 0;
  }
  return Math.max(0, jobs);
}

function needsRestart(city) {
  const families = city.simulation.families;
  return !families.some(family => family.state === 'resident' || family.state === 'reserved')
    && families.some(family => family.arrivedStep != null);
}

function migrationReason(city, family, lot, restart = needsRestart(city)) {
  if (restart) return { allowed: family.members.some(member => member.role === 'worker'), transition: false };
  if (family.initial) return { allowed: true, transition: false };
  const { time, day } = period(city.step);
  if (time < INITIAL_TIME || !streetAllowsAdmission(city, lot, day)) return { allowed: false, transition: false };
  const market = marketFor(city, lot.roadCell);
  if (availableJobs(city, lot) > 0) return { allowed: true, transition: false };
  const { byId } = topology(city);
  const hasStore = [...byId.values()].some(building => building.type === 'commercial' &&
    building.status === 'open' && marketFor(city, building.roadCell) === market);
  const simulation = city.simulation;
  const transitionInProgress = simulation.families.some(candidate => candidate.state === 'reserved' && candidate.transition);
  const transitionAvailable = simulation.lastTransitionStep === null || city.step - simulation.lastTransitionStep >= 3 * DAY;
  return { allowed: hasStore && !transitionInProgress && transitionAvailable, transition: true };
}

function startBuilding(city, zone) {
  const building = createBuilding(city, zone);
  if (!building) return null;
  const cost = getZoneSubsidy(city, zone.type);
  building.status = 'construction';
  building.paid = cost;
  building.finishStep = city.step + ZONING_INTERVAL;
  recordTransaction(city, { category: 'construction', label: `${LABEL[zone.type]}开发补助`, amount: -cost });
  return building;
}

function zoneAvailable(city, zone) {
  return zone.complete && zone.buildingId === null && canFundZone(city, zone) &&
    city.money >= getZoneSubsidy(city, zone.type) && topology(city).connected.has(key(zone.roadCell));
}

function approveHousing(city) {
  const candidates = city.simulation.families.filter(family => family.state === 'candidate');
  if (!candidates.length) return false;
  let restart = needsRestart(city);
  let changed = false;
  const housing = city.buildings.filter(building => building.type === 'residential');
  const lots = city.zones.filter(zone => zone.type === 'residential' && zoneAvailable(city, zone));
  for (const lot of [...housing, ...lots]) {
    if (!topology(city).connected.has(key(lot.roadCell))) continue;
    const buildingExists = Boolean(lot.suites);
    let building = buildingExists ? lot : null;
    const suites = building?.suites ?? [null, null];
    for (let index = 0; index < suites.length; index += 1) {
      if (suites[index] !== null || building?.reservedSuites[index] != null || building?.vacancyReasons[index] != null && !restart) continue;
      const { networkId, free } = capacityAt(city, lot);
      let admission;
      const candidate = candidates.find(family => {
        if (family.state !== 'candidate' || family.members.length > free) return false;
        admission = migrationReason(city, family, lot, restart);
        return admission.allowed;
      });
      if (!candidate) continue;
      if (!building) {
        if (!zoneAvailable(city, lot)) break;
        building = startBuilding(city, lot);
        if (!building) break;
        building.suites = suites;
        building.residents = 0;
        building.reservedSuites = [null, null];
        building.vacancyReasons = [null, null];
      }
      building.vacancyReasons[index] = null;
      reserveFamily(city, candidate, building, index, networkId, admission.transition);
      restart = false;
      changed = true;
    }
  }
  return changed;
}

function businessNeed(city, zone) {
  const market = marketFor(city, zone.roadCell);
  if (!market) return '入口未接道路';
  const buildings = city.buildings.filter(building => marketFor(city, building.roadCell) === market);
  const existing = buildings.filter(building => building.type === zone.type);
  const actual = householdDemand(city, market, false);
  const planned = householdDemand(city, market, true);
  if (zone.type === 'commercial') {
    if (!existing.length) return actual.length ? '' : '等待家庭入住后产生购物需求';
    return planned.length > existing.length * STORE_PLANNING_CAPACITY ? '' : '现有和在建商店可覆盖本区家庭';
  }
  const jobseekers = actual.some(family => family.members.some(member => member.role === 'worker' && member.jobId === null));
  if (!jobseekers) return '等待本区求职者';
  if (!existing.length) return '';
  if (!buildings.some(building => building.type === 'commercial') &&
    !city.zones.some(lot => lot.type === 'commercial' && lot.complete && marketFor(city, lot.roadCell) === market)) return '等待可达零售点';
  const gap = planned.length - existing.length * STORE_PLANNING_CAPACITY;
  if (gap <= 0) return '本区现有及在建工厂可满足预计需求';
  const warehouses = existing.reduce((sum, factory) => sum + (factory.stock ?? 0), 0);
  return warehouses >= gap * 3 ? '先消化已有工厂库存' : '';
}

function approveBusinesses(city) {
  for (const lot of city.zones) {
    if (!WORK_START[lot.type] || !zoneAvailable(city, lot) || businessNeed(city, lot)) continue;
    const { networkId, free } = capacityAt(city, lot);
    if (free < WATER[lot.type]) continue;
    const building = startBuilding(city, lot);
    if (building) building.waterNetworkId = networkId;
  }
}

function finishBuildings(city) {
  let businessChanged = false;
  for (const building of city.buildings) {
    if (building.status !== 'construction' || building.finishStep > city.step) continue;
    building.status = 'open';
    if (building.type === 'industrial') {
      building.stock = 0;
      building.progress = 0;
      city.simulation.trucks.push({
        id: building.id, factoryId: building.id, origin: building.roadCell,
        factoryAddress: building.address, factoryPosition: building.entrance,
        position: building.roadCell, shipment: null, trip: null, retiring: false
      });
    } else if (building.type === 'commercial') {
      building.stock = 0;
      building.batches = [];
      building.serviceDay = null;
      building.serviceLimit = 0;
      building.serviceUsed = 0;
    }
    if (WORK_START[building.type]) businessChanged = true;
  }
  return businessChanged;
}

export function openFixtureBuildings(city, buildings) {
  initializeSimulation(city);
  for (const building of buildings) {
    if (building.status !== 'construction' || !city.buildings.includes(building)) throw new Error('Fixture requires an active construction lot');
    building.finishStep = city.step;
    if (building.type === 'residential') {
      building.suites ??= [null, null];
      building.residents ??= 0;
      building.reservedSuites ??= [null, null];
      building.vacancyReasons ??= [null, null];
    }
  }
  finishBuildings(city);
  resetServices(city, period(city.step).day);
  synchronizeCity(city);
}

export function seedFixtureHousehold(city, { buildingId, suite, members }) {
  const building = topology(city).byId.get(buildingId);
  if (building?.type !== 'residential' || building.status !== 'open' || ![0, 1].includes(suite) || building.suites[suite] !== null) {
    throw new Error('Fixture requires a vacant, finished home');
  }
  const { free, networkId } = capacityAt(city, building);
  if (!Array.isArray(members) || !members.length || members.length > 4 || !networkId || free < members.length) {
    throw new Error('Fixture requires a household of one to four members and enough water');
  }
  const family = makeFamily(city.simulation, members);
  reserveFamily(city, family, building, suite, networkId, false);
  bringFamilyHome(city, family);
  return family;
}

export function seedFixtureStock(city, factoryId, quantity) {
  const building = topology(city).byId.get(factoryId);
  if (building?.type !== 'industrial' || building.status !== 'open' || !Number.isSafeInteger(quantity) || quantity < 0 ||
    building.stock + quantity > FACTORY_CAPACITY) throw new Error('Fixture stock exceeds available factory storage');
  building.stock += quantity;
  city.simulation.totals.produced += quantity;
}

export function seedFixtureStoreStock(city, storeId, factoryId, quantity) {
  const store = topology(city).byId.get(storeId);
  const factory = topology(city).byId.get(factoryId);
  if (store?.type !== 'commercial' || store.status !== 'open' || factory?.type !== 'industrial' ||
    !Number.isSafeInteger(quantity) || quantity <= 0 || store.stock + quantity > 8) throw new Error('Fixture stock exceeds available shelves');
  store.stock += quantity;
  store.batches.push({ factoryId, factoryAddress: factory.address, factoryPosition: factory.entrance, deliveryStep: city.step, quantity });
  city.simulation.totals.produced += quantity;
  city.simulation.totals.delivered += quantity;
  city.simulation.firstDeliveryStep ??= city.step;
  recordTransaction(city, { category: 'income', label: '工业交付税', amount: quantity * 2 });
}

export function seedFixtureFreight(city, factoryId, storeId, quantity) {
  const { byId } = topology(city);
  const factory = byId.get(factoryId);
  const store = byId.get(storeId);
  const truck = city.simulation.trucks.find(vehicle => vehicle.factoryId === factoryId);
  const outstanding = city.simulation.orders.filter(order => order.storeId === storeId).reduce((sum, order) => sum + order.remaining, 0);
  if (!truck || truck.trip || truck.shipment || store?.type !== 'commercial' || store.status !== 'open' ||
    !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > TRUCK_CAPACITY || quantity > factory.stock ||
    quantity + outstanding + store.stock > 8 || !routeBetween(city, truck.position, store.roadCell)) {
    throw new Error('Fixture requires an idle truck, available stock, and reachable receiving space');
  }
  const order = { id: city.simulation.nextOrderId++, storeId, remaining: quantity, reserved: quantity, createdStep: city.step };
  city.simulation.orders.push(order);
  factory.stock -= quantity;
  truck.shipment = { orderId: order.id, quantity, deliveryQuantity: quantity };
  beginTrip(city, truck, 'delivery', store.id, store.roadCell, 'truck', truck.position);
  return truck;
}

export function beginTrip(city, owner, kind, targetId, target, mode, from) {
  const freight = mode === 'truck' && ['delivery', 'return', 'unload'].includes(kind);
  const route = mode === 'walk' || mode === 'transit' ? routeBetween(city, from, target)
    : getVehicleTravel(city, from, target, freight).route;
  owner.position = from;
  owner.trip = {
    kind, targetId, target, mode, origin: from,
    route: route ?? [], index: 0, history: [],
    waiting: route === null, waitingSince: route ? null : city.step, startedStep: city.step,
    nextMoveStep: city.step + (mode === 'walk' ? 2 : 1), onRoad: false
  };
}

function beginTransitTrip(city, member, kind, target, plan) {
  if (!startTransitPassenger(city, { memberId: member.id, kind, targetId: target.id,
    position: member.position, destination: target.roadCell, plan })) return false;

  beginTrip(city, member, kind, target.id, target.roadCell, 'transit', member.position);
  member.trip.waiting = true;
  member.trip.waitingSince = null;
  member.trip.route = [];
  return true;
}

function releasePurchase(city, family) {
  const member = family.members.find(person => person.id === family.shopperId);
  if (member?.trip?.kind === 'shop') member.trip = null;
  family.shopId = null;
  family.shopperId = null;
}

function completeSale(city, family, store) {
  const { day, time } = period(city.step);
  if (family.state !== 'resident' || family.boughtDay === day || !store || time > CLOSE_SHOP ||
    store.stock <= 0 || store.serviceUsed >= store.serviceLimit) {
    releasePurchase(city, family);
    return;
  }
  store.stock -= 1;
  const batch = store.batches[0];
  batch.quantity -= 1;
  if (!batch.quantity) store.batches.shift();
  store.serviceUsed += 1;
  family.boughtDay = day;
  family.failedDays = 0;
  family.waitSince = null;
  city.simulation.totals.sold += 1;
  if (city.simulation.firstSaleStep === null) {
    const { byId } = topology(city);
    const home = byId.get(family.buildingId);
    city.simulation.firstSaleStep = city.step;
    city.simulation.firstSale = {
      familyId: family.id, memberId: family.shopperId, storeId: store.id, storeAddress: store.address,
      homeAddress: home?.address ?? null, homePosition: home?.entrance ?? null,
      storePosition: store.entrance, factoryId: batch.factoryId, factoryAddress: batch.factoryAddress,
      factoryPosition: batch.factoryPosition ?? byId.get(batch.factoryId)?.entrance ?? null,
      deliveryStep: batch.deliveryStep, saleStep: city.step
    };
  }
  if (family.car?.memberId === family.shopperId) family.car.memberId = null;
  releasePurchase(city, family);
  recordTransaction(city, { category: 'income', label: '销售税', amount: 3 });
}

export function ensureOrders(city) {
  const { time } = period(city.step);
  if (time < OPEN_SHOP || time > CLOSE_SHOP) return;
  const { orders } = city.simulation;
  for (const store of city.buildings) {
    if (store.type !== 'commercial' || store.status !== 'open') continue;
    const outstanding = orders.reduce((sum, order) => order.storeId === store.id ? sum + order.remaining : sum, 0);
    const quantity = SHELF_TARGET - store.stock - outstanding;
    if (quantity > 0) orders.push({ id: city.simulation.nextOrderId++, storeId: store.id, remaining: quantity, reserved: 0, createdStep: city.step });
  }
}

function parkTruck(city, truck) {
  const factory = topology(city).byId.get(truck.factoryId);
  truck.trip = null;
  if (!factory || factory.status !== 'open') return;
  if (!samePoint(truck.position, factory.roadCell)) {
    beginTrip(city, truck, 'return', factory.id, factory.roadCell, 'truck', truck.position);
  }
}

function completeTruckTrip(city, truck, trip) {
  const simulation = city.simulation;
  const { byId } = topology(city);
  if (trip.kind === 'delivery') {
    const order = simulation.orders.find(order => order.id === truck.shipment?.orderId);
    const store = order ? byId.get(order.storeId) : null;
    if (store) {
      const quantity = truck.shipment.deliveryQuantity;
      order.remaining -= quantity;
      order.reserved -= quantity;
      store.stock += quantity;
      const factoryPosition = truck.factoryPosition ?? byId.get(truck.factoryId)?.entrance ?? null;
      store.batches.push({ factoryId: truck.factoryId, factoryAddress: truck.factoryAddress, factoryPosition, deliveryStep: city.step, quantity });
      truck.shipment.quantity -= quantity;
      if (truck.shipment.quantity) {
        truck.shipment.orderId = null;
        truck.shipment.deliveryQuantity = 0;
      } else {
        truck.shipment = null;
      }
      simulation.totals.delivered += quantity;
      simulation.firstDeliveryStep ??= city.step;
      recordTransaction(city, { category: 'income', label: '工业交付税', amount: quantity * 2 });
      if (!truck.shipment) parkTruck(city, truck);
    } else if (truck.shipment) {
      truck.shipment.orderId = null;
      truck.shipment.deliveryQuantity = 0;
    }
  } else if (trip.kind === 'unload') {
    const factory = byId.get(truck.factoryId);
    if (factory && truck.shipment && factory.stock + truck.shipment.quantity <= FACTORY_CAPACITY) {
      factory.stock += truck.shipment.quantity;
      truck.shipment = null;
    }
  }
}

function prepareMovement(city, owner, freight = false) {
  const trip = owner.trip;
  if (!trip) return;
  const target = ['moveIn', 'relocate', 'relocateReturn', 'split', 'work', 'home', 'shop', 'delivery',
    'return', 'unload', 'school', 'park', 'pickup', 'funeralReturn'].includes(trip.kind)
    ? topology(city).byId.get(trip.targetId)?.roadCell : trip.target;
  if (!target) return;
  const source = [owner.position, ...trip.route.slice(0, trip.index + 1).reverse(), ...trip.history.slice().reverse(), trip.origin]
    .find(position => hasRoad(city.roads, position));
  const remaining = trip.route.slice(trip.index);
  const valid = !trip.waiting && samePoint(target, trip.target) && remaining.every(point => hasRoad(city.roads, point));
  const restricted = freight && freightNeedsDetour(city, remaining);
  if (valid && !restricted) return;
  const route = trip.mode === 'walk' ? routeBetween(city, source, target) : getVehicleTravel(city, source, target, freight).route;
  if (valid && route?.length === remaining.length && route.every((cell, index) => samePoint(cell, remaining[index]))) return;
  const traversed = trip.route.slice(0, trip.index);
  if (!route && trip.waiting && !traversed.length && samePoint(source, owner.position)) return;
  owner.position = source ?? trip.origin;
  trip.history.push(...traversed);
  trip.target = target;
  trip.route = route ?? [];
  trip.index = 0;
  trip.waiting = !route;
  trip.waitingSince = route ? null : trip.waitingSince ?? city.step;
  trip.onRoad = trip.onRoad && Boolean(source);
}

function activeMovers(city) {
  const { families, trucks } = city.simulation;
  const active = [];
  for (const cargo of city.industry?.shipments ?? []) if (cargo.trip) active.push({ owner: cargo, cargo });
  for (const truck of trucks) if (truck.trip) active.push({ owner: truck, truck });
  for (const bus of getTransitVehicles(city)) if (bus.trip?.mode === 'bus') active.push({ owner: bus, bus });
  for (const hearse of city.services.hearses) if (hearse.trip) active.push({ owner: hearse, hearse });
  for (const family of families) {
    if (family.trip) active.push({ owner: family, family });
    if (family.state !== 'resident') continue;
    for (const member of family.members) if (member.trip && member.trip.mode !== 'transit') active.push({ owner: member, family, member });
  }
  return active;
}

function bringFamilyHome(city, family) {
  const house = topology(city).byId.get(family.buildingId);
  if (!house || family.state !== 'reserved') return;
  family.state = 'resident';
  family.arrivedStep = city.step;
  family.reservedNetworkId = null;
  family.waitSince = null;
  if (family.transition) city.simulation.lastTransitionStep = city.step;
  for (const member of family.members) {
    member.position = house.roadCell;
    member.birthdayDay = period(city.step).day + member.birthdayOffset - 1;
    if (member.age >= 6 && member.age <= 17) member.schoolRequestedStep = city.step;
  }
  if (family.car) family.car.position = house.roadCell;
  house.residents += family.members.length;
  city.population += family.members.length;
  topology(city).water = null;
}

function completeMemberTrip(city, family, member, trip) {
  if (trip.mode === 'car' && family.car) {
    family.car.position = member.position;
    family.car.memberId = null;
  }
  if (trip.kind === 'work' && member.shift) {
    member.shift.status = 'atWork';
    member.shift.arrivedStep = city.step;
    member.workHistory = {
      origin: trip.origin, targetId: trip.targetId, mode: trip.mode, duration: city.step - trip.startedStep
    };
  }
  if (trip.kind === 'school' || trip.kind === 'park') {
    arriveAtService(city, family, member, trip, period(city.step), serviceBridge(city));
    return;
  }
  if (trip.kind !== 'shop') return;
  completeSale(city, family, topology(city).byId.get(trip.targetId));
  const house = topology(city).byId.get(family.buildingId);
  if (house && !samePoint(member.position, house.roadCell)) {
    beginTrip(city, member, 'home', house.id, house.roadCell, 'walk', member.position);
  }
}

function advanceMover(city, mover) {
  const { owner, family, member, truck, hearse, bus, cargo } = mover;
  const trip = owner.trip;
  if (trip.index < trip.route.length - 1) {
    if (trip.mode !== 'walk' && trip.onRoad) {
      recordRoadPass(city, owner.position, { waiting: Math.max(0, city.step - trip.nextMoveStep), truck: Boolean(truck || cargo),
        next: trip.route[trip.index + 1] });
    }
    trip.index += 1;
    owner.position = trip.route[trip.index];
    trip.onRoad = true;
    trip.nextMoveStep = city.step + (trip.mode === 'walk' ? 2 : 1);
    if (trip.mode !== 'walk' && trip.index === trip.route.length - 1) recordRoadPass(city, owner.position, { truck: Boolean(truck || cargo) });
    if (trip.mode === 'car') family.car.position = owner.position;
    if (truck || cargo) recordTruckPass(city, trip, owner.position, period(city.step), serviceBridge(city));
  }
  if (trip.index < trip.route.length - 1) return false;
  owner.trip = null;
  if (cargo) deliverCargo(city, cargo, recordTransaction);
  else if (truck) completeTruckTrip(city, truck, trip);
  else if (bus) arriveTransitVehicle(city, bus);
  else if (hearse) arriveHearse(city, hearse, trip, serviceBridge(city));
  else if (member) completeMemberTrip(city, family, member, trip);
  else if (trip.kind === 'moveIn') bringFamilyHome(city, family);
  else arriveHouseholdMove(city, family, trip, serviceBridge(city));
  return true;
}

function degree(city, point) {
  const context = topology(city);
  const id = roadKey(point);
  if (!context.degrees.has(id)) {
    context.degrees.set(id, getRoadNeighbors(city.roads, point, city.mapId).length);
  }
  return context.degrees.get(id);
}

function heading(from, to) {
  return NEIGHBORS.findIndex(([dx, dy]) => from.x + dx === to.x && from.y + dy === to.y);
}

function roadSlot(point, direction) {
  return `${roadKey(point)}:${direction}`;
}

function moveTraffic(city) {
  const pending = [];
  const occupied = new Set();
  const junctions = city.simulation.junctions;
  const closed = railCrossings(city);
  let arrivals = false;
  for (const mover of activeMovers(city)) {
    const trip = mover.owner.trip;
    if (trip.mode === 'walk') {
      if (!trip.waiting && city.step >= trip.nextMoveStep) {
        const arrived = advanceMover(city, mover);
        if (arrived && !mover.member) arrivals = true;
      }
      continue;
    }
    const current = mover.owner.position;
    const previous = trip.route[trip.index - 1] ?? trip.history.at(-1);
    const currentSlot = trip.onRoad && previous && current ? roadSlot(current, heading(previous, current)) + '/' + (trip.lane ?? 0) : null;
    if (currentSlot) occupied.add(currentSlot);
    if (trip.waiting || city.step < trip.nextMoveStep) continue;
    const next = trip.route[trip.index + 1];
    if (next && !next.deck && closed.has(key(next))) continue;
    const direction = next ? heading(current, next) : -1;
    const intersection = next && degree(city, next) >= 3 ? key(next) : null;
    const road = next && city.roads[key(next)];
    if (intersection && (road.signal ?? degree(city, next) >= 4) && signalColor(city.step, next, direction % 2) !== 'green') continue;
    const laneCount = next ? directionalLanes(road, next.deck) : 1;
    const order = intersection ? (direction - (junctions[intersection] ?? -1) + 3) % 4 : 0;
    const arrival = trip.onRoad ? trip.nextMoveStep - 1 : trip.startedStep;
    pending.push({ mover, currentSlot, intersection, order, direction, arrival, laneCount, destinationSlot: next ? roadSlot(next, direction) : null });
  }
  pending.sort((a, b) => a.arrival - b.arrival || a.order - b.order || a.mover.owner.trip.startedStep - b.mover.owner.trip.startedStep);
  const passed = new Set();
  let moved = true;
  while (moved && pending.length) {
    moved = false;
    for (let index = 0; index < pending.length; index += 1) {
      const movement = pending[index];
      if (passed.has(movement.intersection)) continue;
      let lane = 0;
      while (lane < movement.laneCount && occupied.has(movement.destinationSlot + '/' + lane)) lane++;
      if (lane === movement.laneCount) continue;
      movement.mover.owner.trip.lane = lane;
      occupied.delete(movement.currentSlot);
      if (movement.intersection) {
        passed.add(movement.intersection);
        junctions[movement.intersection] = movement.direction;
      }
      const arrived = advanceMover(city, movement.mover);
      if (!arrived) occupied.add(movement.destinationSlot + '/' + lane);
      pending.splice(index, 1);
      index -= 1;
      moved = true;
    }
  }
  const occupiedCrossings = new Set();
  if (closed.size) for (const slot of occupied) {
    const point = slot.split(':')[0];
    if (closed.has(point)) occupiedCrossings.add(point);
  }
  return { arrivals, occupiedCrossings };
}

export function assignFreight(city) {
  const simulation = city.simulation;
  const { byId } = topology(city);
  for (const order of simulation.orders) {
    if (order.remaining <= order.reserved) continue;
    const store = byId.get(order.storeId);
    if (!store) continue;
    const choices = [];
    for (const [index, truck] of simulation.trucks.entries()) {
      if (truck.trip || truck.shipment?.orderId != null) continue;
      const factory = byId.get(truck.factoryId);
      if (!truck.shipment && (!factory || !factory.stock || !samePoint(truck.position, factory.roadCell))) continue;
      const travel = getFreightRoute(city, truck.position, store.roadCell);
      if (travel.route) choices.push({ truck, factory, loaded: Boolean(truck.shipment), steps: travel.steps, index });
    }
    choices.sort(compareFreightSources);
    for (const { truck, factory } of choices) {
      const toShip = Math.min(order.remaining - order.reserved, truck.shipment?.quantity ?? factory.stock, TRUCK_CAPACITY);
      // 一辆车运一笔订单。原单取消后可以分批交付剩余车载货。
      if (toShip <= 0) break;
      if (truck.shipment) {
        truck.shipment.orderId = order.id;
        truck.shipment.deliveryQuantity = toShip;
      } else {
        factory.stock -= toShip;
        truck.shipment = { orderId: order.id, quantity: toShip, deliveryQuantity: toShip };
      }
      order.reserved += toShip;
      beginTrip(city, truck, 'delivery', store.id, store.roadCell, 'truck', truck.position);
    }
  }
  for (const truck of simulation.trucks) {
    if (!truck.shipment || truck.trip) continue;
    const factory = byId.get(truck.factoryId);
    if (factory && factory.stock + truck.shipment.quantity <= FACTORY_CAPACITY &&
      getFreightRoute(city, truck.position, factory.roadCell).route) {
      beginTrip(city, truck, 'unload', factory.id, factory.roadCell, 'truck', truck.position);
    }
  }
  simulation.orders = simulation.orders.filter(order => order.remaining > 0);
  simulation.trucks = simulation.trucks.filter(truck => !truck.retiring || truck.shipment);
}

function commutePlan(city, family, member, destination) {
  const distance = getRoadDistance(city, member.position, destination.roadCell);
  const reachableByRoad = Number.isFinite(distance);
  const mode = reachableByRoad && distance > 6 && family.car?.memberId === null &&
    samePoint(family.car.position, member.position) ? 'car' : 'walk';
  const remembered = member.workHistory;
  const duration = !reachableByRoad ? Infinity : remembered?.mode === mode && remembered.targetId === destination.id &&
    samePoint(remembered.origin, member.position) ? remembered.duration
      : mode === 'car' ? getVehicleTravel(city, member.position, destination.roadCell).steps : distance * 2;
  const { start } = period(city.step);
  const transit = planTransit(city, member.position, destination.roadCell, {
    arriveBy: start + WORK_START[destination.type] - 4,
    groundDuration: duration + (mode === 'walk' ? 4 : 0),
  });
  if (transit) return { mode: 'transit', duration: transit.duration, transit };
  return reachableByRoad ? { mode, duration } : null;
}

function employmentMarkets(city) {
  const parents = new Map();
  const root = market => {
    while (parents.has(market)) market = parents.get(market);
    return market;
  };
  const stations = new Map((city.transit?.stations ?? []).map(stop => [stop.id, stop]));
  for (const line of city.transit?.lines ?? []) {
    if (!railMode(line.mode) || line.status !== 'operating') continue;
    for (const stops of [line.stopIds, line.pendingStopIds].filter(Boolean)) {
      let first = null;
      for (const id of stops) {
        const market = root(marketFor(city, stationEntrance(stations.get(id), line.mode)));
        if (!market) continue;
        if (first === null) first = market;
        else if (first !== market) parents.set(market, first);
      }
    }
  }
  return point => root(marketFor(city, point));
}

const staffingForecasts = new WeakMap();

function expectedSales(city, households, rows, workplaces, assignments) {
  let forecast = staffingForecasts.get(rows);
  if (!forecast) {
    forecast = createStaffingForecast(city, households, workplaces, {
      clock: period(city.step),
      rules: {
        open: OPEN_SHOP, close: CLOSE_SHOP, shopping: SHOPPING_TIME, workStart: WORK_START, workEnd: WORK_END,
        shelfTarget: SHELF_TARGET, shelfCapacity: 8, truckCapacity: TRUCK_CAPACITY,
        factoryCapacity: FACTORY_CAPACITY, workPerGood: WORK_PER_GOOD
      },
      building: id => topology(city).byId.get(id),
      water: factory => factoryPower(city, factory) * (waterState(city).points.get(factory.id)?.received ?? 0) / WATER.industrial,
      walkingSteps: (from, to) => getRoadDistance(city, from, to) * 2,
      freightTravel: (from, to) => getFreightRoute(city, from, to),
      routeSteps: path => getVehicleTravelSteps(city, path)
    });
    staffingForecasts.set(rows, forecast);
  }
  return forecast(rows, assignments);
}

function* planJobs(city) {
  const { day, start, time } = period(city.step);
  const { byId } = topology(city);
  const markets = new Map();
  const employmentMarket = employmentMarkets(city);
  for (const building of city.buildings) {
    if (!WORK_START[building.type] || building.status !== 'open') continue;
    const market = employmentMarket(building.roadCell);
    if (!market) continue;
    if (!markets.has(market)) markets.set(market, []);
    markets.get(market).push(building);
  }
  for (const [market, workplaces] of markets) {
    const rows = [];
    const households = city.simulation.families.filter(family => family.state === 'resident'
      && employmentMarket(byId.get(family.buildingId)?.roadCell) === market);
    for (const family of households) {
      for (const member of family.members) {
        if (member.role !== 'worker') continue;
        const alreadyStarted = member.shift?.day === day && member.shift.status !== 'planned';
        rows.push({ family, member, plans: new Map(), fixed: Boolean(alreadyStarted || member.trip) });
      }
    }
    const assignments = new Map();
    const occupancy = new Map();
    const members = new Set(rows.map(row => row.member));
    for (const destination of workplaces) {
      occupancy.set(destination.id, workersIn(city, destination.id).filter(worker => !members.has(worker)).length);
    }
    const move = (member, target) => {
      const from = assignments.get(member);
      if (from) occupancy.set(from.id, occupancy.get(from.id) - 1);
      if (target) {
        assignments.set(member, target);
        occupancy.set(target.id, (occupancy.get(target.id) ?? 0) + 1);
      } else assignments.delete(member);
    };
    const planFor = (row, destination) => {
      if (!row.plans.has(destination.id)) row.plans.set(destination.id, commutePlan(city, row.family, row.member, destination));
      return row.plans.get(destination.id);
    };
    for (const [index, row] of rows.entries()) {
      const original = byId.get(row.member.jobId);
      if (original && workplaces.includes(original)) {
        planFor(row, original);
        move(row.member, original);
      }
      if ((index + 1) % 8 === 0) yield;
    }
    const choicesFor = row => workplaces.filter(target =>
      (occupancy.get(target.id) ?? 0) < WORK_CAPACITY[target.type] &&
      time < WORK_END[target.type] && target !== assignments.get(row.member) && planFor(row, target)
    ).sort((a, b) => ['industrial', 'commercial', 'school'].indexOf(a.type) - ['industrial', 'commercial', 'school'].indexOf(b.type) ||
      row.plans.get(a.id).duration - row.plans.get(b.id).duration);
    for (const row of rows) {
      if (row.fixed || assignments.has(row.member)) continue;
      let best = null;
      let bestSales = -1;
      for (const choice of choicesFor(row)) {
        move(row.member, choice);
        const sales = expectedSales(city, households, rows, workplaces, assignments);
        if (sales > bestSales) {
          best = choice;
          bestSales = sales;
        }
        move(row.member, null);
        yield;
      }
      if (best) move(row.member, best);
    }
    let score = expectedSales(city, households, rows, workplaces, assignments);
    yield;
    while (true) {
      let better = null;
      let nextScore = score;
      for (const row of rows) {
        if (row.fixed) continue;
        const original = assignments.get(row.member);
        if (!original) continue;
        for (const destination of choicesFor(row)) {
          move(row.member, destination);
          const sales = expectedSales(city, households, rows, workplaces, assignments);
          move(row.member, original);
          if (sales > nextScore) {
            nextScore = sales;
            better = { member: row.member, destination };
          }
          yield;
        }
      }
      if (!better) break;
      move(better.member, better.destination);
      score = nextScore;
    }
    for (const { member, fixed, plans } of rows) {
      if (fixed) continue;
      const destination = assignments.get(member);
      const plan = plans.get(destination?.id);
      if (!destination || time >= WORK_END[destination.type]) continue;
      member.jobId = destination.id;
      member.shift = {
        day, begin: start + WORK_START[destination.type], end: start + WORK_END[destination.type],
        departure: plan?.transit?.departureStep ?? start + WORK_START[destination.type] - (plan?.duration ?? 0) - 4,
        status: 'planned', arrivedStep: null, credited: 0
      };
    }
  }
}

export function assignJobs(city) {
  for (const _ of planJobs(city)) {
    // Node 和普通模拟步直接完成同一份排班工作。
  }
}

function sendHome(city, family, member) {
  const house = topology(city).byId.get(family.buildingId);
  if (!house || !member.position || samePoint(member.position, house.roadCell)) return;
  const homeRoute = routeBetween(city, member.position, house.roadCell);
  const hasCar = family.car?.memberId === null && samePoint(family.car.position, member.position);
  const mode = hasCar && (!homeRoute || homeRoute.length - 1 > 6) ? 'car' : 'walk';
  const groundDuration = mode === 'car' ? getVehicleTravel(city, member.position, house.roadCell).steps
    : homeRoute ? (homeRoute.length - 1) * 2 + 4 : Infinity;
  const transit = planTransit(city, member.position, house.roadCell, { groundDuration });
  if (transit && beginTransitTrip(city, member, 'home', house, transit)) return;
  if (mode === 'car') family.car.memberId = member.id;
  beginTrip(city, member, 'home', house.id, house.roadCell, mode, member.position);
}

function advanceShifts(city) {
  const { families } = city.simulation;
  const { byId } = topology(city);
  for (const family of families) {
    if (family.state !== 'resident' || family.trip) continue;
    for (const member of family.members) {
      const shift = member.shift;
      if (!shift || shift.status === 'complete') continue;
      if (city.step >= shift.end) {
        if (member.trip?.kind === 'work') {
          if (member.trip.mode === 'transit') cancelTransitPassenger(city, member.id);
          member.trip = null;
          if (family.car?.memberId === member.id) family.car.memberId = null;
        }
        shift.status = 'complete';
        if (!member.trip) sendHome(city, family, member);
      } else if (shift.status === 'planned' && !member.trip && city.step >= shift.departure) {
        const destination = byId.get(member.jobId);
        if (!destination) continue;
        const plan = commutePlan(city, family, member, destination);
        if (!plan) {
          shift.status = 'traveling';
          beginTrip(city, member, 'work', destination.id, destination.roadCell, 'walk', member.position);
          continue;
        }
        if (samePoint(member.position, destination.roadCell)) {
          shift.status = 'atWork';
          shift.arrivedStep = city.step;
        } else {
          if (plan.transit && plan.transit.departureStep > city.step) {
            shift.departure = plan.transit.departureStep;
            continue;
          }
          shift.status = 'traveling';
          if (plan.transit && beginTransitTrip(city, member, 'work', destination, plan.transit)) continue;
          if (plan.mode === 'car') family.car.memberId = member.id;
          beginTrip(city, member, 'work', destination.id, destination.roadCell, plan.mode === 'transit' ? 'walk' : plan.mode, member.position);
        }
      }
    }
  }
}

function resetServices(city, day) {
  for (const store of city.buildings) {
    if (store.type !== 'commercial' || store.status !== 'open' || store.serviceDay === day) continue;
    store.serviceDay = day;
    store.serviceLimit = 4;
    store.serviceUsed = 0;
  }
}

function produce(city) {
  const { byId } = topology(city);
  const activeFactories = new Map();
  for (const family of city.simulation.families) {
    if (family.state !== 'resident') continue;
    for (const member of family.members) {
      const shift = member.shift;
      if (shift?.status !== 'atWork' || city.step <= Math.max(shift.begin, shift.arrivedStep) || city.step > shift.end) continue;
      const workplace = byId.get(member.jobId);
      if (!workplace) continue;
      if (workplace.type === 'industrial') {
        activeFactories.set(workplace, (activeFactories.get(workplace) ?? 0) + 1);
      } else if (workplace.type === 'commercial') {
        shift.credited += 1;
        if (shift.credited % WORK_PER_GOOD === 0) workplace.serviceLimit += 1;
      }
    }
  }
  if (!activeFactories.size) return;
  const water = waterState(city);
  for (const [factory, workerCount] of activeFactories) {
    if (factory.stock >= FACTORY_CAPACITY) continue;
    factory.progress += workerCount * factoryPower(city, factory) * (water.points.get(factory.id)?.received ?? 0) / WATER.industrial;
    if (factory.progress + 1e-9 >= WORK_PER_GOOD) {
      factory.progress = Math.max(0, factory.progress - WORK_PER_GOOD);
      factory.stock += 1;
      city.simulation.totals.produced += 1;
    }
  }
}

function departFamilies(city) {
  const { byId } = topology(city);
  for (const family of city.simulation.families) {
    if (family.state !== 'reserved' || family.trip || family.admittedStep === city.step) continue;
    const house = byId.get(family.buildingId);
    const outside = getOutsideEntry(city);
    if (!house || house.status !== 'open' || !routeBetween(city, outside, house.roadCell)) continue;
    beginTrip(city, family, 'moveIn', house.id, house.roadCell, 'walk', outside);
  }
}

function shopChoices(city, family, stores) {
  const options = [];
  const { start } = period(city.step);
  for (const member of family.members) {
    if (member.age < 18 || member.trip || !member.position) continue;
    const atWork = member.shift?.status === 'atWork' && city.step < member.shift.end;
    for (const store of stores) {
      if (atWork && member.jobId !== store.id) continue;
      const route = routeBetween(city, member.position, store.roadCell);
      if (!route) continue;
      const distance = route.length - 1;
      if (city.step + distance * 2 <= start + CLOSE_SHOP) options.push({ store, member, distance });
    }
  }
  options.sort((a, b) => a.distance - b.distance || String(a.store.id).localeCompare(String(b.store.id)));
  return options[0] ?? null;
}

function dispatchShopping(city) {
  const { day, time } = period(city.step);
  if (time < SHOPPING_TIME) return;
  const families = city.simulation.families.filter(family => family.state === 'resident' && !family.trip);
  if (time >= CLOSE_SHOP) {
    for (const family of families) if (family.shopId !== null) releasePurchase(city, family);
    return;
  }
  const pending = families.filter(family => family.boughtDay !== day && family.shopId === null);
  for (const family of pending) family.waitSince ??= city.step;
  pending.sort((a, b) => b.failedDays - a.failedDays || a.waitSince - b.waitSince || a.id - b.id);
  const stores = city.buildings.filter(building => building.type === 'commercial' && building.status === 'open');
  const reservations = new Map();
  for (const family of families) {
    if (family.shopId !== null) reservations.set(family.shopId, (reservations.get(family.shopId) ?? 0) + 1);
  }
  for (const family of pending) {
    const eligible = stores.filter(store => {
      const reserved = reservations.get(store.id) ?? 0;
      return store.stock > reserved && store.serviceLimit - store.serviceUsed > reserved;
    });
    const choice = shopChoices(city, family, eligible);
    if (!choice) continue;
    const { store, distance, member } = choice;
    family.shopId = store.id;
    family.shopperId = member.id;
    if (distance === 0) {
      completeSale(city, family, store);
    } else {
      beginTrip(city, member, 'shop', store.id, store.roadCell, 'walk', member.position);
      reservations.set(store.id, (reservations.get(store.id) ?? 0) + 1);
    }
  }
}

function deactivateMember(city, family, member) {
  member.jobId = null;
  member.shift = null;
  if (member.trip?.kind === 'work') {
    if (member.trip.mode === 'transit') cancelTransitPassenger(city, member.id);
    member.trip = null;
    if (family.car?.memberId === member.id) family.car.memberId = null;
  }
  if (!member.trip) sendHome(city, family, member);
}

function cancelMemberActivity(city, family, member, releaseJob) {
  if (family.shopperId === member.id) releasePurchase(city, family);
  if (family.car?.memberId === member.id) family.car.memberId = null;
  if (member.trip?.mode === 'transit') cancelTransitPassenger(city, member.id);
  member.trip = null;
  member.shift = null;
  if (releaseJob) member.jobId = null;
}

function departHousehold(city, family) {
  city.population -= family.members.length;
  releasePurchase(city, family);
  family.state = 'departed';
  family.buildingId = null;
  family.suite = null;
  family.trip = null;
  for (const member of family.members) {
    cancelMemberActivity(city, family, member, true);
    member.schoolId = null;
    member.temporarySchoolId = null;
    member.temporarySchoolDay = null;
  }
  family.car = null;
  topology(city).water = null;
}

function splitHousehold(city, family, member, destination, suite) {
  const origin = topology(city).byId.get(family.buildingId);
  const id = city.simulation.nextFamilyId++;
  const household = {
    id, initial: false, state: 'resident', buildingId: destination.id, suite,
    reservedNetworkId: null, trip: null, car: null, boughtDay: family.boughtDay,
    failedDays: 0, waitSince: null, shopId: null, shopperId: null,
    admittedStep: city.step, arrivedStep: city.step, transition: false,
    members: [member], registeredMembers: [{ id: member.id, age: member.age, role: member.role }]
  };
  initializeHouseholdLiving(household);
  family.members = family.members.filter(person => person !== member);
  member.position = destination.roadCell;
  member.independenceDay = null;
  if (!routeBetween(city, member.position, topology(city).byId.get(member.jobId)?.roadCell)) member.jobId = null;
  origin.residents -= 1;
  destination.residents += 1;
  destination.suites[suite] = id;
  city.simulation.families.push(household);
  return household;
}

function settleLifeEvents(city, residents, day) {
  const simulation = city.simulation;
  const bereaved = [];
  for (const family of residents) {
    if (family.state !== 'resident') continue;
    const house = topology(city).byId.get(family.buildingId);
    const lost = family.members.filter(member => member.birthdayDay === day && member.age + 1 >= member.lifespan);
    if (!lost.length) continue;
    for (const member of lost) {
      deceasedInHouse(city, family, member, day);
      cancelMemberActivity(city, family, member, true);
      house.residents -= 1;
      city.population -= 1;
    }
    family.members = family.members.filter(member => !lost.includes(member));
    if (!family.members.some(member => member.age >= 18)) bereaved.push(family);
  }
  topology(city).water = null;
  for (const family of residents) {
    if (family.state !== 'resident') continue;
    for (const member of family.members) {
      if (member.birthdayDay !== day) continue;
      member.age += 1;
      member.birthdayDay += 7;
      if (member.age === 6) member.schoolRequestedStep = city.step;
      if (member.age === 18) {
        member.role = 'worker';
        member.schoolId = null;
        member.temporarySchoolId = null;
        member.temporarySchoolDay = null;
        member.independenceDay = day + 1;
        if (member.trip?.kind === 'school') member.trip = null;
      }
      if (member.age === 65) {
        member.role = 'retired';
        deactivateMember(city, family, member);
      }
    }
  }
  for (const family of bereaved) {
    if (family.members.some(member => member.age >= 18)) continue;
    const oldHome = topology(city).byId.get(family.buildingId);
    const oldSupply = waterState(city).points.get(oldHome.id);
    const children = family.members;
    const candidates = [];
    if (children.length) {
      const originStreet = streetRating(city, oldHome, day + 1).id;
      for (const recipient of simulation.families) {
        if (recipient === family || recipient.state !== 'resident' || recipient.relocation ||
          recipient.members.length + children.length > 4 || !recipient.members.some(member => member.age >= 18)) continue;
        const home = topology(city).byId.get(recipient.buildingId);
        const route = routeBetween(city, oldHome.roadCell, home.roadCell);
        if (!route) continue;
        const sharedStreet = originStreet === streetRating(city, home, day + 1).id;
        const capacity = capacityAt(city, home);
        const oldAmount = oldSupply?.needed ? oldSupply.received * children.length / oldSupply.needed : 0;
        const remaining = capacity.free + (oldSupply?.id === capacity.networkId ? oldAmount : 0);
        if (!capacity.networkId || remaining < children.length - 1e-9) continue;
        const keepSchool = children.every(child => {
          const school = topology(city).byId.get(child.schoolId);
          return !school || routeBetween(city, home.roadCell, school.roadCell);
        });
        candidates.push({ recipient, home, distance: route.length, sharedStreet, keepSchool });
      }
    }
    candidates.sort((a, b) => Number(b.sharedStreet && b.keepSchool) - Number(a.sharedStreet && a.keepSchool) ||
      a.distance - b.distance || a.home.id - b.home.id);
    const selected = candidates[0];
    if (selected) {
      for (const child of children) {
        cancelMemberActivity(city, family, child, true);
        child.position = selected.home.roadCell;
        const school = topology(city).byId.get(child.schoolId);
        if (school && !routeBetween(city, child.position, school.roadCell)) child.schoolId = null;
      }
      selected.recipient.members.push(...children);
      selected.home.residents += children.length;
      city.services.migrationLog.push({ type: 'care', familyId: family.id, buildingId: selected.home.id, step: city.step });
    } else if (children.length) {
      city.population -= children.length;
      city.services.migrationLog.push({ type: 'externalCare', familyId: family.id, buildingId: oldHome.id, step: city.step });
    }
    oldHome.residents -= children.length;
    family.members = [];
    family.car = null;
    family.trip = null;
    family.state = 'bereaved';
    releasePurchase(city, family);
    topology(city).water = null;
  }
}

function endDay(city, day, residents) {
  const simulation = city.simulation;
  const previous = simulation.days.at(-1);
  const fromStep = previous?.endStep ?? 0;
  const householdTax = residents.length * 15;
  const roadCosts = roadMaintenance(city.roads);
  const corridorCosts = ['canals', 'rails', 'metros'].reduce((sum, group) => sum + Math.ceil(Object.keys(city[group] ?? {}).length / 10), 0);
  const pipeCosts = Math.ceil(Object.keys(city.pipes).length / 10);
  const operating = new Map();
  for (const building of city.buildings) {
    if (building.status !== 'open' || !MAINTENANCE[building.type]) continue;
    operating.set(building.type, (operating.get(building.type) ?? 0) + MAINTENANCE[building.type]);
  }
  const transitCosts = getTransitMaintenance(city);
  const maintenance = roadCosts + corridorCosts + pipeCosts + transitCosts + [...operating.values()].reduce((sum, cost) => sum + cost, 0);
  let businessTax = 0;
  let construction = 0, materialCosts = 0, exportIncome = 0;
  for (const entry of city.ledger) {
    if (entry.step < fromStep || entry.step >= city.step) continue;
    if (entry.category === 'income' && (entry.label === '工业交付税' || entry.label === '销售税')) businessTax += entry.amount;
    if (entry.label === '工业原料采购') materialCosts -= entry.amount;
    if (entry.label === '工业品出口') exportIncome += entry.amount;
    if (entry.category === 'construction') construction -= entry.amount;
  }
  if (householdTax) recordTransaction(city, { category: 'income', label: '居住税', amount: householdTax, day });
  if (roadCosts) recordTransaction(city, { category: 'operating', label: '道路维护', amount: -roadCosts, day });
  if (corridorCosts) recordTransaction(city, { category: 'operating', label: '水渠与轨道维护', amount: -corridorCosts, day });
  if (pipeCosts) recordTransaction(city, { category: 'operating', label: '管网维护', amount: -pipeCosts, day });
  if (transitCosts) recordTransaction(city, { category: 'operating', label: '公交线路维护', amount: -transitCosts, day });
  settleTrafficDay(city, day, roadCosts);
  for (const [type, cost] of operating) {
    recordTransaction(city, { category: 'operating', label: `${LABEL[type]}维护`, amount: -cost, day });
  }
  const net = householdTax + businessTax + exportIncome - materialCosts - maintenance;
  simulation.days.push({ day, endStep: city.step, construction, householdTax, businessTax, maintenance, ...(city.industry ? { exportIncome, materialCosts } : {}), net, balance: city.money });
  simulation.positiveDays = net > 0 ? simulation.positiveDays + 1 : 0;
  if (simulation.firstDeliveryStep !== null && simulation.positiveDays >= 3) simulation.milestoneStep ??= city.step;
  settleHouseholdRatings(city, residents, day, serviceBridge(city));
  for (const family of residents) {
    if (family.boughtDay !== day) family.failedDays += 1;
    family.waitSince = null;
  }
  settleLifeEvents(city, residents, day);
}

export function synchronizeCity(city) {
  initializeSimulation(city);
  const simulation = city.simulation;
  const { byId } = topology(city);
  // 已拆建筑保留货架与库房的最后库存，确认后只清点一次。
  for (const building of city.removedBuildings ?? []) simulation.totals.cleared += building.stock ?? 0;
  if (city.removedBuildings?.length) city.removedBuildings = [];
  for (const order of simulation.orders) {
    if (byId.has(order.storeId)) continue;
    for (const truck of simulation.trucks) {
      if (truck.shipment?.orderId !== order.id) continue;
      truck.shipment.orderId = null;
      truck.shipment.deliveryQuantity = 0;
      truck.trip = null;
    }
  }
  simulation.orders = simulation.orders.filter(order => byId.has(order.storeId));
  for (const truck of simulation.trucks) {
    if (!byId.has(truck.factoryId)) {
      truck.retiring = true;
      if (truck.trip?.kind !== 'delivery') truck.trip = null;
    }
    if (!hasRoad(city.roads, truck.position) && !truck.trip) {
      truck.position = hasRoad(city.roads, truck.origin) ? truck.origin : Object.values(city.roads)
        .filter(road => !road.external && !road.deckOnly)
        .sort((a, b) => Math.abs(a.x - truck.origin.x) + Math.abs(a.y - truck.origin.y) -
          Math.abs(b.x - truck.origin.x) - Math.abs(b.y - truck.origin.y) || a.y - b.y || a.x - b.x)[0] ?? getOutsideEntry(city);
    }
    if (!truck.retiring && !truck.trip && !truck.shipment) parkTruck(city, truck);
  }
  simulation.trucks = simulation.trucks.filter(truck => !truck.retiring || truck.shipment);
  for (const family of simulation.families) {
    if (family.state === 'reserved' && !byId.has(family.buildingId)) clearReservation(city, family);
    if (family.state !== 'resident') continue;
    if (!byId.has(family.buildingId)) {
      departHousehold(city, family);
      continue;
    }
    if (family.shopId !== null && !byId.has(family.shopId)) releasePurchase(city, family);
    for (const member of family.members) {
      if (member.jobId !== null && !byId.has(member.jobId)) deactivateMember(city, family, member);
    }
  }
  const water = waterState(city);
  for (const building of city.buildings) {
    const point = water.points.get(building.id);
    if (point) building.waterNetworkId = point.id;
    if (building.type !== 'residential' || !building.suites) continue;
    let reserved = Math.floor((point?.reservedReceived ?? 0) + 1e-9);
    for (const id of building.suites) {
      const family = simulation.families.find(item => item.id === id && item.state === 'reserved');
      if (!family) continue;
      if (reserved < family.members.length) clearReservation(city, family);
      else {
        family.reservedNetworkId = point.id;
        reserved -= family.members.length;
      }
    }
  }
  const services = serviceBridge(city);
  synchronizeServices(city, services);
  synchronizeRelocations(city, services);
  for (const mover of activeMovers(city)) {
    if (mover.bus) continue;
    prepareMovement(city, mover.owner, Boolean(mover.truck || mover.cargo));
    const trip = mover.owner.trip;
    if (trip.kind !== 'shop') continue;
    const { start } = period(city.step);
    if (trip.waiting || city.step + (trip.route.length - 1 - trip.index) * 2 > start + CLOSE_SHOP) {
      releasePurchase(city, mover.family);
    }
  }
  const transitMembers = new Set(simulation.families.filter((family) => family.state === 'resident')
    .flatMap((family) => family.members.filter((member) => member.trip?.mode === 'transit').map((member) => member.id)));
  for (const passenger of city.transit?.passengers ?? []) {
    if (!transitMembers.has(passenger.memberId)) cancelTransitPassenger(city, passenger.memberId);
  }
  synchronizeTransit(city);
  synchronizeUtilities(city, waterState(city));
  releaseRecoveredRooms(city, services);
  updateLiving(city, period(city.step), services, true);
  return city;
}

export function* advanceStepInSlices(city) {
  initializeSimulation(city);
  const simulation = city.simulation;
  const context = topology(city);
  city.step += 1;
  advanceUtilities(city);
  const clock = period(city.step);
  const { day, time } = clock;
  const closingResidents = time === 0 ? simulation.families.filter(family => family.state === 'resident') : null;
  const { arrivals: existingResidentsArrived, occupiedCrossings } = moveTraffic(city);
  const transitUpdates = advanceTransit(city, occupiedCrossings);
  if (transitUpdates.length) {
    const members = new Map(simulation.families.filter((family) => family.state === 'resident')
      .flatMap((family) => family.members.map((member) => [member.id, { family, member }])));
    for (const update of transitUpdates) {
      const current = members.get(update.memberId);
      if (current?.member.trip?.mode !== 'transit') continue;
      const { family, member } = current;
      member.position = update.position;
      member.trip.waitingSince = update.waitingForRoad ? member.trip.waitingSince ?? city.step : null;
      if (update.status !== 'arrived') continue;
      const trip = member.trip;
      member.trip = null;
      if (!update.hasBoarded) trip.mode = 'walk';
      if (update.lineId && trip.kind === 'work' && member.shift && city.step > member.shift.begin) {
        recordLineTraffic(city, update.lineId, 'lateCommuters');
      }
      completeMemberTrip(city, family, member, trip);
    }
  }
  produce(city);
  const services = serviceBridge(city);
  if (time === 0) {
    endDay(city, day - 1, closingResidents);
    synchronizeRelocations(city, services);
  }
  if (city.industry) advanceIndustry(city, recordTransaction);
  admitStudents(city, clock, services);
  admitTemporaryStudents(city, clock, services);
  releaseRecoveredRooms(city, services);
  planDailyRelocations(city, clock, services);
  if (time === INITIAL_TIME && day > 1) addOrdinaryCandidates(city, day);
  const newWorkplaces = finishBuildings(city);
  if (newWorkplaces || time === 0) resetServices(city, day);
  if (city.step === 1 || time % ZONING_INTERVAL === 0) {
    approveHousing(city);
    approveBusinesses(city);
  }
  if (existingResidentsArrived) approveBusinesses(city);
  if (newWorkplaces || existingResidentsArrived || time === INITIAL_TIME) yield* planJobs(city);
  advanceShifts(city);
  departFamilies(city);
  dispatchShopping(city);
  scheduleServices(city, clock, services);
  ensureOrders(city);
  assignFreight(city);
  dispatchPickups(city, services);
  if (context !== topology(city)) synchronizeCity(city);
  else if (time === 0 || existingResidentsArrived || newWorkplaces || (city.population >= 24 && !city.utilities)) {
    synchronizeUtilities(city, waterState(city));
  }
  if (city.population >= 48 && !city.transit) synchronizeTransit(city);
  updateLiving(city, clock, services);
  simulation.completedStep = city.step;
  return city;
}

export function advanceStep(city) {
  for (const _ of advanceStepInSlices(city)) {
    // Node 验收和普通帧保持完整步同步提交。
  }
  return city;
}

function stockSummary(city) {
  const simulation = city.simulation;
  return {
    stockGoods: city.buildings.reduce((sum, building) => sum + (building.stock ?? 0), 0),
    waitingGoods: simulation.orders.reduce((sum, order) => sum + order.remaining - order.reserved, 0),
    inTransitGoods: simulation.trucks.reduce((sum, truck) => sum + (truck.shipment?.quantity ?? 0), 0)
  };
}

export function educationOverview(city) {
  const { day } = period(city.step);
  const bridge = serviceBridge(city);
  const schools = new Map(city.buildings.filter(item => item.type === 'school' && item.status === 'open')
    .map(school => [school.id, {
      school, seats: bridge.schoolSeats(school), enrolled: 0, temporary: 0, attended: 0,
    }]));
  const waiting = [];
  let children = 0, attended = 0, upcoming = 0;
  for (const family of city.simulation.families) {
    if (family.state !== 'resident') continue;
    for (const member of family.members) {
      if (member.age < 6 || member.age > 17) continue;
      children++;
      if (member.schoolDay === day) attended++;
      const permanent = schools.get(member.schoolId);
      const temporary = member.temporarySchoolDay === day && schools.get(member.temporarySchoolId);
      const entry = permanent || temporary;
      if (permanent) permanent.enrolled++;
      if (temporary && !permanent) temporary.temporary++;
      if (entry && member.schoolDay === day) entry.attended++;
      if (!permanent && member.schoolRequestedStep == null) upcoming++;
      else if (!permanent) waiting.push({ member, home: bridge.building(family.buildingId), temporary: Boolean(temporary) });
    }
  }
  const list = [...schools.values()];
  const queue = waiting.map(({ member, home, temporary }) => {
    const reachable = list.filter(({ school }) => bridge.route(home?.roadCell, school.roadCell));
    let reason = '等待下一次招生';
    if (temporary) reason = '今日获临时学位，仍候补正式席位';
    else if (!list.length) reason = '城内尚无小学';
    else if (!reachable.length) reason = '住址到学校没有通路';
    else if (reachable.every(row => row.seats === 0)) reason = '可达学校缺少供水';
    else if (reachable.every(row => row.seats <= row.enrolled)) reason = '可达学校学位已满';
    return { id: member.id, home, reason, requested: member.schoolRequestedStep };
  }).sort((a, b) => (a.requested ?? Infinity) - (b.requested ?? Infinity) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  return { children, attended, upcoming, schools: list, queue };
}

export function simulationDetails(city, x, y) {
  initializeSimulation(city);
  const contains = lot => x >= lot.x && x < lot.x + lot.width && y >= lot.y && y < lot.y + lot.height;
  const building = city.buildings.find(contains);
  const zone = city.zones.find(lot => lot.cells?.some(point => point.x === x && point.y === y));
  const water = waterState(city);
  if (!building && !zone) return [];
  if (!building) {
    if (!zone.complete) return ['等待完整临街地块'];
    if (!topology(city).connected.has(key(zone.roadCell))) return ['等待通往城外的入口道路'];
    const { free } = capacityAt(city, zone, water);
    if (!free) return ['等待有可用容量的淡水管网'];
    if (!canFundZone(city, zone)) return ['本批次的开发资助已用完'];
    const cost = getZoneSubsidy(city, zone.type);
    if (city.money < cost) return [`开工还需 ${cost - city.money} 元，当前补助 ${cost} 元`];
    if (zone.type === 'residential') {
      const candidates = city.simulation.families.filter(family => family.state === 'candidate');
      if (!candidates.length) return ['等待城外登记家庭'];
      if (!candidates.some(family => family.members.length <= free)) return [`供水只余 ${free} 单位，等待可容纳的家庭`];
      if (!needsRestart(city) && !candidates.some(family => family.initial) && !streetAllowsAdmission(city, zone, period(city.step).day)) {
        const rating = streetRating(city, zone, period(city.step).day);
        return [rating.limit ? '本街今天的迁入名额已用完' : `近三个结算日街区均分 ${rating.mean.toFixed(1)}，等待评分回升`];
      }
      if (!candidates.some(family => family.members.length <= free && migrationReason(city, family, zone).allowed)) {
        return ['等待可达岗位或过渡入住名额'];
      }
    } else {
      if (free < WATER[zone.type]) return [`该用地需要 ${WATER[zone.type]} 单位用水，当前余量 ${free}`];
      const wait = businessNeed(city, zone);
      if (wait) return [wait];
    }
    return [`等待受理，开发补助 ${cost} 元`];
  }
  const result = [];
  if (building.status === 'construction') result.push(`预计 ${formatTime(building.finishStep)} 完工`);
  const point = water.points.get(building.id);
  if (point) result.push(`供水 ${Number(point.received.toFixed(1))}/${point.needed} 单位，预留 ${point.reserved} 单位`);
  if (building.type === 'residential') {
    const { day } = period(city.step);
    const rating = streetRating(city, building, day);
    result.push(`街区近三日评分 ${rating.mean.toFixed(1)}，每日准入 ${rating.limit} 户`);
    if (rating.causes.length) result.push(`主要影响 ${rating.causes.map(([cause]) => cause).join('、')}`);
    for (const [index, id] of building.suites.entries()) {
      const family = city.simulation.families.find(item => item.id === id);
      if (!family) {
        const relocation = building.reservedSuites[index];
        const blocked = building.vacancyReasons[index];
        const status = relocation ? `为第 ${relocation} 户保留迁居住房` : blocked
          ? `空置，等待${blocked.water ? '供水' : ''}${blocked.water && blocked.goods ? '与' : ''}${blocked.goods ? '采购' : ''}恢复` : '空置';
        result.push(`${index + 1} 室${status}`);
        continue;
      }
      const pickups = city.services.pickups.filter(pickup => pickup.familyId === family.id);
      if (family.state === 'bereaved') result.push(`${index + 1} 室等待接运，完成后开放`);
      for (const job of pickups) {
        const station = topology(city).byId.get(job.stationId);
        const vehicle = city.services.hearses.find(car => car.pickupId === job.id);
        const status = job.arrivedStep !== null ? '已接运' : vehicle?.trip?.waiting ? '服务车去程受阻' : station ? '服务车已出发' : '等待殡仪站车辆';
        result.push(`居民 ${job.memberId} ${status}`);
      }
      if (family.state === 'bereaved') continue;
      if (family.state === 'reserved') {
        result.push(`${index + 1} 室已预留第 ${family.id} 户 ${family.members.length} 人${family.trip?.waiting ? '，途中等路' : family.trip ? '，迁入途中' : ''}`);
        continue;
      }
      result.push(`${index + 1} 室第 ${family.id} 户 ${family.members.length} 人${family.boughtDay === period(city.step).day ? '，今日已采购' : ''}`);
      if (family.living.fullyDrySince !== null) {
        const hours = Math.max(0, 48 - (city.step - family.living.fullyDrySince) / 120);
        result.push(`持续完全断水，距离可申请搬迁 ${hours.toFixed(1)} 小时`);
      }
      if (family.failedDays > 0) result.push(`已连续 ${family.failedDays} 个结算日买不到日用品`);
      if (family.relocation) result.push(family.trip?.waiting ? '迁居途中等待道路恢复' : family.relocation.kind === 'leave' ? '正在前往城外' : '已保留新住所，原住址仍然有效');
      for (const member of family.members) {
        const workplace = topology(city).byId.get(member.jobId);
        const passenger = member.trip?.mode === 'transit' && city.transit?.passengers.find(item => item.memberId === member.id);
        const commute = passenger ? (passenger.waitingForRoad ? '接驳道路中断' : {
          approach: '步行前往车站', waiting: '候车中', aboard: '乘车中', egress: '步行前往目的地', fallback: '改为步行'
        }[passenger.phase]) : member.trip?.waiting ? '通勤等路' : '通勤途中';
        const work = member.trip?.kind === 'work' ? commute
          : member.shift?.status === 'atWork' ? '已到岗' : member.shift?.status === 'complete' ? '已下班' : '待上班';
        const status = workplace ? `${workplace.address} ${work}` : { worker: '求职', child: '未成年', caregiver: '照护', retired: '退休' }[member.role];
        result.push(`居民 ${member.id}，${member.age} 岁，${status}`);
        if (member.age >= 6 && member.age <= 17) {
          const school = topology(city).byId.get(member.schoolId ?? (member.temporarySchoolDay === day ? member.temporarySchoolId : null));
          result.push(school ? `${school.plaque?.text || school.address}${member.schoolId == null ? '（临时学位）' : ''}${member.schoolDay === day ? '，今日已到校' : member.trip?.waiting ? '，上学道路中断' : '，已获学位'}` : '小学候补，每日 07:00 受理');
        }
        if (member.parkDay === day) result.push('今日已完成游园');
      }
    }
  } else if (building.type === 'industrial' && building.status === 'open') {
    const workers = workersIn(city, building.id);
    const truck = city.simulation.trucks.find(item => item.factoryId === building.id);
    const time = period(city.step).time;
    const active = time >= WORK_START.industrial && time < WORK_END.industrial;
    if (city.industry) result.push(`工业供电 ${Math.round(factoryPower(city, building) * 100)}%`);
    result.push(`岗位 ${workers.length}/4，到岗 ${active ? workers.filter(member => member.shift?.status === 'atWork').length : 0}`);
    result.push(`厂库 ${building.stock}/16 件，生产进度 ${Math.floor(building.progress * 100 / WORK_PER_GOOD)}%`);
    if (truck) result.push(`货车载货 ${truck.shipment?.quantity ?? 0} 件${truck.trip?.waiting ? '，等待道路恢复' : truck.trip ? '，在途中' : truck.shipment ? '，载货待命' : '，已归队'}`);
    if (point?.received === 0) result.push('工厂因供水中断停止生产');
  } else if (building.type === 'commercial' && building.status === 'open') {
    const { time } = period(city.step);
    const orders = city.simulation.orders.filter(order => order.storeId === building.id);
    const inbound = orders.reduce((sum, order) => sum + order.reserved, 0);
    const awaiting = orders.reduce((sum, order) => sum + order.remaining - order.reserved, 0);
    const reserved = city.simulation.families.filter(family => family.shopId === building.id).length;
    result.push(time >= OPEN_SHOP && time < CLOSE_SHOP ? '营业中，20:00 闭店' : '07:00 至 20:00 营业');
    result.push(`货架 ${building.stock}/8 件，等货 ${awaiting} 件，在途 ${inbound} 件`);
    result.push(`今日售出 ${building.serviceUsed} 件，已预留 ${reserved} 件，服务名额 ${building.serviceLimit}`);
  } else if (building.type === 'school') {
    const { day } = period(city.step);
    const students = city.simulation.families.filter(family => family.state === 'resident').flatMap(family => family.members)
      .filter(member => member.schoolId === building.id);
    const assistant = workersIn(city, building.id).find(member => member.shift?.day === day);
    const temporary = city.simulation.families.flatMap(family => family.members)
      .filter(member => member.temporarySchoolId === building.id && member.temporarySchoolDay === day);
    result.push(`学位 ${students.length}/12，今日到校 ${[...students, ...temporary].filter(member => member.schoolDay === day).length} 人`);
    result.push(`助教${assistant?.shift.status === 'atWork' ? '已到岗' : assistant ? '待到岗' : '空缺'}，今日临时学位 ${temporary.length} 人`);
    result.push('07:00 受理候补，08:00 至 15:00 上课');
  } else if (building.type === 'park') {
    result.push('06:00 至 19:00 开放，居民在必要活动结束后步行或乘公交前往');
  } else if (building.type === 'funeral') {
    const hearse = city.services.hearses.find(car => car.stationId === building.id);
    const status = hearse?.trip?.waiting ? '道路中断，车辆等待' : hearse?.trip?.kind === 'pickup' ? '驶往住所' : hearse?.trip ? '返回站点' : '车辆归队待命';
    result.push(status);
  }
  return result;
}

export function citySummary(city) {
  initializeSimulation(city);
  const simulation = city.simulation;
  const residents = simulation.families.filter(family => family.state === 'resident');
  const reserved = simulation.families.filter(family => family.state === 'reserved');
  const candidates = simulation.families.filter(family => family.state === 'candidate');
  const factories = city.buildings.filter(building => building.type === 'industrial' && building.status === 'open');
  const latest = simulation.days.at(-1);
  const water = waterState(city);
  const { stockGoods, waitingGoods, inTransitGoods } = stockSummary(city);
  const capacity = topology(city).networks.networks.reduce((sum, network) => sum + network.capacity, 0);
  const waterDemand = [...water.demand.values()].reduce((sum, value) => sum + value, 0);
  const disconnected = residents.find(family => {
    const point = water.points.get(family.buildingId);
    return !point || point.received < point.needed;
  });
  let hint = '从城外公路末端铺一条新街，再沿街铺管。';
  let focus = getOutsideEntry(city);
  if (disconnected) {
    const house = topology(city).byId.get(disconnected.buildingId);
    hint = '住宅供水不足，查看入户口管网并修复。';
    focus = house?.entrance ?? focus;
  } else if (simulation.milestoneStep !== null) {
    hint = '已完成本地交付，并取得连续三个结算日的运营盈余。';
    focus = null;
  } else if (simulation.firstSaleStep !== null) {
    hint = `已售出第一件本地商品。连续运营盈余 ${simulation.positiveDays}/3 天。`;
    focus = city.buildings.find(building => building.type === 'commercial')?.entrance ?? null;
  } else if (simulation.firstDeliveryStep !== null) {
    hint = '首批商品已到店。17:00 后居民出门采购，午夜结算。';
    focus = city.buildings.find(building => building.type === 'commercial')?.entrance ?? null;
  } else if (factories.length && !city.zones.some(zone => zone.type === 'commercial') &&
    !city.buildings.some(building => building.type === 'commercial')) {
    hint = '首厂已完工。在通水道路旁划商业用地，商店营业后才会下单。';
    focus = factories[0].entrance;
  } else if (factories.length) {
    hint = '工厂 08:00 至 16:00 生产，成品入库后货车按商店订单装运。';
    focus = factories[0].entrance;
  } else if (residents.length) {
    hint = '沿已通水的街道划工业和商业用地，让居民上班和采购。';
    focus = topology(city).byId.get(residents[0].buildingId)?.entrance ?? null;
  } else if (reserved.length) {
    hint = reserved.some(family => family.trip?.waiting) ? '已有家庭在迁入途中等待道路恢复。' : '首批家庭已取得住房预留，等待完工并走到新住址。';
    focus = topology(city).byId.get(reserved[0].buildingId)?.entrance ?? null;
  } else if (capacity) {
    hint = '在通水街道旁划住宅区，恢复时间受理入住。';
    focus = city.zones.find(zone => zone.type === 'residential')?.entrance ?? focus;
  } else if (Object.values(city.roads).some(road => !road.external)) {
    hint = '将沿街管道接到湖岸泵站，保证维护门可通往城外。';
    focus = city.buildings.find(building => building.type === 'pump')?.entrance ?? getOutsideEntry(city);
  }
  const ledger = [
    `已入城 ${residents.length} 户，城外候选 ${candidates.length} 户，住房预留 ${reserved.length} 户`,
    `清水负荷 ${waterDemand}/${capacity} 单位，等货 ${waitingGoods} 件，在途及待改派 ${inTransitGoods} 件`,
    `累计生产 ${simulation.totals.produced} 件，交付 ${simulation.totals.delivered} 件，出售 ${simulation.totals.sold} 件`
  ];
  if (latest) {
    if (latest.exportIncome || latest.materialCosts) ledger.push(`工业品出口 ${latest.exportIncome} 元，原料采购 ${latest.materialCosts} 元`);
    ledger.push(`第 ${latest.day} 天建设支出 ${latest.construction} 元，居住税 ${latest.householdTax} 元，经营税 ${latest.businessTax} 元`,
      `运营支出 ${latest.maintenance} 元，运营净额 ${latest.net} 元，结余 ${latest.balance} 元`);
  } else {
    const spent = city.ledger.filter(entry => entry.category === 'construction').reduce((sum, entry) => sum - entry.amount, 0);
    ledger.push(`本日建设支出 ${spent} 元，余额 ${city.money} 元，午夜结算`);
  }
  return {
    hint, focus, ledger, days: simulation.days, firstSale: simulation.firstSale,
    complaints: city.services.complaints, resolved: city.services.resolved,
    households: residents.length, candidates: candidates.length, reservedFamilies: reserved.length,
    workers: residents.reduce((sum, family) => sum + family.members.filter(member => member.jobId !== null).length, 0),
    produced: simulation.totals.produced, delivered: simulation.totals.delivered, sold: simulation.totals.sold,
    waitingGoods, inTransitGoods, stockGoods
  };
}
