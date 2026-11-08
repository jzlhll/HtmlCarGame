import { APP_VERSION, SHAPES, PIECE_COLORS, CLASSIC_PERIOD, PUZZLE_PERIOD } from './config.js';
import { Game } from './game.js';
import { BoardView } from './scene.js';
import { ClearEffects } from './clear-effects.js';
import { t, getLanguage, setLanguage, translatePage } from './i18n.js';
import { clearLegacySaves, readSave, saveGame, readPreferences, writePreferences } from './storage.js';

const $ = id => document.getElementById(id);
const preferences = readPreferences();
setLanguage(preferences.language);
const legacyCleanup = clearLegacySaves();
let mode = preferences.mode, soundEnabled = preferences.sound, showGhost = preferences.showGhost;
const sessions = new Map();
let game, view, effects, prepared = false, lastFrame = 0, frameId = 0;
let soundContext, toastTimer, messageTimer, lastHud = 0, previewKind = '';
let savedAt = 0, saveError = '', loadError = '';
const held = new Map();
const formatTime = value => {
  const seconds = Math.max(0, Math.ceil(value / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};

function toast(key, error = false, values = {}) {
  clearTimeout(toastTimer);
  $('toast').dataset.i18nDynamic = key;
  $('toast').dataset.i18nValues = JSON.stringify(values);
  $('toast').textContent = t(key, values);
  $('toast').classList.toggle('error', error);
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 7000 : 3200);
}

function tone(type) {
  if (!soundEnabled) return;
  try {
    soundContext ||= new (window.AudioContext || window.webkitAudioContext)();
    void soundContext.resume().catch(() => {});
    const now = soundContext.currentTime;
    const notes = type === 'clear' || type === 'starClear' ? [523, 659, 784] : type === 'speed' ? [440, 660] : type === 'completed' ? [523, 659, 784, 1046] : type === 'gameOver' ? [330, 220, 165] : [type === 'rotate' ? 440 : 200];
    notes.forEach((frequency, index) => {
      const oscillator = soundContext.createOscillator(), gain = soundContext.createGain();
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      oscillator.connect(gain); gain.connect(soundContext.destination);
      const start = now + index * 0.09;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.045, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      oscillator.start(start); oscillator.stop(start + 0.13);
    });
  } catch { /* 音频不可用时保留完整玩法。 */ }
}

function clearMessage() {
  clearTimeout(messageTimer);
  const notice = $('game-notice');
  notice.textContent = '';
  delete notice.dataset.i18nDynamic;
  delete notice.dataset.i18nValues;
}

function showMessage(key, values = {}) {
  clearMessage();
  const notice = $('game-notice');
  notice.dataset.i18nDynamic = key;
  notice.dataset.i18nValues = JSON.stringify(values);
  notice.textContent = t(key, values);
  messageTimer = setTimeout(clearMessage, 1700);
}

function persistPreferences() {
  const result = writePreferences({ mode, sound: soundEnabled, language: getLanguage(), showGhost });
  if (result.error) toast(result.error, true);
}

function updatePreferencesUi() {
  $('sound').setAttribute('aria-pressed', String(soundEnabled));
  $('sound').setAttribute('aria-label', t(soundEnabled ? 'soundDisable' : 'soundEnable'));
  $('sound').innerHTML = `♫ <span>${t(soundEnabled ? 'soundOn' : 'soundOff')}</span>`;
  $('language').textContent = getLanguage() === 'zh' ? 'EN' : '中文';
  $('language').setAttribute('aria-label', t('languageSwitch'));
  $('shadow-toggle').setAttribute('aria-checked', String(showGhost));
}

function updateLanguage() {
  translatePage();
  updatePreferencesUi();
  previewKind = '';
  if (game) updateHud();
  if (view) { view.dirty = true; view.draw(); }
}

function persist() {
  const result = saveGame(game);
  if (result.ok) { savedAt = result.savedAt; saveError = ''; loadError = ''; }
  else if (result.error) {
    const changed = saveError !== result.error;
    saveError = result.error;
    if (changed) toast(result.error, true);
  }
  return result.ok;
}

function clearInput() { held.clear(); }

function pause() {
  if (!game) return;
  clearInput();
  effects?.pause();
  if (game.state.status === 'playing') {
    game.state.status = 'paused'; game.revision++;
    persist();
  } else if (game.state.status === 'paused' && saveError) persist();
  if (frameId) cancelAnimationFrame(frameId);
  frameId = 0;
  updateHud(); view?.draw();
}

function start() {
  if (!prepared || $('restart-dialog').open) return;
  if (['gameOver', 'completed'].includes(game.state.status)) { newGame(); return; }
  if (game.state.status === 'playing') return;
  tone('start');
  effects?.resume();
  game.state.status = 'playing'; game.revision++;
  clearInput();
  persist();
  lastFrame = performance.now();
  updateHud();
  if (!frameId) frameId = requestAnimationFrame(frame);
}

function consumeEvents() {
  let checkpoint = false;
  for (const event of game.events.splice(0)) {
    if (event.type === 'clearEffect') {
      updateHud();
      effects?.play(event.cells);
      showMessage('clearNotice', { lines: event.lines, points: event.points });
      continue;
    }
    if (event === 'checkpoint') { checkpoint = true; continue; }
    if (['lock', 'clear', 'starClear', 'speed', 'completed', 'gameOver'].includes(event)) tone(event);
    if (event === 'speed') showMessage(mode === 'classic' ? 'levelNotice' : 'speedNotice', { level: game.state.level });
    if (event === 'noSpace') showMessage('noSpace');
  }
  if (checkpoint) persist();
}

function action(name) {
  if (game.state.status !== 'playing') return;
  if (name === 'left') game.move(-1);
  if (name === 'right') game.move(1);
  if (name === 'rotate' && game.rotate()) tone('rotate');
  if (name === 'drop') game.hardDrop();
  consumeEvents(); updateHud(); view.draw();
}

function frame(now) {
  frameId = 0;
  if (game.state.status !== 'playing') return;
  const elapsed = now - lastFrame;
  lastFrame = now;
  if (elapsed > 1500) { pause(); toast('interrupted'); return; }
  for (let remaining = elapsed; remaining > 0 && game.state.status === 'playing';) {
    const dt = Math.min(remaining, 16);
    for (const [name, key] of held) {
      if (name === 'soft') continue;
      key.elapsed += dt;
      while (key.elapsed >= key.next) { game.move(name === 'left' ? -1 : 1); key.next += 65; }
    }
    game.step(dt, held.has('soft'));
    remaining -= dt;
  }
  consumeEvents();
  if (now - lastHud > 100 || game.state.status !== 'playing') { updateHud(); lastHud = now; }
  view.draw();
  if (game.state.status === 'playing') frameId = requestAnimationFrame(frame);
  else { clearInput(); updateHud(); }
}

function updatePreview() {
  const kind = game.state.bonusPending ? 'bonus' : game.state.queue[0];
  if (previewKind === kind) return;
  previewKind = kind;
  const host = $('next-piece');
  host.replaceChildren();
  if (kind === 'bonus') {
    const star = document.createElement('span'); star.className = 'piece-star'; star.textContent = '★'; star.style.color = PIECE_COLORS.bonus; host.append(star);
  } else {
    const cells = SHAPES[kind][0], width = Math.max(...cells.map(cell => cell[0])) + 1, height = Math.max(...cells.map(cell => cell[1])) + 1;
    const grid = document.createElement('div'); grid.className = 'piece-grid'; grid.style.gridTemplateColumns = `repeat(${width}, 1fr)`;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const cell = document.createElement('span'); cell.className = 'piece-cell' + (cells.some(point => point[0] === x && point[1] === y) ? '' : ' empty'); grid.append(cell);
      cell.style.setProperty('--cell-color', PIECE_COLORS[kind]);
    }
    host.append(grid);
  }
  host.setAttribute('aria-label', t('nextPiece', { kind: kind === 'bonus' ? t('bonusName') : kind }));
}

