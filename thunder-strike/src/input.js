import { GAME } from './config.js';

const controls = {
  ArrowLeft: ['x', -1], KeyA: ['x', -1],
  ArrowRight: ['x', 1], KeyD: ['x', 1],
  ArrowDown: ['y', -1], KeyS: ['y', -1],
  ArrowUp: ['y', 1], KeyW: ['y', 1],
};

export class FlightInput {
  constructor(canvas, game, isActive, onPause, onRetry) {
    this.canvas = canvas;
    this.game = game;
    this.keys = new Set();
    this.movement = { dx: 0, dy: 0, target: { active: false, x: 0, y: 0 } };
    let pauseKeyHeld = false;
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'Space') {
        if (!event.repeat && (isActive() || !(event.target instanceof HTMLButtonElement))) {
          pauseKeyHeld = onPause();
        }
        if (pauseKeyHeld || isActive()) event.preventDefault();
      } else if (event.code === 'Escape' && !event.repeat) {
        if (onPause()) event.preventDefault();
      } else if (event.code === 'KeyR' && !event.repeat && onRetry) {
        if (onRetry()) event.preventDefault();
      } else if (controls[event.code] && isActive()) {
        event.preventDefault();
        this.keys.add(event.code);
      }
    });
    window.addEventListener('keyup', event => {
      if (event.code === 'Space' && pauseKeyHeld) {
        // 暂停后焦点会移到“继续飞行”，拦住同一次空格松开时的默认点击。
        pauseKeyHeld = false;
        event.preventDefault();
      }
      this.keys.delete(event.code);
    });
    window.addEventListener('blur', () => {
      pauseKeyHeld = false;
      this.clear();
    });
    canvas.addEventListener('pointerdown', event => {
      if (!isActive() || this.pointer || event.button !== 0) return;
      const plane = game().player;
      this.pointer = { id: event.pointerId, cx: event.clientX, cy: event.clientY, x: plane.x, y: plane.y };
      this.updateTarget(event);
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (this.pointer?.id === event.pointerId) this.updateTarget(event);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(name, event => {
        if (this.pointer?.id === event.pointerId) this.clearPointer();
      });
    }
  }

  updateTarget(event) {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    const { pointer, movement } = this;
    movement.target.active = true;
    movement.target.x = pointer.x + (event.clientX - pointer.cx) / width * (this.game().halfWidth * 2);
    movement.target.y = pointer.y - (event.clientY - pointer.cy) / height * GAME.height;
  }

  clearPointer() {
    const pointer = this.pointer;
    this.pointer = null;
    this.movement.target.active = false;
    if (pointer && this.canvas.hasPointerCapture(pointer.id)) this.canvas.releasePointerCapture(pointer.id);
  }

  clear() {
    this.keys.clear();
    this.clearPointer();
  }

  read() {
    let left = false;
    let right = false;
    let down = false;
    let up = false;
    for (const key of this.keys) {
      const [axis, direction] = controls[key];
      if (axis === 'x' && direction < 0) left = true;
      if (axis === 'x' && direction > 0) right = true;
      if (axis === 'y' && direction < 0) down = true;
      if (axis === 'y' && direction > 0) up = true;
    }
    this.movement.dx = Number(right) - Number(left);
    this.movement.dy = Number(up) - Number(down);
    return this.movement;
  }
}
