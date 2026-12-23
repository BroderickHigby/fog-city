// Race Dax: the field (drive notes 2026-11-29: "can we create 7 or 8 cars that race"). Seven rivals
// and the player, eight cars on a 2 by 4 grid. Each rival is a car with a driver (rival-driver.mjs)
// and a name, a car, a colour, a pace and a style of his or her own. Rivals race each other by the
// same rules they race the player by (they pass, cover, slipstream, trade paint, never ram, never
// drive at a person). Pure: no three.js, no DOM, no clock, no Math.random.
import { RIVAL_COLORS } from '../fleet-colors.mjs';
import { createDax, stepDax, receiveHit, daxCircles, seeded, movedSpeed } from './rival-driver.mjs';
import { RACE_TUNES } from './tune.mjs';
import { BOOST } from './boost.mjs';
import { CAR } from '../../src/sim/car.ts';

/** A family car or the taxi races on the taxi's race tune, with its boost ceiling. */
const TAXI = Object.freeze({ ...RACE_TUNES.taxi, boostCeiling: RACE_TUNES.taxi.boostCeiling ?? BOOST.ceiling.taxi });
/**
 * The seven rivals (invented people; the cars are the game's own models, in their own paint).
 * `drive` is the style the driver model reads (rival-driver.mjs d.style): pace (a share of the band
 * pace), mistakes (seconds between them), brake (m/s^2 the speed plan brakes at: a late braker plans
 * harder), grip (the share of the lateral limit the plan corners at), driftSpeed (m/s a drift starts
 * from), defendMove and defendHold (a cover's size and length), hoard (metres from the line inside
 * which a boost hoarder lets his meter go).
 */
export const FIELD = Object.freeze([
  Object.freeze({ id: 'dax', name: 'Dax', style: 'the loud favourite', model: 'riptide-spider', paint: RIVAL_COLORS.dax, tune: RACE_TUNES.riptide, drive: Object.freeze({}) }),
  Object.freeze({ id: 'priya', name: 'Priya Okonjo', style: 'clean and fast', model: 'longshore-roadster', paint: RIVAL_COLORS.priya, tune: RACE_TUNES.longshore,
    drive: Object.freeze({ pace: 1.02, mistakes: Object.freeze([45, 70]) }) }),
  Object.freeze({ id: 'moss', name: 'Moss Calder', style: 'brakes late', model: 'taxi-sedan', paint: RIVAL_COLORS.moss, tune: TAXI,
    drive: Object.freeze({ pace: 1.06, brake: 10.5, grip: .82, mistakes: Object.freeze([20, 32]) }) }),
  Object.freeze({ id: 'juno', name: 'Juno Reyes', style: 'drifts everything', model: 'compact-hatch', paint: RIVAL_COLORS.juno, tune: TAXI,
    drive: Object.freeze({ pace: 1.06, driftSpeed: 7, grip: .8 }) }),
  Object.freeze({ id: 'tobias', name: 'Tobias Wren', style: 'the blocker', model: 'utility-suv', paint: RIVAL_COLORS.tobias, tune: TAXI,
    drive: Object.freeze({ pace: 1.08, defendMove: 2, defendHold: 4.5 }) }),
  Object.freeze({ id: 'lark', name: 'Lark Ainsley', style: 'hoards boost', model: 'sedan', paint: RIVAL_COLORS.lark, tune: TAXI,
    drive: Object.freeze({ pace: 1.06, hoard: 700 }) }),
  Object.freeze({ id: 'wes', name: 'Wes Pemberton', style: 'nervous, makes mistakes', model: 'short-pickup', paint: RIVAL_COLORS.wes, tune: TAXI,
    drive: Object.freeze({ pace: 1.11, mistakes: Object.freeze([14, 22]) }) }),
]);

/** The grid: 2 columns 3.6 m apart, rows 8 m apart, the front row 4 m behind the start line. */
export const GRID = Object.freeze({ rows: 4, across: 3.6, apart: 8, front: 4 });

/**
 * The eight grid slots of a course (front row first, left then right): [{ i, row, col, s, offset, x,
 * z, heading }]. `lane` (the start lane's centre offset) is the course's own (route.lane at the start).
 */
