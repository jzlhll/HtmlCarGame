import {
  adjacentCells, cellKey, cornerHeight, DIRECTIONS, getOutsideEntry, isMapCell, MAX_ROAD_SLOPE, roadSlope, terrainAt,
} from './terrain.js';
import { getRoadConnections, getWaterConnection, getWaterNetworks, isBuildingConnected } from './world-networks.js';
import { findPipeRescue, findRoadRescue } from './world-rescue.js';
import { getSewageAt, isTreatmentUnlocked } from './utilities.js';
import { getFreightRestrictionImpact, markRoadChange, markRoadConstruction } from './traffic.js';

export { cellKey, cornerHeight, getOutsideEntry, MAP_SIZE, OUTSIDE_ENTRY, terrainAt } from './terrain.js';
export { getRoadConnections, getRoadRoute, getWaterConnection, getWaterNetworks, isBuildingConnected } from './world-networks.js';

const BUILDING_TYPES = {
  residential: { name: '联排住宅', zoneName: '住宅用地', size: 2, relief: 1, subsidy: 400, partnerFee: 100, maintenance: 0 },
  commercial: { name: '街角商店', zoneName: '商业用地', size: 2, relief: 1, subsidy: 600, partnerFee: 120, maintenance: 8 },
  industrial: { name: '日用品工厂', zoneName: '工业用地', size: 3, relief: 2, subsidy: 1500, partnerFee: 300, maintenance: 12 },
  pump: { name: '湖岸泵站', size: 2, relief: 1, price: 1200, maintenance: 20 },
  school: { name: '小学', size: 3, depth: 2, relief: 1, price: 1200, maintenance: 12 },
  park: { name: '街区公园', size: 2, relief: 1, price: 300, maintenance: 4 },
  funeral: { name: '殡仪服务站', size: 3, depth: 2, relief: 1, price: 900, maintenance: 8 },
  treatment: { name: '污水处理站', size: 2, relief: 1, price: 900, maintenance: 8 },
};
const LINE_TYPES = {
  road: { label: '道路', collection: 'roads', price: 60 },
  pipe: { label: '管道', collection: 'pipes', price: 20 },
};

const occupation = new WeakMap();

export function createCity({ seed = 1, mapId = 'opening' } = {}) {
  if (!['opening', 'benchmark'].includes(mapId)) throw new RangeError('Unknown city map.');
  const outside = getOutsideEntry({ mapId });
  const roads = {};
  for (let x = 0; x <= outside.x; x += 1) {
    const y = outside.y;
    roads[cellKey(x, y)] = { x, y, paid: 0, external: true };
  }
  return {
    seed: Number.isSafeInteger(seed) ? seed : 1,
    mapId,
    terrainVersion: 1,
    step: 0,
    money: 12000,
    population: 0,
    nextId: 1,
    roads,
    pipes: {},
    zones: [],
    zoneBatches: {},
    buildings: [],
    removedBuildings: [],
    rescue: { grant: null, lostRoad: [], lostWater: [] },
    ledger: [],
  };
}

export function recordTransaction(city, { category, label, amount }) {
  if (amount === 0) return;
  city.money += amount;
  city.ledger.push({ step: city.step, category, label, amount });
}

function rectangleCells(x, y, width, height) {
  const cells = [];
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) cells.push({ x: column, y: row });
  }
  return cells;
}

function getOccupation(city) {
  const cached = occupation.get(city);
  if (cached?.zones === city.zones && cached.buildings === city.buildings) return cached;

  const zonesAt = new Map();
  const buildingsAt = new Map();
  for (const zone of city.zones) {
    for (const cell of zone.cells) zonesAt.set(cellKey(cell.x, cell.y), zone);
  }
  for (const building of city.buildings) {
    for (const cell of rectangleCells(building.x, building.y, building.width, building.height)) {
      buildingsAt.set(cellKey(cell.x, cell.y), building);
    }
  }

  const index = { zones: city.zones, buildings: city.buildings, zonesAt, buildingsAt };
  occupation.set(city, index);
  return index;
}

function plan(ok, reason, cells = [], extras = {}) {
  return { ok, reason, cells, cost: 0, conflicts: [], ...extras };
}

function conflict(cell, reason) {
  return { x: cell.x, y: cell.y, reason };
}

