// One visit of the game for way-back.spec-node.mjs, in a worker of its own (a page's modules start anew): the real frame-rate
// watch and the real choice of the level, with a made-up screen, clock and localStorage. No picture is drawn. The worker does
// not end by itself: the spec ends it when it has the answer.
import { parentPort, workerData } from 'node:worker_threads';

const { stored, gpu, search = '', state = null, visit } = workerData;
const storage = new Map(stored), classes = new Set(), pages = {}, frames = [];
let now = 0, focus = true;
const url = new URL(`https://game.test/${search ? `?${search}&` : '?'}gpu=${encodeURIComponent(gpu)}&thrift=0&lookAround=0&shaderGate=0&texGate=0&hiddenSkip=0&sameWrites=0&shadowProxy=0`);
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
set('window', globalThis); set('location', url); set('innerWidth', 1200); set('innerHeight', 800); set('devicePixelRatio', 2);
set('navigator', { vendor: 'Apple Computer, Inc.', userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0, hardwareConcurrency: 8 });
set('localStorage', { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) });
set('history', { state, replaceState(s, _, path) { this.state = s; if (path) url.href = new URL(path, url).href; } });
set('HTMLCanvasElement', class { getContext() { return null; } });
set('addEventListener', (type, run) => { (pages[type] ??= []).push(run); });
set('requestAnimationFrame', (run) => { frames.push(run); });
set('document', { hidden: false, hasFocus: () => focus, addEventListener() {}, getElementById: () => null, createElement: () => new HTMLCanvasElement(), body: { classList: { contains: (c) => classes.has(c), add: (c) => classes.add(c) } } });

const { pageQuality } = await import('../load-time/quality.js');
const { installAirPerf } = await import('./governor.js');
const { lookSettings } = await import('../look/settings.js');
let ratio = 1.5, programs = [{ id: 200 }];
const canvas = new EventTarget();
const renderer = {
  domElement: canvas,
  info: { get programs() { return programs; } }, getContext: () => null, extensions: { get: () => null }, shadowMap: {},
  getPixelRatio: () => ratio, setPixelRatio(r) { ratio = r; }, setSize() {},
};
const look = { settings: lookSettings(pageQuality.level), setLevel(next) { this.settings = structuredClone(next); } };
const began = { ratio, msaa: look.settings.msaa, ao: look.settings.ao.on };
const watch = installAirPerf({ renderer, look });

/** `seconds` of frames of `ms` each; `news`: a new graphics program each second. */
function run({ seconds, ms, news = false }) {
  for (let left = seconds * 1000, second = 0; left > 0; left -= ms, second += ms) {
    if (news && second >= 1000) { second = 0; programs = [...programs, { id: programs.at(-1).id + 1 }]; }
    now += ms;
    for (const f of frames.splice(0)) f(now);
  }
}
const log = [];
for (const part of visit) {
  if (part.shows) classes.add('city-ready').add('city-shown');
  if (part.plays) classes.add('playing');
  if (part.focus !== undefined) focus = part.focus;
  if (part.seconds) run(part);
  if (part.graphicsStop) canvas.dispatchEvent(new Event('webglcontextlost'));
  if (part.note) log.push({ note: part.note, ratio, msaa: look.settings.msaa, ao: look.settings.ao.on, steps: [...watch.steps], level: storage.get('fogcity.quality.auto') ?? null });
  if (part.ends) for (const leave of pages.pagehide ?? []) leave();
}
parentPort.postMessage({ level: pageQuality.level, source: pageQuality.source, search: url.search, state: history.state, began, log, stored: [...storage] });
