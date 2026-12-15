// The start's far districts after the first frame (air-perf 3, 2026-12-02).
//
// main.js builds some 60 parts of the city before the first frame. A few of them are whole districts
// far from where the player starts (the Marina's harbor and landmarks, the Chestnut Street restaurants,
// the Marina houses, the Prado frontages, Alamo Square, Lombard Street, the ballpark): together about
// 1 s of the main thread at CPU x1 and 3 s at x3, for things the start view cannot show up close.
// Here such a part is built only when it is within NEAR_M of the start. Each other one waits in a
// queue and is built after the first frame, one part per task, nearest to the camera first, with a
// frame drawn between two parts, so the menu keeps drawing and answering while the rest arrives.
// Once the player drives (or walks), a waiting part is built only when the camera comes within
// DRIVE_NEAR_M of it: a part costs 0.1 to 0.3 s at x1, a stall the first minute of a drive does not need.
//   const queue = createStartQueue({ at: car, enabled });
//   queue.later(name, [x, z], build, assign, afterLate);  // assign(result) at once or later;
//                                                         // afterLate(result) only when built late
//   queue.started();          // end of the start: what is queued from now on is never built at once
//   queue.pump(camera.position, wide);   // once per frame, after the frame is drawn (wide: menu, fly mode)
//   queue.pending(); queue.info();
// The code of a far part can stay out of the start's script (load-time T2, 2026-12-14): name its
// module in `code` before `later`, and `build` gets the loaded module. A part built at the start
// loads its code at once (await the promise before `later`); a queued part loads it after the
// first frame (all queued parts' code is fetched at the first pump), then builds in a later task.
// A queued part whose code is late does not hold up the others; one whose code fails to load is dropped.
//   await queue.code({ name: [[x, z], () => import('./part/index.js')] });
//   queue.later(name, [x, z], (part) => part.create(...), assign, afterLate);
// Off (everything built at once, as before) with ?deferStart=0, ?trailer=, ?quality=cinema, a review
// camera (?sight, ?photo, ?reviewCamera, ?buildingId) and ?fly=1 (governed by main.js's `enabled`);
// ?deferStart=1 keeps it on with a review camera (for pictures of what the queue builds).
import { Frustum, Matrix4 } from 'three';
import { pageQuality } from '../load-time/quality.js';
import { AIR_LITE } from './lite.js';
import { phase } from './ready.js';
import { compileLater } from './shader-gate.js';

export const NEAR_M = 1500;
/** Where the queued parts stand (metres, the game's frame), for "near the start" and "nearest first". */
export const LATE_SITES = {
  harbor: [-3990, -1221], fortMason: [-3329, -1165], chestnut: [-3902, -533], marina: [-4078, -999],
  alamo: [-3602, 2120], lombard: [-2202, -733], ballpark: [388, 1876],
};
/** The queue is on for a played start; off for trailers, the cinematic level, review cameras and fly starts. */
export function deferStartAllowed(params) {
  if (params.get('deferStart') === '0' || params.has('trailer') || pageQuality.cinema) return false;
  if (params.get('deferStart') === '1') return true; // (tests and pictures: the queue with a review camera too)
  if (params.get('fly') === '1') return false;
  for (const key of ['sight', 'photo', 'reviewCamera', 'buildingId']) if (params.has(key)) return false;
  return true;
}
/** Frames drawn between two queued parts. */
export const GAP_FRAMES = 2;
/** While the player drives or walks, a queued part is built only once the camera is this near it
 *  (on the menu and in fly mode, where the view is wide, they are built one after another). */
export const DRIVE_NEAR_M = 2200;