function terrainConflict(city, cell) {
  const tile = terrainAt(cell.x, cell.y, city.mapId);
  if (!tile) return conflict(cell, '超出城市边界');
  if (tile.type === 'sea') return conflict(cell, '占用海水格');
  if (tile.type === 'lake') return conflict(cell, '占用淡水湖格');
  return null;
}

function routeCells(start, end, firstAxis) {
  const current = { ...start };
  const cells = [{ ...current }];
  for (const axis of firstAxis === 'y' ? ['y', 'x'] : ['x', 'y']) {
    while (current[axis] !== end[axis]) {
      current[axis] += Math.sign(end[axis] - current[axis]);
      cells.push({ ...current });
    }
  }
  return cells;
}

function roadGaps(roads, cells, mapId) {
  const gaps = new Map();
  for (const cell of [cells[0], cells.at(-1)]) {
    for (const { x, y } of adjacentCells(cell)) {
      const key = cellKey(x, y);
      const beyond = cellKey(x + x - cell.x, y + y - cell.y);
      if (!roads[key] && roads[beyond] && terrainAt(x, y, mapId)?.type === 'land') gaps.set(key, { x, y });
    }
  }
  return Array.from(gaps.values());
}

function roadConnectionSlopes(roads, newCells, mapId) {
  const connections = [];
  for (const cell of newCells) {
    for (const other of adjacentCells(cell)) {
      if (roads[cellKey(other.x, other.y)]) connections.push({ cell, slope: roadSlope(cell, other, mapId) });
    }
  }
  return connections;
}

function previewLine(city, { tool, start, axis }, end) {
  const { label, collection, price } = LINE_TYPES[tool];
  const existing = city[collection];
  const cells = routeCells(start, end, axis);
  const newCells = cells.filter(({ x, y }) => !existing[cellKey(x, y)]);
  const conflicts = [];
  const { zonesAt, buildingsAt } = getOccupation(city);
  for (const cell of cells) {
    const key = cellKey(cell.x, cell.y);
    const blocked = terrainConflict(city, cell);
    if (blocked) conflicts.push(blocked);
    else if (tool === 'road' && (zonesAt.has(key) || buildingsAt.has(key))) {
      conflicts.push(conflict(cell, '已有建筑或分区，须先拆除'));
    }
  }

  let maxSlope = 0;
  if (tool === 'road') {
    for (let i = 1; i < cells.length; i += 1) {
      const slope = roadSlope(cells[i - 1], cells[i], city.mapId);
      maxSlope = Math.max(slope, maxSlope);
      if (slope > MAX_ROAD_SLOPE) conflicts.push(conflict(cells[i], `道路纵坡 ${slope}% 超过 12%`));
    }

    // 侧面相邻的道路只在坡度合法时形成路口，预览拦住所有邻接边都接不通的方案。
    const connections = roadConnectionSlopes(existing, newCells, city.mapId);
    const drivable = connections.filter(({ slope }) => slope <= MAX_ROAD_SLOPE);
    const relevantConnections = drivable.length ? drivable : connections;
    for (const { cell, slope } of relevantConnections) {
      maxSlope = Math.max(slope, maxSlope);
      if (slope > MAX_ROAD_SLOPE) conflicts.push(conflict(cell, `接入旧路的纵坡 ${slope}% 超过 12%`));
    }
  }

  const cost = newCells.length * price;
  const paidCells = Object.values(existing).filter((cell) => !cell.external).length;
  const maintenanceDelta = Math.ceil((paidCells + newCells.length) / 10) - Math.ceil(paidCells / 10);
  const balanceError = cost > 0 && city.money < cost ? `余额不足，${label}需要 ${cost} 元` : '';
  const reason = conflicts[0]?.reason ?? balanceError;
  const result = plan(!reason, reason, cells, { cost, maxSlope, conflicts, newCells, maintenanceDelta });
  if (tool === 'road' && result.ok) {
    const projected = { ...existing };
    for (const cell of newCells) projected[cellKey(cell.x, cell.y)] = cell;
    const connected = getRoadConnections({ roads: projected, mapId: city.mapId });
    result.connected = cells.every(({ x, y }) => connected.has(cellKey(x, y)));
    result.gaps = roadGaps(projected, cells, city.mapId);
  }
  return result;
}

