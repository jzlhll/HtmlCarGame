export const APP_VERSION = '1.5.0';
export const RECORD_FORMAT_VERSION = 1;
export const SETTINGS_FORMAT_VERSION = 1;

export const GAME = {
  step: 1 / 60,
  maxFrame: 0.1,
  width: 90,
  desktopWidth: 136,
  height: 160,
  routeSeconds: 120,
  stageBreak: 2,
  bossEntry: 3,
  warning: 0.6,
  maxEnemies: 48,
  maxEnemyBullets: 544,
  enemyBulletWarningRatio: 0.85,
  enemyBulletRadius: 0.7,
  maxPlayerBullets: 192,
  maxDrops: 12,
  maxEffects: 48,
  dropSpeed: 10,
  pickupRadius: 5,
  maxPackageBytes: 10_000_000,
  resourceBatchMs: 4,
  dprLimit: 2,
  maxPixels: 1_500_000,
};

export const PLAYER = {
  startX: 0, startY: -52,
  speed: 48, radius: 1.2,
  halfWidth: 4.45, halfHeight: 5,
  lives: 3, maxLives: 5,
  invulnerable: 1.5,
};

const maxWeaponLevel = 36;
const missilePortRows = [0, -3.4, 3.4];
const maxMissileLaunchers = missilePortRows.length * 2;

const gunLevels = Array.from({ length: maxWeaponLevel }, (_, index) => {
  // 双列解锁后，每轮先加粗两次，再增加一条直射弹道。
  const extraLanes = Math.floor(Math.max(0, index - 1) / 3);
  const count = index === 0 ? 1 : 2 + extraLanes;
  const rank = Math.max(0, index - 1) - extraLanes;
  const scale = 1 + rank * 0.1;
  const spacing = count === 2 ? 3.6 : Math.max(1.8, 0.8 * scale + 0.45);
  return {
    scale,
    damage: 1 + rank / 8,
    ports: Array.from({ length: count }, (_, port) => {
      const lane = port - (count - 1) / 2;
      return { x: lane * spacing, y: lane === 0 ? 3.9 : 0 };
    }),
  };
});

const missileLevels = [[]];
const missileRanks = [];
for (let level = 1; level <= maxWeaponLevel; level++) {
  if (level <= 2 || ((level - 2) % 3 === 0 && missileRanks.length < maxMissileLaunchers)) {
    missileRanks.push(0);
  } else {
    // 优先加粗最细的一枚，增设弹舱时保留已有弹道的强化。
    missileRanks[missileRanks.indexOf(Math.min(...missileRanks))]++;
  }
  missileLevels.push(missileRanks.map((rank, index) => {
    const side = index % 2 === 0 ? -1 : 1;
    const pair = Math.floor(index / 2);
    return {
      x: side * (2.5 + pair * 0.8), y: missilePortRows[pair],
      scale: 1 + rank * 0.2, damage: 3 + rank / 2,
    };
  }));
}

export const WEAPONS = {
  gun: {
    interval: 0.18, speed: 105, radius: 0.4, maxLevel: maxWeaponLevel, levels: gunLevels,
  },
  missile: {
    interval: 0.8, speed: 60, radius: 0.65, turn: Math.PI, life: 3,
    maxLevel: maxWeaponLevel, levels: missileLevels,
  },
};

export const RESOURCE_RECIPES = {
  geometry: 4,
  starfield: 1,
  skyChart: 2,
  nebula: 2,
};

export const RESOURCE_SPEC = {
  geometry: { seed: 307 },
  skyChart: { seed: 653, width: 544, height: 960, pixelsPerUnit: 4 },
  starfield: { seed: 1987, count: 450, span: 180 },
  nebula: { seed: 941, width: 224, height: 384 },
};

