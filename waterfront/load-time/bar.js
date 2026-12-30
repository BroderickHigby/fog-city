// The loading bar, at the bottom of the loading photo or under the start button: how much of the
// wait until the game shows is behind the player. ./progress.mjs is the model (and says what the bar
// means); this file feeds it what the page can measure and draws it. It runs with the first small
// script of the page (waterfront/menu-starts/index.js), seconds before the game module.
//
// On a web visit the city loads behind the start menu, and nobody waits for it (menu-starts/online.js).
// The bar starts when the player wants the game (online.js calls window.__fcStartPacks, build.mjs), and
// its clock counts from that moment (pressedMs; 0 when the city is asked for as the page opens). What
// was in and built before it is no part of the wait.
//
// What it measures:
//   the street pack       its bytes, counted as they arrive by the page's first script (build.mjs)
//   the start's files     the build's list with sizes (window.__fcOpeningPlan, ./opening-plan.mjs):
//                         a finished file from the browser's resource timings, a large one in
//                         flight from the gate's count of its body (./signals.mjs), a data pack
//                         the page fetches itself from the page's own count (plan.seen)
//   the build stages      the marks main.js sets (./timings.js markLoad)
//   the rest              what the picture still waits for after the first frame, counted by the game (./signals.mjs)
//   the connection        those bytes over the time, and at least what the files show that are in, the first page's too (lineSeen)
//   the device            the length of the task that builds the world, and from the second visit
//                         on, how long each stage took on this device the last time (localStorage)
// The fill moves by a compositor animation, so it keeps moving while the page builds the city and
// the main thread is busy. ?loadBar=0 turns the bar off.
import { createLoadProgress, DEFAULT_RATE, mapReference, STAGES, STILL, WEBKIT } from './progress.mjs';
import { lineSeen } from './line-seen.mjs';
import { countStreams, loadSignals } from './signals.mjs';
import { pressedMs } from '../menu-starts/online.js';
import { inLoadingPhoto, photoHides } from '../menu-starts/loading-photo.mjs';
import { createWatch, createWords, ofTheStart, packsIn, patience, LOOK_MS } from './stands-still.mjs';

const STORE = 'fogCityLoadBar';
/** Bodies of the plan's files of this size or more are counted as they arrive. */
const STREAM_FROM = 256e3;
const TICK_MS = 200;
/** One visit moves a remembered stage time this far towards the new one. */
const LEARN = 0.5;

const wire = (size) => (Array.isArray(size) ? size[0] : size);
const whole = (size) => (Array.isArray(size) ? size[1] : size);

/** The stage times this device showed before: { first, streets, city, built, playable, shown } seconds, or null. */
export function recall(text) {
  try {
    const saved = JSON.parse(text ?? 'null');
    if (saved?.v !== 1) return null;
    const out = {};
    for (const key of ['first', ...STAGES.slice(1)]) {
      if (typeof saved[key] === 'number' && saved[key] > 0.02 && saved[key] < 120) out[key] = saved[key];
    }
    return Object.keys(out).length ? out : null;
  } catch { return null; }
}

/** Did this device show the game in this release before? Then its browser has the files and the graphics programs of it. */
export function sameRelease(text, release) {
  try { return JSON.parse(text ?? 'null')?.release === release; } catch { return false; }
}

/** What to keep after a load: `result` from the model, `before` from recall(). `firstVisit`: the first one of this release. Pure. */
export function remember(result, before, firstVisit = !before) {
  if (!result) return null;
  const out = { v: 1 };
  // Only the stages whose time was the device's own and not the downloads' (progress.mjs result).
  // (the end of a first visit is no measure for the next: the browser keeps the files and the graphics programs)
  const keys = (result.own ?? ['built', 'playable', 'shown']).filter((key) => key !== 'shown' || !firstVisit);
  for (const key of ['first', ...STAGES.slice(1)]) {
    const old = before?.[key], now = keys.includes(key) ? result[key] : undefined;
    const value = now > 0 && old > 0 ? old + (now - old) * LEARN : now > 0 ? now : old;
    if (value > 0) out[key] = Math.round(value * 1000) / 1000;
  }
  return out;
}

