// Shader gate (air-perf, 2026-12-01): an object whose shader is not compiled yet is not drawn until the
// GPU has compiled it in the background, instead of stopping the frame for the compile.
//
// While the player drives, district models keep arriving with materials the city has not drawn before
// (some 150 new shader programs in the first minute of the ride along). three compiles a program on its
// first draw and waits for it there: on the built copy at CPU x3 that was up to 30 % of the main thread
// and frames of 0.3 to 2 s. With KHR_parallel_shader_compile the browser can compile in the background,
// so here, once the city is playable:
//   - a draw in a scene pass (not the shadow pass, not a full-screen pass) whose material has no program
//     yet is skipped, and the object is queued;
//   - after the frame, the queued objects are compiled with renderer.compile (no wait: it only starts the
//     work), and their draws are skipped until three's program.isReady() says the program is linked,
//     at most MAX_WAIT_MS (then it draws and waits as before).
// The gate also takes the start's backlog (compileLater, 2026-12-14): the programs of the start's scene
// that the first frame does not draw are compiled after it (?warmPrograms=staged), LATER_BATCH programs per frame, instead of
// before it (start-queue.js warmPrograms).
// A new model shows up a few frames later than before; nothing else changes. Off without the extension,
// with the renderer's shader error check on (the dev server reads each compile log: that waits anyway),
// with ?quality=cinema, ?trailer=, or ?shaderGate=0. window.__airPerf.info().shaderGate has its counts.
const MAX_WAIT_MS = 1500;
/** In play (air-perf 4) a program that is still linking is waited for this long before a draw stops for it:
 *  one forced link made the frame wait for every program queued before it (seconds, at a race start). */
const PLAY_MAX_WAIT_MS = 8000;
/** First draws of a linked program per frame, in ms (at least one). three reads the program's uniforms on
 *  that draw, a round trip to the GPU process: 5 to 15 ms each while a district arrives. */
const FIRST_USE_MS = 3, SETTLE_FIRST_USE_MS = 40;

/** New programs of the backlog started per frame (and only while none of the last ones is still linking),
 *  and the time a frame gives to passing backlog materials whose program exists already. */
export const LATER_BATCH = 2, LATER_MS = 2;

import { phase } from './ready.js';

let later = null; // (the installed gate's backlog)
/**
 * Compile these objects' programs in the background once the menu is playable, a few per frame, in the
 * order given (start-queue.js warmPrograms: what the first frame does not draw). An object that comes into
 * view before its turn is compiled at once, as any new object. False when no gate is on (nothing is kept).
 */
export function compileLater(objects) { if (!later) return false; later(objects); return true; }

/** The next objects of the backlog that still lack a program: at most `batch`, taken off the front (pure, for the spec). */
export function takeLater(backlog, hasProgram, batch = LATER_BATCH) {
  const out = [];
  while (backlog.length && out.length < batch) {
    const object = backlog.shift();
    const material = object?.material;
    if (!material) continue;
    if (Array.isArray(material) ? material.every(hasProgram) : hasProgram(material)) continue;
    out.push(object);
  }
  return out;
}

