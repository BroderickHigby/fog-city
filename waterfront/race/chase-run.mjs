// Race Dax M6: a whole Presidio chase with no browser, as duel.mjs runs leg 1. The player's race taxi
// is driven by the race test driver (autopilot.mjs) at a chosen cruise and Dax by his driver
// (rival-driver.mjs) with the chase pace band (chase.mjs); the chase rule (chase.mjs stepChase) decides.
// The road is flat pavement under every wheel (as the specs step it). Pure: no clock, no Math.random.
import { COURSE, createProgress, advanceProgress } from './course.mjs';
import { createDax, stepDax, receiveHit, daxCircles } from './rival-driver.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { PLAYER_DRIVE, PLAYER_TUNES } from './tune.mjs';
import { createRaceCar, stepRaceCar } from './race-car.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { BOOST, pipsReady, firing } from './boost.mjs';
import { CHASE, createChase, stepChase, chasePace, hunterPace } from './chase.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';

const ROAD = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
const HZ = 60;

/**
 * ctx: { world, course (chase-course.mjs buildChaseCourse), won (the player won the race: he hunts),
 * cruise (the test driver's top, m/s), seed, ground, seconds, onTick }. Returns the outcome and a trace.
 */
export function runChase({ world, course, won, cruise = 60, seed = 1, ground = () => 0, seconds = 140, onTick = null }) {
  const dt = 1 / HZ, route = course.route, tireHeight = () => 0;
  const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? COURSE.slot : 2.4);
  let chase = createChase({ won, startS: course.startS, endS: course.endS });
  const runnerS = course.startS + CHASE.startGap, hunterS = course.startS + 4;
  const dS = won ? runnerS : hunterS, pS = won ? hunterS : runnerS;
  let dax = createDax(route, { s: dS, offset: targetOffset(dS), seed, ground });
  const p0 = route.at(pS, targetOffset(pS));
  let car = makeCar(p0.x, p0.z, p0.heading, ground(p0.x, p0.z));
  let susp = restingSuspension(wheelSupports(car, tireHeight)), rc = createRaceCar(0), you = createProgress(pS);
  const tune = { ...PLAYER_TUNES.taxi, boostCeiling: PLAYER_TUNES.taxi.boostCeiling ?? BOOST.ceiling.taxi };
  const events = [], trace = [];
  let tick = 0;
  for (; tick < seconds * HZ && chase.phase !== 'over'; tick++) {
    const t = tick * dt, on = chase.phase === 'on';
    const near = route.nearest(car.x, car.z, you.s);
    you = advanceProgress(you, near, []);
    const dn = route.nearest(dax.car.x, dax.car.z, dax.progress.s);
    const gap = won ? dn.s - near.s : near.s - dn.s;
    const done = chase.phase === 'done';
    const r = stepDax(dax, { route, world, dt, racing: on, hold: chase.phase === 'staged', pace: won ? chasePace(chase, gap) : hunterPace(gap), finish: course.endS + 60, leadS: gap / 20, gates: [],
      player: on ? { s: near.s, d: near.d, speed: car.speed, lateral: car.lateral ?? 0, heading: car.heading, x: car.x, z: car.z } : null,
      people: [], targetOffset, cells: [], obstacles: [], ground, tireHeight, viewer: { x: car.x, z: car.z } });
    dax = r.dax;
    for (const e of r.events) if (['reset', 'missed-turn', 'reverse'].includes(e.type)) events.push({ type: e.type, t: +t.toFixed(2), s: Math.round(dn.s) });
    const auto = !on || done ? { throttle: 0, steer: 0, brake: 1, drift: false, boost: false }
      : raceAutopilot(route, car, near, { ...PLAYER_DRIVE, cruise, drift: true, boost: true, pips: pipsReady(rc.boost), firing: firing(rc.boost), drifting: rc.drift.phase === 'drift' });
    const stepped = stepRaceCar(rc, tune, { drift: Boolean(auto.drift), boost: Boolean(auto.boost), steer: auto.steer, throttle: auto.throttle, brake: auto.brake }, car, dt);
    rc = stepped.raceCar;
    const contacts = [];
    const next = stepCarBody({ world, car, input: { throttle: auto.throttle, steer: auto.steer, brake: auto.brake, actions: 0 }, obstacles: dax.grace > 0 ? [] : daxCircles(dax, 'race:dax'), contacts, suspension: susp,
      limits: carLimits(car, susp, ROAD.wheels, 0, { manual: true, tune: stepped.tune }), roadFeel: ROAD, tireHeight, dt });
    car = next.car; susp = next.suspension;
    for (const k of contacts) if (k.key === 'race:dax') dax = receiveHit(dax, k).dax;
    const hunter = won ? { s: you.best, d: near.d } : { s: dax.progress.best, d: dn.d };
    const runner = won ? { s: dax.progress.best, d: dn.d } : { s: you.best, d: near.d };
    const st = stepChase(chase, { hunterS: hunter.s, runnerS: runner.s, hunterD: hunter.d, runnerD: runner.d, dist: Math.hypot(dax.car.x - car.x, dax.car.z - car.z), dt });
    chase = st.chase;
    for (const e of st.events) events.push({ ...e, t: +t.toFixed(2), gap: Math.round(chase.gapM) });
    if (tick % 30 === 0) trace.push({ t: +t.toFixed(1), px: +car.x.toFixed(1), pz: +car.z.toFixed(1), dx: +dax.car.x.toFixed(1), dz: +dax.car.z.toFixed(1), gap: Math.round(chase.gapM), meter: +chase.meter.toFixed(2), phase: chase.phase });
    onTick?.({ tick, car, dax, chase });
  }
  const end = events.find((e) => e.type === 'caught' || e.type === 'escaped') ?? null;
  return { won, cruise, seed, outcome: end?.type ?? null, how: end?.how ?? null, at: end?.t ?? null, cents: end?.cents ?? 0, closest: +chase.closest.toFixed(1),
    resets: dax.resets, missed: dax.missedTurns ?? 0, events, trace };
}
