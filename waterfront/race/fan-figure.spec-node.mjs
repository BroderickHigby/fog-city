import assert from 'node:assert/strict';
import test from 'node:test';
import { Figures, lookFor } from '../park-life/figures.js';
import { bodyDims, rand, solvePose } from '../park-life/rig.mjs';
import { fanPose } from './fans.mjs';
import { drawFan } from './fan-figure.js';

const ACTIONS = ['wave', 'cheer', 'clap', 'airGuitar', 'robot', 'raiseRoof', 'sign'];
const counts = (figures) => Object.fromEntries(Object.entries(figures.m).map(([k, e]) => [k, e.n]));
const column = (e, i, c) => Array.from(e.mesh.instanceMatrix.array.slice(i * 16 + c * 4, i * 16 + c * 4 + 3));

function fan(seed, action) {
  const d = bodyDims({ height: 1.54 + .38 * rand(seed, 10), build: 2 * rand(seed, 11) - 1 });
  const m = { kind: 'adult', role: 'visitor', seed, d };
  const f = { x: 10, y: .15, z: -20, heading: 1.1, seed, action };
  const joints = solvePose(d, fanPose(f, d, 3.7 + seed % 5, { x: 14, z: -31 }));
  return { f, d, joints, look: lookFor(m) };
}

test('the fan figure spends no more instances than the park figure it replaces, on the same meshes', () => {
  for (let seed = 1; seed < 400; seed += 7) for (const action of ACTIONS) {
    const { f, d, joints, look } = fan(seed * 2654435761 >>> 0, action);
    const park = new Figures(1), mine = new Figures(1);
    park.begin(); park.person([f.x, f.y, f.z], f.heading, joints, d, look);
    mine.begin(); drawFan(mine, [f.x, f.y, f.z], f.heading, joints, d, look);
    const a = counts(park), b = counts(mine);
    // One Figures holds 11 limbs and 9 balls a person: nothing is dropped at the budget's last fan.
    assert.ok(b.limb <= 11 && b.limb <= a.limb, 'limbs ' + b.limb);
    assert.ok(b.ball <= 9 && b.ball <= a.ball, 'balls ' + b.ball);
    for (const key of ['head', 'torso', 'shoe', 'skate', 'skirt', 'cone']) assert.equal(b[key], a[key], key);
    assert.equal(b.hair0 + b.hair1 + b.hair2, 1, 'every fan has hair: a bare scalp reads as a mannequin');
    for (const key in mine.m) for (let i = 0; i < mine.m[key].n * 16; i++) assert.ok(Number.isFinite(mine.m[key].mesh.instanceMatrix.array[i]), key);
  }
});

test('feet stay where the park figure plants them: same shoe position and direction', () => {
  for (let seed = 3; seed < 300; seed += 11) for (const action of ACTIONS) {
    const { f, d, joints, look } = fan(seed * 40503, action);
    const park = new Figures(1), mine = new Figures(1);
    park.begin(); park.person([f.x, f.y, f.z], f.heading, joints, d, look);
    mine.begin(); drawFan(mine, [f.x, f.y, f.z], f.heading, joints, d, look);
    const key = look.skates ? 'skate' : 'shoe';
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(column(mine.m[key], i, 3), column(park.m[key], i, 3));
      assert.deepEqual(column(mine.m[key], i, 2), column(park.m[key], i, 2));
      // The sole rests on the walk, not above or through it.
      assert.ok(Math.abs(column(mine.m[key], i, 3)[1] - f.y) < .04, 'sole height ' + (column(mine.m[key], i, 3)[1] - f.y));
    }
  }
});

test('joints do not stand proud of the limbs, and each hand lies past its wrist along the forearm', () => {
  const size = (e, i) => Math.hypot(...column(e, i, 0));
  for (let seed = 5; seed < 300; seed += 13) for (const action of ACTIONS) {
    const { f, d, joints, look } = fan(seed * 7919, action);
    const mine = new Figures(1);
    mine.begin(); drawFan(mine, [f.x, f.y, f.z], f.heading, joints, d, look);
    const limb = mine.m.limb, ball = mine.m.ball;
    // Order drawn: neck, then per arm (upper, fore), then per leg (thigh, calf); balls per arm (shoulder, elbow, hand), per leg (knee).
    for (const arm of [0, 1]) {
      const upper = size(limb, 1 + arm * 2), fore = size(limb, 2 + arm * 2);
      assert.ok(size(ball, arm * 3) <= upper * 1.03, 'shoulder inside the sleeve');
      assert.ok(size(ball, arm * 3 + 1) <= Math.max(upper * .82, fore) * 1.001, 'elbow flush');
      // The hand: thin across the palm, longest along the forearm, centred beyond the wrist.
      const hand = arm * 3 + 2, along = column(ball, hand, 1), centre = column(ball, hand, 3);
      const start = column(limb, 2 + arm * 2, 3), reach = column(limb, 2 + arm * 2, 1);
      const wrist = start.map((v, i) => v + reach[i]), forearm = Math.hypot(...reach);
      const past = centre.reduce((sum, v, i) => sum + (v - wrist[i]) * reach[i] / forearm, 0);
      assert.ok(past > .04 && past < .12, 'hand ' + past + ' m past the wrist');
      assert.ok(Math.hypot(...along) > 1.8 * size(ball, hand) && size(ball, hand) > 1.5 * Math.hypot(...column(ball, hand, 2)), 'a flat hand, not a ball');
    }
    for (const leg of [0, 1]) {
      const thigh = size(limb, 5 + leg * 2), calf = size(limb, 6 + leg * 2);
      assert.ok(size(ball, 6 + leg) <= Math.max(thigh * .82, calf) * 1.03, 'knee flush');
      assert.ok(thigh > .07 && thigh < .12, 'an adult thigh: ' + thigh);
    }
  }
});

test('sleeves and trouser legs face outwards: no instance is mirrored', () => {
  const det = (a, o) => a[o] * (a[o + 5] * a[o + 10] - a[o + 6] * a[o + 9]) - a[o + 4] * (a[o + 1] * a[o + 10] - a[o + 2] * a[o + 9]) + a[o + 8] * (a[o + 1] * a[o + 6] - a[o + 2] * a[o + 5]);
  for (let seed = 9; seed < 300; seed += 17) for (const action of ACTIONS) {
    const { f, d, joints, look } = fan(seed * 104729, action);
    const mine = new Figures(1);
    mine.begin(); drawFan(mine, [f.x, f.y, f.z], f.heading, joints, d, look);
    for (const key in mine.m) for (let i = 0; i < mine.m[key].n; i++) {
      assert.ok(det(mine.m[key].mesh.instanceMatrix.array, i * 16) > 0, key + ' ' + i + ' is drawn inside out');
    }
  }
});
