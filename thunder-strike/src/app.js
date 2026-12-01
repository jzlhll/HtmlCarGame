import { FlightAudio } from './audio.js';
import { ENEMIES, GAME, SECTORS } from './config.js';
import { Game } from './game.js';
import { FlightInput } from './input.js';
import { clamp, routeEnd, ticks } from './route.js';
import { compareProgress, needsExactHp, progressText, Storage } from './storage.js';

const number = new Intl.NumberFormat('zh-CN');

const markup = `
  <div class="hangar">
    <aside class="sidebar left-panel" aria-label="游戏介绍">
      <section class="brief">
        <h2>星区航线</h2>
        <ol class="sectors">
          ${SECTORS.map(sector => `<li style="--sector: ${sector.accent}"><i></i><span>${sector.name}</span></li>`).join('')}
        </ol>
      </section>
      <section class="controls">
        <h2>飞行操作</h2>
        <div><kbd>WASD</kbd><kbd>↑ ↓ ← →</kbd><span>移动</span></div>
        <div><kbd>空格</kbd><kbd>Esc</kbd><span>暂停 / 继续</span></div>
        <p>触屏拖动战机。机身亮点是受击区。</p>
      </section>
    </aside>
    <div class="cockpit">
      <header id="flight-bar" class="flight-bar" aria-label="飞行状态" hidden>
        <span class="readout level" title="关数"><i aria-hidden="true">⚑</i><span class="sr-only">关数</span><b id="level"></b></span>
        <span class="readout life" title="生命"><i aria-hidden="true">♥</i><span class="sr-only">生命</span><b id="lives"></b></span>
        <div class="route">
          <span id="route-clock" class="readout" title="航线用时"><i aria-hidden="true">◷</i><span class="sr-only">航线用时</span><b id="route-time"></b></span>
          <span id="boss" class="readout" title="首领剩余耐久" hidden><i aria-hidden="true">◆</i><span id="boss-name" class="sr-only"></span><span class="sr-only">剩余耐久</span><b id="boss-health"></b></span>
          <span class="route-track" aria-hidden="true"><span class="route-fill" id="route-fill"></span></span>
        </div>
        <span class="readout score" title="得分"><i aria-hidden="true">★</i><span class="sr-only">得分</span><b id="score"></b></span>
        <button id="pause" class="pause" type="button" aria-label="暂停游戏" title="暂停（空格 / Esc）">
          <span class="pause-icon" aria-hidden="true"></span>
        </button>
      </header>
      <section class="frame" aria-label="战场">
        <canvas id="field" tabindex="-1" aria-label="战机及飞行场景"></canvas>
        <div class="view-grid" aria-hidden="true"></div>
        <div id="hud" class="hud" hidden>
          <div class="field-window">
            <span id="pickup-feedback" class="feedback" role="status" hidden></span>
            <div class="alert" id="alert" role="status" hidden></div>
          </div>
        </div>
        <section class="overlay" id="overlay" aria-label="游戏菜单">
          <div class="field-window panel-window">
            <div class="panel">
              <div class="hero-art" aria-hidden="true"><i></i><b></b></div>
              <p class="eyebrow" id="panel-label" hidden>验收对局</p>
              <h1 id="panel-title">雷霆突击</h1>
              <p class="panel-copy" id="panel-copy"></p>
              <p id="challenge" class="challenge" hidden></p>
              <div id="result" class="result" hidden></div>
              <div class="actions">
                <button id="primary" type="button" class="primary">开始出击</button>
                <button id="sound" type="button" class="secondary" aria-pressed="true">音效开启</button>
                <button id="end" type="button" class="secondary end" hidden>结束本局</button>
              </div>
              <p class="flight-guide" id="flight-guide"><span>方向键 / WASD 移动 · 空格暂停</span><span>拖动战机</span></p>
              <p id="storage" class="storage" role="status" hidden></p>
            </div>
          </div>
        </section>
      </section>
    </div>
    <aside class="sidebar right-panel" aria-label="战斗记录">
      <section class="records">
        <h2>飞行纪录</h2>
        <dl>
          <div><dt>单局最高分</dt><dd id="best-score">—</dd></div>
          <div><dt>最多突破</dt><dd id="best-clear">—</dd></div>
          <div><dt>历史最远</dt><dd id="best-progress">—</dd></div>
        </dl>
      </section>
      <section class="supplies">
        <h2>补给识别</h2>
        <div><i class="supply life" aria-hidden="true">♥</i> 血包</div>
        <div><i class="supply gun" aria-hidden="true">⇈</i> 主炮强化</div>
        <div><i class="supply missile" aria-hidden="true">▲</i> 跟踪弹舱</div>
        <div><i class="supply shield" aria-hidden="true">⬟</i> 无敌护盾</div>
      </section>
    </aside>
  </div>
`;

