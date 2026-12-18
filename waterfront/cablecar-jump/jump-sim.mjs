// The race taxi over the Hyde St crest, in node (the game's own car step): for crest.spec-node.mjs and the
// tuning table. Towed at v to `tow` m short of the lip, then free at full throttle on the route's lane.
import { makeCar } from '../../src/sim/car.ts';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { RACE_TUNES } from '../race/tune.mjs';
import { raceAutopilot } from '../race/autopilot.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { upright } from '../race/course.mjs';

/**
 * route: hydeRoute().route; lip: the lip metre; offset: the lane's offset from the centre line (m, + right of
 * travel; the inbound cable track, west of the centre line, is about -1.75 northbound).
 * Returns the flight: { air (s), peak (m over the road), peakAt (m past the lip), land (m past the lip),
 * lost (share of speed lost on landing), upright, walls, path: [{u, y, g}] }.
 */
export function jumpOver({ world, route, ground, lip, v, offset = -1.75, tow = 80, after = 140, tune = RACE_TUNES.taxi }) {
  const DT = 1 / 60, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], tire = () => 0;
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels };
  const s0 = lip - tow, p0 = route.at(s0, offset);
  let car = { ...makeCar(p0.x, p0.z, p0.heading, ground(p0.x, p0.z)), speed: v }, susp = restingSuspension(wheelSupports(car, tire));
  let s = s0, airT = 0, flights = [], walls = 0, before = v, lost = 0, tipped = false, peak = 0, peakAt = 0, takeoff = null, land = null;
  const path = [];
  const lane = { lane: () => offset, ...route };
  for (let t = 0; t < 60 * 12 && s < lip + after; t++) {
    const near = route.nearest(car.x, car.z, s); s = near.s;
    if (s < lip - 2) { const k = v / Math.max(1, Math.hypot(car.speed, car.lateral ?? 0)); car = { ...car, speed: car.speed * k, lateral: (car.lateral ?? 0) * k }; }
    const r = { ...route, lane: () => offset };
    const input = raceAutopilot(r, car, near, { lateral: 17, cruise: v, drift: false, boost: false });
    ({ car, suspension: susp } = stepCarBody({ world, car, input: { throttle: s < lip ? input.throttle : 0.6, steer: input.steer, brake: 0, actions: 0 }, suspension: susp,
      limits: carLimits(car, susp, wheels, 0, { manual: true, tune }), roadFeel: road, tireHeight: tire, dt: DT }));
    const g = ground(car.x, car.z), over = car.y - g;
    path.push({ u: +(s - lip).toFixed(2), y: +car.y.toFixed(3), g: +g.toFixed(3) });
    if (!car.grounded) {
      if (!airT) takeoff = s - lip;
      airT++; before = Math.hypot(car.speed, car.lateral ?? 0);
      if (over > peak) { peak = over; peakAt = s - lip; }
    } else if (airT) {
      flights.push({ from: takeoff, to: s - lip, t: airT / 60 });
      if (airT / 60 > 0.3 && land === null) land = s - lip;
      lost = Math.max(lost, 1 - Math.hypot(car.speed, car.lateral ?? 0) / before); airT = 0;
    }
    if (car.sinceContact === 0) walls++;
    tipped ||= !upright(car);
  }
  const big = flights.reduce((a, f) => (f.t > (a?.t ?? 0) ? f : a), null);
  return { air: big?.t ?? 0, takeoff: big?.from ?? null, land: big?.to ?? null, peak, peakAt, lost, upright: !tipped, walls, flights, path, reached: s >= lip + after };
}