export function createStartQueue({ at, enabled = true, now = () => performance.now() } = {}) {
  const queue = [];
  const stats = { enabled, atStart: 0, deferred: 0, built: 0, failed: 0, buildMs: 0, longestMs: 0, order: [] };
  let starting = true, gap = 0, busy = false, fetched = false;
  const near = (site) => !site || !at || Math.hypot(site[0] - at.x, site[1] - at.z) < NEAR_M;
  /** name -> { load, promise, mod } for parts whose code loads on demand. */
  const codes = new Map();
  function fetchCode(entry) {
    entry.promise ??= Promise.resolve().then(entry.load).then((mod) => { entry.mod = mod; return mod; }, (error) => { entry.failed = error ?? true; throw error; });
    return entry.promise;
  }
  function run(job, late) {
    const t0 = now();
    let result;
    const code = codes.get(job.name);
    try { result = code ? job.build(code.mod) : job.build(); } catch (error) { stats.failed++; console.warn(`[start-queue] ${job.name}`, error); return; }
    const ms = now() - t0;
    if (late) phase.spend?.(ms);
    stats.built++; stats.buildMs += ms; stats.longestMs = Math.max(stats.longestMs, ms);
    if (late) stats.order.push([job.name, Math.round(ms)]);
    job.assign?.(result);
    if (late) try { job.afterLate?.(result); } catch (error) { console.warn(`[start-queue] ${job.name} (after)`, error); }
  }
  // A queued part runs in its own task after the frame (a MessageChannel message), not inside it.
  const channel = typeof MessageChannel === 'function' ? new MessageChannel() : null;
  let focus = at, reach = Infinity;
  function next() {
    busy = false;
    // The nearest part whose code is here. A part whose code is still on the way keeps its place and
    // does not hold up the parts behind it (a slow or hanging file); it is built in a later task, after
    // the module has arrived. A part whose code did not load is dropped: the game goes on without it.
    // (`reach`: on a drive, only a part near the camera; a far part does not take the turn of a near one that waits for its code)
    let best = -1, bestD = Infinity;
    for (let i = queue.length - 1; i >= 0; i--) {
      const code = codes.get(queue[i].name);
      if (code?.failed) {
        const [job] = queue.splice(i, 1);
        if (best > i) best--;
        stats.failed++; console.warn(`[start-queue] ${job.name} (code)`, code.failed);
        continue;
      }
      if (code && !code.mod) { fetchCode(code).catch(() => {}); continue; }
      const s = queue[i].site, d = s && focus ? Math.hypot(s[0] - focus.x, s[1] - focus.z) : 0;
      if (d < reach && d <= bestD) { bestD = d; best = i; }
    }
    if (best < 0) return;
    const [job] = queue.splice(best, 1);
    run(job, true);
  }
  if (channel) { channel.port1.onmessage = next; channel.port1.unref?.(); } // (node: the port does not hold the process open)
  return {
    code(table) {
      const now = [];
      for (const [name, [site, load]] of Object.entries(table)) {
        const entry = { load, promise: null, mod: null };
        codes.set(name, entry);
        if (!enabled || (starting && near(site))) now.push(fetchCode(entry));
      }
      return Promise.all(now);
    },
    later(name, site, build, assign, afterLate) {
      const job = { name, site, build, assign, afterLate };
      const code = codes.get(name);
      // (a part whose code is not here yet waits in the queue, also when it stands near the start)
      if ((!enabled || (starting && near(site))) && (!code || code.mod)) { stats.atStart++; run(job, !starting); return; }
      stats.deferred++;
      queue.push(job);
    },
    started() { starting = false; },
    pump(position, wide = true) {
      // (after the first frame: fetch the queued parts' code, so a part does not wait for it at its turn)
      if (!starting && !fetched) { fetched = true; for (const code of codes.values()) fetchCode(code).catch(() => {}); }
      if (!queue.length || busy || starting) return;
      // (air-perf 4: no gap while the game waits for the city; slow frames: none either when a frame is already several parts long)
      if (++gap <= GAP_FRAMES && !phase.settling && !((phase.stretch ?? 1) >= 4)) return;
      if (!wide && position && !queue.some((j) => !j.site || Math.hypot(j.site[0] - position.x, j.site[1] - position.z) < DRIVE_NEAR_M)) return;
      gap = 0; busy = true;
      if (position) focus = { x: position.x, z: position.z };
      reach = !wide && position ? DRIVE_NEAR_M : Infinity;
      if (channel) channel.port2.postMessage(0);
      else setTimeout(next, 0);
    },
    pending() { return queue.length + (busy ? 1 : 0); },
    info() { return { ...stats, pending: queue.length, order: stats.order.slice() }; },
  };
}

/**
 * Start the GPU's compile of the scene's materials now, without waiting for it (with
 * KHR_parallel_shader_compile the link runs on the browser's own threads while the start goes on
 * building). The first frame then finds most programs linked instead of waiting for some 300 of them.
 *
 * mode 'all' (the default): every material in the scene, drawn by the first frame or not (hidden parts,
 * things behind the camera).
 * mode 'staged' (?warmPrograms=staged, 2026-12-14; opt-in until a cold Mac start shows a repeatable gain):
 * the materials of objects the camera can see now, as 'view'; every other material of the scene is
 * handed to the shader gate, which compiles it after the first frame, nearest first, a few per frame
 * (shader-gate.js compileLater). Measured on Mac WebKit (Codex, 2026-12-14, High and Medium): 'all' links
 * 237 programs before the first frame and the frame draws with 158 of them, 'staged' links 172 and draws
 * with the same 158; with a warm shader cache the first frame came no sooner. Without a gate
 * (?shaderGate=0) it is 'all'.
 * mode 'view' (?warmPrograms=view): only the materials in view; the rest compile when they first come
 * into view (shader-gate.js). ?warmPrograms=0: none.
 */
