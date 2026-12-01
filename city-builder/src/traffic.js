import { roadKey } from './infrastructure.js';
import { cellKey, isMapCell } from './terrain.js';
import { getRoadNeighbors, getRoadRoute, getTimedRoadRoute } from './world-networks.js';

const DAY = 2880;
const START = 720;
const DELAY_WINDOW = 120;
const restrictedComponents = new WeakMap();
const travelForecasts = new WeakMap();
const freeFlowRoutes = new WeakMap();

function dayAt(city) {
  return Math.floor((city.step + START) / DAY) + 1;
}

function restrictionGroups(city) {
  const cached = restrictedComponents.get(city.roads);
  if (cached) return cached;
  const groups = new Map();
  for (const road of Object.values(city.roads)) {
    const first = cellKey(road.x, road.y);
    if (!road.restricted || groups.has(first)) continue;
    const queue = [road];
    groups.set(first, first);
    for (let i = 0; i < queue.length; i += 1) {
      for (const next of getRoadNeighbors(city.roads, queue[i], city.mapId)) {
        const key = cellKey(next.x, next.y);
        if (next.deck || groups.has(key) || !city.roads[key].restricted) continue;
        groups.set(key, first);
        queue.push(next);
      }
    }
  }
  restrictedComponents.set(city.roads, groups);
  return groups;
}

function delayKey(from, to) {
  return `${roadKey(from)}/${roadKey(to)}`;
}

function trafficForecast(city) {
  const cached = travelForecasts.get(city);
  if (cached?.step === city.step && cached.roads === city.roads) return cached;

  const delays = new Map();
  for (const [edge, sample] of Object.entries(city.traffic?.delays ?? {})) {
    if (city.step - sample.step < DELAY_WINDOW) delays.set(edge, sample.wait);
  }
  const addWaiting = (owner) => {
    const trip = owner?.trip;
    if (!trip || trip.waiting || !owner.position || city.step <= trip.nextMoveStep) return;
    const next = trip.route[trip.index + 1];
    if (!next) return;
    const edge = delayKey(owner.position, next);
    const elapsed = Math.min(DELAY_WINDOW, city.step - trip.nextMoveStep);
    delays.set(edge, Math.max(delays.get(edge) ?? 0, elapsed));
  };
  for (const truck of city.simulation?.trucks ?? []) addWaiting(truck);
  for (const cargo of city.industry?.shipments ?? []) addWaiting(cargo);
  for (const hearse of city.services?.hearses ?? []) addWaiting(hearse);
  for (const line of city.transit?.lines ?? []) for (const bus of line.vehicles) if (bus.trip?.mode === 'bus') addWaiting(bus);
  for (const family of city.simulation?.families ?? []) {
    if (family.car?.memberId) addWaiting(family.members.find(({ id }) => id === family.car.memberId));
  }

  const result = { step: city.step, roads: city.roads, delays, paths: new Map() };
  travelForecasts.set(city, result);
  return result;
}

function allowedForFreight(city, start, end) {
  const groups = restrictionGroups(city);
  if (!groups.size) return null;
  const localGroups = new Set([undefined, groups.get(roadKey(start)), groups.get(roadKey(end))]);
  // 进入同一限货路段内的装卸点和从该路段驶出都保留通行。
  return (_, key) => localGroups.has(groups.get(key));
}

export function getVehicleTravel(city, start, end, freight = false) {
  if (!start || !end) return { route: null, steps: Infinity, forced: false };
  const forecast = trafficForecast(city);
  let paths = forecast.paths;
  if (!forecast.delays.size) {
    if (!freeFlowRoutes.has(city.roads)) freeFlowRoutes.set(city.roads, new Map());
    paths = freeFlowRoutes.get(city.roads);
  }
  const id = `${freight}/${delayKey(start, end)}`;
  if (paths.has(id)) return paths.get(id);

  const accepts = freight ? allowedForFreight(city, start, end) : null;
  const preferred = getTimedRoadRoute(city, start, end, forecast.delays, accepts);
  const fallback = !preferred.route && accepts ? getTimedRoadRoute(city, start, end, forecast.delays) : null;
  const result = { ...(fallback ?? preferred), forced: Boolean(fallback?.route) };
  paths.set(id, result);
  return result;
}