function frontage(lot, direction) {
  const { x, y, width, height } = lot;
  if (direction === 'north' || direction === 'south') {
    return rectangleCells(x, direction === 'north' ? y : y + height - 1, width, 1);
  }
  return rectangleCells(direction === 'west' ? x : x + width - 1, y, 1, height);
}

function outsideDoor(entrance, direction) {
  const offset = DIRECTIONS[direction];
  return { x: entrance.x + offset.x, y: entrance.y + offset.y };
}

function getFrontage(city, lot, direction, entranceOffset) {
  const doors = frontage(lot, direction).map((entrance) => ({ entrance, roadCell: outsideDoor(entrance, direction) }));
  if (entranceOffset !== undefined) return doors[Math.min(entranceOffset, doors.length - 1)];

  const connected = getRoadConnections(city);
  return doors.find(({ roadCell }) => connected.has(cellKey(roadCell.x, roadCell.y)))
    ?? doors.find(({ roadCell }) => city.roads[cellKey(roadCell.x, roadCell.y)]) ?? doors[0];
}

function siteConflicts(city, cells, maxRelief) {
  const { zonesAt, buildingsAt } = getOccupation(city);
  const conflicts = [];
  let low = Infinity;
  let high = -Infinity;
  for (const cell of cells) {
    const { x, y } = cell;
    const key = cellKey(x, y);
    const blocked = terrainConflict(city, cell);
    if (blocked) conflicts.push(blocked);
    else if (city.roads[key] || zonesAt.has(key) || buildingsAt.has(key)) {
      conflicts.push(conflict(cell, '已有道路、分区或建筑'));
    }
    for (const corner of [cornerHeight(x, y, city.mapId), cornerHeight(x + 1, y, city.mapId),
      cornerHeight(x, y + 1, city.mapId), cornerHeight(x + 1, y + 1, city.mapId)]) {
      low = Math.min(low, corner);
      high = Math.max(high, corner);
    }
  }

  const relief = Math.round((high - low) * 100) / 100;
  if (!conflicts.length && relief > maxRelief) {
    for (const cell of cells) conflicts.push(conflict(cell, `占地落差 ${relief} 米超过 ${maxRelief} 米`));
  }
  return conflicts;
}

function partitions(start, end, size, anchorHigh) {
  const pieces = [];
  for (let offset = 0; offset <= end - start; offset += size) {
    const length = Math.min(size, end - start + 1 - offset);
    pieces.push({ start: anchorHigh ? end - offset - length + 1 : start + offset, length });
  }
  return pieces;
}

function previewZone(city, { tool, start, direction, maxLots, entranceOffset }, end) {
  const rules = BUILDING_TYPES[tool];
  const { size } = rules;
  const single = start.x === end.x && start.y === end.y;
  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const right = single ? left + size - 1 : Math.max(start.x, end.x);
  const bottom = single ? top + size - 1 : Math.max(start.y, end.y);
  const columns = partitions(left, right, size, direction === 'east');
  const rows = partitions(top, bottom, size, direction === 'south');
  const lots = [];
  const conflicts = [];
  for (const row of rows) {
    for (const column of columns) {
      const footprint = { x: column.start, y: row.start, width: column.length, height: row.length };
      const cells = rectangleCells(footprint.x, footprint.y, footprint.width, footprint.height);
      const blocked = siteConflicts(city, cells, rules.relief);
      if (blocked.length) {
        conflicts.push(...blocked);
        continue;
      }
      const complete = footprint.width === size && footprint.height === size;
      lots.push({ type: tool, ...footprint, direction, ...getFrontage(city, footprint, direction, entranceOffset), cells, complete });
    }
  }

  const buildableLots = lots.filter((lot) => lot.complete).length;
  const roadLots = lots.filter((lot) => lot.complete && isBuildingConnected(city, lot)).length;
  const cells = rectangleCells(left, top, right - left + 1, bottom - top + 1);
  const reason = lots.length ? '' : conflicts[0]?.reason ?? '没有可划分的用地';
  return plan(lots.length > 0, reason, cells, {
    lots,
    buildableLots,
    roadLots,
    maxLots: maxLots ?? null,
    subsidy: getZoneSubsidy(city, tool),
    conflicts,
    maintenanceDelta: 0,
  });
}

