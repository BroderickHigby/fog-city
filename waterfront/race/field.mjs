// Race Dax: the field (drive notes 2026-11-29: "can we create 7 or 8 cars that race"). Seven rivals
// and the player, eight cars on a 2 by 4 grid. Each rival is a car with a driver (rival-driver.mjs)
// and a name, a car, a colour, a pace and a style of his or her own. Rivals race each other by the
// same rules they race the player by (they pass, cover, slipstream, trade paint, never ram, never
// drive at a person). Pure: no three.js, no DOM, no clock, no Math.random.
import { bandPace } from './rival-rail.mjs';
import { RIVAL_COLORS } from '../fleet-colors.mjs';
import { DAX_DRIVE, createDax, stepDax, receiveHit, daxCircles, seeded, movedSpeed } from './rival-driver.mjs';
import { RACE_TUNES } from './tune.mjs';
import { BOOST } from './boost.mjs';
import { CAR } from '../../src/sim/car.ts';
import { standStill } from './car-step.mjs';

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
    drive: Object.freeze({ pace: 1.035, mistakes: Object.freeze([45, 70]) }) }),
  Object.freeze({ id: 'moss', name: 'Moss Calder', style: 'brakes late', model: 'taxi-sedan', paint: RIVAL_COLORS.moss, tune: TAXI,
    drive: Object.freeze({ pace: 1.06, brake: 10.5, grip: .82, mistakes: Object.freeze([20, 32]) }) }),
  Object.freeze({ id: 'juno', name: 'Juno Reyes', style: 'drifts everything', model: 'compact-hatch', paint: RIVAL_COLORS.juno, tune: TAXI,
    drive: Object.freeze({ pace: 1.06, driftSpeed: 7, grip: .8 }) }),
  Object.freeze({ id: 'tobias', name: 'Tobias Wren', style: 'the blocker', model: 'utility-suv', paint: RIVAL_COLORS.tobias, tune: TAXI,
    drive: Object.freeze({ pace: 1.08, defendMove: 2, defendHold: 4.5 }) }),
  Object.freeze({ id: 'lark', name: 'Lark Ainsley', style: 'hoards boost', model: 'sedan', paint: RIVAL_COLORS.lark, tune: TAXI,
    drive: Object.freeze({ pace: 1.105, hoard: 700 }) }),
  Object.freeze({ id: 'wes', name: 'Wes Pemberton', style: 'nervous, makes mistakes', model: 'short-pickup', paint: RIVAL_COLORS.wes, tune: TAXI,
    drive: Object.freeze({ pace: 1.11, mistakes: Object.freeze([14, 22]) }) }),
]);

/**
 * The rest of a big field (Broderick, 2026-12-23: "make the races have like 20 or 30 cars that are very
 * competitive"): sixteen more drivers behind the seven with a story. They race by the same rules. Their pace is spread
 * over the same band as the seven, so the fight goes on through the whole field and not only at the front.
 */
const PACK_CARS = Object.freeze(['bay-fastback', 'sedan', 'compact-hatch', 'utility-suv', 'short-pickup']);
const PACK_TUNES = Object.freeze({ 'bay-fastback': RACE_TUNES.longshore });
export const PACK = Object.freeze([
  ['ana', 'Ana Reis', '#1f7a8c', { pace: 1.03 }],
  ['boone', 'Boone Tully', '#c8553d', { pace: 1.08, brake: 10 }],
  ['cleo', 'Cleo Marchetti', '#f2c14e', { pace: 1.07, driftSpeed: 8 }],
  ['dev', 'Dev Halloran', '#3d5a80', { pace: 1.09, defendMove: 1.8 }],
  ['edie', 'Edie Vance', '#7fb069', { pace: 1.1 }],
  ['farah', 'Farah Lindqvist', '#e56399', { pace: 1.02, mistakes: [30, 50] }],
  ['gus', 'Gus Okafor', '#8d99ae', { pace: 1.07, hoard: 600 }],
  ['hana', 'Hana Brisbois', '#f7f7f2', { pace: 1.06, grip: .82 }],
  ['ike', 'Ike Solano', '#5f4bb6', { pace: 1.08, defendMove: 2 }],
  ['jo', 'Jo Abernathy', '#26a96c', { pace: 1.09, brake: 10.5 }],
  ['kit', 'Kit Yamaguchi', '#ff7f11', { pace: 1.03, driftSpeed: 8 }],
  ['lou', 'Lou Castellane', '#2f3e46', { pace: 1.07 }],
  ['mina', 'Mina Farrow', '#90e0ef', { pace: 1.08, mistakes: [22, 36] }],
  ['nate', 'Nate Quill', '#9b2226', { pace: 1.09 }],
  ['opal', 'Opal Dunmore', '#cdb4db', { pace: 1.1, hoard: 500 }],
  ['pike', 'Pike Rosales', '#0a9396', { pace: 1.02 }],
].map(([id, name, paint, drive], i) => {
  const model = PACK_CARS[i % PACK_CARS.length];
  return Object.freeze({ id, name, style: 'one of the pack', model, paint, tune: PACK_TUNES[model] ?? TAXI, pack: true, drive: Object.freeze({ ...drive, ...(drive.mistakes ? { mistakes: Object.freeze(drive.mistakes) } : {}) }) });
}));

