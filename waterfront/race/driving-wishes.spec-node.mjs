// The owner's wishes for the driving (his play of 2026-12-24) as pass or fail tests, from the task board:
// "Sharp turning, strong brakes, real drift" and "Higher top speed and eight boost bottles that work".
// Fun goes before realism here: these numbers are over a real car's on purpose (docs/physics-eval.md has the real ones).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { CAR } from '../../src/sim/car.ts';
import { createRig, startAt, speedOf, HZ, MPH, FT, mph } from '../physics-eval/rig.mjs';
import { raceRig } from './feel.mjs';
import { PLAYER_TUNES } from './tune.mjs';
import { BOOST, createBoost, firing, gainBoost, pipsReady } from './boost.mjs';
import { createStreetNos, stepStreetNos } from './street-nos.mjs';
import { buildWorld } from '../../src/sim/world.ts';
import { UPGRADE_EFFECT, upgradedTune } from '../progress/upgrades.mjs';
import { familyDrive } from '../any-car/rules.mjs';
import { electricVehicles, streetVehicles } from '../street-vehicles.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { createRaceCar, stepRaceCar } from './race-car.mjs';

const TAXI = PLAYER_TUNES.taxi, DT = 1 / HZ;
const degrees = (r) => r * 180 / Math.PI;

// ---- a 90-degree corner between two streets of 12 m (38 ft of road and a gutter: most streets of the city)
const HALF = 6;
/** Meters from the car's outermost corner to the nearest curb; under 0 it is over it. The way in runs north on x 0, the way out east on z 0. */
function roomOf(c) {
  let least = Infinity;
  for (const f of [-1, 1]) for (const s of [-1, 1]) {
    const x = c.x + Math.sin(c.heading) * f * CAR.halfLength + Math.cos(c.heading) * s * CAR.halfWidth;
    const z = c.z - Math.cos(c.heading) * f * CAR.halfLength + Math.sin(c.heading) * s * CAR.halfWidth;
    // the road is the union of |x| < 6 south of the corner and |z| < 6 east of it
    const north = z > -HALF ? HALF - Math.abs(x) : -Infinity, east = x > -HALF ? HALF - Math.abs(z) : -Infinity;
    least = Math.min(least, Math.max(north, east));
  }
  return least;
}
/** The best room of all turn-in points, for one way to take the corner. The driver steers in, then straightens along the new street. */
function corner(speed, { drift = false, brake = 0 } = {}) {
  let best = { room: -Infinity };
  for (let from = 6; from <= 40; from += .5) for (const lane of [-2, -3.5]) {
    const race = drift ? raceRig(TAXI, { ...startAt(speed), x: lane, z: from }) : null, rig = race ?? createRig({ car: { ...startAt(speed), x: lane, z: from } });
    let room = Infinity, slowest = speed, done = false;
    for (let i = 0; i < 4 * HZ && room > best.room; i++) {
      const c = rig.car, left = Math.PI / 2 - c.heading;
      const steer = Math.max(-1, Math.min(1, (left - .16 * c.yawRate) * 3));
      rig.step(drift ? { throttle: left > .5 ? 0 : 1, steer, brake: 0, drift: left > .35 } : { throttle: 0, steer, brake: left > .5 ? brake : 0 });
      room = Math.min(room, roomOf(rig.car)); slowest = Math.min(slowest, speedOf(rig.car));
      if (rig.car.x > 25 && Math.abs(left) < .2) { done = true; break; }
    }
    if (done && room > best.room) best = { room, from, lane, slowest: slowest * MPH };
  }
  return best;
}
test('a 90-degree city corner: a plain turn at 40 mph and a drift at 60 mph touch no curb', () => {
  const plain = corner(mph(40)), drift = corner(mph(60), { drift: true });
  assert.ok(plain.room > 0, `40 mph, plain: ${JSON.stringify(plain)}`);
  assert.ok(drift.room > 0, `60 mph, drift: ${JSON.stringify(drift)}`);
});

/** The turn radius (m) at full lock with the speed held. */
function radius(rig, v) {
  let way = 0, turned = 0;
  for (let i = 0; i < 1.5 * HZ; i++) {
    rig.step({ throttle: speedOf(rig.car) < v ? 1 : 0, steer: 1 });
    if (i > .5 * HZ) { way += speedOf(rig.car); turned += rig.car.yawRate; }
  }
  return way / turned;
}
test('the turning is the same in a race and out of it: less than 2 percent apart from 30 to 100 mph', () => {
  for (const v of [20, 30, 40, 60, 80, 100].map(mph)) {
    const free = radius(createRig({ car: startAt(v) }), v), race = radius(createRig({ setup: 'race', car: startAt(v) }), v);
    // (at 20 mph the full lock itself sets the turn: 4 m in both, 10 cm apart)
    assert.ok(Math.abs(race / free - 1) < (v < mph(25) ? .03 : .02), `${(v * MPH).toFixed(0)} mph: ${free.toFixed(2)} m free, ${race.toFixed(2)} m in a race`);
  }
});

