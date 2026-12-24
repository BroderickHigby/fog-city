// The race of the small phone game: the player and a few rivals from the Ferry Building to Marina Boulevard.
// It drives the full game's own cars and rivals (waterfront/race), so a car feels the same here, but nothing of the
// city runs beside them: no traffic, no people, no pickups, no money. Pure: no three.js, no DOM, no clock.
//
//   const race = createPhoneRace(readPhoneRace(files), { seed: 1 });
//   race.start(); race.step({ throttle, brake, steer, drift, boost });   // 60 times a second
import { makeCar } from '../../src/sim/car.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { drivingPose } from '../driving-pose.mjs';
import { collisionJolt } from '../contact-effects/jolt.mjs';
import { CURB_BASE_LIFT } from '../curbs.mjs';
import { courseBoostSpots, windowedRoute } from '../race/courses.mjs';
import { createHelp, createProgress, advanceProgress, crossed, rejoinProgress, respawnPose, respawnSpeed, RESPAWN, stepHelp, upright } from '../race/course.mjs';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { createRaceCar, settleRaceCar, stepRaceCar } from '../race/race-car.mjs';
import { BOOST, firing, gainBoost, inSlipstream, pipsReady } from '../race/boost.mjs';
import { RACE_TUNES } from '../race/tune.mjs';
import { createField, carView, fieldOf, gridOrder, gridSlots, standings, stepRivals, FIELD_PACE } from '../race/field.mjs';
import { daxCircles, daxPoseAt, receiveHit } from '../race/rival-driver.mjs';
import { raceAutopilot } from '../race/autopilot.mjs';
import { easyLine } from './easy-line.mjs';
import { besideRows, createRails, railedWorld } from './rails.mjs';

