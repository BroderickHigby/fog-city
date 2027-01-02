// The game's playground along the course (waterfront/playground): its time trials, speed traps,
// photo hunts, drift zones and jumps, each with a marker on the street that offers it in one line
// at the edge of the view (Y, or the controller's X, plays it), a 3, 2, 1 count with what to do, a
// run with its clock, and a result card with a medal and a best kept on the device that goes by
// itself when the cab drives on (issues 489 and 491: one press starts a run and one ends it;
// leaving one, or driving away from it, costs nothing and shows nothing).
//
// Every rule is the game's own module: the kinds and their rules (playground/kinds/: each kind's
// resolve, goal, task, run and notify, through challenges.mjs and runs.mjs), the bests (bests.mjs,
// kept under its own key with what the device keeps), when a marker offers its challenge and when
// a run is driven away from (travel.mjs offersAt, createGone, cardAllowed), why a run ended in the
// card's words (brief.mjs whyEnded), the controller's buttons on the playground (pad.mjs
// cardPadAction, pad-buttons.mjs cardPad) and X held down to stop (loops/hold.mjs). What is written
// here is the glue the page module keeps inline round them (playground/index.js attachPlayground:
// its tick, showOffer, keepOffer, begin, end, finishResult, quit and drop, its keys, padCard, and
// the words of its offer, card, run box, count and toasts; loops/hold-stop.js's frame for the hold).
// Each piece names the lines it mirrors; visionos/tests/drift-guard.spec-node.mjs fails when they
// change, and visionos/tests/playground.spec-node.mjs runs index.js itself, untouched, on a
// stand-in page beside the drive core and holds this to it tick by tick.
//
// The page's frame runs once a drawn frame, after main.js's; here once a tick, after the core's, on
// the page clock `ms` (the tick's own time). The drive holds the city only near its route, so of the
// game's challenges the drive carries those the cab can reach and run there (`heldChallenges`): a
// marker the free drive can come within its reach of, a photo hunt whose every sight it can come
// within range of, and, for a trial, a course that stays inside the slice: on this course the two
// time trials (Ferry Building to Pier 39, Pier 39 to Ghirardelli) and the Embarcadero speed trap.
// Not carried: the deliveries (their drops are on the streets round the start, off the course),
// the kinds that draw their own run (cargo, oranges, curb: none is near the course), the city map
// with its waypoint, directions and Jump/Drive/Start buttons, the small map's pins, the missions, the
// loops' quiet minute, and the photo album (a hunt's photo is counted as the game counts it; no
// picture is kept).
//
// Pure: no DOM, no clock (the page clock is the tick's), no Math.random.
import { ALL_CHALLENGES, KINDS, RULES, resolveChallenge } from '../../waterfront/playground/challenges.mjs';
import { createRun } from '../../waterfront/playground/runs.mjs';
import { createBests, STORE_KEY } from '../../waterfront/playground/bests.mjs';
import { clock } from '../../waterfront/playground/score.mjs';
import { cardAllowed, createGone, createPutAway, jumpTarget, offersAt } from '../../waterfront/playground/travel.mjs';
import { startHop, stepHop } from '../../waterfront/playground/hop.mjs';
import { whyEnded } from '../../waterfront/playground/brief.mjs';
import { cardPadAction } from '../../waterfront/playground/pad.mjs';
import { cardPad } from '../../waterfront/pad-buttons.mjs';
import { createHold } from '../../waterfront/loops/hold.mjs';
import { distanceText } from '../../waterfront/units.mjs';
import { COURSE } from '../../waterfront/race/course.mjs';

/** Where the playground is (the frame's `playground`): markers out, an offer, the count, a run, its result. */
export const PLAYGROUND_PHASES = Object.freeze({ free: 0, intro: 1, count: 2, run: 3, result: 4 });

