import * as THREE from 'three';
import { WIDTH, HEIGHT, PIECE_COLORS, cellsOf } from './config.js';
import { t } from './i18n.js';

export class BoardView {
  constructor(container, game, showGhost = true) {
    this.container = container;
    this.game = game;
    this.showGhost = showGhost;
    this.dirty = true;
    this.lastRevision = -1;
    this.lastBlink = -1;
    const style = getComputedStyle(container);
    const readColor = name => style.getPropertyValue(`--${name}`).trim();
    this.palette = {
      background: readColor('board-bg'), grid: readColor('board-grid'), ghost: readColor('ghost-color'),
    };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setClearColor(this.palette.background);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-5, 5, 10, -10, 0.1, 50);
    this.camera.position.set(0, 0, 15);
    this.matrix = new THREE.Matrix4();
    this.color = new THREE.Color();
    this.geometry = new THREE.BoxGeometry(0.88, 0.88, 0.15);
    this.innerGeometry = new THREE.BoxGeometry(0.59, 0.59, 0.04);
    const gridMaterial = new THREE.MeshBasicMaterial({ color: this.palette.grid });
    this.grid = new THREE.InstancedMesh(this.geometry, gridMaterial, WIDTH * HEIGHT);
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
      this.matrix.makeTranslation(x - 4.5, 9.5 - y, -0.25);
      this.grid.setMatrixAt(y * WIDTH + x, this.matrix);
    }
    this.grid.computeBoundingSphere();
    this.scene.add(this.grid);
    // 固定色值与 DOM 预览一致，避免灯光叠加使方块过亮。
    this.blockMaterial = new THREE.MeshBasicMaterial();
    this.innerMaterial = new THREE.MeshBasicMaterial();
    this.blocks = new THREE.InstancedMesh(this.geometry, this.blockMaterial, 210);
    this.inners = new THREE.InstancedMesh(this.innerGeometry, this.innerMaterial, 210);
    this.blocks.setColorAt(0, this.color.set(PIECE_COLORS.I));
    this.inners.setColorAt(0, this.color.multiplyScalar(0.7));
    this.blocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inners.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blocks.frustumCulled = false;
    this.inners.frustumCulled = false;
    this.scene.add(this.blocks, this.inners);
    this.ghost = new THREE.InstancedMesh(this.geometry, new THREE.MeshBasicMaterial({ color: this.palette.ghost, transparent: true, opacity: 0.14, depthWrite: false }), 5);
    this.ghost.frustumCulled = false;
    this.scene.add(this.ghost);

    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const angle = Math.PI / 2 + i * Math.PI / 5;
      const radius = i % 2 ? 0.23 : 0.48;
      const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
      if (i) shape.lineTo(x, y); else shape.moveTo(x, y);
    }
    shape.closePath();
    this.star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false, curveSegments: 1 }), new THREE.MeshBasicMaterial({ color: PIECE_COLORS.bonus }));
    this.scene.add(this.star);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  async prepare() {
    // 所有材质在准备窗口编译并首次提交，bonus 出现时复用现成资源。
    this.blocks.count = 1; this.inners.count = 1; this.ghost.count = 1;
    this.star.visible = true;
    this.blocks.setColorAt(0, this.color.set(PIECE_COLORS.I));
    this.inners.setColorAt(0, this.color.multiplyScalar(0.7));
    this.matrix.identity();
    this.blocks.setMatrixAt(0, this.matrix);
    this.inners.setMatrixAt(0, this.matrix);
    this.ghost.setMatrixAt(0, this.matrix);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
    this.dirty = true;
    this.draw();
  }

  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.width === width && this.height === height && this.dpr === dpr) return;
    this.width = width; this.height = height; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.left = -5; this.camera.right = 5;
    this.camera.top = 5 * height / width; this.camera.bottom = -this.camera.top;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    this.draw();
  }

  setGame(game) { this.game = game; this.lastRevision = -1; this.dirty = true; }

  setGhostEnabled(enabled) {
    this.showGhost = enabled;
    this.dirty = true;
    this.draw();
  }

  draw() {
    const s = this.game.state;
    const blinking = s.active.kind === 'bonus' && s.status === 'playing' ? Math.floor(s.elapsed / 170) % 2 : 0;
    if (this.lastRevision !== this.game.revision || this.dirty) {
      const label = t('boardCurrent', { kind: s.active.kind });
      if (this.container.getAttribute('aria-label') !== label) this.container.setAttribute('aria-label', label);
      let index = 0;
      const block = (x, y, color) => {
        this.matrix.makeTranslation(x - 4.5, 9.5 - y, 0);
        this.blocks.setMatrixAt(index, this.matrix);
        this.blocks.setColorAt(index, this.color.set(color));
        this.matrix.makeTranslation(x - 4.5, 9.5 - y, 0.11);
        this.inners.setMatrixAt(index, this.matrix);
        this.inners.setColorAt(index, this.color.multiplyScalar(0.7));
        index++;
      };
      for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
        const cell = s.board[y][x];
        if (cell) block(x, y, cell.color);
      }
      if (s.active.kind !== 'bonus' && s.status !== 'gameOver') {
        for (const [x, y] of cellsOf(s.active)) block(s.active.x + x, s.active.y + y, s.active.color);
      }
      this.blocks.count = index; this.inners.count = index;
      this.blocks.instanceMatrix.needsUpdate = true;
      this.blocks.instanceColor.needsUpdate = true;
      this.inners.instanceMatrix.needsUpdate = true;
      this.inners.instanceColor.needsUpdate = true;
      const landing = this.game.landingY();
      let ghostCount = 0;
      if (this.showGhost && landing !== null && landing !== s.active.y && !['gameOver', 'completed'].includes(s.status)) {
        for (const [x, y] of cellsOf(s.active)) {
          this.matrix.makeTranslation(s.active.x + x - 4.5, 9.5 - landing - y, -0.05);
          this.ghost.setMatrixAt(ghostCount++, this.matrix);
        }
      }
      this.ghost.count = ghostCount;
      this.ghost.instanceMatrix.needsUpdate = true;
      this.star.position.set(s.active.x - 4.5, 9.5 - s.active.y, 0.4);
      if (s.active.kind === 'bonus') this.star.material.color.set(s.active.color);
      this.lastRevision = this.game.revision;
      this.dirty = true;
    }
    if (this.lastBlink !== blinking) { this.lastBlink = blinking; this.dirty = true; }
    this.star.visible = s.active.kind === 'bonus' && blinking === 0 && s.status !== 'gameOver';
    if (this.dirty) { this.renderer.render(this.scene, this.camera); this.dirty = false; }
  }
}
