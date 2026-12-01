import { ENEMIES, GAME, PAYLOADS, RESOURCE_RECIPES, RESOURCE_SPEC, SECTORS } from './config.js';
import { makeSkyChart } from './sky-chart.js';
import { BATTLE_MODELS } from './models.js';
import { randomSource } from './route.js';

const DB_NAME = 'thunder-strike:assets:v1';
const STORE = 'resources';
const GEOMETRY_NAMES = [
  'player', ...Object.keys(ENEMIES), ...PAYLOADS, 'station', 'planet', 'dreadnought',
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

function validPixels(value, { width, height }) {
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
    const nebula = await getGroup(db, 'nebula', sectors, data => validPixels(data, RESOURCE_SPEC.nebula), makeNebula);
    const sky = await getGroup(db, 'skyChart', sectors, data => validPixels(data, RESOURCE_SPEC.skyChart), makeSkyChart);
    return {
      geometry: Object.fromEntries(GEOMETRY_NAMES.map(name => [name, geometry.results[0][name]])),
      stars: stars.results, nebula: nebula.results, sky: sky.results,
      persistent: geometry.persistent && stars.persistent && nebula.persistent && sky.persistent,
      hits: geometry.hits + stars.hits + nebula.hits + sky.hits,
    };
  } finally {
    db?.close();
  }
}

const linear = Array.from({ length: 256 }, (_, channel) => {
  const value = channel / 255;
  return value < 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

function builder() {
  const xyz = [];
  const rgb = [];
  // 同一面可为各顶点指定颜色，曲面明暗直接随模型缓存。
  function polygon(points, paint, z = 0) {
    const gradient = Array.isArray(paint);
    for (let index = 1; index < points.length - 1; index++) {
      for (const vertex of [0, index, index + 1]) {
        const [x, y, depth = 0] = points[vertex];
        const hex = gradient ? paint[vertex] : paint;
        xyz.push(x, y, depth + z);
        rgb.push(linear[hex >> 16 & 255], linear[hex >> 8 & 255], linear[hex & 255]);
      }
    }
  }
  function rect(x, y, width, height, color, z = 0) {
    polygon([[x, y], [x + width, y], [x + width, y + height], [x, y + height]], color, z);
  }
  function roundBox(x, y, width, height, radius, color, z = 0) {
    const r = Math.min(radius, width / 2, height / 2);
    const dx = width / 2 - r;
    const dy = height / 2 - r;
    const corners = [[dx, dy], [-dx, dy], [-dx, -dy], [dx, -dy]];
    const points = [];
    for (let corner = 0; corner < corners.length; corner++) {
      const [offsetX, offsetY] = corners[corner];
      for (let step = 0; step <= 4; step++) {
        const angle = (corner + step / 4) * Math.PI / 2;
        points.push([x + offsetX + Math.cos(angle) * r, y + offsetY + Math.sin(angle) * r]);
      }
    }
    polygon(points, color, z);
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
  return { polygon, rect, roundBox, oval, ring, data: () => ({ xyz: new Float32Array(xyz), rgb: new Float32Array(rgb) }) };
}

function station(g) {
  // 将环形舱段、桁架和太阳翼投影到同一轨道平面。
  const project = ([u, v]) => [u * 0.94 - v * 0.34, u * 0.34 + v * 0.94];
  const plate = (points, paint, z) => g.polygon(points.map(project), paint, z);
  const polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r * 0.53];
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    plate([polar(angle - 0.14, 6), polar(angle - 0.045, 32), polar(angle + 0.045, 32),
      polar(angle + 0.14, 6)], [0x13263b, 0x4a6771, 0x253c50, 0x719699], 0);
  }
  const tilt = Math.atan2(0.34, 0.94);
  g.ring(0, 0, 35, 18.55, 2.4, 0x142b43, 0.04, 0, Math.PI * 2, 80, tilt);
  for (let i = 0; i < 36; i++) {
    const a = (i + 0.08) * Math.PI / 18;
    const b = (i + 0.94) * Math.PI / 18;
    plate([polar(a, 35), polar(b, 35), polar(b, 30), polar(a, 30)],
      [0x748b92, 0x516a77, 0x20364b, 0x324d60], 0.08);
    if (i % 3 === 0) plate([polar(a, 34), polar(a + 0.06, 34), polar(a + 0.06, 32),
      polar(a, 32)], 0xb1a079, 0.10);
  }
  plate([[-49, -1], [49, -1], [49, 1], [-49, 1]], [0x64838a, 0x243347, 0x638899, 0xa2a599], 0.16);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      // 独立电池板之间透出星空，板内较细的汇流条随同一批几何绘制。
      for (let panel = 0; panel < 3; panel++) {
        const u = side * (20 + panel * 8.5);
        const cell = (x, y) => [u + side * x, end * y];
        plate([cell(0, 2), cell(7.7, 2), cell(7.7, 18), cell(0, 18)],
          [0x182d4d, 0x26425d, 0x426880, 0x618397], 0.19);
        for (const v of [6, 10, 14, 17.6]) {
          plate([cell(0, v), cell(7.7, v), cell(7.7, v + 0.3), cell(0, v + 0.3)], 0x88a0a1, 0.21);
        }
      }
    }
  }
  plate([[-11, -2.3], [4, -2.3], [11, -1], [11, 1.4], [4, 3], [-11, 3]],
    [0x263949, 0x42616a, 0x3c505b, 0xb7b4a0, 0xa0a59b, 0x839ba0], 0.24);
  for (const u of [-8, -5.9, 3.4]) {
    plate([[u, -2.5], [u + 0.85, -2.5], [u + 0.85, 3.2], [u, 3.2]],
      [0x5f5349, 0x8e7661, 0xc8ae83, 0xa8977d], 0.26);
  }
}

