import { GAME, RESOURCE_RECIPES, RESOURCE_SPEC, SECTORS } from './config.js';
import { randomSource } from './route.js';

const DB_NAME = 'thunder-strike:assets:v1';
const STORE = 'resources';
const GEOMETRY_NAMES = [
  'player', 'scout', 'interceptor', 'shear', 'guard', 'gunboat', 'ringguard', 'spindle',
  'cruiser', 'carrier', 'fortress', 'supply', 'life', 'gun', 'missile', 'station',
  'planet', 'dreadnought', 'truss', 'ice', 'plating',
];

export async function runBatches(iterator, progress) {
  let item;
  do {
    const end = performance.now() + GAME.resourceBatchMs;
    do {
      item = iterator.next();
      if (item.done) return item.value;
    } while (performance.now() < end);
    progress?.(item.value);
    if (globalThis.scheduler?.yield) await scheduler.yield();
    else await new Promise(resolve => setTimeout(resolve, 0));
  } while (!item.done);
}

function openCache() {
  return new Promise(resolve => {
    let request;
    try { request = indexedDB.open(DB_NAME, 1); } catch { resolve(null); return; }
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      resolve(null);
    }, 350);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      clearTimeout(timeout);
      if (timedOut) request.result.close();
      else resolve(request.result);
    };
    request.onerror = request.onblocked = () => {
      clearTimeout(timeout);
      timedOut = true;
      resolve(null);
    };
  });
}

function cacheTask(db, mode, action) {
  if (!db) return Promise.resolve(undefined);
  return new Promise(resolve => {
    let transaction;
    let request;
    try {
      transaction = db.transaction(STORE, mode);
      request = action(transaction.objectStore(STORE));
    } catch {
      resolve(undefined);
      return;
    }
    transaction.oncomplete = () => resolve(request ? request.result : true);
    transaction.onerror = transaction.onabort = () => resolve(undefined);
  });
}

function keyFor(group, sector) {
  const spec = group === 'starfield' ? { ...RESOURCE_SPEC.starfield, width: GAME.width } : RESOURCE_SPEC[group];
  return [group, RESOURCE_RECIPES[group], JSON.stringify(spec), sector].join('|');
}

function sameBuffer(value, length) {
  return value instanceof Float32Array && value.length === length;
}

function validGeometry(value) {
  return value && GEOMETRY_NAMES.every(name => {
    const piece = value[name];
    return piece && piece.xyz instanceof Float32Array && piece.xyz.length > 0
      && piece.xyz.length % 9 === 0 && sameBuffer(piece.rgb, piece.xyz.length);
  });
}

function validStars(value) {
  const { count } = RESOURCE_SPEC.starfield;
  return value && sameBuffer(value.xyz, count * 3) && sameBuffer(value.glow, count);
}

function validNebula(value) {
  const { width, height } = RESOURCE_SPEC.nebula;
  return value instanceof Uint8Array && value.length === width * height * 4;
}

async function getGroup(db, group, sectors, validate, generate, progress) {
  const keys = sectors.map(sector => keyFor(group, sector));
  const results = await Promise.all(keys.map(key => cacheTask(db, 'readonly', store => store.get(key))));
  let persistent = Boolean(db);
  const generated = [];
  for (let index = 0; index < keys.length; index++) {
    if (validate(results[index])) continue;
    const sector = sectors[index];
    const data = await runBatches(generate(sector), progress);
    results[index] = data;
    generated.push(index);
  }
  if (generated.length && db) {
    await cacheTask(db, 'readwrite', store => {
      for (const index of generated) store.put(results[index], keys[index]);
    });
    const written = await Promise.all(generated.map(index => cacheTask(db, 'readonly', store => store.get(keys[index]))));
    persistent = written.every(validate);
  }
  if (persistent && db) {
    await cacheTask(db, 'readwrite', store => {
      const cursor = store.openKeyCursor();
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (!item) return;
        if (typeof item.key === 'string') {
          const [cachedGroup, version] = item.key.split('|', 2);
          if (cachedGroup === group && Number(version) < RESOURCE_RECIPES[group]) store.delete(item.key);
        }
        item.continue();
      };
    });
  }
  return { results, persistent, hits: results.length - generated.length };
}

