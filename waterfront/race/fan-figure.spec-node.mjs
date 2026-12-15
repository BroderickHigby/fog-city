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

test('a detailed fan: shoulder lines and hems are extra limbs written last, inside the capacity the view allots', async () => {
  const { DETAIL_LIMBS, PLAIN_LIMBS, detailCount } = await import('./fan-figure.js');
  const det = (a, o) => a[o] * (a[o + 5] * a[o + 10] - a[o + 6] * a[o + 9]) - a[o + 4] * (a[o + 1] * a[o + 10] - a[o + 2] * a[o + 9]) + a[o + 8] * (a[o + 1] * a[o + 6] - a[o + 2] * a[o + 5]);
  let hems = 0;
  for (let seed = 2; seed < 400; seed += 7) for (const action of ACTIONS) {
    const { f, d, joints, look } = fan(seed * 2246822519 >>> 0, action);
    const base = new Figures(2), mine = new Figures(2);
    base.begin(); drawFan(base, [f.x, f.y, f.z], f.heading, joints, d, look);
    mine.begin(); drawFan(mine, [f.x, f.y, f.z], f.heading, joints, d, look, true);
    const a = counts(base), b = counts(mine);
    assert.equal(a.limb, PLAIN_LIMBS);
    const want = PLAIN_LIMBS + 2 + (look.shortSleeve ? 2 : 0) + (look.shorts && !look.skirt ? 2 : 0);
    assert.equal(b.limb, want);
    assert.ok(b.limb <= DETAIL_LIMBS);
    if (b.limb > PLAIN_LIMBS + 2) hems++;
    for (const key in a) if (key !== 'limb') assert.equal(b[key], a[key], key + ': detail adds limbs only');
    // The base limbs keep their place, start and width; a hemmed one is only shorter.
    for (let i = 0; i < PLAIN_LIMBS; i++) {
      assert.deepEqual(column(mine.m.limb, i, 3), column(base.m.limb, i, 3));
      assert.deepEqual(column(mine.m.limb, i, 0), column(base.m.limb, i, 0));
      assert.ok(Math.hypot(...column(mine.m.limb, i, 1)) <= Math.hypot(...column(base.m.limb, i, 1)) + 1e-9);
    }
    const end = (e, i) => column(e, i, 3).map((v, k) => v + column(e, i, 1)[k]);
    const near = (p, q, tol, what) => assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < tol, what);
    let x = PLAIN_LIMBS;
    for (const arm of [0, 1]) {
      // The shoulder line starts at the arm's root, in the shirt's colour, and runs in and up to the neck.
      near(column(mine.m.limb, x, 3), column(mine.m.limb, 1 + arm * 2, 3), 1e-9, 'shoulder line starts at the shoulder');
      near(end(mine.m.limb, x), column(mine.m.limb, 0, 3), .09, 'and ends by the base of the neck');
      assert.deepEqual(Array.from(mine.m.limb.mesh.instanceColor.array.slice(x * 3, x * 3 + 3)), Array.from(mine.m.torso.mesh.instanceColor.array.slice(0, 3)));
      x++;
      if (look.shortSleeve) {
        // Bare arm: begins inside the sleeve, narrower than it, ends at the elbow where the forearm starts.
        near(end(mine.m.limb, x), column(mine.m.limb, 2 + arm * 2, 3), 1e-4, 'bare arm ends at the elbow');
        assert.ok(Math.hypot(...column(mine.m.limb, x, 0)) < Math.hypot(...column(mine.m.limb, 1 + arm * 2, 0)));
        assert.ok(Math.hypot(...column(mine.m.limb, 1 + arm * 2, 1)) > Math.hypot(...column(base.m.limb, 1 + arm * 2, 1)) * .5, 'the sleeve covers where the bare arm starts');
        x++;
      }
    }
    for (let i = 0; i < b.limb; i++) assert.ok(det(mine.m.limb.mesh.instanceMatrix.array, i * 16) > 0, 'limb ' + i + ' is drawn inside out');
  }
  assert.ok(hems > 20, 'some fans in the sample wear short sleeves or shorts');
  // The view's allowance: detailed fans at the most limbs, the rest plain, never past 11 a person.
  for (const budget of [32, 60]) {
    const n = detailCount(budget);
    assert.ok(n >= 6 && n * DETAIL_LIMBS + (budget - n) * PLAIN_LIMBS <= budget * 11, budget + ': ' + n);
  }
});

test('the fans\' own shells, head and long hair keep the meshes, the vertex layout and the facing of the shared ones', async () => {
  const { dressFigures } = await import('./fan-figure.js');
  const stock = new Figures(1), mine = dressFigures(new Figures(1));
  assert.deepEqual(Object.keys(mine.m), Object.keys(stock.m));
  for (const key in mine.m) {
    const a = stock.m[key].mesh, b = mine.m[key].mesh;
    assert.equal(b.material, mine.m[key === 'hair1' ? 'hair0' : key === 'head' ? 'torso' : key].mesh.material);
    assert.deepEqual(Object.keys(b.geometry.attributes).sort(), Object.keys(a.geometry.attributes).sort(), key);
    assert.equal(b.geometry.index, null, key);
  }
  // Every shell triangle faces outwards (the stock skirt's rings run downwards and face in).
  for (const key of ['torso', 'hips', 'skirt']) {
    const p = mine.m[key].mesh.geometry.getAttribute('position');
    let out = 0, total = 0;
    for (let i = 0; i < p.count; i += 3) {
      const A = [p.getX(i), p.getY(i), p.getZ(i)], B = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)], C = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)];
      const n = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])];
      const mid = [(A[0] + B[0] + C[0]) / 3, 0, (A[2] + B[2] + C[2]) / 3];
      if (Math.abs(n[1]) > .98 * Math.hypot(...n)) continue; // caps
      total++; if (n[0] * mid[0] + n[2] * mid[2] > 0) out++;
    }
    assert.equal(out, total, key);
  }
  // Long hair falls behind the head (+z; the face is -z), not over the face.
  const hair = mine.m.hair1.mesh.geometry.getAttribute('position');
  for (let i = 0; i < hair.count; i++) if (hair.getY(i) < -.9) assert.ok(hair.getZ(i) > -.75, 'hair below the chin at z ' + hair.getZ(i));
  let behind = 0;
  for (let i = 0; i < hair.count; i++) if (hair.getY(i) < -1.2 && hair.getZ(i) > .5) behind++;
  assert.ok(behind > 0);
  // The face: dark eyes on the front half, level with the middle of the head.
  const head = mine.m.head.mesh.geometry, hp = head.getAttribute('position'), hc = head.getAttribute('color');
  let eyes = 0;
  for (let i = 0; i < hp.count; i++) if (hc.getX(i) < .2) { eyes++; assert.ok(hp.getZ(i) < -.85 && Math.abs(hp.getY(i)) < .15); }
  assert.ok(eyes > 0);
});