/** Cars in a race, the player's with them: a phone draws and steps fewer (its grid is the full one with the back rows empty). */
export const FIELD_SIZE = Object.freeze({ full: 24, phone: 20, slow: 14, slowest: 10 });
/** The race a machine can carry, by its usual frame (s) as the player drives: under 25 frames a second fewer cars, under 14 the fewest. */
export const FIELD_FRAME = Object.freeze({ slow: 1 / 25, slowest: 1 / 14, least: 60 });
export function fieldSizeFor(frames, phone = false) {
  const most = phone ? FIELD_SIZE.phone : FIELD_SIZE.full;
  if (frames.length < FIELD_FRAME.least) return most;
  const usual = [...frames].sort((a, b) => a - b)[frames.length >> 1];
  return usual > FIELD_FRAME.slowest ? FIELD_SIZE.slowest : usual > FIELD_FRAME.slow ? FIELD_SIZE.slow : most;
}
/** `?raceCars=n` (2 to 24, the player's with them): a race of that size, or null. */
export function askedSize(search = globalThis.location?.search ?? '') {
  const n = Number(/[?&]raceCars=(\d+)/.exec(search)?.[1]);
  return n >= 2 ? Math.min(n, FIELD_SIZE.full) : null;
}
/** The rivals of a race of `size` cars: the seven, then as many of the pack as it takes. */
export const fieldOf = (size = FIELD_SIZE.full) => [...FIELD, ...PACK].slice(0, Math.max(1, size - 1));

/**
 * The grid: as many columns as the carriageway takes (2 to `most`), `across` m apart, rows `apart` m apart. The front row
 * stands `front` m behind the start line, or as far past it as the back row needs to stand `room` m on the route: the
 * race is counted in route metres, so its finish, gates and cells stay where they are.
 */
export const GRID = Object.freeze({ across: 3.1, apart: 7, front: 4, most: 4, room: 8, kerb: .3, clear: .9 });
/** The grid of a duel and of an online race (eight cars at most): two columns behind the line, the same in every version of the game that shares a room. */
export const SMALL_GRID = Object.freeze({ ...GRID, across: 3.6, apart: 8, most: 2, room: 0 });

/**
 * The first `n` grid slots of a course (front row first, left to right): [{ i, row, col, s, offset, x,
 * z, heading }]. The columns stand about the start lane's centre (route.lane at the start), all on the carriageway.
 */