export const HZ = 60, DT = 1 / HZ;
export const RULES = Object.freeze({
  cars: 6,          // the player and five rivals
  most: 16,         // and never more (a test may ask for them: ?cars=12)
  count: 3,         // seconds of 3, 2, 1
  pace: .955,       // the rivals' pace against the full game's opening race: a new player can win
  // The rubber band (paceOf): the seconds each rival wants to be in front of the player, first to last, and how hard he
  // keeps to it. All of them fall back by `slide` seconds from the start to the line, so a steady driver moves up.
  band: Object.freeze({ want: Object.freeze([2.2, 1.1, .2, -.8, -1.8]), slide: 1, per: .4, least: .35, most: 1.03, end: 120, endLeast: .8 }),
  // A rival behind the player drives harder and earns boosts (chaseOf): nothing more at `from` seconds behind, all he has at
  // `full` (`pace`: his share more in the bends). So a driver who takes every boost is not alone on the street. In the last
  // metres nobody gets help.
  chase: Object.freeze({ from: .2, full: 1.2, last: 700, pace: .05 }),
  // And a rival who wants to be in front of the player, but is not far enough: he drives harder too, up to `push` of all he
  // has. At more than this usual share (after wins, results.mjs) they want to be that many seconds farther in front, over 1 all
  // of them can more than usual, and at `last / push` nobody stops fighting before the line.
  push: .4,
  // A big field (from `from` cars): three columns on the three lanes, the player in the last row. He comes forward through it,
  // past one car after the other: the last of them at part `last` of the race, the first at `first` (leadAt); whom he has
  // passed falls back, up to `behind` seconds. Measured with five test drivers, three races each, 12 cars: a very good
  // one ends 1st or 2nd, a good one 1st to 3rd, an average one 4th to 7th, a weak one and a learner 6th to 12th.
  field: Object.freeze({
    from: 9, lanes: Object.freeze([-5.13, -1.7, 1.73]), apart: 7.5, front: 4,
    last: .02, first: .9, scale: 6, behind: 5,
    // How hard each keeps to his place: from `least` (the last of them) or `floor` (the first) of his pace, so that nobody
    // waits long at the front for a slow driver, up to `most`; at `full` seconds short of his place he has all he can.
    per: .5, floor: .86, least: .5, most: 1.06, full: 2.6, pips: 2,
  }),
  pips: 2,          // boosts in hand at Go
  theirs: 1,        // and the rivals'
  refill: 25 / 9,   // boost units a second: one boost every nine seconds, on top of what drifts and slipstreams earn
  edge: 13,         // metres past the carriageway's edge a car may leave it (only what stands along the street is drawn)
  edgeSeconds: 1.1, // so long, then it is put back
  far: 34,          // and at once this far past it
  scrape: .3,       // leaning on the rail costs this share of the speed a second
  // A car that stands with its nose in a barrier turns along the street by itself, `turn` radians a second, below `speed` m/s:
  // with only a thumb to steer and the gas always on, it stood there for six seconds, or was put back again and again.
  // and for `hold` ticks after a touch the steering cannot turn it further into the rail (a thumb that stays on that side).
  nose: Object.freeze({ speed: 8, turn: 2.6, from: .25, ticks: 12, hold: 60 }),
  roll: 1.4,        // seconds a car rolls after a very hard hit; then it comes back on its wheels, still moving, and drives on
});
const PAVED = Object.freeze({ grip: 1, drag: 0, soft: 0, wheelDrag: null, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const HANDS_OFF = Object.freeze({ throttle: 0, brake: 1, steer: 0, drift: false, boost: false });

/**
 * A rival's pace. `lead`: his seconds in front of the player (behind: less than 0); `want`: what he aims at. A slow
 * driver still has cars around him; in the last metres nobody waits any more.
 */
export function paceOf(base, lead, want, left, B = RULES.band) {
  const pace = Math.max(B.least, Math.min(B.most, 1 - B.per * (lead - want)));
  return base * (left < B.end ? Math.max(B.endLeast, pace) : pace);
}

/** The seconds that rival `k` of `n` wants to be in front of the player: more rivals than RULES.band names stand closer, from the same first to the same last. */
export const wantOf = (k, n, W = RULES.band.want) => (n > W.length ? W[0] + (W.at(-1) - W[0]) * k / (n - 1) : W[k % W.length]);

/** The seconds that rival `rank` (0: the first) of `n` wants to be in front of the player when `done` (0 to 1) of the race is over: a big field. */
export const leadAt = (rank, n, done, F = RULES.field) => Math.max(-F.behind, F.scale * (F.first + (F.last - F.first) * rank / Math.max(1, n - 1) - done));

/** The grid of a big field: rows of three on the lanes, the first row in front, behind the start line. */
const lanesGrid = ({ route, start }, n, F = RULES.field) => Array.from({ length: n }, (_, i) => {
  const row = Math.floor(i / F.lanes.length), col = i % F.lanes.length, s = start - F.front - row * F.apart, offset = F.lanes[col], p = route.at(s, offset);
  return { i, row, col, s, offset, x: p.x, z: p.z, heading: p.heading };
});

/** How hard a rival chases, 0 to 1. `lead` as in paceOf. */
export const chaseOf = (lead, left, C = RULES.chase) => (left < C.last ? 0 : Math.max(0, Math.min(1, (-lead - C.from) / (C.full - C.from))));

/**
 * How hard a rival of a small field drives over his pace: 0, up to 1, and up to `push` where that is more. `lead` and `want`
 * as in paceOf: behind the player he comes back, and before he has his place in front of the player he fights for it.
 */
export function fightOf(lead, want, left, push = RULES.push) {
  const to = left + Math.max(0, push - RULES.push) * RULES.chase.last; // (after wins they fight on to the line)
  return Math.max(chaseOf(lead, to), want > 0 ? Math.min(1, push) * chaseOf(lead - want, to) : 0) * Math.max(1, push);
}

/** The course the race modules drive, from route.json. */
export function courseOf({ route, race }) {
  const line = windowedRoute(easyLine(route)), start = race.start.s, finish = race.finish.s;
  return Object.freeze({ id: 'phone', opening: true, name: race.name, route: line, start, finish, gates: Object.freeze([...race.gates]), length: finish - start,
    lapLength: finish - start, closed: false, pace: 1, startPose: line.at(start), boostSpots: courseBoostSpots(line, start, finish) });
}

/** `parked`: the rows of parked cars (looks/parked.json); without them the parking lanes are free. */
export function createPhoneRace(data, { seed = 1, cars = RULES.cars, pace = RULES.pace, push = RULES.push, tune = RACE_TUNES.riptide, parked = [], field: F = RULES.field } = {}) {
  const { curbs } = data, course = courseOf(data), { finish, gates } = course, ground = (x, z) => meshGroundHeight(data.world, x, z), curb = (x, z) => curbs.contact(x, z);
  // (the race drives between its rails; the world of `data`, which the camera looks at, stays without them)
  const rails = createRails(data, course.route, { parked }), world = railedWorld(data.world, rails.buildings), route = besideRows(course.route, parked);
  const entries = fieldOf(cars), big = cars >= F.from, slots = big ? lanesGrid(course, cars, F) : gridSlots(course, cars);
  const aim = (s) => route.lane(s) - (route.street(s).oneway ? 1.8 : 2.4);
  let phase, tick, car, was, springs, wasSprings, rc, you, help, off, rivals, wants, ranks, at, speeds, grace, events, place, round = seed;

  /** Everyone on the grid. */
  function grid(next = round) {
    round = next;
    const order = gridOrder(round, entries.length, big ? cars - 1 : Math.min(data.race.playerSlot, cars - 1)), slot = slots[order.player];
    rivals = createField(course, { seed: round, order, ground, entries, tireHeight: curb, slots });
    for (const it of rivals) it.d.rc = { ...it.d.rc, boost: gainBoost(it.d.rc.boost, (big ? F.pips : RULES.theirs) * BOOST.pip, 'cell') };
    ranks = new Map(rivals.map((it) => [it.key, it.slot]));
    // (another rival leads in every race)
    wants = new Map(rivals.map((it, i) => [it.key, wantOf((i + round) % rivals.length, rivals.length)]));
    car = was = makeCar(slot.x, slot.z, slot.heading, ground(slot.x, slot.z));
    springs = wasSprings = restingSuspension(wheelSupports(car, curb));
    rc = createRaceCar(RULES.pips * BOOST.pip);
    you = createProgress(slot.s); help = createHelp(); off = 0; at = new Map(); speeds = new Float64Array(HZ); grace = -1; events = [];
    phase = 'grid'; tick = 0; place = order.player + 1;
  }
  const speedOf = (c) => Math.hypot(c.speed, c.lateral ?? 0);
  const seconds = () => Math.max(0, tick - RULES.count * HZ) * DT;
  const order = () => standings([{ key: 'player', best: you.best, at: at.get('player') ?? null }, ...rivals.map((it) => ({ key: it.key, best: it.d.progress.best, at: at.get(it.key) ?? null }))]);

  /** The car back on the street, rolling. */
  function putBack(why) {
    const p = respawnPose(route, you), speed = respawnSpeed(speeds[(tick + 1) % HZ]);
    you = rejoinProgress(you, p);
    car = was = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed };
    springs = wasSprings = restingSuspension(wheelSupports(car, curb));
    rc = settleRaceCar(rc); help = createHelp(); off = 0; grace = tick + RESPAWN.graceTicks;
    events.push({ type: 'back', why });
  }

  function stepField(near, racing) {
    const v = speedOf(car), done = (you.best - course.start) / course.length, left = (it) => finish - it.d.progress.best, lead = (it) => it.d.progress.best - you.best;
    // (a big field: how many seconds he is short of his place, and what he does about it)
    const short = (it) => leadAt(ranks.get(it.key), rivals.length, done, F) - lead(it) / Math.max(12, v);
    const keeps = (it) => {
      const least = F.floor + (F.least - F.floor) * ranks.get(it.key) / (rivals.length - 1), pull = Math.max(least, Math.min(F.most, 1 + F.per * short(it)));
      return left(it) < RULES.band.end && lead(it) > 0 ? Math.max(RULES.band.endLeast, pull) : pull; // (in the last metres nobody in front waits)
    };
    const goal = (it) => (wants.get(it.key) ?? 0) + Math.max(0, push - RULES.push) - RULES.band.slide * done; // (the seconds he wants to be in front now)
    const chase = (it) => {
      if (at.has('player')) return 0;
      if (big) return left(it) < RULES.chase.last ? 0 : Math.max(0, Math.min(1, short(it) / F.full));
      return fightOf(lead(it) / Math.max(12, v), goal(it), left(it), push);
    };
    const out = stepRivals(rivals, { pack: true, route, world, dt: DT, racing, hold: !racing, finish, gates, targetOffset: aim, done: (it) => at.has(it.key), viewer: { x: car.x, z: car.z },
      boostSpots: course.boostSpots, feel: () => PAVED, tireHeight: curb, ground, player: at.has('player') ? null : carView('player', car, near), people: [], obstacles: () => [],
      pace: (it) => (big ? pace * FIELD_PACE * keeps(it) : paceOf(pace * FIELD_PACE, lead(it) / Math.max(10, v), goal(it), left(it))) * (1 + RULES.chase.pace * chase(it)), chase, leadS: (it) => lead(it) / Math.max(20, v), cells: () => [] });
    rivals = out.list;
  }

  /** One tick. `controls`: { throttle 0..1 (-1 back), brake 0..1, steer -1..1, drift, boost }. */
  function step(controls) {
    events = [];
    was = car; wasSprings = springs;
    if (phase === 'grid') return;
    tick++;
    if (phase === 'count' && tick >= RULES.count * HZ) { phase = 'race'; events.push({ type: 'go' }); }
    const racing = phase !== 'count', mine = phase === 'race';
    speeds[tick % HZ] = speedOf(car);
    let near = route.nearest(car.x, car.z, you.s);
    if (racing) {
      you = advanceProgress(you, near, gates);
      help = stepHelp(help, { speed: speedOf(car), dist: near.dist, upright: upright(car) }, DT);
      const past = Math.abs(near.d) - route.street(near.s).width / 2;
      off = past > RULES.edge ? off + DT : 0;
      if (mine && (help.auto || off > RULES.edgeSeconds || past > RULES.far)) { putBack(help.auto ? help.offer : 'off'); near = route.nearest(car.x, car.z, you.s); }
    }
    stepField(near, racing);
    // The controls: held on the grid, the player's in the race, a rolling stop past the line.
    let input = phase === 'count' ? HANDS_OFF : mine ? controls : { ...HANDS_OFF, brake: .55, steer: raceAutopilot(route, car, near, { lateral: 12, cruise: 16 }).steer };
    if (mine) {
      let units = RULES.refill * DT;
      for (const it of rivals) { const n = route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s); if (inSlipstream(near, n)) { units += BOOST.gains.slipPerS * DT; break; } }
      rc = { ...rc, boost: gainBoost(rc.boost, units, 'slip') };
    }
    // (a thumb that stays on the rail's side: the nose does not dig into it, the car goes along it)
    if (mine && car.sinceContact < RULES.nose.hold) {
      const into = wrap(car.heading - route.at(near.s + 8).heading);
      if (into * input.steer > 0 && Math.abs(into) > RULES.nose.from) input = { ...input, steer: 0 };
    }
    const stepped = stepRaceCar(rc, tune, input, car, DT);
    rc = stepped.raceCar;
    for (const e of stepped.events) if (e.type === 'fire') events.push({ type: 'boost' });
    const contacts = [], obstacles = [];
    if (tick >= grace) for (const it of rivals) if (Math.abs(it.d.car.x - car.x) < 14 && Math.abs(it.d.car.z - car.z) < 14 && !(it.d.grace > 0)) obstacles.push(...daxCircles(it.d, it.key));
    const before = car, next = stepCarBody({ world, car, input: { throttle: input.throttle, brake: input.brake, steer: input.steer, actions: 0 }, obstacles, contacts, suspension: springs,
      limits: carLimits(car, springs, PAVED.wheels, 0, { manual: true, tune: stepped.tune }), roadFeel: PAVED, tireHeight: curb, dt: DT, player: true });
    car = next.car;
    // (the rail leads a car round every corner: a thumb held to one side, and nothing else, came in 1st or 2nd in 133 to 144 s.
    // A touch in a corner takes a good driver under a second)
    if (mine && car.sinceContact === 0 && !contacts.length) car = { ...car, speed: car.speed * (1 - RULES.scrape * DT) };
    if (mine && car.sinceContact < RULES.nose.ticks && input.throttle > 0 && speedOf(car) < RULES.nose.speed) {
      const away = wrap(route.at(near.s + 8).heading - car.heading);
      if (Math.abs(away) > RULES.nose.from) car = { ...car, heading: car.heading + Math.max(-1, Math.min(1, away)) * RULES.nose.turn * DT };
    }
    springs = collisionJolt(next.suspension, before, next.advanced, contacts, DT);
    // (from 120 mph a rolled car slid for six seconds before it stood up)
    const roll = springs.tumble;
    if (roll && !roll.righting && roll.t > RULES.roll) springs = { ...springs, tumble: { ...roll, settled: true, slow: 0, hop: 0, righting: { from: roll.angle, to: 2 * Math.PI * Math.round(roll.angle / (2 * Math.PI)) } } };
    // (the car counts a hit from 2 m/s on, half a second apart at least; `impactSpeed` keeps the last one's until then)
    if (car.hits > before.hits) events.push({ type: 'hit', speed: car.impactSpeed });
    for (const k of contacts) {
      const i = rivals.findIndex((it) => it.key === k.key);
      if (i >= 0) { rivals[i] = { ...rivals[i], d: receiveHit(rivals[i].d, k).dax }; if (k.speed > 2) events.push({ type: 'hit', speed: k.speed, car: true }); }
    }
    if (!racing) return;
    for (const it of rivals) if (!at.has(it.key) && crossed(it.d.progress, finish, gates)) at.set(it.key, tick);
    if (mine && crossed(you, finish, gates)) { at.set('player', tick); phase = 'done'; events.push({ type: 'finish' }); }
    if (mine || events.length) place = order().indexOf('player') + 1;
  }

  grid();
  return {
    course, entries, ground, curb, lift: CURB_BASE_LIFT,
    /** Where the race barriers stand (rails.mjs). */
    barriers: rails.places,
    grid, step,
    /** 3, 2, 1: the race starts when the count is over. */
    start() { if (phase === 'grid') { phase = 'count'; tick = 0; } },
    /** How fast the rivals drive from now on (RULES.pace is the usual pace; results.mjs changes it after a race). */
    set pace(value) { pace = value; },
    /** How hard they fight for the places in front of the player (RULES.push is the usual share). */
    set push(value) { push = value; },
    /** The same race again, with the rivals in another order. */
    again() { grid(round + 1); phase = 'count'; },
    /** The test driver's controls for this tick (it knows the route and drives well). */
    autopilot(o = {}) {
      const near = route.nearest(car.x, car.z, you.s);
      return raceAutopilot(route, car, near, { lateral: 15, cruise: 56, drift: false, boost: true, pips: pipsReady(rc.boost), firing: firing(rc.boost), drifting: rc.drift.phase === 'drift', ...o });
    },
    get phase() { return phase; },
    get tick() { return tick; },
    get events() { return events; },
    /** What is left of the count: 3, 2, 1, or 0. */
    get count() { return phase === 'count' ? Math.ceil(RULES.count - tick * DT) : 0; },
    get place() { return place; },
    /** How many cars race, the player's with them. */
    get size() { return cars; },
    get seconds() { return at.has('player') ? (at.get('player') - RULES.count * HZ) * DT : seconds(); },
    get progress() { return you; },
    get left() { return Math.max(0, finish - you.best); },
    get boost() { return { units: rc.boost.units, firing: firing(rc.boost), pips: pipsReady(rc.boost) }; },
    get drifting() { return rc.drift.phase === 'drift'; },
    get rivals() { return rivals; },
    get car() { return car; },
    get springs() { return springs; },
    order,
    /** The player's car and its springs between the last two ticks (alpha 0 to 1), for drawing. */
    pose(alpha = 1) { const shown = drivingPose(was, car, wasSprings, springs, alpha); return { pose: shown.car, springs: shown.suspension }; },
    rivalPose: (it, alpha = 1) => ({ pose: daxPoseAt(it.d, alpha), springs: it.d.susp }),
  };
}
