// The game's playground along the course (waterfront/playground): its time trials, speed traps,
// photo hunts, drift zones and jumps, each with a marker on the street, an intro card, a 3, 2, 1
// count, a run with its clock and a result card with a medal and a best kept on the device.
//
// Every rule is the game's own module: the challenges and their rules (playground/challenges.mjs),
// the runs (runs.mjs: each kind's state machine, stepped with a sample of the car and the view), the
// scores and medals (score.mjs), the bests (bests.mjs, kept under its own key with what the device
// keeps) and the trials' courses (race/courses.mjs buildCourse, the race's gates). What is written
// here is the glue the page module keeps inline round them (playground/index.js attachPlayground:
// its tick, begin, end, finishResult and quit, its keys, and the words of its cards, run box, count
// and toasts). Each piece names the lines it mirrors; visionos/tests/drift-guard.spec-node.mjs fails
// when they change, and visionos/tests/playground.spec-node.mjs runs index.js itself, untouched, on
// a stand-in page beside the drive core and holds this to it tick by tick.
//
// The page's frame runs once a drawn frame, after main.js's; here once a tick, after the core's, on
// the page clock `ms` (the tick's own time). The drive holds the city only near its route, so of the
// game's challenges the drive carries those the cab can reach and run there (`heldChallenges`): a
// marker the free drive can come within its reach of, a photo hunt whose every sight it can come
// within range of, and, for a trial, a course that stays inside the slice: on this course the two
// time trials (Ferry Building to Pier 39, Pier 39 to Ghirardelli) and the Embarcadero speed trap.
// Not carried: the deliveries (their drops are on the streets round the start, off the course),
// the city map and its waypoint, the small map's pins, and the photo album (a hunt's photo is
// counted as the game counts it; no picture is kept).
//
// Pure: no DOM, no clock (the page clock is the tick's), no Math.random.
import { CHALLENGES, KINDS, RULES, resolveChallenge, districtOf } from '../../waterfront/playground/challenges.mjs';
import { createRun } from '../../waterfront/playground/runs.mjs';
import { createBests, STORE_KEY } from '../../waterfront/playground/bests.mjs';
import { trialPar, clock, MPH } from '../../waterfront/playground/score.mjs';
import { buildCourse } from '../../waterfront/race/courses.mjs';
import { COURSE } from '../../waterfront/race/course.mjs';

/** Where the playground is (the frame's `playground`): markers out, a card, the count, a run, its result. */
export const PLAYGROUND_PHASES = Object.freeze({ free: 0, intro: 1, count: 2, run: 3, result: 4 });

/**
 * index.js's own numbers (a drift guard holds each to its line):
 * - frameMax: the longest frame it steps (`Math.min(0.2, ...)`)
 * - toast: s a toast stays (`toast(text, seconds = 2.2)`); takeoff: the take-off's (`, 1.2)`)
 * - go: s "GO!" stays into the run (`countLeft <= -0.5`)
 * - leave: m past the marker's reach at which an intro card goes (`RULES.markerReach + 12`)
 * - urgent: s left on a clock (not a trial's) from which it shows urgent (`h.clock < 10`)
 * - stores: the key the bests are kept under (bests.mjs STORE_KEY)
 */
export const PLAYGROUND = Object.freeze({ frameMax: 0.2, toast: 2.2, takeoff: 1.2, go: 0.5, leave: 12, urgent: 10, store: STORE_KEY });

/** The words of index.js's cards, run box and toasts (a drift guard holds them). */
export const PLAYGROUND_WORDS = Object.freeze({
  start: 'Start', later: 'Not now', retry: 'Retry', driveOn: 'Drive on', stop: 'Stop',
  untried: 'Not tried yet', best: 'Best ', noMedal: 'No medal this time', newBest: 'NEW BEST',
  lastBest: 'Last best ', first: 'Your first run here', yourBest: 'Your best ', noScore: 'No score', between: ' · ',
  stopped: 'You stopped the run.', modeEnded: 'The run was stopped.', raceEnded: 'A race started: the run was stopped.',
  got: 'Got it: ', go: 'GO!',
});