function previewPump(city, { start, direction, entranceOffset }) {
  const { size, relief, price, maintenance } = BUILDING_TYPES.pump;
  const footprint = { x: start.x, y: start.y, width: size, height: size };
  const cells = rectangleCells(start.x, start.y, size, size);
  const conflicts = siteConflicts(city, cells, relief);
  const waterside = DIRECTIONS[direction].opposite;
  const intakeCells = frontage(footprint, waterside).map((cell) => outsideDoor(cell, waterside));
  const intake = intakeCells.find((cell) => terrainAt(cell.x, cell.y, city.mapId)?.type === 'lake');
  if (!intake) {
    const sea = intakeCells.find((cell) => terrainAt(cell.x, cell.y, city.mapId)?.type === 'sea');
    const reason = sea ? '此处为海水，请将进水口朝向淡水湖' : '泵站进水口必须紧邻淡水湖';
    conflicts.push(conflict(sea ?? intakeCells[0], reason));
  }
  const door = getFrontage(city, footprint, direction, entranceOffset);
  if (!city.roads[cellKey(door.roadCell.x, door.roadCell.y)]) {
    conflicts.push(conflict(door.roadCell, '泵站维护入口需要相邻道路'));
  }

  const reason = conflicts[0]?.reason ?? (city.money < price ? `余额不足，泵站需要 ${price} 元` : '');
  const building = { type: 'pump', ...footprint, direction, ...door, intake };
  return plan(!reason, reason, cells, { cost: price, conflicts, building, maintenanceDelta: maintenance });
}

function previewFacility(city, { tool, start, direction, entranceOffset }) {
  if (tool === 'treatment' && !isTreatmentUnlocked(city)) return plan(false, '污水处理站在常住人口达到 24 人时解锁');

  const { size, depth = size, relief, price, maintenance, name } = BUILDING_TYPES[tool];
  const rotated = direction === 'east' || direction === 'west';
  const footprint = { x: start.x, y: start.y, width: rotated ? depth : size, height: rotated ? size : depth };
  const cells = rectangleCells(start.x, start.y, footprint.width, footprint.height);
  const conflicts = siteConflicts(city, cells, relief);
  const door = getFrontage(city, footprint, direction, entranceOffset);
  if (!isMapCell(door.roadCell.x, door.roadCell.y)) conflicts.push(conflict(door.roadCell, '设施入口超出城市边界'));
  else if (!city.roads[cellKey(door.roadCell.x, door.roadCell.y)]) {
    conflicts.push(conflict(door.roadCell, '公共设施的入口需要相邻道路'));
  }
  const building = { type: tool, ...footprint, direction, ...door };
  const reason = conflicts[0]?.reason ?? (city.money < price ? `余额不足，${name}需要 ${price} 元` : '');
  return plan(!reason, reason, cells, { cost: price, conflicts, building, maintenanceDelta: maintenance });
}

function withoutCells(collection, cells) {
  const result = { ...collection };
  for (const { x, y } of cells) delete result[cellKey(x, y)];
  return result;
}

function demolitionImpacts(city, projected) {
  const lostRoad = [];
  const lostWater = [];
  const beforeWater = getWaterNetworks(city);
  const afterWater = getWaterNetworks(projected);
  for (const building of projected.buildings) {
    if (isBuildingConnected(city, building) && !isBuildingConnected(projected, building)) lostRoad.push(building);
    if (!['pump', 'park', 'treatment'].includes(building.type) && getWaterConnection(city, building.entrance, beforeWater)?.capacity
      && !getWaterConnection(projected, building.entrance, afterWater)?.capacity) lostWater.push(building);
  }
  return { lostRoad, lostWater };
}

function pickupRestriction(city, building) {
  const pickups = city.services?.pickups ?? [];
  if (building.type === 'residential' && pickups.some((job) => job.homeId === building.id
    && (job.status === 'waiting' || job.status === 'outbound'))) return '住宅尚有接运事项，请先完成接运';
  if (building.type === 'funeral' && pickups.some((job) => job.stationId === building.id
    && (job.status === 'outbound' || job.status === 'returning'))) return '服务站车辆正在接运，请等车辆返回';
  if (building.type === 'funeral' && city.services?.hearses?.some((vehicle) => vehicle.stationId === building.id && vehicle.trip)) {
    return '服务站车辆仍在返程，请等车辆返回';
  }
  return '';
}

