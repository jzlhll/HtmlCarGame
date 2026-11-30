import { clamp } from './route.js';

export const noContact = Infinity;

function circleContact(x, y, dx, dy, radius) {
  const c = x * x + y * y - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  const b = x * dx + y * dy;
  if (a === 0 || b >= 0) return noContact;
  const discriminant = b * b - a * c;
  if (discriminant < 0) return noContact;
  const time = c / (-b + Math.sqrt(discriminant));
  return time <= 1 ? time : noContact;
}

function boxContact(x, y, dx, dy, width, height) {
  if (!dx && Math.abs(x) > width || !dy && Math.abs(y) > height) return noContact;
  const x1 = dx ? (-width - x) / dx : -Infinity;
  const x2 = dx ? (width - x) / dx : Infinity;
  const y1 = dy ? (-height - y) / dy : -Infinity;
  const y2 = dy ? (height - y) / dy : Infinity;
  const start = Math.max(0, Math.min(x1, x2), Math.min(y1, y2));
  const end = Math.min(1, Math.max(x1, x2), Math.max(y1, y2));
  return start <= end ? start : noContact;
}

function roundedBoxContact(x, y, dx, dy, width, height, radius) {
  const horizontal = boxContact(x, y, dx, dy, width + radius, height);
  const vertical = boxContact(x, y, dx, dy, width, height + radius);
  return Math.min(horizontal, vertical,
    circleContact(x - width, y - height, dx, dy, radius),
    circleContact(x + width, y - height, dx, dy, radius),
    circleContact(x - width, y + height, dx, dy, radius),
    circleContact(x + width, y + height, dx, dy, radius));
}

function ellipseDistanceSquared(x, y, a, b) {
  const aa = a * a;
  const bb = b * b;
  if (x * x / aa + y * y / bb <= 1) return 0;
  let low = 0;
  let high = Math.hypot(a * x, b * y);
  for (let index = 0; index < 20; index++) {
    const lambda = (low + high) / 2;
    const u = a * x / (aa + lambda);
    const v = b * y / (bb + lambda);
    if (u * u + v * v > 1) low = lambda;
    else high = lambda;
  }
  return (x * high / (aa + high)) ** 2 + (y * high / (bb + high)) ** 2;
}

function ellipseContact(x, y, dx, dy, a, b, radius) {
  const start = boxContact(x, y, dx, dy, a + radius, b + radius);
  if (start === noContact) return start;
  const distanceAt = t => ellipseDistanceSquared(x + dx * t, y + dy * t, a, b);
  const radiusSquared = radius * radius;
  if (distanceAt(start) <= radiusSquared) return start;
  const ellipse = circleContact(x / a, y / b, dx / a, dy / b, 1);
  let hit = Math.min(1, ellipse);
  if (ellipse === noContact && distanceAt(1) > radiusSquared) {
    let low = start;
    let high = 1;
    for (let index = 0; index < 20; index++) {
      const left = (low * 2 + high) / 3;
      const right = (low + high * 2) / 3;
      if (distanceAt(left) < distanceAt(right)) high = right;
      else low = left;
    }
    hit = (low + high) / 2;
    if (distanceAt(hit) > radiusSquared) return noContact;
  }
  let low = start;
  for (let index = 0; index < 20; index++) {
    const middle = (low + hit) / 2;
    if (distanceAt(middle) <= radiusSquared) hit = middle;
    else low = middle;
  }
  return clamp(hit, 0, 1);
}

export function contact(moving, body, radius, bodyRadius, shapes) {
  const x = moving.px - body.px;
  const y = moving.py - body.py;
  const dx = (moving.x - body.x) - x;
  const dy = (moving.y - body.y) - y;
  if (!shapes) return circleContact(x, y, dx, dy, radius + bodyRadius);
  if (boxContact(x, y, dx, dy, bodyRadius + radius, bodyRadius + radius) === noContact) return noContact;
  let time = noContact;
  for (const [kind, ox, oy, a, b] of shapes) {
    const sx = x - ox;
    const sy = y - oy;
    const part = kind === 'circle' ? circleContact(sx, sy, dx, dy, a + radius)
      : kind === 'ellipse' ? ellipseContact(sx, sy, dx, dy, a, b, radius)
      : roundedBoxContact(sx, sy, dx, dy, a, b, radius);
    time = Math.min(time, part);
  }
  return time;
}
