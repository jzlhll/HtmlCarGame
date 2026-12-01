import { ENEMIES, GAME, PLAYER, SHIELD_PICKUP, SUPPLIES, SUPPLY_ATTACK, WEAPONS } from './config.js';
import { contact, noContact } from './collision.js';
import {
  advanceRandom, bossReady, bossVolley, clamp, createMediumAttack, createRoute, enemyHealth, mix,
  mediumWarningTime, reflect, routeEnd, shotAngle, shotPosition, ticks,
} from './route.js';

const halfHeight = GAME.height / 2;
const warningTicks = ticks(GAME.warning);
const firstSupplyShot = ticks(SUPPLY_ATTACK.first);
const supplyShotInterval = ticks(SUPPLY_ATTACK.interval);
const stationary = { x: 0, y: 0, active: false };

function pool(capacity) {
  return Array.from({ length: capacity }, () => ({ active: false }));
}

function spawn(pool, fields) {
  const slot = pool.find(entity => !entity.active);
  if (!slot) return null;
  Object.assign(slot, fields, { active: true, px: fields.x, py: fields.y, pAngle: fields.angle ?? 0 });
  return slot;
}

function clear(pool) {
  for (const item of pool) item.active = false;
}

function outside(item, halfWidth, margin = 0) {
  return Math.abs(item.x) > halfWidth + margin || Math.abs(item.y) > halfHeight + margin;
}

function savePose(item) {
  item.px = item.x;
  item.py = item.y;
  item.pAngle = item.angle;
}

function advance(item) {
  savePose(item);
  item.x += item.vx * GAME.step;
  item.y += item.vy * GAME.step;
}

