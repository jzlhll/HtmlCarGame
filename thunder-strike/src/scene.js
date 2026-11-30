import * as THREE from 'three';
import { prepareAssets, runBatches } from './assets.js';
import { ENEMIES, GAME, PAYLOADS, PLAYER, RESOURCE_SPEC, SECTORS } from './config.js';
import { clamp, mix, randomSource, shotAngle, shotPosition, ticks } from './route.js';

const halfWidth = GAME.width / 2;
const halfHeight = GAME.height / 2;
const visualTypes = Object.keys(ENEMIES);
const bulletColors = [0xff9168, 0xffbf70, 0xff758d, 0xff6549].map(hex => new THREE.Color(hex));
const glowColors = [0xffa968, 0x79eaff, 0xff7452].map(hex => new THREE.Color(hex));
const white = new THREE.Color(0xffffff);
const nested = new THREE.Object3D();

function geometry({ xyz, rgb }) {
  const buffer = new THREE.BufferGeometry();
  buffer.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  buffer.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  buffer.computeBoundingSphere();
  return buffer;
}

function batch(scene, shape, material, size, order = 0) {
  const mesh = new THREE.InstancedMesh(shape, material, size);
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  scene.add(mesh);
  return mesh;
}

function transform(mesh, index, x, y, z, angle = 0, sx = 1, sy = sx, color = null) {
  nested.position.set(x, y, z);
  nested.rotation.set(0, 0, angle);
  nested.scale.set(sx, sy, 1);
  nested.updateMatrix();
  mesh.setMatrixAt(index, nested.matrix);
  if (color) mesh.setColorAt(index, color);
}

function finish(mesh, count, color = false) {
  mesh.count = count;
  if (!count) return;
  mesh.instanceMatrix.needsUpdate = true;
  if (color) mesh.instanceColor.needsUpdate = true;
}

function bulletShape() {
  const xyz = [];
  const rgb = [];
  const sides = 12;
  for (const [radius, depth, tint] of [[0.81, 0, 0.043], [0.66, 0.05, 0.91], [0.38, 0.1, 1.0]]) {
    for (let side = 0; side < sides; side++) {
      const start = side * Math.PI * 2 / sides;
      const end = (side + 1) * Math.PI * 2 / sides;
      xyz.push(0, 0, depth, Math.cos(start) * radius, Math.sin(start) * radius, depth,
        Math.cos(end) * radius, Math.sin(end) * radius, depth);
      rgb.push(tint, tint, tint, tint, tint, tint, tint, tint, tint);
    }
  }
  return geometry({ xyz: new Float32Array(xyz), rgb: new Float32Array(rgb) });
}

function makeStarLayer(data) {
  const stars = new THREE.BufferGeometry();
  stars.setAttribute('position', new THREE.BufferAttribute(data.xyz, 3));
  stars.setAttribute('glow', new THREE.BufferAttribute(data.glow, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      offset: { value: 0 }, dpr: { value: 1 }, opacity: { value: 1 },
      span: { value: RESOURCE_SPEC.starfield.span },
    },
    vertexShader: `
      uniform float offset;
      uniform float dpr;
      uniform float span;
      attribute float glow;
      varying float brightness;
      void main() {
        brightness = glow;
        vec3 p = position;
        p.y = mod(p.y - offset, span) - span / 2.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (0.85 + pow(glow, 9.0) * 2.5) * dpr;
      }
    `,
    fragmentShader: `
      varying float brightness;
      uniform float opacity;
      void main() {
        vec2 p = abs(gl_PointCoord - 0.5) * 2.0;
        float dotShape = 1.0 - smoothstep(0.15, 0.98, length(p));
        float shine = pow(brightness, 8.0) * 0.52;
        gl_FragColor = vec4(vec3(0.54 + shine, 0.72 + shine, 1.0),
          dotShape * opacity * (0.28 + brightness * 0.42));
      }
    `,
  });
  const layer = new THREE.Points(stars, material);
  layer.frustumCulled = false;
  layer.renderOrder = -2;
  return layer;
}

