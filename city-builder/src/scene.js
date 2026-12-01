import * as THREE from 'three';
import { MAP_SIZE, cellKey, cornerHeight, getOutsideEntry, getRoadConnections, getWaterConnection, getWaterNetworks, terrainAt } from './world.js';
import { getUtilityOverview } from './utilities.js';
import { getTransitOverview, getTransitVehicles, railCrossings } from './transit.js';
import { adjacentCells } from './terrain.js';
import { getRoadNeighbors, pipeServiceCells } from './world-networks.js';
import { CELL_METERS, deckHeight, directionalLanes, groundRoad, signalColor, wetCanals } from './infrastructure.js';

import { streetName } from './streetscape.js';
import { createSigns } from './signs.js';

const ROOT_SCALE = 34;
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
  return meters / CELL_METERS;
}

function mapModel(mapId = 'opening', seed = 1) {
  const opening = mapId !== 'benchmark';
  return {
    mapId, seed, opening,
    center: opening ? { x: 31, y: 23 } : { x: 32, y: 30 },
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
  const detail = 0.5 + 0.5 * Math.sin(x * 0.22 + Math.cos(y * 0.19));
  const shade = Math.sin(x * 0.35 + y * 0.41) * Math.cos(y * 0.26 - x * 0.38) * 0.37 + 0.5;
  const [left, north, right, south] = map.lakeBounds;
  const coastal = map.opening && x >= 54;
  const lakeside = x >= left - 1 && x <= right && y >= north - 1 && y <= south;
  const ridge = height > 1.7;
  const meadow = new THREE.Color(0xa3b980);
  const base = ridge
    ? meadow.lerp(new THREE.Color(shade < 0.3 ? 0x899177 : 0x758b65), Math.min(0.94, height / 6))
    : meadow;
  if (coastal) base.lerp(new THREE.Color(0xdbbf91), Math.min(1, (x - 53) * 0.24));
  if (lakeside) base.lerp(new THREE.Color(0xb7b389), 0.34);
  if (height > 3.0 && detail > 0.61) base.lerp(new THREE.Color(0xaaa78c), 0.30);
  base.multiplyScalar(0.92 + 0.13 * shade + 0.045 * detail);
  return base;
}

function* createTerrain(map) {
  const land = [], colors = [], subsurface = [], undergroundColors = [];
  const grid = [], undergroundGrid = [];
  const shoreEdges = new Map();
  const landIndex = new Int32Array(MAP_SIZE * MAP_SIZE).fill(-1);
  const water = { sea: [], lake: [] };
  const skirt = [], skirtColors = [];
  const shades = new Map();
  function cornerColor(p) {
    const k = p.z * (MAP_SIZE + 1) + p.x;
    if (!shades.has(k)) shades.set(k, groundColor(map, p.x, p.z, map.corner(p.x, p.z)));
    return shades.get(k);
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const cell = map.tile(x, y);
      if (cell.type !== 'land') {
        addQuad(subsurface, [x, 0, y], [x + 1, 0, y], [x + 1, 0, y + 1], [x, 0, y + 1]);
        const floor = new THREE.Color(0x263f48);
        for (let n = 0; n < 6; n++) undergroundColors.push(floor.r, floor.g, floor.b);
        const h = cell.height / CELL_METERS;
        addQuad(water[cell.type], [x, h, y], [x + 1, h, y], [x + 1, h, y + 1], [x, h, y + 1]);
        continue;
      }
      const a = gridPoint(map, x, y), b = gridPoint(map, x + 1, y);
      const c = gridPoint(map, x + 1, y + 1), d = gridPoint(map, x, y + 1);
      landIndex[y * MAP_SIZE + x] = land.length / 3;
      addQuad(land, a.toArray(), b.toArray(), c.toArray(), d.toArray());
      addQuad(subsurface, [x, 0, y], [x + 1, 0, y], [x + 1, 0, y + 1], [x, 0, y + 1]);
      const shade = cornerColor(a);
      for (const [first, second, dx, dy] of [[a, b, 0, -1], [b, c, 1, 0], [c, d, 0, 1], [d, a, -1, 0]]) {
        const neighbor = map.tile(x + dx, y + dy);
        if (!neighbor || neighbor.type === 'land') continue;
        const shore = neighbor.height / CELL_METERS - 0.03;
        const key = cellKey(x, y);
        if (!shoreEdges.has(key)) shoreEdges.set(key, []);
        shoreEdges.get(key).push(skirt.length / 3);
        addQuad(skirt, first.toArray(), second.toArray(), [second.x, shore, second.z], [first.x, shore, first.z]);
        const bank = shade.clone().lerp(new THREE.Color(0xb0a181), 0.55);
        for (let vertex = 0; vertex < 6; vertex++) skirtColors.push(bank.r, bank.g, bank.b);
      }
      const below = new THREE.Color(0x2c4148);
      for (const corner of [a, d, c, a, c, b]) {
        const color = cornerColor(corner);
        colors.push(color.r, color.g, color.b);
        undergroundColors.push(below.r, below.g, below.b);
      }
      for (const [first, second] of [[a, b], [d, a], ...(map.tile(x + 1, y)?.type !== 'land' ? [[b, c]] : []), ...(map.tile(x, y + 1)?.type !== 'land' ? [[c, d]] : [])]) {
        grid.push(first.x, first.y + 0.019, first.z, second.x, second.y + 0.019, second.z);
        undergroundGrid.push(first.x, 0.025, first.z, second.x, 0.025, second.z);
      }
    }
    yield;
  }

  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const surface = new THREE.Mesh(geometryOf(land, colors), material);
  yield;
  surface.userData.landIndex = landIndex;
  const underground = new THREE.Mesh(geometryOf(subsurface, undergroundColors), material);
  yield;
  const gridMaterial = new THREE.LineBasicMaterial({ color: 0xf5f6c7, opacity: 0.15, transparent: true });
  function createGrid(points) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return new THREE.LineSegments(geometry, gridMaterial);
  }

  const waterGroup = new THREE.Group();
  for (const [kind, points] of Object.entries(water)) {
    if (!points.length) continue;
    if (kind === 'sea') {
      // 外海与地图海面共用边界顶点的间距，起伏时两块水面仍相接。
      for (let x = MAP_SIZE; x < 103; x += 3) {
        for (let z = -25; z < 92; z++) {
          addQuad(points, [x, 0, z], [x + 3, 0, z], [x + 3, 0, z + 1], [x, 0, z + 1]);
        }
        yield;
      }
    }
    const material = new THREE.ShaderMaterial({
      uniforms: {
        calm: { value: new THREE.Color(kind === 'lake' ? 0x71a59a : 0x77bfb3) },
        deep: { value: new THREE.Color(kind === 'lake' ? 0x3d7478 : 0x1e5d77) },
        foam: { value: new THREE.Color(0xe1efe6) },
        waveTime: { value: 0 },
        sunDirection: { value: LIGHT_DIRECTION.clone().normalize() },
        isLake: { value: kind === 'lake' ? 1 : 0 },
        lakeBounds: { value: new THREE.Vector4(...map.lakeBounds) },
      },
      vertexShader: `
        uniform float waveTime;
        uniform float isLake;
        varying vec2 mapPoint;
        void main() {
          mapPoint = position.xz;
          vec3 surface = position;
          float swell = sin(dot(mapPoint, vec2(0.64, 0.18)) + waveTime * 0.88);
          float crossSwell = sin(dot(mapPoint, vec2(0.28, -0.49)) + waveTime * 0.61);
          surface.y += (0.07 * swell + 0.035 * crossSwell) * smoothstep(0.0, 2.0, position.x - 57.0) * (1.0 - isLake);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(surface, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 calm;
        uniform vec3 deep;
        uniform vec3 foam;
        uniform float waveTime;
        uniform vec3 sunDirection;
        uniform float isLake;
        uniform vec4 lakeBounds;
        varying vec2 mapPoint;
        void main() {
          vec2 p = mapPoint;
          float lakeEdge = min(min(p.x - lakeBounds.x, lakeBounds.z - p.x), min(p.y - lakeBounds.y, lakeBounds.w - p.y));
          float coast = mix(p.x - 57.0, lakeEdge, isLake);
          float t = waveTime * mix(1.0, 0.52, isLake);
          float bend = sin(p.y * 0.47 - t * 0.19) + 0.55 * sin(p.y * 1.17 + p.x * 0.31 + t * 0.12);
          float swell = p.x * 2.12 + p.y * 0.39 + bend * 0.74 + t * 1.7;
          float crossWave = dot(p, vec2(1.31, -2.73)) + t * 1.22;
          float ripple = dot(p, vec2(7.8, 4.6)) + 1.4 * sin(crossWave) + t * 2.6;
          float detail = 1.0 - smoothstep(0.55, 2.8, fwidth(ripple));
          vec2 slope = vec2(0.19, 0.045) * cos(swell) + vec2(0.047, -0.092) * cos(crossWave)
                     + vec2(0.067, 0.04) * cos(ripple) * detail;
          slope *= mix(1.0, 0.48, isLake);
          slope += (vec2(0.0448, 0.0126) * cos(dot(p, vec2(0.64, 0.18)) + t * 0.88)
                  + vec2(0.0098, -0.0172) * cos(dot(p, vec2(0.28, -0.49)) + t * 0.61))
                   * smoothstep(0.0, 2.0, coast) * (1.0 - isLake);
          vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
          vec3 eye = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          float fresnel = pow(1.0 - clamp(dot(normal, eye), 0.0, 1.0), 3.0);
          float glint = pow(max(dot(normal, normalize(sunDirection + eye)), 0.0), 94.0);
          float depth = max(0.0, coast + 0.32 * sin(p.y * 0.63) + 0.14 * sin(crossWave));
          float transmission = exp(-depth * mix(0.34, 0.92, isLake));
          vec3 color = mix(deep, calm, transmission) * (0.92 + 0.13 * dot(normal, sunDirection));
          color = mix(color, vec3(0.62, 0.77, 0.83), 0.065 + 0.58 * fresnel);
          color += vec3(0.84, 0.81, 0.67) * glint * mix(0.64, 0.25, isLake);
          float breaker = coast * 5.8 + t * 1.8 + bend;
          float aa = max(0.06, fwidth(breaker));
          float crest = smoothstep(0.78 - aa * 0.22, 1.0, cos(breaker));
          float broken = smoothstep(-0.32, 0.73, sin(p.y * 2.1 + sin(swell)) + 0.36 * sin(ripple) * detail);
          float wash = exp(-max(0.0, coast) * 1.55) * crest * broken;
          color = mix(color, foam, wash * mix(0.76, 0.09, isLake));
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
  cliffs.userData.shoreEdges = shoreEdges;
  return { surface, underground, grid: createGrid(grid), undergroundGrid: createGrid(undergroundGrid), waterGroup, cliffs };
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const ROCK = new THREE.DodecahedronGeometry(0.68, 0);
const TRUNK = new THREE.CylinderGeometry(0.6, 0.82, 1, 5);
const PINE = new THREE.ConeGeometry(0.70, 1, 9);
const DOME = new THREE.IcosahedronGeometry(0.62, 1);
const DISC = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const ROOF = geometryOf([
  -0.5,0,-0.5, 0,1,-0.5, 0.5,0,-0.5, -0.5,0,0.5, 0.5,0,0.5, 0,1,0.5,
  -0.5,0,-0.5, -0.5,0,0.5, 0,1,0.5, -0.5,0,-0.5, 0,1,0.5, 0,1,-0.5,
  0,1,-0.5, 0,1,0.5, 0.5,0,0.5, 0,1,-0.5, 0.5,0,0.5, 0.5,0,-0.5,
]);

// 四坡屋顶的屋脊沿正面展开，锯齿屋顶的竖面留给厂房高窗。
const HIP_ROOF = geometryOf([
  -0.5,0,0.5, 0.5,0,0.5, 0.28,1,0, -0.5,0,0.5, 0.28,1,0, -0.28,1,0,
  0.5,0,0.5, 0.5,0,-0.5, 0.28,1,0, 0.5,0,-0.5, -0.5,0,-0.5, -0.28,1,0,
  0.5,0,-0.5, -0.28,1,0, 0.28,1,0, -0.5,0,-0.5, -0.5,0,0.5, -0.28,1,0,
]);
const SAW_ROOF = geometryOf([
  -0.5,0,-0.5, -0.5,0,0.5, 0.5,1,0.5, -0.5,0,-0.5, 0.5,1,0.5, 0.5,1,-0.5,
  0.5,0,-0.5, 0.5,1,-0.5, 0.5,1,0.5, 0.5,0,-0.5, 0.5,1,0.5, 0.5,0,0.5,
  -0.5,0,0.5, 0.5,0,0.5, 0.5,1,0.5, -0.5,0,-0.5, 0.5,1,-0.5, 0.5,0,-0.5,
]);
const TAPER = new THREE.CylinderGeometry(0.32, 0.5, 1, 16);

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

function expandableInstances(limit = 256, material, geometry = BOX) {
  const mesh = createInstances(geometry, limit, material);
  mesh.userData.expandable = true;
  return mesh;
}

function growInstances(mesh) {
  const limit = mesh.instanceMatrix.count * 2;
  // 扩容时释放旧实例缓冲，保留共享的几何和材质。
  mesh.dispose();
  for (const name of ['instanceMatrix', 'instanceColor']) {
    const previous = mesh[name];
    const array = new Float32Array(limit * previous.itemSize);
    array.set(previous.array);
    mesh[name] = new THREE.InstancedBufferAttribute(array, previous.itemSize).setUsage(THREE.DynamicDrawUsage);
  }
}

function stamp(mesh, x, height, y, width, tall, length, color, angle = 0, roll = 0) {
  if (mesh.count >= mesh.instanceMatrix.count) {
    if (!mesh.userData.expandable) return;
    growInstances(mesh);
  }
  instance.position.set(x, height, y);
  instance.scale.set(width, tall, length);
  instance.rotation.set(0, angle, roll, 'YXZ');
  instance.updateMatrix();
  mesh.setMatrixAt(mesh.count, instance.matrix);
  mesh.setColorAt(mesh.count, tint.set(color));
  mesh.count++;
}

function upload(meshes) {
  for (const mesh of meshes) {
    for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
      attr.clearUpdateRanges();
      if (mesh.count) attr.addUpdateRange(0, mesh.count * attr.itemSize);
      if (mesh.count) attr.needsUpdate = true;
    }
  }
}

function* fillDecoration(map) {
  const group = new THREE.Group();
  if (!map.opening) return { group, update() {} };
  const trunks = createInstances(TRUNK, 1700);
  const pines = createInstances(PINE, 3300);
  const shrubs = createInstances(ROCK, 1250);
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

  let railLayout, canalLayout;
  let roadLayout;
  let zoneLayout;
  let buildingLayout;
  let streetLayout;
  function update(city) {
    if (railLayout === city.rails && canalLayout === city.canals && roadLayout === city.roads && zoneLayout === city.zones && buildingLayout === city.buildings && streetLayout === city.scenery) return;
    streetLayout = city.scenery;
    railLayout = city.rails;
    canalLayout = city.canals;
    roadLayout = city.roads;
    zoneLayout = city.zones;
    buildingLayout = city.buildings;
    const excluded = new Set();
    function exclude(x, y) {
      excluded.add(cellKey(x, y));
      for (const [, dx, dy] of DIRECTIONS) excluded.add(cellKey(x + dx, y + dy));
    }
    for (const collection of [city.scenery, city.canals, city.rails]) for (const key of Object.keys(collection ?? {})) excluded.add(key);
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
    roof: expandableInstances(512, undefined, ROOF),
    hip: expandableInstances(128, undefined, HIP_ROOF),
    saw: expandableInstances(64, undefined, SAW_ROOF),
    taper: expandableInstances(128, undefined, TAPER),
    round: expandableInstances(512, undefined, DISC),
    canopy: createInstances(DOME, 1000),
    top: createInstances(BOX, 29000),
    sign: expandableInstances(512),
    shadow: createInstances(BOX, 6000, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.21, depthWrite: false })),
    pipe: createInstances(BOX, 26000, new THREE.MeshBasicMaterial()),
    coverage: createInstances(BOX, HIGHLIGHT_LIMIT, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false })),
    pavement: expandableInstances(),
    paint: expandableInstances(),
    tracks: expandableInstances(),
    tunnels: expandableInstances(),
    subwayCars: expandableInstances(),
    vehicles: expandableInstances(1024),
  };
  const ground = new THREE.Group();
  ground.add(forms.box, forms.roof, forms.hip, forms.saw, forms.taper, forms.round, forms.canopy, forms.top, forms.sign, forms.shadow, forms.pavement, forms.paint, forms.tracks, forms.vehicles);
  const pipes = new THREE.Group();
  pipes.add(forms.pipe, forms.coverage, forms.tunnels, forms.subwayCars);
  return { forms, ground, pipes };
}

function roadHeight(map, city, p) {
  return p.deck ? elevation(deckHeight(city, p)) : topAt(map, p.x, p.y);
}

function renderRoad(map, forms, city, cell, signals) {
  const road = city.roads[cellKey(cell.x, cell.y)];
  const elevated = cell.deck;
  const count = directionalLanes(road, elevated);
  const width = count * 6.4 / CELL_METERS;
  const apron = width + 0.13;
  const x = cell.x + 0.5, z = cell.y + 0.5;
  const h = roadHeight(map, city, cell) + 0.035;
  const exits = getRoadNeighbors(city.roads, cell, map.mapId);
  const junction = !elevated && exits.length >= 3;
  const lit = junction && (road.signal ?? exits.length >= 4);
  const asphalt = elevated ? 0x464e52 : 0x454d50;
  const straight = exits.length === 2 && exits[0].x + exits[1].x === 2 * cell.x && exits[0].y + exits[1].y === 2 * cell.y;
  if (!straight) {
    stamp(forms.pavement, x, h - 0.015, z, apron, 0.04, apron, 0xb7b6a6);
    stamp(forms.pavement, x, h + 0.001, z, width, 0.025, width, asphalt);
  }
  if (elevated && (cell[road.span.axis] - road.span[road.span.axis]) % 3 === 0) {
    const ground = topAt(map, cell.x, cell.y);
    const tall = h - ground;
    if (tall > 0.1) {
      // 墩柱置于桥缘，留出下层道路和铁路的通行空间。
      for (const side of [-1, 1]) stamp(forms.pavement, x + (road.span.axis === 'y' ? side * apron / 2 : 0),
        ground + tall / 2, z + (road.span.axis === 'x' ? side * apron / 2 : 0), 0.065, tall, 0.065, 0xb3b2a6);
    }
  }
  for (const next of exits) {
    const dx = next.x - cell.x, dz = next.y - cell.y;
    const rise = roadHeight(map, city, next) + 0.035 - h;
    const angle = Math.atan2(-dz, dx), roll = Math.atan(rise);
    const draw = (mesh, along, side, lift, length, thick, across, color) => {
      stamp(mesh, x + dx * along - dz * side, h + rise * along + lift,
        z + dz * along + dx * side, length * Math.hypot(1, rise), thick, across, color, angle, roll);
    };
    draw(forms.pavement, 0.25, 0, -0.011, 0.505, 0.038, apron, 0xb7b6a6);
    draw(forms.pavement, 0.25, 0, 0.008, 0.505, 0.023, width, asphalt);
    if (elevated) for (const side of [-1, 1]) draw(forms.paint, 0.25, side * (apron / 2 - 0.018), 0.054, 0.51, 0.09, 0.026, 0xc9c6b6);
    if (!junction || !lit) draw(forms.paint, 0.37, 0, 0.029, 0.24, 0.005, 0.027, 0xf4dfa3);
    if (count === 2) for (const side of [-1, 1]) draw(forms.paint, 0.39, side * 0.20, 0.029, 0.18, 0.005, 0.023, 0xf0eee1);
    if (lit) {
      draw(forms.paint, 0.46, -width / 4, 0.030, 0.039, 0.005, width * 0.45, 0xf3efe0);
      const side = -apron / 2;
      const px = x + dx * 0.43 - dz * side, pz = z + dz * 0.43 + dx * side;
      const base = h + rise * 0.43;
      stamp(forms.paint, px, base + 0.1, pz, 0.022, 0.20, 0.022, 0x596059);
      stamp(forms.paint, px, base + 0.235, pz, 0.081, 0.12, 0.067, 0x353e3d);
      signals.push({ x: px, z: pz, h: base + 0.30, axis: dx ? 0 : 1, point: cell });
    }
  }
}

// 每格地表已有独立的六个顶点。开渠只下移对应格的河床，回填时还原原始角点高度。
function shapeCanalBeds({ surface, cliffs }, map, canals) {
  const previous = surface.userData.canals;
  if (previous === canals) return;
  const positions = surface.geometry.attributes.position;
  for (const key of new Set([...Object.keys(previous ?? {}), ...Object.keys(canals ?? {})])) {
    if (Boolean(previous?.[key]) === Boolean(canals?.[key])) continue;
    const { x, y } = canals?.[key] ?? previous[key];
    const edges = cliffs.geometry.attributes.position;
    for (const start of cliffs.userData.shoreEdges.get(key) ?? []) {
      for (const i of [start, start + 3, start + 5]) {
        edges.setY(i, canals?.[key] ? 1.8 / CELL_METERS : elevation(map.corner(edges.getX(i), edges.getZ(i))));
      }
      edges.needsUpdate = true;
    }
    const index = surface.userData.landIndex[y * MAP_SIZE + x];
    if (index < 0) continue;
    for (let i = index; i < index + 6; i++) {
      positions.setY(i, canals?.[key] ? 1.8 / CELL_METERS : elevation(map.corner(positions.getX(i), positions.getZ(i))));
    }
  }
  surface.userData.canals = canals;
  positions.needsUpdate = true;
}

function renderCanal(map, mesh, city, cell, wet) {
  const { x, y } = cell, bank = topAt(map, x, y), bed = 1.82 / CELL_METERS;
  const water = 3 / CELL_METERS, edge = 0.28, bottom = 0.13;
  const surface = wet ? water : bed + 0.003;
  const rise = bank - bed;
  const slope = Math.atan2(rise, edge - bottom);
  const length = Math.hypot(rise, edge - bottom);
  const waterWidth = wet ? 2 * (bottom + (edge - bottom) * (water - bed) / Math.max(0.001, rise)) : bottom * 2;
  const fill = wet ? 0x568f99 : 0x806c50;
  const bankColor = 0xa1b37d, earth = 0x968364;
  const strips = (along, dx, dy, width, depth, height, color) =>
    stamp(mesh, x + 0.5 + dx * along, height, y + 0.5 + dy * along, width, 0.013, depth, color, dx ? 0 : Math.PI / 2);
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
    stamp(mesh, x + 0.5 + dx * (0.5 + edge) / 2, bank, y + 0.5 + dy * (0.5 + edge) / 2,
      0.5 - edge, 0.016, 0.5 - edge, bankColor);
  }
  stamp(mesh, x + 0.5, surface, y + 0.5, waterWidth, 0.012, waterWidth, fill);
  for (const [, dx, dy] of DIRECTIONS) {
    const open = city.canals[cellKey(x + dx, y + dy)] || map.tile(x + dx, y + dy)?.type === 'lake';
    const angle = Math.atan2(-dy, dx);
    if (open) {
      strips(0.25, dx, dy, 0.505, waterWidth, surface, fill);
      for (const sign of [-1, 1]) {
        const offset = sign * (edge + bottom) / 2;
        stamp(mesh, x + 0.5 + dx * 0.25 - dy * offset, (bank + bed) / 2, y + 0.5 + dy * 0.25 + dx * offset,
          length, 0.014, 0.51, earth, angle - Math.PI / 2, sign * slope);
      }
    } else {
      strips((0.5 + edge) / 2, dx, dy, 0.5 - edge, edge * 2, bank, bankColor);
      stamp(mesh, x + 0.5 + dx * (edge + bottom) / 2, (bank + bed) / 2, y + 0.5 + dy * (edge + bottom) / 2,
        length, 0.015, edge * 2, earth, angle, slope);
    }
  }
}

function renderCorridors(map, forms, city, crossings) {
  const wet = wetCanals(city);
  for (const c of Object.values(city.canals ?? {})) renderCanal(map, forms.tracks, city, c, wet.has(cellKey(c.x, c.y)));
  for (const [mode, tiles] of [['rail', city.rails], ['metro', city.metros]]) {
    const mesh = mode === 'metro' ? forms.tunnels : forms.tracks;
    for (const { x, y } of Object.values(tiles ?? {})) {
      const h = mode === 'metro' ? 0.055 : topAt(map, x, y) + 0.075;
      const bed = mode === 'rail' ? 0x77766c : 0x655876;
      stamp(mesh, x + 0.5, h, y + 0.5, 0.37, 0.025, 0.37, bed);
      if (mode === 'rail' && groundRoad(city.roads[cellKey(x, y)])) {
        stamp(mesh, x + 0.12, h + 0.10, y + 0.19, 0.024, 0.20, 0.024, 0x555c53);
        stamp(mesh, x + 0.12, h + 0.22, y + 0.19, 0.14, 0.046, 0.05, 0xe7d9bb);
        crossings.push({ x: x + 0.12, z: y + 0.19, h: h + 0.255, key: cellKey(x, y) });
      }
      if (mode === 'metro' && [city.roads[cellKey(x, y)], ...adjacentCells({ x, y }).map(p => city.roads[cellKey(p.x, p.y)])].some(groundRoad)) {
        stamp(mesh, x + 0.19, h, y + 0.19, 0.14, 0.032, 0.14, 0xd2b778);
      }
      for (const [, dx, dy] of DIRECTIONS) {
        if (!tiles[cellKey(x + dx, y + dy)]) continue;
        const angle = dx ? 0 : Math.PI / 2;
        const px = x + 0.5 + dx * 0.25, pz = y + 0.5 + dy * 0.25;
        stamp(mesh, px, h, pz, 0.51, 0.025, 0.37, bed, angle);
        stamp(mesh, px, h + 0.019, pz, 0.065, 0.018, 0.37, 0x524e47, angle);
        for (const side of [-0.13,-0.045,0.045,0.13]) stamp(mesh, px + dy * side, h + 0.032, pz + dx * side, 0.51, 0.018, 0.014, 0xc7c9c1, angle);
      }
    }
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
  const verticalScale = lot.type === 'commercial' ? 0.46 : lot.type === 'school' ? 0.68 : 1;
  function put(mesh, offsetX, offsetY, high, wide, tall, deep, tint) {
    stamp(mesh, x + offsetX * dy + offsetY * dx, base + high * verticalScale, y - offsetX * dx + offsetY * dy, wide, tall * verticalScale, deep, tint, angle);
  }
  const body = forms.box, roof = forms.roof, trim = forms.sign;
  const stone = 0xe0d5b4, dark = 0x4a5651, glass = 0x8aa9a3, light = 0xf5e8c9;
  put(forms.shadow, 0.16, -0.12, 0.016, width - 0.09, 0.014, depth - 0.13, 0x344936);
  const slab = lot.type === 'residential' ? 0.024 : 0.14;
  put(body, 0, 0, 0.008 + slab / 2, width - 0.19, slab, depth - 0.19, stone);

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
    // 两户共墙的两层住宅。车道宽约 3.2 米，住宅檐口高约 6.5 米。
    put(body, 0, -0.08, 0.218, 1.26, 0.38, 0.94, paint);
    const variant = Math.floor(sample(lot.x, lot.y, 11) * 3);
    if (variant === 1) {
      put(forms.hip, 0, -0.08, 0.405, 1.39, 0.22, 1.08, tile);
      put(body, 0, 0.49, 0.135, 0.98, 0.042, 0.23, stone);
      put(forms.hip, 0, 0.49, 0.25, 1.05, 0.085, 0.32, tile);
      for (const post of [-0.44, 0.44]) put(trim, post, 0.58, 0.19, 0.027, 0.13, 0.027, light);
    } else if (variant === 2) {
      put(body, 0, -0.08, 0.417, 1.32, 0.04, 1.00, light);
      put(body, 0, -0.08, 0.44, 1.23, 0.012, 0.89, 0x81897c);
      put(body, 0.25, -0.21, 0.51, 0.48, 0.15, 0.46, paint);
      put(forms.hip, 0.25, -0.21, 0.585, 0.55, 0.10, 0.53, tile);
      for (const side of [-1, 1]) put(trim, side * 0.64, -0.08, 0.47, 0.04, 0.085, 0.98, light);
      put(trim, 0, 0.40, 0.47, 1.3, 0.085, 0.035, light);
    }
    for (const unit of [-0.315, 0.315]) {
      if (!variant) put(roof, unit, -0.08, 0.402, 0.67, 0.185, 1.01, tile);
      for (const level of [0.135, 0.30]) put(trim, unit, -0.558, level, 0.20, 0.084, 0.026, glass);
      put(trim, unit - 0.11, 0.399, 0.105, 0.08, 0.145, 0.024, 0x5c715e);
      put(trim, unit - 0.11, 0.427, 0.191, 0.15, 0.022, 0.10, tile);
      put(body, unit - 0.11, 0.66, 0.034, 0.095, 0.012, 0.52, 0xc6bea3);
      for (const [offset, high] of [[0.13, 0.132], [-0.11, 0.30], [0.13, 0.30]]) {
        put(trim, unit + offset, 0.398, high, 0.11, 0.088, 0.025, light);
        put(trim, unit + offset, 0.413, high, 0.085, 0.066, 0.012, glass);
      }
    }
    put(body, -0.39, -0.30, variant === 2 ? 0.49 : 0.54, 0.066, 0.16, 0.074, 0xa16856);
    const gate = ((lot.entrance.x + 0.5 - x) * dy - (lot.entrance.y + 0.5 - y) * dx);
    const left = Math.min(gate, -0.425), right = Math.max(gate, 0.205);
    put(body, (left + right) / 2, 0.85, 0.035, right - left + 0.10, 0.016, 0.10, 0xc6bea3);
    put(body, gate, 0.918, 0.035, 0.10, 0.016, 0.18, 0xc6bea3);
    put(trim, 0, -0.77, 0.078, 1.25, 0.09, 0.10, 0x6f8556);
    for (const side of [-1, 1]) for (const high of [0.14, 0.30]) {
      put(trim, side * 0.637, -0.15, high, 0.022, 0.094, 0.15, light);
      put(trim, side * 0.65, -0.15, high, 0.012, 0.071, 0.12, glass);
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
    for (const side of [-1, 1]) {
      for (const bay of [-0.32, 0.12, 0.48]) {
        put(trim, side * 0.774, bay, 0.51, 0.042, 0.36, 0.24, light);
        put(trim, side * 0.798, bay, 0.51, 0.016, 0.27, 0.18, glass);
      }
    }
    for (const vent of [-0.52, -0.36]) put(trim, vent, -0.32, 1.13, 0.105, 0.026, 0.19, dark);
    for (let stripe = 0; stripe < 9; stripe++) {
      put(trim, (stripe - 4) * 0.15, 0.81, 0.52, 0.15, 0.08, 0.24, stripe % 2 ? light : 0xa65e49);
    }
  } else if (lot.type === 'industrial') {
    put(body, -0.13, -0.12, 0.58, 2.28, 0.89, 1.83, 0xd6b793);
    put(roof, -0.13, -0.12, 1.02, 2.46, 0.39, 1.99, 0x667774);
    for (const monitor of [-0.46, 0.24]) {
      put(body, -0.13, monitor, 1.36, 0.40, 0.13, 0.37, 0x9db2a6);
      put(trim, -0.13, monitor, 1.436, 0.47, 0.036, 0.43, 0x536a63);
    }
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
    for (const side of [-1, 1]) for (const bay of [-0.68, -0.22, 0.25, 0.58]) {
      put(trim, side > 0 ? 1.02 : -1.28, bay, 0.76, 0.035, 0.21, 0.26, glass);
    }
    put(body, -1.295, -0.11, 0.49, 0.07, 0.26, 0.66, 0x9e876e);
  } else if (lot.type === 'wind') {
    put(forms.round, 0, 0, 0.22, 0.62, 0.16, 0.62, stone);
    put(forms.taper, 0, 0, 1.25, 0.20, 2.13, 0.20, light);
    put(body, -0.57, 0.43, 0.25, 0.40, 0.22, 0.31, 0x789186);
    for (const rib of [-0.11, -0.04, 0.04, 0.11]) put(trim, -0.57 + rib, 0.43, 0.385, 0.025, 0.06, 0.33, dark);
    put(body, 0, 0, 2.32, 0.27, 0.25, 0.44, 0xc2d9d3);
    if (!building.id) renderWindRotor(map, body, lot, 0);
  } else if (lot.type === 'hydro') {
    put(body, 0, -0.55, 0.49, 2.58, 0.74, 0.55, 0x99aaa5);
    for (const offset of [-0.85, 0, 0.85]) {
      put(body, offset, -0.55, 0.70, 0.14, 0.93, 0.65, stone);
      put(trim, offset + 0.25, -0.51, 0.71, 0.25, 0.30, 0.06, 0x377989);
    }
    put(body, 0.12, 0.29, 0.41, 1.81, 0.55, 0.84, 0xc0d0b9);
    put(forms.hip, 0.12, 0.29, 0.69, 1.95, 0.22, 0.94, 0x45746f);
    for (const gate of [-0.55, 0.30]) {
      put(body, gate, -0.84, 0.46, 0.56, 0.57, 0.12, 0x496e70);
      for (const rib of [-0.18, 0, 0.18]) put(trim, gate + rib, -0.915, 0.46, 0.025, 0.56, 0.04, dark);
      put(trim, gate, -0.52, 1.04, 0.045, 0.43, 0.045, 0xa58957);
    }
    put(trim, 0, -0.54, 1.16, 2.45, 0.07, 0.18, 0x9e855d);
    for (const bay of [-0.53, -0.15, 0.23, 0.61]) put(trim, bay, 0.72, 0.46, 0.29, 0.24, 0.04, glass);
  } else if (lot.type === 'refinery') {
    for (const offset of [-0.80, 0.02]) {
      put(forms.round, offset, 0.14, 0.48, 0.72, 0.66, 0.72, 0xbfc8c2);
      put(forms.round, offset, 0.14, 0.80, 0.74, 0.09, 0.74, 0x758e87);
    }
    for (const [offset, high] of [[0.54, 1.45], [0.96, 1.87]]) {
      put(forms.round, offset, -0.28, high / 2 + 0.12, 0.22, high, 0.22, 0xaf8a68);
      for (const ratio of [0.37, 0.68, 0.93]) put(forms.round, offset, -0.28, high * ratio, 0.36, 0.07, 0.36, dark);
    }
    for (const offset of [-0.80, 0.02]) {
      put(forms.taper, offset, 0.14, 0.88, 0.73, 0.10, 0.73, 0xb2bcaf);
      put(trim, offset, 0.64, 0.40, 0.065, 0.50, 0.065, 0xbc994f);
    }
    for (const support of [-1.03, -0.2, 0.68]) put(trim, support, 0.70, 0.28, 0.07, 0.32, 0.17, dark);
    for (const run of [0.64, 0.77]) put(trim, -0.09, run, 0.49, 2.36, 0.07, 0.07, 0xd5ae61);
    put(trim, 1.03, 0.21, 0.49, 0.07, 0.07, 0.92, 0xd5ae61);
  } else if (lot.type === 'thermal') {
    put(body, -0.2, 0.19, 0.51, 2.04, 0.80, 1.08, 0xab8776);
    put(body, -0.2, 0.19, 0.93, 2.13, 0.11, 1.19, dark);
    for (const offset of [-0.78, 0.46]) {
      put(forms.round, offset, -0.47, 1.15, 0.30, 2.10, 0.30, 0x9a6d5f);
      put(forms.round, offset, -0.47, 1.82, 0.31, 0.24, 0.31, light);
      put(forms.round, offset, -0.47, 2.21, 0.34, 0.09, 0.34, dark);
    }
    for (const bay of [-0.71, -0.24, 0.23]) put(trim, bay, 0.747, 0.65, 0.34, 0.22, 0.035, glass);
    put(forms.round, 1.03, 0.10, 0.38, 0.48, 0.46, 0.48, 0xb8b2a0);
    put(trim, 0.91, 0.55, 0.24, 0.46, 0.10, 0.09, 0x8f9a91);
  } else if (lot.type === 'machine') {
    put(body, -0.28, -0.18, 0.46, 1.96, 0.64, 1.16, 0x8aa39b);
    for (const bay of [-0.94, -0.28, 0.38]) {
      put(forms.saw, bay, -0.18, 0.78, 0.66, 0.32, 1.23, 0x496d71);
      put(trim, bay + 0.333, -0.18, 0.99, 0.022, 0.13, 1.10, 0xa8c2bb);
      put(trim, bay, 0.417, 0.46, 0.47, 0.42, 0.035, dark);
    }
    // 门式吊架横跨露天堆场，给车间留出装卸面。
    for (const end of [-0.56, 0.52]) {
      for (const foot of [0.84, 1.26]) put(trim, foot, end, 0.63, 0.065, 0.98, 0.08, 0xd3a657);
      put(trim, 1.05, end, 1.14, 0.54, 0.11, 0.13, 0xd3a657);
    }
    put(trim, 1.05, 0, 1.14, 0.10, 0.105, 1.19, 0xe0b564);
    for (const steel of [0.91, 1.08, 1.25]) put(body, steel, -0.15, 0.21, 0.11, 0.11, 0.62, 0x596a67);
  } else if (lot.type === 'food') {
    put(body, 0.26, 0.08, 0.40, 1.02, 0.52, 1.23, 0xe2d7aa);
    put(forms.hip, 0.26, 0.08, 0.66, 1.11, 0.20, 1.32, 0x94735b);
    for (const silo of [-0.48, 0.12]) {
      put(forms.round, -0.60, silo, 0.57, 0.48, 0.86, 0.48, 0xd4c7a1);
      put(forms.taper, -0.60, silo, 1.05, 0.51, 0.11, 0.51, 0xafa789);
      for (const band of [0.39, 0.73]) put(forms.round, -0.60, silo, band, 0.49, 0.025, 0.49, 0x999982);
    }
    put(trim, -0.29, -0.48, 0.94, 0.68, 0.08, 0.11, 0x9a9077);
    put(trim, 0.27, 0.713, 0.37, 0.45, 0.39, 0.035, 0x5f786f);
    put(body, 0.27, 0.79, 0.19, 0.73, 0.10, 0.25, stone);
    put(trim, 0.27, 0.78, 0.61, 0.72, 0.04, 0.24, 0x799284);
  } else if (lot.type === 'pump') {
    put(body, 0.28, 0.19, 0.42, 0.79, 0.62, 0.75, 0xbacfbc);
    put(roof, 0.28, 0.19, 0.725, 0.91, 0.36, 0.87, 0x39747b);
    put(forms.round, -0.47, -0.19, 0.49, 0.56, 0.68, 0.56, 0x6c9b9b);
    put(forms.round, -0.47, -0.19, 0.85, 0.62, 0.05, 0.62, 0xb7d0c1);
    put(trim, 0.28, 0.58, 0.34, 0.23, 0.44, 0.05, 0x41666a);
    const inlet = lot.intake ? (lot.intake.x + 0.5 - x) * dy - (lot.intake.y + 0.5 - y) * dx : -0.5;
    put(trim, (inlet - 0.47) / 2, -0.51, 0.28, Math.abs(inlet + 0.47) + 0.15, 0.16, 0.16, 0x387780);
    put(trim, inlet, -0.85, 0.28, 0.16, 0.16, 0.82, 0x387780);
    put(trim, inlet, -1.25, 0.16, 0.17, 0.36, 0.19, 0x397981);
    for (const bay of [-0.03, 0.22, 0.45]) put(trim, 0.684, bay, 0.48, 0.035, 0.19, 0.13, glass);
    put(trim, 0.28, 0.74, 0.13, 0.44, 0.06, 0.45, 0xc6c3a9);
  } else if (lot.type === 'school') {
    put(body, 0, -0.17, 0.55, 2.46, 0.88, 1.11, 0xe7cd9d);
    put(forms.hip, 0, -0.17, 0.98, 2.59, 0.34, 1.29, 0xa36559);
    put(body, 0, 0.50, 0.27, 0.65, 0.23, 0.46, stone);
    put(trim, 0, 0.394, 0.4, 0.42, 0.28, 0.08, 0x597168);
    for (const side of [-0.736, 0.397]) {
      for (const offset of [-0.92, -0.51, 0.51, 0.92]) {
        for (const level of [0.38, 0.76]) put(trim, offset, side, level, 0.25, 0.19, 0.05, glass);
      }
      put(trim, 0, side, 0.57, 2.45, 0.04, 0.06, light);
    }
    put(trim, 0.82, 0.67, 0.49, 0.045, 0.7, 0.045, dark);
    put(trim, 0.95, 0.67, 0.79, 0.24, 0.14, 0.035, 0xad694c);
    // 校门钟楼和操场留在建筑轮廓内，旋转时一起朝向道路。
    put(body, -0.83, 0.28, 1.08, 0.48, 0.85, 0.49, 0xe8d9b1);
    put(forms.hip, -0.83, 0.28, 1.51, 0.58, 0.25, 0.61, 0x816158);
    put(trim, -0.83, 0.537, 1.32, 0.28, 0.27, 0.025, light);
    put(trim, -0.83, 0.555, 1.36, 0.022, 0.10, 0.015, dark);
    put(trim, -0.785, 0.555, 1.31, 0.095, 0.022, 0.015, dark);
    put(body, -0.84, 0.64, 0.158, 0.85, 0.02, 0.42, 0xb57b61);
    for (const lane of [-0.15, 0, 0.15]) put(trim, -0.84, 0.64 + lane, 0.176, 0.74, 0.012, 0.016, light);
    for (const end of [-1.20, -0.48]) put(trim, end, 0.64, 0.176, 0.016, 0.012, 0.32, light);
    put(trim, -1.24, 0.64, 0.37, 0.027, 0.40, 0.027, dark);
    put(trim, -1.23, 0.64, 0.55, 0.034, 0.13, 0.22, light);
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
    for (const column of [-0.32, 0.32]) put(trim, 0.48 + column, 0.75, 0.415, 0.047, 0.54, 0.047, stone);
    for (const bay of [-0.59, -0.24, 0.12]) put(trim, 1.151, bay, 0.55, 0.036, 0.28, 0.18, glass);
    put(body, 0.48, 0.63, 0.17, 0.65, 0.04, 0.55, 0x969b95);
  } else if (lot.type === 'treatment') {
    put(body, 0, -0.13, 0.34, 1.65, 0.35, 1.30, 0xb9c1ac);
    for (const offset of [-0.46, 0.46]) {
      put(forms.round, offset, -0.26, 0.61, 0.67, 0.57, 0.67, 0x829d96);
      put(forms.round, offset, -0.26, 0.90, 0.72, 0.055, 0.72, 0xceccb2);
      put(forms.round, offset, -0.26, 0.936, 0.55, 0.035, 0.55, 0x63988e);
    }
    for (const basin of [-0.46, 0.46]) {
      put(trim, basin, -0.26, 0.98, 0.70, 0.035, 0.067, dark);
      put(forms.round, basin, -0.26, 1.02, 0.11, 0.075, 0.11, 0x97a595);
    }
    put(body, 0, 0.51, 0.31, 0.77, 0.31, 0.37, 0xc8ceb7);
    put(trim, 0, 0.51, 0.48, 0.84, 0.045, 0.43, 0x66837b);
    put(trim, 0.17, 0.705, 0.31, 0.17, 0.26, 0.03, dark);
  }
  if (lot.entrance) {
    const { x: doorX, y: doorY } = lot.entrance;
    const entranceHeight = topAt(map, doorX, doorY) + 0.031;
    stamp(forms.sign, doorX + 0.5 + dx * 0.36, entranceHeight, doorY + 0.5 + dy * 0.36,
      dx ? 0.15 : 0.32, 0.034, dy ? 0.15 : 0.32, 0xffdf9b);
  }
}

function renderWindRotor(map, mesh, lot, phase) {
  const [, dx, dz] = DIRECTIONS.find(([name]) => name === lot.direction);
  const yaw = Math.atan2(dx, dz);
  const x = lot.x + lot.width / 2 + dx * 0.26;
  const z = lot.y + lot.height / 2 + dz * 0.26;
  const h = topAt(map, lot.x, lot.y) + 2.32;
  stamp(mesh, x, h, z, 0.15, 0.15, 0.14, 0xdbe3d7, yaw);
  for (let index = 0; index < 3; index++) {
    const roll = phase + index * Math.PI * 2 / 3;
    for (const [distance, wide, length] of [[0.30, 0.11, 0.53], [0.79, 0.059, 0.52]]) {
      const offset = -Math.sin(roll) * distance;
      stamp(mesh, x + offset * dz, h + Math.cos(roll) * distance, z - offset * dx,
        wide, length, 0.045, 0xf1eddb, yaw, roll);
    }
  }
}

function createStreetMeshes(preview = false) {
  const cells = preview ? 1 : MAP_SIZE * MAP_SIZE;
  const material = new THREE.MeshLambertMaterial({ transparent: preview, opacity: preview ? 0.48 : 1, depthWrite: !preview });
  return {
    pole: expandableInstances(preview ? 12 : 256, material, DISC),
    crown: createInstances(DOME, cells * 3, material),
    cone: expandableInstances(preview ? 4 : 128, material, PINE),
    panel: expandableInstances(preview ? 10 : 128, material),
  };
}

function renderStreetItem(map, meshes, item) {
  const x = item.x + 0.5, z = item.y + 0.5, h = topAt(map, item.x, item.y);
  if (item.type === 'tree') {
    stamp(meshes.pole, x, h + 0.28, z, 0.14, 0.56, 0.14, 0x78553a);
    if (item.species === 'pine') {
      stamp(meshes.cone, x, h + 0.70, z, 0.68, 0.81, 0.68, 0x376449);
      stamp(meshes.cone, x, h + 0.92, z, 0.53, 0.67, 0.53, 0x487454, 0.31);
      stamp(meshes.cone, x - 0.02, h + 1.12, z, 0.34, 0.49, 0.34, 0x5e8663, 0.12);
    } else {
      const flower = item.species === 'blossom';
      for (const side of [-1, 1]) stamp(meshes.pole, x + side * 0.083, h + 0.47, z, 0.065, 0.40, 0.065,
        flower ? 0x785849 : 0x77694c, 0, -side * 0.46);
      stamp(meshes.crown, x - 0.17, h + 0.65, z, 0.69, flower ? 0.47 : 0.63, 0.68, flower ? 0xe5a3b3 : 0x678b48);
      stamp(meshes.crown, x + 0.18, h + 0.66, z + 0.08, 0.57, flower ? 0.44 : 0.56, 0.58, flower ? 0xf2bcc0 : 0x779b54);
      stamp(meshes.crown, x, h + (flower ? 0.83 : 0.90), z - 0.06, 0.60, flower ? 0.46 : 0.64, 0.58, flower ? 0xf2cdca : 0x83a461);
    }
    return;
  }
  const [, dx, dz] = DIRECTIONS.find(([name]) => name === item.direction);
  const angle = Math.atan2(dx, dz);
  if (item.type === 'billboard') {
    for (const side of [-0.32, 0.32]) stamp(meshes.pole, x + side * dz, h + 0.40, z - side * dx, 0.073, 0.8, 0.073, 0x735b45);
    stamp(meshes.panel, x, h + 0.83, z, 0.98, 0.27, 0.055, 0x415851, angle);
    stamp(meshes.panel, x, h + 0.977, z, 1.0, 0.025, 0.10, 0x867357, angle);
    stamp(meshes.panel, x - dx * 0.06, h + 0.58, z - dz * 0.06, 0.81, 0.035, 0.16, 0x897d65, angle);
    return;
  }
  stamp(meshes.pole, x, h + 0.09, z, 0.86, 0.18, 0.86, 0x9b9685);
  stamp(meshes.pole, x, h + 0.85, z, 0.46, 1.38, 0.46, 0xf2e6cb);
  stamp(meshes.pole, x, h + 0.96, z, 0.472, 0.37, 0.472, 0xab5141);
  stamp(meshes.pole, x, h + 1.56, z, 0.64, 0.12, 0.64, 0x405951);
  stamp(meshes.pole, x, h + 1.73, z, 0.36, 0.28, 0.36, 0xffdc84);
  for (const sx of [-0.12, 0.12]) for (const sz of [-0.12, 0.12]) {
    stamp(meshes.panel, x + sx, h + 1.73, z + sz, 0.026, 0.27, 0.026, 0x415652);
  }
  stamp(meshes.cone, x, h + 1.97, z, 0.44, 0.32, 0.44, 0xa95243);
  stamp(meshes.panel, x + dx * 0.39, h + 0.48, z + dz * 0.39, 0.98, 0.27, 0.055, 0x455950, angle);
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
    for (const cell of pipeServiceCells(city, pipe)) {
      const key = cellKey(cell.x, cell.y);
      if (coverage.has(key)) continue;
      coverage.add(key);
      stamp(forms.coverage, cell.x + 0.5, 0.027, cell.y + 0.5, 0.94, 0.016, 0.94, sewageReport ? district.warning ? 0xd87b58 : 0x6ca68e : 0x41aab4);
    }
  }
  for (const lot of city.buildings) {
    if (!lot.entrance || lot.plant) continue;
    const { x, y } = lot.entrance;
    const connection = Boolean(getWaterConnection(city, lot.entrance)?.capacity);
    const sewagePoint = sewageReport?.points.find(point => point.buildingId === lot.id);
    if (sewageReport && !sewagePoint && lot.type !== 'treatment') continue;
    stamp(forms.pipe, x + 0.5, 0.125, y + 0.5, 0.30, 0.07, 0.30, sewagePoint?.warningStep != null ? 0xe99c76 : connection ? 0xf0f5be : 0xd08e82);
  }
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

function markCells(map, mesh, cells, bad, color, underground, city) {
  const points = mesh.geometry.attributes.position;
  const colors = mesh.geometry.attributes.color;
  let index = 0;
  for (const { x, y, deck } of cells) {
    if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE || index + 6 > points.count) continue;
    const tile = map.tile(x, y);
    const bridgeTop = city && deck ? elevation(deckHeight(city, { x, y })) + 0.04 : null;
    const corners = [[x, y], [x, y + 1], [x + 1, y + 1], [x, y], [x + 1, y + 1], [x + 1, y]];
    const tint = new THREE.Color(bad.has(cellKey(x, y)) ? 0xeb6d54 : color);
    for (const [cx, cy] of corners) {
      const h = bridgeTop ?? (underground ? 0.062 : tile.type === 'land' ? elevation(map.corner(cx, cy)) : tile.height / CELL_METERS);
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
  const streets = createStreetMeshes();
  const rotors = expandableInstances(128);
  let windmills = [], connectedRoads;
  let signals = [], crossings = [], lampStep = -1;
  const lamps = expandableInstances(128, new THREE.MeshBasicMaterial());
  const ghostStreet = createStreetMeshes(true);
  const signs = createSigns();
  const previewSigns = createSigns();
  const ghostMaterial = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.42, depthWrite: false });
  const roadGhost = { pavement: expandableInstances(128, ghostMaterial), paint: expandableInstances(128, ghostMaterial) };
  ground.add(roadGhost.pavement, roadGhost.paint);
  let shownRoadPlan;
  const ghosts = Object.fromEntries(['box', 'roof', 'hip', 'saw', 'taper', 'round', 'canopy', 'top', 'sign', 'shadow'].map(name =>
    [name, createInstances(forms[name].geometry, 64, ghostMaterial)]));
  ground.add(lamps, rotors, ...Object.values(streets), signs.group, previewSigns.group, ...Object.values(ghostStreet), ...Object.values(ghosts));
  let draftSign = null;
  let landmark;
  let streetLayout;
  const highlight = createHighlight();
  const selection = createHighlight();
  selection.renderOrder = 2;
  let routeBelow = false;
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
    landmark: document.getElementById('map-landmark'),
    entry: document.getElementById('map-entry'),
    address: document.getElementById('map-address'),
  };
  const compass = document.querySelector('#north svg');
  const context = minimap.getContext('2d');
  let minimapTerrain;
  const minimapBase = document.createElement('canvas');
  minimapBase.width = minimap.width;
  minimapBase.height = minimap.height;
  let minimapNeedsPaint = true;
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
  let fullView = false;
  let tier = 'district';
  let changed = true;
  let viewportChanged = true;
  const vehiclePoints = new Map();
  const lastVehiclePoints = new Map();
  let vehiclesMoving = false;
  const projectPoint = new THREE.Vector3();
  const center = new THREE.Vector3(map.center.x, 0.25, map.center.y);
  const renderTarget = new THREE.Vector3();
  let previousView = null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const waterFrustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  let waterInView = false;

  function resize() {
    const { clientWidth, clientHeight } = viewport;
    const ratio = Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(5_500_000 / Math.max(1, clientWidth * clientHeight))));
    if (bounds.width !== clientWidth || bounds.height !== clientHeight || ratio !== renderer.getPixelRatio()) {
      bounds = { width: Math.max(1, clientWidth), height: Math.max(1, clientHeight) };
      renderer.setPixelRatio(ratio);
      renderer.setSize(bounds.width, bounds.height, false);
    }
    updateCamera();
  }

  function fullMapWidth() {
    const span = MAP_SIZE * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
    // 62 和 68 分别是相机相对地面的高度和水平距离。
    const projectedHeight = span * 62 / Math.hypot(62, 68) + 8;
    return Math.max(span * 1.08, projectedHeight * bounds.width / bounds.height / 0.84);
  }

  function updateCamera() {
    const aspect = bounds.width / bounds.height;
    if (fullView) {
      width = fullMapWidth();
      center.set(MAP_SIZE / 2, 0.25, MAP_SIZE / 2);
    } else width = Math.min(width, fullMapWidth());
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
    if (terrain) terrain.grid.material.opacity = clamp((bounds.width / width - 6) / 120, 0.025, 0.16);
    signs.group.visible = tier !== 'overview';
    compass.style.transform = `rotate(${angle * 180 / Math.PI}deg)`;
    changed = viewportChanged = true;
  }

  function getAnchor(clientX, clientY, hitMap) {
    const rect = viewport.getBoundingClientRect();
    ndc.set((clientX - rect.left) / bounds.width * 2 - 1, 1 - (clientY - rect.top) / bounds.height * 2);
    ray.setFromCamera(ndc, camera);
    if (hitMap) {
      const surface = underground ? terrain.underground : terrain.surface;
      const hit = underground ? ray.intersectObject(surface, false)[0] : ray.intersectObjects([surface, ...terrain.waterGroup.children], false)[0];
      if (hit) return hit.point;
      return null;
    }
    return ray.ray.intersectPlane(plane, pointOnPlane);
  }

  function pan(dx, dy) {
    fullView = false;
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
    const maxWidth = fullMapWidth();
    const next = clamp(width * factor, 3, maxWidth);
    fullView = next >= maxWidth;
    if (fullView) {
      updateCamera();
      return;
    }
    const anchored = Number.isFinite(clientX) && Number.isFinite(clientY);
    const first = anchored ? getAnchor(clientX, clientY, true) : null;
    width = next;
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
    previousView = { x: center.x, y: center.z, angle, width, fullView };
    fullView = false;
    center.x = x + 0.5;
    center.z = y + 0.5;
    width = scale;
    updateCamera();
  }

  function reset() {
    const view = previousView;
    previousView = null;
    fullView = view?.fullView ?? false;
    center.x = view?.x ?? map.center.x;
    center.z = view?.y ?? map.center.y;
    angle = view?.angle ?? START_ANGLE;
    width = view?.width ?? (map.opening ? ROOT_SCALE : 63);
    updateCamera();
  }

  function paintCityMinimap(s) {
    const ctx = minimapBase.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(minimapTerrain, 0, 0, minimapBase.width, minimapBase.height);
    if (!city) return;
    function drawCells(cells, color) {
      ctx.fillStyle = color;
      for (const { x, y } of cells) ctx.fillRect(x * s, y * s, s, s);
    }
    if (underground) {
      ctx.fillStyle = '#25393ac2';
      ctx.fillRect(0, 0, minimapBase.width, minimapBase.height);
      drawCells(Object.values(city.pipes), '#70cbd1');
      drawCells(Object.values(city.metros ?? {}), '#d29cda');
    } else {
      for (const zone of city.zones) {
        drawCells(zone.cells ?? [], new THREE.Color(LOT_COLOR[zone.type]).getStyle());
      }
      for (const building of city.buildings) {
        ctx.fillStyle = new THREE.Color(LOT_COLOR[building.type] ?? 0xdec28d).getStyle();
        ctx.fillRect(building.x * s, building.y * s, building.width * s, building.height * s);
      }
      drawCells(Object.values(city.canals ?? {}), '#578d99');
      drawCells(Object.values(city.rails ?? {}), '#a47b56');
      drawCells(Object.values(city.roads), '#40564e');
      if (landmark) {
        ctx.fillStyle = '#ab4938';
        ctx.beginPath();
        ctx.arc((landmark.x + 0.5) * s, (landmark.y + 0.5) * s, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff3cf';
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#f7d38d';
    ctx.fillRect((map.entry.x - 0.5) * s, (map.entry.y - 0.5) * s, s * 2, s * 2);
  }

  function drawMinimap() {
    if (!context || !minimapTerrain) return;
    const s = minimap.width / MAP_SIZE;
    if (minimapNeedsPaint) {
      paintCityMinimap(s);
      minimapNeedsPaint = false;
    }
    context.drawImage(minimapBase, 0, 0);
    context.save();
    context.translate(center.x * s, center.z * s);
    context.rotate(-angle);
    context.strokeStyle = '#fff2d5';
    context.lineWidth = 1.8;
    const w = (width / 2) * s;
    const h = camera.top * Math.hypot(62, 68) / 62 * s;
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
    minimapNeedsPaint = true;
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
    connectedRoads = getRoadConnections(city);
    windmills = city.buildings.filter(b => b.type === 'wind');
    if (reuseGeometry) {
      // 分帧排班会发布城市副本，后续编辑必须指向新副本的地标。
      if (landmark) landmark = city.scenery[cellKey(landmark.x, landmark.y)];
      streetLayout = city.scenery;
      return;
    }
    minimapNeedsPaint = true;
    decoration.update(city);
    const staticForms = [forms.box, forms.roof, forms.hip, forms.saw, forms.taper, forms.round, forms.canopy, forms.top, forms.sign, forms.shadow, forms.pipe, forms.coverage, forms.pavement, forms.paint, forms.tracks, forms.tunnels];
    for (const mesh of staticForms) mesh.count = 0;
    signals = [];
    lampStep = -1;
    for (const road of Object.values(city.roads)) {
      if (groundRoad(road)) renderRoad(map, forms, city, road, signals);
      if (road.span && !road.span.end) renderRoad(map, forms, city, { x: road.x, y: road.y, deck: true }, signals);
    }
    shapeCanalBeds(terrain, map, city.canals);
    crossings = [];
    renderCorridors(map, forms, city, crossings);
    for (const zone of city.zones) {
      if (!zone.buildingId) renderLot(map, forms, zone, null);
    }
    for (const building of city.buildings) renderLot(map, forms, building, building);
    if (streetLayout !== city.scenery) {
      streetLayout = city.scenery;
      landmark = null;
      for (const mesh of Object.values(streets)) mesh.count = 0;
      for (const item of Object.values(city.scenery)) {
        renderStreetItem(map, streets, item);
        if (item.type === 'landmark') landmark = item;
      }
      upload(Object.values(streets));
    }
    updateSigns();
    const transit = getTransitOverview(city);
    const stationModes = new Map();
    for (const line of transit.lines) for (const id of [...line.stopIds, ...(line.pendingStopIds ?? [])]) {
      if (!stationModes.has(id)) stationModes.set(id, new Set());
      stationModes.get(id).add(line.mode ?? 'bus');
    }
    for (const station of transit.stations) {
      const { x, y } = station;
      const modes = stationModes.get(station.id);
      if (!modes) continue;
      const base = topAt(map, x, y);
      if (modes.has('metro') || modes.has('rail')) {
        const color = modes.has('metro') ? 0x866c9b : 0x99734d;
        const entry = station.entrance ?? station;
        const dx = entry.x - x, dy = entry.y - y;
        const entryX = entry.x + (dx || dy ? 0.5 - dx * 0.36 : 0.20);
        const entryY = entry.y + (dx || dy ? 0.5 - dy * 0.36 : 0.70);
        const entryH = topAt(map, entry.x, entry.y);
        stamp(forms.sign, entryX, entryH + 0.16, entryY, 0.19, 0.22, 0.34, 0xc7bd9f);
        stamp(forms.sign, entryX, entryH + 0.285, entryY, 0.24, 0.035, 0.40, color);
        for (const mode of modes) {
          if (mode === 'bus') continue;
          const tracks = mode === 'metro' ? city.metros : city.rails;
          const alongX = Boolean(tracks[cellKey(x + 1, y)] || tracks[cellKey(x - 1, y)]);
          const side = alongX ? dy || -1 : dx || -1;
          const platform = mode === 'metro' ? forms.tunnels : forms.tracks;
          const h = mode === 'metro' ? 0.13 : base + 0.14;
          stamp(platform, x + 0.5 + (alongX ? 0 : side * 0.28), h, y + 0.5 + (alongX ? side * 0.28 : 0),
            alongX ? 0.74 : 0.18, 0.09, alongX ? 0.18 : 0.74, mode === 'metro' ? 0xbca6bd : 0xc9b995);
        }
      }
      if (!modes.has('bus')) continue;
      stamp(forms.sign, x + 0.18, base + 0.27, y + 0.18, 0.055, 0.50, 0.055, 0x354e68);
      stamp(forms.sign, x + 0.18, base + 0.48, y + 0.18, 0.175, 0.13, 0.060, 0x6996ae);
      stamp(forms.sign, x + 0.18, base + 0.49, y + 0.144, 0.12, 0.043, 0.012, 0xe2e9d7);
    }
    renderPipes(map, forms, city, showSewage ? getUtilityOverview(city) : null);
    upload(staticForms);
    changed = viewportChanged = true;
  }

  function updateSigns() {
    const keep = new Set();
    function place(key, item) {
      const plaque = draftSign?.key === key ? draftSign.plaque : item.plaque;
      if (!plaque?.text) return;
      keep.add(key);
      const anchor = ['residential', 'commercial'].includes(item.type) ? item : item.entrance ?? item;
      signs.place(key, item, plaque, topAt(map, anchor.x, anchor.y));
    }
    for (const item of city.buildings) place(item.id, item);
    for (const [key, item] of Object.entries(city.scenery ?? {})) place(key, item);
    signs.prune(keep);
    changed = true;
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
    if (below !== underground) minimapNeedsPaint = viewportChanged = true;
    underground = below;
    showGrid = grid;
    terrain.surface.visible = terrain.cliffs.visible = decoration.group.visible = ground.visible = !below;
    terrain.waterGroup.visible = !below;
    terrain.underground.visible = pipes.visible = below;
    terrain.grid.visible = !below && grid;
    transitRoute.visible = transitStops.visible = below === routeBelow;
    terrain.undergroundGrid.visible = below && grid;
    scene.background.set(below ? 0x263e42 : 0xaec2aa);
    setHighlights(preview, selected, invalid);
  }

  function setHighlights(nextPreview, nextSelected, previewInvalid = false) {
    preview = nextPreview;
    selected = nextSelected;
    invalid = previewInvalid;
    if (shownRoadPlan !== preview || roadGhost.pavement.visible === underground) {
      shownRoadPlan = preview;
      roadGhost.pavement.visible = roadGhost.paint.visible = !underground;
      roadGhost.pavement.count = roadGhost.paint.count = 0;
      if (!underground && preview?.ok && ['road', 'avenue', 'bridge', 'viaduct'].includes(preview.lineKind)) {
        const roads = Object.create(city.roads);
        const staged = { mapId: city.mapId, roads };
        for (const p of preview.newCells) {
          const k = cellKey(p.x, p.y);
          roads[k] = p.span ? { ...city.roads[k], ...p, deckOnly: !p.span.end && !groundRoad(city.roads[k]) } :
            { ...city.roads[k], ...p, deckOnly: false, kind: preview.lineKind };
        }
        for (const p of preview.newCells) renderRoad(map, roadGhost, staged, { x: p.x, y: p.y, deck: p.span && !p.span.end }, []);
      }
      upload(Object.values(roadGhost));
    }
    for (const mesh of [...Object.values(ghosts), ...Object.values(ghostStreet)]) mesh.count = 0;
    if (!underground && preview?.ok && !preview.impacts) {
      const lot = preview.lots?.find(item => item.complete) ?? preview.building;
      if (lot) renderLot(map, ghosts, lot, lot);
      if (preview.scenery) renderStreetItem(map, ghostStreet, preview.scenery);
    }
    const sign = !underground && preview?.ok && preview.scenery;
    if (sign?.plaque?.text) previewSigns.place('preview', sign, sign.plaque, topAt(map, sign.x, sign.y));
    else previewSigns.prune(new Set());
    upload(Object.values(ghosts));
    upload(Object.values(ghostStreet));
    const conflicts = new Set(preview?.conflicts?.map(({ x, y }) => cellKey(x, y)));
    const cells = new Map([...(preview?.cells ?? []), ...(preview?.conflicts ?? [])].map(cell => [cellKey(cell.x, cell.y), cell]));
    const utilityCells = [preview?.building?.intake, preview?.building?.roadCell].filter(cell => cell && !conflicts.has(cellKey(cell.x, cell.y)));
    const color = invalid && conflicts.size === 0 ? 0xe77966 : underground ? 0x83e4ec : 0xf6d389;
    markCells(map, highlight, cells.values(), conflicts, color, underground);
    markCells(map, utilityMarkers, utilityCells, new Set(), 0x93ddda, underground);
    markCells(map, selection, selected?.cells ?? [], new Set(), underground ? 0xdcecf0 : 0xedc169, underground);
    changed = true;
  }

  function setTransitRoute(route, stops, affectedStops, mode) {
    routeBelow = mode === 'metro';
    transitRoute.visible = transitStops.visible = routeBelow === underground;
    markCells(map, transitRoute, route, new Set(), 0x76b9d9, routeBelow, city);
    markCells(map, transitStops, stops, new Set(affectedStops.map(p => cellKey(p.x, p.y))), 0xc9eaf1, routeBelow);
    changed = true;
  }

  function vehicleEntry(id, vehicle, kind) {
    const current = vehicle.position ?? vehicle.trip?.route?.[vehicle.trip.index];
    const parked = kind === 'car' || ['bus', 'rail', 'metro'].includes(kind) && ['dwelling', 'blocked'].includes(vehicle.status);
    if (!current || !vehicle.trip && !parked) return;
    const previous = lastVehiclePoints.get(id);
    const from = previous?.current, next = vehicle.trip?.route[vehicle.trip.index + 1];
    const moved = from && (from.x !== current.x || from.y !== current.y);
    if (moved) vehiclesMoving = true;
    const heading = moved ? Math.atan2(current.x - from.x, current.y - from.y) :
      previous?.heading ?? (next ? Math.atan2(next.x - current.x, next.y - current.y) : 0);
    vehiclePoints.set(id, { id, current, previous: from ?? current, heading, vehicle, kind });
  }

  function stepVehicles() {
    lastVehiclePoints.clear();
    for (const [id, value] of vehiclePoints) lastVehiclePoints.set(id, value);
    vehiclePoints.clear();
    vehiclesMoving = false;
    if (!city?.simulation) return;
    for (const truck of city.simulation.trucks ?? []) vehicleEntry(truck.id, truck, 'truck');
    for (const cargo of city.industry?.shipments ?? []) vehicleEntry(`cargo-${cargo.id}`, cargo, 'cargo');
    for (const hearse of city.services?.hearses ?? []) vehicleEntry(`hearse-${hearse.id}`, hearse, 'hearse');
    for (const vehicle of getTransitVehicles(city)) vehicleEntry(`bus-${vehicle.id}`, vehicle, vehicle.mode ?? 'bus');
    for (const family of city.simulation.families ?? []) {
      if (family.trip) vehicleEntry('family-' + family.id, family, family.trip.mode === 'walk' ? 'walk' : 'car');
      for (const member of family.members ?? []) {
        if (member.trip?.mode === 'walk') vehicleEntry('member-' + member.id, member, 'walk');
      }
      if (family.state === 'resident' && family.car?.position) {
        const driver = family.members.find(member => member.id === family.car.memberId && member.trip?.mode === 'car');
        vehicleEntry('car-' + family.id, driver ?? family.car, 'car');
      }
    }
    changed = true;
  }

  function clearVehicles() {
    vehiclePoints.clear();
    lastVehiclePoints.clear();
    vehiclesMoving = false;
    forms.vehicles.count = forms.subwayCars.count = 0;
    changed = true;
  }

  function renderVehicles(progress) {
    forms.vehicles.count = forms.subwayCars.count = 0;
    for (const point of vehiclePoints.values()) {
      const { id, previous, current, kind, vehicle } = point;
      const occupied = selected?.vehicleId === id;
      const mesh = kind === 'metro' ? forms.subwayCars : forms.vehicles;
      const t = Math.abs(current.x - previous.x) + Math.abs(current.y - previous.y) <= 1 ? clamp(progress, 0, 1) : 1;
      const heading = point.heading;
      const road = city.roads[cellKey(current.x, current.y)];
      const count = directionalLanes(road, current.deck);
      const offset = kind === 'walk' ? count * 0.20 + 0.036 : kind === 'rail' || kind === 'metro' ? 0.09 : kind === 'car' && !vehicle.trip ? count * 0.20 + 0.05 : 0.10 + (vehicle.trip?.lane ?? 0) * 0.20;
      const x = THREE.MathUtils.lerp(previous.x, current.x, t) + 0.5 - Math.cos(heading) * offset;
      const y = THREE.MathUtils.lerp(previous.y, current.y, t) + 0.5 + Math.sin(heading) * offset;
      const h = kind === 'metro' ? 0.065 : THREE.MathUtils.lerp(roadHeight(map, city, previous), roadHeight(map, city, current), t);
      point.drawing = { x, y, h };
      if (kind === 'rail' || kind === 'metro' || kind === 'bus') {
        const train = kind !== 'bus';
        const color = kind === 'metro' ? 0x9b82b0 : kind === 'rail' ? 0xb98048 : 0x518a9f;
        stamp(mesh, x, h + 0.14, y, train ? 0.177 : 0.154, 0.19, train ? 0.88 : 0.68, color, heading);
        const length = train ? 0.88 : 0.68;
        stamp(mesh, x, h + 0.18, y, train ? 0.18 : 0.157, 0.062, length - 0.08, 0x8eafae, heading);
        if (tier !== 'overview') {
          const fx = Math.sin(heading), fz = Math.cos(heading);
          stamp(mesh, x + fx * length * 0.49, h + 0.18, y + fz * length * 0.49,
            train ? 0.15 : 0.137, 0.071, 0.023, 0x465d61, heading);
          for (const frame of [-0.27, 0, 0.27]) stamp(mesh, x + fx * frame * length, h + 0.18, y + fz * frame * length,
            train ? 0.183 : 0.16, 0.068, 0.018, color, heading);
          stamp(mesh, x - fx * 0.08, h + 0.248, y - fz * 0.08, 0.11, 0.033, train ? 0.22 : 0.16, 0xb6c1b7, heading);
        }
        continue;
      }
      if (kind === 'walk') {
        if (tier !== 'overview') stamp(mesh, x, h + 0.105, y, 0.038, 0.115, 0.038, 0xa75d47, heading);
        continue;
      }
      const truck = ['truck','hearse','cargo'].includes(kind);
      stamp(mesh, x, h + 0.092, y, truck ? 0.153 : 0.118, 0.10, truck ? 0.47 : 0.28, 0x394847, heading);
      stamp(mesh, x, h + 0.15, y, truck ? 0.15 : 0.106, truck ? 0.14 : 0.068, truck ? 0.34 : 0.18,
        kind === 'hearse' ? 0x575360 : kind === 'cargo' ? 0x438e90 : truck ? 0xd49b55 : 0xeee3bf, heading);
      if (tier === 'near' || occupied) stamp(mesh, x + Math.sin(heading) * 0.09, h + 0.153, y + Math.cos(heading) * 0.09, 0.10, 0.05, 0.05, 0x65898f, heading);
    }
    upload([forms.vehicles, forms.subwayCars]);
  }

  function pickVehicle(clientX, clientY) {
    if (underground) return null;
    const rect = viewport.getBoundingClientRect();
    const px = clientX - rect.left, py = clientY - rect.top;
    let nearest = null;
    let minDistance = 13;
    for (const point of vehiclePoints.values()) {
      if (!point.drawing || !['truck', 'cargo', 'car'].includes(point.kind)) continue;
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
    if (terrain && viewportChanged) {
      waterFrustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      waterInView = terrain.waterGroup.children.some(mesh => waterFrustum.intersectsObject(mesh));
    }
    const animateWater = terrain && !underground && waterInView && !reducedMotion.matches;
    if (!changed && (!moving || !vehiclesMoving && !windmills.length && !animateWater)) return;
    if (animateWater) {
      for (const mesh of terrain.waterGroup.children) mesh.material.uniforms.waveTime.value = (city.step + progress) / 12;
    }
    if (city && lampStep !== city.step) {
      lampStep = city.step;
      lamps.count = 0;
      for (const lamp of signals) {
        const color = signalColor(city.step, lamp.point, lamp.axis);
        const y = color === 'green' ? -0.082 : color === 'amber' ? -0.038 : 0;
        stamp(lamps, lamp.x, lamp.h + y, lamp.z, 0.084, 0.033, 0.072,
          color === 'green' ? 0x4adba6 : color === 'amber' ? 0xffc351 : 0xf76654);
      }
      const closed = railCrossings(city);
      for (const c of crossings) stamp(lamps, c.x, c.h, c.z, 0.056, 0.032, 0.04, closed.has(c.key) ? 0xfc6551 : 0x5a625c);
      upload([lamps]);
    }
    if (windmills.length || rotors.count) {
      rotors.count = 0;
      for (const b of windmills) {
        const running = b.plant.enabled && connectedRoads.has(cellKey(b.roadCell.x, b.roadCell.y));
        renderWindRotor(map, rotors, b, (running ? (city.step + progress) * 0.09 : 0) + b.id);
      }
      upload([rotors]);
    }
    if ((changed || vehiclesMoving) && (vehiclePoints.size || forms.vehicles.count || forms.subwayCars.count)) renderVehicles(progress);
    const vehicle = vehiclePoints.get(selected?.vehicleId)?.drawing;
    fitTextAt(!underground && tier !== 'near', labels.lake, bounds, projectPoint.copy(positionAt(map, map.opening ? 47 : 30, map.opening ? 17 : 5, 0.10)), camera, 39);
    if (map.opening) fitTextAt(!underground && tier !== 'near', labels.sea, bounds, projectPoint.copy(positionAt(map, 59, 20, 0.12)), camera, 39);
    else labels.sea.hidden = true;
    if (map.opening) fitTextAt(!underground && tier !== 'near', labels.mountain, bounds, projectPoint.copy(positionAt(map, 37, 7, 0.88)), camera, 39);
    else labels.mountain.hidden = true;
    fitTextAt(!underground && tier !== 'near', labels.entry, bounds, projectPoint.copy(positionAt(map, map.entry.x, map.entry.y, 0.24)), camera, 65);
    if (landmark && !underground && tier === 'overview') {
      labels.landmark.textContent = streetName(landmark);
      fitTextAt(true, labels.landmark, bounds, projectPoint.copy(positionAt(map, landmark.x, landmark.y, 2.1)), camera);
    } else labels.landmark.hidden = true;
    if (selected?.label) {
      labels.address.textContent = selected.label;
      if (vehicle) renderTarget.set(vehicle.x, vehicle.h + 0.41, vehicle.y);
      else renderTarget.copy(positionAt(map, selected.x, selected.y, underground ? -topAt(map, selected.x, selected.y) + 0.15 : 1.1));
      fitTextAt(Boolean(vehicle || tier === 'near'), labels.address, bounds, renderTarget, camera, 30);
    } else labels.address.hidden = true;
    if (viewportChanged) drawMinimap();
    renderer.render(scene, camera);
    changed = viewportChanged = false;
  }

  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  window.addEventListener('resize', resize);
  resize();
  return {
    draw, prepareMap, prewarm, setCity, setView, setSewage, setTransitRoute, focus, reset, pan, zoom, setHighlights, stepVehicles, clearVehicles, pickVehicle,
    previewSign(key, plaque) {
      draftSign = plaque ? { key, plaque } : null;
      updateSigns();
    },
    rotate(dx) { angle += dx * 0.009; updateCamera(); },
    north() { angle = 0; updateCamera(); },
    fit() {
      if (!fullView) previousView = { x: center.x, y: center.z, angle, width, fullView };
      fullView = true;
      updateCamera();
    },
    get width() { return width; },
    get pixelsPerMeter() { return bounds.width / (width * CELL_METERS); },
    get tier() { return tier; },
    cellAt(clientX, clientY) {
      const point = getAnchor(clientX, clientY, true);
      if (!point) return null;
      const x = Math.floor(point.x), y = Math.floor(point.z);
      return x >= 0 && x < MAP_SIZE && y >= 0 && y < MAP_SIZE ? { x, y } : null;
    },
  };
}
