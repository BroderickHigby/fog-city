// node --test waterfront/park-life/tumbled.spec-node.mjs
// A park figure keeps its shape between the rig's joints and the points of a tumble.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyDims, solvePose } from './rig.mjs';
import { sitBench, walk } from './moves.mjs';
import { jointsOf, pointsOf } from './tumbled.mjs';
import { standing, upright } from '../promenade/tumble.mjs';

const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('joints to points and back: the same person, at any place and heading', () => {
  const d = bodyDims({ height: 1.8 });
  for (const [heading, pose] of [[0, {}], [1.9, walk(d, .2)], [-2.4, sitBench(d)]]) {
    const at = { x: 40, y: 3, z: -7, heading }, j = solvePose(d, pose), k = jointsOf(pointsOf(j, d, at), d, at);
    for (const n of ['hipL', 'hipR', 'shL', 'shR', 'elL', 'elR', 'wrL', 'wrR', 'knL', 'knR', 'anL', 'anR']) assert.ok(far(j[n], k[n]) < 1e-9, n);
    assert.ok(far(j.neck, k.neck) < .04 && far(j.head, k.head) < .06, 'head and neck');
    for (const R of [k.Rp, k.Rc, k.Rh]) assert.ok(Math.abs(R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]) - 1) < 1e-6, 'a turn, not a mirror');
  }
});

test('a person on their feet in a tumble faces ahead, with the shoes on the ground', () => {
  const d = bodyDims({}), at = { x: 5, y: 1, z: 2, heading: .8 };
  const j = jointsOf(standing(5, 1, 2, .8), d, at);
  assert.ok(j.toL[2] < j.anL[2] - .15 && j.toR[2] < j.anR[2] - .15, 'toes ahead');
  assert.ok(Math.abs(j.anL[1] - .1) < .02 && j.head[1] > 1.5);
  for (let step = 0; step < 1; step += .1) for (const w of [{ x: 5, z: 2, heading: .8, v: 1.3, fall: { step } }, { x: 5, z: 2, heading: .8, v: 0, fall: { phase: 'mood', t: step * 2, mood: ['fist', 'hands', 'laugh'][step * 10 % 3 | 0] } }]) {
    const P = upright(w, 1);
    assert.ok(P.flat().every(Number.isFinite) && Math.min(P[11][1], P[13][1]) < 1.14 && Math.min(P[11][1], P[13][1]) > 1.05);
  }
});
