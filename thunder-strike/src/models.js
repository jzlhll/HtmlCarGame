const ink = 0x142b39;
const cream = 0xffe6ac;
const ivory = 0xfff4d6;
const gold = 0xf7b947;
const shadowGold = 0x9c541f;
const teal = 0x219b8d;
const darkTeal = 0x146258;
const red = 0xd93837;
const darkRed = 0x872732;
const orange = 0xf6792a;
const hotPink = 0xf56d9e;

function mirror(g, points, color, z) {
  for (const side of [-1, 1]) g.polygon(points.map(([x, y]) => [x * side, y]), color, z);
}

function canopy(g, x, y, width, length, z) {
  const glass = (points, paint, depth) => g.polygon(
    points.map(([u, v]) => [x + u * width, y + v * length]), paint, z + depth);
  g.oval(x, y, width, length, ink, z, 20);
  glass([[-0.85, 0.12], [-0.54, 0.75], [0, 0.94], [0.18, 0.13], [-0.36, -0.63], [-0.66, -0.51]],
    [0x347f9b, 0xcaf9ec, 0x87ded8, 0x428fa7, 0x21526e, 0x285775], 0.02);
  glass([[0.18, 0.13], [0, 0.94], [0.67, 0.57], [0.86, -0.04], [0.46, -0.67], [0, -0.87], [-0.36, -0.63]],
    [0x27567a, 0x599cae, 0x205477, 0x152e4d, 0x132638, 0x34788a, 0x57a0ad], 0.02);
  glass([[-0.96, -0.10], [-0.93, 0.04], [0.95, -0.24], [0.89, -0.34]], ink, 0.04);
}

function fuselage(g, width, length, color, stripe = cream) {
  // 依次收出机鼻、肩甲和发动机尾段，折线两侧分别表现向光面与背光面。
  const sections = [[-0.86, 0.32, 0.03], [-0.62, 0.74, 0.15], [-0.12, 1, 0.21],
    [0.44, 0.88, 0.22], [0.8, 0.46, 0.12], [1, 0.035, 0.01]];
  const rails = [[-1, 0], [-0.78, 0.4], [-0.42, 0.82], [-0.1, 1], [0.48, 0.72], [0.82, 0.32], [1, 0]];
  const paints = [[ink, color], [color, stripe], [stripe, ivory], [stripe, 0xd9bb87], [color, ink], [color, ink]];
  const ribs = sections.map(([y, breadth, height]) => rails.map(([x, rise]) =>
    [x * breadth * width, y * length, 0.35 + height * rise]));
  for (let row = 1; row < ribs.length; row++) {
    for (let i = 0; i < paints.length; i++) {
      const [a, b] = paints[i];
      g.polygon([ribs[row - 1][i], ribs[row - 1][i + 1], ribs[row][i + 1], ribs[row][i]], [a, b, b, a]);
    }
  }
  canopy(g, 0, length * 0.39, width * 0.54, length * 0.29, 0.58);
  for (const t of [-0.64, -0.53, -0.42]) {
    const y = length * t;
    g.polygon([[-0.34 * width, y], [0.34 * width, y], [0.27 * width, y + length * 0.047],
      [-0.28 * width, y + length * 0.047]], [ink, 0x526675, ink, 0x374756], 0.56);
  }
}

function nacelle(g, x, y, width, length, color, flame = false, z = 0.2) {
  const tail = y - length / 2;
  g.roundBox(x, y, width, length, width * 0.34, ink, z);
  g.roundBox(x, y + length * 0.16, width * 0.86, length * 0.64, width * 0.30, color, z + 0.03);
  g.polygon([[x - width * 0.36, y], [x - width * 0.36, y + length * 0.33],
    [x - width * 0.17, y + length * 0.44], [x + width * 0.20, y + length * 0.44],
    [x + width * 0.31, y]], [color, cream, ivory, color, ink], z + 0.05);
  g.roundBox(x, y, width * 0.86, length * 0.16, width * 0.08, cream, z + 0.06);
  g.oval(x, tail, width * 0.34, width * 0.23, 0x214356, z + 0.08, 12);
  for (const t of [0.15, 0.29]) {
    g.rect(x - width * 0.34, tail + length * t, width * 0.68, length * 0.055, 0x78909a, z + 0.09);
  }
  if (flame) {
    g.polygon([[x - width * 0.24, tail], [x + width * 0.24, tail],
      [x + width * 0.12, tail - 0.47], [x, tail - 0.95], [x - width * 0.12, tail - 0.47]], hotPink, z + 0.06);
    g.polygon([[x - width * 0.11, tail], [x + width * 0.11, tail], [x, tail - 0.63]], ivory, z + 0.10);
  }
}

