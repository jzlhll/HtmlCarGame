import { groundRoad, roadKey, trackRoute } from './infrastructure.js';
import { adjacentCells, cellKey } from './terrain.js';
import { getRoadConnections, getRoadRoute } from './world-networks.js';

const routeCaches = new WeakMap();

export function streetPath(city, from, to) {
  if (!from || !to) return null;
  let cache = routeCaches.get(city.roads);
  if (!cache) {
    cache = new Map();
    routeCaches.set(city.roads, cache);
  }
  const key = `${roadKey(from)}/${roadKey(to)}`;
  if (!cache.has(key)) {
    if (cache.size >= 512) cache.delete(cache.keys().next().value);
    cache.set(key, getRoadRoute(city, from, to));
  }
  return cache.get(key);
}

export const TRANSIT_NAMES = { bus: '公交', rail: '铁路', metro: '地铁' };
export const railMode = mode => mode === 'rail' || mode === 'metro';
export function tracksFor(city, mode) { return mode === 'metro' ? city.metros : city.rails; }
export function transitPath(city, start, end, mode = 'bus') {
  return railMode(mode) ? trackRoute(tracksFor(city, mode), start, end) : streetPath(city, start, end);
}

export function stationEntrance(station, mode) {
  return railMode(mode) && station?.entrance ? station.entrance : station;
}

export function entranceOptions(city, point) {
  const neighbors = adjacentCells(point).filter(p => groundRoad(city.roads[cellKey(p.x, p.y)]));
  const connected = getRoadConnections(city);
  neighbors.sort((a, b) => Number(connected.has(cellKey(b.x, b.y))) - Number(connected.has(cellKey(a.x, a.y))));
  if (groundRoad(city.roads[cellKey(point.x, point.y)])) neighbors.unshift({ x: point.x, y: point.y });
  return neighbors;
}

export function planStation(city, point, mode) {
  const { x, y } = point;
  const existing = city.transit?.stations.find(s => s.x === x && s.y === y);
  if (existing) return existing;
  const station = { x, y };
  if (railMode(mode)) {
    const options = entranceOptions(city, point);
    const entrance = options.find(p => p.x === point.entrance?.x && p.y === point.entrance?.y) ?? options[0];
    if (entrance && (entrance.x !== x || entrance.y !== y)) station.entrance = entrance;
  }
  return station;
}

export function stationIssue(city, station, mode) {
  if (railMode(mode) && (!station || !tracksFor(city, mode)?.[cellKey(station.x, station.y)])) return '缺少' + TRANSIT_NAMES[mode] + '轨道';
  const entrance = stationEntrance(station, mode);
  if (!entrance || !groundRoad(city.roads[cellKey(entrance.x, entrance.y)])) {
    return railMode(mode) ? '缺少临街入口' : '缺少地面道路';
  }
  return '';
}

export function inspectTransitRoute(city, stops, mode = 'bus') {
  const cells = [], issues = [];
  const accessible = stops.map((stop, index) => {
    const problem = stationIssue(city, stop, mode);
    if (problem) issues.push({ reason: `第 ${index + 1} 站${problem}`, stops: stop ? [stop] : [] });
    return !problem;
  });
  for (let i = 1; i < stops.length; i++) {
    if (!accessible[i - 1] || !accessible[i]) continue;
    const path = transitPath(city, stops[i - 1], stops[i], mode);
    if (path) {
      const shared = i > 1 && cells.at(-1)?.x === path[0].x && cells.at(-1)?.y === path[0].y;
      cells.push(...(shared ? path.slice(1) : path));
    } else issues.push({ reason: `第 ${i} 站至第 ${i + 1} 站的${mode === 'bus' ? '道路' : '轨道'}中断`, stops: [stops[i - 1], stops[i]] });
  }
  return { cells, issues };
}

export function interruptedLines(city, projected) {
  if (!city.transit || city.roads === projected.roads && city.rails === projected.rails && city.metros === projected.metros) return [];
  const stations = new Map(city.transit.stations.map(stop => [stop.id, stop]));
  return city.transit.lines.filter(line => {
    if (line.status !== 'operating') return false;
    const mode = line.mode ?? 'bus';
    if (city.roads === projected.roads && (!railMode(mode) || tracksFor(city, mode) === tracksFor(projected, mode))) return false;
    const stops = (line.pendingStopIds ?? line.stopIds).map(id => stations.get(id));
    return inspectTransitRoute(projected, stops, mode).issues.length > 0;
  });
}