function angleDifference(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function targetInPlay(enemy, halfWidth) {
  return enemy.active && enemy.vulnerable && enemy.type !== 'supply' && !outside(enemy, halfWidth);
}

export class Game {
  constructor(options = {}) {
    this.development = options.development ?? false;
    this.events = [];
    this.enemies = pool(GAME.maxEnemies);
    this.enemyBullets = pool(GAME.maxEnemyBullets);
    this.playerBullets = pool(GAME.maxPlayerBullets);
    this.drops = pool(GAME.maxDrops);
    this.effects = pool(GAME.maxEffects);
    this.player = {};
    this.stats = {};
    this.pools = [this.enemies, this.enemyBullets, this.playerBullets, this.drops, this.effects];
    this.halfWidth = (options.fieldWidth ?? GAME.width) / 2;
    this.reset(options);
  }

  reset({ level = 1, boss = 0, lives = PLAYER.lives, gun = 1, missile = 0 } = {}) {
    Object.assign(this.player, { lives, gun, missile, invulnerableUntil: 0, shieldUntil: 0 });
    Object.assign(this.stats, { activeBullets: 0, highWater: 0, failed: 0, aboveWarning: false });
    this.events.length = 0;
    this.score = 0;
    this.kills = 0;
    this.visualTick = 0;
    this.nextId = 1;
    this.feedback = null;
    this.result = null;
    this.snapshot = null;
    clear(this.drops);
    this.enterLevel(level);
    this.shieldRandomState = (this.development ? this.route.seed : Math.random() * 0x100000000) >>> 0;
    this.nextShieldDrop = ticks(this.shieldRandom(...SHIELD_PICKUP.first));
    if (boss) {
      this.routeTick = boss === 1 ? routeEnd : bossReady;
      this.waveIndex = this.route.events.length;
      this.markIndex = this.route.marks.length;
      if (boss === 2) {
        this.phase = 'boss';
        this.newBoss(routeEnd, 52);
      }
      this.saveSnapshot();
    }
  }

  setFieldWidth(width) {
    this.halfWidth = width / 2;
    const { player, halfWidth } = this;
    player.x = clamp(player.x, PLAYER.halfWidth - halfWidth, halfWidth - PLAYER.halfWidth);
    player.px = clamp(player.px, PLAYER.halfWidth - halfWidth, halfWidth - PLAYER.halfWidth);
    const shield = this.drops.find(drop => drop.active && drop.payload === 'shield');
    if (shield) {
      const edge = halfWidth - SHIELD_PICKUP.edgeMargin;
      shield.x = clamp(shield.x, -edge, edge);
      shield.px = clamp(shield.px, -edge, edge);
    }
  }

  enterLevel(level, sceneLead = 0) {
    this.route = createRoute(level);
    this.randomState = this.route.seed;
    this.routeTick = 0;
    this.sceneLead = sceneLead;
    this.waveIndex = 0;
    this.markIndex = 0;
    this.phase = 'route';
    this.boss = null;
    this.transitionStart = 0;
    this.nextGun = this.visualTick;
    this.nextMissile = this.visualTick;
    this.stats.activeBullets = 0;
    this.stats.aboveWarning = false;
    Object.assign(this.player, { x: PLAYER.startX, y: PLAYER.startY, angle: 0, vx: 0 });
    savePose(this.player);
    const shield = this.drops.find(drop => drop.active && drop.payload === 'shield');
    for (const group of this.pools) clear(group);
    if (shield) shield.active = true;
  }

  emit(sound, detail) {
    this.events.push({ sound, detail });
  }

  takeEvents() {
    return this.events.splice(0);
  }

  newEnemy({ type, x, lane = 0, payload = null, remix = 0, crossing = false, at = this.routeTick, y = halfHeight }) {
    const model = ENEMIES[type];
    const hp = enemyHealth(type, this.route.round);
    const id = this.nextId++;
    const direction = (lane > 0 ? -1 : 1) * this.route.mirror;
    return spawn(this.enemies, {
      id, type, x, y, payload, remix, crossing, startX: x, hp, maxHp: hp, born: at, direction,
      angle: 0, serial: 0, vulnerable: model.tier !== 'boss',
      phase: 0, phaseStart: 0, group: 0, schedule: [], warnings: [],
    });
  }

  newBoss(at, y = 90) {
    this.boss = this.newEnemy({ type: this.route.sector.boss, x: 0, at, y });
  }

  alertBoss() {
    this.phase = 'boss';
    for (const enemy of this.enemies) {
      if (enemy.active && enemy.type !== 'supply') enemy.active = false;
    }
    clear(this.enemyBullets);
    this.stats.activeBullets = 0;
    this.stats.aboveWarning = false;
    const [, x, payload] = SUPPLIES.at(-1);
    this.newEnemy({ type: 'supply', x: x * this.route.mirror, payload });
    this.newBoss(this.routeTick);
    this.emit('alarm');
  }

  saveSnapshot() {
    if (!this.development) return;
    this.snapshot = structuredClone({
      player: this.player,
      pools: this.pools.map(group => group.flatMap((slot, index) => slot.active ? [[index, slot]] : [])),
      bossId: this.boss?.id,
      score: this.score, kills: this.kills, routeTick: this.routeTick, visualTick: this.visualTick,
      waveIndex: this.waveIndex, markIndex: this.markIndex, nextId: this.nextId, phase: this.phase,
      nextGun: this.nextGun, nextMissile: this.nextMissile, feedback: this.feedback, randomState: this.randomState,
      transitionStart: this.transitionStart, nextShieldDrop: this.nextShieldDrop, shieldRandomState: this.shieldRandomState,
    });
  }

  retryWave() {
    if (!this.snapshot) return false;
    const { player, pools, bossId, ...state } = structuredClone(this.snapshot);
    Object.assign(this, state, { result: null });
    Object.assign(this.player, player);
    for (let index = 0; index < this.pools.length; index++) {
      const group = this.pools[index];
      clear(group);
      for (const [slot, fields] of pools[index]) Object.assign(group[slot], fields);
    }
    this.setFieldWidth(this.halfWidth * 2);
    this.boss = this.enemies.find(enemy => enemy.active && enemy.id === bossId) ?? null;
    this.stats.activeBullets = pools[1].length;
    this.stats.aboveWarning = this.stats.activeBullets / GAME.maxEnemyBullets > GAME.enemyBulletWarningRatio;
    this.events.length = 0;
    this.syncPoses();
    return true;
  }

  syncPoses() {
    savePose(this.player);
    for (const group of this.pools) {
      for (const item of group) if (item.active) savePose(item);
    }
  }

  progress() {
    if (this.phase === 'transition') return { level: this.route.level, phase: 'clear' };
    if (this.phase === 'boss') return {
      level: this.route.level, phase: 'boss',
      hp: this.boss.hp, maxHp: this.boss.maxHp,
    };
    return { level: this.route.level, phase: 'route', seconds: Math.floor(this.routeTick / ticks(1)) };
  }

  report(reason, source = '') {
    const level = this.route.level;
    const previous = typeof level === 'bigint' ? level - 1n : level - 1;
    return {
      reason, source, progress: this.progress(), score: this.score, kills: this.kills,
      cleared: this.phase === 'transition' ? level : previous,
    };
  }

  end(source = '') {
    if (!this.result) {
      this.result = this.report(source ? '阵亡' : '主动结束', source);
      this.emit(source ? 'death' : 'confirm', this.result);
    }
    return this.result;
  }

  movePlayer({ dx = 0, dy = 0, target = stationary } = {}) {
    const player = this.player;
    savePose(player);
    if (target.active) {
      dx = target.x - player.x;
      dy = target.y - player.y;
    }
    const distance = Math.hypot(dx, dy);
    const step = PLAYER.speed * GAME.step;
    const scale = distance ? (target.active ? Math.min(step, distance) : step) / distance : 0;
    player.x = clamp(player.x + dx * scale, PLAYER.halfWidth - this.halfWidth, this.halfWidth - PLAYER.halfWidth);
    player.y = clamp(player.y + dy * scale, PLAYER.halfHeight - halfHeight, halfHeight - PLAYER.halfHeight);
    player.vx = (player.x - player.px) / GAME.step;
    player.angle += (-player.vx / PLAYER.speed * 0.14 - player.angle) * 0.22;
  }

  closestTarget(x, y) {
    let target = null;
    let best = Infinity;
    for (const enemy of this.enemies) {
      if (!targetInPlay(enemy, this.halfWidth)) continue;
      const distance = (enemy.x - x) ** 2 + (enemy.y - y) ** 2;
      if (distance < best || (distance === best && enemy.id < target.id)) {
        target = enemy;
        best = distance;
      }
    }
    return target;
  }

  firePlayer() {
    const { player, visualTick } = this;
    const { gun, missile } = WEAPONS;
    if (visualTick >= this.nextGun - 1e-6) {
      this.nextGun += gun.interval / GAME.step;
      const { ports, scale, damage } = gun.levels[player.gun - 1];
      for (const { x, y } of ports) {
        spawn(this.playerBullets, {
          x: player.x + x, y: player.y + y, angle: 0, vx: 0, vy: gun.speed,
          missile: false, scale, radius: gun.radius * scale, damage,
        });
      }
      this.emit('gun', ports.length);
    }
    if (player.missile && visualTick >= this.nextMissile) {
      const target = this.closestTarget(player.x, player.y);
      if (!target) return;
      let launched = false;
      for (const { x, y, scale, damage } of missile.levels[player.missile]) {
        const shot = spawn(this.playerBullets, {
          x: player.x + x, y: player.y + y, vx: 0, vy: missile.speed, angle: 0,
          missile: true, target: target.id, born: visualTick,
          scale, radius: missile.radius * scale, damage,
        });
        if (!shot) break;
        launched = true;
      }
      if (!launched) return;
      this.nextMissile = visualTick + ticks(missile.interval);
      this.emit('missile');
    }
  }

  shootEnemy(enemy, shot) {
    const { tier, mirror } = this.route;
    const tierName = ENEMIES[enemy.type].tier;
    const speed = shot.speed ?? (tierName === 'boss' ? 28 : tierName === 'medium' ? 24 : 30) * tier.speed;
    let name = shot.label;
    if (shot.side) name = shot.side * mirror < 0 ? '左舷炮' : '右舷炮';
    const source = ENEMIES[enemy.type].name + name;
    for (let index = 0; index < shot.count; index++) {
      const angle = shotAngle(shot, index, mirror);
      const bullet = spawn(this.enemyBullets, {
        x: shotPosition(enemy, shot, index, mirror), y: enemy.y + (shot.y ?? 0),
        vx: Math.sin(angle) * speed, vy: -Math.cos(angle) * speed,
        angle, color: shot.color, charged: Boolean(shot.charged), source,
      });
      if (bullet) this.stats.activeBullets++;
      else this.stats.failed++;
    }
    this.stats.highWater = Math.max(this.stats.highWater, this.stats.activeBullets);
    if (!this.stats.aboveWarning && this.stats.activeBullets / GAME.maxEnemyBullets > GAME.enemyBulletWarningRatio) {
      this.stats.aboveWarning = true;
      console.warn('Enemy bullet pool usage exceeded the warning threshold', this.stats.activeBullets);
    }
  }

  updateSmall(enemy, age, model) {
    const { tier, mirror } = this.route;
    const second = age * GAME.step;
    enemy.y = halfHeight - second * model.speed;
    const interceptor = enemy.type === 'interceptor';
    let lane = enemy.startX + (interceptor ? Math.sin(second * Math.PI * 2 / 3) * 8 * mirror : 0);
    if (enemy.crossing && second < 2) {
      const reach = 15 / model.speed;
      const recovery = clamp((second - reach) / (2 - reach), 0, 1);
      const eased = recovery * recovery * (3 - 2 * recovery);
      const x = enemy.startX - Math.sign(enemy.startX) * 13 * second / reach;
      lane = mix(x, lane, eased);
    }
    if (interceptor || enemy.crossing) {
      enemy.x = lane;
      enemy.angle = Math.atan2(enemy.x - enemy.px, enemy.py - enemy.y);
    }
    if (enemy.type === 'shear') {
      reflect(enemy, age ? 6 * GAME.step : 0, 34);
      enemy.angle = enemy.direction * 0.24;
    }
    const serial = enemy.serial;
    if (enemy.type === 'scout' && age === ticks(1)) {
      this.shootEnemy(enemy, { shape: 'line', count: tier.lines, angle: 0, label: '直线炮', color: 0 });
    }
    if (enemy.type === 'interceptor' && age === ticks(2 + serial * 3)) {
      this.shootEnemy(enemy, { shape: 'fan', count: tier.fan, angle: 0, label: '扇形炮', color: 0 });
      enemy.serial++;
    }
    if (enemy.type === 'shear' && serial < 2 && age === ticks(1 + serial * 2)) {
      this.shootEnemy(enemy, { shape: 'line', count: tier.lines, angle: enemy.direction * mirror * 20, label: '斜射炮', color: 2 });
      enemy.serial++;
    }
    if (enemy.type === 'guard' && !serial && enemy.y <= 30) {
      this.shootEnemy(enemy, { shape: 'ring', count: tier.ring, angle: 0, label: '整圆炮', color: 1 });
      enemy.serial++;
    }
  }

  updateMedium(enemy, age, model) {
    const entry = (halfHeight - 42) / model.speed;
    const second = age * GAME.step;
    enemy.y = second < entry ? halfHeight - second * model.speed
      : 42 - Math.max(0, second - entry - 12) * model.speed;
    const warningAt = mediumWarningTime(enemy, enemy.serial);
    if (age === warningAt && (warningAt + warningTicks) * GAME.step <= entry + 12) {
      enemy.warnings.push({ ...createMediumAttack(enemy, this.route.tier, enemy.serial), until: this.routeTick + warningTicks });
      enemy.serial++;
    }
    if (enemy.warnings[0]?.until === this.routeTick) this.shootEnemy(enemy, enemy.warnings.shift());
  }

  setBossPhase(enemy, phase) {
    enemy.phase = phase;
    enemy.phaseStart = this.routeTick;
    enemy.group = 0;
    enemy.schedule = bossVolley(enemy, this.route, enemy.group++);
    enemy.warnings = [];
    if (phase === 2) this.emit('phase');
  }

  updateBossAttacks(enemy) {
    const elapsed = this.routeTick - enemy.phaseStart;
    while (enemy.schedule[0]?.at === elapsed) {
      const warning = { ...enemy.schedule.shift(), until: this.routeTick + warningTicks };
      enemy.warnings.push(warning);
      if (!warning.quiet) this.emit('warning');
      if (!enemy.schedule.length) enemy.schedule = bossVolley(enemy, this.route, enemy.group++);
    }
    const locked = enemy.warnings.some(warning => warning.lock);
    const model = ENEMIES[enemy.type];
    if (model.speed && !locked && this.routeTick !== enemy.phaseStart) {
      reflect(enemy, model.speed * GAME.step, model.range);
    }
    for (let index = enemy.warnings.length - 1; index >= 0; index--) {
      const warning = enemy.warnings[index];
      if (warning.until !== this.routeTick) continue;
      this.shootEnemy(enemy, warning);
      enemy.warnings.splice(index, 1);
    }
  }

  updateBoss(enemy, age) {
    if (age < ticks(GAME.bossEntry)) {
      enemy.y = 90 - 38 * age / ticks(GAME.bossEntry);
      return;
    }
    if (!enemy.vulnerable) {
      enemy.vulnerable = true;
      enemy.y = 52;
      this.setBossPhase(enemy, 1);
    }
    this.updateBossAttacks(enemy);
  }

  updateSupply(enemy, age, model) {
    enemy.y = halfHeight - age * model.speed * GAME.step;
    if (age === firstSupplyShot + enemy.serial * supplyShotInterval) {
      this.shootEnemy(enemy, SUPPLY_ATTACK.shot);
      enemy.serial++;
    }
  }

  updateEnemies() {
    for (const enemy of this.enemies) {
      if (!enemy.active) continue;
      savePose(enemy);
      const model = ENEMIES[enemy.type];
      const age = this.routeTick - enemy.born;
      if (model.tier === 'boss') this.updateBoss(enemy, age);
      else if (model.tier === 'medium') this.updateMedium(enemy, age, model);
      else if (model.tier === 'supply') this.updateSupply(enemy, age, model);
      else this.updateSmall(enemy, age, model);
      if (enemy.y < -halfHeight - model.radius) enemy.active = false;
    }
  }

  effect(x, y, size, color) {
    this.randomState = advanceRandom(this.randomState);
    const fields = { x, y, size, color, born: this.visualTick, angle: this.randomState / 0x100000000 * Math.PI * 2 };
    if (spawn(this.effects, fields)) return;
    let oldest = this.effects[0];
    for (const item of this.effects) if (item.born < oldest.born) oldest = item;
    Object.assign(oldest, fields, { px: x, py: y });
  }

  destroy(enemy) {
    enemy.active = false;
    const model = ENEMIES[enemy.type];
    this.score += model.score;
    this.kills++;
    this.effect(enemy.x, enemy.y, model.radius * 1.4, model.tier === 'boss' ? 2 : 0);
    if (enemy.payload) spawn(this.drops, { x: enemy.x, y: enemy.y, payload: enemy.payload });
    if (model.tier !== 'boss') {
      this.emit(model.tier === 'medium' ? 'medium' : 'kill');
      return;
    }

    this.phase = 'transition';
    this.transitionStart = this.visualTick;
    for (const other of this.enemies) if (other.type !== 'supply') other.active = false;
    clear(this.enemyBullets);
    clear(this.playerBullets);
    this.stats.activeBullets = 0;
    this.emit('breakthrough', this.report(''));
  }

  updateShots() {
    const { missile } = WEAPONS;
    for (const shot of this.playerBullets) {
      if (!shot.active) continue;
      if (shot.missile) {
        if (this.visualTick - shot.born >= ticks(missile.life)) {
          shot.active = false;
          continue;
        }
        let target = this.enemies.find(enemy => enemy.id === shot.target && targetInPlay(enemy, this.halfWidth));
        if (!target) {
          target = this.closestTarget(shot.x, shot.y);
          shot.target = target?.id;
        }
        const previousAngle = shot.angle;
        if (target && this.visualTick > shot.born) {
          const aim = Math.atan2(target.x - shot.x, target.y - shot.y);
          shot.angle += clamp(angleDifference(shot.angle, aim), -missile.turn * GAME.step, missile.turn * GAME.step);
          shot.vx = Math.sin(shot.angle) * missile.speed;
          shot.vy = Math.cos(shot.angle) * missile.speed;
        }
        advance(shot);
        shot.pAngle = previousAngle;
      } else {
        advance(shot);
      }
      let hit = null;
      let first = noContact;
      for (const enemy of this.enemies) {
        if (!enemy.active || !enemy.vulnerable || (shot.missile && enemy.type === 'supply')) continue;
        const { radius, shapes } = ENEMIES[enemy.type];
        const time = contact(shot, enemy, shot.radius, radius, shapes);
        if (time < first) {
          hit = enemy;
          first = time;
        }
      }
      if (!hit) {
        if (outside(shot, this.halfWidth, shot.radius)) shot.active = false;
        continue;
      }
      shot.active = false;
      hit.hp -= shot.damage;
      if (hit.hp <= 0) this.destroy(hit);
      else if (hit === this.boss && hit.phase === 1 && hit.hp * 2 <= hit.maxHp) {
        this.setBossPhase(hit, 2);
        this.updateBossAttacks(hit);
      }
      if (this.phase === 'transition') return;
    }
  }

  collect(payload) {
    const player = this.player;
    let description = '';
    let sound;
    if (payload === 'shield') {
      player.shieldUntil = this.visualTick + ticks(SHIELD_PICKUP.duration);
      description = '无敌 ' + SHIELD_PICKUP.duration + ' 秒';
      sound = 'shield';
    } else if (payload === 'life' && player.lives < PLAYER.maxLives) {
      player.lives++;
      description = '生命 +1';
      sound = 'life';
    } else if (WEAPONS[payload] && player[payload] < WEAPONS[payload].maxLevel) {
      player[payload]++;
      sound = payload === 'gun' ? 'upgrade' : 'missileUpgrade';
    } else {
      this.score += 100;
      sound = 'full';
      description = '+100 分';
    }
    if (description) this.feedback = { description, until: this.visualTick + ticks(0.8) };
    this.emit(sound);
  }

  shieldRandom(minimum, maximum) {
    this.shieldRandomState = advanceRandom(this.shieldRandomState);
    return mix(minimum, maximum, this.shieldRandomState / 0x100000000);
  }

  spawnShieldDrop() {
    const edge = this.halfWidth - SHIELD_PICKUP.spawnMargin;
    const angle = this.shieldRandom(0, 2 * Math.PI);
    const speed = this.shieldRandom(...SHIELD_PICKUP.speed);
    const shield = spawn(this.drops, {
      x: this.shieldRandom(-edge, edge), y: this.shieldRandom(...SHIELD_PICKUP.spawnY),
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, payload: 'shield',
      expiresAt: this.visualTick + ticks(SHIELD_PICKUP.lifetime),
    });
    if (shield) this.nextShieldDrop = this.visualTick + ticks(this.shieldRandom(...SHIELD_PICKUP.interval));
  }

  updateDrops() {
    for (const drop of this.drops) {
      if (!drop.active) continue;
      if (drop.payload === 'shield') {
        if (this.visualTick >= drop.expiresAt) {
          drop.active = false;
          continue;
        }
        advance(drop);
        const xEdge = this.halfWidth - SHIELD_PICKUP.edgeMargin;
        const yEdge = halfHeight - SHIELD_PICKUP.edgeMargin;
        if (Math.abs(drop.x) > xEdge) {
          drop.x = clamp(drop.x, -xEdge, xEdge);
          drop.vx *= -1;
        }
        if (Math.abs(drop.y) > yEdge) {
          drop.y = clamp(drop.y, -yEdge, yEdge);
          drop.vy *= -1;
        }
      } else {
        savePose(drop);
        drop.y -= GAME.dropSpeed * GAME.step;
      }
      if (contact(this.player, drop, GAME.pickupRadius, 0) !== noContact) {
        this.collect(drop.payload);
        drop.active = false;
      } else if (drop.y < -halfHeight) drop.active = false;
    }
  }

  checkPlayer() {
    let time = noContact;
    let source = '';
    for (const bullet of this.enemyBullets) {
      if (!bullet.active) continue;
      const hit = contact(this.player, bullet, PLAYER.radius, GAME.enemyBulletRadius);
      if (hit !== noContact || outside(bullet, this.halfWidth, GAME.enemyBulletRadius)) {
        bullet.active = false;
        this.stats.activeBullets--;
      }
      if (hit < time) {
        time = hit;
        source = bullet.source;
      }
    }
    if (this.stats.activeBullets / GAME.maxEnemyBullets <= GAME.enemyBulletWarningRatio) this.stats.aboveWarning = false;
    if (Math.max(this.player.invulnerableUntil, this.player.shieldUntil) > this.visualTick) return;
    for (const enemy of this.enemies) {
      if (!enemy.active || !enemy.vulnerable) continue;
      const { radius, shapes, name } = ENEMIES[enemy.type];
      const hit = contact(this.player, enemy, PLAYER.radius, radius, shapes);
      if (hit < time) {
        time = hit;
        source = '撞上' + name;
      }
    }
    if (!source) return;
    this.player.lives--;
    this.effect(this.player.x, this.player.y, 4, 1);
    if (!this.player.lives) {
      this.end(source);
      return;
    }
    this.player.invulnerableUntil = this.visualTick + ticks(PLAYER.invulnerable);
    this.emit('hit');
  }

  step(input) {
    if (this.result) return;
    if (this.phase === 'transition' && this.visualTick - this.transitionStart === ticks(GAME.stageBreak)) {
      const level = this.route.level;
      const next = level >= Number.MAX_SAFE_INTEGER ? BigInt(level) + 1n : level + 1;
      this.enterLevel(next, GAME.stageBreak);
      this.emit('next');
    }
    if (this.phase === 'route' && this.routeTick === this.route.marks[this.markIndex]) {
      this.markIndex++;
      this.saveSnapshot();
    }
    if (this.phase === 'route' && this.routeTick === routeEnd) {
      if (this.snapshot?.routeTick !== this.routeTick) this.saveSnapshot();
      this.alertBoss();
    }

    this.movePlayer(input);
    if (this.phase === 'route') {
      const events = this.route.events;
      while (events[this.waveIndex]?.tick === this.routeTick) this.newEnemy(events[this.waveIndex++]);
    }
    if (this.phase !== 'transition') {
      this.updateEnemies();
      this.firePlayer();
      for (const bullet of this.enemyBullets) if (bullet.active) advance(bullet);
      this.updateShots();
    } else {
      for (const enemy of this.enemies) {
        if (!enemy.active) continue;
        savePose(enemy);
        enemy.y -= ENEMIES.supply.speed * GAME.step;
        if (enemy.y < -halfHeight - ENEMIES.supply.radius) enemy.active = false;
      }
    }
    if (this.phase !== 'transition' && this.visualTick >= this.nextShieldDrop) this.spawnShieldDrop();
    this.updateDrops();
    if (this.phase !== 'transition') this.checkPlayer();
    for (const effect of this.effects) {
      if (effect.active && this.visualTick - effect.born >= ticks(0.42)) effect.active = false;
    }
    if (this.feedback && this.visualTick >= this.feedback.until) this.feedback = null;
    if (this.phase !== 'transition' && !this.result) this.routeTick++;
    this.visualTick++;
  }
}
