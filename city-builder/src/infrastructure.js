import { adjacentCells, cellKey, isMapCell, terrainAt } from './terrain.js';

export const CELL_METERS = 16;
export const CORRIDORS = {
  road: { label: '双向两车道', collection: 'roads', price: 60, icon: 'road', description: '街道两侧可设建筑入口，每方向一车道' },
  avenue: { label: '双向四车道', collection: 'roads', price: 110, icon: 'road', description: '每方向两车道，可在原有街道上拓宽' },
  bridge: { label: '双车道高架', collection: 'roads', price: 170, icon: 'bridge', description: '直线跨越水域或道路，两端在陆地接地' },
  viaduct: { label: '四车道高架', collection: 'roads', price: 240, icon: 'bridge', description: '每方向两车道，两端留出引坡' },
  canal: { label: '引水渠', collection: 'canals', price: 45, icon: 'pump', description: '沿低地开渠，连通淡水湖后可供泵站取水' },
  rail: { label: '地面铁路', collection: 'rails', price: 85, icon: 'rail', description: '铺设双线铁路，可沿临街轨道设站' },
  metro: { label: '地铁隧道', collection: 'metros', price: 150, icon: 'rail', description: '地下铺轨，可穿过建筑；在临街隧道设站' },
};
export const isBridge = tool => tool === 'bridge' || tool === 'viaduct';
export const lanes = kind => kind === 'avenue' || kind === 'viaduct' ? 2 : 1;
export function directionalLanes(road, deck) {
  const ground = lanes(road?.kind);
  if (deck) return lanes(road?.span?.kind);
  return road?.span?.end ? Math.max(ground, lanes(road.span.kind)) : ground;
}
export const groundRoad = road => Boolean(road && !road.deckOnly);
export const roadKey = point => cellKey(point.x, point.y) + (point.deck ? '@' : '');
export function hasRoad(roads, point) {
  const road = point && roads[cellKey(point.x, point.y)];
  return point?.deck ? Boolean(road?.span && !road.span.end) : groundRoad(road);
}
// 每个方向绿灯五步、黄灯一步。黄灯期间车辆只驶离路口。
export function signalColor(step, point, axis) {
  const phase = (step + point.x * 3 + point.y) % 12;
  if (Math.floor(phase / 6) !== axis) return 'red';
  return phase % 6 === 5 ? 'amber' : 'green';
}

const freshwaterCache = new WeakMap();
export function wetCanals(city) {
  if (!city.canals) return new Set();
  if (freshwaterCache.has(city.canals)) return freshwaterCache.get(city.canals);
  const wet = new Set();
  const queue = [];
  const add = cell => {
    const key = cellKey(cell.x, cell.y);
    if (city.canals[key] && !wet.has(key)) { wet.add(key); queue.push(cell); }
  };
  for (const cell of Object.values(city.canals)) {
    if (adjacentCells(cell).some(p => terrainAt(p.x, p.y, city.mapId)?.type === 'lake')) add(cell);
  }
  for (let i = 0; i < queue.length; i++) adjacentCells(queue[i]).forEach(add);
  freshwaterCache.set(city.canals, wet);
  return wet;
}
export function freshIntake(city, point) {
  return point && (terrainAt(point.x, point.y, city.mapId)?.type === 'lake' || wetCanals(city).has(cellKey(point.x, point.y)));
}

const railPaths = new WeakMap();
export function trackRoute(tracks, start, end) {
  if (!tracks || !start || !end) return null;
  const startKey = cellKey(start.x, start.y), endKey = cellKey(end.x, end.y);
  if (!tracks[startKey] || !tracks[endKey]) return null;
  if (!railPaths.has(tracks)) railPaths.set(tracks, new Map());
  const paths = railPaths.get(tracks);
  const pair = startKey + '/' + endKey;
  if (paths.has(pair)) return paths.get(pair);
  const queue = [start], previous = new Map([[startKey, null]]);
  for (let i = 0; i < queue.length && !previous.has(endKey); i++) {
    const cell = queue[i];
    for (const next of adjacentCells(cell)) {
      const key = cellKey(next.x, next.y);
      if (!tracks[key] || previous.has(key)) continue;
      previous.set(key, cell);
      queue.push(next);
    }
  }
  let path = null;
  if (previous.has(endKey)) {
    path = [];
    for (let p = end; p; p = previous.get(cellKey(p.x, p.y))) path.push({ x: p.x, y: p.y });
    path.reverse();
  }
  if (paths.size >= 512) paths.clear();
  paths.set(pair, path);
  return path;
}

export function spanCells(span) {
  const cells = [];
  for (let n = 0; n <= span.length; n++) {
    cells.push({ x: span.x + (span.axis === 'x' ? n : 0), y: span.y + (span.axis === 'y' ? n : 0) });
  }
  return cells;
}
export function validSpan(span, point) {
  if (!span || !isBridge(span.kind) || !['x','y'].includes(span.axis) || !isMapCell(span.x, span.y) ||
      !Number.isInteger(span.length) || span.length < 6 || span.length >= 64 || !Number.isFinite(span.height)) return false;
  const n = point[span.axis] - span[span.axis];
  const cross = span.axis === 'x' ? 'y' : 'x';
  return point[cross] === span[cross] && n >= 0 && n <= span.length && span.end === (n === 0 || n === span.length);
}
export function deckHeight(city, point) {
  const span = city.roads[cellKey(point.x, point.y)]?.span;
  if (!span || span.end) return terrainAt(point.x, point.y, city.mapId).height;
  const n = point[span.axis] - span[span.axis];
  const fromStart = n <= span.length / 2;
  const end = fromStart ? span : { ...span, [span.axis]: span[span.axis] + span.length };
  const base = terrainAt(end.x, end.y, city.mapId).height;
  return base + (span.height - base) * Math.min(1, (fromStart ? n : span.length - n) / 3);
}
