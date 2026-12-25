// The bathers as real people (EVALS.md 17 to 20).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { outfitOf } from '../park-life/near-bodies.js';
import { batherLook } from './bathers.js';
import { swimLook } from './life.js';
import { CLOSE, nearest, standsIn } from './near.mjs';
import { X, Y, Z } from './site.mjs';

const CAST = 38;
const glb = readFileSync(new URL('./bathers.glb', import.meta.url));
const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));

test('at least eight different people bathe, and no two neighbors are alike', () => {
  const people = Array.from({ length: CAST }, (_, i) => batherLook(i));
  const face = p => outfitOf({ kind: 'adult', seed: p.seed });
  assert.ok(new Set(people.map(face)).size >= 8);
  assert.ok(new Set(people.map(p => p.suit)).size >= 4);
  assert.ok(new Set(people.map(p => p.hand.join())).size >= 6, 'skin');
  for (let i = 1; i < CAST; i++) assert.notEqual(face(people[i]), face(people[i - 1]), `bather ${i}`);
  // The two of a pair who tread water together are six apart.
  for (let i = 18; i < 24; i++) assert.notEqual(face(people[i]), face(people[i + 6]), `pair ${i}`);
});

test('a bather keeps sex, suit, skin and hair from far to near', () => {
  for (let i = 0; i < CAST; i++) {
    const near = batherLook(i), far = swimLook(i);
    assert.equal(far.skirt, near.woman);
    assert.deepEqual(far.torso, near.suit.wool);
    assert.deepEqual(far.skin, near.skin);
    assert.deepEqual(far.hair, near.hair);
    assert.equal(/Female/.test(outfitOf({ kind: 'adult', seed: near.seed })), near.woman);
  }
});

test('the sculpted bodies are small files that bend at every joint', () => {
  assert.ok(glb.length < 260_000, `${glb.length} bytes`);
  const bodies = json.nodes.filter(n => n.mesh !== undefined);
  assert.deepEqual(bodies.map(n => n.name).sort(), ['man', 'woman']);
  for (const body of bodies) {
    const { attributes, indices } = json.meshes[body.mesh].primitives[0];
    assert.ok(json.accessors[indices].count / 3 <= 11_000);
    assert.ok('_JOINT' in attributes && '_WEIGHT' in attributes);
    for (const part of ['UpperArm', 'Forearm', 'Thigh', 'Calf', 'Foot'])
      for (const side of ['L', 'R']) assert.ok(body.extras.bones.some(b => b.includes(`${side} ${part}`) || b.includes(`${side}_${part}`)), `${side} ${part}`);
  }
});

const eye = { position: { x: X, y: Y + .9, z: Z }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
const person = (wx, wz) => ({ m: {}, wx, wy: 0, wz });

test('real bodies go to the close people first, also behind the camera, then to those in view', () => {
  const behind = person(0, 12), ahead = person(0, -25), farBehind = person(0, 24), away = person(0, -60);
  assert.deepEqual(nearest([away, farBehind, ahead, behind], eye, 40), [behind, ahead, farBehind]);
  const crowd = Array.from({ length: 15 }, (_, i) => person(i, -5));
  assert.equal(nearest([...crowd, ahead], eye, 40, 12).length, 15);
});

test('nobody within 50 feet of the player is drawn as a simple figure while their body loads', () => {
  const close = person(0, -CLOSE + 1), far = person(0, -CLOSE - 1);
  nearest([close, far], eye, 40);
  const none = new Set();
  assert.equal(standsIn(far, none, 12, .02), true);
  assert.equal(standsIn(close, none, 12, .02), false);
  assert.equal(standsIn(close, new Set([close]), 12, .02), false);
  // A body that never comes must not leave a gap for ever.
  let seconds = 0;
  while (!standsIn(close, none, 12, .1) && seconds < 60) seconds += .1;
  assert.ok(seconds > 5 && seconds < 15, `${seconds}`);
});
