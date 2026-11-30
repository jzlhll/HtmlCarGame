import { adjacentCells, cellKey, MAP_SIZE, MAX_ROAD_SLOPE, roadSlope, terrainAt } from './terrain.js';
import { getWaterNetworks, isBuildingConnected } from './world-networks.js';

const LAND_CELLS = MAP_SIZE * MAP_SIZE;
const NEW_CELL_WEIGHT = LAND_CELLS + 1;

function coordinateOrder({ x, y }) {
  return String(y * MAP_SIZE + x).padStart(4, '0');
}

function before(left, right) {
  return left.score !== right.score ? left.score < right.score : left.order < right.order;
}

function push(queue, node) {
  let index = queue.length;
  queue.push(node);
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (!before(node, queue[parent])) break;
    queue[index] = queue[parent];
    index = parent;
  }
  queue[index] = node;
}

function pop(queue) {
  const first = queue[0];
  const last = queue.pop();
  if (!queue.length) return first;

  let index = 0;
  while (index * 2 + 1 < queue.length) {
    let child = index * 2 + 1;
    if (child + 1 < queue.length && before(queue[child + 1], queue[child])) child += 1;
    if (!before(queue[child], last)) break;
    queue[index] = queue[child];
    index = child;
  }
  queue[index] = last;
  return first;
}

function findRepair(starts, target, existing, legal, road = false, mapId) {
  const queue = [];
  const best = new Map();
  const consider = (cell, prior) => {
    const key = cellKey(cell.x, cell.y);
    if (!legal(cell, key)) return;
    const score = (prior?.score ?? 0) + 1 + (existing[key] ? 0 : NEW_CELL_WEIGHT);
    const node = { cell, key, score, order: (prior?.order ?? '') + coordinateOrder(cell), prior };
    const earlier = best.get(key);
    if (earlier && !before(node, earlier)) return;
    best.set(key, node);
    push(queue, node);
  };

  for (const cell of starts) consider(cell, null);
  while (queue.length) {
    const node = pop(queue);
    if (node !== best.get(node.key)) continue;
    if (target(node.key)) {
      const path = [];
      for (let current = node; current; current = current.prior) path.push(current.cell);
      return path.reverse();
    }
    for (const cell of adjacentCells(node.cell)) {
      if (!road || roadSlope(node.cell, cell, mapId) <= MAX_ROAD_SLOPE) consider(cell, node);
    }
  }
  return [];
}

export function findRoadRescue(city, building, connected, occupied) {
  return findRepair([building.roadCell], (key) => connected.has(key), city.roads,
    ({ x, y }, key) => Boolean(city.roads[key] || (!occupied(key) && terrainAt(x, y, city.mapId)?.type === 'land')), true, city.mapId);
}

function withinPipeReach(entrance, mapId) {
  const cells = [entrance];
  const visited = new Set([cellKey(entrance.x, entrance.y)]);
  for (const first of [entrance, ...adjacentCells(entrance).filter(({ x, y }) => terrainAt(x, y, mapId)?.type === 'land')]) {
    for (const cell of adjacentCells(first)) {
      const key = cellKey(cell.x, cell.y);
      if (visited.has(key) || terrainAt(cell.x, cell.y, mapId)?.type !== 'land') continue;
      visited.add(key);
      cells.push(cell);
    }
  }
  return cells;
}

export function findPipeRescue(city, building) {
  const water = getWaterNetworks(city);
  const targets = new Set();
  const connectedPumps = new Set();
  for (const network of water.networks) {
    if (!network.capacity) continue;
    for (const { x, y } of network.cells) targets.add(cellKey(x, y));
    for (const id of network.pumps) connectedPumps.add(id);
  }

  for (const pump of city.buildings) {
    if (pump.type !== 'pump' || connectedPumps.has(pump.id) || !isBuildingConnected(city, pump)) continue;
    for (const { x, y } of withinPipeReach(pump.entrance, city.mapId)) targets.add(cellKey(x, y));
  }
  if (!targets.size) return [];

  return findRepair(withinPipeReach(building.entrance, city.mapId), (key) => targets.has(key), city.pipes,
    ({ x, y }) => terrainAt(x, y, city.mapId)?.type === 'land');
}