function fighter(g, { width, length, color, body, wing, band, rearWing, twin = false }) {
  const paintWing = (points, paint, z, inset = 1) => {
    mirror(g, points.map(([x, y]) => [x * width * inset, y * length * inset]), paint, z);
  };
  if (rearWing) {
    paintWing(rearWing, ink, 0.03);
    paintWing(rearWing, color, 0.06, 0.93);
  }
  paintWing(wing, ink, 0.09);
  paintWing(wing, color, 0.12, 0.96);
  for (const side of [-1, 1]) {
    const skin = wing.map(([x, y]) => [side * x * width * 0.95, y * length * 0.95, 0.14]);
    // 抬高翼面中部，沿前缘拉出高光，副翼后缘压暗。
    const center = skin.reduce(([x, y], point) => [x + point[0], y + point[1]], [0, 0]);
    const spine = [center[0] / skin.length, center[1] / skin.length, 0.24];
    for (let i = 0; i < skin.length; i++) {
      const next = (i + 1) % skin.length;
      const front = wing[next][0] > wing[i][0];
      const edge = front ? (side < 0 ? ivory : cream) : ink;
      g.polygon([skin[i], skin[next], spine], [edge, color, front ? color : ink]);
    }
  }
  paintWing(band, cream, 0.25);
  if (twin) {
    for (const side of [-1, 1]) nacelle(g, side * width * 0.39, -length * 0.47, width * 0.27, length * 0.48, gold, true, 0.26);
  }
  fuselage(g, width * 0.29, length, body);
}

function player(g) {
  fighter(g, {
    width: 4.45, length: 4.95, color: teal, body: darkTeal, twin: true,
    wing: [[0.15, 0.52], [0.49, 0.30], [0.78, 0.04], [1, -0.38], [0.97, -0.54], [0.69, -0.48], [0.16, -0.20]],
    band: [[0.60, 0.15], [0.78, 0.002], [0.93, -0.28], [0.88, -0.44], [0.72, -0.41]],
  });
  g.oval(0, 0, 0.91, 0.91, ink, 0.67, 20);
  g.oval(0, 0, 0.75, 0.75, 0xff8e33, 0.70, 20);
}

function scout(g) {
  fighter(g, {
    width: 3.05, length: 3.45, color: red, body: darkRed,
    wing: [[0.10, 0.57], [0.60, 0.04], [1, -0.53], [0.84, -0.62], [0.18, -0.40]],
    band: [[0.55, 0.06], [0.68, -0.11], [0.52, -0.47], [0.36, -0.43]],
  });
}

function interceptor(g) {
  fighter(g, {
    width: 4.0, length: 3.7, color: orange, body: darkRed, twin: true,
    wing: [[0.17, 0.52], [0.46, 0.41], [0.95, -0.08], [1, -0.31], [0.74, -0.26], [0.22, -0.09]],
    band: [[0.59, 0.24], [0.73, 0.10], [0.71, -0.24], [0.54, -0.18]],
    rearWing: [[0.17, -0.13], [0.42, -0.29], [0.78, -0.86], [0.54, -0.79], [0.12, -0.52]],
  });
}

function shear(g) {
  fighter(g, {
    width: 3.55, length: 4.2, color: 0x70a83e, body: 0x376a37,
    wing: [[0.11, -0.16], [0.35, 0.04], [1, 0.86], [0.89, 0.47], [0.46, -0.13], [0.17, -0.34]],
    band: [[0.77, 0.59], [0.88, 0.70], [0.79, 0.35], [0.64, 0.17]],
    rearWing: [[0.10, 0.12], [0.34, -0.07], [0.94, -0.80], [0.69, -0.81], [0.17, -0.35]],
  });
}

