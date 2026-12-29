// What the wait before the start menu is made of, measured in the player's own browser (2026-12-04).
//
// The load was tuned on Chromium with a software renderer, which says little about Safari on a Mac:
// there a shader program is translated and compiled for Metal, and nobody had a number for it. This
// module measures one load and reports it once, so the next change is chosen from what players get:
//   playableMs   page opened -> the start menu answers (body.city-ready)
//   cityLoadMs   city requested -> playable, excluding time choosing a platform
//   blockedMs    of that, how long the main thread was busy (gaps between 20 ms timers)
//   shaderMs     of that, time inside the WebGL calls that compile and link shader programs
//   programs     shader programs linked
//   transferMB   bytes downloaded (0 for a file the browser had cached), requests, lastResponseMs
//   shownMs      page opened -> the loading picture goes, the player sees the game (body.city-shown)
//   waitedMs     of that, how long the player waited: from Start race on (0: the city was ready behind the menu before it)
//   settledMs    the city round the start is complete (air-perf/ready.js), when that comes within 90 s
// One `load_timing` event goes to analytics at playable and one `load_shown` when the game shows
// (waterfront/analytics.mjs: anonymous, and off on this machine and in automated browsers), and `window.__fcLoad.info()` has the same numbers for the
// repo's checks (scripts/qa/waterfront/safari-load.mjs). Off with ?loadTimings=0.
import { track } from '../analytics.mjs';
import { signalMark } from './signals.mjs';
import { cityLoadMs, waitedMs } from '../menu-starts/online.js';

export const BEAT_MS = 20;
const marks = [];
/** A named moment of the start (main.js: after the world, the city, the last part), ms since the page opened. */
export function markLoad(name) {
  if (typeof performance === 'undefined') return;
  if (marks.length < 40) { marks.push([name, Math.round(performance.now())]); performance.mark?.('fc:' + name); } // (in the browser's own list too: tests ask it)
  signalMark(name); // (the loading bar: ./bar.js)
}
/** The last start-up moment reached ('start', 'got-world', 'built', ...), or null before the first. */
export const lastLoadMark = () => marks.at(-1)?.[0] ?? null;
/** A timer this late was held up by work on the main thread (a late timer in a hidden tab is not counted). */
export const LATE_MS = 30;
const SETTLE_WATCH_MS = 90000;

/** Sum what was downloaded up to `untilMs` from PerformanceResourceTiming entries. Pure. */
export function summarizeDownloads(entries, untilMs = Infinity) {
  let requests = 0, transfer = 0, body = 0, last = 0, cached = 0;
  for (const e of entries) {
    if (!(e.responseEnd > 0) || e.responseEnd > untilMs) continue;
    requests++;
    transfer += e.transferSize || 0;
    body += e.encodedBodySize || 0;
    if (!e.transferSize && e.encodedBodySize) cached++;
    last = Math.max(last, e.responseEnd);
  }
  const mb = (n) => Math.round(n / 1e5) / 10;
  return { requests, cached, transferMB: mb(transfer), bodyMB: mb(body), lastResponseMs: Math.round(last) };
}

/** Counts main-thread stalls from timer beats: beat(t) once per timer, with the time it ran. Pure. */
export function createStallMeter({ beatMs = BEAT_MS, lateMs = LATE_MS } = {}) {
  let last = null, blocked = 0, longest = 0;
  const long = []; // [end ms, length ms] of the stalls of 250 ms or more
  return {
    beat(t, hidden = false) {
      if (last !== null && !hidden) {
        const late = t - last - beatMs;
        if (late > lateMs) { blocked += late; longest = Math.max(longest, late); if (late >= 250 && long.length < 200) long.push([Math.round(t), Math.round(late)]); }
      }
      last = t;
    },
    long: () => long.slice(),
    info: () => ({ blockedMs: Math.round(blocked), longestBlockMs: Math.round(longest) }),
  };
}

const SHADER_CALLS = ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog'];