function makeSector(scene, assets, geometries, index, backdrop) {
  const tint = ['station', 'planet', 'dreadnought'][index];
  const texture = new THREE.DataTexture(assets.nebula[index], RESOURCE_SPEC.nebula.width, RESOURCE_SPEC.nebula.height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const cloud = new THREE.Mesh(backdrop, new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false,
  }));
  cloud.position.z = -26;
  cloud.renderOrder = -5 + index / 3;
  scene.add(cloud);

  const shape = new THREE.Mesh(geometries[tint], new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false,
  }));
  shape.renderOrder = -3 + index / 4;
  scene.add(shape);

  const stars = makeStarLayer(assets.stars[index]);
  scene.add(stars);

  const chunks = batch(scene, geometries[['truss', 'ice', 'plating'][index]], new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false,
  }), 16, -1);
  const random = randomSource(RESOURCE_SPEC.geometry.seed + index * 1653);
  const fragments = Array.from({ length: 16 }, (_, slot) => ({
    x: (slot % 2 ? 1 : -1) * (25 + random() * 23),
    y: slot * 13 + random() * 12,
    size: 0.48 + random() * 1.13,
    angle: (random() - 0.5) * 1.8,
  }));
  return { cloud, shape, stars, chunks, fragments };
}

function interpolation(item, alpha) {
  return mix(item.pAngle ?? item.angle, item.angle, alpha);
}