function armoredDisc(g, radius, color, hub, segments) {
  g.oval(0, 0, radius, radius, ink, 0, 32);
  g.ring(0, 0, radius * 0.96, radius * 0.96, radius * 0.25, color, 0.10);
  g.ring(0, 0, radius * 0.88, radius * 0.88, radius * 0.035, cream, 0.13);
  for (let i = 0; i < segments; i++) {
    const step = Math.PI * 2 / segments;
    const center = (i + 0.5) * step;
    g.ring(0, 0, radius * 0.98, radius * 0.98, radius * 0.29, i % 2 ? gold : cream,
      0.17, center - step * 0.15, center + step * 0.15, 4);
    const polar = (r, angle) => [Math.cos(angle) * radius * r, Math.sin(angle) * radius * r];
    g.polygon([polar(0.49, center - step * 0.4), polar(0.72, center - step * 0.33),
      polar(0.85, center), polar(0.69, center + step * 0.27), polar(0.54, center + step * 0.35)],
      [ink, color, cream, color, ink], 0.20);
  }
  g.ring(0, 0, radius * 0.63, radius * 0.63, radius * 0.075, shadowGold, 0.22);
  g.oval(0, 0, radius * 0.53, radius * 0.53, darkTeal, 0.26, 22);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    const b = (i + 1) * Math.PI / 12;
    g.polygon([[-radius * 0.11, radius * 0.17, 0.32],
      [radius * 0.42 * Math.cos(a), radius * 0.40 * Math.sin(a), 0.28],
      [radius * 0.42 * Math.cos(b), radius * 0.40 * Math.sin(b), 0.28]], [hub, darkTeal, darkTeal]);
  }
  g.oval(-radius * 0.11, radius * 0.19, radius * 0.13, radius * 0.055, ivory, 0.33, 14);
}

function gunboat(g) {
  mirror(g, [[0.6, 1.7], [3.1, 2.7], [6.3, 2.1], [7.6, 0.1], [7.4, -1.0], [2.3, -1.5]], ink, 0.05);
  mirror(g, [[0.9, 1.55], [3.2, 2.48], [6.1, 1.84], [7.35, 0.1], [7.15, -0.72], [2.3, -1.22]], orange, 0.09);
  mirror(g, [[4.42, 2.22], [5.03, 2.10], [4.74, -0.85], [4.14, -0.96]], cream, 0.14);
  mirror(g, [[6.10, 1.84], [6.70, 1.05], [6.46, -0.81], [5.94, -0.87]], cream, 0.14);
  for (const side of [-1, 1]) {
    const x = 5 * side;
    g.roundBox(x, 0.36, 1.95, 4.65, 0.66, darkRed, 0.20);
    g.roundBox(x, 1.09, 1.7, 3.3, 0.60, cream, 0.24);
    g.roundBox(x, 2.32, 0.84, 3.52, 0.26, 0x26536c, 0.28);
    g.roundBox(x, 4.02, 0.96, 0.73, 0.19, ink, 0.32);
  }
  fuselage(g, 1.83, 6.2, orange);
}

function spindle(g) {
  g.roundBox(0, -2.6, 5.0, 5.6, 1.05, darkRed, 0.01);
  for (const side of [-1, 1]) nacelle(g, side * 2.45, 0.0, 1.1, 5.0, red);
  fuselage(g, 2.21, 8.6, red);
  g.oval(0, 0.3, 1.98, 1.98, ink, 0.63, 24);
  g.ring(0, 0.3, 1.82, 1.82, 0.40, gold, 0.64, 0, 2 * Math.PI, 24);
  g.roundBox(0, 0.94, 0.54, 1.82, 0.25, cream, 0.67);
  g.oval(0, 0.3, 0.75, 0.73, ivory, 0.70, 16);
}

function supply(g) {
  for (const side of [-1, 1]) {
    nacelle(g, side * 2.0, -2.45, 1.42, 2.64, gold, true);
    const x = side * 3.53;
    g.roundBox(x, -0.34, 2.62, 3.88, 0.67, shadowGold, 0.29);
    g.roundBox(x, -0.14, 2.33, 3.53, 0.55, gold, 0.32);
    for (const y of [-0.97, 0.0, 0.97]) {
      g.polygon([[x - 0.76, y - 0.20], [x - 0.40, y - 0.43], [x + 0.76, y + 0.22], [x + 0.42, y + 0.44]],
        ink, 0.35);
    }
  }
  g.roundBox(0, 0, 5.35, 6.48, 0.82, shadowGold, 0.56);
  g.roundBox(0, 0.12, 4.98, 5.85, 0.69, gold, 0.60);
  g.roundBox(0, 0, 4.42, 4.74, 0.44, cream, 0.64);
  g.roundBox(0, 0, 4.06, 4.40, 0.32, ink, 0.69);
  g.roundBox(0, 4.12, 1.62, 2.34, 0.42, cream, 0.60);
  g.roundBox(0, 4.77, 0.95, 1.86, 0.29, 0x284c60, 0.64);
  g.roundBox(0, 5.47, 1.18, 0.47, 0.17, ink, 0.66);
}

