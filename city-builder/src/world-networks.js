import { adjacentCells, cellKey, getOutsideEntry, MAP_SIZE, MAX_ROAD_SLOPE, roadSlope, terrainAt } from './terrain.js';

const roadConnections = new WeakMap();
const waterSystems = new WeakMap();
const roadGraphs = new WeakMap();

const PUMP_CAPACITY = 48;
const PIPE_REACH = 2;
const CELL_COUNT = MAP_SIZE * MAP_SIZE;
const NO_DISTANCE = 0xffff;

export function getRoadNeighbors(roads, cell, mapId) {
  return adjacentCells(cell).filter(({ x, y }) => roads[cellKey(x, y)]
    && roadSlope(cell, { x, y }, mapId) <= MAX_ROAD_SLOPE);
}

export function getRoadConnections(city) {
  const cached = roadConnections.get(city.roads);
  if (cached) return cached;

  const connected = new Set();
  const outside = getOutsideEntry(city);
  const queue = [outside];
  connected.add(cellKey(outside.x, outside.y));
  for (let i = 0; i < queue.length; i += 1) {
    for (const cell of getRoadNeighbors(city.roads, queue[i], city.mapId)) {
      const key = cellKey(cell.x, cell.y);
      if (connected.has(key)) continue;
      connected.add(key);
      queue.push(cell);
    }
  }
  roadConnections.set(city.roads, connected);
  return connected;
}

export function isBuildingConnected(city, building, connections = getRoadConnections(city)) {
  return Boolean(building.roadCell && connections.has(cellKey(building.roadCell.x, building.roadCell.y)));
}

function rebuildRoute(previous, end) {
  const path = [];
  for (let point = end; point; point = previous.get(cellKey(point.x, point.y))) path.push({ x: point.x, y: point.y });
  return path.reverse();
}

function roadIndex({ x, y }) {
  return y * MAP_SIZE + x;
}

function shortestRoadTree(city, start) {
  if (!city.roads[cellKey(start.x, start.y)]) return null;
  let graph = roadGraphs.get(city.roads);
  if (!graph) {
    const neighbors = Array(CELL_COUNT);
    for (const road of Object.values(city.roads)) {
      neighbors[roadIndex(road)] = getRoadNeighbors(city.roads, road, city.mapId).map(roadIndex);
    }
    graph = { neighbors, sources: new Map() };
    roadGraphs.set(city.roads, graph);
  }

  const origin = roadIndex(start);
  const known = graph.sources.get(origin);
  if (known) return known;

  const distance = new Uint16Array(CELL_COUNT).fill(NO_DISTANCE);
  const previous = new Int16Array(CELL_COUNT).fill(-1);
  const queue = new Int16Array(CELL_COUNT);
  distance[origin] = 0;
  queue[0] = origin;
  let length = 1;
  for (let i = 0; i < length; i += 1) {
    const cell = queue[i];
    for (const next of graph.neighbors[cell]) {
      if (distance[next] !== NO_DISTANCE) continue;
      distance[next] = distance[cell] + 1;
      previous[next] = cell;
      queue[length++] = next;
    }
  }
  const tree = { distance, previous };
  if (graph.sources.size >= 256) graph.sources.delete(graph.sources.keys().next().value);
  graph.sources.set(origin, tree);
  return tree;
}

export function getRoadDistance(city, start, end) {
  if (!start || !end || !city.roads[cellKey(end.x, end.y)]) return Infinity;
  const distance = shortestRoadTree(city, start)?.distance[roadIndex(end)] ?? NO_DISTANCE;
  return distance === NO_DISTANCE ? Infinity : distance;
}

export function getRoadRoute(city, start, end, accepts = null) {
  if (!start || !end) return null;
  const startKey = cellKey(start.x, start.y);
  const endKey = cellKey(end.x, end.y);
  if (!city.roads[startKey] || !city.roads[endKey]) return null;
  if (!accepts) {
    const { distance, previous } = shortestRoadTree(city, start);
    const destination = roadIndex(end);
    if (distance[destination] === NO_DISTANCE) return null;
    const path = [];
    for (let cell = destination; cell >= 0; cell = previous[cell]) path.push({ x: cell % MAP_SIZE, y: Math.floor(cell / MAP_SIZE) });
    return path.reverse();
  }

  const queue = [start];
  const previous = new Map([[startKey, null]]);
  for (let i = 0; i < queue.length; i += 1) {
    const cell = queue[i];
    if (cell.x === end.x && cell.y === end.y) return rebuildRoute(previous, cell);
    for (const next of getRoadNeighbors(city.roads, cell, city.mapId)) {
      const key = cellKey(next.x, next.y);
      if (previous.has(key) || (accepts && !accepts(next, key))) continue;
      previous.set(key, cell);
      queue.push(next);
    }
  }
  return null;
}

