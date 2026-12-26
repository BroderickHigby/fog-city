// Run: node --test waterfront/finish/finish.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { HOME, PODIUM, SHOW_S, TRIUMPH, celebrates, easeOff, finishLook, followStreet, payLine } from './look.mjs';
import { createStarts } from '../missions/starts.mjs';

test('every place is celebrated; the first three get more, each a color of its own', () => {
  const looks = Array.from({ length: 24 }, (_, i) => finishLook(i + 1));
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 24].map((n) => n + finishLook(n).suffix), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '24th']);
  for (const l of looks) assert.ok(l.pieces >= 30 && l.score.parts.length, 'place ' + l.number);
  assert.ok(looks[0].pieces > looks[1].pieces && looks[1].pieces > looks[2].pieces && looks[2].pieces > looks[3].pieces);
  assert.equal(new Set(looks.slice(0, 4).map((l) => l.color)).size, 4);
  assert.deepEqual([looks[0].score, looks[1].score, looks[2].score, looks[3].score, looks[23].score], [TRIUMPH, PODIUM, PODIUM, HOME, HOME]);
  assert.ok(finishLook(1, { small: true }).pieces < 60, 'fewer on a phone');
  for (const s of [TRIUMPH, PODIUM, HOME]) assert.ok(s.seconds < SHOW_S + 1.2, s.id + ' ' + s.seconds + ' s');
});

test('only a race that was driven to the line; no money, no words', () => {
  assert.equal(celebrates({ position: 6, how: 'line' }), true);
  for (const e of [{ position: 6, how: 'forfeit' }, { position: 6, how: 'time' }, { how: 'line' }, null]) assert.equal(celebrates(e), false);
  assert.deepEqual([payLine(0), payLine(-500), payLine(100000)], ['', '', '+$1,000']);
});

test('after the line an untouched car brakes to walking pace, and the first touch of the controls ends that', () => {
  const none = { throttle: 0, steer: 0, brake: 0, actions: 0 };
  assert.ok(easeOff(none, 27).throttle < -0.5);
  assert.equal(easeOff(none, 1), none, 'it does not reverse');
  for (const input of [{ ...none, throttle: 1 }, { ...none, throttle: -1 }, { ...none, steer: 0.3 }, { ...none, brake: 1 }, { ...none, boost: true }]) assert.equal(easeOff(input, 27), input);
});

test('after a finish the next game is offered at once, not minutes later', () => {
  const spot = { id: 'getaway', spot: 0, x: 400, z: 0, meters: 400 }, starts = createStarts({ called: 1 });
  const step = (seconds) => { for (let t = 0; t < seconds; t += 0.1) { const o = starts.step({ dt: 0.1, free: true, foot: false, x: 0, z: 0, speed: 20, spots: [spot], pick: () => spot }); if (o.offer) return true; } return false; };
  assert.equal(step(20), false);
  starts.soon(0.5);
  assert.equal(step(1), true);
});

test('after the line the car follows its street round a bend, as far from the middle as it was', () => {
  // (north, then a bend of 60 degrees to the left over 40 m; the car 4 m right of the middle)
  const points = [[0, 100], [0, 0]];
  for (let k = 1, x = 0, z = 0; k <= 30; k++) { const h = -Math.min(1, k / 10) * Math.PI / 3; x += Math.sin(h) * 4; z -= Math.cos(h) * 4; points.push([x, z]); }
  const wayAt = () => ({ points }), car = { x: 4, z: 20, heading: 0, speed: 16 };
  const off = () => { let least = Infinity; for (let i = 1; i < points.length; i++) { const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, k = Math.max(0, Math.min(1, ((car.x - ax) * dx + (car.z - az) * dz) / (dx * dx + dz * dz))); least = Math.min(least, Math.hypot(car.x - ax - dx * k, car.z - az - dz * k)); } return least; };
  let most = 0;
  for (let i = 0; i < 300; i++) {
    car.heading += followStreet(car, wayAt) * 0.9 / 60; car.speed = Math.max(3, car.speed - 1 / 60);
    car.x += Math.sin(car.heading) * car.speed / 60; car.z -= Math.cos(car.heading) * car.speed / 60;
    most = Math.max(most, off());
  }
  assert.ok(most < 6.5, `${most.toFixed(1)} m from the middle`);
  assert.ok(car.heading < -0.8, 'it went round the bend');
  assert.equal(followStreet(car, () => null), 0);
  assert.equal(easeOff({ steer: 0.4 }, 10, -0.5).steer, 0.4, 'the player steers');
});