function cruiser(g) {
  g.roundBox(0, -0.4, 16.5, 1.95, 0.62, ink, 0.02);
  g.roundBox(0, -0.4, 15.7, 1.25, 0.45, shadowGold, 0.05);
  mirror(g, [[3.15, 0.85], [5.35, 3.03], [8.42, 3.67], [11.22, 3.18], [13.9, 0.72],
    [13.5, -1.05], [11.65, -2.7], [7.9, -3.12], [4.32, -2.48]], darkRed, 0.09);
  mirror(g, [[3.75, 0.72], [5.69, 2.78], [8.40, 3.35], [11.03, 2.97], [13.51, 0.67],
    [13.23, -0.99], [11.42, -2.42], [7.9, -2.91], [4.62, -2.14]], red, 0.13);
  mirror(g, [[5.7, 2.78], [8.36, 3.20], [10.11, -2.58], [8.62, -2.78]], cream, 0.17);
  for (const side of [-1, 1]) {
    const x = side * 8;
    const deck = [[9.6, 2.6], [10.9, 2.5], [13, 0.75], [12.8, -0.72], [11.25, -2.10], [10.3, -2.22]];
    g.polygon(deck.map(([u, v]) => [u * side, v]), [cream, red, darkRed, ink, darkRed, orange], 0.19);
    for (const y of [-0.64, -0.05, 0.54]) g.rect(side * 11.5 - 0.68, y, 1.36, 0.18, ink, 0.22);
    g.roundBox(x, 0.28, 1.82, 3.96, 0.51, darkRed, 0.22);
    g.roundBox(x, 0.68, 1.24, 2.69, 0.42, gold, 0.25);
    g.oval(x, -0.36, 0.45, 0.45, 0xff9653, 0.29, 14);
  }
  fuselage(g, 3.73, 7.55, red);
}

function carrier(g) {
  g.roundBox(0, 0, 19.40, 2.93, 0.88, ink, 0.05);
  g.roundBox(0, 0, 19.10, 1.83, 0.59, shadowGold, 0.08);
  armoredDisc(g, 7.05, teal, cream, 8);
  for (const side of [-1, 1]) {
    const x = side * 9;
    nacelle(g, x, 0, 7.3, 7.4, teal, false, 0.26);
    g.oval(x, 0.3, 1.52, 1.43, shadowGold, 0.39, 18);
    g.oval(x, 0.45, 1.20, 1.12, gold, 0.43, 18);
    g.oval(x, 0.66, 0.46, 0.36, ivory, 0.47, 14);
  }
}

function fortress(g) {
  g.roundBox(0, 0, 20.0, 12.0, 1.60, darkRed, 0.05);
  g.roundBox(0, 0, 19.5, 11.5, 1.42, red, 0.09);
  for (const side of [-1, 1]) {
    const x = side * 7.6;
    for (const end of [-1, 1]) {
      const brace = [[2.1, 5.55], [5.35, 5.55], [6.8, 3.75], [5.0, 2.35], [3.65, 3.64]];
      g.polygon(brace.map(([u, v]) => [u * side, v * end]), [cream, red, darkRed, ink, orange], 0.14);
    }
    g.roundBox(x, 0, 4.42, 10.8, 1.04, orange, 0.15);
    g.roundBox(x, 0, 4.47, 1.46, 0.28, cream, 0.20);
    for (const y of [-3.21, 3.21]) {
      g.roundBox(x, y, 2.75, 1.69, 0.47, darkRed, 0.23);
      g.roundBox(x, y, 1.86, 0.44, 0.17, gold, 0.26);
    }
  }
  for (const y of [-4.91, 4.91]) g.roundBox(0, y, 5.1, 1.52, 0.5, cream, 0.23);
  g.oval(0, 0, 4.46, 4.46, ink, 0.30, 32);
  g.ring(0, 0, 4.32, 4.32, 0.67, darkRed, 0.34);
  const blade = [[0.24, 0.36], [0.22, 1.99], [0.91, 3.11], [2.05, 3.56], [1.65, 2.66], [1.18, 1.24], [1.04, 0.30]];
  for (let turn = 0; turn < 4; turn++) {
    const angle = turn * Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    g.polygon(blade.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]),
      [shadowGold, cream, ivory, gold, shadowGold, 0xaf6031, ink], 0.43);
  }
  g.oval(0, 0, 1.41, 1.41, shadowGold, 0.47, 24);
  g.oval(0, 0, 1.04, 1.04, gold, 0.51, 20);
  g.oval(-0.20, 0.24, 0.36, 0.32, ivory, 0.55, 12);
}