/** The three brakes: the pedal (S and the left trigger in a race), the throttle against the travel (the same two outside one), and the drift button on a straight road. */
const BRAKES = [['street', 'pedal', { brake: 1 }], ['street', 'S or left trigger', { throttle: -1 }], ['street', 'Space or right bumper', { brake: 1, handbrake: true }], ['race', 'S or left trigger', { brake: 1 }]];
test('over-braked on purpose: 100 mph to a stop in 115 feet or less and 60 mph in 50, with every brake', () => {
  for (const [setup, name, input] of BRAKES) for (const [v, most] of [[100, 115], [60, 50]]) {
    const rig = createRig({ setup, car: startAt(mph(v)) });
    while (rig.car.speed > .2) rig.step(input);
    const feet = -rig.car.z * FT;
    assert.ok(feet <= most && Math.abs(rig.car.x) < .5, `${setup}, ${name}, ${v} mph: ${feet.toFixed(0)} ft, ${rig.car.x.toFixed(1)} m aside`);
  }
});

/** How far the car's path has turned (degrees) after `seconds` of full lock, and its speed then (mph). */
function turned(setup, v, input, seconds = 1) {
  const rig = createRig({ setup, car: startAt(mph(v)) });
  let last = rig.car, way = 0, course = 0;
  for (let i = 0; i < seconds * HZ; i++) {
    const c = rig.step({ steer: 1, ...(typeof input === 'function' ? input(rig.car) : input) });
    const now = Math.atan2(c.x - last.x, -(c.z - last.z));
    way += Math.atan2(Math.sin(now - course), Math.cos(now - course)); course = now; last = c;
  }
  return { path: degrees(way), nose: degrees(rig.car.heading), speed: speedOf(rig.car) * MPH };
}
const holding = (v) => (c) => ({ throttle: speedOf(c) < mph(v) ? 1 : 0 });
test('the car turns quickly at any speed, in a race and out of it: the live game of 2026-12-25 turned 12 degrees in a second at 70 mph with a fare', () => {
  for (const setup of ['street', 'race']) for (const [v, least] of [[20, 95], [40, 65], [70, 42], [100, 30]]) {
    const { path } = turned(setup, v, holding(v));
    assert.ok(path >= least, `${setup}, ${v} mph: ${path.toFixed(0)} degrees in a second`);
  }
});
test('brake and steer turn the car in harder than steering alone, and it slows at the same time', () => {
  for (const [setup, name, input] of [BRAKES[1], BRAKES[3]]) for (const v of [40, 70, 100]) {
    const plain = turned(setup, v, holding(v)), hard = turned(setup, v, input), where = `${setup}, ${name}, ${v} mph`;
    assert.ok(hard.path >= 1.3 * plain.path, `${where}: ${hard.path.toFixed(0)} degrees on the brake, ${plain.path.toFixed(0)} without it`);
    assert.ok(hard.speed <= v - 25, `${where}: still ${hard.speed.toFixed(0)} mph`);
    // (the nose and the path go round together: no slide straight on)
    assert.ok(Math.abs(hard.nose - hard.path) < 30, `${where}: nose ${hard.nose.toFixed(0)}, path ${hard.path.toFixed(0)}`);
  }
});
test('a passenger changes nothing in how the car drives: the tire limits of the game do not know the fare', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  const call = /const limits = carLimits\(([\s\S]*?)\);\n/.exec(main)?.[1];
  assert.ok(call, 'main.js calls carLimits');
  assert.doesNotMatch(call, /fare|rider|passenger|aboard|meter/i);
});

