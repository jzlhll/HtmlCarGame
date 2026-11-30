import * as THREE from 'three';
import { MAP_SIZE, cellKey, cornerHeight, getOutsideEntry, getWaterConnection, getWaterNetworks, terrainAt } from './world.js';
import { getUtilityOverview } from './utilities.js';
import { getTransitOverview, getTransitVehicles } from './transit.js';
import { MAX_ROAD_SLOPE, roadSlope } from './terrain.js';

const ROOT_SCALE = 50;
const START_ANGLE = -0.47;
const DIRECTIONS = [
  ['north', 0, -1], ['east', 1, 0], ['south', 0, 1], ['west', -1, 0],
];
const LOT_COLOR = {
  residential: 0xa0c58a, commercial: 0x79c4da, industrial: 0xe4b06a, pump: 0x69cbd1, school: 0xe2b596, park: 0x88a966, funeral: 0xb6b3bc, treatment: 0x88a79c,
};
const HIGHLIGHT_LIMIT = MAP_SIZE * MAP_SIZE;
const LIGHT_DIRECTION = new THREE.Vector3(-34, 53, -28);
const clamp = THREE.MathUtils.clamp;

function sample(x, y, salt = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function elevation(meters) {
  return meters / 16 + Math.max(0, meters - 4) / 3.2;
}

function mapModel(mapId = 'opening', seed = 1) {
  const opening = mapId !== 'benchmark';
  return {
    mapId, seed, opening,
    center: opening ? { x: 36, y: 21 } : { x: 32, y: 30 },
    lakeBounds: opening ? [42, 13, 53, 23] : [4, 3, 56, 7],
    entry: getOutsideEntry({ mapId }),
    tile: (x, y) => terrainAt(x, y, mapId),
    corner: (x, y) => cornerHeight(x, y, mapId),
  };
}

function topAt(map, x, y) {
  const cell = map.tile(x, y);
  if (cell.type !== 'land') {
    return cell.height / 16;
  }
  return (elevation(map.corner(x, y)) + elevation(map.corner(x + 1, y + 1))) / 2;
}

function gridPoint(map, x, y, underground = false) {
  const height = underground ? 0 : elevation(map.corner(x, y));
  return new THREE.Vector3(x, height, y);
}

function positionAt(map, x, y, heightOffset = 0) {
  return new THREE.Vector3(x + 0.5, topAt(map, x, y) + heightOffset, y + 0.5);
}

function addQuad(values, first, second, third, fourth) {
  values.push(...first, ...fourth, ...third, ...first, ...third, ...second);
}

function geometryOf(points, colors) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  if (colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function groundColor(map, x, y, height) {
  const detail = sample(x, y);
  const shade = Math.sin(x * 0.35 + y * 0.41) * Math.cos(y * 0.26 - x * 0.38) * 0.37 + 0.5;
  const [left, north, right, south] = map.lakeBounds;
  const coastal = map.opening && x >= 54;
  const lakeside = x >= left - 1 && x <= right && y >= north - 1 && y <= south;
  const ridge = height > 1.7;
  const meadow = new THREE.Color(0xa3b980);
  const base = ridge
    ? meadow.lerp(new THREE.Color(shade < 0.3 ? 0x899177 : 0x758b65), Math.min(0.94, height / 6))
    : meadow;
  if (coastal) base.lerp(new THREE.Color(0xdbbf91), (x - 53) * 0.24);
  if (lakeside) base.lerp(new THREE.Color(0xb7b389), 0.34);
  if (height > 3.0 && detail > 0.61) base.lerp(new THREE.Color(0xaaa78c), 0.66);
  base.multiplyScalar(0.92 + 0.13 * shade + 0.045 * detail);
  return base;
}

function* createTerrain(map) {
  const land = [], colors = [], subsurface = [], undergroundColors = [];
  const grid = [], undergroundGrid = [];
  const water = { sea: [], lake: [] };
  const skirt = [], skirtColors = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const cell = map.tile(x, y);
      if (cell.type !== 'land') {
        const h = cell.height / 16;
        addQuad(water[cell.type], [x, h, y], [x + 1, h, y], [x + 1, h, y + 1], [x, h, y + 1]);
        continue;
      }
      const a = gridPoint(map, x, y), b = gridPoint(map, x + 1, y);
      const c = gridPoint(map, x + 1, y + 1), d = gridPoint(map, x, y + 1);
      addQuad(land, a.toArray(), b.toArray(), c.toArray(), d.toArray());
      addQuad(subsurface, [x, 0, y], [x + 1, 0, y], [x + 1, 0, y + 1], [x, 0, y + 1]);
      const shade = groundColor(map, x, y, (a.y + c.y) / 2);
      for (const [first, second, dx, dy] of [[a, b, 0, -1], [b, c, 1, 0], [c, d, 0, 1], [d, a, -1, 0]]) {
        const neighbor = map.tile(x + dx, y + dy);
        if (!neighbor || neighbor.type === 'land') continue;
        const shore = neighbor.height / 16 - 0.03;
        addQuad(skirt, first.toArray(), second.toArray(), [second.x, shore, second.z], [first.x, shore, first.z]);
        const bank = shade.clone().lerp(new THREE.Color(0xb0a181), 0.55);
        for (let vertex = 0; vertex < 6; vertex++) skirtColors.push(bank.r, bank.g, bank.b);
      }
      const below = new THREE.Color((x + y) % 2 ? 0x293d44 : 0x2d4249);
      for (let vertex = 0; vertex < 6; vertex++) {
        colors.push(shade.r, shade.g, shade.b);
        undergroundColors.push(below.r, below.g, below.b);
      }
      for (const [first, second] of [[a, b], [b, c], [c, d], [d, a]]) {
        grid.push(first.x, first.y + 0.019, first.z, second.x, second.y + 0.019, second.z);
        undergroundGrid.push(first.x, 0.025, first.z, second.x, 0.025, second.z);
      }
    }
    yield;
  }

  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const surface = new THREE.Mesh(geometryOf(land, colors), material);
  yield;
  const underground = new THREE.Mesh(geometryOf(subsurface, undergroundColors), material);
  yield;
  const gridMaterial = new THREE.LineBasicMaterial({ color: 0xf5f6c7, opacity: 0.26, transparent: true });
  function createGrid(points) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return new THREE.LineSegments(geometry, gridMaterial);
  }

  const waterGroup = new THREE.Group();
  for (const [kind, points] of Object.entries(water)) {
    if (!points.length) continue;
    if (kind === 'sea') addQuad(points, [64, 0, -25], [103, 0, -25], [103, 0, 92], [64, 0, 92]);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        calm: { value: new THREE.Color(kind === 'lake' ? 0x559998 : 0x4e909d) },
        deep: { value: new THREE.Color(kind === 'lake' ? 0x437e81 : 0x317483) },
        foam: { value: new THREE.Color(0xb9d9c1) },
        isLake: { value: kind === 'lake' ? 1 : 0 },
        lakeBounds: { value: new THREE.Vector4(...map.lakeBounds) },
      },
      vertexShader: `
        varying vec2 mapPoint;
        void main() {
          mapPoint = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 calm;
        uniform vec3 deep;
        uniform vec3 foam;
        uniform float isLake;
        uniform vec4 lakeBounds;
        varying vec2 mapPoint;
        void main() {
          vec2 p = mapPoint;
          float lakeEdge = min(min(p.x - lakeBounds.x, lakeBounds.z - p.x), min(p.y - lakeBounds.y, lakeBounds.w - p.y));
          float coast = mix(p.x - 57.0, lakeEdge, isLake);
          float broad = sin(p.x * 0.54 - p.y * 0.31) * sin(p.y * 0.73 + p.x * 0.31);
          float ripples = sin(p.y * 10.0 + p.x * 0.66 + sin(p.x * 0.9) * 1.8);
          float flecks = smoothstep(0.84, 0.98, ripples) * smoothstep(0.28, 0.78, sin(p.x * 1.7 + p.y * 3.4));
          float shallows = 1.0 - smoothstep(0.0, 3.5, coast + broad * 0.4);
          float edge = 1.0 - smoothstep(0.035, 0.16, abs(coast - 0.24 - broad * 0.12));
          vec3 color = mix(deep, calm, clamp(shallows * 0.83 + 0.23 + broad * 0.13, 0.0, 1.0));
          color = mix(color, foam, flecks * 0.21 + edge * 0.6);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    waterGroup.add(new THREE.Mesh(geometryOf(points), material));
  }

  for (let index = 0; index < MAP_SIZE; index++) {
    const edges = [
      [[index, 0], [index + 1, 0]], [[0, index + 1], [0, index]], [[index + 1, MAP_SIZE], [index, MAP_SIZE]],
    ];
    for (const [[x, y], [nextX, nextY]] of edges) {
      if (map.opening && (x >= 57 || nextX >= 57)) continue;
      const a = gridPoint(map, x, y).toArray(), b = gridPoint(map, nextX, nextY).toArray();
      addQuad(skirt, a, b, [nextX, -0.35, nextY], [x, -0.35, y]);
      const color = new THREE.Color(0x8c906e);
      for (let vertex = 0; vertex < 6; vertex++) skirtColors.push(color.r, color.g, color.b);
    }
  }
  const cliffs = new THREE.Mesh(geometryOf(skirt, skirtColors), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  return { surface, underground, grid: createGrid(grid), undergroundGrid: createGrid(undergroundGrid), waterGroup, cliffs };
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const ROCK = new THREE.DodecahedronGeometry(0.68, 0);
const TRUNK = new THREE.CylinderGeometry(0.6, 0.82, 1, 5);
const PINE = new THREE.ConeGeometry(0.78, 1, 6);
const DOME = new THREE.IcosahedronGeometry(0.62, 0);
const DISC = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const ROOF = geometryOf([
  -0.5,0,-0.5, 0,1,-0.5, 0.5,0,-0.5, -0.5,0,0.5, 0.5,0,0.5, 0,1,0.5,
  -0.5,0,-0.5, -0.5,0,0.5, 0,1,0.5, -0.5,0,-0.5, 0,1,0.5, 0,1,-0.5,
  0,1,-0.5, 0,1,0.5, 0.5,0,0.5, 0,1,-0.5, 0.5,0,0.5, 0.5,0,-0.5,
]);

function createInstances(geometry, limit, material = new THREE.MeshLambertMaterial()) {
  const mesh = new THREE.InstancedMesh(geometry, material, limit);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(0xffffff));
  return mesh;
}

const instance = new THREE.Object3D();
const tint = new THREE.Color();

function stamp(mesh, x, height, y, width, tall, length, color, angle = 0) {
  if (mesh.count >= mesh.instanceMatrix.count) return;
  instance.position.set(x, height, y);
  instance.scale.set(width, tall, length);
  instance.rotation.set(0, angle, 0);
  instance.updateMatrix();
  mesh.setMatrixAt(mesh.count, instance.matrix);
  mesh.setColorAt(mesh.count, tint.set(color));
  mesh.count++;
}

function upload(meshes) {
  for (const mesh of meshes) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }
}

function* fillDecoration(map) {
  const group = new THREE.Group();
  if (!map.opening) return { group, update() {} };
  const trunks = createInstances(TRUNK, 1700);
  const pines = createInstances(PINE, 3300);
  const shrubs = createInstances(DOME, 1250);
  const stones = createInstances(ROCK, 700);
  const meshes = [trunks, pines, shrubs, stones];
  const parts = [];
  const seedOffset = ((map.seed >>> 0) % 99991) * 0.015;
  const seeded = (x, y, salt = 0) => sample(x + seedOffset, y, salt);
  group.add(...meshes);
  const tintSet = [0x527a51, 0x628961, 0x759461, 0x4d7456, 0x7e9a69];
  for (let y = 1; y < 63; y++) {
    for (let x = 1; x < 57; x++) {
      if (map.tile(x, y).type !== 'land') continue;
      const protectedLand = y <= 10 || y >= 37 || x < 18 || x > 54;
      if (!protectedLand || (x >= 29 && x <= 35 && y <= 12) || Math.abs(y - 25) < 2) continue;
      const val = seeded(x, y, 1);
      const grove = (Math.sin(x * 0.35 + y * 0.41) + Math.cos(y * 0.51 - x * 0.43)) / 2;
      const height = topAt(map, x, y);
      const jitterX = x + 0.32 + 0.45 * seeded(x, y, 3);
      const jitterY = y + 0.32 + 0.45 * seeded(x, y, 4);
      const tone = tintSet[Math.floor(seeded(x, y, 5) * tintSet.length)];
      const key = cellKey(x, y);
      if (val + grove * 0.42 > (y < 11 || y >= 38 ? 0.64 : 0.84) && x < 55) {
        const size = 0.60 + seeded(x, y, 6) * 0.82;
        parts.push([key, trunks, jitterX, height + size * 0.17, jitterY, 0.11, size * 0.36, 0.11, 0x675944]);
        if (val > 0.86 || y < 11) {
          parts.push([key, pines, jitterX, height + size * 0.54, jitterY, size * 0.56, size * 0.82, size * 0.56, tone, val]);
          parts.push([key, pines, jitterX, height + size * 0.80, jitterY, size * 0.46, size * 0.72, size * 0.46, tone, val]);
        } else {
          parts.push([key, shrubs, jitterX, height + size * 0.49, jitterY, size * 0.67, size * 0.77, size * 0.65, tone, val]);
        }
      } else if (val < 0.075 && (height > 0.8 || x > 53)) {
        parts.push([key, stones, jitterX, height + 0.09, jitterY, 0.42 + val * 8, 0.26 + val * 5, 0.38 + val * 4, 0xaaa58d, val * 20]);
      }
    }
    yield;
  }

  let roadLayout;
  let zoneLayout;
  let buildingLayout;
  function update(city) {
    if (roadLayout === city.roads && zoneLayout === city.zones && buildingLayout === city.buildings) return;
    roadLayout = city.roads;
    zoneLayout = city.zones;
    buildingLayout = city.buildings;
    const excluded = new Set();
    function exclude(x, y) {
      excluded.add(cellKey(x, y));
      for (const [, dx, dy] of DIRECTIONS) excluded.add(cellKey(x + dx, y + dy));
    }
    for (const { x, y } of Object.values(city.roads)) exclude(x, y);
    for (const lot of [...city.zones, ...city.buildings]) {
      for (let y = lot.y; y < lot.y + lot.height; y++) {
        for (let x = lot.x; x < lot.x + lot.width; x++) exclude(x, y);
      }
    }
    for (const mesh of meshes) mesh.count = 0;
    for (const [key, ...transform] of parts) if (!excluded.has(key)) stamp(...transform);
    upload(meshes);
  }
  return { group, update };
}

async function prepareInBatches(generator) {
  let result;
  do {
    const deadline = performance.now() + 4;
    do {
      result = generator.next();
    } while (!result.done && performance.now() < deadline);
    if (!result.done) {
      if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
      else await new Promise(resolve => setTimeout(resolve, 0));
    }
  } while (!result.done);
  return result.value;
}

function createCityMeshes() {
  const forms = {
    box: createInstances(BOX, 22000),
    roof: createInstances(ROOF, 1650),
    round: createInstances(DISC, 1800),
    canopy: createInstances(DOME, 1000),
    top: createInstances(BOX, 29000),
    sign: createInstances(BOX, 2400),
    shadow: createInstances(BOX, 6000, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.21, depthWrite: false })),
    pipe: createInstances(BOX, 26000, new THREE.MeshBasicMaterial()),
    coverage: createInstances(BOX, HIGHLIGHT_LIMIT, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false })),
    vehicles: createInstances(BOX, 2500, new THREE.MeshLambertMaterial()),
  };
  const ground = new THREE.Group();
  ground.add(forms.box, forms.roof, forms.round, forms.canopy, forms.top, forms.sign, forms.shadow, forms.vehicles);
  const pipes = new THREE.Group();
  pipes.add(forms.pipe, forms.coverage);
  return { forms, ground, pipes };
}

function renderRoad(map, forms, x, y, roads) {
  const h = topAt(map, x, y) + 0.029;
  const center = 0.72;
  const asphalt = roads[cellKey(x, y)].external ? 0x505958 : 0x484f51;
  stamp(forms.top, x + 0.5, h, y + 0.5, center, 0.04, center, asphalt);
  stamp(forms.shadow, x + 0.53, h - 0.024, y + 0.53, 0.87, 0.013, 0.87, 0x293728);
  const exits = DIRECTIONS.filter(([, dx, dy]) => {
    const neighbor = roads[cellKey(x + dx, y + dy)];
    return neighbor && roadSlope({ x, y }, neighbor, map.mapId) <= MAX_ROAD_SLOPE;
  });
  for (const [, dx, dy] of exits) {
    const nextHeight = topAt(map, x + dx, y + dy) + 0.029;
    const slope = dx ? { x: 0, z: Math.atan2(nextHeight - h, dx) } : { x: -Math.atan2(nextHeight - h, dy), z: 0 };
    const px = x + 0.5 + dx * 0.39, py = y + 0.5 + dy * 0.39;
    const localHeight = h + (nextHeight - h) * 0.39;
    if (Math.abs(nextHeight - h) < 0.001) {
      stamp(forms.top, px, localHeight, py, dx ? 0.23 : center, 0.04, dx ? center : 0.23, asphalt);
    } else {
      instance.position.set(px, localHeight, py);
      instance.scale.set(dx ? 0.28 : center, 0.04, dx ? center : 0.28);
      instance.rotation.set(slope.x, 0, slope.z);
      instance.updateMatrix();
      forms.top.setMatrixAt(forms.top.count, instance.matrix);
      forms.top.setColorAt(forms.top.count++, tint.set(asphalt));
    }

    if (dx + dy > 0) {
      stamp(forms.top, x + 0.5 + dx * 0.20, h + 0.024, y + 0.5 + dy * 0.20, dx ? 0.21 : 0.037, 0.012, dx ? 0.037 : 0.21, 0xe7d3a2);
    }
  }
  if (exits.length === 1 && !roads[cellKey(x, y)].external) {
    const [, dx] = exits[0];
    stamp(forms.top, x + 0.5, h + 0.025, y + 0.5, dx ? 0.056 : 0.52, 0.012, dx ? 0.52 : 0.056, 0xd0c6a2);
  }
}

function renderLot(map, forms, lot, building) {
  const color = LOT_COLOR[lot.type] ?? 0xc3bf93;
  const bounds = { x: lot.x + lot.width / 2, y: lot.y + lot.height / 2 };
  const cells = lot.cells ?? [];
  if (!building) {
    for (const cell of cells) {
      stamp(forms.top, cell.x + 0.5, topAt(map, cell.x, cell.y) + 0.019, cell.y + 0.5, 0.91, 0.021, 0.91, color);
    }
    if (lot.entrance) {
      const { x, y } = lot.entrance;
      stamp(forms.top, x + 0.5, topAt(map, x, y) + 0.035, y + 0.5, 0.36, 0.022, 0.36, 0xf1eaca);
    }
    return;
  }

  const base = topAt(map, lot.x, lot.y);
  const direction = lot.direction;
  const [, dx, dy] = DIRECTIONS.find(([name]) => name === direction) ?? DIRECTIONS[2];
  const angle = Math.atan2(dx, dy);
  const width = dx ? lot.height : lot.width;
  const depth = dx ? lot.width : lot.height;
  const x = bounds.x, y = bounds.y;
  function put(mesh, offsetX, offsetY, high, wide, tall, deep, tint) {
    stamp(mesh, x + offsetX * dy + offsetY * dx, base + high, y - offsetX * dx + offsetY * dy, wide, tall, deep, tint, angle);
  }
  const body = forms.box, roof = forms.roof, trim = forms.sign;
  const stone = 0xe0d5b4, dark = 0x4a5651, glass = 0x8aa9a3, light = 0xf5e8c9;
  put(forms.shadow, 0.16, -0.12, 0.016, width - 0.09, 0.014, depth - 0.13, 0x344936);
  put(body, 0, 0, 0.079, width - 0.19, 0.14, depth - 0.19, stone);

  if (building.status === 'construction') {
    put(body, 0, 0, 0.18, width - 0.55, 0.15, depth - 0.52, color);
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) put(body, side * (width / 2 - 0.32), end * (depth / 2 - 0.30), 0.31, 0.11, 0.41, 0.11, 0xad7440);
      put(body, 0, side * (depth / 2 - 0.30), 0.45, width - 0.51, 0.07, 0.08, 0xe6ba73);
    }
    return;
  }

  if (lot.type === 'residential') {
    const paint = [0xeedab2, 0xf7e8cf, 0xf1c6a2, 0xd2d7b4][Math.floor(sample(x, y) * 4)];
    const tile = [0xb76c51, 0xbc7856, 0xa85e4a, 0x626f64][Math.floor(sample(x, y, 4) * 4)];
    put(body, 0, -0.07, 0.58, 1.32, 0.89, 1.17, paint);
    put(roof, 0, -0.07, 1.014, 1.55, 0.49, 1.38, tile);
    put(body, -0.39, -0.32, 1.22, 0.15, 0.34, 0.17, 0xa16856);
    put(trim, 0, 0.52, 0.33, 0.20, 0.42, 0.065, 0x627654);
    put(trim, 0, 0.61, 0.56, 0.46, 0.08, 0.28, tile);
    for (const offset of [-0.43, 0.43]) {
      put(trim, offset, 0.53, 0.67, 0.26, 0.29, 0.055, light);
      put(trim, offset, 0.56, 0.67, 0.19, 0.22, 0.024, glass);
      put(trim, offset, 0.57, 0.67, 0.025, 0.22, 0.02, light);
    }
    put(body, 0, 0.73, 0.105, 0.28, 0.03, 0.40, 0xbcb798);
    for (const side of [-1, 1]) {
      put(trim, side * 0.666, -0.15, 0.64, 0.04, 0.30, 0.30, light);
      put(trim, side * 0.693, -0.15, 0.64, 0.018, 0.22, 0.22, glass);
    }
  } else if (lot.type === 'commercial') {
    put(body, 0, -0.06, 0.53, 1.53, 0.80, 1.43, 0xe8ce9e);
    put(body, 0, -0.06, 0.94, 1.62, 0.13, 1.48, 0x678672);
    put(trim, 0, 0.68, 0.69, 1.35, 0.17, 0.07, 0x496758);
    put(trim, 0, 0.724, 0.69, 0.53, 0.041, 0.014, light);
    put(trim, 0, 0.69, 0.37, 1.24, 0.40, 0.045, dark);
    for (const offset of [-0.42, 0, 0.42]) put(trim, offset, 0.72, 0.36, 0.36, 0.34, 0.031, glass);
    put(trim, -0.37, -0.77, 0.55, 0.41, 0.30, 0.045, light);
    put(trim, -0.37, -0.801, 0.55, 0.35, 0.24, 0.035, glass);
    put(trim, 0.36, -0.79, 0.43, 0.26, 0.47, 0.055, 0x748179);
    put(body, -0.43, -0.32, 1.04, 0.36, 0.15, 0.31, 0x816c59);
    for (let stripe = 0; stripe < 9; stripe++) {
      put(trim, (stripe - 4) * 0.15, 0.81, 0.52, 0.15, 0.08, 0.24, stripe % 2 ? light : 0xa65e49);
    }
  } else if (lot.type === 'industrial') {
    put(body, -0.13, -0.12, 0.58, 2.28, 0.89, 1.83, 0xd6b793);
    put(roof, -0.13, -0.12, 1.02, 2.46, 0.39, 1.99, 0x667774);
    put(body, 0.83, -0.55, 1.09, 0.27, 1.62, 0.30, 0x916551);
    put(body, 0.83, -0.55, 1.92, 0.38, 0.12, 0.39, dark);
    put(body, 0.31, 0.84, 0.52, 1.15, 0.71, 0.30, 0x8b7d67);
    put(trim, 0.31, 1, 0.43, 0.83, 0.50, 0.035, dark);
    for (let rib = 0; rib < 5; rib++) put(trim, 0.31, 1.028, 0.26 + rib * 0.07, 0.73, 0.015, 0.023, 0x83958c);
    put(trim, 0.31, 0.99, 0.81, 1.27, 0.14, 0.47, 0x9b694f);
    put(trim, -0.65, 0.81, 0.65, 0.45, 0.22, 0.077, glass);
    for (const offset of [-0.9, -0.45, 0.0, 0.45]) {
      put(trim, offset, -1.055, 0.69, 0.29, 0.23, 0.04, 0x9fb0a3);
      put(trim, offset, -1.08, 0.68, 0.026, 0.21, 0.02, dark);
    }
    put(body, -1.295, -0.11, 0.49, 0.07, 0.26, 0.66, 0x9e876e);
  } else if (lot.type === 'pump') {
    put(body, 0.28, 0.19, 0.42, 0.79, 0.62, 0.75, 0xbacfbc);
    put(roof, 0.28, 0.19, 0.725, 0.91, 0.36, 0.87, 0x39747b);
    put(forms.round, -0.47, -0.19, 0.49, 0.56, 0.68, 0.56, 0x6c9b9b);
    put(forms.round, -0.47, -0.19, 0.85, 0.62, 0.05, 0.62, 0xb7d0c1);
    put(trim, 0.28, 0.58, 0.34, 0.23, 0.44, 0.05, 0x41666a);
    put(trim, -0.44, -0.72, 0.25, 0.18, 0.18, 0.92, 0x387780);
    put(trim, -0.44, -1.25, 0.18, 0.18, 0.30, 0.19, 0x397981);
    put(trim, 0.28, 0.74, 0.13, 0.44, 0.06, 0.45, 0xc6c3a9);
  } else if (lot.type === 'school') {
    put(body, 0, -0.17, 0.55, 2.46, 0.88, 1.11, 0xe7cd9d);
    put(roof, 0, -0.17, 0.98, 2.59, 0.43, 1.29, 0xa36559);
    put(body, 0, 0.50, 0.27, 0.65, 0.23, 0.46, stone);
    put(trim, 0, 0.394, 0.4, 0.42, 0.28, 0.08, 0x597168);
    for (const offset of [-0.84, -0.43, 0.43, 0.84]) put(trim, offset, 0.41, 0.67, 0.25, 0.26, 0.05, glass);
    put(trim, 0.82, 0.67, 0.49, 0.045, 0.7, 0.045, dark);
    put(trim, 0.95, 0.67, 0.79, 0.24, 0.14, 0.035, 0xad694c);
  } else if (lot.type === 'park') {
    put(body, 0, 0, 0.16, width - 0.14, 0.05, depth - 0.15, 0x8da26a);
    put(trim, 0, 0.24, 0.19, 0.27, 0.025, 1.29, stone);
    put(trim, 0, -0.35, 0.20, 1.52, 0.025, 0.26, stone);
    for (const [offset, z, size] of [[-0.47, 0.17, 0.60], [0.45, 0.35, 0.72], [0.48, -0.58, 0.65], [-0.56, -0.60, 0.46]]) {
      put(body, offset, z, 0.30, 0.08, 0.27, 0.08, 0x77664a);
      put(forms.canopy, offset, z, 0.53, size, size, size, 0x527956);
    }
    for (const offset of [-0.52, 0.52]) {
      put(trim, offset, 0.20, 0.23, 0.37, 0.047, 0.12, 0x9b6c43);
      put(trim, offset, 0.16, 0.29, 0.37, 0.08, 0.025, 0x9b6c43);
    }
  } else if (lot.type === 'funeral') {
    put(body, -0.06, -0.15, 0.5, 2.39, 0.70, 1.27, 0xd7cebf);
    put(roof, -0.06, -0.15, 0.83, 2.54, 0.48, 1.40, 0x636b73);
    put(trim, 0.48, 0.51, 0.46, 0.35, 0.55, 0.06, dark);
    put(body, 0.48, 0.58, 0.71, 0.63, 0.082, 0.45, 0x6d7578);
    put(trim, -0.56, 0.51, 0.50, 0.77, 0.30, 0.06, glass);
    put(body, 0.48, 0.63, 0.17, 0.65, 0.04, 0.55, 0x969b95);
  } else if (lot.type === 'treatment') {
    put(body, 0, -0.13, 0.34, 1.65, 0.35, 1.30, 0xb9c1ac);
    for (const offset of [-0.46, 0.46]) {
      put(forms.round, offset, -0.26, 0.61, 0.67, 0.57, 0.67, 0x829d96);
      put(forms.round, offset, -0.26, 0.90, 0.72, 0.055, 0.72, 0xceccb2);
      put(forms.round, offset, -0.26, 0.936, 0.55, 0.035, 0.55, 0x63988e);
    }
    put(trim, 0, 0.62, 0.36, 0.20, 0.35, 0.04, dark);
  }
  if (lot.entrance) {
    const { x: doorX, y: doorY } = lot.entrance;
    const entranceHeight = topAt(map, doorX, doorY) + 0.031;
    stamp(forms.sign, doorX + 0.5 + dx * 0.36, entranceHeight, doorY + 0.5 + dy * 0.36,
      dx ? 0.15 : 0.32, 0.034, dy ? 0.15 : 0.32, 0xffdf9b);
  }
}

function renderPipes(map, forms, city, sewageReport = null) {
  const pipes = city.pipes;
  const { networkByCell } = getWaterNetworks(city);
  const districts = new Map();
  for (const district of sewageReport?.districts ?? []) {
    for (const { x, y } of district.cells) districts.set(cellKey(x, y), district);
  }
  const coverage = new Set();
  for (const pipe of Object.values(pipes)) {
    const { x, y } = pipe;
    const district = districts.get(cellKey(x, y));
    const live = Boolean(networkByCell.get(cellKey(x, y))?.capacity);
    const color = sewageReport
      ? district?.warning ? 0xe59b75 : district ? 0xa6c6a3 : 0x708280
      : live ? 0x76e0df : 0xc4a9eb;
    stamp(forms.pipe, x + 0.5, 0.092, y + 0.5, 0.23, 0.07, 0.23, color);
    for (const [, dx, dy] of DIRECTIONS) {
      if (!pipes[cellKey(x + dx, y + dy)] || dx + dy < 0) continue;
      if (sewageReport ? district && !district.warning : live) {
        stamp(forms.pipe, x + 0.5 + dx * 0.5, 0.09, y + 0.5 + dy * 0.5, dx ? 0.84 : 0.14, 0.064, dy ? 0.84 : 0.14, color);
      } else {
        for (const part of [0.27, 0.51, 0.73]) {
          stamp(forms.pipe, x + 0.5 + dx * part, 0.09, y + 0.5 + dy * part, dx ? 0.14 : 0.11, 0.06, dy ? 0.14 : 0.11, color);
        }
      }
    }
    if (sewageReport ? !district : !live) continue;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const cx = x + dx, cy = y + dy;
        if (Math.abs(dx) + Math.abs(dy) > 2 || !isLand(map, cx, cy)) continue;
        if (dx && dy && !isLand(map, x + dx, y) && !isLand(map, x, y + dy)) continue;
        const key = cellKey(x + dx, y + dy);
        if (coverage.has(key)) continue;
        coverage.add(key);
        stamp(forms.coverage, x + dx + 0.5, 0.027, y + dy + 0.5, 0.94, 0.016, 0.94, sewageReport ? district.warning ? 0xd87b58 : 0x6ca68e : 0x41aab4);
      }
    }
  }
  for (const lot of city.buildings) {
    if (!lot.entrance) continue;
    const { x, y } = lot.entrance;
    const connection = Boolean(getWaterConnection(city, lot.entrance)?.capacity);
    const sewagePoint = sewageReport?.points.find(point => point.buildingId === lot.id);
    if (sewageReport && !sewagePoint && lot.type !== 'treatment') continue;
    stamp(forms.pipe, x + 0.5, 0.125, y + 0.5, 0.30, 0.07, 0.30, sewagePoint?.warningStep != null ? 0xe99c76 : connection ? 0xf0f5be : 0xd08e82);
  }
}

function isLand(map, x, y) {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE && map.tile(x, y).type === 'land';
}

function createHighlight() {
  const array = new Float32Array(HIGHLIGHT_LIMIT * 18);
  const attribute = new THREE.BufferAttribute(array, 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(new Float32Array(array.length), 3).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute);
  geometry.setAttribute('color', color);
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.63, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

function markCells(map, mesh, cells, bad, color, underground) {
  const points = mesh.geometry.attributes.position;
  const colors = mesh.geometry.attributes.color;
  let index = 0;
  for (const { x, y } of cells) {
    if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE || index + 6 > points.count) continue;
    const tile = map.tile(x, y);
    const corners = [[x, y], [x, y + 1], [x + 1, y + 1], [x, y], [x + 1, y + 1], [x + 1, y]];
    const tint = new THREE.Color(bad.has(cellKey(x, y)) ? 0xeb6d54 : color);
    for (const [cx, cy] of corners) {
      const h = tile.type === 'land' ? (underground ? 0 : elevation(map.corner(cx, cy))) : tile.height / 16;
      const offset = 0.029;
      points.setXYZ(index, cx + (cx === x ? offset : -offset), h + 0.06, cy + (cy === y ? offset : -offset));
      colors.setXYZ(index, tint.r, tint.g, tint.b);
      index++;
    }
  }
  points.needsUpdate = true;
  colors.needsUpdate = true;
  mesh.geometry.setDrawRange(0, index);
}

function fitTextAt(labels, node, bounds, vector, camera, padding = 15) {
  if (node === null) return;
  vector.project(camera);
  const x = (vector.x * 0.5 + 0.5) * bounds.width;
  const y = (0.5 - vector.y * 0.5) * bounds.height;
  const visible = labels && x > padding && x < bounds.width - padding && y > padding && y < bounds.height - padding && vector.z > -1 && vector.z < 1;
  node.hidden = !visible;
  if (visible) {
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
  }
}

export function createTownScene(viewport, minimap) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: true });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xaec2aa);
  renderer.setClearColor(0xaec2aa);
  viewport.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  const hemi = new THREE.HemisphereLight(0xfff3e2, 0x78918a, 2.05);
  const sun = new THREE.DirectionalLight(0xfff0de, 2.1);
  sun.position.copy(LIGHT_DIRECTION);
  scene.add(hemi, sun);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 230);
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pointOnPlane = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.25);
  const target = new THREE.Vector3();
  let map = mapModel();
  let terrain;
  let decoration;
  const preparedTerrains = new Map();
  const preparedVegetation = new Map();
  const { forms, ground, pipes } = createCityMeshes();
  const highlight = createHighlight();
  const selection = createHighlight();
  selection.renderOrder = 2;
  const transitRoute = createHighlight();
  transitRoute.renderOrder = 1;
  const transitStops = createHighlight();
  transitStops.renderOrder = 2;
  const utilityMarkers = createHighlight();
  utilityMarkers.renderOrder = 4;
  scene.add(ground, pipes, transitRoute, transitStops, selection, highlight, utilityMarkers);
  const labels = {
    lake: document.getElementById('map-lake'),
    sea: document.getElementById('map-sea'),
    mountain: document.getElementById('map-mountain'),
    entry: document.getElementById('map-entry'),
    address: document.getElementById('map-address'),
  };
  const compass = document.querySelector('#north svg');
  const context = minimap.getContext('2d');
  let minimapTerrain;
  function* paintMinimapTerrain(profile) {
    const image = document.createElement('canvas');
    image.width = image.height = MAP_SIZE;
    const terrainContext = image.getContext('2d');
    if (!terrainContext) return image;
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const { type } = profile.tile(x, y);
        terrainContext.fillStyle = type === 'land' ? `#${groundColor(profile, x, y, topAt(profile, x, y)).getHexString()}` : type === 'lake' ? '#48998d' : '#5b9caa';
        terrainContext.fillRect(x, y, 1, 1);
      }
      yield;
    }
    return image;
  }

  let bounds = { width: 1, height: 1 };
  let city, selected, preview;
  let underground = false;
  let showGrid = false;
  let showSewage = false;
  let sewageFingerprint = '';
  let invalid = false;
  let angle = START_ANGLE;
  let width = ROOT_SCALE;
  let tier = 'district';
  let changed = true;
  let viewportChanged = true;
  let rendered = false;
  const vehiclePoints = new Map();
  const lastVehiclePoints = new Map();
  const projectPoint = new THREE.Vector3();
  const center = new THREE.Vector3(map.center.x, 0.25, map.center.y);
  const renderTarget = new THREE.Vector3();
  let previousView = null;

  function resize() {
    const { clientWidth, clientHeight } = viewport;
    const ratio = Math.min(devicePixelRatio, 1.7, Math.sqrt(2_400_000 / Math.max(1, clientWidth * clientHeight)));
    if (bounds.width !== clientWidth || bounds.height !== clientHeight || ratio !== renderer.getPixelRatio()) {
      bounds = { width: Math.max(1, clientWidth), height: Math.max(1, clientHeight) };
      renderer.setPixelRatio(ratio);
      renderer.setSize(bounds.width, bounds.height, false);
      if (!rendered && bounds.width < 620) width = Math.max(29, ROOT_SCALE * 0.76);
    }
    updateCamera();
  }

  function updateCamera() {
    const aspect = bounds.width / bounds.height;
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = width / aspect / 2;
    camera.bottom = -camera.top;
    camera.position.set(center.x + Math.sin(angle) * 68, center.y + 62, center.z + Math.cos(angle) * 68);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (width > (tier === 'overview' ? 39 : 41)) tier = 'overview';
    else if (width < (tier === 'near' ? 17 : 15)) tier = 'near';
    else tier = 'district';
    compass.style.transform = `rotate(${angle * 180 / Math.PI}deg)`;
    changed = viewportChanged = true;
  }

  function getAnchor(clientX, clientY, hitMap) {
    const rect = viewport.getBoundingClientRect();
    ndc.set((clientX - rect.left) / bounds.width * 2 - 1, 1 - (clientY - rect.top) / bounds.height * 2);
    ray.setFromCamera(ndc, camera);
    if (hitMap) {
      const surface = underground ? terrain.underground : terrain.surface;
      const hit = ray.intersectObjects([surface, ...terrain.waterGroup.children], false)[0];
      if (hit) return hit.point;
      return null;
    }
    return ray.ray.intersectPlane(plane, pointOnPlane);
  }

  function pan(dx, dy) {
    const scale = width / bounds.width;
    const east = Math.cos(angle);
    const north = Math.sin(angle);
    center.x -= (dx * east + dy * north * 1.49) * scale;
    center.z -= (-dx * north + dy * east * 1.49) * scale;
    center.x = clamp(center.x, 0, MAP_SIZE);
    center.z = clamp(center.z, 0, MAP_SIZE);
    updateCamera();
  }

  function zoom(factor, clientX, clientY) {
    const anchored = Number.isFinite(clientX) && Number.isFinite(clientY);
    const first = anchored ? getAnchor(clientX, clientY, true) : null;
    width = clamp(width * factor, 6, 81);
    updateCamera();
    if (first) {
      plane.constant = -first.y;
      const after = getAnchor(clientX, clientY, false);
      if (after) {
        center.x = clamp(center.x + first.x - after.x, 0, MAP_SIZE);
        center.z = clamp(center.z + first.z - after.z, 0, MAP_SIZE);
      }
      updateCamera();
    }
  }

  function focus(x, y, scale = 14) {
    previousView = { x: center.x, y: center.z, angle, width };
    center.x = x + 0.5;
    center.z = y + 0.5;
    width = scale;
    updateCamera();
  }

  function reset() {
    const view = previousView;
    previousView = null;
    center.x = view?.x ?? map.center.x;
    center.z = view?.y ?? map.center.y;
    angle = view?.angle ?? START_ANGLE;
    width = view?.width ?? (bounds.width < 620 ? 38 : map.opening ? ROOT_SCALE : 63);
    updateCamera();
  }

  function drawMinimap() {
    if (!context || !minimapTerrain) return;
    const s = minimap.width / MAP_SIZE;
    context.imageSmoothingEnabled = false;
    context.drawImage(minimapTerrain, 0, 0, minimap.width, minimap.height);
    if (city) {
      context.fillStyle = '#40564e';
      for (const { x, y } of Object.values(city.roads)) context.fillRect(x * s, y * s, s + 0.4, s + 0.4);
      for (const zone of city.zones) {
        context.fillStyle = `#${new THREE.Color(LOT_COLOR[zone.type] ?? 0xdeb780).getHexString()}`;
        for (const { x, y } of zone.cells ?? []) context.fillRect(x * s, y * s, s, s);
      }
      context.fillStyle = '#f7d38d';
      context.fillRect((map.entry.x - 0.5) * s, (map.entry.y - 0.5) * s, s * 2, s * 2);
    }
    context.save();
    context.translate(center.x * s, center.z * s);
    context.rotate(-angle);
    context.strokeStyle = '#fff2d5';
    context.lineWidth = 1.8;
    const w = (width / 2) * s;
    const h = (camera.top * 1.36) * s;
    context.strokeRect(-w, -h, w * 2, h * 2);
    context.restore();
  }

  function disposeDecoration(object) {
    object.group.traverse(child => {
      child.material?.dispose();
      if (child.isInstancedMesh) child.dispose();
    });
  }

  async function prepareMap(nextCity, progress) {
    const key = nextCity.mapId ?? 'opening';
    const seed = nextCity.seed ?? 1;
    if (terrain && key === map.mapId && seed === map.seed) return false;
    const started = performance.now();
    const nextMap = mapModel(key, seed);
    const keepView = terrain && key === map.mapId;
    let terrainResources = preparedTerrains.get(key);
    const vegetationKey = `${key}:${seed}`;
    let nextDecoration = preparedVegetation.get(vegetationKey);
    const cached = Boolean(terrainResources && nextDecoration);
    if (!terrainResources) {
      progress?.('正在准备地形与岸线');
      const land = await prepareInBatches(createTerrain(nextMap));
      const miniature = await prepareInBatches(paintMinimapTerrain(nextMap));
      terrainResources = { land, miniature };
      preparedTerrains.set(key, terrainResources);
    }
    if (!nextDecoration) {
      progress?.('正在布置林地和山石');
      nextDecoration = await prepareInBatches(fillDecoration(nextMap));
      preparedVegetation.set(vegetationKey, nextDecoration);
    }
    if (terrain) scene.remove(...Object.values(terrain), decoration.group);
    if (preparedVegetation.size > 2) {
      const expired = preparedVegetation.keys().next().value;
      disposeDecoration(preparedVegetation.get(expired));
      preparedVegetation.delete(expired);
    }
    map = nextMap;
    terrain = terrainResources.land;
    minimapTerrain = terrainResources.miniature;
    decoration = nextDecoration;
    scene.add(...Object.values(terrain), decoration.group);
    if (!keepView) {
      previousView = null;
      reset();
    }
    setView();
    performance.measure('coastal-map-prepare', {
      start: started,
      end: performance.now(),
      detail: { map: key, seed, cached },
    });
    return true;
  }

  async function prewarm() {
    const started = performance.now();
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
    draw(1, false);
    performance.measure('coastal-map-prewarm', { start: started, end: performance.now() });
  }

  function setCity(newCity, reuseGeometry = false) {
    city = newCity;
    if (reuseGeometry) return;
    decoration.update(city);
    const staticForms = [forms.box, forms.roof, forms.round, forms.canopy, forms.top, forms.sign, forms.shadow, forms.pipe, forms.coverage];
    for (const mesh of staticForms) mesh.count = 0;
    for (const { x, y } of Object.values(city.roads)) renderRoad(map, forms, x, y, city.roads);
    for (const zone of city.zones) {
      if (!zone.buildingId) renderLot(map, forms, zone, null);
    }
    for (const building of city.buildings) renderLot(map, forms, building, building);
    for (const station of getTransitOverview(city).stations) {
      const { x, y } = station;
      const base = topAt(map, x, y);
      stamp(forms.sign, x + 0.18, base + 0.27, y + 0.18, 0.055, 0.50, 0.055, 0x354e68);
      stamp(forms.sign, x + 0.18, base + 0.48, y + 0.18, 0.175, 0.13, 0.060, 0x6996ae);
      stamp(forms.sign, x + 0.18, base + 0.49, y + 0.144, 0.12, 0.043, 0.012, 0xe2e9d7);
    }
    renderPipes(map, forms, city, showSewage ? getUtilityOverview(city) : null);
    upload(staticForms);
    changed = viewportChanged = true;
  }

  function setSewage(report) {
    const next = report?.districts.map(district => `${district.id}:${district.warning}:${district.cells.length}`).join(',') ?? '';
    if (sewageFingerprint === next) return;
    sewageFingerprint = next;
    forms.pipe.count = forms.coverage.count = 0;
    if (city) renderPipes(map, forms, city, report);
    upload([forms.pipe, forms.coverage]);
    changed = true;
  }

  function setView({ below = underground, grid = showGrid, sewage = showSewage } = {}) {
    if (!terrain) return;
    if (showSewage !== sewage && city) {
      sewageFingerprint = null;
      setSewage(sewage ? getUtilityOverview(city) : null);
    }
    showSewage = sewage;
    underground = below;
    showGrid = grid;
    terrain.surface.visible = terrain.cliffs.visible = decoration.group.visible = ground.visible = !below;
    terrain.underground.visible = pipes.visible = below;
    terrain.grid.visible = !below && grid;
    transitRoute.visible = transitStops.visible = !below;
    terrain.undergroundGrid.visible = below && grid;
    scene.background.set(below ? 0x263e42 : 0xaec2aa);
    setHighlights(preview, selected, invalid);
  }

  function setHighlights(nextPreview, nextSelected, previewInvalid = false) {
    preview = nextPreview;
    selected = nextSelected;
    invalid = previewInvalid;
    const conflicts = new Set(preview?.conflicts?.map(({ x, y }) => cellKey(x, y)));
    const cells = new Map([...(preview?.cells ?? []), ...(preview?.conflicts ?? [])].map(cell => [cellKey(cell.x, cell.y), cell]));
    const utilityCells = [preview?.building?.intake, preview?.building?.roadCell].filter(cell => cell && !conflicts.has(cellKey(cell.x, cell.y)));
    const color = invalid && conflicts.size === 0 ? 0xe77966 : underground ? 0x83e4ec : 0xf6d389;
    markCells(map, highlight, cells.values(), conflicts, color, underground);
    markCells(map, utilityMarkers, utilityCells, new Set(), 0x93ddda, underground);
    markCells(map, selection, selected?.cells ?? [], new Set(), underground ? 0xdcecf0 : 0xedc169, underground);
    changed = true;
  }

  function setTransitRoute(route, stops, invalid) {
    markCells(map, transitRoute, route, new Set(), invalid ? 0xe27b5d : 0x76b9d9, false);
    markCells(map, transitStops, stops, new Set(), invalid ? 0xf09e75 : 0xc9eaf1, false);
    changed = true;
  }

  function vehicleEntry(id, vehicle, kind) {
    const current = vehicle.position ?? vehicle.trip?.route?.[vehicle.trip.index];
    if (!current || !vehicle.trip) return;
    const previous = lastVehiclePoints.get(id);
    vehiclePoints.set(id, { id, current, previous: previous?.current ?? current, vehicle, kind });
  }

  function stepVehicles() {
    lastVehiclePoints.clear();
    for (const [id, value] of vehiclePoints) lastVehiclePoints.set(id, value);
    vehiclePoints.clear();
    if (!city?.simulation) return;
    for (const truck of city.simulation.trucks ?? []) vehicleEntry(truck.id, truck, 'truck');
    for (const hearse of city.services?.hearses ?? []) vehicleEntry(`hearse-${hearse.id}`, hearse, 'hearse');
    for (const vehicle of getTransitVehicles(city)) vehicleEntry(`bus-${vehicle.id}`, vehicle, 'bus');
    for (const family of city.simulation.families ?? []) {
      if (family.trip) vehicleEntry(family.id, family, 'car');
      for (const member of family.members ?? []) vehicleEntry(member.id, member, member.trip?.mode === 'walk' ? 'walk' : 'car');
    }
    changed = true;
  }

  function clearVehicles() {
    vehiclePoints.clear();
    lastVehiclePoints.clear();
    forms.vehicles.count = 0;
    changed = true;
  }

  function renderVehicles(progress) {
    const mesh = forms.vehicles;
    mesh.count = 0;
    for (const point of vehiclePoints.values()) {
      const { id, previous, current, kind, vehicle } = point;
      const occupied = selected?.vehicleId === id;
      const next = vehicle.trip.route?.[vehicle.trip.index + 1] ?? current;
      const dirX = (current.x - previous.x) || (next.x - current.x);
      const dirY = (current.y - previous.y) || (next.y - current.y);
      const moved = Math.abs(current.x - previous.x) + Math.abs(current.y - previous.y) <= 1;
      const t = moved ? clamp(progress, 0, 1) : 1;
      const heading = Math.atan2(dirX, dirY);
      const x = THREE.MathUtils.lerp(previous.x, current.x, t) + 0.5 + Math.cos(heading) * 0.14;
      const y = THREE.MathUtils.lerp(previous.y, current.y, t) + 0.5 - Math.sin(heading) * 0.14;
      const h = THREE.MathUtils.lerp(topAt(map, previous.x, previous.y), topAt(map, current.x, current.y), t);
      point.drawing = { x, y, h };
      if (tier === 'overview' && !occupied) {
        if (kind === 'truck' || kind === 'bus') stamp(mesh, x, h + 0.21, y, 0.24, 0.07, 0.38, kind === 'bus' ? 0x7abed0 : 0xe7a255, heading);
        continue;
      }
      if (kind === 'walk') {
        stamp(mesh, x, h + 0.16, y, 0.11, 0.24, 0.12, 0xa75d47, heading);
        continue;
      }
      if (kind === 'bus') {
        stamp(mesh, x, h + 0.20, y, 0.30, 0.24, 0.65, 0x518a9f, heading);
        stamp(mesh, x, h + 0.26, y, 0.304, 0.086, 0.50, 0xc6e1d5, heading);
        stamp(mesh, x, h + 0.095, y, 0.29, 0.10, 0.60, 0x344b50, heading);
        continue;
      }
      const truck = kind === 'truck' || kind === 'hearse';
      stamp(mesh, x, h + 0.095, y, truck ? 0.28 : 0.22, 0.11, truck ? 0.45 : 0.34, 0x374c48, heading);
      stamp(mesh, x, h + 0.20, y, truck ? 0.26 : 0.18, 0.16, truck ? 0.40 : 0.22, kind === 'hearse' ? 0x575360 : truck ? 0xd49b55 : 0xeee3bf, heading);
      stamp(mesh, x + Math.sin(heading) * 0.134, h + 0.247, y + Math.cos(heading) * 0.134, truck ? 0.255 : 0.16, 0.092, 0.078, 0x5c868b, heading);
    }
    upload([mesh]);
  }

  function pickVehicle(clientX, clientY) {
    if (underground) return null;
    const rect = viewport.getBoundingClientRect();
    const px = clientX - rect.left, py = clientY - rect.top;
    let nearest = null;
    let minDistance = 13;
    for (const point of vehiclePoints.values()) {
      if (!point.drawing || point.kind !== 'truck') continue;
      const { x, y, h } = point.drawing;
      projectPoint.set(x, h + 0.3, y).project(camera);
      const distance = Math.hypot(px - (projectPoint.x * 0.5 + 0.5) * bounds.width, py - (0.5 - projectPoint.y * 0.5) * bounds.height);
      if (distance < minDistance) {
        nearest = point.id;
        minDistance = distance;
      }
    }
    return nearest;
  }

  function draw(progress, moving) {
    if (!changed && (!moving || vehiclePoints.size === 0)) return;
    if (vehiclePoints.size > 0 || forms.vehicles.count > 0) renderVehicles(progress);
    const vehicle = vehiclePoints.get(selected?.vehicleId)?.drawing;
    fitTextAt(!underground && tier !== 'near', labels.lake, bounds, projectPoint.copy(positionAt(map, map.opening ? 47 : 30, map.opening ? 17 : 5, 0.10)), camera, 39);
    if (map.opening) fitTextAt(!underground && tier !== 'near', labels.sea, bounds, projectPoint.copy(positionAt(map, 59, 20, 0.12)), camera, 39);
    else labels.sea.hidden = true;
    if (map.opening) fitTextAt(!underground && tier !== 'near', labels.mountain, bounds, projectPoint.copy(positionAt(map, 37, 7, 0.88)), camera, 39);
    else labels.mountain.hidden = true;
    fitTextAt(!underground && tier !== 'near', labels.entry, bounds, projectPoint.copy(positionAt(map, map.entry.x, map.entry.y, 0.24)), camera, 65);
    if (selected?.label) {
      labels.address.textContent = selected.label;
      if (vehicle) renderTarget.set(vehicle.x, vehicle.h + 0.41, vehicle.y);
      else renderTarget.copy(positionAt(map, selected.x, selected.y, underground ? -topAt(map, selected.x, selected.y) + 0.15 : 1.1));
      fitTextAt(Boolean(vehicle || tier === 'near'), labels.address, bounds, renderTarget, camera, 30);
    } else labels.address.hidden = true;
    if (viewportChanged) drawMinimap();
    renderer.render(scene, camera);
    changed = viewportChanged = false;
    rendered = true;
  }

  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  window.addEventListener('resize', resize);
  resize();
  return {
    draw, prepareMap, prewarm, setCity, setView, setSewage, setTransitRoute, focus, reset, pan, zoom, setHighlights, stepVehicles, clearVehicles, pickVehicle,
    rotate(dx) { angle += dx * 0.009; updateCamera(); },
    north() { angle = 0; updateCamera(); },
    get width() { return width; },
    get tier() { return tier; },
    cellAt(clientX, clientY) {
      const point = getAnchor(clientX, clientY, true);
      if (!point) return null;
      const x = Math.floor(point.x), y = Math.floor(point.z);
      return x >= 0 && x < MAP_SIZE && y >= 0 && y < MAP_SIZE ? { x, y } : null;
    },
  };
}