function previewDemolition(city, { start, underground }, end) {
  const candidateCells = underground || city.roads[cellKey(start.x, start.y)] ? routeCells(start, end, 'x') : [start];
  const key = cellKey(start.x, start.y);
  const { zonesAt, buildingsAt } = getOccupation(city);
  const building = underground ? undefined : buildingsAt.get(key);
  const zone = underground ? undefined : zonesAt.get(key);
  if (building || zone) {
    const cells = building ? rectangleCells(building.x, building.y, building.width, building.height) : zone.cells;
    const restriction = building ? pickupRestriction(city, building) : '';
    if (restriction) return plan(false, restriction, cells, { conflicts: cells.map((cell) => conflict(cell, restriction)) });

    const refund = building && BUILDING_TYPES[building.type].price ? Math.floor(building.paid / 2) : 0;
    const residents = building?.type === 'residential' ? building.residents ?? 0 : 0;
    const projected = { ...city, buildings: city.buildings.filter((item) => item !== building) };
    return plan(true, '', cells, {
      cost: -refund,
      refund,
      building,
      zone,
      impacts: { ...demolitionImpacts(city, projected), residents },
      requiresOccupiedConfirmation: residents > 0,
      maintenanceDelta: building ? -BUILDING_TYPES[building.type].maintenance : 0,
    });
  }

  const collection = underground ? 'pipes' : 'roads';
  const existing = city[collection];
  const conflicts = [];
  const removed = [];
  for (const cell of candidateCells) {
    const item = existing[cellKey(cell.x, cell.y)];
    if (item?.external) conflicts.push(conflict(cell, '城外公路由外部维护，不能拆除'));
    else if (item) removed.push(item);
  }
  const projected = { ...city, [collection]: withoutCells(existing, removed) };
  const refund = removed.reduce((total, cell) => total + Math.floor(cell.paid / 2), 0);
  const lineCells = Object.values(existing).filter((cell) => !cell.external).length;
  const maintenanceDelta = Math.ceil((lineCells - removed.length) / 10) - Math.ceil(lineCells / 10);
  const ok = removed.length > 0 && conflicts.length === 0;
  const reason = conflicts[0]?.reason ?? (ok ? '' : underground ? '这里没有管道' : '这里没有可拆除的道路、分区或建筑');
  return plan(ok, reason, ok ? removed.map(({ x, y }) => ({ x, y })) : candidateCells, {
    cost: -refund,
    refund,
    conflicts,
    collection,
    impacts: { ...demolitionImpacts(city, projected), residents: 0 },
    maintenanceDelta,
  });
}

function previewRescue(city, { start, underground }) {
  const { buildingsAt, zonesAt } = getOccupation(city);
  const key = cellKey(start.x, start.y);
  const building = buildingsAt.get(key);
  const mode = underground ? 'pipe' : 'road';
  const rescue = city.rescue;
  if (rescue?.grant) return plan(false, '本城已使用一次市政救助');
  if (!building) return plan(false, '请选择需要恢复通路或供水的现有建筑');

  const loss = underground ? rescue?.lostWater : rescue?.lostRoad;
  if (!loss?.includes(building.id)) return plan(false, underground ? '该建筑没有待修复的断供记录' : '该建筑没有待修复的断路记录');

  const roads = getRoadConnections(city);
  const cells = underground ? findPipeRescue(city, building)
    : findRoadRescue(city, building, roads, (candidate) => buildingsAt.has(candidate) || zonesAt.has(candidate));
  const { collection, price } = LINE_TYPES[mode];
  const newCells = cells.filter(({ x, y }) => !city[collection][cellKey(x, y)]);
  const nominalCost = newCells.length * price;
  let reason = '';
  if (!newCells.length) reason = '当前没有可接通的合法修复路径';
  else if (city.money >= nominalCost) reason = `现有余额足够支付 ${nominalCost} 元修复费`;
  else {
    const repaired = { ...city[collection] };
    for (const cell of newCells) repaired[cellKey(cell.x, cell.y)] = cell;
    const projected = { ...city, [collection]: repaired };
    if (underground && !getWaterConnection(projected, building.entrance)?.capacity) reason = '修复路径无法恢复有效供水';
    if (!underground && !isBuildingConnected(projected, building)) reason = '修复路径无法接通城外道路';
  }

  const lineCells = Object.values(city[collection]).filter((cell) => !cell.external).length;
  return plan(!reason, reason, cells, { collection, mode, building, nominalCost, newCells,
    maintenanceDelta: Math.ceil((lineCells + newCells.length) / 10) - Math.ceil(lineCells / 10) });
}