export function gridSlots(course, n = FIELD_SIZE.full) {
  const full = n > FIELD.length + 1 ? Math.max(n, FIELD_SIZE.full) : n; // (one grid for every size of a big field)
  const G = n > FIELD.length + 1 ? GRID : SMALL_GRID, route = course.route, edge = CAR.halfWidth + G.kerb;
  const columns = (from, to) => {
    let width = Infinity;
    for (let s = from; s <= to; s += 5) width = Math.min(width, route.street(s).width);
    return Math.max(2, Math.min(G.most, 1 + Math.floor((width - 2 * edge) / G.across)));
  };
  const rowAt = (s, cols) => {
    const half = route.street(s).width / 2, reach = (cols - 1) * G.across / 2, lo = -half + edge + reach, hi = half - edge - reach;
    const centre = lo > hi ? 0 : Math.max(lo, Math.min(hi, route.lane(s)));
    return Array.from({ length: cols }, (_, col) => {
      const offset = centre + col * G.across - reach, p = route.at(s, offset);
      return { col, s, offset, x: p.x, z: p.z, heading: p.heading };
    });
  };
  // (rows stand further apart where the street bends, so no nose stands in a tail)
  const rowsFrom = (front, cols) => {
    const rows = [rowAt(front, cols)];
    while (rows.length * cols < full) {
      let s = rows.at(-1)[0].s - G.apart, row = rowAt(s, cols);
      while (s > 0 && row.some((a) => rows.some((r) => r.some((b) => bodyGap(a, b) < G.clear)))) row = rowAt(s -= .5, cols);
      rows.push(row);
    }
    return rows;
  };
  // (the narrowest street of the grid sets the columns, so every row has the same)
  let front = course.start - G.front, cols = G.most, rows = [];
  for (let k = 0; k < 8; k++) {
    rows = rowsFrom(front, cols);
    const back = rows.at(-1)[0].s, fit = columns(Math.max(0, back), front);
    if (fit < cols) cols = fit;
    else if (back < G.room) front += G.room - back;
    else break;
  }
  return rows.flatMap((r, row) => r.map((slot) => ({ row, ...slot }))).slice(0, n).map((slot, i) => ({ i, ...slot }));
}
/** The clear metres between two cars on the grid (each three circles along its body, src/sim/car.ts carCircles). */
function bodyGap(a, b) {
  const nose = CAR.halfLength - CAR.halfWidth;
  let gap = Infinity;
  for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
    const x = a.x + Math.sin(a.heading) * nose * i - b.x - Math.sin(b.heading) * nose * j, z = a.z - Math.cos(a.heading) * nose * i - b.z + Math.cos(b.heading) * nose * j;
    gap = Math.min(gap, Math.hypot(x, z));
  }
  return gap - 2 * CAR.halfWidth;
}

/** The opening race's player slot: the place the start menu shows the taxi (sticky/index.js openingGrid): the second row, with cars ahead, beside and behind. */
export const OPENING_SLOT = 6;
/** The four slots the player's is drawn from: slots 2 to 5 among eight cars, the same share of the way back in a bigger field. */
export const playerSlots = (n) => ({ from: Math.max(0, Math.round((n + 1) * .25)) });
/** Who stands where: the player's slot drawn from the middle rows (slots 2 to 5), the rivals in a seeded order in the rest. */
// (`fixed` sets the player's slot, as the opening race does so the taxi starts where the menu showed it: CI,
// 2026-12-04, the taxi jumped 8.8 m from the menu to a drawn slot. The draw is still made, so the rivals' order
// for a seed is the same either way.)
export function gridOrder(seed, n = FIELD.length, fixed = null) {
  const r = seeded(seed >>> 0);
  const drawn = playerSlots(n).from + Math.floor(r() * 4), player = fixed ?? drawn;
  const rest = [];
  for (let i = 0; i < n + 1; i++) if (i !== player) rest.push(i);
  // (Fisher-Yates on the seeded sequence)
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  return { player, rivals: rest.slice(0, n) };
}
/** The player's place on the opening race's grid, the same for the menu and the race: a small field has its own grid. */
export const openingSlot = (course, size = askedSize()) => gridSlots(course, size ?? FIELD_SIZE.full)[Math.min(OPENING_SLOT, (size ?? FIELD_SIZE.full) - 1)];
/** The grid order of a race on `course`: the opening race's player at OPENING_SLOT, any other's drawn. */
export const orderFor = (course, seed, n = FIELD.length) => gridOrder(seed, n, course?.opening ? Math.min(OPENING_SLOT, n) : null);

/**
 * The rivals on the grid of `course`: [{ key ('race:<id>'), entry, slot, d (rival-driver state) }].
 * `order` is gridOrder(); `ground`, `tireHeight` as createDax; `world`: the cars stand still on it, their springs at rest;
 * `slots`: a grid of its own (the phone's race).
 */