/**
 * index.js's own numbers (a drift guard holds each to its line):
 * - frameMax: the longest frame it steps (`Math.min(0.2, ...)`)
 * - toast: s a toast stays (`toast(text, seconds = 2.2)`)
 * - go: s "GO!" stays into the run (`countLeft <= -0.5`)
 * - urgent: s left on a clock (not a kind that counts up) from which it shows urgent (`h.clock < 10`)
 * - stands: m/s under which the offer has its second line (`STANDS = 1.4`)
 * - result: the result stands `s` seconds, then until the cab has moved on `m` metres (`RESULT = { s: 5, m: 12 }`)
 * - holdMax: the longest frame the hold to stop steps (loops/hold-stop.js `Math.min(0.5, ...)`)
 * - store: the key the bests are kept under (bests.mjs STORE_KEY)
 */
export const PLAYGROUND = Object.freeze({ frameMax: 0.2, toast: 2.2, go: 0.5, urgent: 10, stands: 1.4, result: Object.freeze({ s: 5, m: 12 }), holdMax: 0.5, store: STORE_KEY });

/**
 * The words of index.js's offer, cards, run box and count (a drift guard holds them), and the keys
 * each names (key-names.mjs withName and nameOf: the keyboard's key and the controller's button;
 * a touch screen, and the headset's pinch, names none): `keys` [key, button].
 */
export const PLAYGROUND_WORDS = Object.freeze({
  play: 'Play', retry: 'Retry', driveOn: 'Drive on', stop: 'Stop',
  noMedal: 'No medal this time', newBest: 'NEW BEST', lastBest: 'Last best ', first: 'Your first run here', yourBest: 'Your best ',
  go: 'GO!', hold: 'Hold X to stop', between: ' · ', noStreet: 'No clear street there',
  keys: Object.freeze({ play: Object.freeze(['Y', 'X']), retry: Object.freeze(['Y', 'A']), driveOn: Object.freeze(['X', 'B']), stop: Object.freeze(['X', 'X']), snap: Object.freeze(['K', null]) }),
});

/**
 * The marker's look (view.js): a light beam (light-beam.js) COLUMN_H tall, 1.5 m round, over the
 * marker, a ring on the road (4.2 to 5.4 m, 0.12 up), the badge 5 m up; the gold target's beam and
 * its ring (0.15 up); the drift zone's ring (1.2 m wide, 0.3 up); how far a marker shows (2600 m).
 * The badge keeps a size `max(5, min(60, d * .045))` high (badge min, max, perM), 3.2 wide to 1,
 * `5 + min(40, d * .02)` up (risePerM, riseMax), and shows only near its marker or from the air
 * (`!quiet && (air > 40 || d < 300)`: badge.air, badge.near); the ring's opacity pulses
 * `.55 + .3 sin(clock * 3 + id.length)` (ring.pulse); the target's ring `.6 + .35 sin(clock * 6)`.
 * A beam (light-beam.js updateBeam) is `opacity * smoothstep(far, 14, 45)` strong (beam.near,
 * beam.far) and `clamp(far / 150, 1, wide)` wide (beam.perM, beam.min); a marker's at opacity .75,
 * wide 6, `far` its distance from the eye `hypot(d, air)`; the target's at .95, wide 5, `far` the
 * eye's distance to its foot. A beam is gone (not drawn) at .01 strength and under. Its shader
 * (beam.shader) is the beam's colour, its alpha `middle² (1 - up)^1.3` times the strength:
 * `middle` the facing of the cylinder's surface to the eye across it, `up` the height up it (0 to
 * 1). `d` is the eye's distance to the marker on the ground, `air` its height over it. A drift
 * guard holds each to view.js and light-beam.js; the kit's PlaygroundMarks draws with them.
 */