function previewRestriction(city, { start, axis, enabled }, end) {
  const cells = routeCells(start, end, axis);
  if (typeof enabled !== 'boolean') return plan(false, '请选择限制或恢复货车穿行', cells);
  const conflicts = [];
  const changedCells = [];
  const roads = { ...city.roads };
  for (const cell of cells) {
    const key = cellKey(cell.x, cell.y);
    const road = roads[key];
    if (!road || road.external) conflicts.push(conflict(cell, '只能更改本城已有道路的货车规则'));
    else if (Boolean(road.restricted) !== enabled) {
      changedCells.push(cell);
      roads[key] = { ...road, restricted: enabled };
    }
  }
  if (conflicts.length) return plan(false, conflicts[0].reason, cells, { conflicts });
  const impacts = enabled ? getFreightRestrictionImpact({ ...city, roads }, cells) : { forced: false, trucks: [] };
  const advisory = impacts.forced ? '这里是唯一可通车路径，穿行货车仍需通行' : '';
  return plan(true, '', cells, { roads, changedCells, impacts, advisory });
}

export function previewBuild(city, cmd = {}) {
  const { start, end = start, tool } = cmd;
  for (const cell of [start, end]) {
    if (!cell) return plan(false, '请选择建设位置');
    if (!isMapCell(cell.x, cell.y)) {
      return plan(false, '超出城市边界', [cell], { conflicts: [conflict(cell, '超出城市边界')] });
    }
  }
  if (Object.hasOwn(LINE_TYPES, tool)) return previewLine(city, cmd, end);
  if (tool === 'demolish') return previewDemolition(city, cmd, end);
  if (tool === 'rescue') return previewRescue(city, cmd);
  if (tool === 'restriction') return previewRestriction(city, cmd, end);
  if (!Object.hasOwn(BUILDING_TYPES, tool)) return plan(false, '未知的建造工具');

  const direction = cmd.direction ?? 'south';
  if (!Object.hasOwn(DIRECTIONS, direction)) return plan(false, '请选择有效的道路入口方向');
  const { maxLots, entranceOffset } = cmd;
  if (maxLots !== undefined && (!Number.isSafeInteger(maxLots) || maxLots < 0)) {
    return plan(false, '资助栋数需为非负整数');
  }
  if (entranceOffset !== undefined && (!Number.isInteger(entranceOffset) || entranceOffset < 0
    || entranceOffset >= BUILDING_TYPES[tool].size)) return plan(false, '入口超出建筑临街面');
  if (tool === 'pump') return previewPump(city, { ...cmd, direction });
  if (BUILDING_TYPES[tool].price) return previewFacility(city, { ...cmd, direction });
  return previewZone(city, { ...cmd, direction }, end);
}

function addressFor(city, { roadCell, direction }) {
  const sides = { north: '南侧', south: '北侧', west: '东侧', east: '西侧' };
  const side = sides[direction];
  const outside = getOutsideEntry(city);
  if (roadCell.y === outside.y) {
    if (roadCell.x > outside.x) return `主街 ${roadCell.x - outside.x} 号 · ${side}`;
    return `城外公路 ${roadCell.x + 1} 号 · ${side}`;
  }
  return `第 ${roadCell.y + 1} 街 ${roadCell.x + 1} 号 · ${side}`;
}

export function canFundZone(city, zone) {
  const batch = city.zoneBatches[zone.batchId];
  return Boolean(!batch || batch.limit === null || batch.started < batch.limit);
}

export function getZoneSubsidy(city, type) {
  const rules = BUILDING_TYPES[type];
  return city.simulation?.milestoneStep == null ? rules.subsidy : rules.partnerFee;
}

