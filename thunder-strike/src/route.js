import { BULLET_TIERS, ENEMIES, GAME, SECTORS, STATION_CROSSINGS, SUPPLIES, WAVES } from './config.js';

export const radians = Math.PI / 180;
export const ticks = seconds => Math.round(seconds / GAME.step);
export const routeEnd = ticks(GAME.routeSeconds);
export const bossReady = routeEnd + ticks(GAME.bossEntry);
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const mix = (from, to, ratio) => from + (to - from) * ratio;

export function advanceRandom(seed) {
  let state = seed >>> 0 || 1;
  state ^= state << 13;
  state ^= state >>> 17;
  return (state ^ (state << 5)) >>> 0;
}

export function randomSource(seed) {
  let state = seed;
  return () => {
    state = advanceRandom(state);
    return state / 0x100000000;
  };
}

function formation(sector, revisit, wave) {
  const ordinary = [[-26, sector[wave.wing]], [0, sector[wave.center]], [26, sector[wave.wing]]];
  if (!wave.revisit || !revisit) return ordinary;
  const [left, center, right] = ordinary;
  if (sector.a === 'interceptor') return revisit === 1 ? [left, right, center] : [center, left, right];
  return revisit === 1 ? [center, left, right] : [left, right, center];
}

export function createRoute(level) {
  const absolute = BigInt(level);
  const exactRound = (absolute - 1n) / BigInt(SECTORS.length);
  const round = Number(exactRound);
  const sectorIndex = sectorIndexFor(level);
  const sector = SECTORS[sectorIndex];
  const mirror = exactRound % 2n ? -1 : 1;
  const revisit = exactRound ? 1 + Number((exactRound - 1n) % 2n) : 0;
  const waves = [];
  for (const wave of WAVES) {
    for (let at = wave.start; at < wave.end; at += wave.interval) {
      waves.push({
        tick: ticks(at),
        ships: formation(sector, revisit, wave).map(([x, type], index) => ({
          tick: ticks(at + index * 0.4), type, x: x * mirror, lane: x,
          remix: wave.revisit ? revisit : 0,
          crossing: sectorIndex === 0 && x !== 0 && STATION_CROSSINGS.includes(at),
        })),
      });
    }
  }
  for (const [at, x, payload] of SUPPLIES) {
    if (at === GAME.routeSeconds) continue;
    waves.push({ tick: ticks(at), ships: [{ tick: ticks(at), type: 'supply', x: x * mirror, payload }] });
  }
  for (const [at, x] of [[38, 0], [68, -26], [87, 26]]) {
    waves.push({ tick: ticks(at), ships: [{ tick: ticks(at), type: sector.medium, x: x * mirror, remix: at === 38 ? 0 : revisit }] });
  }
  waves.sort((a, b) => a.tick - b.tick);
  const events = waves.flatMap(wave => wave.ships).sort((a, b) => a.tick - b.tick);
  const marks = [...new Set(waves.map(wave => wave.tick))];
  const seed = Number((absolute ^ (absolute >> 32n) ^ 0x714bf3e6n) & 0xffffffffn);
  const tier = BULLET_TIERS[Math.min(Number(level), BULLET_TIERS.length) - 1];
  return { level, round, seed, sector, sectorIndex, mirror, revisit, tier, events, marks };
}

export function sectorIndexFor(level) {
  return Number((BigInt(level) - 1n) % BigInt(SECTORS.length));
}

export function enemyHealth(type, round) {
  const model = ENEMIES[type];
  if (model.tier === 'supply') return model.hp;
  const cap = model.cap ?? model.hp * 2;
  return Math.min(cap, Math.ceil(model.hp * (100 + round * 15) / 100));
}

export function reflect(entity, distance, limit) {
  let next = entity.x + entity.direction * distance;
  if (next > limit || next < -limit) {
    entity.direction *= -1;
    next = clamp(next, -limit, limit) * 2 - next;
  }
  entity.x = next;
}