/** Time the context's compile and link calls. Returns { info, restore }. */
export function timeShaderCalls(proto, now = () => performance.now()) {
  const stats = { programs: 0, shaderMs: 0, longestShaderMs: 0 };
  const plain = new Map(), long = []; // [end ms, length ms, call] of the calls of 50 ms or more
  for (const name of SHADER_CALLS) {
    const call = proto?.[name];
    if (typeof call !== 'function') continue;
    plain.set(name, call);
    proto[name] = function (...args) {
      const t0 = now();
      try { return call.apply(this, args); } finally {
        const ms = now() - t0;
        stats.shaderMs += ms;
        if (ms > stats.longestShaderMs) stats.longestShaderMs = ms;
        if (ms >= 50 && long.length < 200) long.push([Math.round(t0 + ms), Math.round(ms), name]);
        if (name === 'linkProgram') stats.programs++;
      }
    };
  }
  return {
    info: () => ({ programs: stats.programs, shaderMs: Math.round(stats.shaderMs), longestShaderMs: Math.round(stats.longestShaderMs) }),
    long: () => long.slice(),
    restore() { for (const [name, call] of plain) proto[name] = call; plain.clear(); },
  };
}

const UPLOAD_CALLS = ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'generateMipmap', 'bufferData', 'renderbufferStorage', 'renderbufferStorageMultisample'];
const mips = (levels) => (levels > 1 ? 4 / 3 : 1);

/**
 * What the page asks the GPU to hold, estimated from the calls that allocate it (4 bytes a pixel, a third more
 * with mipmaps; nothing is taken off when a texture is deleted), and the time inside the upload calls.
 * Only for the repo's checks (?loadTimings=detail, or an automated browser): returns { info, restore }.
 */
export function watchUploads(proto, now = () => performance.now()) {
  const stats = { uploadMs: 0, textureBytes: 0, renderBytes: 0, bufferBytes: 0 };
  const sizes = new Map(), plain = new Map();
  const texture = (w, h, layers, levels) => {
    if (!(w > 0 && h > 0)) return;
    const bytes = w * h * 4 * layers * mips(levels);
    stats.textureBytes += bytes;
    const key = `${w}x${h}${layers > 1 ? 'x' + layers : ''}`, e = sizes.get(key) ?? [0, 0];
    e[0]++; e[1] += bytes; sizes.set(key, e);
  };
  const note = (name, a) => {
    if (name === 'texStorage2D') texture(a[3], a[4], a[0] === 0x8513 ? 6 : 1, a[1]);
    else if (name === 'texStorage3D') texture(a[3], a[4], a[5], a[1]);
    else if (name === 'texImage2D' && a[1] === 0) { if (a.length >= 9) texture(a[3], a[4], 1, 2); else texture(a[5]?.width ?? a[5]?.videoWidth, a[5]?.height ?? a[5]?.videoHeight, 1, 2); }
    else if (name === 'texImage3D' && a[1] === 0) texture(a[3], a[4], a[5], 2);
    else if (name === 'renderbufferStorage') stats.renderBytes += a[2] * a[3] * 4;
    else if (name === 'renderbufferStorageMultisample') stats.renderBytes += a[3] * a[4] * 4 * Math.max(1, a[1]);
    else if (name === 'bufferData') stats.bufferBytes += typeof a[1] === 'number' ? a[1] : a[1]?.byteLength ?? 0;
  };
  for (const name of UPLOAD_CALLS) {
    const call = proto?.[name];
    if (typeof call !== 'function') continue;
    plain.set(name, call);
    proto[name] = function (...args) {
      const t0 = now();
      try { return call.apply(this, args); } finally { stats.uploadMs += now() - t0; try { note(name, args); } catch { /* an estimate only */ } }
    };
  }
  const mb = (n) => Math.round(n / 1e6);
  return {
    info: () => ({ uploadMs: Math.round(stats.uploadMs), textureMB: mb(stats.textureBytes), renderTargetMB: mb(stats.renderBytes), bufferMB: mb(stats.bufferBytes),
      textures: [...sizes].sort((a, b) => b[1][1] - a[1][1]).slice(0, 14).map(([size, [count, bytes]]) => `${size} x${count} ${mb(bytes)} MB`) }),
    restore() { for (const [name, call] of plain) proto[name] = call; plain.clear(); },
  };
}