export function gridSlots(course) {
  const route = course.route, out = [];
  for (let row = 0; row < GRID.rows; row++) {
    const s = course.start - GRID.front - row * GRID.apart, lane = route.lane(s);
    // (two columns about the start lane, both on the carriageway: kept a car's half width and 0.3 m from each kerb)
    const half = route.street(s).width / 2, lo = -half + CAR.halfWidth + .3 + GRID.across / 2, hi = half - CAR.halfWidth - .3 - GRID.across / 2;
    const centre = lo > hi ? 0 : Math.max(lo, Math.min(hi, lane));
    for (const col of [0, 1]) {
      const offset = centre + (col ? 1 : -1) * GRID.across / 2;
      const p = route.at(s, offset);
      out.push({ i: out.length, row, col, s, offset, x: p.x, z: p.z, heading: p.heading });
    }
  }
  return out;
}

/** The opening race's player slot: the place the start menu shows the taxi (sticky/index.js openingGrid). */
export const OPENING_SLOT = 3;
/** Who stands where: the player's slot drawn from the middle rows (slots 2 to 5), the rivals in a seeded order in the rest. */
// (`fixed` sets the player's slot, as the opening race does so the taxi starts where the menu showed it: CI,
// 2026-12-04, the taxi jumped 8.8 m from the menu to a drawn slot. The draw is still made, so the rivals' order
// for a seed is the same either way.)
export function gridOrder(seed, n = FIELD.length, fixed = null) {
  const r = seeded(seed >>> 0);
  const drawn = 2 + Math.floor(r() * 4), player = fixed ?? drawn;
  const rest = [];
  for (let i = 0; i < n + 1; i++) if (i !== player) rest.push(i);
  // (Fisher-Yates on the seeded sequence)
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  return { player, rivals: rest.slice(0, n) };
}
/** The grid order of a race on `course`: the opening race's player at OPENING_SLOT, any other's drawn. */
export const orderFor = (course, seed, n = FIELD.length) => gridOrder(seed, n, course?.opening ? OPENING_SLOT : null);

/**
 * The rivals on the grid of `course`: [{ key ('race:<id>'), entry, slot, d (rival-driver state) }].
 * `order` is gridOrder(); `ground`, `tireHeight` as createDax.
 */
export function createField(course, { seed = 1, order = gridOrder(seed), ground = () => 0, tireHeight = () => 0, entries = FIELD } = {}) {
  const slots = gridSlots(course);
  return entries.map((entry, i) => {
    const slot = slots[order.rivals[i]];
    const d = createDax(course.route, { s: slot.s, offset: slot.offset, seed: (seed + 7919 * (i + 1)) >>> 0, ground, tireHeight, tune: entry.tune, style: entry.drive,
      // Dax varies his reserve. The rest of the pack takes clear straights as they come.
      boostBelow: entry.id === 'dax' ? null : 50,
      // The opening grid keeps rivals off the tracks. Other events retain their usual kerb passing.
      avoidRailMedian: Boolean(course.opening),
      progress: { s: slot.s, best: slot.s, gate: 0, back: 0, dist: 0 } });
    return { key: 'race:' + entry.id, entry, slot: slot.i, d };
  });
}

/** A car as the drivers see it: { key, s (its counted metre), d, speed, lateral, heading, x, z }. `moving`
 * (m/s, rival-driver.mjs movedSpeed): how fast it really goes; a car wedged in a corner reads its stale
 * speed and stands still, and the others see it standing (and go round it) rather than follow it. */
export function carView(key, car, near, moving = null) {
  const v = Math.hypot(car.speed, car.lateral ?? 0), k = moving !== null && v > moving ? moving / v : 1;
  return { key, s: near.s, d: near.d, speed: car.speed * k, lateral: (car.lateral ?? 0) * k, heading: car.heading, x: car.x, z: car.z };
}
const viewOf = (it, ctx) => carView(it.key, it.d.car, ctx.route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s), movedSpeed(it.d, ctx.dt));

/**
 * One tick of every rival in `list`, in order: each sees the others (and the player, `ctx.player` a
 * carView or null) as cars, their circles among its obstacles; a contact on another rival's body is
 * that rival's (receiveHit). ctx: stepDax's (route, world, dt, racing, hold, finish, targetOffset, feel,
 * tireHeight, ground, boostSpots), people (a list, or people(point): the people round a rival) and
 * obstacles(point) (the street's), done(item) (in at the line), viewer ({ x, z }: the player, whom a reset is never shown to), pace(item)
 * and leadS(item) (the band), cells(item) (readyCells). Returns { list, events: [{ key, ...event }], hits: [{ by, on, speed }] }.
 */