/** Is the end of this load a measure for the next one? Not on a first visit (above). And not without the loading photo: the city shows with its
 *  first picture then, and nothing waits for the rest of it. Pure. */
export const endCounts = ({ firstVisit, photo }) => !firstVisit && photo;

function install() {
  if (new URLSearchParams(location.search).get('loadBar') === '0') return;
  const startPacks = window.__fcStartPacks;
  if (!document.getElementById('play-assets') || typeof startPacks !== 'function') { begin(); return; }
  // Nobody waits for the city yet (or a direct start asks for it a moment from now): begin when somebody does.
  window.__fcStartPacks = (...args) => {
    window.__fcStartPacks = startPacks;
    const out = startPacks(...args); // (first: begin() reads the pack fetch it starts)
    try { begin(); } catch { /* the game starts the same without the bar */ }
    return out;
  };
}

function begin() {
  const status = document.getElementById('load-status');
  if (!status || document.getElementById('load-bar') || document.body.classList.contains('city-shown')) return;
  /** The page's clock (ms) when the player wanted the game: the bar's time 0. */
  const origin = pressedMs;
  const photo = photoHides(); // (the game shows when it goes)

  // ---------------------------------------------------------------- the bar itself
  const bar = document.createElement('div');
  bar.id = 'load-bar';
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', 'Loading the city');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', '0');
  const fill = document.createElement('i');
  bar.append(fill);
  // Under the loading photo the bar stands alone at the bottom of the screen (menu-starts/loading-photo.mjs,
  // which made this box as the photo began); in the menu it stands under the start button.
  const dock = inLoadingPhoto() ? document.getElementById('load-dock') : null;
  if (dock) dock.append(bar);
  else status.before(bar);

  // ---------------------------------------------------------------- what the start downloads
  const plan = window.__fcOpeningPlan ?? null;
  const sizes = new Map(); // file -> [bytes on the wire, bytes of the file]
  for (const table of [plan?.first, plan?.late]) {
    for (const [file, size] of Object.entries(table ?? {})) sizes.set(file, [wire(size), whole(size)]);
  }
  const base = new URL('.', document.baseURI).pathname;
  const fileOf = (url) => {
    try {
      const u = new URL(url, document.baseURI);
      const file = u.origin === location.origin && u.pathname.startsWith(base) ? u.pathname.slice(base.length) : null;
      return file && sizes.has(file) ? file : null;
    } catch { return null; }
  };
  // Files that were in before are not part of the wait.
  if (origin > 0) {
    for (const entry of performance.getEntriesByType?.('resource') ?? []) {
      const file = fileOf(entry.name);
      if (file && entry.responseEnd > 0 && entry.responseEnd <= origin) sizes.delete(file);
    }
  }
  const sum = (table) => Object.keys(table ?? {}).reduce((a, file) => a + (sizes.get(file)?.[0] ?? 0), 0);
  // (a browser without DecompressionStream reads the plain pack later, through the gate: its bytes are not seen)
  const packBytes = plan?.pack && window.__fcOpeningPack ? plan.pack[1] : 0;
  const first = packBytes + sum(plan?.first), late = sum(plan?.late);
  const scripts = [...sizes.keys()].filter((file) => /\.(js|css)$/.test(file) && file in (plan?.first ?? {}));
  const finished = new Set();
  const came = new Map(); // what came over the line (not from the browser's store), for lineSeen
  let files = 0; // (that the start can wait for: ./stands-still.mjs)
  const note = (entry) => { if (ofTheStart(entry.name, location.href)) files++; if (entry.transferSize > 0 && entry.encodedBodySize > 0 && entry.responseStart > 0) came.set(entry.name + entry.startTime, [entry.responseStart, entry.responseEnd, entry.encodedBodySize]); };
  try { for (const kind of ['navigation', 'resource']) performance.getEntriesByType(kind).forEach(note); } catch { /* the bar learns it from the first bytes */ }
  let watch = null;
  try {
    watch = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) { const file = fileOf(entry.name); if (file) finished.add(file); note(entry); }
    });
    watch.observe({ type: 'resource', buffered: true });
  } catch { /* the bar then goes by the pack and the stages */ }
  countStreams((url) => { const file = fileOf(url); return file && sizes.get(file)[0] >= STREAM_FROM ? file : null; });
  /** Bytes of a file's body in hand: counted by the gate, or by the page for the packs it fetches itself (build.mjs). */
  const streamed = (file) => Math.max(loadSignals.streamed(file), plan?.seen?.[file] ?? 0);
  function received() {
    let total = Math.min(plan?.got ?? 0, packBytes), scriptsLeft = 0;
    for (const [file, [bytes, body]] of sizes) {
      if (finished.has(file)) total += bytes;
      else if (scripts.includes(file)) scriptsLeft += bytes;
      else total += Math.min(0.98 * bytes, streamed(file) / body * bytes);
    }
    // Nothing reports a script that is still arriving. Scripts and the pack share the connection from the
    // first moment, so until a script is in, take it to be as far along as the pack is.
    return total + Math.min(0.95 * scriptsLeft, plan?.got ?? 0);
  }

  // ---------------------------------------------------------------- the device and the connection
  let saved = null, firstVisit = true;
  const release = scripts.toSorted().join(' '); // (their names hold a hash of what is in them)
  try {
    const text = localStorage.getItem(STORE);
    saved = recall(text); firstVisit = !sameRelease(text, release);
    if (firstVisit && saved) delete saved.shown;
  } catch { /* private mode: no memory */ }
  const cores = navigator.hardwareConcurrency ?? 8;
  const phone = matchMedia?.('(pointer: coarse)').matches;
  const webkit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR/.test(navigator.userAgent);
  const downlink = navigator.connection?.downlink; // Mbit/s, where the browser tells (it stops at 10)
  const cpu = phone ? 3 : cores >= 10 ? 1.3 : cores >= 8 ? 1.8 : 2.5;
  /** The map of the city, where the first page has begun with it: { seconds: the work so far, ready, near: only the near streets } (./early-city.mjs). */
  const map = () => globalThis.__fcMap?.() ?? null;
  const begun = map(), mapDone = !begun ? 0 : begun.ready ? 1 : Math.min(0.9, begun.seconds / (cpu * mapReference(begun)));
  const model = createLoadProgress({ first, late }, {
    cpu,
    rate: downlink > 0 && downlink < 10 ? Math.max(1, downlink) * 125e3 : DEFAULT_RATE,
    profile: webkit ? WEBKIT : null,
    learned: saved,
    firstVisit,
    mapDone,
    still: phone ? undefined : STILL[window.__fcStart], // (counted on computers; a phone reads the whole city first)
  });
  if (begun?.ready) model.prepared(begun.seconds, mapReference(begun));

  // ---------------------------------------------------------------- drawing
  /** The bar's clock: seconds since the player wanted the game. */
  const seconds = (at = performance.now()) => Math.max(0, at - origin) / 1000;
  let running = null, shownPercent = -1, over = false, wasHidden = document.hidden, noted = 0;
  /** path: [[seconds from t, share], ...] (progress.mjs aim). */
  function draw(path, t) {
    const total = path.at(-1)[0];
    const at = (share) => `translateX(${((Math.min(1, share) - 1) * 100).toFixed(3)}%)`;
    if (!fill.animate || !(total > 0)) { fill.style.transform = at(path.at(-1)[1]); return; }
    const next = fill.animate(path.map(([s, share]) => ({ transform: at(share), offset: s / total })), { duration: total * 1000, easing: 'linear', fill: 'both' });
    // A mark comes in the middle of a long task, and the browser shows the new animation only when
    // that task ends. Pin its start to the clock, so the fill is then where the path says, not back
    // where it was when the task began.
    try { next.startTime = origin + t * 1000; } catch { /* it starts at the next frame */ }
    running?.cancel();
    running = next;
  }
  function label(share) {
    const percent = Math.floor(share * 100 + 1e-6);
    if (percent === shownPercent) return;
    shownPercent = percent;
    bar.setAttribute('aria-valuenow', String(percent));
    status.dataset.percent = percent + '%';
  }
  function refresh() {
    if (over) return;
    if (document.hidden) { wasHidden = true; return; }
    const t = seconds();
    model.bytes(received(), t);
    if (came.size !== noted) { noted = came.size; model.line(lineSeen(came.values())); }
    model.left(loadSignals.left(), t);
    try { model.making(globalThis.__fcMaking?.() ?? null, t); } catch { /* the bar goes by the rest */ } // (air-perf/ready-made.mjs)
    draw(model.aim(t), t);
    label(model.shown(t));
  }

  // The world is built in one long task that ends at 'got-world'. A timer that should have run every
  // 30 ms tells how long that task was: the measure of this device's speed.
  let beat = performance.now();
  let pulse = setInterval(() => { beat = performance.now(); }, 30);
  const stopPulse = () => { clearInterval(pulse); pulse = null; };
  function onMark(name, at = performance.now()) {
    if (over) return;
    if (name === 'got-world' && pulse) {
      const beside = map(), task = (at - beat) / 1000;
      stopPulse();
      if (beside?.seconds) model.prepared(beside.seconds, mapReference({ near: beside.near, done: mapDone }));
      else if (!wasHidden && !document.hidden && task > 0.06) model.prepared(task);
    }
    model.mark(name, (at - origin) / 1000); // (before the press: less than 0. The game loads behind the start menu, ./early-game.mjs)
    // The world is built: a file of the first part that has not come was not needed for it (the sky
    // module at low quality). Do not wait for its bytes.
    if (name === 'world') for (const file of Object.keys(plan?.first ?? {})) if (!streamed(file)) finished.add(file);
    if (STAGES.includes(name)) refresh();
  }
  for (const [name, at] of loadSignals.marks()) onMark(name, at);
  const unlisten = loadSignals.listen((kind, name) => { if (kind === 'mark') onMark(name); });
  const ticker = setInterval(refresh, TICK_MS);
  // (issue 897: nothing comes any more, and nobody says so)
  const watchStart = createWatch({
    news: () => [received(), packsIn(plan), files, loadSignals.marks().length, globalThis.__fcRests, JSON.stringify(loadSignals.left())].join(),
    looks: () => patience(lineSeen(came.values())),
  });
  const words = createWords({ box: bar.parentElement });
  const looker = setInterval(() => {
    if (document.hidden || recovery?.open || !watchStart.look()) return;
    words.show();
    dispatchEvent(new Event('fc-again')); // (what has not come is asked for once more)
  }, LOOK_MS);
  refresh();

  // ---------------------------------------------------------------- the game shows, or a failed start
  function close(done) {
    if (over) return;
    over = true;
    clearInterval(ticker);
    clearInterval(looker);
    words.remove();
    if (pulse) stopPulse();
    unlisten();
    seen.disconnect();
    watch?.disconnect();
    countStreams(null);
    delete status.dataset.percent;
    if (!done) { bar.remove(); return; }
    const t = seconds();
    draw(model.finish(t), t);
    bar.setAttribute('aria-valuenow', '100');
    bar.classList.add('done');
    setTimeout(() => bar.remove(), 900);
    if (!wasHidden) {
      try { const keep = remember(model.result(), saved, !endCounts({ firstVisit, photo })); if (keep) localStorage.setItem(STORE, JSON.stringify({ ...keep, release })); } catch { /* no memory */ }
    }
  }
  const recovery = document.getElementById('game-recovery');
  const seen = new MutationObserver(() => {
    if (document.body.classList.contains('city-shown')) close(true);
    else if (recovery?.open) close(false);
  });
  seen.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (recovery) seen.observe(recovery, { attributes: true, attributeFilter: ['open'] });
  // (the repo's checks read the model here; `at`: seconds since the page opened, default now;
  // `origin`: seconds since the page opened when the player wanted the game, the bar's time 0)
  window.__fcLoadBar = {
    info(at = performance.now() / 1000) {
      const t = seconds(at * 1000);
      return { ...model.info(t), shown: model.shown(t), eta: model.eta(t), first, late, learned: saved, over, origin: origin / 1000 };
    },
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  try { install(); } catch { /* the game starts the same without the bar */ }
}
