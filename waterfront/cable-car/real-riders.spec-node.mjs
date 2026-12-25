// The people of the nearest cable car as real bodies: everybody of the layout has a pose with feet or a seat where the car has one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { riderLayout } from './index.js';
import { footOf, poleFor, riderPose, toOwn, shownFrom, RIDERS_M, RIDERS_MAX } from './real-riders.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';

test('every rider and the crew sit on the bench or stand on the car, and move a little', () => {
  for (let car = 1; car <= 6; car++) {
    const layout = riderLayout(car);
    assert.ok(layout.length + 3 <= RIDERS_MAX, `car ${car}: ${layout.length} people`);
    for (const [k, [kind, x, y, z, yaw, role]] of layout.entries()) {
      const d = bodyDims({ height: 1.6 + 0.02 * (k % 12) }), foot = footOf(kind, y);
      const pole = role === 'board' ? toOwn(poleFor(x, y, z), { wx: x, wy: y, wz: z, wh: -yaw }) : null;
      const at = (t) => solvePose(d, riderPose(d, kind, role, t, 71000 + k, pole));
      const a = at(1), b = at(3);
      if (kind === 'sit') {
        assert.ok(Math.abs(foot + a.P[1] - 1.205) < 0.03, `${role} sits at ${foot + a.P[1]}`);
        assert.ok(foot + Math.min(a.anL[1], a.anR[1]) > 0.5, 'feet over the running board');
      } else assert.ok(Math.abs(Math.min(a.anL[1], a.anR[1]) - d.ankleY) < 0.03, `${role} stands on the boards`);
      if (role === 'board') {
        const hand = pole[0] > 0 ? a.wrR : a.wrL, away = Math.hypot(hand[0] - pole[0], hand[2] - pole[2]);
        assert.ok(away < 0.14, `the hand is ${away.toFixed(2)} m from the pole at ${z}`);
      }
      const moved = Math.hypot(...a.head.map((v, i) => v - b.head[i])) + Math.hypot(...a.toL.map((v, i) => v - b.toL[i])) + Math.abs(a.Rh[0] - b.Rh[0]) + Math.abs(a.Rh[2] - b.Rh[2]);
      assert.ok(moved > 1e-4, `${role} is frozen`);
    }
  }
});

test('the crew at the turntable walk: their feet come off the ground in turn', () => {
  const d = bodyDims({}), low = [];
  for (let t = 0; t < 2; t += 0.05) { const j = solvePose(d, riderPose(d, 'stand', 'pusher', t, 0)); low.push(j.anL[1] - j.anR[1]); }
  assert.ok(Math.max(...low) > 0.05 && Math.min(...low) < -0.05);
});

test('the simple people leave the car in the same picture in which the real ones come', () => {
  assert.equal(shownFrom({ x: RIDERS_M - 0.01, y: 3, z: 0 }, [0, 0]), true);
  assert.equal(shownFrom({ x: RIDERS_M + 0.01, y: 3, z: 0 }, [0, 0]), false);
});
