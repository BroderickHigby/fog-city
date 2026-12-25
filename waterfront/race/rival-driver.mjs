// Race Dax, milestone M4 (race plan 2.3, "Dax drives for real"; drive notes 2026-11-29, items 8
// and, second pass, "dax should try to win as well"): Dax is a car. His Riptide Spider (or, once the
// player has taken it, the player's own taxi) steps through the same car step as the player's car
// (car-step.mjs: the sim's car step with the race tune, the springs), with his own drift and boost
// (race-car.mjs). A driver model drives it:
//  - the race test driver's line and speed plan (autopilot.mjs) at his pace and his drifts;
//  - racing the player: he takes the cells on purpose, sits in the player's slipstream and pulls
//    out to pass, boosts to pass and to answer a pass, takes the inside when the player runs wide,
//    covers the inside once a straight when the player is close behind (a small move inside his
//    lane, never into a car alongside, a wall or a person), and may lean on the player's door in a
//    fight for a corner, but never drives into the back of the player's car;
//  - going round: the path ahead is checked against the player's car (where it will be), the
//    street's cars and props, people and the walls; he takes the nearest clear line, onto the kerb
//    if the road has none, and when boxed in he backs up a few metres and goes round. He never
//    waits behind a stopped car while a way round exists;
//  - hit, spun or stopped he gathers it up at once and then pushes harder for a few seconds (inside
//    the race plan's pace band: never over 1.05);
//  - seeded small mistakes, and care for people on foot (he never drives at a person).
// Pure: plain data in and out, no three.js, no DOM, no clock, no Math.random (the mistakes come from
// a seed). The game (index.js), the specs and the race harness (duel.mjs) step it the same way.
import { LAYOUT as STREETCAR } from '../streetcar/layout.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { RACE_TUNES } from './tune.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar } from './race-car.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { DAX_BOOST } from './rival-rail.mjs';
import { BOOST, gainBoost, pipsReady, firing, inSlipstream } from './boost.mjs';
import { createSling, stepSling } from './moves.mjs';
import { createProgress, advanceProgress } from './course.mjs';
import { streetCap } from './meet-traffic.mjs';
import { stepMissedTurn, MISSED_TURN } from './missed-turn.mjs';
import { CAR, makeCar, carCircles, bodyAfter, spinKick, RACE_CONTACT } from '../../src/sim/car.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { restingSuspension, wheelSupports, hitTumble, startTumble } from '../suspension.mjs';

export const DAX_DRIVE = Object.freeze({
  /** His car's race tune: the Riptide Spider (tune.mjs). In the player's taxi: the taxi's. */
  tune: RACE_TUNES.riptide,
  /** The speed plan at pace 1: top speed on a straight (m/s) and the lateral limit it corners at
   * (m/s^2, the test driver takes 0.78 of it). Pace scales the top, pace squared the corners. */
  top: 58.6, lateral: 18.5,
  /** His form of the day: each race of Dax's own has a top speed up to this part over or under `top`,
   * from the race's seed. Without it a small change of any number made him win all the races or none. */
  form: .025,
  /** Under this pace he waits for the player: no boost, and no speed kept from one. */
  eased: .85,
  /** He drifts the tight corners from this speed up (m/s; the test driver from 14.5). */
  driftSpeed: 11,
  /** Lanes: a step to the side to go round the player, and the room kept from each kerb (m). */
  laneStep: 3.2, edge: 1.8,
  /** The player counts as in his way within this many metres ahead and this far to the side. */
  look: 32, side: 2.3,
  /** Behind the player in his line: the gap kept, 2 m and this many seconds; braking at this (m/s^2). */
  follow: .3, stopBrake: 8,
  /** Spun out: a hit closing at this many m/s or more, on his rear half (the contact this far behind
   * his centre), that shoves him sideways by this many m/s (a push from behind only pushes him on). */
  spin: Object.freeze({ closing: 3.5, behind: .35, acrossDv: 1.2, yaw: 3, yawMost: 4, rise: .25, seconds: 1.05, perMps: .025, most: 1.6, regrip: .5 }),
  /** He drives on once slower than this (m/s) after a spin, or at once facing the course; backwards:
   * the nose this far off the course (rad). */
  gather: 6, backwards: 1.9,
  /** Back onto his line after a spin: nose at a point this far ahead (m, and m per m/s), under this
   * speed (m/s), until the nose is this near the course (rad) and he this near his line (m), at most this long (s;
   * `mostOff` while off the road). `across`: over this (rad) he turns across the road. It starts too when he is `offRoad` m past the kerb, or faces `facing` rad from the course at a crawl. */
  rejoin: Object.freeze({ across: 2.2, lookMin: 9, lookPerMps: .5, speed: 22, aligned: .25, onLine: 2.5, most: 4, mostOff: 14, offRoad: 4, facing: .6, behind: 1.6, bend: 15, back: 12 }),
  /** Stuck: under this speed (m/s) for this long (s) while trying: back up for `reverse` s; after
   * `reset` s stuck he is put back on the course like the player's R key (the last resort). */
  stuck: Object.freeze({ speed: 1, seconds: .35, reverse: 1.2, reset: 6 }),
  /** No progress: under `metres` of counted progress in `seconds` while racing and not held (circling off
   * the course after a spin, lost on a lawn): he is put back on the course as by the stuck rule; never
   * within `view` m of the player (ctx.viewer), where he goes on recovering in sight instead. */
  // (owner, 2026-12-03: the rivals piled up at a corner beside the player and never came free, so the race was won
  // by default: `view` was 160 m and the hold had no end. Now only a rival close to the player waits, and for
  // `holds` looks at most; after that he is put back in sight: a visible put-back beats a race with no rivals.)
  watch: Object.freeze({ seconds: 6, onRoad: 8, metres: 4, view: 45, holds: 1, past: 10 }),
  /** People: he stops this far short of a person in his path (m), the path this wide each side of
   * his line (m), braking at this (m/s^2); slow, he holds still with a person this near his body. While he
   * drives along the road (`straight` rad), a person more than `curb` m past its edge is not in his way. */
  person: Object.freeze({ short: 4, half: 2.2, brake: 7, hold: 3.2, slow: 3, curb: .3, straight: .4 }),
  /** Seeded mistakes (race plan 2.3): one each 25 to 40 s (sooner leading by over 3 s), none in the last 600 m. */
  mistakes: Object.freeze({ every: Object.freeze([25, 40]), leadS: 3, leadEvery: .6, quiet: 600, late: .25, lift: .8, liftThrottle: .5 }),
  rollOn: 13, // m/s past the line, to his place (field.mjs parkingPlace)
  /**
   * Going round. The path ahead is checked over `ahead` m (and his stopping distance plus `extra`) in
   * steps of `step` m; his car keeps `clear` m from another car (and `corner` m more for a box's corners
   * past its circles; `carClear` from a racing car he is not fighting; `wall` m from a wall; `tight` beside the player in a fight
   * for a corner: a touch of paint), `person` m from a person; his line leaves the carriageway by at
   * most `offRoad` m (a kerb, a plaza), at `offCost` per m; he moves across at `rate` m/s at most
   * (`alongside` toward a car beside him). Boxed in: he backs up at `backSpeed` m/s, the nose swung
   * `backAngle` rad toward the way round, for at most `reverseS` s or `backMost` m.
   */
  path: Object.freeze({ step: 2.5, ahead: 30, extra: 14, clear: .35, carClear: .15, corner: .4, wall: .55, tight: .05, person: 2.4, nearer: .1, offRoad: 3.2, offCost: 3, stepAcross: .6,
    rate: 2.2, alongside: .8, turnRadius: 5.5, reverseS: 2.6, reverseMin: .6, backLeast: 1.5, backMost: 4.5, commit: 1.2, slowTry: 8, lookClose: 3.5, rampLock: 1.4, backSpeed: 2.5, walled: 2, backAngle: .45, boxed: 9 }),
  /** Racing the player (race plan 2.3: "It never yields to the player. It covers the inside one time per straight"). */
  race: Object.freeze({
    /** Cover the inside: the player this far behind (m) and `across` m to one side, a move of at most `move` m
     * inside his room, held `hold` s, once a straight (again after the next corner). */
    defend: Object.freeze({ behind: 15, move: 1.4, hold: 3, across: .8 }),
    /** Take the inside: the player ahead within `ahead` m, a corner within `corner` m, wide by `wide` m: his line `shift` m to the inside. */
    inside: Object.freeze({ ahead: 30, corner: 90, shift: 2.4, wide: .6 }),
    /** The slipstream: 0 to 25 m behind the player within 2 m (as the player's, boost.mjs); he tucks in
     * from `tuck` m behind on a straight and pulls out at `pullOut` m to pass. */
    slip: Object.freeze({ tuck: 45, pullOut: 10 }),
    /** Boost: to pass (the player ahead within `pass` m, a straight of `straight` m), to answer a pass (within
     * `answer` s), or the player closing within `defend` m behind on a straight. */
    boost: Object.freeze({ fullSeconds: 3.4, pass: 35, answer: 2.5, defend: 10, straight: 110 }),
    /** Cells: a row within `ahead` m that he can reach (at most `reach` m across per m ahead); a gold cell within `gold` m of his line. */
    cells: Object.freeze({ ahead: 85, reach: .12, near: 12, gold: 2.5 }),
    /** After a spin, a hit or a box: this long (s) a little harder, pace + `pace`, never over `most` (the plan's band). */
    push: Object.freeze({ seconds: 7, hit: 4, pace: .05, most: 1.05 }),
  }),
});

/**
 * Nobody of a big field stands for long (the task board: under 3 s). Backing up against something for `push` s he gives up and
 * drives forward for `ahead` s; after `shove` s behind others who stand or stream past he pushes in at walking speed; on his
 * side or roof `lies` s he is put back; `still` s at a stand he is put back too, and so is a car that rocks within `spot` m for `rocks` s, but only
 * further than `view` m from the player, or `behind` m behind them: they would see it. Under `speed` m/s he stands, until he does `moves` m/s.
 */
export const STAND = Object.freeze({ speed: .5, moves: 1.5, push: .6, ahead: 2, shove: 1.2, lies: 1.2, still: 2.4, spot: 3, rocks: 2.8, view: 80, behind: 35 });
/** A big field on city streets: not the small phone race (`lanes`), which drives between rails. */
const bigField = (ctx) => Boolean(ctx.pack && !ctx.lanes);
/**
 * The lane to his place past the line while the player's car stands in the road before him: the side of it that he is on,
 * if a car fits there. (With the brakes of 2026-12-24 the player stops soon after the line; rivals with a place on the
 * other side drove into each other behind his car and closed the road for the last ones in.)
 */
export function pastStanding(near, cars, lane, half) {
  const q = cars.find((o) => o.key === 'player' && o.speed < 3 && o.s > near.s - 3 && o.s < near.s + 45);
  if (!q) return lane;
  const fits = [-half, half].filter((l) => Math.abs(l - q.d) >= 2.4).sort((l, m) => Math.abs(l - near.d) - Math.abs(m - near.d));
  return fits[0] ?? lane;
}

/** Going round a car: from this closing speed (m/s) he checks that he has `spare` times the time he needs to move across. */
const ROUND = Object.freeze({ closing: 8, spare: 1.4 });
/**
 * A big field (ctx.pack) looks further ahead, with 24 cars on one street at 100 mph (2026-12-24: 345 flips in 20 races, most of them
 * a car driven into the back of a slower one, street-corners.mjs). `closing` m/s faster than a car within `ahead` m and `seconds` s:
 * he works out where both will be across the street when he reaches it (it goes on across for `lead` s, at most `across` m/s) and
 * brakes when they come within `spare` m of a touch. `lookMax`: the steering aims this far ahead at most (m; at the test
 * driver's 26 m he swung from side to side at speed); `wall`: he slows for a wall that his slide meets within this many seconds;
 * `jump`: the most speed he leaves a lip with (m/s; off Hyde St at 60 he flew 130 m, with no brakes, into the cars that had landed).
 */