function* planet(g) {
  const tilt = 0.37;
  const cosTilt = Math.cos(tilt);
  const sinTilt = Math.sin(tilt);
  const bands = [[70, 18.7, 1.2, 0x8d7583], [67, 17.8, 3.2, 0xa78a91],
    [61.8, 16.5, 1.6, 0x655879], [58.9, 15.6, 2.3, 0xc3a3a2], [54, 14.3, 0.7, 0x84718c]];
  function rings(start, end, z) {
    for (const [rx, ry, thickness, tint] of bands) {
      g.ring(0, 0, rx, ry, thickness * 0.52, tint, z, start, end, 56, tilt);
    }
  }
  rings(0, Math.PI, 0);
  // 经纬网格同时给出球面投影和法线；纬向条带在边缘收紧，晨昏线穿过云带。
  const radius = 31;
  g.oval(0, 0, radius + 0.35, radius + 0.35, 0x56465e, 0.06, 96);
  let previous;
  for (let row = 0; row <= 40; row++) {
    const latitude = (row / 40 - 0.5) * Math.PI;
    const ny = Math.sin(latitude);
    const breadth = Math.cos(latitude);
    const current = [];
    for (let col = 0; col <= 32; col++) {
      const longitude = (col / 32 - 0.5) * Math.PI;
      const nx = breadth * Math.sin(longitude);
      const nz = breadth * Math.cos(longitude);
      const screenX = nx * cosTilt - ny * sinTilt;
      const screenY = nx * sinTilt + ny * cosTilt;
      const lit = Math.max(0, -0.76 * screenX + 0.43 * screenY + 0.32 * nz);
      const belt = latitude * 24 + Math.sin(longitude * 3 + latitude * 7) * 0.72;
      const storm = Math.exp(-((nx + 0.39) ** 2 * 59 + (ny + 0.22) ** 2 * 490));
      const clouds = 0.5 + 0.30 * Math.sin(belt) + 0.20 * Math.sin(belt * 2.3 + longitude);
      const rim = (1 - nz) ** 5 * lit;
      const r = Math.round(32 + lit * (79 + 54 * clouds + 22 * storm) + 37 * rim);
      const green = Math.round(30 + lit * (48 + 43 * clouds - 15 * storm) + 24 * rim);
      const b = Math.round(53 + lit * (46 + 31 * clouds - 16 * storm) + 23 * rim);
      current.push({ point: [screenX * radius, screenY * radius], tint: r << 16 | green << 8 | b });
    }
    if (previous) {
      for (let col = 1; col < current.length; col++) {
        const corners = [previous[col - 1], previous[col], current[col], current[col - 1]];
        g.polygon(corners.map(v => v.point), corners.map(v => v.tint), 0.10);
      }
    }
    previous = current;
    yield;
  }
  rings(Math.PI, Math.PI * 2, 0.15);
}

