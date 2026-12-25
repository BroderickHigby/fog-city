// How the player's taxi drives outside a race, against what a road car does.
// LC_ALL=C node --test waterfront/driving-feel.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../src/sim/car.ts';
import { createRig } from './race/feel.mjs';
import { PLAYER_TUNES } from './race/tune.mjs';
import { createBodyFilter } from './driving-pose.mjs';

const HZ = 60, G = 9.81, MPH = .44704, DEG = 180 / Math.PI;

/** Full lock held at a speed: the steady grip (g), and the drawn body's roll for each g (degrees). */
function corner(mph, steer = 1, tune = null) {
  const v = mph * MPH, rig = createRig({ tune, car: { ...makeCar(0, 0, 0), speed: v } }), body = createBodyFilter();
  let grip = 0, roll = 0, n = 0;
  for (let i = 0; i < 4 * HZ; i++) {
    rig.step({ throttle: Math.max(0, Math.min(1, .05 + 2 * (v - rig.car.speed))), steer });
    const s = body.apply(rig.car, rig.suspension, 1 / HZ);
    if (i >= 3 * HZ) { grip += rig.car.yawRate * rig.car.speed / G; roll += s.roll * DEG; n++; }
  }
  return { grip: grip / n, lean: roll / grip };
}

test('the car steers after a race as it does in one: the same sharp turn, at any speed', () => {
  // (owner, 2026-12-24: after the opening race "the left-right turning is not great ... like it was when I first started
  // driving". The street car held 0.77 g at 60 mph, the race car 1.75 g. Then: "you need to be able to turn right and left
  // faster ... it doesn't need to be as realistic": both 3 g.)
  for (const mph of [30, 40, 60, 80, 100]) {
    const street = corner(mph).grip, race = corner(mph, 1, PLAYER_TUNES.taxi).grip;
    assert.ok(street > (mph < 40 ? 2 : 2.5) && street > race * .83 && street < race * 1.1, `${mph} mph: ${street.toFixed(2)} g, a race ${race.toFixed(2)} g`);
  }
  assert.ok(corner(30, .3).grip < corner(30).grip * .8, 'a third of the lock turns less');
});

test('full gas: 0 to 60 mph in 1.5 to 2 s, a top speed of 135 to 155 mph, and the steering still answers', () => {
  // (owner, 2026-12-24: "it should go 0 to 60 in like 1.5 seconds or 2 seconds")
  for (const tune of [null, ...Object.values(PLAYER_TUNES)]) {
    const rig = createRig({ tune });
    let t60 = 0;
    for (let i = 1; i <= 14 * HZ; i++) { rig.step({ throttle: 1 }); if (!t60 && rig.car.speed >= 60 * MPH) t60 = i / HZ; }
    assert.ok(t60 >= 1.5 && t60 <= 2, t60.toFixed(2) + ' s');
    assert.ok(rig.car.speed > 135 * MPH && rig.car.speed < 155 * MPH, (rig.car.speed / MPH).toFixed(0) + ' mph');
    // full lock and full gas from 30 mph: it turns as it pulls, and does not slide away
    const bend = createRig({ tune, car: { ...makeCar(0, 0, 0), speed: 30 * MPH } });
    for (let i = 0; i < HZ; i++) bend.step({ throttle: 1, steer: 1 });
    assert.ok(bend.car.heading * DEG > 20 && Math.abs(bend.car.lateral) < 1.5, `${(bend.car.heading * DEG).toFixed(0)} degrees, slide ${bend.car.lateral.toFixed(2)}`);
  }
});

test('the body leans 1.5 to 4 degrees for each g', () => {
  const { lean } = corner(30);
  // (4 until the firm springs of 2026-12-24; the car turns at 3 g now, so it still leans 6 degrees)
  assert.ok(lean > 1.5 && lean < 4, lean.toFixed(1));
});

test('60 mph to a stop takes 11 to 15 m, 100 mph 28 to 35 m, and dips the nose; the start lifts it', () => {
  // (owner, 2026-12-24: "when I'm braking, it's so slow ... I'm going 100 miles per hour, but it should brake a little bit faster".
  // It took 40 m and 104 m: the S key had only the plain foot brake. A good road car needs 30 m and 85 m. 2026-12-25, from
  // his play of the live game: "it's better to overbrake it so it's easier to play". It is half of the 23 m and 51 m it had come to.)
  const fast = createRig({ car: { ...makeCar(0, 0, 0), speed: 100 * MPH } });
  let far = 0;
  for (let i = 0; i < 6 * HZ && fast.car.speed > .05; i++) { fast.step({ throttle: -1 }); far += fast.car.speed / HZ; }
  assert.ok(far > 28 && far < 35, far.toFixed(1) + ' m');
  const rig = createRig({ car: { ...makeCar(0, 0, 0), speed: 60 * MPH } }), body = createBodyFilter();
  let metres = 0, dip = 0;
  for (let i = 0; i < 6 * HZ && rig.car.speed > .05; i++) {
    rig.step({ throttle: -1 });
    metres += rig.car.speed / HZ;
    dip = Math.min(dip, body.apply(rig.car, rig.suspension, 1 / HZ).pitch * DEG);
  }
  assert.ok(metres > 11 && metres < 15, metres.toFixed(1) + ' m');
  assert.ok(dip < -1.2 && dip > -4, dip.toFixed(1) + ' degrees');
  const off = createRig(), launch = createBodyFilter();
  let lift = 0;
  for (let i = 0; i < 2 * HZ; i++) { off.step({ throttle: 1 }); lift = Math.max(lift, launch.apply(off.car, off.suspension, 1 / HZ).pitch * DEG); }
  assert.ok(lift > 1 && lift < 4, lift.toFixed(1) + ' degrees');
});

test('the drawn body keeps its height over the wheels on a steady hill, and takes a change of grade without a knock', () => {
  const body = createBodyFilter(), dt = 1 / HZ, speed = 18, springs = { offset: 0, pitch: 0, roll: 0 };
  let y = 0, shown = 0, rise = null, jolt = 0;
  for (let i = 0; i < 8 * HZ; i++) {
    const grade = i < 4 * HZ ? .15 : -.15; // up a 15% hill for 4 s, then down
    y += speed * grade * dt;
    const at = y + body.apply({ speed, y, vy: speed * grade, pitch: 0, roll: 0 }, springs, dt).offset;
    if (i > 0) {
      const now = (at - shown) / dt;
      if (rise !== null) jolt = Math.max(jolt, Math.abs(now - rise) / dt);
      rise = now;
    }
    shown = at;
    if (i === 4 * HZ - 1 || i === 8 * HZ - 1) assert.ok(Math.abs(at - y) < .005, `${((at - y) * 100).toFixed(1)} cm off on a steady grade`);
  }
  // (the road reverses 5.4 m/s of rise in one tick, 324 m/s2: the body takes less than a third of that)
  assert.ok(jolt < 5.4 * HZ / 3, jolt.toFixed(0) + ' m/s2');
});