export const PLAYGROUND_VIEW = Object.freeze({
  columnH: 70,
  beam: Object.freeze({ radius: 1.5, segments: 24, near: 14, far: 45, perM: 150, min: 1, gone: 0.01, power: 1.3,
    marker: Object.freeze({ opacity: 0.75, wide: 6 }), target: Object.freeze({ colour: '#ffb52e', opacity: 0.95, wide: 5 }) }),
  ring: Object.freeze({ inner: 4.2, outer: 5.4, segments: 48, lift: 0.12, opacity: 0.8, pulse: Object.freeze({ base: 0.55, swing: 0.3, rate: 3 }) }),
  badge: Object.freeze({ up: 5, centre: Object.freeze([0.16, 0]), aspect: 3.2, min: 5, max: 60, perM: 0.045, risePerM: 0.02, riseMax: 40, air: 40, near: 300 }),
  target: Object.freeze({ colour: '#ffd36b', ringOpacity: 0.9, lift: 0.15, pulse: Object.freeze({ base: 0.6, swing: 0.35, rate: 6 }) }),
  zone: Object.freeze({ width: 1.2, segments: 96, lift: 0.3, opacity: 0.75 }), showM: 2600,
});

/**
 * How far a held trial's course may run from the drive's route, as a share of the slice's buffer
 * (where the slice still holds the city round it): drive-core.mjs's `limit` for heldChallenges.
 */
export const TRIAL_REACH_SHARE = 0.7;

/** The kinds the drive can run: those whose run draws nothing of its own but the marker, the target and the zone (kinds/views.js). */
const RUNS_HERE = new Set(['jump', 'trial', 'drift', 'trap', 'photo']);

/**
 * Of the game's challenges (ALL_CHALLENGES), those the drive can carry, each resolved as index.js
 * resolves it (`resolveChallenge(c, { trucks, roads, world, ground })`: a trial with its course on
 * the slice's streets): a marker within the free drive's reach (the course's onRoute, past which the
 * cab is put back, plus the marker's reach) between the drive's first metre and its end, a trap's
 * gate within reach of the cab, a photo hunt whose sights are each within their range of the cab
 * somewhere on the drive, and a trial whose course keeps within `limit` m of the route, where the
 * slice still holds the city (drive-core.mjs's own limit). The deliveries are not carried, nor the
 * kinds that draw their own run. `route` the drive's route, `def` the slice's drive.
 */