/** Full lock and the drift button: how far each axle slides sideways (m), and the largest slip angle (degrees). */
function slide(v, seconds = 1) {
  const rig = raceRig(TAXI, startAt(v));
  let front = 0, rear = 0, most = 0;
  for (let i = 0; i < seconds * HZ; i++) {
    rig.step({ throttle: speedOf(rig.car) < v ? 1 : 0, steer: 1, brake: 0, drift: true });
    most = Math.max(most, Math.abs(degrees(Math.atan2(rig.car.lateral, Math.max(.1, rig.car.speed)))));
    if (rig.rc.drift.phase === 'exit') break; // (slower than 22 mph the drift ends by itself)
    const c = rig.car, half = 1.38;
    // (an axle's own sideways speed over the ground, across the way its wheels roll; the front wheels roll where they are steered, into the slide)
    const f = c.lateral + c.yawRate * half, r = c.lateral - c.yawRate * half, w = c.steer ?? 0;
    front += Math.abs(f * Math.cos(w) - c.speed * Math.sin(w)) * DT; rear += Math.abs(r) * DT;
  }
  return { front, rear, most, phase: rig.rc.drift.phase, rig };
}
test('no drift starts under 25 mph; over it the rear slides at least three times as far as the front', () => {
  for (const v of [5, 10, 15, 20, 24]) {
    const s = slide(mph(v));
    assert.ok(s.phase === 'off' && s.most < 8, `${v} mph: ${s.phase}, ${s.most.toFixed(0)} degrees`);
  }
  for (const v of [35, 45, 60, 80, 100]) {
    const s = slide(mph(v));
    assert.ok(s.most > 25 && s.rear >= 3 * s.front, `${v} mph: rear ${s.rear.toFixed(1)} m, front ${s.front.toFixed(1)} m, ${s.most.toFixed(0)} degrees`);
  }
});
test('the car is out of a drift within a second of letting go', () => {
  for (const v of [40, 60, 80]) {
    const { rig } = slide(mph(v)); let t = 0;
    while (t < 3 && (Math.abs(degrees(Math.atan2(rig.car.lateral, rig.car.speed))) > 6 || rig.rc.drift.phase === 'drift')) { rig.step({ throttle: 1, steer: 0, brake: 0, drift: false }); t += DT; }
    assert.ok(t <= 1, `${v} mph: ${t.toFixed(2)} s`);
  }
});

/** A burst in a race: the speed after one second of it, from `v` (m/s). */
function burstRun(v, bottles, presses, gap = BOOST.burstSeconds + .1) {
  const rig = raceRig(TAXI, startAt(v)); rig.gain(bottles * BOOST.pip, 'cell');
  const gained = [];
  for (let n = 0; n < presses; n++) {
    rig.rig.car = { ...rig.car, speed: v };
    for (let i = 0; i < gap * HZ; i++) rig.step({ throttle: 0, steer: 0, brake: 0, drift: false, boost: i < 6 });
    gained.push((rig.car.speed - v) * MPH);
  }
  return { gained, left: pipsReady(rig.rc.boost), empty: rig.events.filter((e) => e.type === 'empty').length };
}
test('8 bottles fit the meter, 8 separate boosts add at least 15 mph each, and the ninth press adds nothing', () => {
  let b = createBoost(); for (let n = 0; n < 8; n++) b = gainBoost(b, BOOST.pip, 'cell');
  assert.equal(pipsReady(b), 8);
  for (const v of [30, 60, 90, 120].map(mph)) {
    const run = burstRun(v, 8, 9);
    assert.ok(run.gained.slice(0, 8).every((g) => g >= 15), `${(v * MPH).toFixed(0)} mph: ${run.gained.map((g) => g.toFixed(0))}`);
    assert.ok(run.gained[8] <= 0 && run.left === 0, `the ninth: ${run.gained[8].toFixed(1)} mph`);
  }
});
test('one bottle lasts at least 1.8 seconds, on the street and in a race (it was 1.0 in the live game of 2026-12-25)', () => {
  let nos = createStreetNos(), street = 0; const rig = raceRig(TAXI, startAt(mph(60))); rig.gain(BOOST.pip, 'cell'); let race = 0;
  for (let i = 0; i < 4 * HZ; i++) {
    const r = stepStreetNos(nos, i < 6, 0, DT); nos = r.nos; street += r.phase > 0 ? DT : 0;
    rig.step({ throttle: 1, steer: 0, brake: 0, drift: false, boost: i < 6 }); race += firing(rig.rc.boost) ? DT : 0;
  }
  assert.ok(street >= 1.8 && race >= 1.8, `${street.toFixed(2)} s on the street, ${race.toFixed(2)} s in a race`);
});
test('outside a race an empty meter gives no burst at all', () => {
  let nos = { ...createStreetNos(), units: 0 };
  for (let i = 0; i < 120; i++) { const r = stepStreetNos(nos, i % 20 < 10, 0, DT); nos = r.nos; assert.equal(r.phase, 0); }
});
test('150 mph on gas, and 175 mph or more with boost, on a flat straight', () => {
  const rig = createRig(), nos = createRig({ car: startAt(mph(150)), nos: true });
  for (let i = 0; i < 30 * HZ; i++) rig.step({ throttle: 1 });
  assert.ok(rig.car.speed * MPH >= 149.8, `${(rig.car.speed * MPH).toFixed(1)} mph on gas`);
  for (let i = 0; i < 4 * HZ; i++) nos.step({ throttle: 1 });
  assert.ok(nos.car.speed * MPH >= 175, `${(nos.car.speed * MPH).toFixed(1)} mph with boost`);
});