function life(g) {
  g.polygon([[-2.62, 0.72], [2.62, 0.72], [2.22, -0.66], [0, -2.75], [-2.22, -0.66]], 0xa91f3c);
  g.oval(-1.31, 0.72, 1.41, 1.56, 0xa91f3c, 0.01, 20);
  g.oval(1.31, 0.72, 1.41, 1.56, 0xa91f3c, 0.01, 20);
  g.polygon([[-2.42, 0.77], [2.42, 0.77], [1.99, -0.53], [0, -2.39], [-1.99, -0.53]], 0xef3c45, 0.07);
  g.oval(-1.22, 0.83, 1.22, 1.36, 0xef3c45, 0.09, 20);
  g.oval(1.22, 0.83, 1.22, 1.36, 0xf44d50, 0.09, 20);
  g.oval(-1.59, 1.39, 0.53, 0.38, 0xffd3bc, 0.15, 14);
}

function gun(g) {
  for (const base of [-1.47, 0.60]) {
    mirror(g, [[0, base + 0.48], [2.30, base - 0.98], [2.30, base + 0.28], [0, base + 1.92]], shadowGold, 0);
    mirror(g, [[0, base + 1.78], [2.12, base + 0.24], [2.12, base - 0.69], [0, base + 0.81]], 0xffb128, 0.06);
    g.polygon([[-2.12, base + 0.24], [0, base + 1.78], [0, base + 1.48], [-2.12, base]], 0xffdf81, 0.1);
  }
}

function missile(g) {
  mirror(g, [[1.58, 0.24], [2.67, -1.66], [1.49, -1.45]], 0x10957f, 0.02);
  for (const x of [-0.97, 0.97]) {
    g.polygon([[x, 2.85], [x + 0.57, 2.04], [x + 0.68, 0.40], [x + 0.60, -1.62],
      [x, -2.60], [x - 0.60, -1.62], [x - 0.68, 0.40], [x - 0.57, 2.04]], 0x12616a, 0.09);
    g.oval(x, 0.27, 0.57, 2.04, 0x26d7ba, 0.13, 20);
    g.roundBox(x, -0.50, 1.16, 0.47, 0.12, cream, 0.18);
    g.oval(x - 0.24, 1.42, 0.16, 0.60, 0xc1fff1, 0.20, 12);
  }
}

function shield(g) {
  const crest = [[0, 0], [-2.59, 1.64], [-1.40, 1.90], [0, 2.85], [1.40, 1.90], [2.59, 1.64],
    [2.34, -0.68], [1.63, -1.77], [0, -2.80], [-1.63, -1.77], [-2.34, -0.68], [-2.59, 1.64]];
  g.polygon(crest, 0x6841aa);
  g.polygon(crest.map(([x, y]) => [x * 0.92, y * 0.91]), 0xdac0ff, 0.06);
  g.polygon(crest.map(([x, y]) => [x * 0.76, y * 0.75]), 0x8649db, 0.10);
  g.polygon([[0, 0], [0, 1.48], [0.48, 0.39], [1.43, 0], [0.48, -0.43], [0, -1.46], [-0.48, -0.43],
    [-1.43, 0], [-0.48, 0.39], [0, 1.48]], 0xf5e7ff, 0.14);
}

export const BATTLE_MODELS = {
  player, scout, interceptor, shear, guard: g => armoredDisc(g, 3.04, gold, teal, 4),
  gunboat, ringguard: g => armoredDisc(g, 6.15, teal, cream, 6), spindle, supply,
  cruiser, carrier, fortress, life, gun, missile, shield,
};
