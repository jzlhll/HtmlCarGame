import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  url: { type: 'string', default: 'http://127.0.0.1:5182/city-builder/' },
  cdp: { type: 'string', default: 'http://127.0.0.1:9225/' },
  initial: { type: 'string' },
  'out-dir': { type: 'string' },
  seconds: { type: 'string', default: '600' },
  scenario: { type: 'string', default: 'route' },
  width: { type: 'string', default: '1440' },
  height: { type: 'string', default: '900' },
  dpr: { type: 'string', default: '1' },
  help: { type: 'boolean' },
} });
if (values.help || !values.initial || !values['out-dir']) {
  process.stdout.write('Usage: node scripts/benchmark-browser.mjs --initial <peak.json> --out-dir <directory> [--url <city-builder URL>] [--cdp <local Chrome DevTools URL>] [--seconds 600] [--scenario route|dawn]\n');
  process.exit(values.help ? 0 : 1);
}
const seconds = Number(values.seconds);
const scenario = values.scenario;
const width = Number(values.width);
const height = Number(values.height);
const dpr = Number(values.dpr);
assert.ok(Number.isSafeInteger(seconds) && seconds > 0);
assert.ok(['route', 'dawn'].includes(scenario));
assert.ok(scenario !== 'route' || seconds >= 5, 'A route sample must include five seconds after demolition');
assert.ok(Number.isSafeInteger(width) && width >= 641 && Number.isSafeInteger(height) && height >= 330);
assert.ok(dpr > 0);
const output = resolve(values['out-dir']);
const initial = resolve(values.initial);
const pageUrl = new URL(values.url);
pageUrl.searchParams.set('city', `city-${Date.now().toString(16)}`);
const loadedUrl = new URL('json/new?about:blank', values.cdp);
const tabResponse = await fetch(loadedUrl, { method: 'PUT' });
assert.ok(tabResponse.ok, 'Could not open a Chrome benchmark tab');
const target = await tabResponse.json();
const browser = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((accept, reject) => {
  browser.addEventListener('open', accept, { once: true });
  browser.addEventListener('error', reject, { once: true });
});