/**
 * The marker's look (view.js): a light column COLUMN_H tall (radius 1.5, its core 0.45), a ring on
 * the road (4.2 to 5.4 m, 0.12 up), the badge 5 m up; their opacities; the gold target column and
 * its ring (0.15 up); the drift zone's ring (1.2 m wide, 0.3 up); how far a marker shows (2600 m).
 * The badge keeps a size `max(5, min(60, d * .045))` high (badge min, max, perM), 3.2 wide to 1,
 * `5 + min(40, d * .02)` up (risePerM, riseMax); the column `max(1, min(6, d / 160 + air / 200))`
 * wide (width: `perM` and `perAir` divide); the ring's opacity pulses `.55 + .3 sin(clock * 3 +
 * id.length)` (ring.pulse); the target column `max(1, min(5, d / 150))` wide, its ring
 * `.6 + .35 sin(clock * 6)`. `d` is the eye's distance to the marker on the ground, `air` its height
 * over it. A drift guard holds each to view.js; the kit's PlaygroundMarks draws with them.
 */
export const PLAYGROUND_VIEW = Object.freeze({
  columnH: 70, column: Object.freeze({ radius: 1.5, segments: 20, opacity: 0.22 }), core: Object.freeze({ radius: 0.45, segments: 10, opacity: 0.55 }),
  ring: Object.freeze({ inner: 4.2, outer: 5.4, segments: 48, lift: 0.12, opacity: 0.8, pulse: Object.freeze({ base: 0.55, swing: 0.3, rate: 3 }) }),
  badge: Object.freeze({ up: 5, centre: Object.freeze([0.16, 0]), aspect: 3.2, min: 5, max: 60, perM: 0.045, risePerM: 0.02, riseMax: 40 }),
  width: Object.freeze({ min: 1, max: 6, perM: 160, perAir: 200 }),
  target: Object.freeze({ colour: '#ffd36b', core: '#fff1c2', opacity: 0.3, coreOpacity: 0.7, ringOpacity: 0.9, lift: 0.15,
    width: Object.freeze({ min: 1, max: 5, perM: 150 }), pulse: Object.freeze({ base: 0.6, swing: 0.35, rate: 6 }) }),
  zone: Object.freeze({ width: 1.2, segments: 96, lift: 0.3, opacity: 0.75 }), showM: 2600,
});

/**
 * Of the game's challenges, those the drive can carry (each resolved as index.js resolves it, a
 * trial with its course on the slice's streets): a marker within the free drive's reach (the
 * course's onRoute, past which the cab is put back, plus the marker's reach) between the drive's
 * first metre and its end, a trap's gate within reach of the cab, a photo hunt whose sights are
 * each within their range of the cab somewhere on the drive, and a trial whose course keeps
 * within `limit` m of the route, where the slice still holds the city (drive-core.mjs's own limit).
 * The deliveries are not carried. `route` the drive's route, `def` the slice's drive.
 */
/**
 * How far a held trial's course may run from the drive's route, as a share of the slice's buffer
 * (where the slice still holds the city round it): drive-core.mjs's `limit` for heldChallenges.
 */
export const TRIAL_REACH_SHARE = 0.7;

export function heldChallenges(roads, route, def, limit) {
  const reach = COURSE.onRoute + RULES.markerReach;
  const spine = [];
  for (let s = def.from; s <= def.to; s += 10) spine.push(route.at(s));
  const inside = (p, within) => { const n = route.nearest(p.x, p.z); return n.dist <= within && n.s >= def.from && n.s <= def.to - 20; };
  const list = [];
  for (const c of CHALLENGES) {
    if (c.kind === 'delivery') continue;
    let r = null;
    try {
      r = resolveChallenge(c, { trucks: null });
      if (!r) continue;
      // (index.js: `buildCourse(roads, { id: c.id, name: c.name, stops: c.stops, start: 15, runOut: 20 })`, its par and its start)
      if (c.kind === 'trial') {
        const course = buildCourse(roads, { id: c.id, name: c.name, stops: c.stops, start: 15, runOut: 20 });
        r = { ...r, course, par: trialPar(course.length), start: { x: course.startPose.x, z: course.startPose.z, heading: course.startPose.heading } };
      }
    } catch { continue; }
    if (!inside(r.start, reach)) continue;
    if (r.kind === 'trap' && !inside(r.gate, COURSE.onRoute + RULES.trap.gate)) continue;
    // (a photo hunt's every sight within its range of somewhere the cab can stand)
    if (r.kind === 'photo' && !r.targets.every((t) => spine.some((p) => Math.hypot(t.x - p.x, t.z - p.z) <= t.range + COURSE.onRoute))) continue;
    if (r.kind === 'trial') {
      let held = true;
      for (let s = 0; s <= r.course.route.length && held; s += 10) held = inside(r.course.route.at(s), limit);
      if (!held || !inside(r.course.route.at(r.course.route.length), limit)) continue;
    }
    list.push(r);
  }
  return list;
}