export function createBuilding(city, zone) {
  if (!city.zones.includes(zone) || !zone.complete || zone.buildingId !== null || !canFundZone(city, zone)) return null;

  const { type, x, y, width, height, direction, entrance, roadCell } = zone;
  const building = {
    id: city.nextId++, type, x, y, width, height, direction, entrance, roadCell, zoneId: zone.id,
    status: 'construction', address: addressFor(city, zone), paid: 0,
  };
  city.buildings = [...city.buildings, building];
  zone.buildingId = building.id;
  const batch = city.zoneBatches[zone.batchId];
  if (batch) batch.started += 1;
  return building;
}

function trackRescueTargets(city, impacts) {
  if (!city.rescue) city.rescue = { grant: null, lostRoad: [], lostWater: [] };
  const { rescue } = city;
  if (rescue.grant) return;

  const lostRoad = new Set([...rescue.lostRoad, ...(impacts?.lostRoad ?? []).map(({ id }) => id)]);
  const lostWater = new Set([...rescue.lostWater, ...(impacts?.lostWater ?? []).map(({ id }) => id)]);
  if (!lostRoad.size && !lostWater.size) return;

  rescue.lostRoad = city.buildings.filter((building) => lostRoad.has(building.id) && !isBuildingConnected(city, building))
    .map(({ id }) => id);
  rescue.lostWater = city.buildings.filter((building) => lostWater.has(building.id)
    && !getWaterConnection(city, building.entrance)?.capacity).map(({ id }) => id);
}

export function applyBuild(city, cmd) {
  const result = previewBuild(city, cmd);
  if (!result.ok) return result;

  const { tool } = cmd;
  if (Object.hasOwn(LINE_TYPES, tool)) {
    const { collection, price, label } = LINE_TYPES[tool];
    if (!result.newCells.length) return result;
    const addition = { ...city[collection] };
    for (const cell of result.newCells) addition[cellKey(cell.x, cell.y)] = { ...cell, paid: price };
    const cityBefore = city[collection];
    city[collection] = addition;
    if (tool === 'road') markRoadConstruction(city, { ...city, roads: cityBefore }, result.newCells);
    recordTransaction(city, { category: 'construction', label: `铺设${label}`, amount: -result.cost });
  } else if (tool === 'restriction') {
    if (!result.changedCells.length) return result;
    city.roads = result.roads;
    markRoadChange(city, result.changedCells, cmd.enabled ? '限制货车穿行' : '恢复货车穿行');
    delete result.roads;
  } else if (tool === 'rescue') {
    const { collection, mode, nominalCost, newCells } = result;
    const repaired = { ...city[collection] };
    for (const cell of newCells) repaired[cellKey(cell.x, cell.y)] = { ...cell, paid: 0 };
    const cityBefore = city[collection];
    city[collection] = repaired;
    if (mode === 'road') markRoadConstruction(city, { ...city, roads: cityBefore }, newCells);
    city.rescue.grant = { step: city.step, mode, nominalCost, cells: newCells };
    city.rescue.lostRoad = [];
    city.rescue.lostWater = [];
  } else if (result.building && tool !== 'demolish') {
    const building = { ...result.building, id: city.nextId++, status: 'open', zoneId: null, paid: result.cost };
    building.address = addressFor(city, building);
    city.buildings = [...city.buildings, building];
    recordTransaction(city, { category: 'construction', label: `建造${BUILDING_TYPES[tool].name}`, amount: -result.cost });
    result.building = building;
  } else if (tool === 'demolish') {
    if (result.requiresOccupiedConfirmation && cmd.confirmOccupied !== true) {
      return { ...result, ok: false, reason: `请再次确认拆除，${result.impacts.residents} 人将迁离` };
    }
    if (result.collection === 'roads') markRoadChange(city, result.cells, '拆除道路', true);
    if (result.collection) city[result.collection] = withoutCells(city[result.collection], result.cells);
    if (result.building) {
      city.buildings = city.buildings.filter((building) => building !== result.building);
      city.removedBuildings.push(result.building);
    }
    if (result.zone) city.zones = city.zones.filter((zone) => zone !== result.zone);
    recordTransaction(city, { category: 'construction', label: '拆除回收', amount: result.refund });
  } else {
    const batchId = city.nextId++;
    city.zoneBatches[batchId] = { limit: result.maxLots, started: 0 };
    result.lots = result.lots.map((lot) => ({ ...lot, id: city.nextId++, batchId, buildingId: null }));
    city.zones = [...city.zones, ...result.lots];
  }
  trackRescueTargets(city, result.impacts);
  return result;
}

