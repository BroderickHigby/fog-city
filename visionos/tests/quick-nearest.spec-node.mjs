// The ways' nearest point answered from cells (core/quick-nearest.mjs) is the game's own answer:
// route.mjs makeRoute's `nearest`, src/sim/roads.ts projectOnPath reading every piece of the line,
// to the bit, at every vertex and either side of it, on a lattice out to 200 m either side of each
// way, either side of the cells' lines, at random out to 600 m and at points that are not numbers.
// The drive itself uses it on the course and the park ride's way, and on a ride's own way once
// the cab is sent along it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { quickNearest, NEAREST } from '../core/quick-nearest.mjs';
import { projectOnPath, makePath } from '../../src/sim/roads.ts';
import { SLICE_FILE } from '../tools/export-slice.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

test('the nearest point of each way, from cells, is projectOnPath\'s to the bit', () => {
  const core = createDriveCore(sliceText);
  // (the drive's own course, the park ride's way, and the course list's Fisherman's Wharf sprint)
  assert.deepEqual(core.ways.map((way) => way.id), ['course', 'park', 'wharf']);
  let asked = 0, far = 0;
  for (const way of core.ways) {
    const path = way.route.path, quick = quickNearest(path);
    // (the drive's own way answers from its cells)
    assert.ok(way.route.nearest.held > path.xs.length, `${way.id}: the drive's way answers from cells`);
    const same = (x, z) => {
      asked++;
      const want = projectOnPath(path, x, z), got = quick(x, z);
      if (!(want.dist < 300)) far++;
      if (!Object.is(got.s, want.s) || !Object.is(got.d, want.d) || !Object.is(got.dist, want.dist) || Object.keys(got).join() !== Object.keys(want).join())
        assert.fail(`${way.id} at ${x}, ${z}: ${JSON.stringify(got)} from the cells, ${JSON.stringify(want)} from the line`);
    };
    // every vertex, and either side of it (where two pieces meet and are about as near)
    for (let i = 0; i < path.xs.length; i++) for (const e of [-1e-9, 0, 1e-9, 0.5, 3]) for (const f of [-1e-9, 0, 1e-9, -2, 7]) same(path.xs[i] + e, path.zs[i] + f);
    // along the line every 1.3 m, out to 200 m either side
    for (let s = 0; s <= way.route.length; s += 1.3) for (const off of [-200, -120, -60, -30, -14, -8, -4, -2, -1, -0.3, 0, 0.3, 1, 2, 4, 8, 14, 30, 60, 120, 200]) {
      const p = way.route.at(s, off);
      same(p.x, p.z);
    }
    // either side of the cells' lines by each piece's middle
    for (let i = 0; i + 1 < path.xs.length; i++) {
      const mx = (path.xs[i] + path.xs[i + 1]) / 2, mz = (path.zs[i] + path.zs[i + 1]) / 2, c = NEAREST.cellM;
      for (const k of [-2, -1, 0, 1, 2]) for (const eps of [-1e-9, 0, 1e-9]) {
        same((Math.floor(mx / c) + k) * c + eps, mz);
        same(mx, (Math.floor(mz / c) + k) * c + eps);
      }
    }
    // at random out to 600 m of a vertex
    let seed = 20261223;
    const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let k = 0; k < 150000; k++) {
      const i = Math.floor(random() * path.xs.length);
      same(path.xs[i] + (random() - 0.5) * 1200, path.zs[i] + (random() - 0.5) * 1200);
    }
    // and where the loop answers itself: far off, not a number
    for (const [x, z] of [[NaN, 0], [0, NaN], [Infinity, 0], [-Infinity, -Infinity], [1e12, 5], [-1e5, -1e5]]) same(x, z);
  }
  assert.ok(asked > 400000 && far > 1000, `${asked} points asked, ${far} of them 300 m or more off the line`);
});

test('a line of a few points, or with a piece of no length, is answered as the loop answers it', () => {
  const lines = [
    makePath([5], [7]),
    makePath([0, 10], [0, 0]),
    makePath([0, 10, 10, 20, 20, 30, 35, 40, 41], [0, 0, 0, 5, 5, 5, -3, -3, 9]),
    makePath([0, 3, 6, 9, 12, 15, 18, 21, 24, 27], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  ];
  for (const path of lines) {
    const quick = quickNearest(path);
    for (let x = -30; x <= 70; x += 0.7) for (let z = -30; z <= 40; z += 0.9) {
      const want = projectOnPath(path, x, z), got = quick(x, z);
      assert.ok(Object.is(got.s, want.s) && Object.is(got.d, want.d) && Object.is(got.dist, want.dist), `${path.xs.length} points at ${x}, ${z}`);
    }
  }
});