/** A thing to do's goal on its card (index.js showIntro `goal`; the photo key's hint is the keyboard's: `keys` false leaves it out). */
export function goalOf(c, keys = true) {
  return c.kind === 'jump' ? `Gold: ${c.par} m, clean` : c.kind === 'trial' ? `Par ${clock(c.par)} · ${(c.course.length / 1000).toFixed(1)} km`
    : c.kind === 'delivery' ? `${RULES.delivery.drops} drops · ${RULES.delivery.seconds} s` : c.kind === 'drift' ? `${RULES.drift.seconds} s in the ring`
      : c.kind === 'trap' ? 'Gold: 72 mph' : `${c.targets.length} sights · ${RULES.photo.seconds / 60} min` + (keys ? ' · photo key K' : '');
}

/**
 * `list` heldChallenges's. `host`: { storage (what the device keeps: getItem, setItem), place(pose)
 * (index.js act.place: the cab put there, standing; true when it went), ground(x, z) (the markers'
 * ground), wall() (the time a best is stamped with, ms since 1970: the app's clock) }. Each tick after the core's: frame(look, view, ms), `look` what main.js's `get()` gives it
 * ({ mode, car, fare, menuOpen, cameraMode, autopilot, raceBusy }), `view` the camera ({ x, z, fx,
 * fz }) and `ms` the page clock.
 */