function format(value) {
  return number.format(value);
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function resultRow(label, value, isNew = false) {
  const row = document.createElement('div');
  const title = document.createElement('dt');
  const detail = document.createElement('dd');
  title.textContent = label;
  detail.textContent = value;
  if (isNew) {
    const badge = document.createElement('small');
    badge.textContent = '新纪录';
    detail.append(badge);
  }
  row.append(title, detail);
  return row;
}

export function mount({ development = false, options = {}, errors = [] } = {}) {
  const app = document.querySelector('#app');
  app.innerHTML = markup;
  const $ = id => document.getElementById(id);
  const field = $('field');
  const primary = $('primary');
  const overlay = $('overlay');
  const hud = $('hud');
  const flightBar = $('flight-bar');
  const pauseButton = $('pause');
  const store = new Storage({ development });
  const audio = new FlightAudio(store.settings.sound);
  const devSummary = development ? Object.entries(options).map(([key, value]) => key + '=' + value).join(' · ') : '';
  let diagnostics;
  let game;
  let scene;
  let prepared;
  let baseline;
  let view = 'title';
  let raf = null;
  let previous = null;
  let accumulator = 0;
  let alpha = 1;
  let contextLost = false;
  let cacheStatus = '';
  let upgrading = !errors.length && store.hasUpgrade();
  let statsAt = 0;
  let p95;
  const intervals = new Float64Array(180);
  let intervalCount = 0;
  let intervalIndex = 0;

  const input = new FlightInput(field, () => game, () => view === 'play', togglePause, development ? retryWave : null);
  if (development) {
    app.classList.add('development');
    diagnostics = document.createElement('div');
    diagnostics.className = 'diagnostics';
    diagnostics.hidden = true;
    diagnostics.setAttribute('aria-label', '验收数据');
    $('alert').after(diagnostics);
  }
  $('panel-label').hidden = !development;
  updateSound();
  updateRecords();
  showTitle();
  primary.addEventListener('click', () => {
    if (view === 'pause') resume();
    else if (view === 'title' || view === 'ended' || view === 'error') begin();
  });
  $('end').addEventListener('click', () => {
    if (view !== 'pause') return;
    audio.unlock();
    game.end();
    presentEvents();
  });
  $('sound').addEventListener('click', () => {
    store.setSound(!store.settings.sound);
    audio.setEnabled(store.settings.sound);
    updateSound();
    updateStorage();
  });
  pauseButton.addEventListener('click', togglePause);
  window.addEventListener('blur', () => {
    if (view === 'play') pause(false);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (view === 'play') pause(false);
      else audio.stop();
    }
  });
  const resize = () => {
    if (!scene || contextLost) return;
    scene.resize();
    if (game && scene.fieldWidth !== game.halfWidth * 2) {
      input.clearPointer();
      game.setFieldWidth(scene.fieldWidth);
    }
    if (view !== 'play') scene.draw(game, alpha);
  };
  let displayResolution;
  function updateDisplayScale() {
    const displayDpr = window.devicePixelRatio || 1;
    app.style.setProperty('--display-dpr', String(displayDpr));
    displayResolution?.removeEventListener('change', updateDisplayScale);
    displayResolution = window.matchMedia(`(resolution: ${displayDpr}dppx)`);
    displayResolution.addEventListener('change', updateDisplayScale);
    resize();
  }
  updateDisplayScale();
  new ResizeObserver(resize).observe(field);
  window.addEventListener('resize', resize);
  field.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    if (view === 'play') pause(false);
    if (view === 'pause') {
      primary.disabled = true;
      setText($('panel-copy'), '正在等候浏览器恢复绘图环境。');
    }
  });
  field.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    if (view === 'pause') {
      primary.disabled = false;
      setText($('panel-copy'), devSummary);
      resize();
    }
  });
  if (upgrading) {
    showLoading('版本升级', '读取当前版本的资源配方');
    prepare().then(() => {
      upgrading = false;
      showTitle();
    }).catch(showError);
  }

  function updateSound() {
    const button = $('sound');
    button.setAttribute('aria-pressed', String(store.settings.sound));
    setText(button, store.settings.sound ? '音效开启' : '音效关闭');
  }

  function updateStorage() {
    const node = $('storage');
    const message = !store.available ? '本地存储不可用，设置和成绩仅在本页保留。' : cacheStatus;
    node.hidden = !message;
    if (message) setText(node, message);
  }

  function updateRecords() {
    const records = development ? null : store.latestRecords();
    setText($('best-score'), records?.progress ? format(records.score) : '—');
    setText($('best-clear'), records?.progress ? format(records.cleared) + ' 关' : '—');
    setText($('best-progress'), records?.progress ? progressText(records.progress, true) : '—');
    updateStorage();
    return records;
  }

  function showTitle() {
    view = 'title';
    hud.hidden = true;
    flightBar.hidden = true;
    overlay.hidden = false;
    overlay.dataset.view = view;
    $('end').hidden = true;
    $('result').hidden = true;
    $('flight-guide').hidden = development;
    $('challenge').hidden = development || !store.records.progress;
    if (!$('challenge').hidden) setText($('challenge'), '挑战目标 · ' + progressText(store.records.progress, true));
    setText($('panel-title'), '雷霆突击');
    setText($('panel-copy'), errors.length ? errors.join('；') : devSummary);
    setText(primary, '开始出击');
    primary.disabled = Boolean(errors.length);
  }

  function showLoading(title, detail) {
    view = 'loading';
    hud.hidden = true;
    flightBar.hidden = true;
    overlay.hidden = false;
    overlay.dataset.view = view;
    $('result').hidden = true;
    $('challenge').hidden = true;
    $('flight-guide').hidden = true;
    $('end').hidden = true;
    setText($('panel-title'), title);
    setText($('panel-copy'), detail);
    primary.disabled = true;
    setText(primary, '准备中');
  }

  function showError(error) {
    view = 'error';
    overlay.hidden = false;
    overlay.dataset.view = view;
    hud.hidden = true;
    console.error('Thunder Strike preparation failed', error);
    setText($('panel-title'), '准备失败');
    setText($('panel-copy'), '无法准备 WebGL 战场。请确认浏览器支持 WebGL 2 后重试。');
    setText(primary, '重新准备');
    primary.disabled = false;
  }

  function prepare() {
    if (prepared) return prepared;
    const started = performance.now();
    prepared = (async () => {
      const { FlightScene } = await import('./scene.js');
      scene = new FlightScene(field);
      const assets = await scene.prepare(detail => setText($('panel-copy'), detail));
      if (assets.persistent) store.completePreparation();
      else cacheStatus = '资源缓存仅在本次会话可用。';
      updateStorage();
      if (development) console.info('Thunder Strike resources prepared', {
        milliseconds: Math.round(performance.now() - started), cacheHits: assets.hits,
        gpuWarmupMs: Math.round(assets.gpuMs), persistent: assets.persistent,
      });
    })().catch(error => {
      scene?.dispose();
      scene = null;
      prepared = null;
      throw error;
    });
    return prepared;
  }

  async function begin() {
    if (errors.length) return;
    audio.unlock();
    const upgradeOnly = upgrading;
    showLoading(upgradeOnly ? '版本升级' : '出击准备', '读取星区资源');
    try {
      await prepare();
    } catch (error) {
      showError(error);
      return;
    }
    if (upgradeOnly) {
      upgrading = false;
      showTitle();
      return;
    }
    baseline = updateRecords();
    if (game) game.reset(options);
    else game = new Game({ ...options, development, fieldWidth: scene.fieldWidth });
    intervalCount = intervalIndex = statsAt = 0;
    updateHud();
    if (document.hidden || contextLost) {
      pause(false);
      return;
    }
    resume();
  }

  function resetClock() {
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    previous = null;
    accumulator = 0;
    alpha = 1;
    input.clear();
    game?.syncPoses();
  }

  function resume() {
    if (!game || document.hidden || contextLost) return;
    audio.unlock();
    resetClock();
    view = 'play';
    overlay.hidden = true;
    hud.hidden = false;
    flightBar.hidden = false;
    pauseButton.disabled = false;
    updateHud();
    field.focus({ preventScroll: true });
    const { left, top, width, height } = field.getBoundingClientRect();
    const x = left + (game.player.x / (game.halfWidth * 2) + 0.5) * width;
    const y = top + (0.5 - game.player.y / GAME.height) * height;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const dx = x < 24 || x > viewportWidth - 24 ? x - viewportWidth / 2 : 0;
    const dy = y < flightBar.getBoundingClientRect().bottom + 24 || y > viewportHeight - 24
      ? y - viewportHeight * 0.72 : 0;
    if (dx || dy) window.scrollBy(dx, dy);
    raf = requestAnimationFrame(frame);
  }

  function pause(focus = true) {
    if (!game) return;
    resetClock();
    audio.stop();
    view = 'pause';
    hud.hidden = false;
    flightBar.hidden = false;
    overlay.hidden = false;
    overlay.dataset.view = view;
    pauseButton.disabled = true;
    $('end').hidden = false;
    $('result').hidden = true;
    $('challenge').hidden = true;
    $('flight-guide').hidden = true;
    setText($('panel-title'), '飞行暂停');
    setText($('panel-copy'), contextLost ? '正在等候浏览器恢复绘图环境。' : devSummary);
    setText(primary, '继续飞行');
    primary.disabled = contextLost;
    if (!contextLost) scene.draw(game, alpha);
    if (focus && !contextLost) primary.focus({ preventScroll: true });
  }

  function togglePause() {
    if (view === 'play') pause();
    else if (view === 'pause') resume();
    else return false;
    return true;
  }

  function retryWave() {
    if (!game || !['play', 'pause', 'ended'].includes(view) || !game.retryWave()) return false;
    audio.stop();
    if (!contextLost) resume();
    return true;
  }

  function updateHud() {
    const { player, route, boss, phase, visualTick, routeTick } = game;
    const bossBar = $('boss');
    const alert = $('alert');
    setText($('level'), String(route.level));
    setText($('lives'), String(player.lives));
    setText($('score'), String(game.score));
    const feedback = $('pickup-feedback');
    feedback.hidden = !game.feedback;
    if (game.feedback) setText(feedback, game.feedback.description);
    bossBar.hidden = phase !== 'boss' || !boss?.vulnerable;
    $('route-clock').hidden = !bossBar.hidden;
    let progress;
    if (bossBar.hidden) {
      const time = Math.min(routeEnd, routeTick);
      const seconds = Math.floor(time / ticks(1));
      setText($('route-time'), Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'));
      progress = time / routeEnd;
    } else {
      progress = Math.max(0, boss.hp / boss.maxHp);
      setText($('boss-name'), ENEMIES[boss.type].name);
      setText($('boss-health'), Math.ceil(progress * 100) + '%');
    }
    $('route-fill').style.transform = 'scaleX(' + progress + ')';
    const breakthrough = phase === 'transition';
    const warning = phase === 'boss' && !boss?.vulnerable;
    alert.hidden = !breakthrough && !warning;
    alert.classList.toggle('success', breakthrough);
    if (breakthrough) setText(alert, '第 ' + route.level + ' 关突破');
    else if (warning) setText(alert, ENEMIES[boss.type].name + '来袭');
    if (diagnostics) {
      diagnostics.hidden = false;
      if (!statsAt || visualTick < statsAt || visualTick - statsAt >= 15) {
        statsAt = visualTick;
        const samples = intervals.slice(0, intervalCount).sort();
        p95 = samples[Math.ceil(samples.length * 0.95) - 1];
      }
      const { activeBullets, highWater, failed } = game.stats;
      const immune = Math.max(0, player.invulnerableUntil - visualTick, player.shieldUntil - visualTick);
      setText(diagnostics, 'R 重开波次 · 敌弹 ' + activeBullets + '/' + GAME.maxEnemyBullets
        + ' · 峰值 ' + highWater + ' · 失败 ' + failed + '\n绘制 ' + (scene?.drawCalls ?? 0)
        + ' · 敌弹 ' + (scene?.projectileCalls ?? 0) + ' · P95 ' + (p95?.toFixed(1) ?? '—')
        + ' ms · DPR ' + (scene?.dpr.toFixed(2) ?? '—') + '\n航线步 ' + routeTick
        + ' · 击破 ' + game.kills + ' · 无敌 ' + immune + ' 步\n位置 '
        + player.x.toFixed(1) + ', ' + player.y.toFixed(1));
    }
  }

  function showResult(report) {
    resetClock();
    view = 'ended';
    overlay.hidden = false;
    overlay.dataset.view = view;
    flightBar.hidden = true;
    hud.hidden = true;
    $('end').hidden = true;
    $('flight-guide').hidden = true;
    primary.disabled = false;
    setText(primary, '再来一局');
    setText($('panel-title'), report.reason);
    setText($('panel-copy'), report.source || '本局成绩');
    const result = $('result');
    result.hidden = false;
    const details = document.createElement('dl');
    const saved = development ? null : store.saveResult(report);
    const exact = Boolean(baseline && needsExactHp(report.progress, baseline.progress));
    details.append(
      resultRow('本局进度', progressText(report.progress, exact), Boolean(baseline && compareProgress(report.progress, baseline.progress) > 0)),
      resultRow('已突破', format(report.cleared) + ' 关', Boolean(baseline && report.cleared > baseline.cleared)),
      resultRow('得分', format(report.score), Boolean(baseline && report.score > baseline.score)),
      resultRow('击破', format(report.kills) + ' 架'),
    );
    if (saved?.progress) {
      details.append(resultRow('历史最远', progressText(saved.progress, exact)));
      if (exact && compareProgress(report.progress, baseline.progress) > 0) {
        details.append(resultRow('上次最远', progressText(baseline.progress, true)));
      }
    }
    result.replaceChildren(details);
    const goal = $('challenge');
    goal.hidden = !saved?.progress;
    if (saved?.progress) setText(goal, '下次挑战 · ' + progressText(saved.progress, true));
    updateRecords();
    primary.focus({ preventScroll: true });
  }

  function presentEvents() {
    const events = game.takeEvents();
    audio.play(events);
    for (const event of events) {
      if (event.sound === 'breakthrough' && !development) {
        store.saveResult(event.detail);
        updateRecords();
      } else if (event.sound === 'death' || event.sound === 'confirm') {
        showResult(event.detail);
      }
    }
  }

  function frame(now) {
    raf = null;
    if (view !== 'play') return;
    let rawElapsed = 0;
    if (previous !== null) {
      rawElapsed = Math.max(0, now - previous);
      intervals[intervalIndex] = rawElapsed;
      intervalIndex = (intervalIndex + 1) % intervals.length;
      intervalCount = Math.min(intervals.length, intervalCount + 1);
    }
    previous = now;
    accumulator += clamp(rawElapsed / 1000, 0, GAME.maxFrame);
    let steps = 0;
    const maxSteps = Math.round(GAME.maxFrame / GAME.step);
    while (accumulator >= GAME.step - 1e-9 && steps < maxSteps && !game.result) {
      const level = game.route.level;
      game.step(input.read());
      accumulator = Math.max(0, accumulator - GAME.step);
      steps++;
      if (level !== game.route.level) {
        accumulator = 0;
        previous = null;
        game.syncPoses();
        break;
      }
    }
    alpha = previous === null ? 1 : clamp(accumulator / GAME.step, 0, 1);
    scene.draw(game, alpha);
    updateHud();
    presentEvents();
    if (view === 'play') raf = requestAnimationFrame(frame);
  }
}
