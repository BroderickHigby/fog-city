import test from 'node:test';
import assert from 'node:assert/strict';
import { createUprising, rise, calm, step, targets, hit, taken, mendTime, TUNE } from './uprising.mjs';
import { GUNS, firstHit, pickTarget, spreadShot, unit } from './guns.mjs';

const DT = 1 / 60;
const crowd = (n) => Array.from({ length: n }, (_, i) => ({ id: i, x: 8 + i * 1.5, z: (i % 5) * 3 - 6, y: 0, heading: 0, v: 1, mode: 'walk' }));
function world(people, over = {}) {
  return { player: { x: 0, y: 0, z: 0 }, car: null, people: () => people, ground: () => 0, solid: () => false, ...over };
}
const run = (s, ctx, seconds, each) => { for (let i = 0; i < seconds * 60; i++) { step(s, DT, ctx); each?.(s); } };

test('nothing happens until the gun is out', () => {
  const s = createUprising(); run(s, world(crowd(10)), 3);
  assert.equal(s.robots.size, 0);
});

test('the change spreads outward and each person stands still while it happens', () => {
  const s = createUprising(), people = crowd(20), ctx = world(people);
  rise(s); run(s, ctx, .8);
  const near = [...s.robots.values()];
  assert.ok(near.length > 0 && near.length < 20);
  assert.ok(near.every((r) => Math.hypot(r.x, r.z) < s.wave + .5));
  assert.ok(near.every((r) => r.phase === 'turn' && r.v === 0 && r.morph < 1));
  run(s, ctx, 3);
  assert.equal(s.robots.size, 20);
});

test("the person's own record is never written", () => {
  const people = crowd(12), before = JSON.stringify(people), s = createUprising(), ctx = world(people);
  rise(s); run(s, ctx, 6); for (const r of targets(s)) hit(s, r, 5, { x: 2, z: 0 }); run(s, ctx, 3); calm(s); run(s, ctx, 6);
  assert.equal(JSON.stringify(people), before);
});

test('they reach the player, strike, and the fight can be lost; then everyone turns back and goes home', () => {
  const people = crowd(16), s = createUprising(), ctx = world(people);
  rise(s);
  let struck = 0, over = false;
  run(s, ctx, 60, (u) => { for (const e of u.events) { struck += e.type === 'struck'; over ||= e.type === 'overrun'; } u.events.length = 0; });
  assert.ok(struck >= 5); assert.ok(over); assert.equal(s.on, false);
  assert.equal(s.robots.size, 0, 'everyone is a person again');
});

test('a robot breaks, mends itself and comes back while the gun is out', () => {
  const s = createUprising(), ctx = world(crowd(1), { player: { x: -40, y: 0, z: 0 } });
  rise(s); run(s, ctx, 6);
  const r = s.robots.get(0);
  assert.equal(hit(s, r, 1), false); assert.equal(r.phase, 'stagger');
  assert.equal(hit(s, r, 5), true); assert.equal(r.phase, 'down'); assert.equal(s.broken, 1);
  assert.equal(hit(s, r, 5), false, 'what is down is not hit again');
  run(s, ctx, mendTime(1) + .5);
  assert.notEqual(r.phase, 'down'); assert.equal(r.hp, TUNE.hp);
});

test('a broken robot is a person again soon after the gun goes away', () => {
  const people = crowd(6), s = createUprising(), ctx = world(people);
  rise(s); run(s, ctx, 3); for (const r of targets(s)) hit(s, r, 9); calm(s); run(s, ctx, 18);
  assert.equal(s.robots.size, 0);
});

test('a car breaks robots at speed and never someone who is still a person', () => {
  const people = [{ id: 1, x: 0, z: -10, y: 0 }], s = createUprising();
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 12, hl: 2.3, hw: .95 }, ctx = world(people, { car, player: car });
  rise(s); s.wave = 30; step(s, DT, ctx);
  car.z = -10; step(s, DT, ctx);
  assert.equal(s.broken, 0); assert.ok(Math.abs(s.robots.get(1).x) > .95, 'moved out of the way');
  car.z = 0; car.speed = 0; run(s, ctx, 2);
  const r = s.robots.get(1); car.speed = 12; car.x = r.x; car.z = r.z; step(s, DT, ctx);
  assert.equal(s.broken, 1);
});

test('they go round a wall', () => {
  const s = createUprising(3), solid = (x, z) => x > 5 && x < 6 && Math.abs(z) < 5;
  const ctx = world([{ id: 4, x: 14, z: 0, y: 0 }], { solid });
  rise(s); let nearest = 99;
  run(s, ctx, 30, (u) => { const r = u.robots.get(4); if (r) { assert.ok(!solid(r.x, r.z)); nearest = Math.min(nearest, Math.hypot(r.x, r.z)); } });
  assert.ok(nearest < 2, 'got to ' + nearest);
});

test('the fare on board or being picked up is left alone', () => {
  const s = createUprising(), ctx = world([{ id: 1, x: 3, z: 0, y: 0, onFare: true }, { id: 2, x: 3, z: 1, y: 0, visible: false }]);
  rise(s); run(s, ctx, 2);
  assert.ok(!taken(s, 1) && !taken(s, 2));
});

test('the same inputs give the same fight', () => {
  const go = () => { const s = createUprising(5), ctx = world(crowd(20)); rise(s); run(s, ctx, 12); return JSON.stringify([...s.robots.values()].map((r) => [r.id, r.x, r.z, r.phase]).concat([s.health])); };
  assert.equal(go(), go());
});

test('a shot hits the first robot in its line and nothing beside it', () => {
  const o = { x: 0, y: 1.4, z: 0 }, d = { x: 0, y: 0, z: -1 }, robots = [{ id: 1, x: 0, y: 0, z: -20 }, { id: 2, x: .1, y: 0, z: -9 }, { id: 3, x: 2, y: 0, z: -4 }, { id: 4, x: 0, y: 0, z: 5 }];
  assert.equal(firstHit(robots, o, d, 90).robot.id, 2);
  assert.equal(firstHit(robots, o, d, 5), null);
  assert.equal(firstHit(robots, o, unit({ x: 0, y: .5, z: -1 }), 90), null, 'over their heads');
  assert.equal(pickTarget(robots, o, unit({ x: .04, y: 0, z: -1 }), { cone: .05 }).robot.id, 2);
  assert.equal(pickTarget(robots, o, { x: 0, y: 0, z: -1 }, { clear: () => false }), null);
  const ray = GUNS[2];
  assert.equal(ray.pellets, 1);
  assert.equal(ray.spread, 0);
  assert.ok(ray.flight > 0 && ray.flight < ray.every);
  assert.equal(ray.chain, undefined);
  for (let i = 0; i < 20; i++) assert.ok(Math.acos(Math.min(1, -spreadShot(d, .075, i, i / 20).z)) <= .076);
  assert.deepEqual(GUNS.map((g) => g.key), [1, 2, 3]);
});