export function createField(course, { seed = 1, entries = FIELD, order = gridOrder(seed, entries.length), ground = () => 0, tireHeight = () => 0, world = null, slots = gridSlots(course, entries.length + 1) } = {}) {
  const last = Math.max(1, entries.length - 1);
  // (rank, 0 the fastest to 1; `tier` in every other race, SPREAD. The nearer the front of the grid the faster, so the cars part at Go
  // and do not meet in the first corner; Dax is always among the fastest)
  const front = (i) => (entries[i].id === 'dax' ? -1 : order.rivals[i]);
  const ranks = new Map(entries.map((_, i) => i).sort((a, b) => front(a) - front(b)).map((i, k) => [i, k / last]));
  return entries.map((entry, i) => {
    const slot = slots[order.rivals[i]];
    const d = createDax(course.route, { s: slot.s, offset: slot.offset, seed: (seed + 7919 * (i + 1)) >>> 0, ground, tireHeight, tune: entry.tune, style: entry.drive,
      // Dax varies his reserve. The rest of the pack takes clear straights as they come.
      boostBelow: entry.id === 'dax' ? null : 50,
      // The opening grid keeps rivals off the tracks. Other events retain their usual kerb passing.
      avoidRailMedian: Boolean(course.opening),
      progress: { s: slot.s, best: slot.s, gate: 0, back: 0, dist: 0 } });
    // (in the game, which has a `world`, the cars stand still on the grid from the first frame on)
    if (world) {
      const rest = standStill({ world, car: d.car, suspension: d.susp, tireHeight });
      Object.assign(d, { car: rest.car, prev: rest.car, susp: rest.suspension });
    }
    return { key: 'race:' + entry.id, entry, slot: slot.i, d, ...(course.opening ? { rank: ranks.get(i) } : { tier: ranks.get(i) }) };
  });
}

/** Behind the loading photo the grid only stands there: after a step that moved no car the next one is this many ticks later (index.js). */
export const SLEEP_TICKS = 15;
/** Did a step move one of these cars, its body on the springs included? `before`, `after`: their states, in the same order. */
export const stirs = (before, after) => before.length !== after.length || before.some((a, i) => {
  const b = after[i], p = a.car, q = b.car, s = a.susp ?? {}, t = b.susp ?? {}, moved = (x, y) => !(Math.abs((x ?? 0) - (y ?? 0)) < 1e-4);
  return moved(p.x, q.x) || moved(p.y, q.y) || moved(p.z, q.z) || moved(p.heading, q.heading) || moved(p.pitch, q.pitch) || moved(p.roll, q.roll) ||
    moved(s.offset, t.offset) || moved(s.pitch, t.pitch) || moved(s.roll, t.roll);
});

/** A car as the drivers see it: { key, s (its counted metre), d, speed, lateral, heading, x, z }. `moving`
 * (m/s, rival-driver.mjs movedSpeed): how fast it really goes; a car wedged in a corner reads its stale
 * speed and stands still, and the others see it standing (and go round it) rather than follow it. */
export function carView(key, car, near, moving = null) {
  const v = Math.hypot(car.speed, car.lateral ?? 0), k = moving !== null && v > moving ? moving / v : 1;
  return { key, s: near.s, d: near.d, speed: car.speed * k, lateral: (car.lateral ?? 0) * k, heading: car.heading, x: car.x, z: car.z };
}
const viewOf = (it, ctx) => carView(it.key, it.d.car, ctx.route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s), movedSpeed(it.d, ctx.dt));

/** Past the line: cars stand two by two, `gap` m apart, the first ones in up to `most` m past it, none within `least` m of it. */
export const PARKING = Object.freeze({ most: 170, end: 12, gap: 8, side: 3.2, least: 25 });
/** The place past the line of the car that came in after `n` others: { s, lane }. */
export function parkingPlace(route, finish, n) {
  const far = Math.min(PARKING.most, route.length - finish - PARKING.end);
  return { s: finish + Math.max(PARKING.least, far - PARKING.gap * Math.floor(n / 2)), lane: n % 2 ? -PARKING.side : PARKING.side };
}

/**
 * One tick of every rival in `list`, in order: each sees the others (and the player, `ctx.player` a
 * carView or null) as cars, their circles among its obstacles; a contact on another rival's body is
 * that rival's (receiveHit). ctx: stepDax's (route, world, dt, racing, hold, finish, targetOffset, feel,
 * tireHeight, ground, boostSpots), people (a list, or people(point): the people round a rival) and
 * obstacles(point) (the street's), done(item) (in at the line), viewer ({ x, z }: the player, whom a reset is never shown to), pace(item)
 * finished (a carView of the player's car once he is in: he races no more, and they still stop behind it),
 * and leadS(item) (the band), cells(item) (readyCells), chase(item) (fieldChase, a big field only). Returns { list, events: [{ key, ...event }], hits: [{ by, on, speed }] }.
 */
