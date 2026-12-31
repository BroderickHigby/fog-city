// One visit of the game for way-back.spec-node.mjs, in a worker of its own (a page's modules start anew): the real frame-rate
// watch and the real choice of the level, with a made-up screen, clock and localStorage. No picture is drawn. The worker does
// not end by itself: the spec ends it when it has the answer.
import { parentPort, workerData } from 'node:worker_threads';

const { stored, gpu, search = '', state = null, visit, firstPage = false, touch = 0, platform = 'MacIntel', refuses = false } = workerData; // (touch: as many fingers as an iPad. refuses: a browser that keeps nothing)
const storage = new Map(stored), classes = new Set(), pages = {}, seen = {}, frames = [];
let now = 0, focus = true, hidden = false, looks = firstPage; // (looks: somebody has the first page before them, and did not press yet)
const url = new URL(`https://game.test/${search ? `?${search}&` : '?'}gpu=${encodeURIComponent(gpu)}&thrift=0&lookAround=0&shaderGate=0&texGate=0&hiddenSkip=0&sameWrites=0&shadowProxy=0`);
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
set('window', globalThis); set('location', url); set('innerWidth', 1200); set('innerHeight', 800); set('devicePixelRatio', 2);
set('performance', { now: () => now });
set('navigator', { vendor: 'Apple Computer, Inc.', userAgent: platform === 'MacIntel' ? 'Macintosh' : platform, platform, maxTouchPoints: touch, hardwareConcurrency: 8 });
const kept = () => { if (refuses) throw new Error('refused'); return storage; };
set('localStorage', { getItem: (k) => kept().get(k) ?? null, setItem: (k, v) => kept().set(k, String(v)), removeItem: (k) => kept().delete(k) });
set('history', { state, replaceState(s, _, path) { this.state = s; if (path) url.href = new URL(path, url).href; } });
set('HTMLCanvasElement', class { getContext() { return null; } });
set('addEventListener', (type, run) => { (pages[type] ??= []).push(run); });
set('requestAnimationFrame', (run) => { frames.push(run); });
set('document', { get hidden() { return hidden; }, hasFocus: () => focus, addEventListener(type, run) { (seen[type] ??= []).push(run); }, getElementById: (id) => (id === 'play-assets' && looks ? {} : null), createElement: () => new HTMLCanvasElement(), body: { classList: { contains: (c) => classes.has(c), add: (c) => classes.add(c) } } });
if (visit[0]?.hidden) hidden = true; // (a tab that opens behind another one)

if (firstPage?.begun) globalThis.__fcVisit = true; // (the game loads behind the menu already when this part of the page comes: menu-starts/online.js)
const { pageQuality, gameParams, startLighter } = await import('../load-time/quality.js');
const page = firstPage && { search: url.search, state: history.state, stored: [...storage], level: pageQuality.level, game: gameParams().get('quality') };
if (firstPage) {
  for (const [k, v] of firstPage.writes ?? []) storage.set(k, v); // (another tab of the game, meanwhile)
  looks = false;
  for (const press of pages['fc-play'] ?? []) press();
}
const { installAirPerf } = await import('./governor.js');
const { lookSettings } = await import('../look/settings.js');
let ratio = 1.5, programs = [{ id: 200 }];
const canvas = new EventTarget(), fits = [];
const renderer = {
  domElement: canvas,
  info: { get programs() { return programs; } }, getContext: () => null, extensions: { get: () => null }, shadowMap: {},
  getPixelRatio: () => ratio, setPixelRatio(r) { ratio = r; }, setSize() {}, getSize: (size) => size.set(1440, 900), setDrawingBufferSize(w, h, r) { ratio = r; },
};
const look = { settings: lookSettings(pageQuality.level), setLevel(next) { this.settings = structuredClone(next); samples.add(next.msaa); } };
const samples = new Set([look.settings.msaa]); // (of the smoothing of edges: all that this page has drawn with)
const began = { ratio, msaa: look.settings.msaa, ao: look.settings.ao.on };
const watch = installAirPerf({ renderer, look });
watch.fit = () => fits.push({ ratio, dropped: watch.dropped }); // (main.js fits the picture to the window)

// The steps of the watch and the levels it stored, each with its second.
const story = [];
let steps = 0, level = storage.get('fogcity.quality.auto') ?? null;
function tell() {
  for (; steps < watch.steps.length; steps++) story.push([Math.round(now / 1000), watch.steps[steps]]);
  const at = storage.get('fogcity.quality.auto') ?? null;
  if (at !== level) story.push([Math.round(now / 1000), `next: ${level = at}`]);
}

/** `seconds` of frames of `ms` each. `ms` may be a list that repeats, or { full, one, both }: what this computer needs with the
 *  full picture, with the first step down and with both. `news`: that many new graphics programs each second. */
function run({ seconds, ms, news = 0 }) {
  const end = now + seconds * 1000;
  for (let i = 0, made = 0, began = now; now < end; i++) {
    const at = ms.full === undefined ? ms : ratio === 1.5 || pageQuality.level === 'low' ? ms.full : look.settings.ao.on ? ms.one : ms.both;
    now += Array.isArray(at) ? at[i % at.length] : at;
    for (const due = Math.floor((now - began) / 1000 * news); made < due; made++) programs = [...programs, { id: programs.at(-1).id + 1 }];
    for (const f of frames.splice(0)) f(now);
    tell();
  }
}
const log = [];
for (const part of visit) {
  if (part.shows) classes.add('city-ready').add('city-shown');
  if (part.plays) classes.add('playing');
  if (part.builds !== undefined) (globalThis.__fcAirPhase ??= {}).settling = part.builds; // (the city round the player is in the making)
  if (part.focus !== undefined) focus = part.focus;
  if (part.hidden !== undefined && part.hidden !== hidden) { hidden = part.hidden; for (const change of seen.visibilitychange ?? []) change(); }
  if (part.writes) for (const [k, v] of part.writes) storage.set(k, v); // (another tab of the game)
  if (part.seconds) run(part);
  if (part.graphicsStop === 'for good') watch.shapesLost = () => true; // (the page had let pictures go: it has to load again)
  if (part.graphicsStop) canvas.dispatchEvent(new Event('webglcontextlost'));
  if (part.triesAgain) { url.reload = () => log.push('loads again'); startLighter(); }
  if (part.note) log.push({ note: part.note, ratio, msaa: look.settings.msaa, ao: look.settings.ao.on, taps: look.settings.ao.samples, sharp: look.settings.anisotropy, steps: [...watch.steps], level: storage.get('fogcity.quality.auto') ?? null, tries: storage.get('fogcity.quality.auto.tries') ?? null });
  if (part.ends) for (const leave of pages.pagehide ?? []) leave();
}
parentPort.postMessage({ page, level: pageQuality.level, source: pageQuality.source, lighter: pageQuality.lighter, search: url.search, state: history.state, began, samples: [...samples], log, story, fits, stored: [...storage] });
