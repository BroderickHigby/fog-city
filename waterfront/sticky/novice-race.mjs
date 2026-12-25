// S0: the first race's tune check. A whole race of the field with no browser, as race/field-race.mjs
// runs it, but the player's car is driven by a new player: no boost, no drift, a cautious top speed
// and cautious corners, and a slow reaction off the line. Allow the novice to finish the
// course even after the faster field has crossed the line.
// Pure apart from the city it is handed. Run: node waterfront/sticky/novice-race.mjs [races=6]
import { createProgress, advanceProgress, crossed, respawnPose, rejoinProgress, respawnSpeed, RESPAWN, createHelp, stepHelp, upright } from '../race/course.mjs';
import { receiveHit, daxCircles, daxGain, readyCells, seedOf } from '../race/rival-driver.mjs';
import { createField, gridSlots, orderFor, stepRivals, standings, carView, fieldOf, rivalDrive, spreadOn, leaderGone } from '../race/field.mjs';
import { raceAutopilot } from '../race/autopilot.mjs';
import { PLAYER_TUNES } from '../race/tune.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar } from '../race/race-car.mjs';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { BOOST, gainBoost, inSlipstream } from '../race/boost.mjs';
import { createPickups, stepPickups } from '../race/pickups.mjs';
import { CAR, makeCar } from '../../src/sim/car.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';

const ROAD = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
const HZ = 60;
/** The new player: top speed (m/s), the share of grip it corners at, and its reaction to Go (s). */
export const NOVICE = Object.freeze({ cruise: 36, grip: .6, brake: 6, react: .8 });
/** An average and a slow first drive, as long as the playthrough bots need in the full game (2026-12-24: about 3:15 and 3:55). */
export const AVERAGE = Object.freeze({ cruise: 28, grip: .55, brake: 6, react: .8 });
export const SLOW = Object.freeze({ cruise: 22, grip: .5, brake: 5, react: 1.2 });
/** As slow as the novice iPhone bot in the full game (2026-12-24: 4:33). */
export const VERY_SLOW = Object.freeze({ cruise: 18.6, grip: .45, brake: 5, react: 1.5 });