export const MEET = Object.freeze({ ahead: 200, closing: 3, seconds: 5, lead: .8, across: 2.2, spare: .2, lookMax: 42, wall: 1.5, jump: 44 });
/**
 * Making way: from this far ahead of the player (m); a player this far off the street's middle (m) shows his side. `comes`
 * (ctx.lanes): a player in his lane (`lane` m) who is over `faster` m/s faster and `soon` s behind him, or who boosts right
 * behind him (as good as `boost` m/s faster). He goes `clear` m from the player's line, on a straight at most to `edge` m from
 * the edge of the road, and stays there for `keeps` s more, or until the player has passed. Always to the side of that line
 * where he is (over `aside` m): so he never crosses in front of the player, who sees at once where the street is free.
 */
const WAY = Object.freeze({ ahead: 80, sure: .8, comes: Object.freeze({ lane: 2.6, faster: 4, soon: 1.8, boost: 8, clear: 2.4, edge: 1.7, aside: .5, keeps: 1.5 }) });
/**
 * A driver in a big field (field.mjs, over eight cars; ctx.pack): how long he waits behind a racer who blocks a full
 * corner (s) before he goes round, and what a full chase (ctx.chase 1) adds: a share of the top speed on the straights,
 * and boost units a second.
 */
export const PACK_DRIVE = Object.freeze({ queue: 2.5, rejoin: Object.freeze({ clear: 140, share: .6, most: 300 }), top: .16, nosPerS: 7 });

/** Run wide: past the edge of the carriageway less 1.5 m (`past`) and heading out of it by `heading` rad, he comes down to `speed` m/s. The same when he slides (over `slide` rad off the street) toward a wall he meets within `wall` s. */
export const WIDE = Object.freeze({ past: -1.5, heading: .25, speed: 11, wall: .6, slide: .08 });

/**
 * The spin-out tune: the tyres let go (a low lateral limit), the yaw is the driver model's own
 * (no yaw response), and the brake share scrubs the slide. Only while he is loose after a hit.
 */
export const spinTuneOf = (tune) => Object.freeze({ ...tune, lateral: 8, brake: 9, yaw: 0, yawAccel: 0, maxYaw: DAX_DRIVE.spin.yawMost, trail: 0, drift: null, thrust: 0, kick: 0 });
export const SPIN_TUNE = spinTuneOf(DAX_DRIVE.tune);
const SPIN_TUNES = new Map([[DAX_DRIVE.tune, SPIN_TUNE]]);
const spinFor = (tune) => { if (!SPIN_TUNES.has(tune)) SPIN_TUNES.set(tune, spinTuneOf(tune)); return SPIN_TUNES.get(tune); };

