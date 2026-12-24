// The kinds of car on the road, measured in the game's own car step (the pass or fail tests of
// 2026-12-24): at least 10 percent apart in top speed, 0 to 60 mph and corner speed, the player's
// own supercar the fastest, and a taken car drawn as evenly as the supercar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { profileWorld } from '../physics-eval/rig.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { createBodyFilter, drivingPose } from '../driving-pose.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { streetVehicles, electricVehicles } from '../street-vehicles.mjs';
import { HANDLING } from './handling.mjs';
import { familyDrive } from './rules.mjs';

/** The player's own car on the road (race/tune.mjs QUICK_ROAD, as PR 376 sets it): the kinds are tuned under it. */
const OWN = { pull: 17, full: 38, top: 67, kickdownTop: 67, brake: 6, brakeRise: .3, grip: 3.1, slide: 2.2, turnIn: 1.9, follow: true };
const flat = () => 0, DT = 1 / 60, world = profileWorld(flat, { from: -60, to: 60 });
const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Array(4).fill('pavement') };
/** extras.drive.grip of the sports cars' models. */
const SPORTS_GRIP = { 'foschia-spider': 1.32, 'riptide-spider': 1.32, 'longshore-roadster': 1.18 };
function ride(id) {
  const model = [...streetVehicles, ...electricVehicles].find((v) => v.id === id);
  if (model) return { family: true, drive: familyDrive(model) };
  return { family: false, drive: { grip: SPORTS_GRIP[id], power: 1, quick: HANDLING[id]?.quick } };
}
function drive(id, { speed = 0, throttle = 1, steer = 0, ticks, until, each }) {
  const view = ride(id), power = view.family ? view.drive.power : 1;
  let car = { ...makeCar(-3500, 0, Math.PI / 2), speed }, suspension = restingSuspension(wheelSupports(car, flat)), tick = 0;
  for (; tick < ticks && !until?.(car); tick++) {
    const before = car, springs = suspension, limits = carLimits(car, suspension, road.wheels, 0, { manual: true, ride: view });
    limits.quick = view.drive.quick ?? OWN;
    const gas = typeof throttle === 'function' ? throttle(car) : throttle;
    ({ car, suspension } = stepCarBody({ world, car, input: { throttle: gas * power, steer, brake: 0, actions: 0 }, suspension, limits, roadFeel: road, tireHeight: flat, dt: DT, player: true }));
    each?.(before, car, springs, suspension);
  }
  return { car, seconds: tick * DT };
}
const top = (id) => drive(id, { ticks: 2400 }).car.speed;
const toSixty = (id) => drive(id, { ticks: 1200, until: (c) => c.speed >= 26.82 }).seconds;
/** The speed (m/s) at which the car's hardest turn holds a 30 m bend. */
function corner(id) {
  const { car } = drive(id, { speed: 25, throttle: .35, steer: 1, ticks: 45 });
  return Math.sqrt(Math.abs(car.yawRate) * Math.hypot(car.speed, car.lateral) * 30);
}

const LADDER = ['riptide-spider', 'sedan', 'utility-suv', 'cargo-van'];
test('sports car, sedan, SUV and van are at least 10 percent apart, and the supercar is the fastest of all', () => {
  const own = { top: top('foschia-spider'), sixty: toSixty('foschia-spider') };
  for (const id of Object.keys(HANDLING)) {
    assert.ok(own.top > top(id) * 1.02, id + ' top speed');
    assert.ok(own.sixty < toSixty(id), id + ' to 60');
  }
  for (let i = 1; i < LADDER.length; i++) {
    const [a, b] = [LADDER[i - 1], LADDER[i]];
    assert.ok(top(a) > top(b) * 1.1, `top speed ${a} ${b}`);
    assert.ok(toSixty(b) > toSixty(a) * 1.1, `0 to 60 ${a} ${b}`);
    assert.ok(corner(a) > corner(b) * 1.1, `corner ${a} ${b}: ${corner(a)} ${corner(b)}`);
  }
});

test('at a steady speed every car is drawn as evenly as the supercar: under 2 cm off from frame to frame', () => {
  for (const id of ['foschia-spider', ...Object.keys(HANDLING)]) {
    const ticks = [];
    drive(id, { speed: 20, throttle: (c) => c.speed < 20 ? .3 : 0, ticks: 240, each: (...t) => ticks.push(t) });
    // (a screen of 75 pictures a second over 60 steps: never in step with them)
    const filter = createBodyFilter(), frame = 1 / 75;
    let last = null, worst = 0;
    for (let t = 60 * DT; t < 230 * DT; t += frame) {
      const at = t / DT, [before, after, springs, next] = ticks[Math.floor(at)];
      const pose = drivingPose(before, after, springs, next, at % 1), body = filter.apply(pose.car, pose.suspension, frame);
      const place = [pose.car.x, pose.car.y + body.offset, pose.car.z];
      if (last) worst = Math.max(worst, Math.hypot(place[0] - last[0] - pose.car.speed * frame, place[1] - last[1], place[2] - last[2]));
      last = place;
    }
    assert.ok(worst < .02, `${id}: ${worst.toFixed(4)} m`);
  }
});
