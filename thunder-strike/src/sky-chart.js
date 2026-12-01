import { RESOURCE_SPEC } from './config.js';
import { randomSource } from './route.js';

const tau = Math.PI * 2;

// 星图坐标以世界单位表示，中央航道留白。连线按索引描绘各自的星群轮廓。
const constellations = [
  { stars: [[-10, -4], [-5, 2], [0, -5], [4, 3], [10, -2]], paths: [[0, 1, 2, 3, 4]] },
  { stars: [[-12, -6], [-8, -3], [-4, -2], [0, 1], [8, 0], [7, 6], [1, 6]], paths: [[0, 1, 2, 3, 4, 5, 6, 3]] },
  { stars: [[0, -9], [-1, -2], [-8, -3], [-12, 0], [6, 1], [10, 5], [2, 9]], paths: [[0, 1, 6], [3, 2, 1, 4, 5]] },
  { stars: [[-6, -6], [-2, -1], [4, -3], [7, 4], [1, 6]], paths: [[0, 1, 2, 3, 4, 1]] },
  { stars: [[-7, -8], [7, -7], [-2, -1], [0, 0], [2, 1], [-5, 8], [7, 9]], paths: [[0, 2, 3, 4, 1], [2, 5], [4, 6]] },
  { stars: [[-8, 5], [-5, -1], [0, -5], [6, -4], [9, 1]], paths: [[0, 1, 2, 3, 4]] },
];

const skies = [
  { stars: '#adcbe0', worlds: ['ocean', 'moon'], ground: ['#84bdcc', '#386279', '#13243e'] },
  { stars: '#c8badd', worlds: ['rings', 'moon'], ground: ['#c4a4ae', '#806d91', '#2a2945'] },
  { stars: '#dbbfac', worlds: ['rock', 'rings'], ground: ['#c58f7c', '#885758', '#362835'] },
];

function drawConstellation(ctx, pattern, x, y, tilt, tint, random) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.strokeStyle = tint;
  ctx.globalAlpha = 0.34;
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  for (const path of pattern.paths) {
    ctx.moveTo(...pattern.stars[path[0]]);
    for (const index of path.slice(1)) ctx.lineTo(...pattern.stars[index]);
  }
  ctx.stroke();
  ctx.fillStyle = tint;
  for (const [sx, sy] of pattern.stars) {
    const radius = 0.22 + random() * 0.23;
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.arc(sx, sy, radius * 2.2, 0, tau);
    ctx.fill();
    ctx.globalAlpha = 0.84;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, tau);
    ctx.fill();
  }
  ctx.restore();
}

