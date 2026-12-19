// The cab's progress on a route that comes back over a street it passed before (route-progress.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePath, projectOnPath } from '../src/sim/roads.ts';
import { trackOnPath, trackRoute } from './route-progress.mjs';

// East 100 m along z = 0, round a block (north, west, south), then east again over the same street: a loop.
const pts = [[0, 0], [100, 0], [100, -60], [50, -60], [50, 0], [150, 0]];
const path = makePath(pts.map((p) => p[0]), pts.map((p) => p[1]));
// (the second pass over x 50..100, z 0 starts at 100 + 60 + 50 + 60 = 270 m)

test('the cab that comes round the loop stays on its second pass', () => {
  // At x 70 on the second pass the whole path's nearest point is the first pass (s 70).
  assert.equal(Math.round(projectOnPath(path, 70, 0.5).s), 70);
  const p = trackOnPath(path, 70, 0.5, 285);
  assert.equal(Math.round(p.s), 290);
  assert.ok(p.dist < .6);
  // and frame by frame from the corner on to the end
  let s = 268;
  for (let x = 50; x <= 150; x += 2) { s = trackOnPath(path, x, .3, s).s; assert.ok(Math.abs(s - (270 + x - 50)) < .5, `x ${x}: ${s}`); }
});

test('the first pass is still the first pass', () => {
  assert.equal(Math.round(trackOnPath(path, 70, .5, 66).s), 70);
});

test('a cab put somewhere else (a reset, a new route) takes the nearest point of the whole route', () => {
  assert.equal(Math.round(trackOnPath(path, 100, -30, 40).s), 130);
  assert.equal(Math.round(trackOnPath(path, 70, .5, undefined).s), 70);
  assert.equal(Math.round(trackOnPath(path, 70, .5, NaN).s), 70);
});

test('a route without a path uses its own nearest()', () => {
  assert.deepEqual(trackRoute({ nearest: () => ({ s: 3, d: 0, dist: 1 }) }, 0, 0, 10), { s: 3, d: 0, dist: 1 });
  assert.equal(Math.round(trackRoute({ path }, 70, .5, 285).s), 290);
});

// A route that leaves a corner up one street, goes round a loop and comes back through the same corner along
// another street (the Ballpark fare: up Essex St from Harrison St, round 676 m, back down Harrison).
const corner = [[0, 0], [0, -60], [200, -60], [200, 0], [0, 0], [-100, 0]];
const loop = makePath(corner.map((p) => p[0]), corner.map((p) => p[1]));
// (the second pass reaches the corner at 60 + 200 + 60 + 200 = 520 m)

test('a cab that swings wide at the corner on its second pass keeps it, though the first pass is nearer', () => {
  // 7.5 m off its own pass, 2 m from the first one, which starts at the corner
  const p = trackOnPath(loop, -2, -7.5, 518);
  assert.equal(Math.round(p.s), 522);
  assert.equal(Math.round(projectOnPath(loop, -2, -7.5).s), 8, 'the whole route\'s nearest point is the first pass');
});

test('a cab that really turned up the first street takes that pass once it is well away from its own', () => {
  assert.equal(Math.round(trackOnPath(loop, .5, -30, 522).s), 30);
});
