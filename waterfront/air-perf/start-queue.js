// The start's far districts after the first frame (air-perf 3, 2026-12-02).
//
// main.js builds some 60 parts of the city before the first frame. A few of them are whole districts
// far from where the player starts (the Marina's harbor and landmarks, the Chestnut Street restaurants,
// the Marina houses, the Prado frontages, Alamo Square, Lombard Street, the ballpark): together about
// 1 s of the main thread at CPU x1 and 3 s at x3, for things the start view cannot show up close.
// Here such a part is built only when it is within NEAR_M of the start (within HERE_M where a start has only the streets of its
// own race: a part further off may look for houses that come with the rest of the city). Each other one waits in a
// queue and is built after the first frame, one part per task (several on a computer that is slow at every
// picture, SLOW_STRETCH, but not while the start menu waits), nearest to the camera first, with a frame drawn
// between two tasks, so the menu keeps drawing and answering while the rest arrives.
// Once the player drives (or walks), a waiting part is built only when the camera comes within
// DRIVE_NEAR_M of it: a part costs 0.1 to 0.3 s at x1, a stall the first minute of a drive does not need.
//   const queue = createStartQueue({ at: car, enabled });
//   queue.later(name, [x, z], build, assign, afterLate);  // assign(result) at once or later;
//                                                         // afterLate(result) only when built late
//   await queue.here();       // the start's own parts so far, where they are built in pieces (`pieces`): before anything uses them
//   queue.started();          // end of the start: what is queued from now on is never built at once
//   queue.pump(camera.position, wide);   // once per frame, after the frame is drawn (wide: menu, fly mode)
//   queue.pump(car, true, HERE_M);       // behind the loading picture: only the parts that it waits for
//   queue.pending(); queue.info();
// The code of a far part can stay out of the start's script (load-time T2, 2026-12-14): name its
// module in `code` before `later`, and `build` gets the loaded module. A part built at the start
// loads its code at once (await the promise before `later`); a queued part loads it after the
// first frame (all queued parts' code is fetched at the first pump), then builds in a later task.
// A part whose build returns steps (steps.mjs) runs STEP_MS of them after each frame, so it never stops the
// picture (a computer that takes seconds for a picture gives it more: SLOW_SHARE); at the start, and for a caller
// that does not queue, all its steps run at once. With `pieces` (a runner of steps that rests between them:
// load-time/early-game.mjs, behind the start menu) the start's own parts wait for here(), one after the other.
// A queued part whose code is late does not hold up the others; one whose code fails to load is dropped.
//   await queue.code({ name: [[x, z], () => import('./part/index.js')] });
//   queue.later(name, [x, z], (part) => part.create(...), assign, afterLate);
// The game's own long work goes the same way, before every waiting part: the rest of the city (main.js upgradeWorld).
//   await queue.job(name, steps);  // steps: a generator (steps.mjs); resolves with its result
// Off (everything built at once, as before) with ?deferStart=0, ?trailer=, ?quality=cinema, a review
// camera (?sight, ?photo, ?reviewCamera, ?buildingId) and ?fly=1 (governed by main.js's `enabled`);
// ?deferStart=1 keeps it on with a review camera (for pictures of what the queue builds).
import { Frustum, Matrix4 } from 'three';
import { pageQuality } from '../load-time/quality.js';
import { AIR_LITE } from './lite.js';
import { phase, settleShare } from './ready.js';
import { isSteps, runSteps, stepsOf } from './steps.mjs';