function dreadnought(g) {
  g.polygon([[0, -38], [-31, 8], [-37, 30], [-18, 38], [0, 33], [18, 38], [37, 30], [31, 8]], 0x402532);
  for (const side of [-1, 1]) {
    g.polygon([[0, -38], [side * 31, 8], [side * 37, 30], [side * 18, 35], [side * 11, 4]],
      [0x955758, 0x67404c, 0x392c40, 0x302b3b, 0x4e3848], 0.1);
    g.polygon([[side * 4, -25], [side * 20, 10], [side * 23, 32], [side * 15, 32]], 0x7e4950, 0.2);
    g.polygon([[side * 22, 18], [side * 29, 22], [side * 31, 43], [side * 25, 46]], 0x624353, 0.3);
    g.polygon([[side * 22.7, 21], [side * 24.0, 22], [side * 27, 42]], 0x975e61, 0.4);
    for (let index = 0; index < 8; index++) g.rect(side * (10 + index * 2), -12 + index * 5, 0.7, 1.6, 0xac635a, 0.5);
    for (let bay = 0; bay < 4; bay++) {
      const x = side * (9 + bay * 3.9);
      const y = -6 + bay * 7.6;
      g.polygon([[x, y], [x + side * 2.3, y + 2.6], [x + side * 3.8, y + 8.7], [x + side * 0.6, y + 5.3]],
        [0xb67f71, 0x704956, 0x202236, 0x32293a], 0.51);
    }
  }
  g.polygon([[0, -30], [5.3, 4], [4.1, 22], [0, 29], [-4.1, 22], [-5.3, 4]],
    [0xb38673, 0x764555, 0x493044, 0x362937, 0x583d51, 0x966563], 0.55);
  for (let tier = 0; tier < 3; tier++) {
    const width = 6 - tier * 1.1;
    const y = 5 + tier * 2;
    for (const side of [-1, 1]) {
      g.polygon([[side * width, y], [0, y - 2.4], [0, y - 1], [side * width, y + 1.3]],
        [0x835b63, 0xbaa18c, 0x634755, side < 0 ? 0x805b67 : 0x34283c], 0.57 + tier * 0.01);
    }
  }
}

function* makeGeometry() {
  const result = {};
  const models = { ...BATTLE_MODELS, station, dreadnought };
  for (const name of GEOMETRY_NAMES) {
    const g = builder();
    if (name === 'planet') yield* planet(g);
    else models[name](g);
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
  const palettes = [
    { haze: [22, 68, 101], light: [58, 121, 136] },
    { haze: [54, 41, 110], light: [144, 85, 123] },
    { haze: [79, 37, 62], light: [161, 86, 56] },
  ];
  const { haze, light } = palettes[sector];
  const field = Float32Array.from({ length: 64 * 64 }, () => random());
  const phase = random() * Math.PI * 2;
  // 各尺度绕 Y 轴平铺；弯曲采样坐标后，纹理首尾仍然连续。
  function noise(x, y, period) {
    const col = Math.floor(x);
    const row = Math.floor(y);
    const left = col & 63;
    const right = (col + 1) & 63;
    const top = (row & (period - 1)) * 64;
    const bottom = ((row + 1) & (period - 1)) * 64;
    const dx = x - col;
    const dy = y - row;
    const u = dx * dx * (3 - 2 * dx);
    const v = dy * dy * (3 - 2 * dy);
    const a = field[top + left] + (field[top + right] - field[top + left]) * u;
    const b = field[bottom + left] + (field[bottom + right] - field[bottom + left]) * u;
    return a + (b - a) * v;
  }
  for (let row = 0; row < height; row++) {
    const y = row / height;
    const drift = Math.sin(y * Math.PI * 2 + phase);
    for (let column = 0; column < width; column++) {
      const x = column / (width - 1);
      const warp = noise(x * 4 + 8, y * 4, 4) - 0.5;
      const u = x * 7 + warp * 2.8;
      const v = y * 8 + warp;
      const cloud = 0.55 * noise(u, v, 8) + 0.28 * noise(u * 2, v * 2, 16)
        + 0.12 * noise(u * 4, v * 4, 32) + 0.05 * noise(u * 8, v * 8, 64);
      const ridge = Math.abs(Math.abs(x - 0.5 + 0.14 * drift) - 0.30 + warp * 0.34);
      const bank = Math.exp(-ridge * ridge * 25);
      const mist = bank * (0.13 + cloud * 0.57);
      const filament = bank * Math.max(0, 1 - Math.abs(cloud - 0.61) * 8) ** 2;
      const cavity = 0.32 + 0.68 * Math.min(1, Math.abs(cloud - 0.39) * 7);
      const grain = random() * 2;
      const index = (row * width + column) * 4;
      pixels[index] = 5 + (haze[0] * mist + light[0] * filament * 0.44) * cavity + grain;
      pixels[index + 1] = 8 + (haze[1] * mist + light[1] * filament * 0.44) * cavity + grain;
      pixels[index + 2] = 20 + (haze[2] * mist + light[2] * filament * 0.44) * cavity + grain;
      pixels[index + 3] = 255;
    }
    yield;
  }
  return pixels;
}