function updateHud() {
  const s = game.state, playing = s.status === 'playing';
  $('score').textContent = String(s.score);
  $('lines').textContent = String(s.lines);
  $('progress-label').textContent = t(mode === 'classic' ? 'level' : 'challenge');
  $('progress-value').textContent = mode === 'classic' ? `${s.level} / 7` : '∞';
  $('time-label').textContent = t(mode === 'classic' ? 'timeLeft' : 'survivalTime');
  $('time-value').textContent = formatTime(mode === 'classic' ? CLASSIC_PERIOD - s.periodElapsed : s.elapsed);
  const period = mode === 'classic' ? CLASSIC_PERIOD : PUZZLE_PERIOD;
  $('time-progress').style.width = `${s.periodElapsed / period * 100}%`;
  $('pause').disabled = !prepared || !['playing', 'paused'].includes(s.status);
  $('pause').setAttribute('aria-label', t(playing ? 'pauseSave' : 'continue'));
  $('pause').innerHTML = `${playing ? 'Ⅱ' : '▷'} <span>${t(playing ? 'pause' : 'continue')}</span>`;
  $('overlay').hidden = playing;
  $('start').disabled = !prepared;
  const title = $('overlay-title'), description = $('overlay-description');
  $('overlay-icon').textContent = s.status === 'completed' ? '✳' : mode === 'classic' ? '▦' : '✦';
  if (s.status === 'ready') {
    title.textContent = t(mode === 'classic' ? 'readyClassicTitle' : 'readyPuzzleTitle');
    description.textContent = loadError ? t(loadError) : mode === 'classic' ? '' : t('readyPuzzleDescription');
  } else if (s.status === 'paused') {
    title.textContent = t('pausedTitle');
    description.textContent = t(saveError || (savedAt ? 'savedDescription' : 'continueDescription'));
  } else if (s.status === 'gameOver') {
    title.textContent = t('gameOverTitle');
    description.textContent = t('result', { score: s.score, lines: s.lines, time: formatTime(s.elapsed) });
  } else if (s.status === 'completed') {
    title.textContent = t('completedTitle');
    description.textContent = t('completedResult', { score: s.score, lines: s.lines });
  }
  const buttonKey = !prepared ? 'preparing' : s.status === 'paused' ? 'continue' : s.status === 'ready' ? loadError ? 'confirmStart' : 'start' : 'playAgain';
  $('start').innerHTML = `${t(buttonKey)} <span>→</span>`;
  $('overlay-hint').textContent = t(s.status === 'paused' ? 'enterContinue' : 'enterStart');
  updatePreview();
}