export function createMediumAttack(enemy, tier, serial) {
  const type = enemy.type;
  if (type === 'gunboat') {
    const side = (enemy.remix === 1 ? Math.floor(serial / 2) : serial) % 2 ? 1 : -1;
    const scale = ENEMIES.gunboat.scale;
    return { shape: 'line', count: tier.lines, x: side * 5 * scale, y: -4.38 * scale,
      angle: enemy.remix === 2 ? side * 15 : 0, label: '舷炮', side, color: 0, charged: true };
  }
  if (type === 'ringguard') {
    const step = 360 / tier.ring;
    const angle = enemy.remix === 1 ? serial * step / 4 : serial % 2 * step / 2;
    return { shape: 'ring', count: tier.ring, angle, label: '整圆炮', color: 1 };
  }
  const group = Math.floor(serial / 4);
  const shot = serial % 4;
  const phase = enemy.remix === 1 ? serial : enemy.remix === 2 ? [0, 1, 0, -1][shot] : shot * (group % 2 ? -1 : 1);
  return { shape: 'ring', count: tier.arms, angle: phase * tier.rotation, label: '旋转炮', color: 2 };
}

export function mediumWarningTime(enemy, serial) {
  const entry = ticks((80 - 42) / ENEMIES[enemy.type].speed);
  if (enemy.type === 'gunboat') return entry + ticks(serial * 2.4);
  if (enemy.type === 'ringguard') return entry + ticks(serial * 3);
  const group = Math.floor(serial / 4);
  const shot = serial % 4;
  return entry + ticks(group * (3 * 0.35 + 2) + shot * 0.35);
}

function attack(at, shape, count, options = {}) {
  return { at: ticks(at), shape, count, angle: 0, color: 0, label: '', ...options };
}

function sideCannon(at, side) {
  return attack(at, 'line', 1, { x: side * 8, angle: -side * 20, side, label: '舷炮', lock: true });
}

export function bossVolley(enemy, route, group) {
  const { tier, revisit } = route;
  const half = enemy.phase === 2;
  if (enemy.type === 'cruiser') {
    const at = group * 3;
    if (half || (revisit === 1 && group % 2 === 0)) {
      const side = (half ? group : group / 2) % 2 ? 1 : -1;
      const sideFire = sideCannon(at, side);
      if (!half) return [sideFire];
      return [sideFire, attack(at + 1.5, 'fan', tier.fan + 2, { y: -4, label: '机腹扇形' })];
    }
    return [attack(at, 'fan', tier.fan + 2, {
      y: -4, label: '机腹扇形', angle: revisit === 2 && group % 2 ? 7.5 : 0,
    })];
  }
  if (enemy.type === 'carrier') {
    const gap = 360 / tier.ring;
    if (half && group === 0) {
      return [
        attack(0, 'line', 5, { spacing: 7, speed: 42, label: '第一排错列炮', lines: true, color: 3 }),
        attack(0.36, 'line', 4, { spacing: 7, speed: 42, label: '第二排错列炮', lines: true, color: 3 }),
      ];
    }
    const at = group * 3;
    if (!half) {
      const angle = revisit === 1 ? group % (tier.ring * 4) * gap / 4 : revisit === 2 ? group % 2 * gap / 2 : 0;
      return [attack(at, 'ring', tier.ring, { angle, label: '整圆炮', color: 1 })];
    }
    const angle = Math.ceil(group / 2) * (group % 2 ? 3 : -3);
    return [
      attack(at, 'ring', tier.ring, { angle, label: '双环炮', color: 1 }),
      attack(at + 0.75, 'ring', tier.ring, { angle: angle + gap / 2, label: '双环炮', color: 1 }),
    ];
  }
  const at = group * (GAME.warning + 5 * 0.4 + 1.6);
  const result = [];
  for (let index = 0; index < 6; index++) {
    if (half && revisit === 1 && index === 5) break;
    let phase = index;
    if (!half && revisit === 1) phase += group * 6;
    if (!half && revisit === 2) phase = [0, 1, 2, 1, 0, -1][index];
    if (half && group % 2 === 0) phase *= -1;
    result.push(attack(at + index * 0.4, 'ring', tier.arms, {
      angle: phase * tier.rotation, label: '旋转炮', color: 2, quiet: index !== 0,
    }));
  }
  if (half) result.push(attack(at + 2, 'line', 2, { spacing: 16, label: '双舷炮', lines: true, color: 3 }));
  return result;
}

export function shotPosition(enemy, shot, index, mirror) {
  const spacing = shot.spacing ?? 6;
  const lane = index - (shot.count - 1) / 2;
  const x = (shot.x ?? 0) + (shot.shape === 'line' ? lane * spacing : 0);
  return enemy.x + mirror * x;
}

export function shotAngle(shot, index, mirror) {
  const offset = shot.shape === 'ring' ? index * 360 / shot.count
    : shot.shape === 'fan' ? (index - (shot.count - 1) / 2) * 15 : 0;
  return mirror * (shot.angle + offset) * radians;
}