test('S held after a stop goes backwards, on a flat street and on one that falls or rises ahead', async () => {
  // (2026-12-25: on a street that fell 0.2 percent ahead the slope gave the standing car a tiny speed forward in each step, the
  // brake took the whole step back to 0, and the car stood there with "Stuck" on the screen)
  const { createRig, startAt, HZ, mph, profileWorld } = await import('../physics-eval/rig.mjs');
  for (const falls of [0, .002, .01, .05, -.002, -.05]) {
    const ground = (x, z) => 50 + z * falls, world = profileWorld((z) => ground(0, z), { from: -400, to: 200 });
    const rig = createRig({ world, tireHeight: ground, car: startAt(mph(33), { y: 50 }) });
    for (let i = 0; i < 4 * HZ; i++) rig.step({ throttle: -1, steer: 0 });
    assert.ok(rig.car.speed < -5, `falls ${falls * 100} percent: ${rig.car.speed.toFixed(2)} m/s`);
  }
});

// "I'm driving this car, the Riptide, and they're turning really bad" (2026-12-25): one car that turns well is not enough.
/** What each car brings to the tires: a sports car's numbers are in its model file, a street family's come from its mass. */
function everyCar() {
  const sports = ['foschia-spider', 'riptide-spider', 'longshore-roadster'].map((id) => {
    const file = readFileSync(new URL(`../assets/cab/${id}.glb`, import.meta.url));
    const nodes = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12))).nodes;
    return { id, ride: { drive: nodes.find((n) => n.extras?.drive).extras.drive } };
  });
  const family = [...streetVehicles, ...electricVehicles].map((model) => ({ id: model.id, ride: { family: true, drive: familyDrive(model) } }));
  return [{ id: 'the taxi', ride: null }, ...sports, ...family];
}
/** Degrees the car's way turns in the first second at full lock, and its speed (mph) then. */
function firstSecond({ ride = null, tune = null }, v, brake) {
  let c = startAt(mph(v)), s = restingSuspension(wheelSupports(c, () => 0)), raceCar = createRaceCar(0), way = 0;
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Array(4).fill('pavement') };
  for (let i = 0; i < HZ; i++) {
    const hold = Math.max(0, Math.min(1, (mph(v) - speedOf(c)) * .5 + .05)) * (ride?.family ? ride.drive.power : 1);
    const input = brake ? (tune ? { throttle: 0, steer: 1, brake: 1, actions: 0 } : { throttle: -1, steer: 1, brake: 0, actions: 0 }) : { throttle: hold, steer: 1, brake: 0, actions: 0 };
    let now = tune;
    if (tune) ({ raceCar, tune: now } = stepRaceCar(raceCar, tune, { ...input, drift: false, boost: false }, c, DT));
    const next = stepCarBody({ world: FLAT, car: c, input, suspension: s, dimensions: ride?.drive.dimensions ?? undefined, roadFeel: road, tireHeight: () => 0, dt: DT, player: true,
      limits: carLimits(c, s, road.wheels, 0, { manual: true, ride, tune: now }) });
    if (speedOf(next.car) > 1) way = degrees(Math.atan2(next.car.x - c.x, c.z - next.car.z)); // (strong brakes stop it within the second at 30 mph)
    c = next.car; s = next.suspension;
  }
  return { way, speed: speedOf(c) * MPH };
}
const FLAT = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);
/** [mph, the brake is down, the least degrees in one second] */
const EVERY_CAR = [[30, false, 85], [70, false, 44], [100, false, 32], [30, true, 80], [70, true, 75], [100, true, 52]];
test('every car he can drive turns as quickly, the Riptide and the vans too, with the brake and without it', () => {
  const slow = [];
  const all = [...everyCar(), ...Object.entries(PLAYER_TUNES).map(([id, tune]) => ({ id: `${id} in a race`, tune })),
    ...Object.entries(PLAYER_TUNES).map(([id, tune]) => ({ id: `${id} in a race with every upgrade`, tune: upgradedTune(tune, Object.keys(UPGRADE_EFFECT)) }))];
  assert.ok(all.length >= 19);
  for (const car of all) for (const [v, brake, least] of EVERY_CAR) {
    const { way } = firstSecond(car, v, brake);
    if (way < least) slow.push(`${car.id}, ${v} mph${brake ? ' on the brake' : ''}: ${way.toFixed(0)} degrees, not ${least}`);
  }
  assert.deepEqual(slow, []);
});
test('the better brakes from the garage stop the car shorter in a race', () => {
  const stop = (tune) => { const rig = raceRig(tune, startAt(mph(100))); for (let i = 0; i < 6 * HZ && rig.car.speed > .3; i++) rig.step({ throttle: 0, steer: 0, brake: 1 }); return Math.hypot(rig.car.x, rig.car.z) / FT; };
  const stock = stop(TAXI), better = stop(upgradedTune(TAXI, ['brakes']));
  assert.ok(better < stock * .98, `${stock.toFixed(0)} ft, with better brakes ${better.toFixed(0)} ft`);
});