export function getTimedRoadRoute(city, start, end, delays, accepts) {
  const unreachable = { route: null, steps: Infinity };
  if (!delays.size) {
    const route = getRoadRoute(city, start, end, accepts);
    return route ? { route, steps: route.length - 1 } : unreachable;
  }
  if (!start || !end) return unreachable;
  const startKey = cellKey(start.x, start.y);
  const endKey = cellKey(end.x, end.y);
  if (!city.roads[startKey] || !city.roads[endKey]) return unreachable;

  const distances = new Map([[startKey, 0]]);
  const previous = new Map([[startKey, null]]);
  const buckets = new Map([[0, [start]]]);
  let open = 1;
  for (let steps = 0; open; steps += 1) {
    const bucket = buckets.get(steps);
    if (!bucket) continue;
    for (const cell of bucket) {
      open -= 1;
      const key = cellKey(cell.x, cell.y);
      if (distances.get(key) !== steps) continue;
      if (key === endKey) return { route: rebuildRoute(previous, cell), steps };
      for (const next of getRoadNeighbors(city.roads, cell, city.mapId)) {
        const neighbor = cellKey(next.x, next.y);
        if (accepts && !accepts(next, neighbor)) continue;
        const delay = delays.get(`${key}/${neighbor}`) ?? 0;
        const arrival = steps + 1 + delay;
        if (distances.has(neighbor) && arrival >= distances.get(neighbor)) continue;
        distances.set(neighbor, arrival);
        previous.set(neighbor, cell);
        if (!buckets.has(arrival)) buckets.set(arrival, []);
        buckets.get(arrival).push(next);
        open += 1;
      }
    }
    buckets.delete(steps);
  }
  return unreachable;
}

function coveringPipes(entrance, networkByCell, mapId) {
  const found = new Map();
  if (!entrance || terrainAt(entrance.x, entrance.y, mapId)?.type !== 'land') return found;

  const visited = new Set([cellKey(entrance.x, entrance.y)]);
  const queue = [{ ...entrance, distance: 0 }];
  for (let i = 0; i < queue.length; i += 1) {
    const { x, y, distance } = queue[i];
    const network = networkByCell.get(cellKey(x, y));
    if (network && !found.has(network.id)) found.set(network.id, { network, cell: { x, y }, distance });
    if (distance === PIPE_REACH) continue;

    // 接户覆盖只经过陆地，不能从湖岸隔水延伸。
    for (const cell of adjacentCells({ x, y })) {
      const key = cellKey(cell.x, cell.y);
      if (visited.has(key) || terrainAt(cell.x, cell.y, mapId)?.type !== 'land') continue;
      visited.add(key);
      queue.push({ ...cell, distance: distance + 1 });
    }
  }
  return found;
}

export function getWaterNetworks(city) {
  const { roads, pipes, buildings } = city;
  const cached = waterSystems.get(city);
  if (cached?.roads === roads && cached.pipes === pipes && cached.buildings === buildings) return cached.system;

  const networks = [];
  const networkByCell = new Map();
  const sortedPipes = Object.values(pipes).sort((left, right) => left.y - right.y || left.x - right.x);
  for (const { x, y } of sortedPipes) {
    const id = cellKey(x, y);
    if (networkByCell.has(id)) continue;

    const network = { id, capacity: 0, cells: [{ x, y }], pumps: [] };
    networks.push(network);
    networkByCell.set(id, network);
    for (let i = 0; i < network.cells.length; i += 1) {
      for (const cell of adjacentCells(network.cells[i])) {
        const key = cellKey(cell.x, cell.y);
        if (!pipes[key] || networkByCell.has(key)) continue;
        networkByCell.set(key, network);
        network.cells.push(cell);
      }
    }
  }

  for (const pump of buildings) {
    if (pump.type !== 'pump' || !isBuildingConnected(city, pump)) continue;
    const pipe = coveringPipes(pump.entrance, networkByCell, city.mapId).values().next().value;
    if (!pipe) continue;
    pipe.network.capacity += PUMP_CAPACITY;
    pipe.network.pumps.push(pump.id);
  }

  const system = { networks, networkByCell };
  waterSystems.set(city, { roads, pipes, buildings, system });
  return system;
}

export function getWaterConnection(city, entrance, system = getWaterNetworks(city), options = {}) {
  const { currentNetworkId, demandByNetwork } = options;
  const candidates = Array.from(coveringPipes(entrance, system.networkByCell, city.mapId).values());
  const remaining = ({ network }) => network.capacity
    - ((demandByNetwork instanceof Map ? demandByNetwork.get(network.id) : demandByNetwork?.[network.id]) ?? 0);
  const current = candidates.find(({ network }) => network.id === currentNetworkId && network.capacity > 0);
  const selected = current ?? candidates.sort((left, right) => Number(right.network.capacity > 0) - Number(left.network.capacity > 0)
    || remaining(right) - remaining(left) || left.distance - right.distance)[0];
  if (!selected) return null;

  const { network, distance, cell } = selected;
  return { networkId: network.id, capacity: network.capacity, distance, cell };
}