export class FlightScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x060b17);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0.1, 140);
    this.camera.position.z = 80;
    this.projectileCalls = 0;
    this.dpr = 1;
    this.fieldWidth = GAME.width;
    this.width = this.height = 0;
  }

  async prepare(progress) {
    if (this.preparation) return this.preparation;
    this.preparation = this.build(progress);
    return this.preparation;
  }

  async build(progress) {
    const assets = await prepareAssets(progress);
    await runBatches(this.allocate(assets));
    progress('预热绘制管线');
    this.resize();
    for (const layer of this.sectors) {
      layer.cloud.visible = layer.shape.visible = layer.stars.visible = layer.chunks.visible = true;
      this.renderer.initTexture(layer.cloud.material.map);
    }
    for (const mesh of this.warmup) {
      mesh.count = 1;
      transform(mesh, 0, -200, 0, 0, 0, 1, 1, mesh.userData.instanceColor ? white : null);
    }
    const started = performance.now();
    if (this.renderer.compileAsync) await this.renderer.compileAsync(this.scene, this.camera);
    else this.renderer.compile(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
    const gpuMs = performance.now() - started;
    for (const mesh of this.warmup) mesh.count = 0;
    this.ready = true;
    this.draw(null);
    return { persistent: assets.persistent, hits: assets.hits, gpuMs };
  }

  *allocate(assets) {
    const scene = this.scene;
    const shapes = {};
    for (const [name, data] of Object.entries(assets.geometry)) {
      shapes[name] = geometry(data);
      yield;
    }
    const backdrop = new THREE.PlaneGeometry(GAME.width, GAME.height);
    this.sectors = [];
    for (let index = 0; index < SECTORS.length; index++) {
      this.sectors.push(makeSector(scene, assets, shapes, index, backdrop));
      yield;
    }
    this.backgroundShade = new THREE.Mesh(backdrop, new THREE.MeshBasicMaterial({
      color: 0x1a1a1a, transparent: true, opacity: 0.34, depthWrite: false,
    }));
    this.backgroundShade.position.z = -4;
    this.backgroundShade.renderOrder = -0.5;
    this.backgroundShade.scale.x = this.fieldWidth / GAME.width;
    scene.add(this.backgroundShade);

    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const solid = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const glow = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.68, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const disc = new THREE.CircleGeometry(1, 12);
    this.player = new THREE.Group();
    this.playerModel = new THREE.Mesh(shapes.player, material);
    this.player.add(this.playerModel);
    const hitbox = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: 0xfff1ca }));
    hitbox.scale.setScalar(0.55);
    hitbox.position.z = 1.1;
    this.player.add(hitbox);
    this.shield = new THREE.Mesh(new THREE.RingGeometry(5.9, 6.3, 36), new THREE.MeshBasicMaterial({
      color: 0xd6b8ff, transparent: true, opacity: 0.66, depthWrite: false,
    }));
    this.shield.position.z = 1.2;
    this.player.add(this.shield);
    scene.add(this.player);
    yield;

    this.ships = {};
    for (const type of visualTypes) {
      this.ships[type] = batch(scene, shapes[type], material, type === 'supply' ? GAME.maxDrops : GAME.maxEnemies);
      yield;
    }
    this.payloads = {};
    for (const type of PAYLOADS) {
      this.payloads[type] = batch(scene, shapes[type], material, GAME.maxDrops * 2);
    }
    this.playerShots = batch(scene, new THREE.PlaneGeometry(0.8, 3.9), new THREE.MeshBasicMaterial({ color: 0xb5fbff }), GAME.maxPlayerBullets);
    this.missiles = batch(scene, new THREE.PlaneGeometry(1.05, 3.7), new THREE.MeshBasicMaterial({ color: 0x87fff2 }), GAME.maxPlayerBullets);
    this.trails = batch(scene, disc, glow, GAME.maxPlayerBullets * 3, 2);
    this.trails.userData.instanceColor = true;
    this.enemyShots = batch(scene, bulletShape(), material, GAME.maxEnemyBullets);
    this.enemyShots.userData.instanceColor = true;
    this.enemyShots.onBeforeRender = renderer => { this.callsBefore = renderer.info.render.calls; };
    this.enemyShots.onAfterRender = renderer => { this.projectileCalls = renderer.info.render.calls - this.callsBefore; };
    this.explosions = batch(scene, new THREE.RingGeometry(0.83, 1, 24), glow, GAME.maxEffects * 2, 2);
    this.explosions.userData.instanceColor = true;
    this.aimLines = batch(scene, new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      color: 0xffa36a, transparent: true, opacity: 0.64, blending: THREE.AdditiveBlending, depthWrite: false,
    }), 160, 5);
    this.aimPoints = batch(scene, disc, solid, 160, 6);
    this.aimPoints.userData.instanceColor = true;
    this.warmup = [
      ...this.sectors.map(layer => layer.chunks), ...Object.values(this.ships), ...Object.values(this.payloads),
      this.playerShots, this.missiles, this.trails, this.enemyShots, this.explosions, this.aimLines, this.aimPoints,
    ];
    this.shipCounts = Object.fromEntries(visualTypes.map(type => [type, 0]));
    this.payloadCounts = Object.fromEntries(PAYLOADS.map(type => [type, 0]));
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(devicePixelRatio || 1, GAME.dprLimit, Math.sqrt(GAME.maxPixels / (width * height)));
    if (width === this.width && height === this.height && dpr === this.dpr) return;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.fieldWidth = clamp(Math.round(GAME.height * width / height), GAME.width, GAME.desktopWidth);
    this.camera.left = -this.fieldWidth / 2;
    this.camera.right = this.fieldWidth / 2;
    this.camera.updateProjectionMatrix();
    if (this.backgroundShade) this.backgroundShade.scale.x = this.fieldWidth / GAME.width;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
  }

  placeSector(index, opacity, time, routeTime, streamed) {
    const { cloud, shape, stars, chunks, fragments } = this.sectors[index];
    const enabled = opacity > 0;
    cloud.visible = shape.visible = stars.visible = chunks.visible = enabled;
    if (!enabled) return;
    cloud.scale.x = stars.scale.x = this.fieldWidth / GAME.width;
    cloud.material.opacity = opacity;
    cloud.material.map.offset.y = (time * 0.8 / GAME.height) % 1;
    const approach = clamp((routeTime - 100) / 20, 0, 1);
    shape.material.opacity = opacity * (index === 2 ? 0.78 : 0.75);
    shape.position.set([-19, 32, 0][index], [46, 48, 61][index] - time * 0.8, -24);
    shape.scale.setScalar(index === 2 ? 0.92 * (1 + approach * 0.15) : 1);
    stars.material.uniforms.opacity.value = opacity;
    stars.material.uniforms.dpr.value = this.dpr;
    stars.material.uniforms.offset.value = time * 3 % RESOURCE_SPEC.starfield.span;
    chunks.material.opacity = opacity * 0.72;
    let visible = 0;
    const margin = 18;
    const span = GAME.height + 2 * margin;
    for (let slot = 0; slot < fragments.length; slot++) {
      const item = fragments[slot];
      const start = streamed ? item.y + halfHeight + 8 : item.y;
      const postApproach = Math.max(0, routeTime - 100);
      const rawY = start - (time - postApproach) * 14;
      const y = (streamed && rawY > halfHeight + margin ? rawY
        : ((rawY + halfHeight + margin) % span + span) % span - halfHeight - margin) - postApproach * 14;
      if (Math.abs(y) > halfHeight + margin) continue;
      const scale = item.size;
      transform(chunks, visible++, item.x, y, -8, item.angle + time * 0.12, scale);
    }
    finish(chunks, visible);
  }

  paintShips(game, alpha) {
    const counts = this.shipCounts;
    const picks = this.payloadCounts;
    for (const type of visualTypes) counts[type] = 0;
    for (const type of PAYLOADS) picks[type] = 0;
    if (game) {
      for (const enemy of game.enemies) {
        if (!enemy.active) continue;
        const x = mix(enemy.px, enemy.x, alpha);
        const y = mix(enemy.py, enemy.y, alpha);
        const disc = enemy.type === 'guard' || enemy.type === 'ringguard' || enemy.type === 'carrier';
        const facing = disc ? interpolation(enemy, alpha) : Math.PI + interpolation(enemy, alpha);
        transform(this.ships[enemy.type], counts[enemy.type]++, x, y, 0, facing);
        if (enemy.payload) transform(this.payloads[enemy.payload], picks[enemy.payload]++, x, y, 1.5, 0, 0.72);
      }
      for (const drop of game.drops) {
        if (!drop.active) continue;
        const pulse = 0.98 + Math.sin(game.visualTick * 0.14) * 0.09;
        transform(this.payloads[drop.payload], picks[drop.payload]++, mix(drop.px, drop.x, alpha),
          mix(drop.py, drop.y, alpha), 1.3, 0, pulse);
      }
    }
    for (const type of visualTypes) finish(this.ships[type], counts[type]);
    for (const type of PAYLOADS) finish(this.payloads[type], picks[type]);
  }

  paintShots(game, alpha) {
    let shots = 0;
    let missiles = 0;
    let trails = 0;
    let hostile = 0;
    if (game) {
      for (const shot of game.playerBullets) {
        if (!shot.active) continue;
        const x = mix(shot.px, shot.x, alpha);
        const y = mix(shot.py, shot.y, alpha);
        const angle = interpolation(shot, alpha);
        const length = shot.missile ? 3.7 : 3.9;
        const sx = x - Math.sin(angle) * length / 2;
        const sy = y - Math.cos(angle) * length / 2;
        if (shot.missile) {
          transform(this.missiles, missiles++, sx, sy, 1.4, -angle, shot.scale, 1);
          for (let tail = 1; tail <= 3; tail++) {
            const turn = angle - (shot.angle - shot.pAngle) * tail * 1.15;
            const extent = length + tail * 0.91;
            transform(this.trails, trails++, x - Math.sin(turn) * extent, y - Math.cos(turn) * extent,
              1.1, 0, 0.63 * shot.scale / tail, 0.63 / tail, glowColors[1]);
          }
        } else transform(this.playerShots, shots++, sx, sy, 1.25, -angle, shot.scale, 1);
      }
      for (const bullet of game.enemyBullets) {
        if (!bullet.active) continue;
        const x = mix(bullet.px, bullet.x, alpha);
        const y = mix(bullet.py, bullet.y, alpha);
        transform(this.enemyShots, hostile++, x, y, 2.0, 0, 1, 1, bulletColors[bullet.color]);
      }
    }
    finish(this.playerShots, shots);
    finish(this.missiles, missiles);
    finish(this.trails, trails, true);
    finish(this.enemyShots, hostile, true);
  }

  paintWarnings(game, alpha) {
    let lines = 0;
    let eyes = 0;
    if (game) {
      for (const enemy of game.enemies) {
        if (!enemy.active || !enemy.warnings.length) continue;
        const x = mix(enemy.px, enemy.x, alpha);
        const y = mix(enemy.py, enemy.y, alpha);
        const { mirror } = game.route;
        for (const warning of enemy.warnings) {
          const pulse = 0.8 + Math.sin((warning.until - game.routeTick) * 0.4) * 0.21;
          for (let index = 0; index < warning.count; index++) {
            const angle = shotAngle(warning, index, mirror);
            const sx = shotPosition(enemy, warning, index, mirror) - enemy.x + x;
            const sy = y + (warning.y ?? 0);
            const long = warning.lock || warning.lines;
            const length = long ? 170 : warning.shape === 'ring' ? 10 : 7;
            const offset = long ? 0 : 2.7;
            const distance = length / 2 + offset;
            transform(this.aimLines, lines++, sx + Math.sin(angle) * distance, sy - Math.cos(angle) * distance,
              2.4, angle, (long ? 0.24 : 0.34) * pulse, length);
            transform(this.aimPoints, eyes++, sx + Math.sin(angle) * (offset + 1.5), sy - Math.cos(angle) * (offset + 1.5),
              3, 0, pulse * 0.65, pulse * 0.65, bulletColors[warning.color]);
          }
        }
      }
    }
    finish(this.aimLines, lines);
    finish(this.aimPoints, eyes, true);
  }

  paintEffects(game, alpha) {
    let count = 0;
    if (game) {
      for (const effect of game.effects) {
        if (!effect.active) continue;
        const age = clamp((game.visualTick - effect.born - 1 + alpha) / ticks(0.42), 0, 1);
        const size = effect.size * (0.14 + age * 0.95);
        this.effectColor ??= new THREE.Color();
        this.effectColor.copy(glowColors[effect.color]).multiplyScalar(1 - age);
        transform(this.explosions, count++, effect.x, effect.y, 1.65, effect.angle + age, size, size, this.effectColor);
        if (age < 0.5) transform(this.explosions, count++, effect.x, effect.y, 1.65, 0, size * 0.63, size * 0.63, this.effectColor);
      }
    }
    finish(this.explosions, count, true);
  }

  draw(game, alpha = 1) {
    if (!this.ready) return;
    const current = game?.route.sectorIndex ?? 0;
    const routeTime = game ? Math.max(0, (game.routeTick - 1 + alpha) * GAME.step) : 0;
    const transition = game?.phase === 'transition';
    const blend = transition ? clamp((game.visualTick - game.transitionStart - 1 + alpha) / ticks(GAME.stageBreak), 0, 1) : 0;
    for (let index = 0; index < this.sectors.length; index++) {
      const active = index === current;
      const upcoming = transition && index === (current + 1) % this.sectors.length;
      this.placeSector(index, active ? 1 - blend : upcoming ? blend : 0,
        upcoming ? blend * GAME.stageBreak : routeTime + (game?.sceneLead ?? 0),
        active ? routeTime : 0, upcoming || Boolean(game?.sceneLead));
    }

    const character = game?.player;
    const shielded = Boolean(character && character.shieldUntil > game.visualTick);
    this.player.visible = Boolean(character && character.lives &&
      (shielded || character.invulnerableUntil <= game.visualTick || Math.floor(game.visualTick / 4) % 2 === 0));
    this.shield.visible = shielded;
    if (shielded) this.shield.material.opacity = 0.66 + Math.sin(game.visualTick * 0.14) * 0.12;
    if (this.player.visible) {
      this.player.position.set(mix(character.px, character.x, alpha), mix(character.py, character.y, alpha), 3.3);
      this.playerModel.rotation.y = -character.vx / PLAYER.speed * 0.21;
      this.playerModel.rotation.z = interpolation(character, alpha);
    }
    this.paintShips(game, alpha);
    this.paintShots(game, alpha);
    this.paintWarnings(game, alpha);
    this.paintEffects(game, alpha);
    this.projectileCalls = 0;
    this.renderer.render(this.scene, this.camera);
  }

  get drawCalls() {
    return this.renderer.info.render.calls;
  }

  dispose() {
    this.renderer.dispose();
    this.scene.traverse(item => {
      item.geometry?.dispose();
      item.material?.map?.dispose();
      item.material?.dispose();
    });
  }
}
