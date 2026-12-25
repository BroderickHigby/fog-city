// For the specs: how the race taxi takes a course's jumps, with the game's own car physics (divisadero, california and fillmore specs).
import { makeCar } from '../../src/sim/car.ts';
import { carLimits, stepCarBody } from './car-step.mjs';
import { RACE_TUNES } from './tune.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { upright } from './course.mjs';

/**
 * The race taxi towed at v to `tow` m short of metre a of `course`, then free at race throttle to metre b, on a city
 * { world, ground }: { flights: [{ s, t }], longest (s), lost (share of the speed on its worst landing), walls, edge (m past the
 * street's edge, under 0 on it), tipped, reached }.
 */
export function overJump({ world, ground }, course, a, b, v, tow = 120) {
  const DT = 1 / 60, tune = RACE_TUNES.taxi, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], tire = () => 0;
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels }, r = course.route;
  const s0 = a - tow, p0 = r.at(s0, r.lane(s0));
  let car = { ...makeCar(p0.x, p0.z, p0.heading, ground(p0.x, p0.z)), speed: v }, susp = restingSuspension(wheelSupports(car, tire));
  let s = s0, air = 0, flights = [], walls = 0, edge = -Infinity, before = v, lost = 0, tipped = false;
  for (let t = 0; t < 60 * 45 && s < b; t++) {
    const near = r.nearest(car.x, car.z, s); s = near.s;
    if (s < a) { const k = v / Math.max(1, Math.hypot(car.speed, car.lateral ?? 0)); car = { ...car, speed: car.speed * k, lateral: (car.lateral ?? 0) * k }; }
    const input = raceAutopilot(r, car, near, { lateral: 17, cruise: v, drift: false, boost: false });
    ({ car, suspension: susp } = stepCarBody({ world, car, input: { throttle: input.throttle, steer: input.steer, brake: s < a ? 0 : input.brake, actions: 0 }, suspension: susp,
      limits: carLimits(car, susp, wheels, 0, { manual: true, tune }), roadFeel: road, tireHeight: tire, dt: DT }));
    if (!car.grounded) { air++; before = Math.hypot(car.speed, car.lateral ?? 0); }
    else if (air) { flights.push({ s, t: air / 60 }); lost = Math.max(lost, 1 - Math.hypot(car.speed, car.lateral ?? 0) / before); air = 0; }
    if (car.sinceContact === 0) walls++;
    if (s >= a) { edge = Math.max(edge, Math.abs(near.d) - r.street(s).width / 2); tipped ||= !upright(car); }
  }
  return { flights, longest: Math.max(0, ...flights.map((f) => f.t)), lost, walls, edge, tipped, reached: s >= b };
}