export function getFreightRoute(city, start, end) {
  return getVehicleTravel(city, start, end, true);
}

export function compareFreightSources(first, second) {
  return Number(second.loaded) - Number(first.loaded) || first.steps - second.steps || first.index - second.index;
}

export function freightNeedsDetour(city, remaining) {
  if (remaining.length < 2) return false;
  const start = remaining[0];
  const end = remaining.at(-1);
  const accepts = allowedForFreight(city, start, end);
  return Boolean(accepts && remaining.some(point => !accepts(point, roadKey(point)))
    && !getFreightRoute(city, start, end).forced);
}

export function getVehicleTravelSteps(city, path) {
  if (!path) return Infinity;
  const { delays } = trafficForecast(city);
  let steps = 0;
  for (let index = 1; index < path.length; index += 1) steps += 1 + (delays.get(delayKey(path[index - 1], path[index])) ?? 0);
  return steps;
}

export function getFreightRestrictionImpact(city, cells, previousCity) {
  const groups = restrictionGroups(city);
  const touched = new Set(cells.map(({ x, y }) => groups.get(cellKey(x, y))).filter(Boolean));
  if (!touched.size) return { forced: false, trucks: [] };
  const boundary = [];
  const seen = new Set();
  for (const [key, group] of groups) {
    if (!touched.has(group)) continue;
    for (const next of getRoadNeighbors(city.roads, city.roads[key], city.mapId)) {
      const neighbor = roadKey(next);
      if (seen.has(neighbor) || groups.has(neighbor)) continue;
      boundary.push(next);
      seen.add(neighbor);
    }
  }

  let forced = false;
  for (let from = 0; from < boundary.length && !forced; from += 1) {
    for (let to = from + 1; to < boundary.length; to += 1) {
      const start = boundary[from], end = boundary[to];
      if (!getFreightRoute(city, start, end).forced) continue;
      const allows = allowedForFreight(city, start, end);
      if (getRoadRoute(city, start, end, (point, key) => touched.has(groups.get(key)) || allows(point, key))) {
        forced = true;
        break;
      }
    }
  }
  const trucks = [...(city.simulation?.trucks ?? []), ...(city.industry?.shipments ?? [])].filter(truck => {
    const trip = truck.trip;
    if (!trip?.target || trip.waiting || !truck.position) return false;
    const allows = allowedForFreight(city, truck.position, trip.target);
    if (!allows) return false;
    const before = previousCity && allowedForFreight(previousCity, truck.position, trip.target);
    if (!previousCity && !getFreightRoute(city, truck.position, trip.target).forced) return false;
    return trip.route.slice(trip.index).some(point => {
      const key = roadKey(point);
      return touched.has(groups.get(key)) && !allows(point, key) && (!before || before(point, key));
    });
  }).map(({ id }) => id);
  return { forced, trucks };
}

function initializeTraffic(city) {
  return city.traffic ??= { nextRoadId: 1, roads: {}, records: {}, rest: {}, delays: {} };
}

function newDay(kind, day) {
  return kind === 'line' ? { day, departures: 0, boarded: 0, denied: 0, lateCommuters: 0, maintenance: 0 }
    : { day, freightTrips: 0, vehicles: 0, waitingSteps: 0, households: 0, maintenance: 0 };
}

function createRecord(city, kind, id, extra = {}) {
  const traffic = initializeTraffic(city);
  const key = `${kind}:${id}`;
  return traffic.records[key] ??= { id, kind, ...extra, openedDay: dayAt(city), retiredDay: null, today: newDay(kind, dayAt(city)),
    days: [], comparison: null };
}

function roadRecord(city, point) {
  const key = cellKey(point.x, point.y);
  if (!city.roads[key]) return null;
  const traffic = initializeTraffic(city);
  const id = traffic.roads[key] ??= traffic.nextRoadId++;
  return createRecord(city, 'road', id, { point: { x: point.x, y: point.y } });
}