export const NEAR_M = 1500;
/** Where the queued parts stand (metres, the game's frame), for "near the start" and "nearest first". */
export const LATE_SITES = {
  harbor: [-3990, -1221], fortMason: [-3329, -1165], chestnut: [-3902, -533], marina: [-4078, -999],
  alamo: [-3602, 2120], lombard: [-2202, -733], chestnutSteps: [-2490, -775], ballpark: [388, 1876],
  greatHighway: [-10180, 4600], highway: [-6000, -700],
  wharf: [-1800, -1480], // Pier 35 to the Hyde Street Pier (waterfront/wharf)
  bluff: [-6900, -1500], // the Warming Hut, Torpedo Wharf and Fort Point's shore (waterfront/marine-drive/west-bluff.js)
  parc: [-476, 1361], // Museum Parc at Third and Folsom (waterfront/soma-streets/museum-parc.js)
  mason: [-5000, -1080], // the warehouses on Old Mason Street and the East Beach lot (waterfront/presidio-frontages)
  herbCaen: [-140, -170], // the ribbon and the two sculptures on Herb Caen Way (waterfront/public-art)
  crissy: [-6330, -900], pier70: [800, 3930], japantown: [-3180, 1140],
  haight: [-4880, 2860],
  presidioTerrace: [-5808, 800],
  arguello: [-5790, 900], // the Presidio's Arguello Gate and Temple Emanu-El's dome (waterfront/arguello)
  chinatown: [-1105, 140], // Grant Ave and Waverly Pl's signs, balconies and eaves (waterfront/chinatown-street)
  upperMarket: [-3130, 3130], // Market Street's F-line from Octavia to Castro and the Castro flag (waterfront/upper-market)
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
/** A district this near is what the player sees when the game puts them there (metres to its middle). */
export const HERE_M = 1000;
/** Time a part in steps may take after one frame: in play, on the menu, and while the game waits for the city. */
export const STEP_MS = 4, MENU_STEP_MS = 12, SETTLE_STEP_MS = 40;
/** The rest of the city is 5 to 10 s of work on a slow computer. One that draws a picture in seconds (a computer without
 *  a graphics chip, the release check) gave it 64 ms a picture, and the city was not in after 4 minutes (2026-12-25).
 *  So the game's own jobs may take more of a frame that takes over SLOW_FRAME_MS to draw, up to half of the time at SLOWEST_FRAME_MS.
 *  The far places too (2026-12-30), and the next one goes on with what one leaves of that time: with 192 ms a picture and a picture
 *  of its own for each small part, the 17 of a start take 43 pictures at best, 2 minutes at 2.4 s. But only on a computer that is slow
 *  all the time (SLOW_STRETCH: all of its last pictures took over a quarter of a second), not after two long pictures. */
export const SLOW_FRAME_MS = 250, SLOWEST_FRAME_MS = 600, SLOW_SHARE = 0.5, SLOW_STRETCH = 8;
export function jobBudget(small, drawMs = 0) {
  const share = SLOW_SHARE * Math.min(1, (drawMs - SLOW_FRAME_MS) / (SLOWEST_FRAME_MS - SLOW_FRAME_MS));
  return Math.max(small, drawMs * share);
}

/** A step longer than this is named in info().slow: it needs another yield. */
export const SLOW_STEP_MS = 8;

export function createStartQueue({ at, enabled = true, nearM = NEAR_M, now = () => performance.now(), pieces = null, failed = (name, error) => console.warn(`[start-queue] ${name}`, error) } = {}) {
  const queue = [];
  const stats = { enabled, atStart: 0, deferred: 0, built: 0, failed: 0, buildMs: 0, longestMs: 0, order: [], steps: 0, slow: [], jobs: [] };
  let starting = true, gap = 0, busy = false, fetched = 0; // (fetched: the code of the parts this near is asked for, metres)
  /** The game goes on without a part that fails, and says so (`failed`; the game reports it, main.js). */
  const drop = (job, error, where = '') => { stats.failed++; failed(job.name + where, error); };
  const near = (site) => !site || !at || Math.hypot(site[0] - at.x, site[1] - at.z) < nearM;
  /** Does a part there stand less than `m` metres from `position`? (One without a site stands everywhere.) */
  const within = (site, position, m) => !site || !position || m === Infinity || Math.hypot(site[0] - position.x, site[1] - position.z) < m;
  /** name -> { load, promise, mod } for parts whose code loads on demand. */
  const codes = new Map();
  /** The game's own work in steps, first come first served, before the queued parts. */
  const jobs = [];
  /** The start's own parts that wait for here(). */
  const first = [];
  function fetchCode(entry) {
    entry.promise ??= Promise.resolve().then(entry.load).then((mod) => { entry.mod = mod; return mod; }, (error) => { entry.failed = error ?? true; throw error; });
    return entry.promise;
  }
  function run(job, late) {
    const t0 = now();
    let result;
    const code = codes.get(job.name);
    try {
      result = code ? job.build(code.mod) : job.build();
      if (late && isSteps(result) && !phase.whole) { running = { job, steps: result, ms: 0, n: 0 }; work(); return; }
      result = runSteps(result);
    } catch (error) { drop(job, error); return; }
    finish(job, result, now() - t0, late);
  }
  /** The part (or job) that is built now; does the menu show, or does the car stand; what other parts had of this picture's time (ms). */
  let running = null, menu = true, before = 0;
  // (not while the start menu waits for its visitor, behind the photo or after it: the far places are built in short turns there, and a press
  //  is answered between two of them. The game's own jobs, the rest of the city, may take up to half of a slow picture's time there too)
  const slow = () => (phase.stretch ?? 1) >= SLOW_STRETCH && !(phase.share < 1);
  const smallMs = () => (phase.settling ? SETTLE_STEP_MS * settleShare() : (menu ? MENU_STEP_MS : STEP_MS) * (phase.stretch ?? 1));
  /** Steps of the running part (or job) until this frame's time is up (one at least). */
  function work() {
    const { job, steps } = running, t0 = now();
    const own = phase.whole ? Infinity : (job.resolve || slow() ? jobBudget(smallMs(), phase.drawMs) : smallMs()) - before;
    // (in play: as far as the frame has time left, ready.js createPurse; none: the next frame's pump asks again)
    const budget = phase.settling || phase.whole ? own : phase.room(job.resolve ? 'the city' : 'a far place', own);
    if (!(budget > 0)) return;
    let r = null, t = t0;
    try {
      do {
        r = steps.next();
        const end = now();
        stats.steps++; running.n++;
        if (end - t > SLOW_STEP_MS && stats.slow.length < 60) stats.slow.push([job.name, running.n, Math.round(end - t)]);
        t = end;
      } while (!r.done && t - t0 < budget);
    } catch (error) {
      running = null;
      if (job.reject) job.reject(error); else drop(job, error);
      return;
    }
    running.ms += t - t0;
    phase.spend?.(t - t0);
    if (!r.done) return;
    const { ms } = running;
    running = null;
    if (job.resolve) { stats.jobs.push([job.name, Math.round(ms)]); job.resolve(r.value); return; }
    finish(job, r.value, ms, true, true);
  }
  function finish(job, result, ms, late, spent = false) {
    if (late && !spent) phase.spend?.(ms);
    stats.built++; stats.buildMs += ms; stats.longestMs = Math.max(stats.longestMs, ms);
    if (late) stats.order.push([job.name, Math.round(ms)]);
    job.assign?.(result);
    if (late) try { job.afterLate?.(result); } catch (error) { failed(`${job.name} after`, error); }
  }
  // A queued part runs in its own task after the frame (a MessageChannel message), not inside it.
  const channel = typeof MessageChannel === 'function' ? new MessageChannel() : null;
  let focus = at, reach = Infinity;
  function next() {
    busy = false; before = 0;
    const t0 = now();
    // (a slow computer: the next part has what is left of the time when one has ended)
    while (turn() && slow() && (before = now() - t0) < jobBudget(smallMs(), phase.drawMs));
  }
  /** One job or part, or a piece of it. Has a part ended? (After a job nothing more: who waits for its result comes first.) */
  function turn() {
    if (running) { const part = !running.job.resolve; work(); return part && !running; }
    if (jobs.length) { const job = jobs.shift(); running = { job, steps: job.steps, ms: 0, n: 0 }; work(); return false; }
    // The nearest part whose code is here. A part whose code is still on the way keeps its place and
    // does not hold up the parts behind it (a slow or hanging file); it is built in a later task, after
    // the module has arrived. A part whose code did not load is dropped: the game goes on without it.
    // (`reach`: on a drive, only a part near the camera; a far part does not take the turn of a near one that waits for its code)
    // (in play a new one begins in a frame that has time left)
    if (!phase.settling && !phase.whole && !(phase.room('a far place', STEP_MS * (phase.stretch ?? 1)) > 0)) return false;
    let best = -1, bestD = Infinity;
    for (let i = queue.length - 1; i >= 0; i--) {
      const code = codes.get(queue[i].name);
      if (code?.failed) {
        const [job] = queue.splice(i, 1);
        if (best > i) best--;
        drop(job, code.failed, ' code');
        continue;
      }
      const s = queue[i].site, d = s && focus ? Math.hypot(s[0] - focus.x, s[1] - focus.z) : 0;
      if (d >= reach) continue;
      if (code && !code.mod) { fetchCode(code).catch(() => {}); continue; }
      if (d <= bestD) { bestD = d; best = i; }
    }
    if (best < 0) return false;
    const [job] = queue.splice(best, 1);
    run(job, true);
    return !running;
  }
  if (channel) { channel.port1.onmessage = next; channel.port1.unref?.(); } // (node: the port does not hold the process open)
  const post = () => { if (channel) channel.port2.postMessage(0); else setTimeout(next, 0); };
  return {
    code(table) {
      const now = [];
      for (const [name, [site, load]] of Object.entries(table)) {
        const entry = { site, load, promise: null, mod: null };
        codes.set(name, entry);
        if (!enabled || (starting && near(site))) now.push(fetchCode(entry));
      }
      return Promise.all(now);
    },
    /** The start's own parts that `later` has taken so far, in their order. (One of them may bring another.) */
    async here() {
      while (first.length) {
        const job = first.shift(), code = codes.get(job.name), t0 = now();
        try { finish(job, await pieces(stepsOf(code ? job.build(code.mod) : job.build())), now() - t0, false); }
        catch (error) { drop(job, error); }
      }
    },
    later(name, site, build, assign, afterLate) {
      const job = { name, site, build, assign, afterLate };
      const code = codes.get(name);
      // (a part whose code is not here yet waits in the queue, also when it stands near the start)
      if ((!enabled || (starting && near(site))) && (!code || code.mod)) { stats.atStart++; if (pieces && starting) first.push(job); else run(job, !starting); return; }
      stats.deferred++;
      queue.push(job);
    },
    /** Work of the game itself, a few milliseconds after each frame (a generator). The promise has its result, or its error.
     *  (no frames, no work: in a hidden tab it waits, as the game does) */
    job(name, steps) {
      return new Promise((resolve, reject) => jobs.push({ name, steps, resolve, reject }));
    },
    started() { starting = false; },
    /** `parts` false: only the game's own jobs (the queued parts stand on the whole city, which is not in yet). A number: only the
     *  parts within so many metres of `position` (behind the loading picture: what that waits for). */
    pump(position, wide = true, parts = true) {
      const m = parts === true ? Infinity : parts || 0;
      // (after the first frame: fetch the queued parts' code, so a part does not wait for it at its turn)
      if (!starting && m > fetched) { fetched = m; for (const code of codes.values()) if (within(code.site, position, m)) fetchCode(code).catch(() => {}); }
      if (busy || starting) return;
      menu = wide;
      // (told with every picture: a part may also begin in what the running one leaves of the time)
      reach = Math.min(m, !wide && position ? DRIVE_NEAR_M : Infinity);
      if (position) focus = { x: position.x, z: position.z };
      if (running || jobs.length) { busy = true; post(); return; }
      if (!queue.length || !m) return;
      // (air-perf 4: no gap while the game waits for the city; slow frames: none either when a frame is already several parts long)
      if (++gap <= GAP_FRAMES && !phase.settling && !((phase.stretch ?? 1) >= 4)) return;
      if (!queue.some((j) => within(j.site, position, reach))) return;
      gap = 0; busy = true;
      post();
    },
    pending() { return queue.length + jobs.length + (running ? 1 : busy ? 1 : 0); },
    /** Parts still to build that a drive from `at` builds (within DRIVE_NEAR_M, or with no site), and one now building (or a job). */
    pendingNear(at) { return queue.filter((j) => !j.site || Math.hypot(j.site[0] - at.x, j.site[1] - at.z) < DRIVE_NEAR_M).length + jobs.length + (running || busy ? 1 : 0); },
    /** Is a part that stands round `at` (within HERE_M) still to build? The loading picture waits for it (main.js). */
    pendingHere(at) { return [...queue, ...(running ? [running.job] : [])].some((j) => j.site && Math.hypot(j.site[0] - at.x, j.site[1] - at.z) < HERE_M); },
    info() { return { ...stats, pending: queue.length + jobs.length + (running ? 1 : 0), running: running?.job.name ?? null, order: stats.order.slice(), jobs: stats.jobs.slice() }; },
  };
}

/**
 * Start the GPU's compile of the scene's materials now, without waiting for it (with
 * KHR_parallel_shader_compile the link runs on the browser's own threads while the start goes on
 * building). The first frame then finds most programs linked instead of waiting for some 300 of them.
 *
 * mode 'all' (as before): every material in the scene, drawn by the first frame or not (hidden parts,
 * things behind the camera: about half of the programs at the Marina start).
 * mode 'view': only the materials of objects the camera can see now, so the programs the first frame
 * waits for are not queued behind ones it does not draw. The rest compile when they first come into view
 * (shader-gate.js). ?warmPrograms=all|view|0 picks the mode for a run.
 */
export function warmPrograms(renderer, scene, camera, mode = 'all') {
  if (mode === '0' || !AIR_LITE || !renderer?.extensions?.get?.('KHR_parallel_shader_compile') || renderer.debug?.checkShaderErrors) return 0;
  try {
    if (mode !== 'view') return renderer.compile(scene, camera).size ?? 0;
    return renderer.compile(inView(scene, camera), camera, scene).size ?? 0;
  } catch { return 0; }
}

/** A stand-in for the scene that hands renderer.compile only the drawable objects the camera can see. */
export function inView(scene, camera) {
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const seen = [];
  const walk = (object) => {
    if (!object.visible) return;
    if ((object.isMesh || object.isPoints || object.isLine || object.isSprite) && object.material) {
      // (an object three would not cull, or one with no bounds yet, counts as seen)
      let hit = true;
      try { if (object.frustumCulled && !object.isSprite && (object.geometry?.boundingSphere || object.boundingSphere)) hit = frustum.intersectsObject(object); } catch { hit = true; }
      if (hit) seen.push(object);
    }
    for (const child of object.children) walk(child);
  };
  walk(scene);
  return { traverse(visit) { for (const object of seen) visit(object); }, traverseVisible() {}, count: seen.length };
}