export const SECTORS = [
  { name: '空间站外沿', a: 'scout', b: 'interceptor', medium: 'gunboat', boss: 'cruiser', accent: '#6ad8f4' },
  { name: '星环带', a: 'shear', b: 'guard', medium: 'ringguard', boss: 'carrier', accent: '#b6a2ff' },
  { name: '要塞航道', a: 'interceptor', b: 'shear', medium: 'spindle', boss: 'fortress', accent: '#ff957b' },
];

export const ENEMIES = {
  scout:       { name: '侦察机', hp: 2, scale: 1.65, radius: 4.8, score: 50, speed: 22, tier: 'small' },
  interceptor: { name: '截击机', hp: 4, scale: 1.65, radius: 5.8, score: 100, speed: 15, tier: 'small' },
  shear:       { name: '剪翼机', hp: 3, scale: 1.65, radius: 5.4, score: 80, speed: 20, tier: 'small' },
  guard:       { name: '环卫机', hp: 3, scale: 1.65, radius: 5, score: 90, speed: 18, tier: 'small' },
  supply:      { name: '补给机', hp: 6, scale: 1.25, radius: 6, score: 150, speed: 10, tier: 'supply' },
  gunboat:     { name: '炮艇', hp: 14, scale: 1.25, radius: 8, score: 220, speed: 16, tier: 'medium' },
  ringguard:   { name: '环盾舰', hp: 18, scale: 1.25, radius: 7.5, score: 260, speed: 16, tier: 'medium' },
  spindle:     { name: '纺锤舰', hp: 16, scale: 1.25, radius: 6.25, score: 260, speed: 16, tier: 'medium' },
  cruiser:     { name: '巡洋舰', hp: 90, cap: 131, radius: 14, score: 1000, speed: 12, range: 22, tier: 'boss',
    shapes: [['ellipse', 0, 0, 4, 7], ['ellipse', -8, 0, 6, 3], ['ellipse', 8, 0, 6, 3]] },
  carrier:     { name: '星环母舰', hp: 105, cap: 153, radius: 13, score: 1000, speed: 0, range: 0, tier: 'boss',
    shapes: [['circle', 0, 0, 7], ['circle', -9, 0, 4], ['circle', 9, 0, 4]] },
  fortress:    { name: '螺旋要塞', hp: 120, cap: 174, radius: 12, score: 1000, speed: 8, range: 16, tier: 'boss',
    shapes: [['box', 0, 0, 10, 6]] },
};

export const BULLET_TIERS = [
  { lines: 1, fan: 3, ring: 8, arms: 2, rotation: 12, speed: 1 },
  { lines: 2, fan: 5, ring: 12, arms: 3, rotation: 15, speed: 1.1 },
  { lines: 3, fan: 7, ring: 16, arms: 4, rotation: 18, speed: 1.2 },
];

export const WAVES = [
  { start: 0, end: 30, interval: 6, wing: 'a', center: 'a' },
  { start: 30, end: 65, interval: 7, wing: 'b', center: 'a' },
  { start: 65, end: 100, interval: 5, wing: 'a', center: 'b', revisit: true },
  { start: 100, end: 112, interval: 6, wing: 'b', center: 'b' },
];

export const STATION_CROSSINGS = [30, 75];

export const SUPPLIES = [
  [8, 0, 'gun'], [22, -26, 'life'], [34, 26, 'missile'], [52, 0, 'gun'],
  [70, -26, 'life'], [102, 0, 'gun'], [110, 0, 'life'], [120, 26, 'missile'],
];

export const SUPPLY_ATTACK = {
  first: 1.2,
  interval: 3.2,
  shot: { shape: 'line', count: 1, angle: 0, y: -5.7 * ENEMIES.supply.scale, speed: 26, label: '直线炮', color: 0 },
};

export const SHIELD_PICKUP = {
  duration: 10,
  lifetime: 18,
  first: [30, 90],
  interval: [120, 160],
  speed: [6, 10],
  spawnY: [8, 48],
  spawnMargin: 12,
  edgeMargin: 4,
};

export const PAYLOADS = ['life', 'gun', 'missile', 'shield'];