function drawPlanet(ctx, x, y, radius, kind, palette, random) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(radius, radius);
  ctx.rotate(-0.28);
  const air = ctx.createRadialGradient(0, 0, 0.96, 0, 0, 1.10);
  air.addColorStop(0, palette[0] + '73');
  air.addColorStop(0.36, palette[1] + '35');
  air.addColorStop(1, palette[1] + '00');
  ctx.fillStyle = air;
  ctx.fillRect(-1.1, -1.1, 2.2, 2.2);
  function rings(start, end) {
    for (const [width, band, color] of [[1.79, 0.025, palette[0]], [1.72, 0.086, palette[1]],
      [1.59, 0.05, palette[0]], [1.48, 0.021, palette[1]]]) {
      ctx.beginPath();
      ctx.ellipse(0, 0, width, width * 0.27, 0, start, end);
      ctx.strokeStyle = color;
      ctx.lineWidth = band;
      ctx.stroke();
    }
  }
  if (kind === 'rings') rings(Math.PI, tau);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, tau);
  ctx.clip();
  const light = ctx.createRadialGradient(-0.65, -0.57, 0.06, -0.36, -0.39, 1.44);
  light.addColorStop(0, palette[0]);
  light.addColorStop(0.42, palette[1]);
  light.addColorStop(0.85, palette[2]);
  light.addColorStop(1, '#0d1421');
  ctx.fillStyle = light;
  ctx.fillRect(-1, -1, 2, 2);
  if (kind === 'rock' || kind === 'moon') {
    for (let i = 0; i < 20; i++) {
      const cx = random() * 2 - 1;
      const cy = random() * 2 - 1;
      const size = 0.035 + random() * 0.14;
      ctx.beginPath();
      ctx.ellipse(cx, cy, size, size * 0.73, -0.3, 0, tau);
      ctx.fillStyle = '#08122536';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, cy, size, size * 0.73, -0.3, 0.14, Math.PI * 0.96);
      ctx.strokeStyle = '#e3cbb880';
      ctx.lineWidth = 0.024;
      ctx.stroke();
    }
  } else {
    if (kind === 'ocean') {
      // 先绘制不规则海岸，再用连续云带覆盖陆架和海面。
      for (const [cx, cy, size] of [[-0.49, -0.35, 0.43], [0.30, 0.12, 0.34], [-0.58, 0.63, 0.20]]) {
        ctx.beginPath();
        for (let i = 0; i < 36; i++) {
          const a = tau * i / 36;
          const coast = size * (0.82 + 0.19 * Math.sin(a * 3 + cx * 7) + 0.12 * Math.cos(a * 7));
          const px = cx + Math.cos(a) * coast;
          const py = cy + Math.sin(a) * coast * 0.72;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = '#6f9c8fbb';
        ctx.fill();
        ctx.strokeStyle = '#a9bea657';
        ctx.lineWidth = 0.024;
        ctx.stroke();
      }
    }
    for (let i = 0; i < 12; i++) {
      const latitude = (i - 5.5) * 0.16;
      ctx.beginPath();
      ctx.moveTo(-1.1, latitude);
      ctx.bezierCurveTo(-0.6, latitude + 0.31, 0.24, latitude + random() * 0.28, 1.1, latitude - 0.04);
      ctx.strokeStyle = i % 3 ? '#dad6cd28' : '#192d4c44';
      ctx.lineWidth = 0.025 + random() * 0.065;
      ctx.stroke();
    }
  }
  const night = ctx.createLinearGradient(-0.6, -0.4, 0.9, 0.55);
  night.addColorStop(0, '#09132600');
  night.addColorStop(0.46, '#09132605');
  night.addColorStop(0.69, '#09132677');
  night.addColorStop(1, '#091326ce');
  ctx.fillStyle = night;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(0, 0, 0.99, Math.PI, Math.PI * 1.64);
  ctx.lineWidth = 0.035;
  ctx.strokeStyle = palette[0];
  ctx.stroke();
  if (kind === 'rings') rings(0, Math.PI);
  ctx.restore();
}

export function* makeSkyChart(sector) {
  const { width, height, pixelsPerUnit, seed } = RESOURCE_SPEC.skyChart;
  const random = randomSource(seed + sector * 79);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.scale(pixelsPerUnit, pixelsPerUnit);
  const sky = skies[sector];
  const center = width / pixelsPerUnit / 2;
  const span = height / pixelsPerUnit;
  const side = sector % 2 ? -1 : 1;
  // 将星团散布在两翼，纹理首尾留出间距，循环时不会截断星体。
  ctx.fillStyle = sky.stars;
  for (let group = 0; group < 10; group++) {
    const x = center + (group % 2 ? 1 : -1) * (22 + random() * 36);
    const y = 8 + random() * (span - 16);
    for (let i = 0; i < 52; i++) {
      const sx = x + (random() + random() - 1) * 13;
      const sy = y + (random() + random() - 1) * 6;
      const size = 0.10 + random() * 0.21;
      ctx.globalAlpha = 0.25 + random() * 0.42;
      ctx.fillRect(sx, sy, size, size);
    }
    yield;
  }
  ctx.globalAlpha = 1;
  drawConstellation(ctx, constellations[sector * 2], center - side * 28, 36, -0.28, sky.stars, random);
  drawConstellation(ctx, constellations[sector * 2 + 1], center + side * 30, 144, 0.36, sky.stars, random);
  yield;
  drawPlanet(ctx, center - side * 32, 101, 9, sky.worlds[0], sky.ground, random);
  yield;
  drawPlanet(ctx, center + side * 36, 198, 5.3, sky.worlds[1], sky.ground, random);
  const pixels = ctx.getImageData(0, 0, width, height);
  return new Uint8Array(pixels.data.buffer);
}