export function stepRivals(list0, ctx) {
  const list = list0.map((it) => ({ ...it }));
  const events = [], hits = [];
  const views = list.map((it) => viewOf(it, ctx));
  const pack = ctx.pack ?? list.length >= CHASE.cars; // (more than the eight cars of a small field: rival-driver.mjs PACK_DRIVE)
  if (pack) for (const it of list) {
    // (out of a jam or just put back, a car stays so until it is up to speed: solid at once, the next one hit it at 80 mph)
    const v = movedSpeed(it.d, ctx.dt), jammed = (it.slow ?? 0) >= JAM_PASS.seconds || (it.d.grace ?? 0) > 0;
    it.slow = !ctx.racing ? 0 : v < JAM_PASS.speed ? (it.slow ?? 0) + ctx.dt : jammed && v < JAM_PASS.away ? Math.max(JAM_PASS.seconds, it.slow ?? 0) : 0;
  }
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it.out || it.loose) continue; // (a loose car, loose-cars.mjs: the others see it and steer round it)
    const cars = [];
    if (ctx.player ?? ctx.finished) cars.push(ctx.player ?? ctx.finished);
    const far = pack && farOff(it.d.car, ctx.viewer), here = { x: it.d.car.x, z: it.d.car.z };
    // (what stands round it may be `old` ticks old: ctx.obstacles(point, old), ctx.people(point, old))
    const old = far ? OLD.far : pack && ctx.viewer && Math.hypot(here.x - ctx.viewer.x, here.z - ctx.viewer.z) > SMOOTH.off ? OLD.near : 0;
    const obstacles = [...(ctx.obstacles?.(here, old) ?? [])];
    for (let j = 0; j < list.length; j++) {
      if (j === i || list[j].out || (pack && passThrough(it, list[j], ctx.viewer))) continue;
      cars.push(views[j]);
      const o = list[j].d.car;
      // (a wreck and a car that runs into it trade momentum in the wreck physics: rockets/index.js)
      if (!list[j].loose && Math.abs(o.x - it.d.car.x) < 14 && Math.abs(o.z - it.d.car.z) < 14) obstacles.push(...daxCircles(list[j].d, list[j].key));
    }
    const people = typeof ctx.people === 'function' ? ctx.people(here, old) : ctx.people ?? [];
    // (a car in at the line races no more: it rolls on to its own place past it, the first one furthest; in the small phone race, `lanes`, it stops round the player)
    if (pack && !ctx.lanes && !it.d.park && ctx.done?.(it) && ctx.finish !== undefined) it.d = { ...it.d, park: parkingPlace(ctx.route, ctx.finish, list.filter((o) => o.d.park).length) };
    const r = stepDax(it.d, { ...ctx, ...(far ? FLAT : pack && smooth(views[i], it.d.car, ctx) ? NO_CURB : null), racing: ctx.racing && !ctx.done?.(it), cars, player: undefined, you: ctx.player ?? null, obstacles, people, pace: ctx.pace?.(it) ?? 1, pack, look: pack ? lookOf(it.d.car, ctx.viewer) : 1, chase: pack ? ctx.chase?.(it) ?? 0 : 0, attack: ctx.attack?.(it) ?? null, leadS: ctx.leadS?.(it) ?? 0, cells: ctx.cells?.(it) ?? [] });
    it.d = r.dax;
    views[i] = viewOf(it, ctx);
    for (const e of r.events) events.push({ key: it.key, ...e });
    for (const k of r.contacts ?? []) {
      const j = list.findIndex((o) => o.key === k.key);
      if (j < 0 || j === i || list[j].loose) continue;
      // (a rival into a rival pushes and turns it; only the player's car spins a rival out)
      const got = receiveHit(list[j].d, k, { spin: false });
      list[j].d = got.dax;
      if (k.speed >= 2) hits.push({ by: it.key, on: list[j].key, speed: k.speed, spun: got.spun });
    }
  }
  unjam(list, ctx.dt);
  if (pack) untangle(list, views, ctx);
  return { list, events, hits };
}