const wait = ms => new Promise(accept => setTimeout(accept, ms));
const jobs = new Map();
const parsedScripts = new Map();
let requestId = 0;
browser.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (message.method === 'Debugger.scriptParsed') {
    const { scriptId, url } = message.params;
    if (url.startsWith(`${pageUrl.origin}${pageUrl.pathname}`)) parsedScripts.set(url, scriptId);
  }
  const job = jobs.get(message.id);
  if (!job) return;
  jobs.delete(message.id);
  if (message.error) job.reject(new Error(message.error.message));
  else job.accept(message.result);
});
browser.addEventListener('close', () => {
  for (const job of jobs.values()) job.reject(new Error('Chrome target closed during the sample'));
  jobs.clear();
});
function request(method, params) {
  const id = ++requestId;
  return new Promise((accept, reject) => {
    jobs.set(id, { accept, reject });
    browser.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const { result, exceptionDetails } = await request('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
  return result.value;
}
const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

async function until(check, message, milliseconds = 10000, interval = 100) {
  const deadline = Date.now() + milliseconds;
  do {
    const result = await check();
    if (result) return result;
    await wait(interval);
  } while (Date.now() < deadline);
  throw new Error(message);
}

async function readSavedCity() {
  return evaluate(`(async () => {
    const storage = await import('./src/storage.js');
    const id = new URL(location.href).searchParams.get('city');
    const store = await storage.openCityStore(id);
    const city = await store.load();
    return city && storage.exportCitySnapshot(city);
  })()`);
}

async function captureLoadedScripts() {
  const directory = join(output, 'browser-source');
  const manifest = [];
  await request('Debugger.enable');
  try {
    for (const [url, scriptId] of parsedScripts) {
      const path = new URL(url).pathname.slice(pageUrl.pathname.length);
      if (!path.endsWith('.js')) continue;
      const { scriptSource } = await request('Debugger.getScriptSource', { scriptId });
      const destination = join(directory, path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, scriptSource);
      manifest.push({ path, sha256: createHash('sha256').update(scriptSource).digest('hex') });
    }
  } finally {
    await request('Debugger.disable');
  }
  assert.ok(manifest.some(item => item.path === 'src/simulation.js'));
  const scripts = join(directory, 'scripts');
  await mkdir(scripts, { recursive: true });
  await copyFile(new URL('./benchmark-compare.mjs', import.meta.url), join(scripts, 'benchmark-compare.mjs'));
  await writeFile(join(output, 'browser-source-sha256.json'), JSON.stringify(manifest, null, 2));
}

async function attachTrace(roadScenario) {
  await evaluate(`((roadScenario) => {
    const trace = { started: performance.now(), frames: [], operations: [], previous: 0 };
    window.benchmarkTrace = trace;
    document.addEventListener('visibilitychange', () => { trace.backgrounded ||= document.hidden; });
    const stepAt = () => Number(document.querySelector('#clock').dataset.step);
    function frame() {
      if (trace.finished) return;
      const now = performance.now();
      const step = stepAt();
      const tick = now - trace.started;
      trace.frames.push({ tick, elapsed: now - (trace.previous || trace.started), step });
      trace.previous = now;
      if (roadScenario && step >= 264 && !trace.zoomed) {
        trace.zoomed = true;
        for (let i = 0; i < 6; i++) document.querySelector('#zoom-in').click();
        trace.operations.push(['zoom-near', step]);
      }
      if (roadScenario && step >= 279 && !trace.returned) {
        trace.returned = true;
        document.querySelector('#reset-view').click();
        trace.operations.push(['zoom-overview', step]);
      }
      if (roadScenario && step >= 294 && !trace.repaired) {
        trace.repaired = true;
        const button = document.querySelector('#confirm-build');
        trace.operations.push(['repair', step, !button.disabled, document.querySelector('#preview-cost').textContent]);
        button.click();
        document.querySelector('#finish-tool').click();
      }
      if (trace.baseline && now - trace.baseline >= ${seconds * 1000}) {
        trace.finished = true;
        trace.endStep = step;
        document.querySelector('[data-speed="0"]').click();
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })(${roadScenario})`);
}

async function runClock(speed) {
  await evaluate(`(() => {
    window.benchmarkTrace.initialStep = Number(document.querySelector('#clock').dataset.step);
    window.benchmarkTrace.baseline = performance.now();
    document.querySelector('[data-speed="${speed}"]').click();
  })()`);
  await until(() => evaluate('window.benchmarkTrace.finished'), 'The foreground browser did not complete the sample', seconds * 1000 + 45000, Math.min(10000, seconds * 1000));
  return evaluate('window.benchmarkTrace');
}

async function startTrial() {
  await request('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  await request('Page.bringToFront');
  await request('Page.navigate', { url: pageUrl.href });
  await until(() => evaluate('document.querySelector("#start-status")?.hidden'), 'The benchmark page could not load');
  await click('#save-button');
  const { root } = await request('DOM.getDocument');
  const { nodeId } = await request('DOM.querySelector', { nodeId: root.nodeId, selector: '#import-file' });
  await request('DOM.setFileInputFiles', { nodeId, files: [initial] });
  await until(() => evaluate('!document.querySelector("#save-dialog").open'), 'The peak snapshot could not be imported');
  assert.equal(await evaluate('document.querySelector("#population").textContent'), '640 人');
  const hardware = await evaluate(`(() => {
    const canvas = document.querySelector('#viewport canvas');
    const gl = canvas.getContext('webgl2');
    const identity = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: identity ? gl.getParameter(identity.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      drawingWidth: canvas.width, drawingHeight: canvas.height, dpr: devicePixelRatio, ua: navigator.userAgent,
      visible: !document.hidden,
    };
  })()`);
  assert.ok(hardware.visible, 'The benchmark tab must remain visible');
  const { data } = await request('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(output, 'browser-benchmark.png'), Buffer.from(data, 'base64'));
  process.stdout.write(`Benchmark started with ${hardware.renderer}. Keep the Chrome tab in the foreground.\n`);

  if (scenario === 'dawn') {
    const step = await evaluate('Number(document.querySelector("#clock").dataset.step)');
    assert.equal((step + 720) % 2880, 719, 'The dawn sample requires the complete step before 06:00');
    await attachTrace(false);
    return { hardware, trace: await runClock(1) };
  }

  // 与专图初始镜头一致，将清单的切口格投影到真实点击坐标。
  const cut = await evaluate(`(async () => {
    const THREE = await import('./vendor/three/three.module.js');
    const box = document.querySelector('#viewport').getBoundingClientRect();
    const angle = -0.47;
    const span = 63;
    const vertical = span / box.width * box.height / 2;
    const camera = new THREE.OrthographicCamera(-span / 2, span / 2, vertical, -vertical, 0.1, 230);
    camera.position.set(32 + Math.sin(angle) * 68, 62.25, 30 + Math.cos(angle) * 68);
    camera.lookAt(new THREE.Vector3(32, 0.25, 30));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const point = new THREE.Vector3(33.5, 0.25, 15.5).project(camera);
    return { x: Math.round(box.x + (point.x * 0.5 + 0.5) * box.width), y: Math.round(box.y + (0.5 - point.y * 0.5) * box.height) };
  })()`);
  async function pick() {
    await request('Input.dispatchMouseEvent', { ...cut, type: 'mousePressed', button: 'left', clickCount: 1 });
    await request('Input.dispatchMouseEvent', { ...cut, type: 'mouseReleased', button: 'left', clickCount: 1 });
  }
  await click('#build-button');
  await click('[data-tool="demolish"]');
  await pick();
  assert.match(await evaluate('document.querySelector("#preview-cost").textContent'), /回收 30 元/);

  await attachTrace(true);
  await until(() => evaluate('window.benchmarkTrace.frames.length >= 2'), 'Could not record frames before demolition', 4000, 20);
  await evaluate(`(() => {
    const trace = window.benchmarkTrace;
    trace.operations.push(['demolish', Number(document.querySelector('#clock').dataset.step)]);
    trace.demolitionAt = performance.now();
    document.querySelector('#confirm-build').click();
    trace.demolitionDoneAt = performance.now();
  })()`);
  await click('#build-button');
  await click('[data-group="roads"]');
  await click('[data-tool="road"]');
  await pick();
  await pick();
  assert.equal(await evaluate('document.querySelector("#confirm-build").disabled'), false);
  return { hardware, trace: await runClock(3) };
}

function percentile(times, fraction) {
  if (!times.length) return null;
  const values = times.slice().sort((a, b) => a - b);
  return values[Math.ceil(values.length * fraction) - 1];
}

function summarize(hardware, trace) {
  const windows = [];
  const offset = trace.baseline - trace.started;
  const timings = frames => frames.map(frame => frame.elapsed);
  for (let start = 0; start + 60000 <= seconds * 1000; start += 60000) {
    const frames = trace.frames.filter(frame => frame.tick - offset >= start && frame.tick - offset < start + 60000);
    const first = frames[0];
    const last = frames.at(-1);
    assert.ok(first && last && last.tick > first.tick, `No foreground frames in window ${start / 60000 + 1}`);
    windows.push({ window: start / 60000 + 1, frameCount: frames.length, p95Ms: percentile(timings(frames), 0.95),
      maxMs: Math.max(...timings(frames)), speed: (last.step - first.step) / ((last.tick - first.tick) * 2880 / 240000) });
  }
  const steady = trace.frames.filter(frame => frame.tick >= offset && frame.tick - offset <= seconds * 1000);
  const cutStarted = trace.demolitionAt - trace.started;
  const cutFinished = cutStarted + 5000;
  const cut = scenario === 'route' ? trace.frames.filter(frame => frame.tick >= cutStarted && frame.tick - frame.elapsed <= cutFinished) : [];
  const dawn = steady.filter(({ step }) => {
    const time = ((step + 720) % 2880) / 2;
    return time >= 354 && time <= 366;
  });
  const committedDawn = scenario === 'dawn' ? steady.find(frame => frame.step > trace.initialStep) : null;
  return { seconds, scenario, hardware, operations: trace.operations, windows, backgrounded: Boolean(trace.backgrounded),
    finalStep: trace.endStep, demolitionAtMs: Number.isFinite(cutStarted) ? cutStarted : null,
    demolitionSynchronousMs: Number.isFinite(cutStarted) ? trace.demolitionDoneAt - trace.demolitionAt : null,
    steadyP95Ms: percentile(timings(steady), 0.95),
    postDemolitionP95Ms: percentile(timings(cut), 0.95), postDemolitionMaxMs: cut.length ? Math.max(...timings(cut)) : null,
    dawnStepCommitMs: committedDawn ? committedDawn.tick - offset : null,
    around0600P95Ms: percentile(timings(dawn), 0.95), around0600MaxMs: dawn.length ? Math.max(...timings(dawn)) : null,
    longFrames: steady.filter(frame => frame.elapsed >= 200) };
}

try {
  await mkdir(output, { recursive: true });
  const { hardware, trace } = await startTrial();
  await click('#save-button');
  await click('#save-now');
  const final = await until(async () => {
    const snapshot = await readSavedCity();
    return snapshot?.city.step === trace.endStep ? snapshot : null;
  }, 'The final complete simulation step was not saved');
  const report = summarize(hardware, trace);
  await copyFile(initial, join(output, 'browser-initial.json'));
  await writeFile(join(output, 'browser-final.json'), JSON.stringify(final));
  await writeFile(join(output, 'browser-sample.json'), JSON.stringify(report, null, 2));
  await captureLoadedScripts();
  process.stdout.write(`Benchmark ended at step ${report.finalStep}; saved ${report.windows.length} complete windows.\n`);
} finally {
  browser.close();
}