export function stepRivals(list0, ctx) {
  const list = list0.map((it) => ({ ...it }));
  const events = [], hits = [];
  const views = list.map((it) => viewOf(it, ctx));
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it.out) continue;
    const cars = [];
    if (ctx.player) cars.push(ctx.player);
    const obstacles = [...(ctx.obstacles?.({ x: it.d.car.x, z: it.d.car.z }) ?? [])];
    for (let j = 0; j < list.length; j++) {
      if (j === i || list[j].out) continue;
      cars.push(views[j]);
      const o = list[j].d.car;
      if (Math.abs(o.x - it.d.car.x) < 14 && Math.abs(o.z - it.d.car.z) < 14) obstacles.push(...daxCircles(list[j].d, list[j].key));
    }
    const people = typeof ctx.people === 'function' ? ctx.people({ x: it.d.car.x, z: it.d.car.z }) : ctx.people ?? [];
    // (a car in at the line races no more: it rolls to a stop on its line)
    const r = stepDax(it.d, { ...ctx, racing: ctx.racing && !ctx.done?.(it), cars, player: undefined, obstacles, people, pace: ctx.pace?.(it) ?? 1, leadS: ctx.leadS?.(it) ?? 0, cells: ctx.cells?.(it) ?? [] });
    it.d = r.dax;
    views[i] = viewOf(it, ctx);
    for (const e of r.events) events.push({ key: it.key, ...e });
    for (const k of r.contacts ?? []) {
      const j = list.findIndex((o) => o.key === k.key);
      if (j < 0 || j === i) continue;
      // (a rival into a rival pushes and turns it; only the player's car spins a rival out)
      const got = receiveHit(list[j].d, k, { spin: false });
      list[j].d = got.dax;
      if (k.speed >= 2) hits.push({ by: it.key, on: list[j].key, speed: k.speed, spun: got.spun });
    }
  }
  unjam(list, ctx.dt);
  return { list, events, hits };
}

/**
 * Two rivals locked together (the Alamo course's first corner, resets 2026-11-29): one backs up to get
 * off a kerb or a wall and cannot, because the other stands at its tail waiting for it. Once a backing
 * car has not moved for JAM.still s, a stopped car within JAM.reach m of its tail backs up too.
 */
export const JAM = Object.freeze({ still: 1, reach: 4.5, slow: .6 });
function unjam(list, dt) {
  for (const it of list) {
    const d = it.d, v = movedSpeed(d, dt);
    d.jam = d.back && v < JAM.slow ? (d.jam ?? 0) + dt : 0;
    if (d.jam < JAM.still) continue;
    const fx = Math.sin(d.car.heading), fz = -Math.cos(d.car.heading);
    for (const o of list) {
      if (o === it || o.out || o.d.back) continue;
      const ox = o.d.car.x - d.car.x, oz = o.d.car.z - d.car.z, along = ox * fx + oz * fz, across = Math.abs(ox * -fz + oz * fx);
      if (along < 0 && along > -JAM.reach - 2 * 2.2 && across < 2.4 && movedSpeed(o.d, dt) < JAM.slow) {
        o.d = { ...o.d, back: { t: 0, side: 0, s: o.d.progress?.s ?? 0 } };
      }
    }
  }
}

/**
 * The order of the race: cars = [{ key, best (counted metre), at (the tick it crossed the line, or
 * null) }]. Crossed cars first by their tick, then the rest by their counted metre. Returns the keys in order.
 */
export function standings(cars) {
  return [...cars].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || b.best - a.best).map((c) => c.key);
}

/**
 * The field's pace since the race moves (moves.mjs): the player earns a little more boost with them, so the
 * rivals drive this much faster and a race stays as hard as it was (field-table.mjs, docs/race-moves.md).
 */
export const FIELD_PACE = 1.006;

/** The purse by finishing position, cents (race plan 2.7 keeps the $1,000 stake against Dax on top of it). */
export const PURSE = Object.freeze([50000, 25000, 10000, 5000, 0, 0, 0, 0]);
export const purseFor = (position) => PURSE[position - 1] ?? 0;