export function warmPrograms(renderer, scene, camera, mode = 'all') {
  if (mode === '0' || !AIR_LITE || !renderer?.extensions?.get?.('KHR_parallel_shader_compile') || renderer.debug?.checkShaderErrors) return 0;
  try {
    if (mode !== 'view' && mode !== 'staged') return renderer.compile(scene, camera).size ?? 0;
    const seen = inView(scene, camera);
    const count = renderer.compile(seen, camera, scene).size ?? 0;
    if (mode === 'staged') {
      const rest = notInView(scene, camera, seen);
      warmInfo.view = count; warmInfo.later = rest.length;
      if (!compileLater(rest)) return count + (renderer.compile(scene, camera).size ?? 0);
    }
    return count;
  } catch { return 0; }
}
/** What the staged warm-up did: programs' materials compiled for the view, objects handed on for later. */
export const warmInfo = { view: 0, later: 0 };

/** What decides an object's program besides its material: the kind of object and its geometry's attributes. */
function variantKey(object) {
  const material = object.material;
  const ids = Array.isArray(material) ? material.map((m) => m?.id).join('+') : material.id;
  const g = object.geometry;
  const attributes = g?.attributes ? Object.keys(g.attributes).sort().join(' ') : '';
  const morph = g?.morphAttributes ? Object.keys(g.morphAttributes).length : 0;
  return ids + '|' + object.type + (object.isInstancedMesh ? (object.instanceColor ? 'ic' : 'i') + (object.morphTexture ? 'm' : '') : '') + (object.isSkinnedMesh ? 's' : '') + (object.isBatchedMesh ? 'b' : '') + '|' + attributes + '|' + morph;
}

/**
 * The scene's drawable objects that `seen` (inView) left out, one for each material and kind of object,
 * shown ones first and then hidden ones, each group nearest the camera first.
 */
export function notInView(scene, camera, seen) {
  const skip = new Set(), taken = new Set();
  seen.traverse((object) => { skip.add(object); taken.add(variantKey(object)); });
  const c = camera.matrixWorld.elements;
  const rest = [];
  const walk = (object, shown) => {
    shown = shown && object.visible;
    if ((object.isMesh || object.isPoints || object.isLine || object.isSprite) && object.material && !skip.has(object)) {
      const key = variantKey(object);
      if (!taken.has(key)) {
        taken.add(key);
        const e = object.matrixWorld.elements, b = object.geometry?.boundingSphere;
        let x = e[12], y = e[13], z = e[14];
        if (b) { const p = b.center; x += e[0] * p.x + e[4] * p.y + e[8] * p.z; y += e[1] * p.x + e[5] * p.y + e[9] * p.z; z += e[2] * p.x + e[6] * p.y + e[10] * p.z; }
        rest.push({ object, shown, d: Math.hypot(x - c[12], y - c[13], z - c[14]) });
      }
    }
    for (const child of object.children) walk(child, shown);
  };
  walk(scene, true);
  rest.sort((a, b) => (a.shown === b.shown ? a.d - b.d : a.shown ? -1 : 1));
  return rest.map((e) => e.object);
}

/**
 * A stand-in for the scene that hands renderer.compile only the drawable objects the camera can see.
 * It culls as three's draw does (2026-12-14: an object with no bounds yet used to count as seen, and so did
 * one on a layer the camera does not show or with nothing to draw: 48 of 185 programs warmed for the view
 * at the Ferry Building start were never drawn). The bounds three would work out in the first frame are
 * worked out here.
 */
export function inView(scene, camera) {
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const seen = [];
  const drawn = (m) => m && m.visible !== false;
  const walk = (object) => {
    if (!object.visible) return;
    if ((object.isMesh || object.isPoints || object.isLine || object.isSprite) && object.material && object.layers.test(camera.layers)
      && (Array.isArray(object.material) ? object.material.some(drawn) : drawn(object.material)) && !(object.isInstancedMesh && object.count === 0)) {
      // (an object three would not cull, or one whose bounds cannot be worked out, counts as seen)
      let hit = true;
      try {
        if (object.frustumCulled && !object.isSprite) {
          if (object.boundingSphere === null && typeof object.computeBoundingSphere === 'function') object.computeBoundingSphere(); // (instanced, skinned, batched)
          else if (object.geometry && object.geometry.boundingSphere === null) object.geometry.computeBoundingSphere();
          if (object.geometry?.boundingSphere || object.boundingSphere) hit = frustum.intersectsObject(object);
        }
      } catch { hit = true; }
      if (hit) seen.push(object);
    }
    for (const child of object.children) walk(child);
  };
  walk(scene);
  return { traverse(visit) { for (const object of seen) visit(object); }, traverseVisible() {}, count: seen.length };
}