/**
 * A rival of a big field more than `FAR` m from the player drives on plain pavement: no curb or bump under each wheel, the
 * dearest part of a car's body.
 */
export const FAR = 100;
const farOff = (c, viewer) => Boolean(viewer) && Math.hypot(c.x - viewer.x, c.z - viewer.z) > FAR;
/** So does one over `off` m from the player with its wheels well inside the carriageway (`inside` m from its edge): no curb is near them. */
export const SMOOTH = Object.freeze({ off: 25, inside: 2.2 });
const smooth = (view, c, ctx) => Boolean(ctx.viewer) && Math.abs(view.d) < ctx.route.street(view.s).width / 2 - SMOOTH.inside && Math.hypot(c.x - ctx.viewer.x, c.z - ctx.viewer.z) > SMOOTH.off;
/** How old (ticks) the street round a rival may be: over FAR m from the player, and over SMOOTH.off m. */
export const OLD = Object.freeze({ far: 6, near: 3 });
const NO_CURB = Object.freeze({ tireHeight: () => 0 });
const FLAT = Object.freeze({ feel: null, tireHeight: () => 0 });
/** In a big field a driver looks for a new way every `near` ticks within `view` m of the player, and every `far` ticks beyond it. */
export const LOOK = Object.freeze({ near: 3, far: 7, view: 90 });
const lookOf = (c, viewer) => (viewer && Math.hypot(c.x - viewer.x, c.z - viewer.z) < LOOK.view ? LOOK.near : LOOK.far);

/**
 * A corner that 24 cars reach together can lock solid. Out of the player's sight, a car that has stood `seconds` s and the
 * others are nothing to each other until it is under way (`away` m/s), so the jam drains; so are two that would otherwise appear one
 * inside the other (`inside` m between their middles). Within `view` m of the player every car is solid to every other.
 */
export const JAM_PASS = Object.freeze({ speed: 3, seconds: 1, away: 30, view: 80, inside: 1.6 });
function passThrough(a, b, viewer) {
  if (a.loose || b.loose || !viewer) return false;
  const p = a.d.car, q = b.d.car;
  if (Math.abs(p.x - q.x) > 60 || Math.abs(p.z - q.z) > 60) return false;
  if (Math.hypot(p.x - q.x, p.z - q.z) < JAM_PASS.inside) return true;
  if ((a.slow ?? 0) < JAM_PASS.seconds && (b.slow ?? 0) < JAM_PASS.seconds) return false;
  return [p, q].every((c) => Math.hypot(c.x - viewer.x, c.z - viewer.z) > JAM_PASS.view);
}

/**
 * Two rivals one inside the other are nothing to each other (passThrough), and they drove on so for up to 11 s, or parked so
 * (2026-12-24, race robots). They ease apart across the street, `rate` m/s each, until each is solid to the other again; one at
 * the edge of the street stays and the other goes twice as fast.
 */
export const UNTANGLE = Object.freeze({ apart: 2.1, along: 3.6, rate: 1.5, edge: 1.2 });
function untangle(list, views, { route, dt }) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], p = views[i], q = views[j];
    if (a.out || b.out || a.loose || b.loose || Math.abs(p.s - q.s) > UNTANGLE.along || Math.abs(p.d - q.d) > UNTANGLE.apart) continue;
    if (Math.hypot(p.x - q.x, p.z - q.z) >= JAM_PASS.inside) continue;
    const side = p.d === q.d ? 1 : Math.sign(p.d - q.d), room = route.street(p.s).width / 2 - UNTANGLE.edge;
    const freeA = side * p.d < room, freeB = -side * q.d < room, step = UNTANGLE.rate * dt, { heading } = route.at(p.s);
    const move = (it, by) => { const c = it.d.car; it.d = { ...it.d, car: { ...c, x: c.x + Math.cos(heading) * by, z: c.z + Math.sin(heading) * by } }; };
    if (freeA) move(a, side * step * (freeB ? 1 : 2));
    if (freeB) move(b, -side * step * (freeA ? 1 : 2));
  }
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
 * null), out }]. Crossed cars first by their tick, then the rest by their counted metre, then those out of the race. Returns the keys in order.
 */
