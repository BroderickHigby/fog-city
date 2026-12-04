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
// Off (everything built at once, as before) with ?deferStart=0, ?trailer=, ?quality=cinema, a review
// camera (?sight, ?photo, ?reviewCamera, ?buildingId) and ?fly=1 (governed by main.js's `enabled`);
// ?deferStart=1 keeps it on with a review camera (for pictures of what the queue builds).
import { pageQuality } from '../load-time/quality.js';
import { AIR_LITE } from './lite.js';
import { phase } from './ready.js';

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
export const BUILD_SLICE_MS = 3;
/** While the player drives or walks, a queued part is built only once the camera is this near it
 *  (on the menu and in fly mode, where the view is wide, they are built one after another). */
export const DRIVE_NEAR_M = 2200;

export function createStartQueue({ at, enabled = true, now = () => performance.now() } = {}) {
  const queue = [];
  const stats = { enabled, atStart: 0, deferred: 0, built: 0, failed: 0, buildMs: 0, longestMs: 0, slices: 0, longestSliceMs: 0, order: [] };
  let starting = true, gap = 0, busy = false;
  const near = (site) => !site || !at || Math.hypot(site[0] - at.x, site[1] - at.z) < NEAR_M;
  function run(job, late) {
    const t0 = now();
    let result;
    let done = true;
    try {
      if (job.stepped) {
        const iterator = job.iterator ??= job.build();
        let step;
        do { step = iterator.next(); } while (!step.done && (!late || now() - t0 < BUILD_SLICE_MS));
        result = step.value; done = step.done;
      } else result = job.build();
    } catch (error) { stats.failed++; console.warn(`[start-queue] ${job.name}`, error); return; }
    const ms = now() - t0;
    stats.buildMs += ms; stats.longestMs = Math.max(stats.longestMs, ms);
    if (job.stepped && late) {
      job.workMs = (job.workMs ?? 0) + ms;
      stats.slices++; stats.longestSliceMs = Math.max(stats.longestSliceMs, ms);
      if (!done) { queue.unshift(job); return; }
    }
    stats.built++;
    if (late) stats.order.push([job.name, Math.round(job.workMs ?? ms)]);
    job.assign?.(result);
    if (late) try { job.afterLate?.(result); } catch (error) { console.warn(`[start-queue] ${job.name} (after)`, error); }
  }
  // A queued part runs in its own task after the frame (a MessageChannel message), not inside it.
  const channel = typeof MessageChannel === 'function' ? new MessageChannel() : null;
  let focus = at, allowDistant = true;
  function eligible(job, position, wide) {
    if (wide || !job.site || !position) return true;
    if (Math.hypot(job.site[0] - position.x, job.site[1] - position.z) < DRIVE_NEAR_M) return true;
    // Distant prefetch is exclusively for jobs that yield. Monolithic builders retain
    // the driving radius and the idle-controls check even if given a prefetch region.
    if (!job.stepped || !job.prefetch) return false;
    const { bounds: [x0, z0, x1, z1], radius } = job.prefetch;
    return Math.hypot(Math.max(x0 - position.x, 0, position.x - x1),
      Math.max(z0 - position.z, 0, position.z - z1)) < radius;
  }
  const wide = () => typeof allowDistant === 'function' ? allowDistant() : allowDistant;
  function next() {
    busy = false;
    if (!queue.length) return;
    let best = -1, bestD = Infinity;
    const distant = wide(); // Recheck after dispatch in case the player pressed gas.
    for (let i = 0; i < queue.length; i++) {
      if (!eligible(queue[i], focus, distant)) continue;
      const s = queue[i].site, d = s && focus ? Math.hypot(s[0] - focus.x, s[1] - focus.z) : 0;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) return;
    const [job] = queue.splice(best, 1);
    run(job, true);
  }
  if (channel) { channel.port1.onmessage = next; channel.port1.unref?.(); } // (node: the port does not hold the process open)
  return {
    later(name, site, build, assign, afterLate, { stepped = false, prefetch = null } = {}) {
      const job = { name, site, build, assign, afterLate, stepped, prefetch };
      if (!enabled || (starting && near(site))) { stats.atStart++; run(job, !starting); return; }
      stats.deferred++;
      queue.push(job);
    },
    started() { starting = false; },
    pump(position, mayRunDistant = true) {
      allowDistant = mayRunDistant;
      if (!queue.length || starting) return;
      // Observe control state even between dispatches so a short tap resets the parked timer.
      const distant = wide();
      if (busy) return;
      if (++gap <= GAP_FRAMES && !phase.settling && !queue[0]?.iterator) return; // (air-perf 4: no gap while the game waits for the city)
      if (!distant && !queue.some(job => eligible(job, position, false))) return;
      gap = 0; busy = true;
      if (position) focus = { x: position.x, z: position.z };
      if (channel) channel.port2.postMessage(0);
      else setTimeout(next, 0);
    },
    pending() { return queue.length + (busy ? 1 : 0); },
    info() { return { ...stats, pending: queue.length, order: stats.order.slice() }; },
  };
}

/**
 * Start the GPU's compile of every material in the scene now, without waiting for it (with
 * KHR_parallel_shader_compile the link runs on the browser's own threads while the start goes on
 * building). The first frame then finds most programs linked instead of waiting for some 300 of them.
 */
export function warmPrograms(renderer, scene, camera) {
  if (!AIR_LITE || !renderer?.extensions?.get?.('KHR_parallel_shader_compile') || renderer.debug?.checkShaderErrors) return 0;
  try { return renderer.compile(scene, camera).size ?? 0; } catch { return 0; }
}