function install() {
  const params = new URLSearchParams(location.search);
  if (params.get('loadTimings') === '0') return;
  const startedMs = Math.round(performance.now());
  try { performance.setResourceTimingBufferSize?.(1500); } catch { /* the default buffer */ }
  const stalls = createStallMeter();
  const shaders = [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext].filter(Boolean).map((C) => timeShaderCalls(C.prototype));
  const shaderInfo = () => shaders.reduce((a, s) => { const i = s.info(); return { programs: a.programs + i.programs, shaderMs: a.shaderMs + i.shaderMs, longestShaderMs: Math.max(a.longestShaderMs, i.longestShaderMs) }; }, { programs: 0, shaderMs: 0, longestShaderMs: 0 });
  const detailed = params.get('loadTimings') === 'detail' || Boolean(navigator.webdriver);
  const uploads = detailed && globalThis.WebGL2RenderingContext ? watchUploads(WebGL2RenderingContext.prototype) : null;
  let hiddenSeen = document.hidden, done = false;
  const tick = () => {
    if (done) return;
    if (document.hidden) hiddenSeen = true;
    stalls.beat(performance.now(), document.hidden);
    setTimeout(tick, BEAT_MS);
  };
  setTimeout(tick, BEAT_MS);
  let playable = null, shown = null, settled = null;
  const paint = () => Math.round(performance.getEntriesByName?.('first-contentful-paint')[0]?.startTime ?? 0) || null;
  const snapshot = (untilMs) => ({
    startedMs, firstPaintMs: paint(), ...stalls.info(), ...shaderInfo(),
    ...summarizeDownloads(performance.getEntriesByType?.('resource') ?? [], untilMs),
    hidden: hiddenSeen, quality: globalThis.__airPerf?.info?.().level ?? null,
  });
  // (detail: the marks, the long stalls and the long shader calls, for the repo's checks; not sent anywhere)
  window.__fcLoad = { info: () => ({ playable, shown, settled, now: snapshot(Infinity), detail: { marks: marks.slice(), stalls: stalls.long(), shaderCalls: shaders.flatMap((s) => s.long()), gpu: uploads?.info() ?? null, gpuAtPlayable } }) };
  let gpuAtPlayable = null;
  const finish = () => { done = true; for (const s of shaders) s.restore(); };
  const watchSettled = () => {
    const t0 = performance.now();
    const poll = () => {
      let ready = false;
      try { ready = Boolean(globalThis.__airPerf?.info?.().ready?.cityReady); } catch { ready = false; }
      if (ready) {
        const ms = Math.round(performance.now());
        settled = { settledMs: ms, ...snapshot(ms) };
        track('load_settled', { settledMs: ms, sincePlayableMs: ms - playable.playableMs, blockedMs: settled.blockedMs, shaderMs: settled.shaderMs, programs: settled.programs, transferMB: settled.transferMB, hidden: settled.hidden });
        return finish();
      }
      if (performance.now() - t0 > SETTLE_WATCH_MS) return finish();
      setTimeout(poll, 500);
    };
    poll();
  };
  const onPlayable = () => {
    const ms = Math.round(performance.now());
    playable = { playableMs: ms, cityLoadMs: Math.round(cityLoadMs(ms)), ...snapshot(ms) };
    gpuAtPlayable = uploads?.info() ?? null;
    track('load_timing', { ...playable, ...Object.fromEntries(marks.map(([name, at]) => ['at_' + name, at])) });
    watchSettled();
  };
  const onShown = () => {
    const ms = Math.round(performance.now()), curtain = window.__fcCurtain?.info() ?? null;
    shown = { shownMs: ms, cityLoadMs: Math.round(cityLoadMs(ms)), waitedMs: Math.round(waitedMs(ms)), sincePlayableMs: ms - playable.playableMs, waits: curtain?.log ?? [] };
    track('load_shown', { ...shown, waits: shown.waits.map(([why, at]) => why + ':' + at).join(' '), hidden: hiddenSeen });
  };
  const watch = new MutationObserver(() => look());
  function look() {
    const at = document.body.classList;
    if (!playable && at.contains('city-ready')) onPlayable();
    if (playable && !shown && at.contains('city-shown')) { watch.disconnect(); onShown(); }
  }
  if (document.body) look();
  const begin = () => watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (document.body) begin(); else document.addEventListener('DOMContentLoaded', begin, { once: true });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  try { install(); } catch { /* measuring never breaks the game */ }
}