export function standings(cars) {
  return [...cars].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || Number(a.out ?? false) - Number(b.out ?? false) || b.best - a.best).map((c) => c.key);
}

/**
 * The field's pace since the race moves (moves.mjs): the player earns a little more boost with them, so the
 * rivals drive this much faster and a race stays as hard as it was (field-table.mjs, docs/race-moves.md).
 */
export const FIELD_PACE = .965;

/** The chase of a big field: none at `from` s behind the player, all of it at `full` s; it ends `last` m before the line. */
export const CHASE = Object.freeze({ from: .5, full: 4, last: 250, cars: 8 });
/**
 * How hard a rival chases (0 to 1): the further behind the player, the harder, so a race of 24 cars stays a fight in the
 * player's mirror and not a procession. `leadM`: its counted lead over the player (m), `speed` (m/s), `left`: metres to the line.
 */
export function fieldChase(leadM, speed, left) {
  if (left < CHASE.last) return 0;
  const behind = -leadM / Math.max(12, speed);
  return Math.max(0, Math.min(1, (behind - CHASE.from) / (CHASE.full - CHASE.from)));
}

/**
 * The opening race's field. A person's first race has every kind of driver in it, so the field is spread: the fastest rival
 * drives level with the player, the slowest keeps `behind` s after him, and none drops below its own `floor` (a share of its pace:
 * the fastest first). The player's mean speed since Go closes the spread again, from `mean[0]` to `mean[1]` m/s: a fast driver
 * has the whole field against him as in any race, an average one is in the fight for the top three, and a slow one still has cars
 * behind him (sticky/novice-race.mjs measures them).
 */
export const FIRST_FIELD = Object.freeze({ behind: 12, floor: Object.freeze([.42, .2]), gain: .2, near: 1.05, most: 1.1, mean: Object.freeze([34, 41]), chase: .35, clear: Object.freeze([-1, .8, 1.8]) });
/** 0 to 1: how much of the spread the player's mean speed (m/s) has closed. */
export const firstFieldClosed = (mean, [from, to] = FIRST_FIELD.mean) => Math.max(0, Math.min(1, (mean - from) / (to - from)));
/** A rival's own top speed on the opening course (m/s): the scale of its pace. */
const RIVAL_TOP = DAX_DRIVE.top * FIELD_PACE;
export function firstFieldPace(rank, leadS, mean = 0, means = FIRST_FIELD.mean) {
  const F = FIRST_FIELD, floor = F.floor[0] + (F.floor[1] - F.floor[0]) * rank, spread = -F.behind * rank * (1 - firstFieldClosed(mean, means));
  // Where he would settle at the player's mean speed (s ahead of him). Nobody settles just in front of the player, where he would
  // block the road (a beginner on a phone sat behind one for most of a race, 2026-12-24): he waits well ahead or drops in behind.
  const settles = spread + (F.near - mean / RIVAL_TOP) / F.gain, [back, middle, front] = F.clear;
  const want = spread + (settles > back && settles < front ? (settles < middle ? back : front) - settles : 0);
  return Math.min(F.most, Math.max(floor, F.near - F.gain * (leadS - want)));
}
/**
 * The spread of every other race. An average driver ended 13th to 17th of 24, behind nearly every car still in the race, and stood
 * at half the course when the first was in (bot races, 2026-12-24). So the first five (`first`, a share of the ranks) race as they
 * always did, and the cars after them spread out over the road between the leader and the player: the one at `level` keeps level with
 * him, the last at `last` of his way. Each drives the share of its pace
 * that holds it there, less by `gain` for its way ahead of that place, and never under `least`.
 * A driver who has covered `share[1]` of the leader's way or more has the whole field against him, one under `share[0]` all of the
 * spread (`free` m behind do not count: a fast driver in the middle of the grid is that far back after Go). It waits until the leader has gone `after` m, so every car leaves the grid at full pace.
 */
