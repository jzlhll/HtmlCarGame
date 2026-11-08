export const APP_VERSION = '1.0.0';
export const SAVE_VERSION = 3;
export const WIDTH = 10;
export const HEIGHT = 20;
export const CLASSIC_PERIOD = 120000;
export const PUZZLE_PERIOD = 150000;
export const LOCK_DELAY = 350;
export const CLEAR_SCORES = [0, 10, 24, 42, 60];
export const CLEAR_SLOW_DURATION = 500;
export const SPEEDS = [900, 720, 560, 420, 310, 220, 150];
export const CLASSIC_KINDS = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
export const PUZZLE_KINDS = [...CLASSIC_KINDS, 'I2', 'L3', 'T5'];

export const PIECE_COLORS = {
  I: '#76bdc7', O: '#d5b875', T: '#b3a0d0', S: '#8bbb9b',
  Z: '#ce9395', J: '#88a9d3', L: '#d4a37c',
  I2: '#70b7a9', L3: '#ce9cbe', T5: '#b4bf80',
  bonus: '#dfca8b', G: '#718390',
};

// 每格拥有独立的颜色快照，消行与碎片不依赖仍然完整的形状对象。
export function createCell(kind, color = PIECE_COLORS[kind]) { return { kind, color }; }

const patterns = {
  I: ['1111'], O: ['11', '11'], T: ['111', '010'],
  S: ['011', '110'], Z: ['110', '011'], J: ['100', '111'], L: ['001', '111'],
  I2: ['11'], L3: ['11', '01'], T5: ['111', '010', '010'], bonus: ['1'],
};

// 预先计算离散朝向，游玩期间只读取占用格。
export const SHAPES = Object.fromEntries(Object.entries(patterns).map(([kind, rows]) => {
  let cells = rows.flatMap((row, y) => [...row].flatMap((value, x) => value === '1' ? [[x, y]] : []));
  const turns = [];
  for (let i = 0; i < 4; i++) {
    turns.push(cells);
    const rotated = cells.map(([x, y]) => [-y, x]);
    const left = Math.min(...rotated.map(cell => cell[0]));
    const top = Math.min(...rotated.map(cell => cell[1]));
    cells = rotated.map(([x, y]) => [x - left, y - top]);
  }
  return [kind, turns];
}));

export function dropInterval(speed) {
  return speed <= 7 ? SPEEDS[speed - 1] : Math.max(35, Math.round(150 * 0.82 ** (speed - 7)));
}

export function cellsOf(piece) { return SHAPES[piece.kind][piece.rotation]; }