function markChange(city, record, operation) {
  const day = dayAt(city);
  const mark = { day, step: city.step, operation, population: city.population,
    factories: city.buildings.filter(({ type, status }) => type === 'industrial' && status === 'open').length };
  if (!record.comparison || record.comparison.after.length >= 3) {
    record.comparison = { before: record.days.slice(-3), after: [], marks: [mark], lastChangeDay: day };
  } else {
    record.comparison.after = [];
    record.comparison.marks.push(mark);
    record.comparison.lastChangeDay = day;
  }
}

export function markRoadChange(city, cells, operation, retire = false) {
  for (const cell of cells) {
    const record = roadRecord(city, cell);
    if (!record) continue;
    markChange(city, record, operation);
    if (!retire) continue;
    record.retiredDay = dayAt(city);
    const key = cellKey(cell.x, cell.y);
    delete city.traffic.roads[key];
    for (const edge of Object.keys(city.traffic.delays ?? {})) {
      if (edge.split('/').some(part => part.replace('@', '') === key)) delete city.traffic.delays[edge];
    }
  }
}

export function markRoadConstruction(city, cityBefore, cells) {
  const contacts = new Map();
  for (const cell of cells) {
    roadRecord(city, cell);
    for (const road of getRoadNeighbors(city.roads, cell, city.mapId)) {
      const key = cellKey(road.x, road.y);
      if (cityBefore.roads[key]) contacts.set(key, road);
    }
  }
  if (contacts.size < 2) return;

  const [first, ...rest] = [...contacts.values()];
  const affected = new Map();
  for (const end of rest) {
    for (const cell of getRoadRoute(cityBefore, first, end) ?? []) affected.set(cellKey(cell.x, cell.y), cell);
  }
  markRoadChange(city, [...affected.values()], '增设道路通路');
}

export function recordRoadPass(city, point, { waiting = 0, truck = false, next } = {}) {
  const record = roadRecord(city, point);
  if (!record) return;
  record.today.vehicles += 1;
  record.today.waitingSteps += waiting;
  if (truck) record.today.freightTrips += 1;
  if (!next) return;
  const delays = city.traffic.delays ??= {};
  const edge = delayKey(point, next);
  const prior = delays[edge];
  if (!waiting && !prior) return;
  const sample = Math.min(DELAY_WINDOW, waiting);
  const recent = prior && city.step - prior.step < DELAY_WINDOW;
  const wait = recent ? Math.floor((prior.wait + sample) / 2) : sample;
  if (wait > 0) delays[edge] = { step: city.step, wait };
  else delete delays[edge];
  if (!recent || prior.wait !== wait) travelForecasts.delete(city);
}

export function recordRoadNoise(city, point, restDay, familyIds) {
  if (!familyIds.length) return;
  const record = roadRecord(city, point);
  if (!record) return;
  const records = city.traffic.rest[restDay] ??= {};
  const households = records[record.id] ??= [];
  for (const id of familyIds) if (!households.includes(id)) households.push(id);
}

export function registerLineTraffic(city, lineId, mode) {
  const record = createRecord(city, 'line', lineId);
  record.mode = mode;
  record.today.maintenance = 10;
}

export function markLineChange(city, lineId, operation, retire = false) {
  const record = createRecord(city, 'line', lineId);
  markChange(city, record, operation);
  if (retire) record.retiredDay = dayAt(city);
}

export function recordLineTraffic(city, lineId, event) {
  const record = createRecord(city, 'line', lineId);
  record.today[event] += 1;
}

export function lineMaintenance(city) {
  return (city.transit?.lines ?? []).filter(({ status }) => status === 'operating' || status === 'suspended').length * 10;
}