export function installShaderGate({ renderer, enabled = true }) {
  const stats = { on: false, skipped: 0, compiled: 0, waited: 0, timedOut: 0, firstUses: 0, firstUseWaits: 0, later: 0, laterLeft: 0 };
  const slowLog = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gateLog') === '1' ? (stats.slow = []) : null;
  const gl = renderer?.getContext?.();
  if (!enabled || !gl || !renderer.extensions?.get?.('KHR_parallel_shader_compile')) return stats;
  const props = renderer.properties;
  const queue = new Set();
  const pending = new Map(); // program -> first skip time
  const unseen = new WeakMap(); // material without a program -> first skip time
  const fresh = new WeakSet(); // programs the gate compiled that no draw has used yet
  const known = new WeakSet();
  // (the start's programs the first frame did not need: compiled after it, a few per frame; they do not count as busy)
  const backlog = [], quiet = new WeakSet();
  later = (objects) => { for (const o of objects) backlog.push(o); stats.laterLeft = backlog.length; };
  const hasProgram = (material) => !material || props.get(material).currentProgram !== undefined;
  const quietLinking = () => { for (const p of pending.keys()) if (quiet.has(p)) { if (p.isReady()) pending.delete(p); else return true; } return false; };
  let firstUseMs = 0; // spent on first draws in this frame
  // (the texture gate leaves a new object out while its maps wait; its program is compiled meanwhile)
  renderer.__fcShaderGateNote = (cam, sc, material, object) => {
    if (!live || object.frustumCulled === false || renderer.debug.checkShaderErrors) return;
    if (sc !== scene || cam !== camera) { scene = sc; camera = cam; }
    if (props.get(material).currentProgram === undefined) queue.add(object);
  };
  let live = false, scene = null, camera = null; // the last scene pass's scene and camera (the compile target)
  const direct = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
    if (live && sc !== null && sc.isScene && object.frustumCulled !== false && material && !renderer.debug.checkShaderErrors) {
      if (sc !== scene || cam !== camera) { scene = sc; camera = cam; }
      const program = props.get(material).currentProgram;
      const maxWait = phase.settling ? MAX_WAIT_MS : PLAY_MAX_WAIT_MS;
      if (program === undefined) {
        // (a material the compile did not take up is drawn after the wait all the same)
        const first = unseen.get(material);
        if (first === undefined) unseen.set(material, performance.now());
        if (first === undefined || performance.now() - first < maxWait) { queue.add(object); stats.skipped++; return; }
        stats.timedOut++;
      }
      const since = pending.get(program);
      if (since !== undefined) {
        if (program.isReady()) pending.delete(program);
        else if (performance.now() - since < maxWait) { stats.skipped++; return; }
        else { pending.delete(program); stats.timedOut++; }
      }
      // (air-perf 4) the first draw of a program the gate compiled: a few per frame
      if (program !== undefined && fresh.has(program)) {
        if (firstUseMs >= (phase.settling ? SETTLE_FIRST_USE_MS * (phase.scale ?? 1) : FIRST_USE_MS * (phase.stretch ?? 1))) { stats.skipped++; stats.firstUseWaits++; return; }
        fresh.delete(program);
        const t0 = performance.now();
        const out = direct.call(this, cam, sc, geometry, material, object, group);
        firstUseMs += performance.now() - t0;
        phase.spend?.(performance.now() - t0);
        stats.firstUses++;
        return out;
      }
    }
    if (!slowLog) return direct.call(this, cam, sc, geometry, material, object, group);
    // (?gateLog=1: every draw that took over 8 ms, with why the gate let it through)
    const had = material ? props.get(material).currentProgram : undefined;
    const t0 = performance.now();
    const out = direct.call(this, cam, sc, geometry, material, object, group);
    const ms = performance.now() - t0;
    if (ms > 8 && slowLog.length < 400) {
      const why = !live ? 'not-live' : sc === null || !sc.isScene ? 'pass' : object.frustumCulled === false ? 'unculled' : had === undefined ? 'timeout-new' : had !== props.get(material).currentProgram ? 'variant' : 'timeout-or-other';
      let path = object.name || object.type; for (let p = object.parent, i = 0; p && i < 3; p = p.parent, i++) path = (p.name || p.type) + '/' + path;
      let diff = '';
      if (why === 'variant' && (stats.diffs = (stats.diffs ?? 0) + 1) <= 12) {
        const a = String(had.cacheKey).split(','), b = String(props.get(material).currentProgram.cacheKey).split(',');
        const d = []; for (let i = 0; i < Math.max(a.length, b.length) && d.length < 6; i++) if (a[i] !== b[i]) d.push(i + ':' + String(a[i]).slice(0, 40) + '>' + String(b[i]).slice(0, 40));
        diff = a.length + '/' + b.length + ' ' + d.join(' | ');
      }
      slowLog.push([Math.round(t0), Math.round(ms), why, path, material?.type + ':' + (material?.name || ''), sc?.isScene ? 'scene' : sc === null ? 'null' : sc?.type, diff]);
    }
    return out;
  };
  if (slowLog) stats.lightCensus = () => { // (?gateLog=1: the scene's visible lights by type, and its programs)
    const c = {}; scene?.traverseVisible((o) => { if (o.isLight) { c[o.type] = (c[o.type] ?? 0) + 1; if (o.isSpotLight) (c.spots ??= []).push((o.parent?.parent?.parent?.name || '') + '/' + (o.parent?.parent?.name || '') + '/' + (o.parent?.name || '') + ':' + o.intensity); } });
    c.programs = renderer.info.programs?.length; return c; };
  const stand = { list: [], traverse(f) { for (const o of this.list) f(o); }, traverseVisible(f) { for (const o of this.list) f(o); } };
  function compileNow(list, isLater) {
    stand.list = list;
    for (const p of renderer.info.programs ?? []) known.add(p); // (what exists before this compile is not new)
    let materials = null, started = 0;
    try { materials = renderer.compile(stand, camera, scene); } catch { materials = null; }
    stand.list = [];
    const now = performance.now();
    if (materials) for (const m of materials) {
      const p = props.get(m).currentProgram;
      if (p && !known.has(p)) { if (!fresh.has(p)) started++; fresh.add(p); }
      if (p && !p.isReady()) { pending.set(p, now); stats.waited++; if (isLater && !known.has(p)) quiet.add(p); }
      if (isLater) stats.later++; else stats.compiled++;
    }
    return started;
  }
  function flush() {
    requestAnimationFrame(flush);
    firstUseMs = 0;
    if (!scene) return;
    if (queue.size) { const list = [...queue]; queue.clear(); compileNow(list, false); return; }
    // The backlog only when nothing in view waits and its last programs are linked: it never holds a draw
    // up. Many of its materials share a program that exists by now (no work for the GPU): those are passed
    // quickly, up to LATER_MS a frame, until LATER_BATCH new programs are started.
    if (!backlog.length || quietLinking()) return;
    const t0 = performance.now();
    for (let started = 0; started < LATER_BATCH && backlog.length && performance.now() - t0 < LATER_MS;) {
      const list = takeLater(backlog, hasProgram);
      if (list.length) started += compileNow(list, true);
    }
    stats.laterLeft = backlog.length;
  }
  /** Objects and programs the gate still holds back (air-perf/ready.js). */
  stats.busy = () => {
    // (a program whose object is not drawn again would wait here for ever: the linked ones leave, a few per call)
    let n = 0;
    for (const p of pending.keys()) { if (n++ >= 12) break; if (p.isReady()) pending.delete(p); }
    let held = 0;
    for (const p of pending.keys()) if (!quiet.has(p)) held++;
    return queue.size + held;
  };
  const start = () => {
    if (live) return;
    live = stats.on = true;
    requestAnimationFrame(flush);
  };
  // from the moment the menu is playable (the start's own compile happens before the first frame)
  if (document.body.classList.contains('city-ready')) start();
  else new MutationObserver((_, obs) => { if (document.body.classList.contains('city-ready')) { obs.disconnect(); start(); } })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  return stats;
}
