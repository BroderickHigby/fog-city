// The rules of a giant ball in the street (rolling.mjs): it bounces, rolls, is punted, and touches nobody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL, PUNT, boing, downBy, face, follow, hurdle, keepOff, leap, makeBall, moveBall, punt, rails, turnBall, walls } from './rolling.mjs';
import { turned } from './body.mjs';
import { makeRoute } from '../route.mjs';

const DT = 1 / 60, flat = () => 0, near = (a, b, e, why) => assert.ok(Math.abs(a - b) <= e, `${why ?? ''} ${a} is not ${b} (+- ${e})`);
const car = (o = {}) => Object.freeze({ x: 0, y: 0, z: 0, heading: 0, speed: 15, lateral: 0, ...o });
const bent = makeRoute({ edges: [{ id: 'a', name: 'A St', points: [[0, 0], [0, -100], [60, -180], [200, -180]], width: 10, lanes: 2 }], districts: [] });

test('follow says where a thing is on a road, the same as the route does, also when it is put elsewhere', () => {
  const on = follow(bent);
  for (const [x, z] of [[2, -10], [3, -60], [-2, -99], [20, -130], [58, -170], [100, -176], [190, -183], [1, -5], [150, -181]]) {
    const want = bent.nearest(x, z);
    on.look(x, z);
    near(on.s, want.s, 1e-6, 's'); near(on.u, want.d, 1e-6, 'u'); near(on.off, want.dist, 1e-6, 'off');
  }
});
test('it bounces lower each time, never up faster than 9 m/s, and comes to rest on its skin', () => {
  const b = makeBall({ x: 0, y: 12, z: 0 });
  let bounces = 0, last = Infinity;
  for (let i = 0; i < 60 * 14; i++) { moveBall(b, DT, flat); if (b.landed) { bounces++; assert.ok(b.vy <= BALL.upMost + 1e-9); assert.ok(b.landed <= last + 0.4); last = b.landed; } assert.ok(b.y > BALL.r - 0.35); }
  assert.ok(bounces > 3, 'bounces ' + bounces);
  near(b.y, BALL.r, 0.05); near(Math.hypot(b.vx, b.vz), 0, 0.01);
});
test('it rolls down a hill as a ball does: 5/7 of the pull, less 2 % of g', () => {
  const k = 0.1, b = makeBall({ x: 0, y: BALL.r + 0.01, z: 0 });
  for (let i = 0; i < 120; i++) moveBall(b, DT, (x) => -x * k);
  const g = BALL.gravity, sin = k / Math.hypot(1, k);
  near(Math.hypot(b.vx, b.vy) / 2, 5 / 7 * g * sin - BALL.roll * g, 0.08, 'm/s2');
  const lively = makeBall({ x: 0, y: BALL.r, z: 0, spring: 4 });
  let high = 0;
  for (let i = 0; i < 600; i++) { moveBall(lively, DT, flat); if (i > 300) high = Math.max(high, lively.y - lively.r); }
  near(high, 4 * 4 / 2 / g, 0.12, 'a ball with a spring never tires');
});
test('a hit sends it ahead faster than the car, up, and to the side it was met on; the car loses nothing', () => {
  for (const v of [9, 16, 27, 40]) for (const heading of [0, 1.2, -2.5]) {
    const c = car({ speed: v, heading }), fx = Math.sin(heading), fz = -Math.cos(heading);
    const put = (across) => makeBall({ x: c.x + fx * 3.4 - fz * across, z: c.z + fz * 3.4 + fx * across, y: BALL.r });
    const b = put(0);
    assert.equal(punt(b, c, 1), v);
    near(Math.hypot(b.vx, b.vz), Math.min(PUNT.most, 1.1 * v + 7), 1e-6); near(b.vx * fx + b.vz * fz, Math.min(PUNT.most, 1.1 * v + 7), 1e-6); near(b.vy, 4.2 + 0.09 * v, 1e-6);
    assert.equal(punt(b, c, 1.1), 0, 'one blow, one boing');
    const right = put(1.2), left = put(-1.2);
    punt(right, c, 1); punt(left, c, 1);
    const side = (o) => Math.atan2(-o.vx * fz + o.vz * fx, o.vx * fx + o.vz * fz);
    assert.ok(side(right) > 0.2 && side(right) <= PUNT.aim + 1e-9); near(side(left), -side(right), 1e-6);
  }
  const b = makeBall({ x: 0, y: BALL.r, z: -3 });
  assert.equal(punt(b, car({ speed: 1 }), 1), 0);
  assert.ok(b.z < -3.4, 'a car that stands holds it off'); assert.equal(b.hits, 0);
  assert.equal(punt(makeBall({ x: 0, y: BALL.r, z: -9 }), car(), 1), 0, 'too far off');
});
test('the curbs are rails and a wall sends it back to the street', () => {
  const road = makeRoute({ edges: [{ id: 'a', name: 'A St', points: [[0, 0], [0, -900]], width: 10, lanes: 2 }], districts: [] }), on = follow(road);
  for (const out of [6, 14, -20]) {
    const b = makeBall({ x: 0, y: BALL.r, z: 0 });
    b.vx = out; b.vz = -20;
    let most = 0;
    for (let i = 0; i < 300; i++) { on.look(b.x, b.z); rails(b, on, 5); moveBall(b, DT, flat); most = Math.max(most, Math.abs(b.x)); }
    assert.ok(most <= 5, 'it went out to ' + most);
  }
  const b = makeBall({ x: 4, y: BALL.r, z: -10 });
  b.vx = 9;
  assert.ok(walls(b, on.look(b.x, b.z), (x) => x > 3)); assert.ok(b.vx < -4);
});
test('a leap lands where it should, as high as it should; downBy brings it down in time', () => {
  for (const high of [0, 15]) {
    const b = makeBall({ x: 0, y: BALL.r, z: 0 });
    leap(b, 12, BALL.r + 3, -40, high ? 2.1 : 1.25, high);
    let top = 0;
    while (b.free > 0) { moveBall(b, DT, () => -50); top = Math.max(top, b.y); }
    near(b.x, 12, 0.4); near(b.z, -40, 1.2); near(b.y, BALL.r + 3, high ? 0.9 : 0.4);
    if (high) near(top, BALL.r + 1.5 + 15, 0.6);
    assert.equal(b.g, BALL.gravity, 'and falls like anything else again');
  }
  for (const [y, vy] of [[4, 5], [6, 0], [3, 7]]) {
    const b = makeBall({ x: 0, y: BALL.r + y, z: 0, vy });
    let low = Infinity;
    for (let left = 0.8; left > 0; left -= DT) { downBy(b, left, 0.5); moveBall(b, DT, flat); low = b.y - b.r; }
    assert.ok(low < 1.1, `from ${y} m it is still ${low} m up`);
  }
});
test('it jumps over the cars of the traffic', () => {
  const model = { lengthM: 4.6, bodyWidthM: 1.9, heightM: 1.6 };
  for (const [speed, vz] of [[10, 0], [0, -14], [8, -20], [-9, -18]]) {
    const v = { state: { x: 0.3, y: 0, z: speed > 0 && !vz ? 25 : -25, heading: 0, speed }, model }, b = makeBall({ x: 0, y: BALL.r, z: 0, vz });
    let worst = Infinity, jumps = 0;
    for (let i = 0; i < 200; i++) {
      jumps += hurdle(b, [v]) ? 1 : 0;
      moveBall(b, DT, flat); v.state.z -= speed * DT; b.vz = vz;
      const inside = Math.abs(b.z - v.state.z) < 2.3 && Math.abs(b.x - v.state.x) < 0.95;
      if (inside) worst = Math.min(worst, b.y - b.r);
    }
    assert.ok(jumps >= 1); assert.ok(worst > 0.9, `it went through the car ${worst} m over the road`);
  }
  assert.equal(hurdle(makeBall({ x: 0, y: BALL.r, z: 0 }), [{ state: { x: 0, y: 0, z: 2, heading: 0, speed: 0 }, taken: true, model }]), false, 'the player has that one');
});
test('it stops short of people, however fast it comes', () => {
  for (const speed of [3, 12, 30, 54]) for (const x of [0, 0.8, -1.5]) {
    const b = makeBall({ x: 0, y: BALL.r, z: 0, vz: -speed }), people = [{ x, z: -20, r: 0.35 }];
    let least = Infinity;
    for (let i = 0; i < 240; i++) { keepOff(b, people); b.vz = Math.min(b.vz, -speed * 0.4); keepOff(b, people); moveBall(b, DT, flat); keepOff(b, people); least = Math.min(least, Math.hypot(b.x - x, b.z + 20) - b.r - 0.35); }
    assert.ok(least > 0.6, `${speed} m/s: ${least} m`);
  }
});
test('it turns as it rolls, and gets up again', () => {
  const b = makeBall({ x: 0, y: BALL.r, z: 0, vz: -3 });
  for (let i = 0; i < 60; i++) turnBall(b, DT);
  const top = turned(b.q, 0, 1, 0);
  assert.ok(top[2] < -0.5, 'its top goes ahead'); near(Math.hypot(...b.q), 1, 1e-9);
  for (let i = 0; i < 120; i++) face(b, Math.PI / 2, 0.1);
  near(turned(b.q, 0, 1, 0)[1], 1, 1e-3, 'upright'); near(turned(b.q, 0, 0, -1)[0], 1, 1e-3, 'its nose to the east');
});
test('each boing is higher than the one before', () => {
  const pitch = (n) => boing(n).parts[1].hz;
  for (let n = 1; n < 9; n++) assert.ok(pitch(n) > pitch(n - 1));
  assert.equal(boing(40), boing(40)); assert.ok(boing(3).seconds < 0.7);
});
