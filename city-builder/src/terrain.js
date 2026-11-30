export const MAP_SIZE = 64;
export const OUTSIDE_ENTRY = Object.freeze({ x: 23, y: 25 });
const BENCHMARK_ENTRY = Object.freeze({ x: 0, y: 9 });

export function getOutsideEntry(city) {
  return city.mapId === 'benchmark' ? BENCHMARK_ENTRY : OUTSIDE_ENTRY;
}

export const DIRECTIONS = Object.freeze({
  north: Object.freeze({ x: 0, y: -1, opposite: 'south' }),
  south: Object.freeze({ x: 0, y: 1, opposite: 'north' }),
  west: Object.freeze({ x: -1, y: 0, opposite: 'east' }),
  east: Object.freeze({ x: 1, y: 0, opposite: 'west' }),
});

export function cellKey(x, y) {
  return `${x},${y}`;
}

export function isMapCell(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

export function adjacentCells({ x, y }) {
  return [
    { x: x - 1, y },
    { x: x + 1, y },
    { x, y: y - 1 },
    { x, y: y + 1 },
  ];
}

export function cornerHeight(x, y, mapId) {
  if (mapId === 'benchmark') return x > 4 && x <= 55 && y > 3 && y <= 6 ? 1 : 4;
  if (x === 20 && y === 9) return 12;
  if (x === 20 && y === 10) return 8;
  if (x > 42 && x <= 52 && y > 13 && y <= 22) {
    const shore = Math.min(x - 42, 53 - x, y - 13, 23 - y);
    return Math.max(-1, 2.8 - shore);
  }

  // 岸线由水域掩码决定，共享角点只负责连续地表与施工坡度。
  const coast = Math.max(0, x - 55) * 1.7;
  const pass = Math.min(1, Math.max(30 - x, x - 36, 0) / 7);
  const ridge = Math.max(0, 19 - y) * (0.85 + 0.23 * Math.cos(x * 0.29)) * pass;
  const foothills = Math.max(0, y - 37) * (0.36 + 0.17 * Math.sin(x * 0.19));
  return Math.round((4 + ridge + foothills - coast) * 100) / 100;
}

export function terrainAt(x, y, mapId) {
  if (!isMapCell(x, y)) return null;
  if (mapId === 'benchmark') {
    return x >= 4 && x <= 55 && y >= 3 && y <= 6 ? { type: 'lake', height: 3 } : { type: 'land', height: 4 };
  }
  if (x >= 57) return { type: 'sea', height: 0 };
  if (x >= 42 && x <= 52 && y >= 13 && y <= 22) return { type: 'lake', height: 3 };
  const height = (cornerHeight(x, y) + cornerHeight(x + 1, y)
    + cornerHeight(x, y + 1) + cornerHeight(x + 1, y + 1)) / 4;
  return { type: 'land', height };
}

export const MAX_ROAD_SLOPE = 12;

export function roadSlope(first, second, mapId) {
  const { x, y } = first;
  const offsetX = x === second.x ? 1 : 0;
  const offsetY = y === second.y ? 1 : 0;
  const sideA = Math.abs(cornerHeight(x, y, mapId) - cornerHeight(second.x, second.y, mapId));
  const sideB = Math.abs(cornerHeight(x + offsetX, y + offsetY, mapId)
    - cornerHeight(second.x + offsetX, second.y + offsetY, mapId));
  return Math.round(Math.max(sideA, sideB) * 10000 / 16) / 100;
}
