import { cellKey, isMapCell } from './terrain.js';
import { getWaterConnection, getWaterNetworks, isBuildingConnected } from './world-networks.js';

const STEPS_PER_HOUR = 120;
const STEPS_PER_DAY = 24 * STEPS_PER_HOUR;
const OPENING_TIME = 6 * STEPS_PER_HOUR;
const BASIC_CAPACITY = 24;
const STATION_CAPACITY = 48;
const WARNING_LEVEL = 10;
const EPSILON = 1e-9;

function nextMidnight(step) {
  return step + STEPS_PER_DAY - (step + OPENING_TIME) % STEPS_PER_DAY;
}

export function isTreatmentUnlocked(city) {
  if (city.mapId === 'benchmark' && city.benchmark?.subset === true) return false;
  return city.utilities?.unlockedAt != null || city.population >= 24;
}

function createUtilities(step) {
  return {
    step,
    unlockedAt: step,
    startsAt: nextMidnight(step),
    totalInflow: 0,
    totalProcessed: 0,
    points: {},
    stations: {},
  };
}

function districtKey(point) {
  return point.networkId ?? `plot:${cellKey(point.position.x, point.position.y)}`;
}

function flowDistricts(utilities) {
  const districts = new Map();
  const districtAt = (id) => {
    if (!districts.has(id)) districts.set(id, { id, points: [], stations: [], inflow: 0, capacity: 0, backlog: 0, rate: 0 });
    return districts.get(id);
  };
  let inflow = 0;
  let backlog = 0;
  for (const point of Object.values(utilities.points)) {
    const district = districtAt(districtKey(point));
    district.points.push({ point, net: point.rate });
    district.inflow += point.rate;
    district.backlog += point.backlog;
    inflow += point.rate;
    backlog += point.backlog;
  }
  for (const station of Object.values(utilities.stations)) {
    if (station.networkId === null) continue;
    const district = districtAt(station.networkId);
    district.capacity += STATION_CAPACITY;
    district.stations.push(station.id);
  }

  const basicRatio = inflow > BASIC_CAPACITY ? BASIC_CAPACITY / inflow : 1;
  const spareBasic = Math.max(0, BASIC_CAPACITY - inflow);
  for (const district of districts.values()) {
    const afterBasic = district.inflow * (1 - basicRatio);
    const stationRatio = afterBasic > district.capacity ? district.capacity / afterBasic : 1;
    const spareStation = Math.max(0, district.capacity - afterBasic);
    const warningSteps = district.points.map(({ point }) => point.warningStep).filter((step) => step != null);
    district.warningSince = warningSteps.length ? Math.min(...warningSteps) : null;
    district.basicShare = district.inflow * basicRatio;
    district.stationShare = afterBasic * stationRatio;
    for (const flow of district.points) {
      const { point } = flow;
      const baseClear = backlog ? spareBasic * point.backlog / backlog : 0;
      // 基础余力按积压等比例分配，同一区各点扣除后仍保持原有相对比例。
      const stationClear = district.backlog ? spareStation * point.backlog / district.backlog : 0;
      flow.net = point.rate * (1 - basicRatio) * (1 - stationRatio) - baseClear - stationClear;
      district.rate += flow.net;
    }
  }
  return { districts, inflow, backlog };
}

function settleHours(utilities, hours, startStep) {
  while (hours > EPSILON) {
    const { districts, inflow } = flowDistricts(utilities);
    let elapsed = hours;
    for (const district of districts.values()) {
      for (const { point, net } of district.points) {
        if (net < -EPSILON && point.backlog > EPSILON) elapsed = Math.min(elapsed, -point.backlog / net);
      }
    }
    for (const district of districts.values()) {
      const newDistrictBacklog = district.backlog + district.rate * elapsed;
      const warningSince = district.warningSince ?? (newDistrictBacklog >= WARNING_LEVEL - EPSILON && district.rate > EPSILON
        ? Math.ceil(startStep + Math.max(0, (WARNING_LEVEL - district.backlog) / district.rate) * STEPS_PER_HOUR - EPSILON)
        : null);
      for (const { point, net } of district.points) {
        const oldBacklog = point.backlog;
        const newBacklog = oldBacklog + net * elapsed;
        point.backlog = newBacklog > EPSILON ? newBacklog : 0;
        point.warningStep = point.backlog ? warningSince : null;
        if (oldBacklog > EPSILON || net > EPSILON) point.affectedSteps += elapsed * STEPS_PER_HOUR;
        utilities.totalProcessed += oldBacklog + point.rate * elapsed - point.backlog;
      }
    }
    utilities.totalInflow += inflow * elapsed;
    hours -= elapsed;
    startStep += elapsed * STEPS_PER_HOUR;
  }
}

export function advanceUtilities(city) {
  const utilities = city.utilities;
  if (!utilities || city.step <= utilities.step) return;

  let start = Math.max(utilities.step, utilities.startsAt);
  while (start < city.step) {
    const midnight = nextMidnight(start);
    const end = Math.min(midnight, city.step);
    settleHours(utilities, (end - start) / STEPS_PER_HOUR, start);
    if (end === midnight) {
      for (const point of Object.values(utilities.points)) {
        point.previousAffectedSteps = point.affectedSteps;
        point.affectedSteps = 0;
      }
    }
    start = end;
  }
  utilities.step = city.step;
}