export function settleTrafficDay(city, day, roadCosts) {
  if (!city.traffic) return;
  const traffic = city.traffic;
  const restDay = day - 1;
  const households = new Map(city.simulation.families.map((family) => [family.id, family.living?.restPasses?.[restDay] ?? 0]));
  const managedRoads = Object.values(city.roads).filter((road) => !road.external).length;
  const factories = city.buildings.filter(({ type, status }) => type === 'industrial' && status === 'open').length;
  const lineState = new Map((city.transit?.lines ?? []).map((line) => [line.id, line.status]));
  for (const [key, record] of Object.entries(traffic.records)) {
    if (record.retiredDay !== null && day - record.retiredDay >= 7) {
      delete traffic.records[key];
      continue;
    }
    if (record.today.day > day || (record.retiredDay !== null && day > record.retiredDay)) continue;
    if (record.kind === 'road') {
      const related = traffic.rest[restDay]?.[record.id] ?? [];
      record.today.households = related.filter((id) => (households.get(id) ?? 0) >= 4).length;
      const road = city.roads[cellKey(record.point.x, record.point.y)];
      if (record.retiredDay === null && road && !road.external && managedRoads) record.today.maintenance = roadCosts / managedRoads;
    } else {
      record.today.maintenance = ['operating', 'suspended'].includes(lineState.get(record.id)) ? 10 : 0;
    }
    const row = { ...record.today, day, population: city.population, factories };
    record.days.push(row);
    record.days = record.days.slice(-7);
    const comparison = record.comparison;
    if (comparison && day > comparison.lastChangeDay && comparison.after.length < 3) comparison.after.push(row);
    record.today = newDay(record.kind, day + 1);
    if (record.kind === 'line' && ['operating', 'suspended'].includes(lineState.get(record.id))) record.today.maintenance = 10;
  }
  delete traffic.rest[restDay];
  for (const [edge, sample] of Object.entries(traffic.delays ?? {})) {
    if (city.step - sample.step >= DELAY_WINDOW) delete traffic.delays[edge];
  }
}

export function getRoadTraffic(city, x, y, historicalId) {
  const traffic = city.traffic;
  if (!traffic) return null;
  const id = historicalId ?? traffic.roads[cellKey(x, y)];
  if (id !== undefined) return traffic.records[`road:${id}`] ?? null;
  return Object.values(traffic.records).filter(({ point }) => point?.x === x && point.y === y).at(-1) ?? null;
}

export function getLineTraffic(city, lineId) {
  return city.traffic?.records[`line:${lineId}`] ?? null;
}

export function getRoadHistory(city, x, y) {
  return Object.values(city.traffic?.records ?? {}).filter(({ point, retiredDay }) => retiredDay !== null && point?.x === x && point.y === y)
    .sort((first, second) => second.id - first.id);
}

export function getRemovedLines(city) {
  return Object.values(city.traffic?.records ?? {}).filter(({ kind, retiredDay }) => kind === 'line' && retiredDay !== null)
    .sort((first, second) => second.id - first.id);
}

export function validateTraffic(city) {
  if (!city.traffic) return true;
  const { roads, records, nextRoadId, rest } = city.traffic;
  if (!roads || !records || !rest || !Number.isSafeInteger(nextRoadId) || nextRoadId < 1) return false;
  for (const [key, id] of Object.entries(roads)) {
    const record = records[`road:${id}`];
    if (!city.roads[key] || record?.retiredDay !== null || !record.point || cellKey(record.point.x, record.point.y) !== key) return false;
  }
  for (const [edge, sample] of Object.entries(city.traffic.delays ?? {})) {
    const [from, to] = edge.split('/');
    if (!city.roads[from.replace('@', '')] || !city.roads[to.replace('@', '')] || !Number.isSafeInteger(sample?.wait) || sample.wait < 1 || sample.wait > DELAY_WINDOW
      || !Number.isSafeInteger(sample.step) || sample.step < 0 || sample.step > city.step) return false;
  }
  return Object.values(records).every((record) => record?.today && Array.isArray(record.days) && record.days.length <= 7
    && (record.kind === 'line' || (record.kind === 'road' && isMapCell(record.point?.x, record.point?.y))));
}