export function heldChallenges(roads, route, def, limit, env = {}) {
  const reach = COURSE.onRoute + RULES.markerReach;
  const spine = [];
  for (let s = def.from; s <= def.to; s += 10) spine.push(route.at(s));
  const inside = (p, within) => { const n = route.nearest(p.x, p.z); return n.dist <= within && n.s >= def.from && n.s <= def.to - 20; };
  const list = [];
  for (const c of ALL_CHALLENGES) {
    if (!RUNS_HERE.has(c.kind)) continue;
    let r = null;
    try {
      r = resolveChallenge(c, { trucks: null, roads, ...env });
      if (!r?.start) continue;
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

/** A thing to do's goal on its offer and on the map (the kind's own `goal(c, 'card')`). */
export const goalOf = (c, where = 'card') => KINDS[c.kind].goal(c, where);

/**
 * `list` heldChallenges's. `host`: { storage (what the device keeps: getItem, setItem), place(pose)
 * (index.js act.place: the cab put there, standing; true when it went), ground(x, z) (the markers'
 * ground), wall() (the time a best is stamped with, ms since 1970: the app's clock), roads, world
 * (what a run is made with: index.js `createRun(c, { roads, world, ground, trucks })`) }. Each tick
 * after the core's: frame(look, view, ms), `look` what main.js's `get()` gives it ({ mode, car,
 * walking, fare, menuOpen, cameraMode, autopilot, raceBusy }), `view` the camera ({ x, z, fx, fz })
 * and `ms` the page clock.
 */
export function createPlayground(list, host) {
  let bests = createBests(host.storage);
  const byId = new Map(list.map((c) => [c.id, c]));
  // phase: 'free' (markers out), 'intro' (a marker offers its challenge), 'count' (3, 2, 1), 'run', 'result' (index.js)
  let phase = 'free', current = null, run = null, runT = 0, countLeft = 0, lastResult = null, snapAsked = null;
  let gone = null; // (has the player driven away from the run? travel.mjs)
  // (the one that offers nothing for now, travel.mjs createPutAway: one put away, or the one beside where a drive begins;
  // index.js `const aside = createPutAway(list, RULES.rearm);`)
  let aside = createPutAway(list, RULES.rearm);
  const read = { s: 0, x: 0, z: 0 }; // (how long the result has stood, and where the player was then)
  let ms = 0, lastMs = 0, toastText = null, toastUntil = 0, card = null, offer = null, hud = null, count = null, zone = null;
  let shown = { hidden: false, active: null, quiet: false, target: null };
  let version = 0, events = [];
  // (loops/hold-stop.js: X held down on the controller ends a run; its own frame, after main.js's and before the playground's)
  const hold = createHold();
  let holdOn = null, holdLast = 0, padX = false;
  const toast = (text, seconds = PLAYGROUND.toast) => {
    toastText = text; toastUntil = ms + seconds * 1000;
    if (phase === 'run' && countLeft > -PLAYGROUND.go) { countLeft = -PLAYGROUND.go; count = null; } // (it takes the place of "GO!")
  };
  /** A card says it all: no note over it. */
  const hush = () => { toastText = null; toastUntil = 0; };
  const clearCard = () => { card = null; offer = null; };

  // (index.js: `!missions()?.live?.() && cardAllowed({ car: g.car, menuOpen: g.menuOpen, mode: g.mode, raceBusy: raceBusy(), fare: g.fare })`)
  const eligible = (g) => cardAllowed({ car: g.car, menuOpen: g.menuOpen, mode: g.mode, raceBusy: Boolean(g.raceBusy), fare: g.fare });
  const playerPos = (g) => g.walking ?? g.car;
  const speedOf = (g) => (g.walking ? 0 : Math.abs(g.car?.speed ?? 0));
  const away = (c, me) => Math.hypot(c.start.x - me.x, c.start.z - me.z);

  /** A marker offers its challenge (issue 489): one line at the edge, and Y starts it. It is gone when the car drives past. */
  function showOffer(c, g) {
    phase = 'intro'; current = c; clearCard();
    const k = KINDS[c.kind];
    offer = { kind: c.kind, colour: k.colour, glyph: k.glyph, name: k.label, goal: k.goal(c, 'card'), challenge: c.name, play: PLAYGROUND_WORDS.play, keys: PLAYGROUND_WORDS.keys.play, rolls: false };
    keepOffer(g);
  }
  /** While it stands: the second line only while the car does. */
  function keepOffer(g) { offer.rolls = speedOf(g) > PLAYGROUND.stands; }

  // The cover of a change of place (index.js goTo over hop.js and hop.mjs): "Start now" from the list after a race (startFromMap)
  // puts the car at the challenge's line under it. The drive's slice is whole and built where the car is put, so the picture stands
  // HOP.least and fades in HOP.fade; the brakes hold until it fades (main.js hopCity.hold, `hopHeld`). { s: hop.mjs's state, name, line,
  // at, done } or null.
  let hop = null;
  /** hop.js step: one step of `dt` s; false when the car could not be put there (the hop is over). */
  function hopStep(dt) {
    const was = hop.s.phase;
    if (was !== 'move') hop.s = stepHop(hop.s, dt, { whole: true, built: true, stands: true });
    if (hop.s.phase === 'move') {
      if (!hopMove(hop.at)) { hopEnd(false); return false; }
      hop.s = stepHop(hop.s, 0);
    } else if (hop.s.phase === 'done' || hop.s.phase === 'failed') { hopEnd(hop.s.phase === 'done'); return true; }
    if (hop.s.phase !== was) version++;
    return true;
  }
  /** index.js goTo's move: `at.heading !== undefined ? act.place(at) : act.travel?.(at.x, at.z)`. */
  const hopMove = (at) => Boolean(at.heading !== undefined ? host.place(at) : host.travel?.(at.x, at.z));
  function hopEnd(went) { const { done } = hop; hop = null; version++; done?.(went); }
  /** index.js goTo: put the car at `at` { x, z, heading? } under the picture; `done(went)` once it has gone. False when there is no place for it. */
  function goTo(at, name, line, done = null) {
    if (hop) return false;
    hop = { s: startHop(true), name, line, at, done };
    version++;
    const went = hopStep(0);
    if (!went) toast(PLAYGROUND_WORDS.noStreet);
    return went;
  }
  /**
   * index.js startFromMap: "Start now": the player is taken to the challenge, and it begins once the picture is gone. What holds the
   * player ends first (letGo: `drop(); hush();`; the race is stopped by the list's own row, race-end/offer.mjs). False when it does not go.
   */
  function startFromMap(id) {
    const c = byId.get(id);
    if (hop || !c) return false;
    drop(); hush();
    return goTo(jumpTarget(c.start, c), c.name, null, (went) => { if (went) begin(id); });
  }

  function begin(id) {
    const c = byId.get(id);
    if (!c) return false;
    clearCard();
    current = c;
    run = createRun(c, { roads: host.roads ?? null, world: host.world ?? null, ground: host.ground, trucks: null });
    // (a kind that starts from its own line, `placed`: the car is put there, standing)
    if (c.start.heading !== undefined && KINDS[c.kind].placed) host.place({ x: c.start.x, z: c.start.z, heading: c.start.heading }, { keepDriving: c.kind === 'trial' });
    // (kinds/views.js: a drift zone's ring is the kind's own drawing, there from the countdown to the result)
    zone = c.kind === 'drift' ? { x: c.center.x, z: c.center.z, radius: c.radius ?? 0, colour: KINDS.drift.colour } : null;
    phase = 'count'; countLeft = RULES.countdown; runT = 0; lastResult = null; gone = createGone();
    const { task, snaps } = KINDS[c.kind];
    count = { text: null, task: task(c), keys: snaps ? PLAYGROUND_WORDS.keys.snap : null };
    events.push({ type: 'start', id: c.id, kind: c.kind });
    return true;
  }

  function end(out) {
    zone = null; hud = null; count = null;
    const c = current;
    phase = 'result'; clearCard(); hush(); read.s = 0;
    card = { kind: c.kind, kick: c.name, buttons: [PLAYGROUND_WORDS.retry, PLAYGROUND_WORDS.driveOn], keys: [PLAYGROUND_WORDS.keys.retry, PLAYGROUND_WORDS.keys.driveOn] };
    if (out.status === 'done') {
      // (index.js: `bests.record(c.id, out.result)`, stamped with the page's Date.now(): here the app's clock)
      const rec = bests.record(c.id, out.result, host.wall?.() ?? 0);
      lastResult = { id: c.id, ...out.result, isNew: rec.isNew, best: rec.best.score };
      Object.assign(card, {
        score: out.result.score.toLocaleString('en-US'), medal: out.result.medal ?? null, noMedal: out.result.medal ? null : PLAYGROUND_WORDS.noMedal,
        newBest: Boolean(rec.isNew && rec.previous), detail: out.result.detail,
        best: rec.isNew ? (rec.previous ? `${PLAYGROUND_WORDS.lastBest}${rec.previous.score}` : PLAYGROUND_WORDS.first) : `${PLAYGROUND_WORDS.yourBest}${rec.best.score}`,
      });
      events.push({ type: 'result', id: c.id, kind: c.kind, district: c.district, score: out.result.score, medal: out.result.medal, previousMedal: rec.previous?.medal ?? null, medalUp: rec.medalUp, isNew: rec.isNew });
    } else {
      lastResult = { id: c.id, failed: out.reason };
      const [head, rest] = whyEnded(out.reason);
      Object.assign(card, { title: head, detail: rest || null });
      events.push({ type: 'fail', id: c.id, kind: c.kind, reason: out.reason });
    }
    run = null;
  }
  /** The result, or an offer, is put away: that marker offers nothing until the player has left it. */
  function finishResult() { clearCard(); phase = 'free'; aside.put(current?.id); current = null; }
  /** The run ends at once and costs nothing (issue 491): the player stopped it, drove away, or began something else. */
  function quit() { if (phase === 'run' || phase === 'count') { aside.put(current.id); drop(); } }
  /** What is on ends with no card. */
  function drop() {
    if (phase === 'run' || phase === 'count') events.push({ type: 'fail', id: current.id, kind: current.kind, reason: 'left' });
    zone = null; clearCard();
    hud = null; count = null;
    phase = 'free'; current = null; run = null;
  }

  // (index.js keys: `y` plays an offer or retries, `x` stops a run (loops/hold-stop.js stopKey), puts an offer or a result away, `k` a hunt's photo)
  function key(k) {
    const before = version;
    if (k === 'x' && (phase === 'count' || phase === 'run')) quit();
    else if (k === 'y') { if (phase === 'result' || phase === 'intro') begin(current.id); }
    else if (k === 'x') { if (phase === 'result' || phase === 'intro') finishResult(); }
    else if (k === 'k' && phase === 'run' && current && KINDS[current.kind].snaps) snapAsked = 'key';
    version = before + 1;
  }

  /**
   * index.js padCard: new presses of the controller's A, B and X (`driving`: pad-buttons.mjs drivesOn).
   * X plays an offer, held down ends a run (loops/hold-stop.js holdToStop), and closes a result; A
   * plays again from a result, only from a slow car off the gas; B closes it. True when the presses
   * were for the playground alone (then they are not the car's).
   */
  function pad({ a = false, b = false, x = false, driving = false } = {}) {
    const press = cardPad({ a, b, driving }), what = current && cardPadAction(phase, { a: press.start, b: press.close, x });
    if (!what) return false;
    const before = version;
    if (what === 'start') begin(current.id);
    // (holdToStop: `hold.press(); last = performance.now();` in main.js's frame, its own frame from the next one on)
    else if (what === 'leave') { holdOn = current; hold.press(); holdLast = null; }
    else finishResult();
    version = before + 1;
    return x || press.taken;
  }
  /** loops/hold-stop.js frame: `dt` on the page clock (at most holdMax), the hold dropped when the run it was for is over, the run stopped once X was held long enough. */
  function holdFrame(at) {
    if (!hold.up()) return;
    if (holdLast === null) { holdLast = at; return; }
    const dt = Math.min(PLAYGROUND.holdMax, Math.max(0, (at - holdLast) / 1000));
    holdLast = at;
    if (!(current === holdOn && (phase === 'count' || phase === 'run'))) hold.drop();
    if (hold.step(dt, padX)) quit();
  }

  // (index.js sample: the camera's place and its look flattened, the car and the run's own clock)
  const sample = (g, dt, view) => {
    const flat = Math.hypot(view.fx, view.fz) || 1;
    return { t: runT, dt, car: g.car, onFoot: g.walking ? { x: g.walking.x, z: g.walking.z } : null, view: { x: view.x, z: view.z, fx: view.fx / flat, fz: view.fz / flat } };
  };
  /** A kind's gauge under the lines (`hud.meter`): its label, its bar's share and whether it is hot (from `warn`, .75 when left out). */
  const gaugeOf = (m) => {
    if (!m) return null;
    const v = Math.max(0, Math.min(1, Number(m.value) || 0)), hot = v >= (m.warn ?? 0.75);
    return { label: m.label ?? '', value: Math.round(v * 100), hot, tone: m.tone && !hot ? m.tone : null };
  };
  function runBox(h) {
    const c = current;
    hud = { kind: c.kind, clock: clock(h.clock), urgent: !KINDS[c.kind].countsUp && h.clock < PLAYGROUND.urgent,
      lines: [...h.lines], meter: gaugeOf(h.meter), progress: Math.round(100 * Math.max(0, Math.min(1, h.progress))), stop: PLAYGROUND_WORDS.stop, keys: PLAYGROUND_WORDS.keys.stop,
      target: h.target ? { ...h.target } : null };
  }
  function onEvents(out) {
    // (what a run's event shows is the kind's own: notify(event, challenge) -> { toast?, seconds?, album?, emit? })
    for (const e of out) {
      const n = KINDS[current.kind].notify?.(e, current);
      if (!n) continue;
      if (n.toast) toast(n.toast, n.seconds);
      if (n.emit) { const { type, ...rest } = n.emit; events.push({ type, id: current.id, kind: current.kind, ...rest }); }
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
    holdFrame(at);
    if (toastText !== null && ms > toastUntil) toastText = null;
    const me = playerPos(g);
    // (index.js `aside.frame(me, g.mode === 'intro');`: the headset has no start menu, so a new drive's first frame puts the
    // marker beside its start aside, as the game's first frame after its menu does)
    aside.frame(me, g.mode === 'intro');
    // (a race, the fly view or the intro menu ends a run, and puts its result away)
    if (g.mode !== 'driver' || g.raceBusy) { quit(); if (phase === 'result') finishResult(); }
    // (index.js `hop.frame();` before the offers, here on the drive's clock)
    if (hop) hopStep(dt);
    // Keep the windscreen clear. Active targets and the chosen route draw separately.
    const hideMarkers = g.mode === 'intro' || Boolean(g.raceBusy) || Boolean(g.autopilot) || (g.mode !== 'flight' && (g.walking ? g.eyeLevel : g.cameraMode === 'cabin'));
    if (phase === 'free' && me && !hop && eligible(g)) {
      let best = null, bd = Infinity;
      for (const c of list) { const d = away(c, me); if (d < bd) { bd = d; best = c; } }
      // (an offer put away comes again once the player has left its marker: aside.frame)
      if (best && best.id !== aside.id() && offersAt({ d: bd, speed: speedOf(g), mine: false, rest: false }, RULES)) showOffer(best, g);
    } else if (phase === 'intro') {
      if (me && eligible(g) && offersAt({ d: away(current, me), speed: speedOf(g), up: true }, RULES)) keepOffer(g);
      else { aside.put(null); phase = 'free'; current = null; clearCard(); }
    } else if (phase === 'result' && me) {
      // (it goes by itself: the driver need not press anything to drive on)
      if (read.s < PLAYGROUND.result.s) { if (!g.menuOpen) read.s += dt; read.x = me.x; read.z = me.z; }
      else if (Math.hypot(me.x - read.x, me.z - read.z) > PLAYGROUND.result.m) finishResult();
    } else if (phase === 'count') {
      countLeft -= dt;
      count.text = countLeft > 0 ? String(Math.ceil(countLeft)) : PLAYGROUND_WORDS.go;
      if (countLeft <= -PLAYGROUND.go) count = null;
      if (countLeft <= 0 && phase === 'count') { phase = 'run'; runT = 0; if (count) count.task = null; } // (the run box says it from here on)
    } else if (phase === 'run') {
      if (countLeft > -PLAYGROUND.go) { countLeft -= dt; if (countLeft <= -PLAYGROUND.go) count = null; }
      runT += dt;
      const s = sample(g, dt, view);
      if (snapAsked) { s.snap = true; snapAsked = null; }
      const out = run.step(s);
      onEvents(out.events);
      if (out.status !== 'running') end(out);
      else if (gone(me, out.hud.target)) quit();
      else runBox(out.hud);
    }
    if (phase !== 'run') hud = null;
    if (phase !== 'count' && phase !== 'run') count = null;
    shown = { hidden: hideMarkers, active: phase === 'run' || phase === 'count' ? current?.id ?? null : null, target: phase === 'run' ? run?.state.hud.target ?? null : null,
      quiet: phase !== 'run' && phase !== 'count' && (g.fare?.phase === 'pickup' || g.fare?.phase === 'drop') };
    version++;
  }

  /** What the app shows now: the offer, the card, the count, the run box, the hold, the toast and the markers' state. */
  function text(me) {
    const target = hud?.target ?? null;
    return {
      phase: PLAYGROUND_PHASES[phase], id: current?.id ?? null, offer: offer ? { ...offer } : null, card, count: count?.text != null ? { ...count } : null, toast: toastText,
      run: hud ? { ...hud, target: target ? { ...target,
        // (index.js hud: a way along a course says how far is left in its own label; any other target, how far it is)
        words: target.way ? target.label : `${target.label}${PLAYGROUND_WORDS.between}${distanceText(Math.hypot(target.x - me.x, target.z - me.z))}`,
        bearing: Math.atan2(target.x - me.x, -(target.z - me.z)) } : null } : null,
      // (loops/hold-stop.js: the line and its bar while X is held, and a moment after a press too short)
      hold: hold.up() ? { words: PLAYGROUND_WORDS.hold, part: Math.round(hold.part() * 100) / 100 } : null,
      // (the target's foot on the game's ground, where view.js stands it: `ground(targetAt.x, targetAt.z)`)
      view: { ...shown, target: shown.target ? { ...shown.target, y: host.ground(shown.target.x, shown.target.z) } : null, zone },
      // (hop.js #pg-hop while a change of place is on: the place's name, what ended for it, and hop.mjs's phase: 'load' while the
      // picture stands, 'fade' while it goes, HOP.fade s)
      ...(hop ? { hop: { name: hop.name, line: hop.line, phase: hop.s.phase } } : {}),
    };
  }

  return {
    frame, key, pad, text, quit, startFromMap,
    /** index.js nearest (the list after a race's challenges, race-end/offer.mjs): the `n` nearest things to do, nearest first. */
    nearest(x, z, n = 1) {
      return list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, x: c.start.x, z: c.start.z, d: Math.hypot(c.start.x - x, c.start.z - z), best: bests.get(c.id)?.score ?? null }))
        .sort((a, b) => a.d - b.d).slice(0, n);
    },
    /** index.js `hopping: () => hop.on`. */
    hopping: () => Boolean(hop),
    /** main.js hopCity.hold: the brakes hold under the picture until it fades (`hopHeld`). */
    holds: () => Boolean(hop) && hop.s.phase !== 'fade',
    /** Is the controller's X down now (loops/hold-stop.js xDown)? Set before each tick. */
    padX: (down) => { padX = Boolean(down); },
    phase: () => PLAYGROUND_PHASES[phase],
    /**
     * What the loops read of it (loops/index.js runNow and `card: pg.phase === 'result'`): the challenge counting or
     * running ({ id, kind }) or null, and whether its result card is up.
     */
    loopRun: () => ((phase === 'count' || phase === 'run') && current ? { id: current.id, kind: current.kind } : null),
    resultUp: () => phase === 'result',
    version: () => version,
    takeEvents: () => { const out = events; events = []; return out; },
    /** The trial now counting, running or showing its result (its course's route), else null. */
    course: () => (current?.kind === 'trial' && (phase === 'count' || phase === 'run' || phase === 'result') ? current.course.route : null),
    /** The bests read again from `storage`, when the device's record came in. */
    restore(storage) { bests = createBests(storage); },
    /** A new drive: no offer, card or run; the bests stay. */
    reset() {
      phase = 'free'; current = null; run = null; runT = 0; countLeft = 0; lastResult = null; snapAsked = null; gone = null;
      // (what comes after the game's menu is a new drive: nothing put away, and the marker beside the start put aside at its first frame)
      aside = createPutAway(list, RULES.rearm);
      read.s = 0; read.x = 0; read.z = 0; hold.drop(); holdOn = null; padX = false;
      // (the drive's clock starts again with the drive)
      lastMs = 0; toastText = null; card = null; offer = null; hud = null; count = null; zone = null; shown = { hidden: false, active: null, quiet: false, target: null };
      hop = null;
    },
    /**
     * index.js `list: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, start: { ...c.start }, crest: c.crest, gate: c.gate, ...`:
     * the challenges the drive holds, with what the gigs' offer reads of them (offer.mjs readOffer: id, kind, name, district, start).
     */
    list: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, start: { ...c.start } })),
    /** The markers: each thing to do's place, kind and words, on the ground. */
    markers: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, label: KINDS[c.kind].label, colour: KINDS[c.kind].colour, glyph: KINDS[c.kind].glyph,
      x: c.start.x, y: host.ground(c.start.x, c.start.z), z: c.start.z })),
    /** index.js's state() as the tests read it. */
    state: () => ({ phase, id: current?.id ?? null, t: runT, hud: run?.state.hud ?? null, last: lastResult, bests: bests.all(), dismissed: aside.id() }),
  };
}
