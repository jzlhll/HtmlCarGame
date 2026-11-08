import { SAVE_VERSION, WIDTH, HEIGHT, LOCK_DELAY, CLEAR_SLOW_DURATION, CLASSIC_PERIOD, PUZZLE_PERIOD, SHAPES, CLASSIC_KINDS, PUZZLE_KINDS, PIECE_COLORS, createCell } from './config.js';
import { Game } from './game.js';

const PREFIX = 'brick-time.';
const integer = (value, low, high) => Number.isSafeInteger(value) && value >= low && value <= high;
const number = (value, low, high = Number.MAX_SAFE_INTEGER) => Number.isFinite(value) && value >= low && value <= high;
const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function clearLegacySaves() {
  let failed = false;
  for (const mode of ['classic', 'puzzle']) {
    try {
      const key = PREFIX + 'save.' + mode;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      let data;
      try { data = JSON.parse(raw); } catch { continue; }
      if (data?.format === 1) localStorage.removeItem(key);
    } catch { failed = true; }
  }
  return failed ? { error: 'storage.cleanupFailed' } : { ok: true };
}

function validState(s, mode) {
  if (!s || s.mode !== mode || !['playing', 'paused', 'gameOver', 'completed'].includes(s.status)) return false;
  if (mode === 'puzzle' && s.status === 'completed') return false;
  const kinds = mode === 'classic' ? CLASSIC_KINDS : PUZZLE_KINDS;
  if (!Array.isArray(s.board) || s.board.length !== HEIGHT || s.board.some(row => !Array.isArray(row) || row.length !== WIDTH || row.some(cell => cell !== '' && (!cell || (cell.kind !== 'G' && !kinds.includes(cell.kind)) || !validColor(cell.color))))) return false;
  if (mode === 'classic' && s.board.some(row => row.some(cell => cell.kind === 'G'))) return false;
  if (!integer(s.initialSpeed, 1, 7) || !integer(s.speed, 1, 1000000) || !integer(s.level, 1, 7)) return false;
  if (mode === 'classic' && (s.initialSpeed !== 1 || s.speed !== s.level)) return false;
  if (mode === 'puzzle' && (s.level !== 1 || s.speed < s.initialSpeed)) return false;
  if (!number(s.elapsed, 0) || !number(s.periodElapsed, 0, mode === 'classic' ? CLASSIC_PERIOD : PUZZLE_PERIOD)) return false;
  if (!integer(s.score, 0, Number.MAX_SAFE_INTEGER) || !integer(s.lines, 0, Number.MAX_SAFE_INTEGER) || !integer(s.pieces, 0, Number.MAX_SAFE_INTEGER)) return false;
  if (!integer(s.rng, 1, 4294967295) || !Array.isArray(s.bag) || s.bag.length > kinds.length || new Set(s.bag).size !== s.bag.length || s.bag.some(kind => !kinds.includes(kind))) return false;
  if (!Array.isArray(s.queue) || s.queue.length !== 4 || s.queue.some(kind => !kinds.includes(kind))) return false;
  if (!number(s.fallElapsed, 0, 900) || !number(s.lockElapsed, 0, LOCK_DELAY + 20) || !integer(s.lockResets, 0, 15)) return false;
  if (!number(s.spawnSlowRemaining ?? 0, 0, CLEAR_SLOW_DURATION)) return false;
  if (!number(s.bonusRemaining, 0, 180000) || typeof s.bonusPending !== 'boolean') return false;
  if (s.bonusPending && s.bonusRemaining !== 0) return false;
  if (mode === 'classic' && (s.bonusPending || s.bonusRemaining !== 0)) return false;
  const a = s.active;
  if (!a || (!kinds.includes(a.kind) && !(mode === 'puzzle' && a.kind === 'bonus')) || !validColor(a.color) || !SHAPES[a.kind] || !integer(a.rotation, 0, 3) || !integer(a.x, 0, WIDTH - 1) || !integer(a.y, 0, HEIGHT - 1)) return false;
  const game = Object.create(Game.prototype);
  game.state = s;
  const inside = SHAPES[a.kind][a.rotation].every(([x, y]) => a.x + x < WIDTH && a.y + y < HEIGHT);
  return inside && (s.status === 'gameOver' || game.fits(a));
}

export function readSave(mode) {
  try {
    const raw = localStorage.getItem(PREFIX + 'save.' + mode);
    if (!raw) return { game: null };
    const data = JSON.parse(raw);
    if (![2, SAVE_VERSION].includes(data?.format) || !number(data.savedAt, 0)) return { error: 'storage.invalidSave' };
    const state = structuredClone(data.state);
    if (data.format === 2 && state) {
      if (Array.isArray(state.board)) state.board = state.board.map(row => Array.isArray(row) ? row.map(cell => typeof cell === 'string' && Object.hasOwn(PIECE_COLORS, cell) ? createCell(cell) : cell) : row);
      if (state.active && Object.hasOwn(PIECE_COLORS, state.active.kind)) state.active.color ??= PIECE_COLORS[state.active.kind];
    }
    if (!validState(state, mode)) return { error: 'storage.invalidSave' };
    const game = Object.create(Game.prototype);
    game.state = state;
    game.state.spawnSlowRemaining ??= 0;
    game.events = []; game.revision = 0;
    if (game.state.status === 'playing') game.state.status = 'paused';
    return { game, savedAt: data.savedAt };
  } catch {
    return { error: 'storage.readFailed' };
  }
}

export function saveGame(game) {
  try {
    const state = structuredClone(game.state);
    if (state.status === 'ready') return { ok: false };
    if (state.status === 'playing') state.status = 'paused';
    const savedAt = Date.now();
    localStorage.setItem(PREFIX + 'save.' + state.mode, JSON.stringify({ format: SAVE_VERSION, savedAt, state }));
    return { ok: true, savedAt };
  } catch { return { ok: false, error: 'storage.saveFailed' }; }
}

export function readPreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(PREFIX + 'preferences') || '{}');
    return { mode: value.mode === 'puzzle' ? 'puzzle' : 'classic', sound: value.sound !== false, language: ['zh', 'en'].includes(value.language) ? value.language : undefined, showGhost: value.showGhost !== false };
  } catch { return { mode: 'classic', sound: true, showGhost: true }; }
}

export function writePreferences(preferences) {
  try {
    localStorage.setItem(PREFIX + 'preferences', JSON.stringify(preferences));
    return { ok: true };
  } catch { return { error: 'storage.preferencesFailed' }; }
}
