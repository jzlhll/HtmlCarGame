// 消行碎片使用有界 DOM 池；游玩时仅更新位置与动画，棋盘规则不等待特效。
export class ClearEffects {
  constructor(board, score) {
    this.board = board;
    this.score = score;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.host = document.createElement('div');
    this.host.className = 'clear-effects';
    this.host.setAttribute('aria-hidden', 'true');
    document.body.append(this.host);
    this.pool = Array.from({ length: 80 }, (_, index) => {
      const element = document.createElement('i');
      element.className = 'clear-fragment';
      element.style.clipPath = index % 2 ? 'polygon(100% 0,100% 100%,0 100%)' : 'polygon(0 0,100% 0,0 100%)';
      element.hidden = true;
      this.host.append(element);
      return { element, animation: null };
    });
    this.cursor = 0;
    this.pulse = null;
  }

  play(cells) {
    const board = this.board.getBoundingClientRect(), score = this.score.getBoundingClientRect();
    if (!board.width || !score.width) return;
    const size = board.width / 10;
    const targetX = score.left + score.width / 2, targetY = score.top + score.height / 2;
    const reduced = this.reducedMotion.matches;
    for (const { x, y, color } of cells) for (let part = 0; part < 2; part++) {
      const slot = this.pool[this.cursor++ % this.pool.length];
      slot.animation?.cancel();
      const startX = board.left + (x + 0.5) * size, startY = board.top + (y + 0.5) * size;
      slot.element.style.width = `${size * 0.88}px`;
      slot.element.style.height = `${size * 0.88}px`;
      slot.element.style.background = color;
      slot.element.hidden = false;
      const transform = (px, py, rotation, scale) => `translate3d(${px}px,${py}px,0) translate(-50%,-50%) rotate(${rotation}deg) scale(${scale})`;
      const animation = slot.element.animate(reduced ? [
        { transform: transform(startX, startY, 0, 1), opacity: 0.8 },
        { transform: transform(startX, startY, 0, 0.7), opacity: 0 },
      ] : [
        { transform: transform(startX, startY, 0, 1), opacity: 1 },
        { transform: transform(startX + (part ? 1 : -1) * size * 0.4, startY - size * 0.35, part ? 18 : -18, 1), opacity: 0.9, offset: 0.2 },
        { transform: transform(targetX, targetY, part ? 150 : -150, 0.12), opacity: 0 },
      ], { duration: reduced ? 140 : 380 + (x % 5) * 20, easing: 'cubic-bezier(.3,0,.65,1)', fill: 'forwards' });
      slot.animation = animation;
      animation.onfinish = () => {
        if (slot.animation !== animation) return;
        slot.element.hidden = true;
        slot.animation = null;
        animation.cancel();
      };
    }
    this.pulse?.cancel();
    this.pulse = this.score.animate(reduced ? [{ opacity: 0.7 }, { opacity: 1 }] : [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.06)', filter: 'brightness(1.2)', offset: 0.5 },
      { transform: 'scale(1)', filter: 'brightness(1)' },
    ], { duration: 140, delay: reduced ? 0 : 320 });
  }

  pause() {
    for (const slot of this.pool) slot.animation?.pause();
    this.pulse?.pause();
  }

  resume() {
    for (const slot of this.pool) slot.animation?.play();
    if (this.pulse?.playState === 'paused') this.pulse.play();
  }

  clear() {
    for (const slot of this.pool) {
      slot.animation?.cancel();
      slot.animation = null;
      slot.element.hidden = true;
    }
    this.pulse?.cancel();
    this.pulse = null;
  }
}
