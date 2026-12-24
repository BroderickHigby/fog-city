// Gold on the road (loot.mjs): coins fly, hop, turn over the road, and a car that comes near takes them in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOT, createLoot } from './loot.mjs';

const DT = 1 / 60;
/** What a kind has at hand, on a level street 5 m up; `free`: how many coins may be taken. */
function world({ free = 64, blocked = () => false } = {}) {
  const log = { put: new Map(), sounds: [], paid: 0, freed: 0 };
  const env = {
    rand: () => 0.5, ground: () => 5, blocked,
    sound: { play: (score) => log.sounds.push(score.id) }, pay: { add: (cents) => { log.paid += cents; } },
    actors: { coins: { take: (n) => (n > free ? null : { put: (i, x, y, z, turn, size) => log.put.set(i, { x, y, z, size }), hide: (i) => log.put.delete(i), free: () => { log.freed++; log.put.clear(); } }) } },
  };
  return { env, log };
}
const FAR = { x: 500, y: 5, z: 500, heading: 0 };
const play = (loot, seconds, car = FAR) => { let took = 0; for (let t = 0; t < seconds; t += DT) took += loot.step(DT, typeof car === 'function' ? car(t) : car); return took; };

test('a coin thrown up comes down, hops, and turns a yard over the road', () => {
  const { env, log } = world(), loot = createLoot(env);
  loot.drop(0, 6, 0, { vx: 3, vy: 7, vz: 0 });
  let least = Infinity, most = 0;
  for (let i = 0; i < 300; i++) { loot.step(DT, FAR); loot.draw(); const c = log.put.get(0); least = Math.min(least, c.y); most = Math.max(most, c.y); }
  assert.ok(most > 7 && least >= 5 + LOOT.over - 0.13, `from ${least} to ${most}`);
  const c = log.put.get(0);
  assert.ok(c.x > 1 && c.x < 8 && Math.abs(c.y - 5 - LOOT.over) < 0.13);
  assert.equal(loot.left, 1);
});

test('a car that comes by takes in what is near its body, each a note higher and paid once', () => {
  const { env, log } = world(), loot = createLoot(env, { most: 12 });
  for (let i = 0; i < 5; i++) loot.drop(1.5, 6, -10 - 6 * i, { cents: 200 }); // (a row a yard and a half beside its middle)
  loot.drop(9, 6, -20); // (and one in the other lane)
  const took = play(loot, 6, (t) => ({ x: 0, y: 5, z: -12 * t, heading: 0 }));
  assert.equal(took, 5); assert.equal(loot.picked, 5); assert.equal(loot.left, 1);
  assert.equal(log.paid, 1000);
  assert.deepEqual(log.sounds, ['coin0', 'coin1', 'coin2', 'coin3', 'coin4']);
});

test('the notes begin again after a pause; a car on the bridge above takes none', () => {
  const { env, log } = world(), loot = createLoot(env);
  loot.drop(0, 6, -10); loot.drop(0, 6, -80);
  play(loot, 9, (t) => ({ x: 0, y: 5, z: -10 * t, heading: 0 }));
  assert.deepEqual(log.sounds, ['coin0', 'coin0']);
  loot.drop(0, 6, 0);
  assert.equal(play(loot, 3, { x: 0, y: 14, z: 0, heading: 0 }), 0);
});

test('what is left fades away, and nothing is paid for it', () => {
  const { env, log } = world(), loot = createLoot(env);
  loot.drop(0, 6, 0);
  play(loot, LOOT.life + 0.5);
  assert.equal(loot.left, 0); assert.equal(log.paid, 0); assert.equal(log.put.size, 0);
});

test('more coins than there are: the oldest goes, never one on its way into the car', () => {
  const { env, log } = world(), loot = createLoot(env, { most: 3 }), at = () => { loot.draw(); return [...log.put.values()].map((c) => Math.round(c.x)).sort((a, b) => a - b); };
  loot.drop(0, 6, 0); play(loot, 1); loot.drop(20, 6, 0); play(loot, 1); loot.drop(40, 6, 0); play(loot, 1);
  play(loot, 0.5, { x: 0, y: 5, z: 0, heading: 0 }); // (the first is taken: its place is the newest now)
  loot.drop(60, 6, 0); play(loot, 1);
  loot.drop(80, 6, 0); play(loot, 0.1);
  assert.deepEqual(at(), [40, 60, 80]);
  // (one is on its way into the car as the next is thrown out)
  const paid = log.paid;
  loot.step(DT, { x: 40, y: 5, z: 0, heading: 0 });
  loot.drop(100, 6, 0);
  play(loot, 0.5, { x: 40, y: 5, z: 0, heading: 0 });
  assert.equal(log.paid, paid + LOOT.cents);
});

test('a wall throws a coin back', () => {
  const { env, log } = world({ blocked: (x) => x > 4 }), loot = createLoot(env);
  loot.drop(0, 6, 0, { vx: 9, vy: 5 });
  for (let i = 0; i < 240; i++) { loot.step(DT, FAR); loot.draw(); assert.ok(log.put.get(0).x < 4.2, 'at ' + log.put.get(0).x); }
});

test('the nearest in front of the car, for a driver who wants them all', () => {
  const { env } = world(), loot = createLoot(env);
  loot.drop(0, 6, 10); loot.drop(1, 6, -30); loot.drop(2, 6, -20);
  assert.deepEqual(loot.nearest({ x: 0, y: 5, z: 0, heading: 0 }), { x: 2, z: -20 });
  assert.equal(loot.nearest({ x: 0, y: 5, z: 50, heading: Math.PI }), null);
});

test('too few coins free: none at all; at the end they are given back', () => {
  assert.equal(createLoot(world({ free: 8 }).env, { most: 24 }), null);
  const { env, log } = world(), loot = createLoot(env);
  loot.drop(0, 6, 0); loot.end(); loot.end();
  assert.ok(log.freed >= 1); assert.equal(loot.left, 0);
  assert.equal(play(loot, 1, { x: 0, y: 5, z: 0, heading: 0 }), 0);
});