function waterDescription(connection) {
  if (!connection) return '入户口两格内没有可接入管道';
  if (connection.capacity === 0) return '管网没有可用的淡水泵站';
  return `已接入清水管网，供水能力 ${connection.capacity} 单位`;
}

function lotDetails(city, lot, isZone) {
  const road = city.roads[cellKey(lot.roadCell.x, lot.roadCell.y)];
  const connected = isBuildingConnected(city, lot);
  const water = getWaterConnection(city, lot.entrance);
  const roadDescription = !road ? '入口旁缺少道路' : connected ? '已连通城外道路' : '门前道路尚未连通城外';
  const rules = BUILDING_TYPES[lot.type];
  const lines = [roadDescription];
  if (lot.type === 'pump') {
    const network = getWaterNetworks(city).networks.find(({ pumps }) => pumps.includes(lot.id));
    lines.push(network ? '机组已接管，供水能力 48 单位' : connected ? '机组等待接管' : '维护入口中断，机组停止供水');
  } else if (lot.type === 'treatment') {
    lines.push(!water ? '处理站等待接管' : connected ? '与管网接通，处理能力 48 单位/小时' : '维护入口中断，处理站停止运行');
  } else if (lot.type !== 'park') {
    lines.push(waterDescription(water));
  }
  if (isZone) {
    const subsidy = getZoneSubsidy(city, lot.type);
    if (!lot.complete) lines.unshift(`用地不足 ${rules.size} × ${rules.size} 格`);
    else if (!canFundZone(city, lot)) lines.unshift('本次划区已达到资助上限');
    else if (city.money < subsidy) lines.unshift(`市政余额不足，开工补助 ${subsidy} 元`);
    else if (connected && water?.capacity) lines.unshift('等待模拟时间受理建设需求');
  } else {
    if (lot.status === 'construction') lines.unshift('正在施工');
    else if (lot.type === 'residential') lines.push(`居民 ${lot.residents ?? 0} 人`);
    lines.push(lot.address);
  }
  const sewage = isZone ? null : getSewageAt(city, lot.id);
  if (sewage) lines.push(`排污积压 ${Math.round(sewage.backlog * 100) / 100} 单位`);
  return { title: isZone ? rules.zoneName : rules.name, lines, roadConnected: connected, water };
}

export function inspectCell(city, x, y) {
  const terrain = terrainAt(x, y, city.mapId);
  if (!terrain) return { title: '城市边界', lines: ['此处超出建设范围'] };

  const key = cellKey(x, y);
  const { zonesAt, buildingsAt } = getOccupation(city);
  const zone = zonesAt.get(key);
  const building = buildingsAt.get(key);
  const road = city.roads[key];
  const pipe = city.pipes[key];
  const details = { x, y, terrain, zone, building, road, pipe };
  if (building || zone) return { ...details, ...lotDetails(city, building ?? zone, !building) };

  const lines = [`地块 (${x}, ${y})，标高 ${terrain.height} 米`];
  if (road) lines.push(getRoadConnections(city).has(key) ? '已连通城外公路' : '尚未连通城外公路');
  if (road?.restricted) {
    const { forced, trucks } = getFreightRestrictionImpact(city, [{ x, y }]);
    lines.push(forced ? '货车限穿 · 唯一通道须保留通行' : '货车限穿 · 本街装卸允许驶入');
    if (trucks.length) lines.push(`需沿唯一通道通行的货车 ${trucks.length} 辆`);
  }
  if (pipe) {
    const network = getWaterNetworks(city).networkByCell.get(key);
    lines.push(`地下管网 ${network.cells.length} 格，供水能力 ${network.capacity} 单位`);
  }
  const title = road ? road.external ? '城外公路' : '道路' : pipe ? '地下管道' : { land: '陆地', lake: '淡水湖', sea: '海水' }[terrain.type];
  return { ...details, title, lines };
}
