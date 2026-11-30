import { APP_VERSION, ENEMIES, GAME, RECORD_FORMAT_VERSION, SECTORS, SETTINGS_FORMAT_VERSION } from './config.js';
import { sectorIndexFor } from './route.js';

const prefix = 'thunder-strike:';
const recordsPrefix = prefix + 'records:v';
const recordsKey = recordsPrefix + RECORD_FORMAT_VERSION;
const settingsPrefix = prefix + 'settings:v';
const programKey = prefix + 'program-version';
const phaseOrder = { route: 0, boss: 1, clear: 2 };
const emptyRecords = { progress: null, cleared: 0, score: 0 };
const emptySettings = { sound: true };

function integer(value, minimum = 0) {
  return Number.isSafeInteger(value) && value >= minimum;
}

function levelNumber(value, minimum = 0) {
  return typeof value === 'bigint' ? value >= minimum : integer(value, minimum);
}

function validProgress(progress) {
  if (progress === null) return true;
  if (!progress || !levelNumber(progress.level, 1)) return false;
  if (progress.phase === 'route') return integer(progress.seconds) && progress.seconds <= GAME.routeSeconds;
  if (progress.phase === 'boss') {
    return Number.isFinite(progress.hp) && progress.hp >= 0 && integer(progress.maxHp, 1) && progress.hp <= progress.maxHp;
  }
  return progress.phase === 'clear';
}

function validRecords(records) {
  return records && validProgress(records.progress) && levelNumber(records.cleared) && integer(records.score);
}

function validSettings(settings) {
  return settings && typeof settings.sound === 'boolean';
}

// 从格式 1 开始保存完整进度。新增格式时在此登记从上一个版本起的逐版转换。
const recordMigrations = new Map();
const settingMigrations = new Map();

function readVersioned(storage, keyPrefix, version, validate, migrations, fallback) {
  const currentKey = keyPrefix + version;
  const current = storage.read(currentKey);
  if (validate(current)) return current;
  for (let from = version - 1; from >= 1; from--) {
    const oldKey = keyPrefix + from;
    let value = storage.read(oldKey);
    if (value === null) continue;
    for (let step = from; step < version && value !== null; step++) value = migrations.get(step)?.(value) ?? null;
    if (!validate(value)) continue;
    if (storage.write(currentKey, value) && validate(storage.read(currentKey))) storage.remove(oldKey);
    return value;
  }
  return { ...fallback };
}

export function compareProgress(candidate, current) {
  if (!candidate) return current ? -1 : 0;
  if (!current) return 1;
  if (candidate.level > current.level) return 1;
  if (candidate.level < current.level) return -1;
  const order = phaseOrder[candidate.phase] - phaseOrder[current.phase];
  if (order) return Math.sign(order);
  if (candidate.phase === 'route') return Math.sign(candidate.seconds - current.seconds);
  if (candidate.phase === 'boss') {
    return Math.sign(current.hp * candidate.maxHp - candidate.hp * current.maxHp);
  }
  return 0;
}

function combineRecords(first, second) {
  return {
    progress: compareProgress(second.progress, first.progress) > 0 ? second.progress : first.progress,
    cleared: first.cleared > second.cleared ? first.cleared : second.cleared,
    score: Math.max(first.score, second.score),
  };
}

function percentage(progress) {
  return Math.ceil(progress.hp * 100 / progress.maxHp);
}

export function needsExactHp(first, second) {
  return first?.phase === 'boss' && second?.phase === 'boss' && first.level === second.level
    && percentage(first) === percentage(second) && compareProgress(first, second) !== 0;
}

export function progressText(progress, exact = false) {
  const base = '第 ' + progress.level + ' 关 · ';
  if (progress.phase === 'route') return base + '航线 ' + progress.seconds + ' / ' + GAME.routeSeconds + ' 秒';
  if (progress.phase === 'clear') return base + '已突破';
  const sector = SECTORS[sectorIndexFor(progress.level)];
  const health = percentage(progress) + '%' + (exact ? '（' + progress.hp + '/' + progress.maxHp + '）' : '');
  return base + ENEMIES[sector.boss].name + '剩余 ' + health + ' 耐久';
}

export class Storage {
  constructor({ development = false } = {}) {
    this.available = true;
    this.records = development ? { ...emptyRecords } : this.readRecords();
    this.settings = readVersioned(this, settingsPrefix, SETTINGS_FORMAT_VERSION, validSettings, settingMigrations, emptySettings);
    if (!development) {
      window.addEventListener('storage', event => {
        if (event.key !== recordsKey || event.newValue === null) return;
        const external = parse(event.newValue);
        if (validRecords(external)) this.saveResult(external);
      });
    }
  }

  read(key) {
    try {
      return parse(localStorage.getItem(key));
    } catch {
      this.available = false;
      return null;
    }
  }

  write(key, value) {
    try {
      const data = JSON.stringify(value, (_, field) => typeof field === 'bigint' ? field.toString() : field);
      localStorage.setItem(key, data);
      return localStorage.getItem(key) === data;
    } catch {
      this.available = false;
      return false;
    }
  }

  remove(key) {
    try { localStorage.removeItem(key); } catch { this.available = false; }
  }

  readRecords() {
    return readVersioned(this, recordsPrefix, RECORD_FORMAT_VERSION, validRecords, recordMigrations, emptyRecords);
  }

  latestRecords() {
    this.records = combineRecords(this.records, this.readRecords());
    return this.records;
  }

  saveResult(result) {
    const stored = this.readRecords();
    this.records = combineRecords(combineRecords(this.records, stored), result);
    if (compareProgress(this.records.progress, stored.progress) > 0 || this.records.cleared > stored.cleared || this.records.score > stored.score) {
      this.write(recordsKey, this.records);
    }
    return this.records;
  }

  setSound(sound) {
    this.settings = { sound };
    this.write(settingsPrefix + SETTINGS_FORMAT_VERSION, this.settings);
  }

  hasUpgrade() {
    const previous = this.read(programKey);
    return typeof previous === 'string' && previous !== APP_VERSION;
  }

  completePreparation() {
    return this.write(programKey, APP_VERSION);
  }
}

function parse(value) {
  try {
    return JSON.parse(value, (key, field) => {
      if ((key === 'level' || key === 'cleared') && typeof field === 'string' && /^\d+$/.test(field)) {
        const exact = BigInt(field);
        return exact > Number.MAX_SAFE_INTEGER ? exact : Number(exact);
      }
      return field;
    });
  } catch {
    return null;
  }
}
