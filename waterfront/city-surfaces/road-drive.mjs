// Drives the game's car over a street, without a browser: does it stay on the road, and does it get away from a stop?
import { makeCar } from '../../src/sim/car.ts';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { RACE_TUNES } from '../race/tune.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { makePath, pathPoint } from '../../src/sim/roads.ts';

const DT = 1 / 60, MPH = .44704, wheels = Array(4).fill('pavement'), tire = () => 0;
const roadFeel = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels };
const turn = a => Math.atan2(Math.sin(a), Math.cos(a));

/** The line of a lane: `side` metres right of the middle of the street, in the direction of travel. */
function laneOf(edge, back, side) {
  const points = back ? [...edge.points].reverse() : edge.points, path = makePath(points.map(p => p[0]), points.map(p => p[1]));
  const at = s => {
    const p = pathPoint(path, Math.max(0, Math.min(path.len, s))), a = pathPoint(path, Math.max(0, s - 1)), b = pathPoint(path, Math.min(path.len, s + 1));
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
    return { x: p.x - dz * side, z: p.z + dx * side, heading: Math.atan2(dx, -dz) };
  };
  return { at, len: path.len };
}

/**
 * One run from `from` metres on. `mph`: the speed the driver holds; `start`: metres per second at the start.
 * Returns metres driven, how far it got from its start (`away`), the longest time in the air (ticks), and whether it hit a wall.
 */
export function driveStreet({ world, ground }, edge, { back = false, mph = 20, from = 0, start = mph * MPH, side = edge.oneway ? 0 : edge.widthM / 4, ticks = 60 * 60, stop = Infinity } = {}) {
  const lane = laneOf(edge, back, side), p = lane.at(from), limits = { manual: true, tune: RACE_TUNES.taxi };
  let car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: start }, suspension = restingSuspension(wheelSupports(car, tire));
  let s = from, air = 0, longest = 0, walls = 0, away = 0, t = 0;
  const end = Math.min(lane.len - 1, from + stop);
  for (; t < ticks && s < end; t++) {
    let near = 1e9, k = s;
    for (let q = s - 1; q <= s + 3; q += .5) { const c = lane.at(q), d = Math.hypot(c.x - car.x, c.z - car.z); if (d < near) { near = d; k = q; } }
    s = Math.max(s - 1, k);
    const aim = lane.at(s + 4 + Math.abs(car.speed) * .35), e = turn(Math.atan2(aim.x - car.x, -(aim.z - car.z)) - car.heading);
    const input = { throttle: car.speed < mph * MPH ? 1 : 0, brake: car.speed > mph * MPH * 1.1 ? .4 : 0, steer: Math.max(-1, Math.min(1, e * 3)), actions: 0 };
    ({ car, suspension } = stepCarBody({ world, car, input, suspension, limits: carLimits(car, suspension, wheels, 0, limits), roadFeel, tireHeight: tire, dt: DT }));
    air = car.grounded ? 0 : air + 1; if (t > 12) longest = Math.max(longest, air);
    if (car.sinceContact === 0) walls++;
    away = Math.max(away, Math.hypot(car.x - p.x, car.z - p.z));
  }
  return { driven: s - from, whole: s >= end, away, air: longest, walls, seconds: t / 60, x: car.x, z: car.z };
}