export async function prepareAssets(progress) {
  const db = await openCache();
  try {
    progress('准备战机与舰队模型');
    const geometry = await getGroup(db, 'geometry', ['shared'], validGeometry, makeGeometry);
    progress('展开三片星区');
    const sectors = SECTORS.map((_, index) => index);
    const stars = await getGroup(db, 'starfield', sectors, validStars, makeStars);
    const nebula = await getGroup(db, 'nebula', sectors, validNebula, makeNebula);
    return {
      geometry: geometry.results[0], stars: stars.results, nebula: nebula.results,
      persistent: geometry.persistent && stars.persistent && nebula.persistent,
      hits: geometry.hits + stars.hits + nebula.hits,
    };
  } finally {
    db?.close();
  }
}

function builder() {
  const xyz = [];
  const rgb = [];
  function polygon(points, hex, z = 0) {
    const color = [(hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255].map(value =>
      value < 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    for (let index = 1; index < points.length - 1; index++) {
      const triangle = [points[0], points[index], points[index + 1]];
      for (const [x, y, depth = 0] of triangle) {
        xyz.push(x, y, depth + z);
        rgb.push(...color);
      }
    }
  }
  function rect(x, y, width, height, color, z = 0) {
    polygon([[x, y], [x + width, y], [x + width, y + height], [x, y + height]], color, z);
  }
  function oval(x, y, rx, ry, color, z = 0, sides = 32) {
    const perimeter = Array.from({ length: sides }, (_, index) => {
      const angle = index * Math.PI * 2 / sides;
      return [x + Math.cos(angle) * rx, y + Math.sin(angle) * ry];
    });
    polygon(perimeter, color, z);
  }
  function ring(x, y, rx, ry, width, color, z = 0, start = 0, end = Math.PI * 2, count = 32, tilt = 0) {
    const rotation = (angle, radius, semiMinor) => {
      const u = Math.cos(angle) * radius;
      const v = Math.sin(angle) * semiMinor;
      return [x + u * Math.cos(tilt) - v * Math.sin(tilt), y + u * Math.sin(tilt) + v * Math.cos(tilt)];
    };
    for (let index = 0; index < count; index++) {
      const a = start + (end - start) * index / count;
      const b = start + (end - start) * (index + 1) / count;
      polygon([rotation(a, rx, ry), rotation(b, rx, ry), rotation(b, rx - width, ry - width),
        rotation(a, rx - width, ry - width)], color, z);
    }
  }
  return { polygon, rect, oval, ring, data: () => ({ xyz: new Float32Array(xyz), rgb: new Float32Array(rgb) }) };
}

function aircraft(g, rx, ry, colors, style) {
  const [shadow, dark, hull, light, spark] = colors;
  const p = (points, color, z) => g.polygon(points.map(([x, y, dz]) => [x * rx, y * ry, dz]), color, z);
  for (const side of [-1, 1]) {
    const wing = style === 'scout' ? 0.56 : style === 'interceptor' ? -0.16 : 0.11;
    p([[0.12 * side, 0.42], [side, wing - 0.33], [0.89 * side, -0.65], [0.35 * side, -0.45]], shadow, 0);
    p([[0.18 * side, 0.26], [side, wing - 0.35], [0.61 * side, -0.52], [0.35 * side, -0.29]], side < 0 ? dark : hull, 0.13);
    p([[0.32 * side, -0.12], [0.90 * side, wing - 0.38], [0.76 * side, -0.37]], light, 0.19);
    const pod = (style === 'gunboat' ? 0.82 : 0.42) * side;
    p([[pod - 0.11, -0.61], [pod + 0.11, -0.61], [pod + 0.08, 0.13], [pod - 0.08, 0.13]], dark, 0.25);
    p([[pod - 0.07, -0.61], [pod + 0.07, -0.61], [pod + 0.045, -0.78], [pod - 0.045, -0.78]], spark, 0.26);
  }
  p([[0, 1], [-0.33, 0.2], [-0.27, -0.60], [0, -0.78]], dark, 0.36);
  p([[0, 1], [0.33, 0.2], [0.27, -0.60], [0, -0.78]], hull, 0.36);
  p([[0, 1], [-0.19, 0.20], [0, -0.52, 0.22], [0.16, 0.14]], light, 0.39);
  p([[0, 0.46], [-0.115, 0.17], [0, -0.14], [0.115, 0.17]], spark, 0.64);
}

const enemyColors = [0x28132a, 0x6c485b, 0xb098a4, 0xe6c2b4, 0xff775a];
const playerColors = [0x0d2946, 0x386896, 0x85c1ef, 0xe1f5ff, 0x6ffaff];
const bossColors = [0x260f20, 0x775166, 0xbf8b8a, 0xf9d6ae, 0xff694a];

function disc(g, radius, width, boss) {
  g.oval(0, 0, width, radius, 0x28192e, 0, 16);
  g.ring(0, 0, width, radius, radius * 0.24, boss ? 0xad777d : 0x9e6d80, 0.1, 0, Math.PI * 2, 16);
  g.oval(0, 0, width * 0.5, radius * 0.48, 0x5c426c, 0.22, 12);
  g.ring(0, 0, width * 0.51, radius * 0.49, radius * 0.13, 0xffa579, 0.32, 0, Math.PI * 2, 12);
  g.oval(0, 0, width * 0.19, radius * 0.22, 0xff794f, 0.35, 12);
  for (let index = 0; index < 8; index++) {
    const a = index * Math.PI / 4;
    g.oval(Math.cos(a) * width * 0.89, Math.sin(a) * radius * 0.89, radius * 0.07, radius * 0.07, 0xffc19d, 0.25, 6);
  }
}

function payload(g, name) {
  g.polygon([[0, 3.35], [-2.95, 1.75], [-2.95, -1.75], [0, -3.35], [2.95, -1.75], [2.95, 1.75]], 0xe1f0ff);
  g.polygon([[0, 2.88], [-2.53, 1.45], [-2.53, -1.45], [0, -2.88], [2.53, -1.45], [2.53, 1.45]], 0x101a2f, 0.1);
  if (name === 'life') {
    g.polygon([[0, -1.75], [-1.85, 0.28], [-1.78, 1.08], [-1.06, 1.57], [0, 0.94]], 0xff6485, 0.2);
    g.polygon([[0, -1.75], [1.85, 0.28], [1.78, 1.08], [1.06, 1.57], [0, 0.94]], 0xff8aa4, 0.2);
  }
  if (name === 'gun') {
    for (const center of [-0.75, 0.65]) {
      g.polygon([[-1.48, center - 0.35], [0, center + 0.45], [1.48, center - 0.35], [1.48, center + 0.35],
        [0, center + 1.15], [-1.48, center + 0.35]], 0xffce72, 0.24);
    }
  }
  if (name === 'missile') {
    g.polygon([[0, 2.0], [-0.69, 0.86], [-0.58, -1.42], [0.58, -1.42], [0.69, 0.86]], 0xa4f9ff, 0.24);
    g.polygon([[-0.47, 0], [-1.48, -1.57], [-0.55, -1.12]], 0x44cfe1, 0.25);
    g.polygon([[0.47, 0], [1.48, -1.57], [0.55, -1.12]], 0x44cfe1, 0.25);
  }
}

function station(g) {
  g.oval(-0.5, 4, 36, 34, 0x102e47, 0, 48);
  g.oval(0, 3, 30, 31, 0x123450, 0.03, 48);
  g.oval(0, 2, 25, 28, 0x132d48, 0.05, 48);
  g.polygon([[-37, -17], [-34, -24], [39, 18], [34, 24]], 0x203a55, 0.25);
  g.polygon([[-33, -17], [-10, -3], [5, 23], [10, 21], [0, 0], [34, 20], [37, 15], [-33, -21]], 0x334f6b, 0.29);
  for (const offset of [0, 16]) {
    g.polygon([[2 + offset, 8], [-12 + offset, 32], [-1 + offset, 39], [13 + offset, 15]], 0x203f60, 0.28);
    for (let index = 0; index < 7; index++) {
      const a = 2 + offset - index * 1.94;
      g.polygon([[a, 9 + index * 3.33], [a - 0.46, 9.8 + index * 3.33],
        [a + 10.6, 16.6 + index * 3.33], [a + 11.1, 15.8 + index * 3.33]], 0x47758b, 0.31);
    }
  }
  for (let index = 0; index < 9; index++) g.rect(-27 + index * 6.8, -15 + index * 3.93, 2, 0.68, 0x638a98, 0.4);
}

function planet(g) {
  g.ring(0, 0, 72, 21, 5, 0x484061, 0.1, 0, Math.PI * 2, 64, 0.42);
  g.ring(0, 0, 63, 15.5, 2, 0x665570, 0.11, 0, Math.PI * 2, 64, 0.42);
  g.oval(1, 0, 31, 31, 0x9d6f76, 0.17, 64);
  g.oval(2, -0.7, 30, 30, 0x644861, 0.18, 64);
  g.oval(4, -2, 27, 28, 0x3d314f, 0.19, 64);
  g.oval(7, -4, 23, 24, 0x202440, 0.2, 64);
  g.ring(0, 0, 72, 21, 5, 0x5d506a, 0.23, Math.PI, Math.PI * 2, 34, 0.42);
  g.ring(0, 0, 63, 15.5, 2, 0x7f667d, 0.24, Math.PI, Math.PI * 2, 34, 0.42);
}

function dreadnought(g) {
  g.polygon([[0, -38], [-31, 8], [-37, 30], [-18, 38], [0, 33], [18, 38], [37, 30], [31, 8]], 0x402532);
  for (const side of [-1, 1]) {
    g.polygon([[0, -38], [side * 31, 8], [side * 37, 30], [side * 18, 35], [side * 11, 4]], 0x5d343e, 0.1);
    g.polygon([[side * 4, -25], [side * 20, 10], [side * 23, 32], [side * 15, 32]], 0x7e4950, 0.2);
    g.polygon([[side * 22, 18], [side * 29, 22], [side * 31, 43], [side * 25, 46]], 0x624353, 0.3);
    g.polygon([[side * 22.7, 21], [side * 24.0, 22], [side * 27, 42]], 0x975e61, 0.4);
    for (let index = 0; index < 8; index++) g.rect(side * (10 + index * 2), -12 + index * 5, 0.7, 1.6, 0xac635a, 0.5);
  }
}

function debris(g, name, random) {
  if (name === 'truss') {
    g.rect(-4.6, -6, 0.45, 12, 0x2e526a);
    g.rect(4.1, -6, 0.5, 12, 0x304961);
    for (let i = 0; i < 4; i++) {
      const y = i * 3 - 6;
      g.rect(-4.6, y, 9, 0.3, 0x3c5b70);
      g.polygon([[-4.1, y], [-3.1, y], [4.15, y + 3], [3.1, y + 3]], 0x273e57);
    }
    g.rect(-0.15, 6, 0.3, 3, 0x5f8187);
    return;
  }
  for (let index = 0; index < 3; index++) {
    const x = index * 2 - 2;
    const y = (random() - 0.5) * 3;
    const color = name === 'ice' ? 0x524c73 : 0x77414b;
    g.polygon([[x - 2, y + 5], [x + 0.4, y + 6], [x + 2.8, y + 2],
      [x + 1.3, y - 5], [x - 1.7, y - 4]], color, index * 0.1);
    g.polygon([[x - 2, y + 5], [x + 0.4, y + 6], [x + 1.2, y + 1], [x - 1.7, y - 4]],
      name === 'ice' ? 0x373658 : 0x4d2c3d, index * 0.1 + 0.06);
  }
}

function* makeGeometry() {
  const random = randomSource(RESOURCE_SPEC.geometry.seed);
  const result = {};
  const small = {
    player: [4.05, 4.45, playerColors, 'interceptor'],
    scout: [3.05, 3.5, enemyColors, 'scout'],
    interceptor: [4, 3.7, enemyColors, 'interceptor'],
    shear: [3.5, 4.3, enemyColors, 'scout'],
    gunboat: [7.7, 6.6, enemyColors, 'gunboat'],
    spindle: [4.9, 9.3, enemyColors, 'scout'],
    cruiser: [14, 11, bossColors, 'gunboat'],
    fortress: [12.8, 10, bossColors, 'gunboat'],
  };
  for (const name of GEOMETRY_NAMES) {
    const g = builder();
    if (small[name]) aircraft(g, ...small[name]);
    if (name === 'supply') {
      aircraft(g, 4.8, 5.7, [0x25253b, 0x3c5364, 0x8ba7b2, 0xcbd9dc, 0xf0d58c], 'gunboat');
      g.rect(-2.7, -3.7, 5.4, 6.5, 0x364055, 0.75);
    }
    if (name === 'guard') disc(g, 3, 3.1, false);
    if (name === 'ringguard') disc(g, 5.8, 6.8, false);
    if (name === 'carrier') {
      g.rect(-11.7, -2, 23.4, 4, 0x62485a);
      disc(g, 6.3, 13.5, true);
      g.oval(-9, 0, 3.7, 3.7, 0xb67675, 0.43, 12);
      g.oval(9, 0, 3.7, 3.7, 0xb67675, 0.43, 12);
      g.oval(-9, 0, 1.3, 1.3, 0xffb081, 0.45, 12);
      g.oval(9, 0, 1.3, 1.3, 0xffb081, 0.45, 12);
    }
    if (name === 'fortress') {
      g.rect(-10, -6, 20, 12, 0x875264, 0.75);
      g.rect(-9, -5.2, 18, 10.4, 0x4c354c, 0.78);
      g.ring(0, 0, 5.2, 5.2, 0.7, 0xd68f71, 0.82, 0, Math.PI * 2, 16);
      g.oval(0, 0, 2.4, 2.4, 0xff795b, 0.84, 12);
    }
    if (name === 'life' || name === 'gun' || name === 'missile') payload(g, name);
    if (name === 'station') station(g);
    if (name === 'planet') planet(g);
    if (name === 'dreadnought') dreadnought(g);
    if (name === 'truss' || name === 'ice' || name === 'plating') debris(g, name, random);
    result[name] = g.data();
    yield;
  }
  return result;
}

function* makeStars(sector) {
  const { seed, count, span } = RESOURCE_SPEC.starfield;
  const random = randomSource(seed + sector * 373);
  const xyz = new Float32Array(count * 3);
  const glow = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    xyz[index * 3] = (random() - 0.5) * GAME.width;
    xyz[index * 3 + 1] = random() * span;
    xyz[index * 3 + 2] = -16;
    glow[index] = random();
    if (index % 64 === 0) yield;
  }
  return { xyz, glow };
}

function* makeNebula(sector) {
  const { width, height, seed } = RESOURCE_SPEC.nebula;
  const random = randomSource(seed + sector * 571);
  const pixels = new Uint8Array(width * height * 4);
  const tint = [[37, 71, 136], [82, 52, 112], [109, 49, 57]][sector];
  const phase = random() * Math.PI * 2;
  for (let row = 0; row < height; row++) {
    const y = row / height * Math.PI * 2;
    for (let column = 0; column < width; column++) {
      const x = column / (width - 1) * 2 - 1;
      const swirl = x - Math.sin(y + phase) * 0.59;
      const dust = Math.sin(x * 31 + y * 7 + Math.sin(y * 4) * 2) * Math.cos(x * 12 - y * 11.0);
      const broad = (Math.cos(y * 2 + x * 6 + dust * 0.4) * 0.25 + 0.47) * Math.exp(-4 * swirl * swirl);
      const edge = Math.exp(-23 * (x + Math.cos(y + phase) * 0.65) ** 2) * (0.22 + 0.15 * dust);
      const grain = random() * 1.4;
      const index = (row * width + column) * 4;
      pixels[index] = 4 + tint[0] * (broad + edge) * 0.54 + grain;
      pixels[index + 1] = 7 + tint[1] * (broad + edge) * 0.46 + grain;
      pixels[index + 2] = 17 + tint[2] * (broad + edge) * 0.48 + grain;
      pixels[index + 3] = 255;
    }
    yield;
  }
  return pixels;
}
