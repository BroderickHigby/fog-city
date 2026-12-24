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
import { besideRows, createRails, railedWorld } from './rails.mjs';

export const HZ = 60, DT = 1 / HZ;
export const RULES = Object.freeze({
  cars: 6,          // the player and five rivals
  count: 3,         // seconds of 3, 2, 1
  pace: .955,       // the rivals' pace against the full game's opening race: a new player can win
  // The rubber band (paceOf): the seconds each rival wants to be in front of the player, first to last, and how hard he
  // keeps to it. All of them fall back by `slide` seconds from the start to the line, so a steady driver moves up.
  band: Object.freeze({ want: Object.freeze([2.2, 1.1, .2, -.8, -1.8]), slide: 1, per: .4, least: .35, most: 1.03, end: 120, endLeast: .8 }),
  // A rival behind the player drives harder and earns boosts (chaseOf): nothing more at `from` seconds behind, all he has at
  // `full` (`pace`: his share more in the bends). So a driver who takes every boost is not alone on the street. In the last
  // metres nobody gets help.
  chase: Object.freeze({ from: .2, full: 1.2, last: 700, pace: .05 }),
  pips: 2,          // boosts in hand at Go
  theirs: 1,        // and the rivals'
  refill: 25 / 9,   // boost units a second: one boost every nine seconds, on top of what drifts and slipstreams earn
  edge: 13,         // metres past the carriageway's edge a car may leave it (only what stands along the street is drawn)
  edgeSeconds: 1.1, // so long, then it is put back
  far: 34,          // and at once this far past it
});
const PAVED = Object.freeze({ grip: 1, drag: 0, soft: 0, wheelDrag: null, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
const HANDS_OFF = Object.freeze({ throttle: 0, brake: 1, steer: 0, drift: false, boost: false });

/**
 * A rival's pace. `lead`: his seconds in front of the player (behind: less than 0); `want`: what he aims at. A slow
 * driver still has cars around him; in the last metres nobody waits any more.
 */
export function paceOf(base, lead, want, left, B = RULES.band) {
  const pace = Math.max(B.least, Math.min(B.most, 1 - B.per * (lead - want)));
  return base * (left < B.end ? Math.max(B.endLeast, pace) : pace);
}

/** How hard a rival chases, 0 to 1. `lead` as in paceOf. */
export const chaseOf = (lead, left, C = RULES.chase) => (left < C.last ? 0 : Math.max(0, Math.min(1, (-lead - C.from) / (C.full - C.from))));

/** The course the race modules drive, from route.json. */
export function courseOf({ route, race }) {
  const line = windowedRoute(route), start = race.start.s, finish = race.finish.s;
  return Object.freeze({ id: 'phone', opening: true, name: race.name, route: line, start, finish, gates: Object.freeze([...race.gates]), length: finish - start,
    lapLength: finish - start, closed: false, pace: 1, startPose: line.at(start), boostSpots: courseBoostSpots(line, start, finish) });
}

/** `parked`: the rows of parked cars (looks/parked.json); without them the parking lanes are free. */
export function createPhoneRace(data, { seed = 1, cars = RULES.cars, pace = RULES.pace, tune = RACE_TUNES.riptide, parked = [] } = {}) {
  const { curbs } = data, course = courseOf(data), { finish, gates } = course, ground = (x, z) => meshGroundHeight(data.world, x, z), curb = (x, z) => curbs.contact(x, z);
  // (the race drives between its rails; the world of `data`, which the camera looks at, stays without them)
  const rails = createRails(data, course.route, { parked }), world = railedWorld(data.world, rails.buildings), route = besideRows(course.route, parked);
  const entries = fieldOf(cars), slots = gridSlots(course, cars);
  const aim = (s) => route.lane(s) - (route.street(s).oneway ? 1.8 : 2.4);
  let phase, tick, car, was, springs, wasSprings, rc, you, help, off, rivals, wants, at, speeds, grace, events, place, round = seed;

  /** Everyone on the grid. */
  function grid(next = round) {
    round = next;
    const order = gridOrder(round, entries.length, Math.min(data.race.playerSlot, cars - 1)), slot = slots[order.player];
    rivals = createField(course, { seed: round, order, ground, entries, tireHeight: curb });
    for (const it of rivals) it.d.rc = { ...it.d.rc, boost: gainBoost(it.d.rc.boost, RULES.theirs * BOOST.pip, 'cell') };
    // (another rival leads in every race)
    wants = new Map(rivals.map((it, i) => [it.key, RULES.band.want[(i + round) % rivals.length % RULES.band.want.length]]));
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
    const chase = (it) => (at.has('player') ? 0 : chaseOf(lead(it) / Math.max(12, v), left(it)));
    const out = stepRivals(rivals, { pack: true, route, world, dt: DT, racing, hold: !racing, finish, gates, targetOffset: aim, done: (it) => at.has(it.key), viewer: { x: car.x, z: car.z },
      boostSpots: course.boostSpots, feel: () => PAVED, tireHeight: curb, ground, player: at.has('player') ? null : carView('player', car, near), people: [], obstacles: () => [],
      pace: (it) => paceOf(pace * FIELD_PACE, lead(it) / Math.max(10, v), (wants.get(it.key) ?? 0) - RULES.band.slide * done, left(it)) * (1 + RULES.chase.pace * chase(it)), chase, leadS: (it) => lead(it) / Math.max(20, v), cells: () => [] });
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
    const stepped = stepRaceCar(rc, tune, input, car, DT);
    rc = stepped.raceCar;
    for (const e of stepped.events) if (e.type === 'fire') events.push({ type: 'boost' });
    const contacts = [], obstacles = [];
    if (tick >= grace) for (const it of rivals) if (Math.abs(it.d.car.x - car.x) < 14 && Math.abs(it.d.car.z - car.z) < 14 && !(it.d.grace > 0)) obstacles.push(...daxCircles(it.d, it.key));
    const before = car, next = stepCarBody({ world, car, input: { throttle: input.throttle, brake: input.brake, steer: input.steer, actions: 0 }, obstacles, contacts, suspension: springs,
      limits: carLimits(car, springs, PAVED.wheels, 0, { manual: true, tune: stepped.tune }), roadFeel: PAVED, tireHeight: curb, dt: DT, player: true });
    car = next.car;
    springs = collisionJolt(next.suspension, before, next.advanced, contacts, DT);
    if (car.sinceContact === 0 && (before.sinceContact ?? 99) > 10 && (car.impactSpeed ?? 0) > 2) events.push({ type: 'hit', speed: car.impactSpeed });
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