export function createPlayground(list, host) {
  let bests = createBests(host.storage);
  const byId = new Map(list.map((c) => [c.id, c]));
  // phase: 'free' (markers out), 'intro' (a card), 'count' (3, 2, 1), 'run', 'result' (index.js)
  let phase = 'free', current = null, run = null, runT = 0, countLeft = 0, dismissed = null, lastResult = null, snapAsked = null;
  let ms = 0, lastMs = 0, toastText = null, toastUntil = 0, card = null, hud = null, count = null, zone = null, shown = { hidden: false, active: null, quiet: false, target: null };
  let version = 0, events = [];
  const toast = (text, seconds = PLAYGROUND.toast) => { toastText = text; toastUntil = ms + seconds * 1000; };

  // (index.js: `if (!g.car || g.menuOpen) return false; if (g.mode !== 'driver') return false; if (raceBusy()) return false; return !g.fare;`)
  const eligible = (g) => Boolean(g.car) && !g.menuOpen && g.mode === 'driver' && !g.raceBusy && !g.fare;

  function showIntro(c) {
    phase = 'intro'; current = c;
    const best = bests.get(c.id), d = districtOf(c.district);
    card = { kind: c.kind, kick: KINDS[c.kind].label, title: c.name, line: c.line, district: d?.name ?? '', goal: goalOf(c, false),
      best: best ? PLAYGROUND_WORDS.best + best.score : PLAYGROUND_WORDS.untried, medal: best ? best.medal ?? null : null, tried: Boolean(best),
      buttons: [PLAYGROUND_WORDS.start, PLAYGROUND_WORDS.later] };
  }

  function begin(id) {
    const c = byId.get(id);
    if (!c) return false;
    card = null;
    current = c;
    const extra = {};
    if (c.kind === 'trial') extra.course = c.course;
    run = createRun(c, extra);
    // (a jump, a trial and a trap start from their own line: the car is put there, standing)
    if (c.start.heading !== undefined && (c.kind === 'jump' || c.kind === 'trial' || c.kind === 'trap')) host.place({ x: c.start.x, z: c.start.z, heading: c.start.heading });
    zone = c.kind === 'drift' ? { x: c.center.x, z: c.center.z, radius: c.radius ?? 0, colour: KINDS.drift.colour } : null;
    phase = 'count'; countLeft = RULES.countdown; runT = 0; lastResult = null;
    events.push({ type: 'start', id: c.id, kind: c.kind });
    return true;
  }

  function end(out) {
    zone = null; hud = null; count = null;
    const c = current;
    phase = 'result';
    const k = KINDS[c.kind];
    card = { kind: c.kind, kick: k.label + PLAYGROUND_WORDS.between + c.name, buttons: [PLAYGROUND_WORDS.retry, PLAYGROUND_WORDS.driveOn] };
    if (out.status === 'done') {
      // (index.js: `bests.record(c.id, out.result)`, stamped with the page's Date.now(): here the app's clock)
      const rec = bests.record(c.id, out.result, host.wall?.() ?? 0);
      lastResult = { id: c.id, ...out.result, isNew: rec.isNew, best: rec.best.score };
      Object.assign(card, {
        score: out.result.score.toLocaleString('en-US'), medal: out.result.medal ?? null, noMedal: out.result.medal ? null : PLAYGROUND_WORDS.noMedal,
        newBest: Boolean(rec.isNew && rec.previous), detail: out.result.detail,
        best: rec.isNew ? (rec.previous ? `${PLAYGROUND_WORDS.lastBest}${rec.previous.score}` : PLAYGROUND_WORDS.first) : `${PLAYGROUND_WORDS.yourBest}${rec.best.score}`,
      });
      events.push({ type: 'result', id: c.id, kind: c.kind, score: out.result.score, medal: out.result.medal, isNew: rec.isNew });
    } else {
      lastResult = { id: c.id, failed: out.reason };
      Object.assign(card, { title: PLAYGROUND_WORDS.noScore, detail: out.reason });
      events.push({ type: 'fail', id: c.id, kind: c.kind, reason: out.reason });
    }
    run = null;
  }
  function finishResult() { card = null; phase = 'free'; dismissed = current?.id ?? null; current = null; }
  function quit(reason = PLAYGROUND_WORDS.stopped) { if (phase === 'run' || phase === 'count') end({ status: 'failed', reason }); }

  // (index.js keys: `y` starts from a card or retries, `x` puts a card away, drives on or stops a run, `k` takes a hunt's photo)
  function key(k) {
    const before = version;
    if (k === 'y') { if (phase === 'intro' && current) begin(current.id); else if (phase === 'result' && current) begin(current.id); }
    else if (k === 'x') {
      if (phase === 'intro') { dismissed = current.id; phase = 'free'; current = null; card = null; }
      else if (phase === 'result') finishResult();
      else if (phase === 'run' || phase === 'count') quit(PLAYGROUND_WORDS.stopped);
    } else if (k === 'k' && phase === 'run' && current?.kind === 'photo') snapAsked = 'key';
    version = before + 1;
  }

  // (index.js sample: the camera's place and its look flattened, the car and the run's own clock)
  const sample = (g, dt, view) => {
    const flat = Math.hypot(view.fx, view.fz) || 1;
    return { t: runT, dt, car: g.car, onFoot: null, view: { x: view.x, z: view.z, fx: view.fx / flat, fz: view.fz / flat } };
  };
  function runBox(h) {
    const c = current;
    hud = { kind: c.kind, label: KINDS[c.kind].label, name: c.name, clock: clock(h.clock), urgent: c.kind !== 'trial' && h.clock < PLAYGROUND.urgent,
      lines: [...h.lines], progress: Math.round(100 * Math.max(0, Math.min(1, h.progress))), stop: PLAYGROUND_WORDS.stop, target: h.target ? { ...h.target } : null };
  }
  function onEvents(out) {
    for (const e of out) {
      if (e.type === 'photo') { toast(PLAYGROUND_WORDS.got + e.target.name); events.push({ type: 'photo', id: current.id, kind: 'photo', sight: e.target.id }); }
      else if (e.type === 'miss') toast(e.hint);
      else if (e.type === 'drop') toast(`Drop ${e.n} delivered · ${e.street}`);
      else if (e.type === 'takeoff') toast(`Airborne at ${Math.round(e.speed * MPH)} mph!`, PLAYGROUND.takeoff);
    }
  }

  /**
   * One frame of index.js's tick, after the core's tick, at the page clock `at` (ms): its time
   * since the last frame as the page takes it (`Math.min(0.2, Math.max(0, (ms - lastFrame) / 1000))`).
   */
  function frame(g, view, at) {
    ms = at;
    const dt = Math.min(PLAYGROUND.frameMax, Math.max(0, (at - lastMs) / 1000));
    lastMs = at;
    if (toastText !== null && ms > toastUntil) toastText = null;
    const me = g.car;
    const live = phase === 'count' || phase === 'run';
    // (a race, the fly view or the intro menu ends a run without a score)
    if (live && (g.mode !== 'driver' || g.raceBusy)) quit(g.mode !== 'driver' ? PLAYGROUND_WORDS.modeEnded : PLAYGROUND_WORDS.raceEnded);
    // Keep the windscreen clear. Active targets and the chosen route draw separately.
    const hideMarkers = g.mode === 'intro' || g.raceBusy || Boolean(g.autopilot) || (g.mode !== 'flight' && g.cameraMode === 'cabin');
    if (phase === 'free' && me && eligible(g)) {
      const speed = Math.abs(g.car.speed);
      let best = null, bd = Infinity;
      for (const c of list) { const d = Math.hypot(c.start.x - me.x, c.start.z - me.z); if (d < bd) { bd = d; best = c; } }
      // (a card put away shows again once the player has left its marker)
      if (dismissed && byId.has(dismissed) && Math.hypot(byId.get(dismissed).start.x - me.x, byId.get(dismissed).start.z - me.z) > RULES.rearm) dismissed = null;
      if (best && bd <= RULES.markerReach && speed <= RULES.markerSpeed && best.id !== dismissed) showIntro(best);
    } else if (phase === 'intro') {
      if (!me || !eligible(g) || Math.hypot(current.start.x - me.x, current.start.z - me.z) > RULES.markerReach + PLAYGROUND.leave) { dismissed = null; phase = 'free'; current = null; card = null; }
    } else if (phase === 'count') {
      countLeft -= dt;
      count = countLeft > 0 ? String(Math.ceil(countLeft)) : PLAYGROUND_WORDS.go;
      if (countLeft <= -PLAYGROUND.go) count = null;
      if (countLeft <= 0 && phase === 'count') { phase = 'run'; runT = 0; }
    } else if (phase === 'run') {
      if (countLeft > -PLAYGROUND.go) { countLeft -= dt; if (countLeft <= -PLAYGROUND.go) count = null; }
      runT += dt;
      const s = sample(g, dt, view);
      if (snapAsked) { s.snap = true; snapAsked = null; }
      const out = run.step(s);
      onEvents(out.events);
      if (out.status === 'running') runBox(out.hud);
      else end(out);
    }
    if (phase !== 'run') hud = null;
    if (phase !== 'count' && phase !== 'run') count = null;
    shown = { hidden: hideMarkers, active: phase === 'run' || phase === 'count' ? current?.id ?? null : null, target: phase === 'run' ? run?.state.hud.target ?? null : null,
      quiet: phase !== 'run' && phase !== 'count' && (g.fare?.phase === 'pickup' || g.fare?.phase === 'drop') };
    version++;
  }

  /** What the app shows now: the card, the count, the run box, the toast and the markers' state. */
  function text(me) {
    const target = hud?.target ?? null;
    return {
      phase: PLAYGROUND_PHASES[phase], id: current?.id ?? null, card, count, toast: toastText,
      run: hud ? { ...hud, target: target ? { ...target, words: `${target.label} · ${Math.round(Math.hypot(target.x - me.x, target.z - me.z))} m`, bearing: Math.atan2(target.x - me.x, -(target.z - me.z)) } : null } : null,
      // (the target's foot on the game's ground, where view.js stands it: `ground(targetAt.x, targetAt.z)`)
      view: { ...shown, target: shown.target ? { ...shown.target, y: host.ground(shown.target.x, shown.target.z) } : null, zone },
    };
  }

  return {
    frame, key, text, quit,
    phase: () => PLAYGROUND_PHASES[phase],
    version: () => version,
    takeEvents: () => { const out = events; events = []; return out; },
    /** The trial now counting, running or showing its result (its course's route), else null. */
    course: () => (current?.kind === 'trial' && phase !== 'free' && phase !== 'intro' ? current.course.route : null),
    /** The bests read again from `storage`, when the device's record came in. */
    restore(storage) { bests = createBests(storage); },
    /** A new drive: no card, no run; the bests stay. */
    reset() {
      phase = 'free'; current = null; run = null; runT = 0; countLeft = 0; dismissed = null; lastResult = null; snapAsked = null;
      // (the drive's clock starts again with the drive)
      lastMs = 0; toastText = null; card = null; hud = null; count = null; zone = null; shown = { hidden: false, active: null, quiet: false, target: null };
    },
    /** The markers: each thing to do's place, kind and words, on the ground. */
    markers: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, label: KINDS[c.kind].label, colour: KINDS[c.kind].colour, glyph: KINDS[c.kind].glyph,
      x: c.start.x, y: host.ground(c.start.x, c.start.z), z: c.start.z })),
    /** index.js's state() as the tests read it. */
    state: () => ({ phase, id: current?.id ?? null, t: runT, hud: run?.state.hud ?? null, last: lastResult, bests: bests.all(), dismissed }),
  };
}