export function synchronizeUtilities(city, water) {
  if (!isTreatmentUnlocked(city)) return;
  city.utilities ??= createUtilities(city.step);
  advanceUtilities(city);
  const { points } = city.utilities;
  const networks = getWaterNetworks(city);
  const buildings = new Set();
  const stations = {};
  for (const building of city.buildings) {
    if (building.status !== 'open') continue;
    const { id, entrance, type } = building;
    if (type === 'pump' || type === 'park') continue;
    const supply = water?.points?.get(id);
    const connection = getWaterConnection(city, entrance, networks, { currentNetworkId: supply?.id });
    if (type === 'treatment') {
      stations[id] = { id, networkId: isBuildingConnected(city, building) ? connection?.networkId ?? null : null };
      continue;
    }

    buildings.add(id);
    if (!points[id] && !(supply?.received > 0)) continue;
    const point = points[id] ??= { buildingId: id, position: { ...entrance }, pipe: null,
      networkId: null, rate: 0, backlog: 0, affectedSteps: 0, previousAffectedSteps: 0, warningStep: null };
    point.rate = supply?.received ?? 0;
    point.networkId = connection?.networkId ?? null;
    if (connection) point.pipe = connection.cell;
  }
  for (const [id, point] of Object.entries(points)) {
    if (buildings.has(point.buildingId)) continue;
    if (point.backlog <= EPSILON) {
      delete points[id];
      continue;
    }
    // 建筑拆除后，剩余积压随其原管格保留。补回该段之前只可由基础服务处理。
    point.buildingId = null;
    point.rate = 0;
    const pipe = point.pipe ?? point.position;
    point.networkId = networks.networkByCell.get(cellKey(pipe.x, pipe.y))?.id ?? null;
  }
  city.utilities.stations = stations;
  if (city.step >= city.utilities.startsAt) {
    const { districts } = flowDistricts(city.utilities);
    for (const district of districts.values()) {
      const warningSince = district.warningSince ?? (district.backlog >= WARNING_LEVEL - EPSILON ? city.step : null);
      for (const { point } of district.points) point.warningStep = point.backlog ? warningSince : null;
    }
  }
}

export function getSewageAt(city, buildingId) {
  return city.utilities?.points[buildingId] ?? null;
}

export function getSewageAffectedSteps(city, buildingId) {
  const steps = getSewageAt(city, buildingId)?.previousAffectedSteps ?? 0;
  const rounded = Math.round(steps);
  return Math.abs(steps - rounded) < EPSILON ? rounded : steps;
}

export function getUtilityOverview(city) {
  const utilities = city.utilities;
  const unlocked = isTreatmentUnlocked(city);
  if (!utilities) return { unlocked, active: false, unlockedAt: null, startsAt: null, inflow: 0, capacity: BASIC_CAPACITY,
    backlog: 0, districts: [], points: [] };

  const { districts, inflow, backlog } = flowDistricts(utilities);
  const networks = getWaterNetworks(city);
  const active = city.step >= utilities.startsAt;
  const reports = [...districts.values()].map((district) => {
    const warning = active && (district.warningSince !== null || district.backlog >= WARNING_LEVEL - EPSILON);
    const warningAt = warning || district.rate <= EPSILON ? null
      : Math.max(city.step, utilities.startsAt) + Math.ceil((WARNING_LEVEL - district.backlog) / district.rate * STEPS_PER_HOUR - EPSILON);
    const network = networks.networks.find(({ id }) => id === district.id);
    return { id: district.id, inflow: district.inflow, capacity: district.capacity, backlog: district.backlog, warning, warningAt,
      warningSince: warning ? district.warningSince ?? city.step : null, basicShare: district.basicShare, stationShare: district.stationShare,
      cells: network?.cells ?? district.points.map(({ point }) => point.pipe ?? point.position) };
  });
  return { unlocked, active, unlockedAt: utilities.unlockedAt, startsAt: utilities.startsAt, inflow, backlog,
    capacity: BASIC_CAPACITY + reports.reduce((total, district) => total + district.capacity, 0), districts: reports,
    points: Object.values(utilities.points) };
}

export function validateUtilities(city) {
  const utilities = city.utilities;
  if (!utilities) return true;
  const validQuantity = (number) => Number.isFinite(number) && number >= 0;
  const validStep = (number) => Number.isSafeInteger(number) && number >= 0;
  const validCell = (cell) => cell && isMapCell(cell.x, cell.y);
  const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value);
  if (!validStep(utilities.unlockedAt) || utilities.unlockedAt > city.step || utilities.step !== city.step
    || utilities.startsAt !== nextMidnight(utilities.unlockedAt) || !validQuantity(utilities.totalInflow)
    || !validQuantity(utilities.totalProcessed) || !isRecord(utilities.points) || !isRecord(utilities.stations)) return false;
  const buildings = new Map(city.buildings.map((building) => [building.id, building]));
  const { networkByCell } = getWaterNetworks(city);
  let backlog = 0;
  for (const [id, point] of Object.entries(utilities.points)) {
    if (!isRecord(point) || !validQuantity(point.rate) || !validQuantity(point.backlog) || !validQuantity(point.affectedSteps)
      || !validQuantity(point.previousAffectedSteps) || !validCell(point.position) || (point.pipe !== null && !validCell(point.pipe))
      || (point.networkId !== null && !networkByCell.has(point.networkId))
      || (point.warningStep != null && (!validStep(point.warningStep) || point.warningStep > city.step))
      || (point.buildingId !== null && (String(point.buildingId) !== id || !buildings.has(point.buildingId)))) return false;
    backlog += point.backlog;
  }
  for (const [id, station] of Object.entries(utilities.stations)) {
    if (!isRecord(station) || String(station.id) !== id || buildings.get(station.id)?.type !== 'treatment'
      || (station.networkId !== null && !networkByCell.has(station.networkId))) return false;
  }
  return Math.abs(utilities.totalInflow - utilities.totalProcessed - backlog) <= 1e-6 * Math.max(1, utilities.totalInflow);
}