export const SPREAD = Object.freeze({ first: 4 / 22, level: .4, last: .65, keeps: 1, gain: 4, least: .4, share: Object.freeze([.88, .95]), free: 200, after: 250 });
/** The spread for a player `gone` m from the start and the leading car at `leader` m: { on (0 to 1), share (his of the leader's way), leader }. */
export function spreadOn(gone, leader) {
  if (!(leader > SPREAD.after)) return { on: 0, share: 1, leader };
  const share = Math.max(0, gone / leader), on = Math.max(0, Math.min(1, (SPREAD.share[1] - (gone + SPREAD.free) / leader) / (SPREAD.share[1] - SPREAD.share[0])));
  return { on: on * Math.min(1, (leader - SPREAD.after) / SPREAD.after), share, leader };
}
/** The leading rival's metres from the start of `course`. */
export const leaderGone = (course, list) => list.reduce((m, it) => Math.max(m, it.d.progress.best - course.start), 0);
/** A rival's share of its pace in the spread: its `tier` (0 the fastest to 1) and the metres it has `gone`. */
export function tierPace(tier, gone, { on, share, leader }) {
  const S = SPREAD, u = (tier - S.first) / (1 - S.first);
  // (Dax is in no rank and has no tier: he races as he always did. His pace became NaN here, then his car, and 3 s after
  // his next rocket every car near it with the player's: the game stopped in 2 of 6 bot races, 2026-12-24)
  if (!(u > 0) || on <= 0) return 1;
  const place = u < S.level ? 1 + (share - 1) * u / S.level : share * (1 - (1 - S.last) * (u - S.level) / (1 - S.level));
  // (`keeps`: the share of his pace that holds him at that place)
  const pace = Math.max(S.least, Math.min(1, place * S.keeps - S.gain * (gone / leader - place)));
  return 1 - on * (1 - pace);
}
/**
 * How a rival drives now on `course`: { pace, chase }. `leadM` its counted lead over the player (m), `speed` its own (m/s), `left`
 * metres to the line, `mean` the player's mean speed since Go (m/s), `base` a test's share of the pace,
 * `spread` spreadOn(), `honest` a trainer race (no waiting cars).
 */
export function rivalDrive(course, it, { leadM, speed, left, mean = 0, base = 1, spread = null, honest = false }) {
  const leadS = leadM / Math.max(8, speed), pace = base * FIELD_PACE * (course.pace ?? 1), first = it.rank !== undefined;
  // `honest`: a rider on a trainer races by watts (trainer/race-pace.mjs). Nobody slows down to wait for him or to stand in the
  // spread: a car he is faster than he passes, and a car faster than him passes him (owner, 2026-12-29: "the car shouldn't just
  // slow to a halt if they're racing it. It should pass me"). Only the gentle band (rival-rail.mjs) and the chase stay.
  if (honest) return { pace: bandPace(pace, leadS, left), chase: fieldChase(leadM, speed, left) };
  if (!first && spread?.on > 0) {
    const slow = tierPace(it.tier, it.d.progress.best - course.start, spread);
    return { pace: bandPace(pace, leadS, left) * slow, chase: fieldChase(leadM, speed, left) * (slow < 1 ? 1 - spread.on : 1) };
  }
  const means = course.firstMean ?? FIRST_FIELD.mean; // (a hill course is slower: sticky/opening-starts.mjs)
  const chases = !first || it.rank <= FIRST_FIELD.chase + firstFieldClosed(mean, means);
  const band = bandPace(pace, leadS, left), closed = first ? firstFieldClosed(mean, means) : 1;
  return { pace: first ? pace * firstFieldPace(it.rank, leadS, mean, means) * (1 - closed) + band * closed : band, chase: chases ? fieldChase(leadM, speed, left) : 0 };
}

/** The purse by finishing position, cents (race plan 2.7 keeps the $1,000 stake against Dax on top of it). */
export const PURSE = Object.freeze([50000, 25000, 10000, 5000, 0, 0, 0, 0]);
export const purseFor = (position) => PURSE[position - 1] ?? 0;
/**
 * A race cut to fewer cars for a computer that cannot carry the full field (field-trial.mjs, fieldSizeFor) pays as if
 * the field were full: the player's place among `cars` stretched over `full`, so 2nd of 10 pays as 4th of 24. The
 * winner stays first. The place shown is the true one; only the money goes by this.
 */
export function fullFieldPlace(position, cars, full = FIELD_SIZE.full) {
  if (!(cars > 1) || cars >= full || position <= 1) return position;
  return 1 + Math.round((position - 1) * (full - 1) / (cars - 1));
}
