import { mount } from './app.js';
import { PLAYER, WEAPONS } from './config.js';

const fields = {
  level: [1, 1, Number.MAX_SAFE_INTEGER],
  boss: [0, 0, 2],
  lives: [PLAYER.lives, 1, PLAYER.maxLives],
  gun: [1, 1, WEAPONS.gun.maxLevel],
  missile: [0, 0, WEAPONS.missile.maxLevel],
};
const query = new URLSearchParams(location.search);
const options = {};
const errors = [];
for (const [key, [fallback, minimum, maximum]] of Object.entries(fields)) {
  const legacy = key === 'missile' && !query.has(key) && query.has('ammo');
  const name = legacy ? 'ammo' : key;
  const raw = query.get(name);
  const value = raw === null ? fallback : Number(raw);
  const limit = legacy ? 24 : maximum;
  if ((raw !== null && !/^\d+$/.test(raw)) || !Number.isSafeInteger(value) || value < minimum || value > limit) {
    errors.push(name + ' 应为 ' + minimum + '–' + limit + ' 之间的整数');
  } else {
    options[key] = legacy ? Math.ceil(value / 12) : value;
  }
}
mount({ development: true, options, errors });