/** A small seeded generator (mulberry32): the same race id gives the same mistakes. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A seed from a race id string (the race reducer's id) or a number. */
export function seedOf(id) {
  if (typeof id === 'number') return id >>> 0;
  let h = 2166136261;
  for (const ch of String(id ?? 'dax')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Dax on the grid at route metre `s`, offset `offset`, at rest. `ground(x, z)`: the road height;
 * `tireHeight(x, z)`: the tyres' contact over it (main.js), for his springs. In a car that is
 * already there (the player's taxi after a swap): `car` (its state), `tune` (its race tune) and
 * `progress` (his counted progress so far); `units` his boost meter.
 */
export function createDax(route, { s, offset, seed = 1, ground = () => 0, tireHeight = () => 0, units = 0, car = null, tune = DAX_DRIVE.tune, progress = null, style = null, heading = null, avoidRailMedian = false, boostBelow = null }) {
  const p = car ? null : route.at(s, offset);
  const c = car ? { ...car } : makeCar(p.x, p.z, p.heading, ground(p.x, p.z));
  const at = car ? route.nearest(c.x, c.z, progress?.s).s : s;
  const random = seeded(seed), first = random();
  return {
    car: c, prev: c, susp: restingSuspension(wheelSupports(c, tireHeight)), tune, style, avoidRailMedian,
    rc: createRaceCar(units), progress: progress ? { ...progress, s: at } : createProgress(s), offset,
    // driver memory
    next: DAX_BOOST.at.findIndex((m) => m > at + 1) < 0 ? DAX_BOOST.at.length : DAX_BOOST.at.findIndex((m) => m > at + 1),
    press: false, lane: offset ?? 0, laneNow: null, seed, drawn: boostBelow === null ? 2 : 1,
    // Dax varies when he saves a pip to answer a pass, in both the grid and the duel.
    boostBelow: boostBelow ?? 35 + 15 * random(),
    mistake: null, nextMistake: (style?.mistakes ?? DAX_DRIVE.mistakes.every)[0] + first * ((style?.mistakes ?? DAX_DRIVE.mistakes.every)[1] - (style?.mistakes ?? DAX_DRIVE.mistakes.every)[0]),
    skipBoost: false, clock: 0, form: style ? 1 : 1 + DAX_DRIVE.form * (2 * seeded(seed ^ 0x5f0e)() - 1),
    loose: null, stuck: 0, reverse: 0, back: null, held: 'none', push: 0, defended: -Infinity, defend: null, leadWas: null, passedAt: -Infinity,
    // tallies for the HUD, the specs and info()
    hits: 0, spins: 0, resets: 0, watchResets: 0, mistakes: [], bursts: 0, cells: 0, lastHit: null, grace: 0,
    tactics: { cells: 0, slip: 0, pass: 0, answer: 0, defend: 0, inside: 0, round: 0, reverse: 0, push: 0, boostPass: 0, boostAnswer: 0, boostDefend: 0 },
  };
}
/** The next number of his seeded sequence (and the state that has drawn it). */
function nextRandom(d) {
  const r = seeded(d.seed);
  let v = 0;
  for (let i = 0; i <= d.drawn; i++) v = r();
  return { value: v, dax: { ...d, drawn: d.drawn + 1 } };
}
const tally = (d, key) => { d.tactics = { ...d.tactics, [key]: (d.tactics?.[key] ?? 0) + 1 }; };

/**
 * How fast he really moves (m/s): the lesser of his car's speed and the metres between his last two
 * ticks over dt. Two cars wedged in a corner each meet the other as a body moving at its own stale
 * speed (src/sim/car.ts: a car only stops closing on a body), so both read 9 to 12 m/s and stand
 * still (PR 194, the first race's first corner); the speed alone kept the stuck rule waiting.
 */
export function movedSpeed(d, dt) {
  const c = d.car, p = d.prev, v = Math.hypot(c.speed ?? 0, c.lateral ?? 0);
  if (!p || p === c || !(dt > 0)) return v;
  return Math.min(v, Math.hypot(c.x - p.x, c.z - p.z) / dt);
}

/** His body for another car's step (an ImpactBody on each of his contact circles) and for a walker (a top). */
export function daxBody(d, key = 'race:dax', height = 1.25) {
  const c = d.car, s = Math.sin(c.heading), co = Math.cos(c.heading);
  return {
    key, mass: CAR.mass, x: c.x, z: c.z, y: c.y,
    vx: s * c.speed + co * (c.lateral ?? 0), vz: -co * c.speed + s * (c.lateral ?? 0),
    box: { heading: c.heading, hl: CAR.halfLength, hw: CAR.halfWidth }, kind: 'sports', height,
  };
}
export function daxCircles(d, key, height) {
  const body = daxBody(d, key, height);
  return carCircles(d.car).map((c) => ({ ...c, body, dax: true }));
}

// ---------------------------------------------------------------------------- the path ahead

// The walls along the route do not move: one answer for each metre and quarter metre, per route and world. A byte for each place up
// to 16 m beside the route, made once: a Map of them grew by some MB in a row of races.
const WALLS = new WeakMap(), BESIDE = 64, ROW = 2 * BESIDE + 1, ENDS = 64;
function wallAt(world, route, s, off) {
  if (!world) return false;
  const m = Math.round(s), q = Math.round(off * 4), i = (m + ENDS) * ROW + q + BESIDE;
  let byWorld = WALLS.get(route);
  if (!byWorld) WALLS.set(route, byWorld = new WeakMap());
  let known = byWorld.get(world);
  if (!known) byWorld.set(world, known = new Uint8Array((Math.ceil(route.length) + 2 * ENDS) * ROW));
  const kept = Math.abs(q) <= BESIDE && i >= 0 && i < known.length;
  if (kept && known[i]) return known[i] === 2;
  const p = route.at(m, q / 4);
  // (half his width and a margin for the swing of his line at speed)
  const wall = circleBlocked(world, p.x, p.z, CAR.halfWidth + DAX_DRIVE.path.wall);
  if (kept) known[i] = wall ? 2 : 1;
  return wall;
}

// The clear way each side of the route's line, by 4 m of route: a line that is free here can end at the corner of a house
// 60 m on, where the street narrows (Grant Ave at Bush St, Hyde St off Bay St). His path test sees 30 m, under a second at 90 mph.
const SIDES = new WeakMap(), SIDE = Object.freeze({ bucket: 4, step: .5, most: 14, look: 2.2, least: 40, react: .25, slowest: 7, swing: 1 });
/** { left, right }: the offsets a car's middle can take at route metre `s` with room to the walls; null where the line itself is blocked. */
function sidesAt(world, route, s) {
  let byWorld = SIDES.get(route);
  if (!byWorld) { byWorld = new WeakMap(); SIDES.set(route, byWorld); }
  let m = byWorld.get(world);
  if (!m) { m = new Map(); byWorld.set(world, m); }
  const k = Math.floor(s / SIDE.bucket);
  let v = m.get(k);
  if (v !== undefined) return v;
  const free = (off) => { for (let i = 0; i < SIDE.bucket; i++) if (wallAt(world, route, k * SIDE.bucket + i, off)) return false; return true; };
  v = null;
  if (free(0)) {
    let left = 0, right = 0;
    while (left > -SIDE.most && free(left - SIDE.step)) left -= SIDE.step;
    while (right < SIDE.most && free(right + SIDE.step)) right += SIDE.step;
    v = { left, right };
  }
  m.set(k, v);
  return v;
}
/**
 * The narrow places ahead: { left, right (the offsets that stay clear), cap (m/s: slow enough to be over there in time) }.
 * A car at the side of a wide street moves in before the walls do, on the brakes when it can not be over in time.
 */
export function narrowsAhead({ world, route }, near, v) {
  const out = { left: -Infinity, right: Infinity, cap: Infinity };
  if (!world) return out;
  const far = Math.max(SIDE.least, v * SIDE.look);
  for (let ds = 0; ds <= far; ds += SIDE.bucket) {
    const q = sidesAt(world, route, near.s + ds);
    if (!q) continue;
    // (at speed he keeps `swing` m more off the walls: a push or a slide takes that much)
    const swing = SIDE.swing * clamp((v - 12) / 25, 0, 1);
    out.left = Math.max(out.left, Math.min(0, q.left + swing)); out.right = Math.min(out.right, Math.max(0, q.right - swing));
    const over = near.d > q.right ? near.d - q.right : near.d < q.left ? q.left - near.d : 0;
    if (over > SIDE.step) out.cap = Math.min(out.cap, Math.max(SIDE.slowest, (ds - CAR.halfLength) / (SIDE.react + over / acrossRate(v))));
  }
  return out;
}

/**
 * Two files into a sharp corner: with `FILES.cars` racers just ahead of him (their noses in front, side by side or nearly), a car
 * of a big field drops in behind them. Five abreast into a street with two lanes, they pushed each other against the houses
 * across it, and backed out one by one for 10 to 20 s. Returns his speed limit (m/s), or Infinity.
 */
export function filesIn(ctx, near) {
  if (!ctx.pack) return Infinity;
  const ahead = [];
  for (const q of ctx.cars ?? []) { const g = q.s - near.s; if (g > .6 && g < FILES.ahead) ahead.push(q.speed ?? 0); }
  if (ahead.length < FILES.cars) return Infinity;
  if (!(Math.max(Math.abs(turnOf(ctx.route, near.s, 0, FILES.before)), Math.abs(turnOf(ctx.route, near.s, -FILES.after, FILES.after))) > FILES.turn)) return Infinity;
  ahead.sort((a, b) => b - a);
  return Math.max(FILES.least, ahead[FILES.cars - 1] - FILES.drop);
}
/** Is a sharp turn within `FILE.before` m after metre `s`, or `FILE.after` m before it? */
const atTurn = (route, s) => Math.max(Math.abs(turnOf(route, s, 0, FILE.before)), Math.abs(turnOf(route, s, -FILE.after, FILE.after))) > FILES.turn;
/**
 * The place of a slow car of a big field in a full corner: one of two files that both fit into the narrower of the two streets.
 * In the middle of the turn a car steered back out to go round the one in front of it, stood across the street and shut it for
 * up to 9 s (Bay St at Polk St, 2026-12-25). Returns { lane }, or null: he is free, or he has waited `FILE.wait` s behind a car that stands.
 */
function inFile(d, near, v, ctx) {
  const { route } = ctx;
  if (!bigField(ctx) || v > FILE.speed || (d.still ?? 0) > FILE.wait || !atTurn(route, near.s)
    || !(ctx.cars ?? []).some((q) => q.s > near.s + .5 && q.s < near.s + FILE.ahead)) { d.file = null; return null; }
  let half = Infinity;
  for (let a = 0; a <= FILE.before; a += 8) half = Math.min(half, route.street(near.s + a).width / 2 - DAX_DRIVE.edge);
  d.file ??= near.d >= 0 ? 1 : -1;
  return { lane: d.file * Math.min(FILE.across, half) };
}
const FILE = Object.freeze({ speed: 12, before: 32, after: 12, ahead: 18, wait: 1.5, across: 2.2 });
const FILES = Object.freeze({ turn: .9, before: 70, after: 12, ahead: 7, cars: 2, drop: 2, least: 8 });

/**
 * True when the way he slides now (not the way his nose points) meets a wall within WIDE.wall s (MEET.wall in a big field), on a
 * stretch without a bend. `lanes` (the small phone race, which drives between rails at the curbs): on his way out to `lane`, a
 * line clear of the wall, he does not slide. A change of lane alone goes .1 to the side (acrossRate), and beside a rail every
 * one of them braked him to 25 mph.
 */
function slidesToWall({ route, world, pack, lanes = false }, near, c, v, lane = near.d) {
  if (v <= WIDE.speed) return false;
  const within = pack && !lanes ? MEET.wall : WIDE.wall;
  const sin = Math.sin(c.heading), cos = Math.cos(c.heading), across = c.lateral ?? 0;
  const slide = wrap(Math.atan2(sin * c.speed + cos * across, cos * c.speed - sin * across) - route.at(near.s).heading);
  if (Math.abs(slide) < WIDE.slide || Math.abs(slide) > 1 || slide * near.d <= 0 || Math.abs(turnOf(route, near.s, 0, v * within)) > .3) return false;
  if (lanes && (lane - near.d) * slide > 0 && !wallAt(world, route, near.s + v * within, lane)) return false;
  for (let i = 1; i <= 4; i++) {
    const way = v * within * i / 4;
    if (wallAt(world, route, near.s + way * Math.cos(slide), near.d + way * Math.sin(slide))) return true;
  }
  return false;
}

/** The cars around him for the path and the speed caps: ctx.cars (the others in the race), or the player alone. */
function carsOf(ctx) {
  if (ctx.cars) return ctx.cars;
  return ctx.player ? [ctx.player] : [];
}
/** The car he races: of `cars`, the nearest along the course from 15 m behind him to 60 m ahead (or null). */
export function focusOf(cars, s) {
  let best = null, bd = Infinity;
  for (const q of cars) {
    const r = q.s - s;
    if (r < -15 || r > 60) continue;
    const w = Math.abs(r) * (r < 0 ? 1.5 : 1);
    if (w < bd) { bd = w; best = q; }
  }
  return best;
}
/** The player's car as the path test sees it: its three circles and its velocity. */
function playerShape(P) {
  if (!P || P.x === undefined) return null;
  const fx = Math.sin(P.heading), fz = -Math.cos(P.heading), rx = -fz, rz = fx;
  const circles = carCircles(P);
  // (`x`, `z` and `span`: a circle round all of them, so the path test can pass a far car by with one distance)
  return { circles, x: P.x, z: P.z, span: Math.max(...circles.map((c) => Math.hypot(c.x - P.x, c.z - P.z))), vx: fx * (P.speed ?? 0) + rx * (P.lateral ?? 0), vz: fz * (P.speed ?? 0) + rz * (P.lateral ?? 0) };
}

/**
 * How far his car can drive (m) from where it is (route metre near.s, offset near.d) moving over to
 * offset `to`: the first metre where it would meet a wall, the player's car (where that car will be
 * by then), another car or prop, or come near a person; Infinity when the whole stretch is clear.
 */
const o = CAR.halfLength - CAR.halfWidth;
/** The middle of the road at route metre s, and the way it goes there. */
function roadAt(route, s) {
  const p = route.at(s, 0);
  return { x: p.x, z: p.z, fx: Math.sin(p.heading), fz: -Math.cos(p.heading) };
}
/**
 * What pathRoom may meet on any line from here, `length` m on: the still bodies and the people within reach, once for all the
 * lines he tries in one look (`across`: the farthest line from his own).
 */
function withinReach(ctx, near, c, length, across) {
  const W = DAX_DRIVE.path, far = length + across + 12 + CAR.halfLength + W.person;
  const close = (q) => (q.x - c.x) ** 2 + (q.z - c.z) ** 2 < (far + (q.r ?? .3)) ** 2;
  let people = (ctx.people ?? []).filter(close);
  // (a person nearer than `person` m does not shut in a car that was pushed off the road: he drives off, and comes no nearer)
  if (people.length && Math.abs(near.d) > ctx.route.street(near.s).width / 2 - .3) {
    const road = roadAt(ctx.route, near.s);
    people = people.map((q) => {
      let now = Infinity;
      for (let k = -1; k <= 1; k++) now = Math.min(now, Math.hypot(c.x + road.fx * o * k - q.x, c.z + road.fz * o * k - q.z));
      const touch = CAR.halfWidth + (q.r ?? .3);
      return { ...q, reach: clamp(now - W.nearer, touch + W.nearer, touch + W.person) };
    });
  }
  return { ...ctx, obstacles: (ctx.obstacles ?? []).filter((q) => !q.person && !q.dax && close(q)), people, road: { s: near.s, at: [] } };
}
/** How fast his line moves across at speed v (m/s): the path test and the line itself use the same. */
const acrossRate = (v) => Math.max(DAX_DRIVE.path.rate, .1 * v);
function pathRoom(ctx, near, v, to, length, shapes, margin, slope = 0) {
  const { route, world } = ctx, W = DAX_DRIVE.path, from = near.d, delta = Math.abs(to - from), half = route.street(near.s).width / 2;
  // (the line moves across over the ramp: at a crawl as fast as his lock allows, at speed at `rate` m/s;
  // it starts the way his car is going, `slope` m across per m)
  const ramp = Math.max(W.lookClose, W.rampLock * Math.sqrt(2 * W.turnRadius * delta), delta * Math.max(v, 4) / acrossRate(v));
  const others = ctx.obstacles ?? [], people = ctx.people ?? [];
  for (let ds = 1; ds <= length; ds += W.step) {
    const t = Math.min(1, ds / ramp), off = from + (to - from) * (1 - (1 - t) * (1 - t)) + slope * ds * (1 - t) * (1 - t);
    if (wallAt(world, route, near.s + ds, off) || wallAt(world, route, near.s + ds - o, off) || wallAt(world, route, near.s + ds + o, off)) return ds;
    if (!shapes?.length && !others.length && !people.length) continue;
    // (the middle of the road and its way at this metre are the same for every line he tries)
    const road = ctx.road && near.s === ctx.road.s ? (ctx.road.at[ds] ??= roadAt(route, near.s + ds)) : roadAt(route, near.s + ds);
    const fx = road.fx, fz = road.fz, p = { x: road.x - fz * off, z: road.z + fx * off }, tau = ds / Math.max(v, 4);
    // (squared distances, and each car by its round first: a field of 24 asks this some 100,000 times a tick)
    if (shapes) for (const shape of shapes) {
      const reach = 2 * CAR.halfWidth + (shape.focus ? margin : W.carClear) + (shape.focus && margin <= W.tight ? 0 : W.corner / 2);
      const mx = shape.vx * tau - p.x, mz = shape.vz * tau - p.z, far = reach + shape.span + o;
      if ((shape.x + mx) ** 2 + (shape.z + mz) ** 2 >= far * far) continue;
      for (const c of shape.circles) {
        const x = c.x + mx, z = c.z + mz;
        for (let k = -1; k <= 1; k++) if ((fx * o * k - x) ** 2 + (fz * o * k - z) ** 2 < reach * reach) return ds;
      }
    }
    // (a car's box reaches past its circles at the corners: `corner` m more)
    for (const q of others) {
      const reach = CAR.halfWidth + q.r + W.clear + W.corner, x = q.x - p.x, z = q.z - p.z;
      if (x * x + z * z >= (reach + o) ** 2) continue;
      for (let k = -1; k <= 1; k++) if ((fx * o * k - x) ** 2 + (fz * o * k - z) ** 2 < reach * reach) return ds;
    }
    // (a person on the road stops him (speedCaps): he never steers round one; off the carriageway he keeps well clear)
    if (Math.abs(off) > half - .3) for (const q of people) {
      const reach = q.reach ?? CAR.halfWidth + (q.r ?? .3) + W.person, x = q.x - p.x, z = q.z - p.z;
      for (let k = -1; k <= 1; k++) if ((fx * o * k - x) ** 2 + (fz * o * k - z) ** 2 < reach * reach) return ds;
    }
  }
  return Infinity;
}

/** The turn of the route from s+a to s+b (rad, + right). */
const turnOf = (route, s, a, b) => wrap(route.at(s + b).heading - route.at(s + a).heading);
/** Has the course turned a corner (over 0.45 rad in 40 m) between route metres a and b? (a cover is once a straight) */
function cornerSince(route, a, b) {
  if (!Number.isFinite(a)) return true;
  for (let s = a; s < b; s += 10) if (Math.abs(turnOf(route, s, 0, 40)) > .45) return true;
  return false;
}

/** The player comes up much faster in his lane (`yields`: until when he makes way; `firm`: m/s, he holds his line against anybody less quick). `ends(side)`: how far from the middle his lanes end there then. */
function comesFast(d, near, v, you, lead, ends, ctx) {
  const W = WAY.comes;
  if (!(lead > 0)) { d.yields = 0; return; }
  const faster = you.speed - v + (you.boosts ? W.boost : 0);
  const off = near.d - you.d;
  if (Math.abs(off) < W.lane && faster > (ctx.firm ?? W.faster) && lead - 2 * CAR.halfLength < faster * W.soon) d.yields = d.clock + W.keeps;
  if (!(d.yields > d.clock)) return;
  // (right in front of the player: the side with more room, when the one he has chosen is too narrow for both)
  if (Math.abs(off) > W.aside) d.way = Math.sign(off);
  else if (!d.way || d.way * you.d + W.clear > ends(d.way)) d.way = ends(1) - you.d > ends(-1) + you.d ? 1 : -1;
}

/**
 * His line this tick: what he wants (the race line, a cell, the slipstream, the inside, a cover),
 * then the nearest line whose path is clear. Returns { lane, block (the player's car when he can only
 * follow it), boxed ({ side, room } when nothing ahead is clear and it is close), slip (in the draft) }.
 */
function chooseLine(d, near, v, ctx) {
  const { route } = ctx, R = DAX_DRIVE.race, W = DAX_DRIVE.path;
  const st = route.street(near.s), half = st.width / 2, room = Math.max(0, half - DAX_DRIVE.edge);
  const base = ctx.targetOffset(near.s);
  let want = clamp(base, -room, room);
  const P = ctx.player, rel = P ? P.s - near.s : null;
  // (the cars count for his path from alongside him forward: what is behind is not his to dodge; the
  // car he races, `P`, may come door to door in a fight for a corner, the others keep their room)
  const shape = [];
  let slip = false;
  for (const q of carsOf(ctx)) {
    // As for the player, any car in front can give one draft. The closest rival may be behind us.
    if (inSlipstream(near, q)) slip = true;
    const r = q.s - near.s;
    if (r <= -(2 * CAR.halfLength - .5) || r > 150) continue;
    const sh = q.shape ??= playerShape(q); // (one shape a tick, whoever asks: the views are made anew each tick)
    if (sh) shape.push({ ...sh, focus: q === P });
  }
  const straight = Math.abs(turnOf(route, near.s, 0, R.boost.straight)) < .2;
  const turn = turnOf(route, near.s, 10, R.inside.corner), side = Math.sign(turn);
  let why = 'line';
  // Cells: the nearest ready cell of a row ahead that he can reach, clear of the player's car.
  const cells = ctx.cells ?? [];
  let cell = null;
  for (const c of cells) {
    const ahead = c.s - near.s;
    if (ahead < R.cells.near || ahead > R.cells.ahead || Math.abs(c.offset) > room) continue;
    if (Math.abs(c.offset - near.d) > 1 + R.cells.reach * ahead) continue;
    if (P && Math.abs(c.s - P.s) < 12 && Math.abs(c.offset - P.d) < 2.2) continue;
    // (a gold cell stands on a risky line: he takes it only near his own)
    if (c.type === 'gold' && Math.abs(c.offset - base) > R.cells.gold) continue;
    // (the nearest row first; in it, the cell nearest his line)
    if (!cell || c.s < cell.s - 5 || (Math.abs(c.s - cell.s) <= 5 && Math.abs(c.offset - near.d) < Math.abs(cell.offset - near.d))) cell = c;
  }
  if (cell) { want = clamp(cell.offset, -room, room); why = 'cell'; }
  if (P && rel !== null) {
    // The slipstream: tuck in behind the player on a straight, then pull out to pass.
    if (straight && rel > R.slip.pullOut && rel < R.slip.tuck && why !== 'cell' && Math.abs(P.d) <= room) { want = P.d; why = 'slip'; }
    else if (rel > -2 && rel <= R.slip.pullOut + 4 && Math.abs(P.d - want) < 2 * CAR.halfWidth + .6) {
      // (out of the draft: the side with more room, the inside of the next corner first)
      const sides = [P.d + DAX_DRIVE.laneStep, P.d - DAX_DRIVE.laneStep].filter((o) => Math.abs(o) <= room + .2);
      sides.sort((a, b) => (Math.sign(b - P.d) === side ? 1 : 0) - (Math.sign(a - P.d) === side ? 1 : 0) || Math.abs(a - want) - Math.abs(b - want));
      if (sides.length) { want = clamp(sides[0], -room, room); why = 'pass'; }
    }
    // The inside: the player ahead runs wide into a corner.
    if (rel > 0 && rel < R.inside.ahead && Math.abs(turn) > .5 && (P.d - base) * side < -R.inside.wide) {
      want = clamp(base + side * R.inside.shift, -room, room); why = 'inside';
    }
    // Cover the inside: the player close behind and coming to one side, once a straight; a small
    // move inside his room, never across a car already beside him.
    const behind = -rel;
    if (behind > 2 * CAR.halfLength - .5 && behind < R.defend.behind && straight && Math.abs(P.d - near.d) > R.defend.across
      && !d.defend && cornerSince(route, d.defended, near.s)) {
      const dir = Math.sign(P.d - near.d), st = d.style ?? {};
      d.defend = { until: d.clock + (st.defendHold ?? R.defend.hold), to: clamp(near.d + dir * Math.min(st.defendMove ?? R.defend.move, 2), -room, room) };
      d.defended = near.s;
      tally(d, 'defend');
    }
  }
  if (d.defend) {
    // (held for its seconds, and dropped at once if the player's nose comes alongside)
    if (d.clock > d.defend.until || (P && rel !== null && rel > -(2 * CAR.halfLength - .3))) d.defend = null;
    else { want = d.defend.to; why = 'defend'; }
  }
  // Waiting for a slower player (eased) and just ahead of him, he makes way: the edge lane away from the player's own line,
  // not a rolling block across the street (2026-12-24: a beginner on a phone sat behind a waiting rival for 250 s of 314).
  const you = ctx.you, lead = you ? near.s - you.s : 0;
  // (the street's own free sides, rails.mjs besideRows; in a corner its far edge ends in the barrier)
  const ends = (side) => (straight ? Math.max(room, ((side > 0 ? st.right : st.left) ?? half) - WAY.comes.edge) : room);
  if (ctx.lanes) comesFast(d, near, v, you, lead, ends, ctx);
  // (`lanes`: he keeps to the side where he is. In a narrow street he crossed in front of a player who only moved a little.)
  if (lead > 0 && d.yields > d.clock) {
    want = clamp(d.way * Math.max(d.way * near.d, d.way * you.d + WAY.comes.clear), -ends(-1), ends(1)); why = 'way'; d.defend = null;
  } else if (lead > 0 && lead < WAY.ahead && (ctx.pace ?? 1) < DAX_DRIVE.eased) {
    if (ctx.lanes && !d.way) d.way = Math.abs(near.d) > WAY.sure ? Math.sign(near.d) : you.d > 0 ? -1 : 1;
    else if (!ctx.lanes && (!d.way || Math.abs(you.d) > WAY.sure)) d.way = you.d > 0 ? -1 : 1;
    want = d.way * room; why = 'way'; d.defend = null;
  } else if (ctx.lanes) d.way = 0;
  // The path: the wanted line if it is clear, else the nearest clear one (onto the kerb if the road has none).
  const fight = P && rel !== null && Math.abs(rel) < 2 * CAR.halfLength + 1 && Math.abs(turnOf(route, near.s, 0, 60)) > .4;
  const margin = fight ? W.tight : W.clear;
  const length = Math.max(W.ahead, v * v / (2 * DAX_DRIVE.stopBrake) + W.extra);
  // (the way his car is going now, across the route: his velocity, or at a crawl his nose)
  const c = d.car, going = v > 3 ? Math.atan2(Math.sin(c.heading) * c.speed + Math.cos(c.heading) * (c.lateral ?? 0), -(-Math.cos(c.heading) * c.speed + Math.sin(c.heading) * (c.lateral ?? 0))) : c.heading;
  const slope = Math.tan(clamp(wrap(going - route.at(near.s).heading) * (c.speed < -.3 ? 0 : 1), -.6, .6));
  const seen = withinReach(ctx, near, c, Math.max(length + 4, W.ahead + W.extra), Math.abs(near.d) + half + W.offRoad);
  const room0 = (o) => pathRoom(seen, near, v, o, length, shape, margin, slope);
  // (in a full corner he keeps his file, bumper to bumper, as long as only racers are in his way)
  const file = inFile(d, near, v, ctx);
  if (file && pathRoom(seen, near, v, file.lane, length, [], margin, slope) === Infinity) { d.commit = null; return { lane: file.lane, why: 'file', block: null, boxed: null, slip }; }
  if (room0(want) === Infinity) { d.commit = null; return { lane: want, why, block: null, boxed: null, slip }; }
  // At the Ferry Building the left kerb leads onto the F line. Keep the usual clearance
  // there even when looking for a way around a blocked lane.
  const railMedian = d.avoidRailMedian && st.id === STREETCAR.edge;
  // (a way round once taken is kept a moment, unless it meets something: no dithering beside a car)
  if (d.commit && (!railMedian || d.commit.lane >= -room) && d.clock < d.commit.until && c.sinceContact !== 0) {
    const r = room0(d.commit.lane);
    if (r === Infinity || (v < 6 && r > W.lookClose)) return { lane: d.commit.lane, why: 'round', block: null, boxed: null, slip };
    if (v > W.slowTry && !(P && (P.speed ?? 0) > 3) && pathRoom(seen, near, W.slowTry, d.commit.lane, W.ahead + W.extra, shape, margin, slope) === Infinity)
      return { lane: d.commit.lane, why: 'round', block: { s: near.s + Math.max(0, r), d: want, speed: W.slowTry }, boxed: null, slip };
  }
  const reach = half + W.offRoad, options = [];
  for (let o = -reach; o <= reach + 1e-9; o += W.stepAcross) {
    if (!railMedian || o >= -room) options.push(o);
  }
  const cost = (o) => Math.abs(o - want) + W.offCost * Math.max(0, Math.abs(o) - room) + .3 * Math.abs(o - near.d);
  options.sort((a, b) => cost(a) - cost(b));
  let best = null, bestRoom = -1;
  for (const o of options) {
    const r = room0(o);
    if (r === Infinity) {
      if (why === 'line' || why === 'cell') tally(d, 'round');
      d.commit = { lane: o, until: d.clock + W.commit };
      return { lane: o, why: 'round', block: null, boxed: null, slip };
    }
    if (r > bestRoom) { bestRoom = r; best = o; }
  }
  // Nothing clear at this speed: a line that is clear at a crawl, he brakes for and steers to
  // (slowing down widens his choice: the way round a stopped car at speed is short of room).
  const movingCar = P && (P.speed ?? 0) > 3 && rel !== null && rel > -(2 * CAR.halfLength) && rel < length + 5;
  if (v > W.slowTry && !movingCar) {
    const slow = (o) => pathRoom(seen, near, W.slowTry, o, Math.max(W.ahead, W.slowTry * W.slowTry / (2 * DAX_DRIVE.stopBrake) + W.extra), shape, margin, slope);
    for (const o of options) if (slow(o) === Infinity) {
      d.commit = { lane: o, until: d.clock + W.commit };
      return { lane: o, why: 'round', block: { s: near.s + Math.max(0, bestRoom), d: want, speed: W.slowTry }, boxed: null, slip };
    }
  }
  // Nothing clear: behind a moving player's car he follows it; close to a stopped one (or a wall,
  // a parked car) he is boxed in and backs up, nose toward the side with the most room.
  const moving = P && (P.speed ?? 0) > 3 && rel !== null && rel > -(2 * CAR.halfLength) && rel < length + 5;
  // (a moving car ahead: he follows it; beside him: he holds his line, door to door)
  // (door to door on a line that runs into a building he leaves it: the nearest line clear of walls, on the
  // brakes when the wall is under .8 s away. Before, he held it at full speed into the corner of the house, 2026-12-24)
  if (moving && rel <= 2 * CAR.halfLength) {
    const hold = d.laneNow ?? near.d, toWall = (o) => pathRoom(seen, near, v, o, length, [], margin, slope), wall = toWall(hold);
    if (wall !== Infinity) {
      const free = options.filter((o) => toWall(o) === Infinity).sort((x, y) => Math.abs(x - hold) - Math.abs(y - hold))[0];
      return { lane: free ?? clamp(hold, -room, room), why: 'door', block: wall > v * .8 ? null : { s: near.s + wall + 2 * CAR.halfLength, d: hold, speed: 0 }, boxed: null, slip };
    }
  }
  if (moving) return { lane: rel > 2 * CAR.halfLength ? want : d.laneNow ?? near.d, why: rel > 2 * CAR.halfLength ? 'follow' : 'door', block: rel > 2 * CAR.halfLength ? P : null, boxed: null, slip };
  // (in a big field a corner fills up: behind another racer who stands or crawls he waits his turn, or every car of the
  // queue backs into the one behind it and nobody gets out. A racer who stays put is a stopped car again: he goes round.)
  if (ctx.pack && bestRoom < W.boxed && (d.queued ?? 0) < PACK_DRIVE.queue) {
    const front = carsOf(ctx).find((q) => q.s > near.s + .5 && q.s - near.s < 2 * CAR.halfLength + W.boxed && Math.abs(q.d - (best ?? want)) < 2 * CAR.halfWidth + .4);
    if (front) return { lane: best ?? want, why: 'queue', block: front, boxed: null, slip };
  }
  // (boxed: the side to back up toward is the one with a clear way round from a few metres back)
  let boxed = null;
  if (bestRoom < W.boxed) {
    const back = { s: near.s - 4, d: near.d };
    let side = Math.sign((best ?? want) - near.d) || 1, room = -1;
    for (const o of options) {
      if (Math.abs(o - near.d) < 1) continue;
      const r = pathRoom(seen, back, 4, o, length + 4, shape, margin);
      if (r > room) { room = r; side = Math.sign(o - near.d); }
      if (r === Infinity) break;
    }
    boxed = { side, room: bestRoom };
  }
  return { lane: best ?? want, why: 'blocked', block: { s: near.s + bestRoom + 2 * CAR.halfLength, d: best ?? want, speed: 0 }, boxed, slip };
}

/**
 * chooseLine, which is the dearest part of a driver: in a big field he looks for a new way only every `ctx.look` ticks
 * (field.mjs LOOK), and at once after a contact or when he meets what blocked him. Between looks the car ahead that he
 * follows is taken on at its speed.
 */
function keptLine(d, near, v, ctx) {
  if (ctx.attack) { d.sight = null; return attackLine(d, near, v, ctx) ?? chooseLine(d, near, v, ctx); }
  const kept = d.sight;
  if (!ctx.look || ctx.look <= 1) { if (kept) d.sight = null; return chooseLine(d, near, v, ctx); }
  if (kept && kept.left > 0 && !d.back && d.car.sinceContact !== 0 && Math.abs(near.s - kept.s) < 20) {
    const block = kept.line.block && { ...kept.line.block, s: kept.line.block.s + (kept.line.block.speed ?? 0) * ctx.dt };
    const line = { ...kept.line, block };
    d.sight = { left: kept.left - 1, s: near.s, line };
    return line;
  }
  const line = chooseLine(d, near, v, ctx), b = line.block;
  d.sight = { left: ctx.look - 1, s: near.s, line: { ...line, block: b && { s: b.s, d: b.d, speed: b.speed ?? 0 } } };
  return line;
}

/**
 * The small phone race: he goes for the player (phone-race/rough.mjs says where to: `attack` { lane, speed, steer }). The player's car is
 * not in his way then; a wall and the other cars are, and with one of them on that line he drives as ever (null). `steer`: he throws his
 * car at the player's, for less than a second, and looks at nothing else.
 */
function attackLine(d, near, v, ctx) {
  const c = d.car, slope = Math.tan(clamp(wrap(c.heading + Math.atan2(c.lateral ?? 0, Math.max(1, c.speed)) - ctx.route.at(near.s).heading), -.6, .6)), shapes = [];
  for (const q of carsOf(ctx)) if (q !== ctx.you && Math.abs(q.s - near.s) < 40) { const shape = q.shape ??= playerShape(q); if (shape) shapes.push({ ...shape, focus: false }); }
  const { attack: { lane, steer } } = ctx; if (steer) { d.commit = null; d.defend = null; return { lane, why: 'attack', block: null, boxed: null, slip: false }; }
  const half = ctx.route.street(near.s).width / 2, length = Math.max(12, v * .45), aim = clamp(lane, -half + CAR.halfWidth, half - CAR.halfWidth);
  if (pathRoom(withinReach(ctx, near, c, length + 4, Math.abs(near.d) + half), near, v, aim, length, shapes, DAX_DRIVE.path.tight, slope) !== Infinity) return null;
  d.commit = null; d.defend = null;
  return { lane, why: 'attack', block: null, boxed: null, slip: false };
}

/** Does a person near route metre `s` stand past the edge of the road (on the sidewalk)? */
function pastCurb(route, s, q) {
  const p = route.at(s), d = (q.x - p.x) * Math.cos(p.heading) + (q.z - p.z) * Math.sin(p.heading);
  return Math.abs(d) > route.street(s).width / 2 + DAX_DRIVE.person.curb;
}

/**
 * The speed at which he does not run into a car ahead on the way to his `lane`: both cars are taken to where they will be when he
 * reaches it, so he brakes in time for one that drifts across, and for a way round he can not finish. No braking in the air.
 */
export function meetCap(near, ctx, v, lane) {
  let cap = Infinity;
  for (const P of carsOf(ctx)) {
    const ds = P.s - near.s, bv = Math.max(0, P.speed ?? 0), closing = v - bv;
    if (!(ds > 0 && ds < MEET.ahead && closing > MEET.closing)) continue;
    const gap = Math.max(0, ds - 2 * CAR.halfLength), t = gap / closing;
    if (t > MEET.seconds) continue;
    const slip = wrap(P.heading - ctx.route.at(P.s).heading), drift = (P.speed ?? 0) * Math.sin(slip) + (P.lateral ?? 0) * Math.cos(slip);
    const half = ctx.route.street(P.s).width / 2, his = clamp(P.d + clamp(drift, -MEET.across, MEET.across) * Math.min(t, MEET.lead), -half, half);
    const reach = acrossRate(v) * t / ROUND.spare, mine = near.d + clamp(lane - near.d, -reach, reach);
    if (Math.abs(mine - his) > 2 * CAR.halfWidth + .25 + MEET.spare) continue;
    const air = ctx.route.air?.(near.s, P.s) ?? 0;
    cap = Math.min(cap, Math.sqrt(bv * bv + 2 * DAX_DRIVE.stopBrake * Math.max(0, gap - 1.5 - air)));
  }
  return cap;
}

/** The speed for the next lip: a full field takes a jump at `MEET.jump` m/s at most. */
export function jumpCap(near, { route }, v) {
  if (!route.air || v <= MEET.jump) return Infinity;
  for (let ds = 0; ds < MEET.ahead; ds += 10) if (route.air(near.s + ds, near.s + ds + 10) > 0) return Math.sqrt(MEET.jump ** 2 + 2 * DAX_DRIVE.stopBrake * Math.max(0, ds - 5));
  return Infinity;
}

/**
 * In the queue of a sharp turn a car of a big field closes up to `gap` m (under `speed` m/s): waiting for 4 m of room each, ten cars
 * stood one after the other. Only there: from the start of a race on, it doubled the flips of the opening race.
 */
const CREEP = Object.freeze({ speed: 5, gap: .5 });
/** The speed he may drive with a car in his way (follow, or stop short of it) and with people ahead (stop short). */
function speedCaps(d, near, ctx, block, v, round = false) {
  let cap = Infinity, hold = null;
  // (a car straight ahead in his present line: never into its back, whatever line he wants; on a way
  // round that the path test has found clear, that test keeps him off it, unless he comes up on it faster than
  // he can move across: a wreck, at race speed)
  const across = 2 * CAR.halfWidth + .25, creeps = bigField(ctx) && v < CREEP.speed && atTurn(ctx.route, near.s), short = creeps ? CREEP.gap : 1.5;
  for (const P of carsOf(ctx)) {
    if (!(P.s > near.s && P.s - near.s < 120 && Math.abs(P.d - near.d) < across)) continue;
    const gap = P.s - near.s - 2 * CAR.halfLength, bv = Math.max(0, P.speed ?? 0);
    if (round && (v - bv < ROUND.closing || gap / (v - bv) > ROUND.spare * (across - Math.abs(P.d - near.d)) / acrossRate(v))) continue;
    cap = Math.min(cap, Math.max(0, bv + 1.5 * (gap - short - DAX_DRIVE.follow * Math.max(0, v - bv))), Math.sqrt(bv * bv + 2 * DAX_DRIVE.stopBrake * Math.max(0, gap - short)));
  }
  if (block) {
    const gap = block.s - near.s - 2 * CAR.halfLength, bv = Math.max(0, block.speed ?? 0);
    const want = creeps ? CREEP.gap : 2 + DAX_DRIVE.follow * v;
    cap = Math.min(cap, Math.max(0, bv + 1.2 * (gap - want)), Math.sqrt(bv * bv + 2 * DAX_DRIVE.stopBrake * Math.max(0, gap - (creeps ? CREEP.gap : 2))));
    if (gap < (creeps ? CREEP.gap : 4) && v < 1) hold = 'blocked';
  }
  const c = d.car, fx = Math.sin(c.heading), fz = -Math.cos(c.heading), rx = -fz, rz = fx;
  // (a walker on the sidewalk held the outer car of the front row at the start, and the whole field stood behind it)
  const inside = Math.abs(near.d) < ctx.route.street(near.s).width / 2, onRoad = inside && Math.abs(wrap(c.heading - ctx.route.at(near.s).heading)) < DAX_DRIVE.person.straight;
  for (const q of ctx.people ?? []) {
    const ox = q.x - c.x, oz = q.z - c.z, along = ox * fx + oz * fz, across = ox * rx + oz * rz;
    // (off the road only someone ahead of his bumper is in his way. Pushed onto the sidewalk by the field, a car stood for up to
    // 9 s beside a walker at its door, or in front of one behind it)
    if ((onRoad || (!inside && (Math.abs(across) > CAR.halfWidth || along < 0))) && pastCurb(ctx.route, near.s + along, q)) continue;
    if (Math.hypot(ox, oz) < DAX_DRIVE.person.hold + CAR.halfLength && v < DAX_DRIVE.person.slow) hold = 'person';
    // (far enough ahead to stop short of a person at the speed he has: his braking and 15 m)
    if (along < -1 || along > Math.max(60, v * v / (2 * DAX_DRIVE.person.brake) + 15) || Math.abs(across) > DAX_DRIVE.person.half + CAR.halfWidth) continue;
    cap = Math.min(cap, Math.sqrt(2 * DAX_DRIVE.person.brake * Math.max(0, along - CAR.halfLength - DAX_DRIVE.person.short)));
  }
  return { cap, hold };
}

/** Does he fire a burst now? { press, why } from the race around him (a missed boost skips one). */
function boostCall(d, near, v, ctx) {
  const R = DAX_DRIVE.race.boost, b = d.rc.boost, P = ctx.player;
  const pips = pipsReady(b);
  // (his burst metres on the long straights: passed ones count whether or not he can fire there)
  let spot = false;
  const spots = ctx.boostSpots ?? DAX_BOOST.at;
  while (d.next < spots.length && near.s >= spots[d.next]) { spot = true; d.next++; }
  if (spot) d.spot = d.clock;
  if (pips < 1 || firing(b) || v < 15) return { press: false, why: null };
  // (a boost hoarder keeps his meter until it is full, a pass is close, or the line is near)
  const st = d.style ?? {};
  if (st.hoard && pips < BOOST.rack && (ctx.finish ?? Infinity) - near.s > st.hoard && !(P && P.s - near.s > 3 && P.s - near.s < 15)) return { press: false, why: null };
  // (a full meter is not kept: he fires it on any straight that is as long as the burst and the brakes after it)
  const clear = Math.max(60, v * R.fullSeconds);
  if (pips >= BOOST.rack && Math.abs(turnOf(ctx.route, near.s, 0, clear)) < .2 && Math.abs(turnOf(ctx.route, near.s, 0, clear / 2)) < .2) return { press: true, why: 'boostFull' };
  const straight = Math.abs(turnOf(ctx.route, near.s, 0, R.straight)) < .18 && Math.abs(turnOf(ctx.route, near.s, 0, R.straight / 2)) < .18;
  if (!straight) return { press: false, why: null };
  const rel = P ? P.s - near.s : null;
  if (P && rel > 3 && rel < R.pass) return { press: true, why: 'boostPass' };
  if (P && d.clock - d.passedAt < R.answer && rel > -3 && rel < 25) return { press: true, why: 'boostAnswer' };
  if (P && rel < -2 * CAR.halfLength && rel > -R.defend && (P.speed ?? 0) > v + .5 && pips >= 2) return { press: true, why: 'boostDefend' };
  if (d.push > d.clock) return { press: true, why: 'boostPush' };
  // (his bursts on the long straights: one press at each metre, keeping a pip for the fight if the player is near)
  if (d.clock - (d.spot ?? -Infinity) < 1 && (pips >= 2 || !P || Math.abs(rel) > 60)) { d.spot = -Infinity; return { press: true, why: 'boostSpot' }; }
  // Spend earned NOS on a clear straight even when nobody is close enough to pass.
  if (v < d.boostBelow) return { press: true, why: 'boostStraight' };
  return { press: false, why: null };
}

/**
 * What Dax does this tick: { input (throttle, steer, brake, drift, boost, actions), tune (the tune
 * the car steps with, before his drift and boost), dax (his driver memory), events, slip }.
 * ctx: { route, world, dt, racing (the race runs: he races; else he rolls to a stop), hold (the
 * countdown holds the brakes), pace (his band pace), finish (route metre), leadS (his lead in s, +
 * ahead), player ({ s, d, speed, lateral, heading, x, z }: the player's car, or null), people
 * ([{ x, z }]), obstacles (circles: the street's cars and props), cells (readyCells()), targetOffset(s) }.
 */
export function daxDrive(d0, ctx) {
  const { route, dt, racing = true, hold = false, finish = Infinity, leadS = 0 } = ctx;
  let d = { ...d0 };
  const events = [];
  const tune = d.tune ?? DAX_DRIVE.tune;
  const c = d.car, near = route.nearest(c.x, c.z, d.progress?.s);
  // (the car he races this tick: the nearest of the others from 15 m behind him to 60 m ahead)
  if (ctx.cars && ctx.player === undefined) ctx = { ...ctx, player: focusOf(ctx.cars, near.s) };
  const st = d.style ?? {};
  const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), rx = -fz, rz = fx;
  const vx = fx * c.speed + rx * (c.lateral ?? 0), vz = fz * c.speed + rz * (c.lateral ?? 0), v = Math.hypot(vx, vz);
  // (how fast he really goes: wedged against another car his speed reads high while he stands still, so the
  // stuck and boxed rules read the metres he moved last tick)
  const moving = movedSpeed(d, dt);
  const stop = { throttle: 0, steer: 0, brake: 1, drift: false, boost: false, actions: 0 };
  if (hold) return { input: stop, tune, dax: d, events };
  const off = wrap(route.at(near.s).heading - c.heading);
  // Spun out: the tyres let go and the nose swings round; he brakes. Then he gathers it up at once.
  if (d.loose) {
    const L = d.loose, t = L.t + dt;
    // (the slide is short: past its seconds the tyres bite again within `regrip` s whatever the speed,
    // so a spin at speed does not carry him tens of metres off the road)
    if (t < L.seconds || (v > DAX_DRIVE.gather * 2.5 && Math.abs(off) > 1 && t < L.seconds + DAX_DRIVE.spin.regrip)) {
      d.loose = { ...L, t };
      return { input: { ...stop, brake: t < L.seconds ? .6 : 1 }, tune: spinFor(tune), dax: d, events, spin: L.side * L.yaw * (t < L.rise ? t / L.rise : Math.max(0, 1 - (t - L.rise) / Math.max(.2, L.seconds - L.rise))) };
    }
    d.loose = null;
    d.rejoin = 0;
    d.push = d.clock + DAX_DRIVE.race.push.seconds;
    tally(d, 'push');
    events.push({ type: 'gathered' });
  }
  if (!racing) {
    // After the line (or with the race over) he rolls to a stop on his line.
    // (a car of a big field rolls on to its own place past the line, field.mjs parkingPlace: stopped where they came in, the
    // first cars closed the road on the line, and the rest of the field stood before it)
    if (d.park && near.s < d.park.s - 1) {
      const half = Math.max(0, route.street(near.s).width / 2 - DAX_DRIVE.edge), to = Math.min(DAX_DRIVE.rollOn, Math.sqrt(3 * (d.park.s - near.s)));
      const a = raceAutopilot(route, c, near, { lateral: DAX_DRIVE.lateral * .6, cruise: to, lane: pastStanding(near, ctx.cars, clamp(d.park.lane, -half, half), half), drift: false, boost: false });
      const caps = speedCaps(d, near, ctx, null, v);
      if (caps.hold || v > caps.cap) return { input: stop, tune, dax: d, events };
      return { input: { ...a, drift: false, boost: false }, tune, dax: d, events };
    }
    const a = raceAutopilot(route, c, near, { lateral: DAX_DRIVE.lateral, cruise: 0, lane: d.lane || ctx.targetOffset(near.s), drift: false, boost: false });
    return { input: { ...a, throttle: 0, brake: v > .3 ? .5 : 1, drift: false, boost: false }, tune, dax: d, events };
  }
  d.clock += dt;
  const remaining = finish - near.s;
  // Seeded mistakes (race plan 2.3): brake late, lift, or miss a boost; none in the last 600 m.
  if (d.mistake && d.clock >= d.mistake.until) d.mistake = null;
  if (!d.mistake && d.clock >= d.nextMistake) {
    if (remaining > DAX_DRIVE.mistakes.quiet) {
      let r = nextRandom(d); d = r.dax;
      const kind = r.value < .4 ? 'late' : r.value < .75 ? 'lift' : 'missed-boost';
      d.mistake = { kind, at: d.clock, until: d.clock + (kind === 'late' ? DAX_DRIVE.mistakes.late : kind === 'lift' ? DAX_DRIVE.mistakes.lift : 0) };
      if (kind === 'missed-boost') d.skipBoost = true;
      d.mistakes = [...d.mistakes, { kind, s: Math.round(near.s), t: +d.clock.toFixed(2) }];
      events.push({ type: 'mistake', kind });
      r = nextRandom(d); d = r.dax;
      const [lo, hi] = st.mistakes ?? DAX_DRIVE.mistakes.every;
      d.nextMistake = d.clock + (lo + r.value * (hi - lo)) * (leadS > DAX_DRIVE.mistakes.leadS ? DAX_DRIVE.mistakes.leadEvery : 1);
    } else d.nextMistake = Infinity;
  }
  // Who leads: a pass by the player (he answers it).
  const P = ctx.player, rel = P ? P.s - near.s : null;
  if (P) {
    const lead = rel > 0 ? 'player' : 'dax';
    if (d.leadWas === 'dax' && lead === 'player') d.passedAt = d.clock;
    d.leadWas = lead;
  }
  // The line: what he wants, then a clear way to it.
  const line = { ...keptLine(d, near, v, ctx) };
  // (`open`: a big field on the open street. The small phone race, `lanes`, drives between rails and has its own rules)
  const open = bigField(ctx), sides = ctx.lanes ? { left: -Infinity, right: Infinity, cap: Infinity } : narrowsAhead(ctx, near, v);
  if (sides.left <= sides.right) line.lane = clamp(line.lane, sides.left, sides.right);
  d.queued = line.why === 'queue' && moving < 3 ? (d.queued ?? 0) + dt : Math.max(0, (d.queued ?? 0) - dt / 2);
  if (line.why !== d.why && ['cell', 'slip', 'pass', 'inside'].includes(line.why)) tally(d, line.why);
  d.why = line.why;
  // (he moves across at a steady rate; slowly toward a car beside him)
  const W = DAX_DRIVE.path;
  const beside = P && rel !== null && Math.abs(rel) < 2 * CAR.halfLength + .5;
  const toward = beside && Math.sign(line.lane - (d.laneNow ?? near.d)) === Math.sign(P.d - (d.laneNow ?? near.d));
  const rate = (toward ? W.alongside : acrossRate(v)) * dt;
  const from = d.laneNow ?? near.d;
  const attack = line.why === 'attack' ? ctx.attack : null;
  d.laneNow = line.why === 'round' || line.why === 'blocked' || attack ? line.lane : from + clamp(line.lane - from, -rate, rate);
  d.lane = d.laneNow;
  // The push after a spin, a hit or a box: a little harder, inside the band.
  const P0 = DAX_DRIVE.race.push;
  const pace0 = (ctx.pace ?? 1) * (st.pace ?? 1);
  const pace = d.push > d.clock ? Math.max(pace0, Math.min(P0.most * (st.pace ?? 1), pace0 + P0.pace)) : pace0;
  const b = d.rc.boost;
  // A paid burst can run up to the same ceiling as the player's. Carry the extra speed down
  // the straight instead of immediately braking it away. Bends and traffic still take priority.
  // (chase: a car of a big field behind the player makes ground on the straights, field.mjs fieldChase; its bends stay at its own pace)
  // (style.top: the small phone race's cars are quicker)
  const target = (st.top ?? DAX_DRIVE.top) * (d.form ?? 1) * pace * (1 + PACK_DRIVE.top * (ctx.chase ?? 0));
  // (off the road and still heading out, he lifts and gathers it up: at racing speed he ran 70 m into the next street)
  const out = wrap(c.heading - route.at(near.s).heading) * Math.sign(near.d), wide = Math.abs(near.d) > route.street(near.s).width / 2 + WIDE.past && out > WIDE.heading;
  // (eased: he waits for a slower player, the opening race's spread field, field.mjs firstFieldPace. He rolls down to his
  // pace and saves his boost; no other race gives a pace this low, rival-rail.mjs bandPace)
  const eased = (ctx.pace ?? 1) < DAX_DRIVE.eased;
  // (past his own pace after a burst he rolls, with no gas; in the small phone race the burst carries him on)
  const rolls = ctx.lanes && v > target + .5 ? tune.boostCeiling : Math.max(target, v);
  const cruise = wide || slidesToWall(ctx, near, c, v, d.lane) ? WIDE.speed : attack ? Math.min(attack.speed, tune.boostCeiling) : eased ? Math.max(target, v - 1.5) : firing(b) ? tune.boostCeiling : rolls;
  const a = raceAutopilot(route, c, near, { lateral: DAX_DRIVE.lateral * pace * pace, cruise, lane: d.lane, drift: true, boost: false,
    pips: pipsReady(b), firing: firing(b), drifting: d.rc.drift.phase === 'drift', driftSpeed: st.driftSpeed ?? DAX_DRIVE.driftSpeed,
    brakePlan: st.brake, grip: st.grip,
    // (going round a car at a crawl he looks close, so the car turns as tight as the way round needs)
    lookMin: line.why === 'round' && v < 10 ? W.lookClose : undefined, lookMax: open ? MEET.lookMax : undefined });
  let input = { ...a, ...(attack?.steer ? { steer: attack.steer } : null), boost: false };
  // Boost: to pass, to answer a pass, to hold the player off, and on the long straights.
  const call = boostCall(d, near, v, ctx);
  let press = attack ? attack.speed > v + 3 && !firing(b) : call.press && a.brake === 0 && !eased;
  if (press && d.skipBoost) { d.skipBoost = false; press = false; }
  input.boost = press && !d.press;
  if (input.boost && (attack || call.why)) tally(d, attack ? 'boostAttack' : call.why);
  // People and the player's car ahead: never into a person, never into the back of the player's car.
  const caps = speedCaps(d, near, attack ? { ...ctx, cars: ctx.cars.filter((q) => q !== ctx.you) } : ctx, line.block, v, line.why === 'round');
  caps.cap = Math.min(caps.cap, sides.cap, ctx.lanes ? Infinity : filesIn(ctx, near), open ? Math.min(meetCap(near, ctx, v, d.lane), jumpCap(near, ctx, v), streetCap(near, ctx, v, d.lane, acrossRate(v) / ROUND.spare)) : Infinity);
  if (v > caps.cap) {
    const over = v - caps.cap;
    input = { ...input, throttle: 0, brake: clamp(over * .5, .2, 1), drift: false, boost: false };
  }
  d.held = caps.hold ?? 'none';
  d.cap = Number.isFinite(caps.cap) ? +caps.cap.toFixed(2) : null;
  d.block = line.block ? { s: +line.block.s.toFixed(1), d: +line.block.d.toFixed(2) } : null;
  d.boxed = line.boxed;
  if (caps.hold) input = { ...input, throttle: 0, brake: 1, drift: false, boost: false };
  // The mistakes in the inputs.
  if (d.mistake?.kind === 'late' && !caps.hold && caps.cap === Infinity) input = { ...input, throttle: 1, brake: 0 };
  if (d.mistake?.kind === 'lift') input = { ...input, throttle: input.throttle * DAX_DRIVE.mistakes.liftThrottle };
  // After a spin: steer the nose (not the slide) at a point on his line ahead, briskly, until he faces
  // the course and is back on his line (race plan 2.3: "recovers and drives on").
  // (also off the road, or facing away from the course, at a crawl: the same steering back, not just after a spin)
  const halfRoad = route.street(near.s).width / 2;
  // (in a sharp corner his nose lies between the two streets: he is driving round it, not lost. Taken for lost, a car of the
  // field went to full gas in the middle of the turn and ran 25 m on down the old street, King St at 3rd St, 2026-12-24)
  const bend = ctx.pack ? turnOf(route, near.s, -DAX_DRIVE.rejoin.bend, DAX_DRIVE.rejoin.bend) : 0, past = wrap(c.heading - route.at(near.s - DAX_DRIVE.rejoin.bend).heading) * Math.sign(bend);
  const inTurn = Math.abs(bend) > DAX_DRIVE.rejoin.facing && past > -.3 && past < Math.abs(bend) + .3;
  if ((d.rejoin === undefined || d.rejoin === null) && !d.loose && !d.back && (near.dist > halfRoad + DAX_DRIVE.rejoin.offRoad || (Math.abs(off) > DAX_DRIVE.rejoin.facing && v < 12 && !inTurn))) d.rejoin = 0;
  if (d.rejoin !== undefined && d.rejoin !== null) {
    d.rejoin += dt;
    const R = DAX_DRIVE.rejoin, look = Math.max(R.lookMin, R.lookPerMps * v + 6);
    const q = route.at(near.s + look, d.lane), bearing = Math.atan2(q.x - c.x, -(q.z - c.z)), aimErr = wrap(bearing - c.heading);
    // (`lanes`: between rails the nose is enough; he drove at 49 mph for four seconds to reach his line)
    const aligned = Math.abs(off) < R.aligned && (ctx.lanes || Math.abs(near.d - d.lane) < R.onLine);
    if (aligned || d.rejoin > (near.dist > halfRoad ? R.mostOff : R.most)) { d.rejoin = null; d.turn = 0; }
    else if (!caps.hold) {
      // (the way back lies behind him: one way round, kept until he faces it, so he never flips between
      // left and right and drives on straight, away from the course)
      // (nearly backwards he turns across the road, not off it into the houses: Dax was lost there after a spin, 2026-12-25)
      if (Math.abs(aimErr) > R.behind) d.turn = d.turn || (Math.abs(aimErr) > R.across && Math.abs(near.d) > 2 ? Math.sign(near.d) : Math.sign(aimErr)) || 1; else if (Math.abs(aimErr) < 1) d.turn = 0;
      const fast = v > (ctx.pack && (Math.abs(off) > R.facing || near.dist > halfRoad) ? R.back : R.speed), steer = d.turn ? d.turn : clamp(aimErr * 2.2 - (c.yawRate ?? 0) * .25, -1, 1);
      input = { throttle: fast ? 0 : Math.abs(aimErr) > .6 ? .6 : 1, steer, brake: fast ? .4 : 0, drift: false, boost: false, actions: 0 };
    }
  }
  // Boxed in (nothing ahead is clear and it is close), or stuck: back up a few metres, nose toward
  // the side with room, then go round. He never sits behind a stopped car.
  const backUp = (bk) => {
    // (slowly, at most W.backSpeed m/s; the nose swung toward the way round, then straight)
    const ahead = c.speed;
    const angle = wrap(c.heading - route.at(near.s).heading) * bk.side;
    // (straight back: a nose swung while reversing puts the tail into whatever stands beside him)
    void angle;
    return { throttle: ahead > -W.backSpeed ? -.45 : 0, brake: ahead < -W.backSpeed - .5 ? .4 : 0, steer: 0, drift: false, boost: false, actions: 0 };
  };
  // (his tail against a street car he pushed for 8 s, 2026-12-25)
  d.pushed = open && (d.back || d.reverse > 0) && moving < STAND.speed ? (d.pushed ?? 0) + dt : 0;
  if (d.pushed > STAND.push) { d.back = null; d.reverse = 0; d.pushed = 0; d.ahead = d.clock + STAND.ahead; }
  if (open && line.why !== 'file' && (d.still ?? 0) > STAND.shove && !(d.ahead > d.clock) && !(d.reverse > 0) && !d.back && d.clock > (d.shoved ?? 0) && ![0, 40, 80, 120].some((a) => route.street(near.s + a).width < 6)) { d.ahead = d.clock + STAND.ahead; d.shoved = d.ahead + STAND.push; }
  // (and nose against something on his way forward he may back up again)
  d.nosed = d.clock < (d.ahead ?? 0) && moving < STAND.speed ? (d.nosed ?? 0) + dt : 0;
  if (d.nosed > STAND.push) d.ahead = 0;
  const forward = open && d.clock < (d.ahead ?? 0) && caps.hold !== 'person';
  if (forward) {
    const q = route.at(near.s + 10, d.lane), aim = wrap(Math.atan2(q.x - c.x, -(q.z - c.z)) - c.heading);
    input = { throttle: v < 5 ? .7 : 0, steer: clamp(aim * 2, -1, 1), brake: 0, drift: false, boost: false, actions: 0 };
  } else if (d.back) {
    d.back = { ...d.back, t: d.back.t + dt };
    const clearNow = !line.boxed && line.why !== 'blocked';
    const backed = d.back.s - near.s;
    // (something stands behind him too: he stops pushing on it and tries the way ahead; he stood 6 s so in the hill race, 2026-12-25)
    const walled = d.back.t >= W.reverseMin && Math.abs(c.speed) < .3 && c.sinceContact < .1;
    if (walled) d.noBack = d.clock + W.walled;
    if (walled || (clearNow && d.back.t >= W.reverseMin && backed >= W.backLeast) || d.back.t >= W.reverseS || backed >= W.backMost || caps.hold === 'person') {
      d.back = null;
      d.push = Math.max(d.push, d.clock + DAX_DRIVE.race.push.hit);
    } else input = backUp(d.back);
  } else if (line.boxed && moving < 3 && caps.hold !== 'person' && !(d.clock < d.noBack)) {
    d.back = { t: 0, side: line.boxed.side, s: near.s };
    tally(d, 'reverse');
    events.push({ type: 'reverse', why: 'boxed' });
    input = backUp(d.back);
  } else if (d.reverse > 0) {
    // (backing out of a stop: the nose swings toward the way back to his line, the tail away from it)
    d.reverse = Math.max(0, d.reverse - dt);
    const q = route.at(near.s + 10, d.lane), aim = wrap(Math.atan2(q.x - c.x, -(q.z - c.z)) - c.heading);
    input = { throttle: c.speed > -DAX_DRIVE.path.backSpeed ? -.55 : 0, steer: -Math.sign(aim || off || 1) * .8, brake: 0, drift: false, boost: false, actions: 0 };
  } else if (Math.abs(off) > DAX_DRIVE.backwards && (d.rejoin === undefined || d.rejoin === null)) {
    // (a three-point turn: full lock toward the course)
    input = { throttle: .55, steer: clamp(off * 2, -1, 1), brake: 0, drift: false, boost: false, actions: 0 };
  }
  // A missed turn (missed-turn.mjs): he reverses back to the corner instead of waiting for a reset.
  if (!d.loose && !d.back && !caps.hold) {
    const mt = stepMissedTurn(d.miss ?? null, { route, near, car: c, v, dt, halfRoad, clock: d.clock, againAt: d.missAgain ?? -Infinity, lane: d.lane });
    if (mt.event === 'missed-turn') { d.missedTurns = (d.missedTurns ?? 0) + 1; events.push({ type: 'missed-turn', s: Math.round(mt.miss.s) }); }
    if (mt.event === 'turned') { d.missAgain = d.clock + MISSED_TURN.again; d.rejoin = 0; events.push({ type: 'turned' }); }
    d.miss = mt.miss;
    if (mt.input) { input = mt.input; d.rejoin = null; d.reverse = 0; d.stuck = 0; d.watch = { best: d.progress?.best ?? near.s, t: d.clock }; }
  }
  // (once stuck he gives real gas: 20 % at full lock does not move a car up Hyde Street's 21 % grade)
  if (d.stuckTimes && moving < 2 && input.throttle > .15 && !caps.hold && caps.cap > 2 && !d.back) input = { ...input, throttle: Math.max(input.throttle, .7) };
  // (a nose against a wall at full lock gives only 20 % gas: it stood there for 12 s and never counted as stuck, 2026-12-25)
  const trying = input.throttle > .15 && !caps.hold && caps.cap > 2 && !d.back;
  d.stuck = trying && moving < DAX_DRIVE.stuck.speed ? d.stuck + dt : Math.max(0, d.stuck - dt * 2);
  if (d.stuck > DAX_DRIVE.stuck.seconds && d.reverse <= 0 && d.stuck < DAX_DRIVE.stuck.reset) { d.reverse = DAX_DRIVE.stuck.reverse; d.stuck = 0; d.stuckTimes = (d.stuckTimes ?? 0) + 1; events.push({ type: 'reverse' }); }
  if ((d.stuckTimes ?? 0) >= 5 && d.stuck > DAX_DRIVE.stuck.seconds) {
    const V = ctx.viewer;
    if (V && Math.hypot(c.x - V.x, c.z - V.z) < DAX_DRIVE.watch.view && (d.watchHeld ?? 0) < DAX_DRIVE.watch.holds) { d.stuckTimes = 0; d.rejoin = d.rejoin ?? 0; d.watchHeld = (d.watchHeld ?? 0) + 1; }
    else events.push({ type: 'reset' });
  }
  if (moving > 4) d.stuckTimes = 0;
  // (the watchdog, the last resort: counted progress over the last seconds, unless he is held for a person)
  const Wd = DAX_DRIVE.watch, best = d.progress?.best ?? near.s;
  if (!d.watch || caps.hold === 'person' || d.loose) d.watch = { best, t: d.clock };
  // (on the carriageway a car tangled with others in a corner gets longer to come free than one lost off the road)
  else if (d.clock - d.watch.t >= (near.dist <= halfRoad + 2 ? Wd.onRoad : Wd.seconds)) {
    // (the last resort is never seen: with the player near him or near where he would be put back, he
    // keeps recovering in view (back toward his line) and the watchdog looks again later)
    const V = ctx.viewer, back = route.at(Math.max(0, best - 8));
    const seen = V && (Math.hypot(c.x - V.x, c.z - V.z) < Wd.view || Math.hypot(back.x - V.x, back.z - V.z) < Wd.view);
    if (best - d.watch.best < Wd.metres && !events.some((e) => e.type === 'reset')) {
      if (seen && (d.watchHeld ?? 0) < Wd.holds) { d.rejoin = d.rejoin ?? 0; d.watchHeld = (d.watchHeld ?? 0) + 1; }
      else events.push({ type: 'reset', why: 'no progress' });
    } else if (best - d.watch.best >= Wd.metres) d.watchHeld = 0; // (he is getting on: the next hold is his again)
    d.watch = { best, t: d.clock };
  }
  // (a reset carries what he was doing: where, how fast, his line and why, for the logs)
  // (the player far away: a car that stands is put back before it is a car that is stuck)
  d.still = !open || !racing || moving > STAND.moves || caps.hold === 'person' ? 0 : (d.still ?? 0) + (moving < STAND.speed ? dt : 0);
  // (rocking to and fro against a post for 7 s is standing too, 2026-12-25)
  const spot = d.spot && open && racing && caps.hold !== 'person' && Math.hypot(c.x - d.spot.x, c.z - d.spot.z) < STAND.spot ? d.spot : { x: c.x, z: c.z, t: d.clock };
  d.spot = open ? spot : null;
  const away = ctx.viewer ? Math.hypot(c.x - ctx.viewer.x, c.z - ctx.viewer.z) : 0, behind = ctx.you ? ctx.you.s - near.s : 0;
  const unseen = away > STAND.view || (away > STAND.behind && behind > STAND.behind);
  if ((d.still > STAND.still || d.clock - spot.t > STAND.rocks) && unseen && !events.some((e) => e.type === 'reset')) events.push({ type: 'reset', why: 'stood' });
  for (const e of events) if (e.type === 'reset') e.at = { s: Math.round(near.s), best: Math.round(d.progress?.best ?? near.s), d: +near.d.toFixed(1), dist: +near.dist.toFixed(1), v: +v.toFixed(1),
    off: +off.toFixed(2), line: line.why, held: caps.hold ?? null, back: Boolean(d.back), rejoin: d.rejoin ?? null, stuck: +d.stuck.toFixed(2), street: route.street(near.s)?.name ?? null };
  return { input, tune, dax: d, events, slip: line.slip };
}

/**
 * How far past his counted metre a car of a big field is put back (m): a share of what he is behind the player, so a crash
 * does not end his race. Never near the player, who would see it, and 0 in a small field or for a car ahead of him.
 */
export function rejoinGain(d, ctx) {
  const behind = -(ctx.leadS ?? 0) * 20, R = PACK_DRIVE.rejoin; // (leadS counts 20 m a second: field.mjs)
  if (!ctx.pack || !ctx.racing || behind < R.clear) return 0;
  return Math.min(R.most, R.share * behind, behind - R.clear);
}

/**
 * Where a car is put back: at metre `s` on its line, or the nearest free place beside or behind it. Several cars thrown at
 * one spot came back into each other, and none could leave (2026-12-24: seven of them on Coit Tower's course).
 * cars: { s, d } of every other car, wrecks too.
 */
export function freePlace(route, s, targetOffset, cars) {
  for (let back = 0; back <= PUT_BACK.most; back += PUT_BACK.step) {
    const at = Math.max(PUT_BACK.first, s - back), line = targetOffset(at), room = Math.max(0, route.street(at).width / 2 - 1.6);
    for (const side of [0, -PUT_BACK.side, PUT_BACK.side]) {
      const off = line + side;
      if (side && Math.abs(off) > room) continue;
      if (cars.every((q) => Math.abs(q.s - at) > PUT_BACK.long || Math.abs(q.d - off) > PUT_BACK.wide)) return { s: at, off };
    }
  }
  return { s, off: targetOffset(s) };
}
const PUT_BACK = Object.freeze({ first: 24, most: 90, step: 3, side: 2.9, long: 5.6, wide: 2.5 });

/** A rival's car put back on the course at route metre `s`, in his lane, at `speed` m/s; he meets no car for 1.5 s. ctx: route, targetOffset, ground, tireHeight. */
export function putBack(d, s0, { route, targetOffset, ground = () => 0, tireHeight = () => 0, cars = [] }, why = null, speed = 8) {
  const { s, off } = freePlace(route, s0, targetOffset, cars), p = route.at(s, off);
  const car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed };
  return { ...d, car, prev: car, susp: restingSuspension(wheelSupports(car, tireHeight)), stuck: 0, stuckTimes: 0, reverse: 0, back: null, loose: null, rejoin: null, watch: null, watchHeld: 0, still: 0, spot: null, lies: 0, pushed: 0, ahead: 0,
    sling: null, resets: d.resets + 1, watchResets: (d.watchResets ?? 0) + (why === 'no progress' ? 1 : 0), grace: 1.5, laneNow: null,
    rc: settleRaceCar(d.rc), progress: { ...d.progress, s } };
}

/**
 * One tick of Dax: drive, the race car's drift and boost, the car step and the springs.
 * ctx: daxDrive's, and { world, obstacles (circles his car meets this tick: the street's, and the
 * player's parked car), feel(car, susp) (the road under each wheel: main.js surface.sample),
 * tireHeight(x, z), ground(x, z), dt }. Returns { dax, events, input, slip }.
 */
export function stepDax(d0, ctx) {
  const { dt, world, obstacles = [], feel = null, tireHeight = () => 0, ground = () => 0, route } = ctx;
  const drive = daxDrive(d0, ctx);
  let d = drive.dax;
  const events = [...drive.events];
  let input = drive.input;
  const tune = drive.tune;
  // A crash (suspension.mjs TUMBLE): on his side or roof and at rest 2 s, he is put back as the player is.
  const lies = bigField(ctx) && d0.susp?.tumble && movedSpeed(d0, dt) < STAND.speed ? (d0.lies ?? 0) + dt : 0;
  d.lies = lies;
  if ((d0.susp?.tumble?.reset || lies > STAND.lies) && !events.some((e) => e.type === 'reset')) events.push({ type: 'reset', why: 'flip' });
  if (events.some((e) => e.type === 'reset')) {
    // The last resort: back on the course 8 m behind his counted metre, in his lane, rolling.
    // (a car that made no progress is put back DAX_DRIVE.watch.past m past his counted metre: clear of whatever held him)
    const why = events.find((e) => e.type === 'reset').why;
    d = putBack(d, Math.max(24, d.progress.best + Math.max(why === 'flip' ? -8 : DAX_DRIVE.watch.past, rejoinGain(d, ctx))), ctx, why);
    return { dax: d, events, input, slip: false };
  }
  // (chasing the player in a big field: PACK_DRIVE)
  if (ctx.chase > 0) d.rc = { ...d.rc, boost: gainBoost(d.rc.boost, PACK_DRIVE.nosPerS * ctx.chase * dt, 'slip') };
  // In the player's draft: boost as the player gets it (boost.mjs, +5 a second).
  if (drive.slip) d.rc = { ...d.rc, boost: gainBoost(d.rc.boost, BOOST.gains.slipPerS * dt, 'slip') };
  // (who goes for the player always has a burst left for it)
  if (ctx.attack && input.boost && pipsReady(d.rc.boost) < 1) d.rc = { ...d.rc, boost: gainBoost(d.rc.boost, BOOST.pip, 'attack') };
  // His drift and boost (race-car.mjs), composed into the tune of this tick.
  let raceTune = tune;
  if (drive.spin === undefined) {
    // (only a press that reached the car counts, and it is over when its burst is: one that a slow car ahead took away left a rival
    // with full bottles and no boost for up to 14 s, 2026-12-25)
    d.press = Boolean(input.boost) || (d.press && firing(d.rc.boost));
    const controls = { drift: Boolean(input.drift), boost: Boolean(input.boost), steer: input.steer ?? 0, throttle: input.throttle ?? 0, brake: input.brake ?? 0 };
    const r = stepRaceCar(d.rc, tune, controls, d.car, dt);
    d.rc = r.raceCar;
    raceTune = r.tune;
    // (the slingshot out of a draft, moves.mjs: the player's own rule; he holds it back with a corner ahead, as his boost)
    const g = stepSling(d.sling ?? createSling(), { wake: ctx.racing && drive.slip ? 'car' : null, speed: d.car.speed, crash: d.car.sinceContact === 0 ? d.car.impactSpeed ?? 0 : 0 }, dt);
    d.sling = g.sling;
    if (g.kick > 0 && Math.abs(turnOf(route, d.progress.s, 0, DAX_DRIVE.race.boost.straight)) < .2) raceTune.kick = (raceTune.kick ?? 0) + g.kick;
    for (const e of r.events) if (e.from === 'boost' && e.type === 'fire') { d.bursts++; events.push({ type: 'burst' }); }
  } else d.rc = settleRaceCar(d.rc);
  // The spin-out's yaw: the driver model's (the spin tune has no yaw response of its own).
  let car = d.car;
  if (drive.spin !== undefined) car = { ...car, yawRate: drive.spin };
  const roadFeel = feel ? feel(car, d.susp) : { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
  const limits = carLimits(car, d.susp, roadFeel.wheels, 0, { manual: true, tune: raceTune });
  const contacts = [];
  const stepped = stepCarBody({ world, car, input: { throttle: input.throttle, steer: input.steer, brake: input.brake, actions: 0 }, obstacles, contacts,
    suspension: d.susp, limits, roadFeel, tireHeight, dt });
  const near = route.nearest(stepped.car.x, stepped.car.z, d.progress?.s);
  d = { ...d, prev: d.car, car: stepped.car, susp: stepped.suspension, progress: advanceProgress(d.progress, near, ctx.gates ?? undefined), grace: Math.max(0, d.grace - dt), lastBrake: input.brake ?? 0 };
  if (stepped.car.sinceContact === 0 && (stepped.car.impactSpeed ?? 0) > 3) events.push({ type: 'wall', speed: stepped.car.impactSpeed });
  return { dax: d, events, input, slip: Boolean(drive.slip), contacts };
}

/**
 * The player's car met Dax (a contact keyed to his body from the player's car step, src/sim/car.ts:
 * the race contact rules already applied there). He takes the opposite impulse: his velocity
 * changes, his yaw by at most RACE_CONTACT.bodyKick, his grip drops by the angle of the hit as a
 * race car's does; a hit closing at DAX_DRIVE.spin.closing or more on his rear half that shoves him
 * sideways by DAX_DRIVE.spin.acrossDv or more spins him out (a push from behind does not). A hit
 * makes him push a little harder for a few seconds. `spin: false`: a push and a turn only (one rival
 * into another: only the player's car spins a rival out). Returns { dax, spun }.
 */
export function receiveHit(d, k, { spin = true } = {}) {
  const body = daxBody(d), c = d.car;
  const after = bodyAfter(body, k);
  const s = Math.sin(c.heading), co = Math.cos(c.heading);
  const jx = (after.vx - body.vx) * body.mass, jz = (after.vz - body.vz) * body.mass;
  const kick = clamp(spinKick(body.mass, CAR.yawK2, k.x - c.x, k.z - c.z, jx, jz), -RACE_CONTACT.bodyKick, RACE_CONTACT.bodyKick);
  const v0 = Math.hypot(body.vx, body.vz), dv = Math.hypot(after.vx - body.vx, after.vz - body.vz);
  const sinIn = v0 > 1 ? Math.min(1, dv / Math.max(1e-6, v0 + dv)) : 1;
  const floor = sinIn < RACE_CONTACT.glancingSin ? RACE_CONTACT.glancingGrip : sinIn < RACE_CONTACT.steepSin ? RACE_CONTACT.middleGrip : CAR.impactGrip;
  const car = {
    ...c,
    speed: s * after.vx - co * after.vz,
    lateral: co * after.vx + s * after.vz,
    yawRate: (c.yawRate ?? 0) + kick,
    grip: k.speed > CAR.impactLoose ? Math.min(c.grip ?? 1, floor) : c.grip,
  };
  const hard = k.speed >= 2;
  let next = { ...d, car, hits: d.hits + (hard ? 1 : 0), lastHit: { speed: +k.speed.toFixed(2), kick: +kick.toFixed(3) },
    push: hard ? Math.max(d.push ?? 0, (d.clock ?? 0) + DAX_DRIVE.race.push.hit) : d.push };
  // Where it struck him: behind his centre, and how much of the push is across the car.
  const fx = s, fz = -co, rx = -fz, rz = fx;
  const along = (k.x - c.x) * fx + (k.z - c.z) * fz;
  const acrossDv = Math.abs(jx * rx + jz * rz) / body.mass;
  const S = DAX_DRIVE.spin;
  const spun = spin && !d.loose && k.speed >= S.closing && along < -S.behind && acrossDv >= S.acrossDv && Math.hypot(car.speed, car.lateral) > 6;
  if (spun) {
    // (the tail goes the way the hit pushed it: a push to his right at the rear swings the nose left)
    const side = (jx * rx + jz * rz) > 0 ? -1 : 1;
    const yaw = Math.min(S.yawMost, S.yaw + .12 * (acrossDv - S.acrossDv) + .04 * (k.speed - S.closing));
    next = { ...next, loose: { t: 0, side, yaw, rise: S.rise, seconds: Math.min(S.most, S.seconds + S.perMps * k.speed) }, spins: d.spins + 1,
      rc: settleRaceCar(d.rc) };
  }
  // A big hit flips him by the player's rule (car-step.mjs crashed): the push across and along his car.
  const tumble = hitTumble(k.speed, (jx * fx + jz * fz) / body.mass, (jx * rx + jz * rz) / body.mass);
  if (tumble && !next.susp?.tumble) next = { ...next, susp: startTumble(next.susp, { ...tumble, angle: tumble.axis === 'roll' ? next.susp.roll : next.susp.pitch }), loose: null, flips: (d.flips ?? 0) + 1 };
  return { dax: next, spun };
}

/** Dax's car pose between two ticks (alpha 0..1) for drawing. */
export function daxPoseAt(d, alpha = 1) {
  const a = d.prev ?? d.car, b = d.car, t = clamp(alpha, 0, 1);
  return { ...b, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, heading: a.heading + wrap(b.heading - a.heading) * t,
    speed: a.speed + (b.speed - a.speed) * t };
}

/** Points he gains from a cell he drives through (index.js pickups). */
export function daxGain(d, units, type) {
  return { ...d, rc: { ...d.rc, boost: gainBoost(d.rc.boost, units, type) }, cells: d.cells + 1 };
}

/** The cells Dax can see: ready (taken cells respawn), from 5 m behind to 90 m ahead of route metre s. */
export function readyCells(cells, pickups, tick, s, ahead = 90) {
  const out = [];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (c.s < s - 5 || c.s > s + ahead || pickups.ready[i] > tick) continue;
    out.push({ s: c.s, offset: c.offset, x: c.x, z: c.z, type: c.type });
  }
  return out;
}