/** One race on `course` with the novice at the wheel. Returns { player (its place), order, seconds, hits }. */
export function runNoviceRace({ world, course, cells, ground = () => 0, seed = 1, seconds = 300, after = 60, driver = NOVICE, entries = fieldOf() }) {
  const dt = 1 / HZ, route = course.route, finish = course.finish, gates = course.gates;
  const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? 1.8 : 2.4);
  const tireHeight = () => 0;
  const order = orderFor(course, seed, entries.length), slots = gridSlots(course, entries.length + 1);
  let rivals = createField(course, { seed, order, ground, entries });
  const ps = slots[order.player];
  let car = makeCar(ps.x, ps.z, ps.heading, ground(ps.x, ps.z));
  let susp = restingSuspension(wheelSupports(car, tireHeight));
  let rc = createRaceCar(0), you = { ...createProgress(ps.s) }, help = createHelp(), pickups = createPickups(cells);
  const tune = { ...PLAYER_TUNES.taxi, boostCeiling: PLAYER_TUNES.taxi.boostCeiling ?? BOOST.ceiling.taxi };
  const speeds = new Float64Array(HZ), at = new Map();
  let first = null, graceUntil = -1;
  let held = 0; // (s with a rival close ahead in the player's own way)
  const hits = []; // (each hard touch with a rival: { t, speed })
  for (let tick = 0; tick < seconds * HZ; tick++) {
    const t = tick * dt;
    speeds[tick % HZ] = Math.hypot(car.speed, car.lateral ?? 0);
    const near = route.nearest(car.x, car.z, you.s);
    you = advanceProgress(you, near, gates);
    help = stepHelp(help, { speed: Math.hypot(car.speed, car.lateral ?? 0), dist: near.dist, upright: upright(car) }, dt);
    const youIn = at.has('player');
    const spread = spreadOn(you.best - course.start, leaderGone(course, rivals));
    const drive = (it) => rivalDrive(course, it, { leadM: it.d.progress.best - you.best, speed: Math.hypot(it.d.car.speed, it.d.car.lateral ?? 0), left: finish - it.d.progress.best, mean: (you.best - course.start) / Math.max(1, t), spread });
    const r = stepRivals(rivals, { route, world, dt, racing: true, finish, gates, people: [], targetOffset, ground, tireHeight, boostSpots: course.boostSpots ?? [],
      done: (it) => at.has(it.key), viewer: { x: car.x, z: car.z }, player: youIn ? null : carView('player', car, near), finished: youIn ? carView('player', car, near) : null,
      pace: (it) => drive(it).pace,
      chase: (it) => (youIn ? 0 : drive(it).chase),
      leadS: (it) => (it.d.progress.best - you.best) / 20, cells: (it) => readyCells(cells, pickups, tick, it.d.progress.s) });
    rivals = r.list;
    const pk = stepPickups(pickups, [{ who: 'player', x: car.x, z: car.z }, ...rivals.map((it) => ({ who: it.key, x: it.d.car.x, z: it.d.car.z }))], tick);
    pickups = pk.pickups;
    for (const c of pk.taken) {
      if (c.who === 'player') rc = { ...rc, boost: gainBoost(rc.boost, c.units, 'cell') };
      else { const i = rivals.findIndex((it) => it.key === c.who); rivals[i] = { ...rivals[i], d: daxGain(rivals[i].d, c.units, c.type) }; }
    }
    let blocked = false;
    for (const it of rivals) {
      const n = route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s), ahead = n.s - near.s;
      if (ahead > 2 * CAR.halfLength - .5 && ahead < 25 && Math.abs(n.d - near.d) < 2 * CAR.halfWidth + .3) blocked = true;
    }
    if (blocked && !youIn) held += dt;
    for (const it of rivals) {
      const n = route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s);
      if (inSlipstream({ s: near.s, d: near.d }, { s: n.s, d: n.d })) { rc = { ...rc, boost: gainBoost(rc.boost, BOOST.gains.slipPerS * dt, 'slip') }; break; }
    }
    if (help.offer && !youIn) {
      const p = respawnPose(route, you);
      you = rejoinProgress(you, p);
      car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: respawnSpeed(speeds[(tick + 1) % HZ]) };
      susp = restingSuspension(wheelSupports(car, tireHeight));
      rc = settleRaceCar(rc); help = createHelp(); graceUntil = tick + RESPAWN.graceTicks;
    }
    const pos = route.nearest(car.x, car.z, you.s);
    const late = t < driver.react;
    const auto = youIn || late ? { throttle: 0, steer: 0, brake: youIn ? .6 : 0 }
      : raceAutopilot(route, car, pos, { lateral: 17, cruise: driver.cruise, drift: false, boost: false, grip: driver.grip, brakePlan: driver.brake });
    const stepped = stepRaceCar(rc, tune, { drift: false, boost: false, steer: auto.steer, throttle: auto.throttle, brake: auto.brake }, car, dt);
    rc = stepped.raceCar;
    const contacts = [], obstacles = [];
    if (tick >= graceUntil) for (const it of rivals) if (Math.abs(it.d.car.x - car.x) < 14 && Math.abs(it.d.car.z - car.z) < 14 && it.d.grace <= 0) obstacles.push(...daxCircles(it.d, it.key));
    const next = stepCarBody({ world, car, input: { throttle: auto.throttle, steer: auto.steer, brake: auto.brake, actions: 0 }, obstacles, contacts, suspension: susp,
      limits: carLimits(car, susp, ROAD.wheels, 0, { manual: true, tune: stepped.tune }), roadFeel: ROAD, tireHeight, dt });
    car = next.car; susp = next.suspension;
    for (const k of contacts) {
      const i = rivals.findIndex((it) => it.key === k.key);
      if (i >= 0) rivals[i] = { ...rivals[i], d: receiveHit(rivals[i].d, k).dax };
      if (k.speed >= 2 && t - (hits.at(-1)?.t ?? -1) > .5) hits.push({ t: +t.toFixed(1), speed: +k.speed.toFixed(1) });
    }
    if (!youIn && crossed(you, finish, gates)) at.set('player', t);
    for (const it of rivals) if (!at.has(it.key) && crossed(it.d.progress, finish, gates)) at.set(it.key, t);
    if (first === null && at.size) first = t;
    if (at.size === rivals.length + 1 || (first !== null && t - first > after)) break;
  }
  const cars = [{ key: 'player', best: you.best, at: at.get('player') ?? null }, ...rivals.map((it) => ({ key: it.key, best: it.d.progress.best, at: at.get(it.key) ?? null }))];
  const keys = standings(cars), byKey = new Map(cars.map((c) => [c.key, c]));
  return { seed, hits, held: +held.toFixed(1), player: keys.indexOf('player') + 1, seconds: byKey.get('player').at === null ? null : +byKey.get('player').at.toFixed(1),
    order: keys.map((k) => ({ key: k, at: byKey.get(k).at === null ? null : +byKey.get(k).at.toFixed(1) })) };
}

/** Races 1..n of the opening course (seeds 'opening:1'..), on the city the race specs load. */
export async function noviceTable(n = 6, courseId = 'opening', driver = NOVICE) {
  const { loadRaceCity } = await import('../race/field-table.mjs');
  const city = await loadRaceCity();
  const course = city.courses.find((c) => c.id === courseId);
  return Array.from({ length: n }, (_, i) => runNoviceRace({ world: city.world, course, cells: city.cellsOf.get(course.id), ground: city.ground, seed: seedOf('opening:' + (i + 1)), driver }));
}

if (import.meta.url === new URL(process.argv[1] ?? '', 'file://').href) {
  const rows = await noviceTable(Number(process.argv[2] ?? 6), process.argv[3] ?? 'opening');
  for (const r of rows) console.log(JSON.stringify(r));
}