function selectMode(nextMode) {
  if (game && nextMode === mode) return;
  if (game) { pause(); sessions.set(mode, { game, savedAt, saveError, loadError }); }
  effects?.clear();
  clearMessage();
  mode = nextMode;
  let session = sessions.get(mode);
  if (!session) {
    const loaded = readSave(mode);
    session = { game: loaded.game || new Game(mode), savedAt: loaded.savedAt || 0, loadError: loaded.error || '', saveError: '' };
  }
  ({ game, savedAt, saveError, loadError } = session);
  previewKind = '';
  document.querySelectorAll('[data-mode]').forEach(button => {
    const selected = button.dataset.mode === mode;
    button.classList.toggle('selected', selected); button.setAttribute('aria-pressed', String(selected));
  });
  view?.setGame(game);
  updateHud(); view?.draw();
  persistPreferences();
}

function newGame() {
  if (!prepared) return;
  pause();
  $('restart-dialog').showModal();
}

$('restart-dialog').addEventListener('close', () => {
  clearInput();
  if ($('restart-dialog').returnValue !== 'restart') return;
  effects?.clear();
  clearMessage();
  game = new Game(mode);
  savedAt = 0; saveError = ''; loadError = ''; previewKind = '';
  sessions.set(mode, { game, savedAt, saveError, loadError });
  view.setGame(game);
  start();
});
$('start').addEventListener('click', () => {
  if (loadError) { newGame(); return; }
  start();
});
$('pause').addEventListener('click', () => game.state.status === 'playing' ? pause() : start());
$('new-game').addEventListener('click', newGame);
document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => selectMode(button.dataset.mode)));
$('sound').addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  updatePreferencesUi();
  persistPreferences();
  if (soundEnabled) tone('rotate');
});
$('language').addEventListener('click', () => {
  setLanguage(getLanguage() === 'zh' ? 'en' : 'zh');
  updateLanguage();
  persistPreferences();
});
$('shadow-toggle').addEventListener('click', () => {
  showGhost = !showGhost;
  view?.setGhostEnabled(showGhost);
  updatePreferencesUi();
  persistPreferences();
});
// 点击按钮不留下文本插入光标或鼠标焦点残留。
document.querySelectorAll('button').forEach(button => button.addEventListener('pointerdown', event => {
  if (event.button === 0) event.preventDefault();
}));
const keyActions = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'soft', ArrowUp: 'rotate', Space: 'drop' };
document.addEventListener('keydown', event => {
  if ($('restart-dialog').open || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.target.matches('input,select,textarea')) return;
  const name = keyActions[event.code];
  if (['Escape', 'Enter'].includes(event.code)) {
    event.preventDefault();
    if (event.repeat) return;
    if (game.state.status === 'playing') { if (event.code !== 'Enter') pause(); }
    else if (loadError) newGame(); else start();
    return;
  }
  if (!name) return;
  event.preventDefault();
  if (event.repeat || game.state.status !== 'playing') return;
  if (['left', 'right', 'soft'].includes(name)) {
    held.set(name, { elapsed: 0, next: 170, source: 'keyboard' });
  }
  action(name);
});
document.addEventListener('keyup', event => { const name = keyActions[event.code]; if (name && held.get(name)?.source === 'keyboard') held.delete(name); });
document.querySelectorAll('[data-action]').forEach(button => {
  const name = button.dataset.action;
  button.addEventListener('pointerdown', event => {
    event.preventDefault();
    if (game.state.status !== 'playing') return;
    button.setPointerCapture(event.pointerId);
    if (['left', 'right', 'soft'].includes(name)) held.set(name, { elapsed: 0, next: 170, source: event.pointerId });
    action(name);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, event => {
    if (held.get(name)?.source === event.pointerId) held.delete(name);
  });
  button.addEventListener('contextmenu', event => event.preventDefault());
});
window.addEventListener('blur', () => pause());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('pagehide', () => pause());
const mobileBrowser = Boolean(navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const compactViewport = matchMedia('(max-width: 700px), (pointer: coarse)');
function updateLayout() {
  const mobile = mobileBrowser || compactViewport.matches;
  document.documentElement.classList.toggle('touch-layout', mobile);
  document.documentElement.classList.toggle('portrait-info', mobile && window.innerHeight > window.innerWidth * 1.2);
  effects?.clear();
  view?.resize();
}
window.addEventListener('resize', updateLayout);
compactViewport.addEventListener('change', updateLayout);
updateLayout();
$('version').textContent = `v${APP_VERSION}`;
updateLanguage();
selectMode(mode);
if (legacyCleanup.error) toast(legacyCleanup.error, true);

async function prepare() {
  const began = performance.now();
  try {
    let previousVersion = null;
    try { previousVersion = localStorage.getItem('brick-time.prepared-version'); } catch { /* 存储不可用时仅完成本会话准备。 */ }
    if (previousVersion && previousVersion !== APP_VERSION) {
      $('overlay-title').textContent = t('upgrading');
      $('overlay-description').textContent = t('upgradeDescription');
    }
    effects = new ClearEffects($('scene'), $('score'));
    view = new BoardView($('scene'), game, showGhost);
    view.renderer.domElement.addEventListener('webglcontextlost', event => {
      event.preventDefault(); pause(); prepared = false; updateHud(); toast('contextLost', true);
    });
    view.renderer.domElement.addEventListener('webglcontextrestored', () => {
      prepared = true; view.dirty = true; view.lastRevision = -1; view.draw(); updateHud(); toast('contextRestored');
    });
    await view.prepare();
    try { localStorage.setItem('brick-time.prepared-version', APP_VERSION); }
    catch { toast('storageUnavailable', true); }
    prepared = true;
    updateHud();
    console.info('Board prepared ' + JSON.stringify({ milliseconds: Math.round(performance.now() - began), geometries: view.renderer.info.memory.geometries, calls: view.renderer.info.render.calls }));
  } catch (error) {
    console.error('Board preparation failed', error);
    $('overlay-title').textContent = t('renderFailedTitle');
    $('overlay-description').textContent = t('renderFailedDescription');
    $('start').textContent = t('renderUnavailable'); $('start').disabled = true;
    toast('renderFailed', true);
  }
}
void prepare();
