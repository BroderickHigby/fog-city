// Where two tiles meet, both have the same heights, also where the triangles on their rims are large; and flat ground is not cut into small ones.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { heightOnField } from '../../src/sim/world.ts';
import { levelTile } from './index.mjs';
import { flatten, HALVES } from './surface.mjs';

const ground = (a, b) => { const id = `t${a}_${b}`; return levelTile({ ...JSON.parse(readFileSync(new URL(`../../public/tiles/sf/${id}.collider.json`, import.meta.url))), tileId: id }).ground; };
/** Triangles of a level tile: 2 for each square, of 10, 5 or 2.5 m. */
const triangles = sizes => sizes.reduce((n, s) => n + (s === 4 ? .5 : s === 2 ? 2 : 8), 0);
const N = 2 * HALVES + 1;

test('level tiles on the hills and by the water meet without a gap', () => {
  const tiles = new Map();
  for (let a = -6; a <= -1; a++) for (let b = -3; b <= 2; b++) tiles.set(`${a},${b}`, ground(a, b));
  let pairs = 0, large = 0;
  for (const [key, g] of tiles) {
    const [a, b] = key.split(',').map(Number);
    for (let i = 0; i < HALVES; i++) if (g.sizes?.[i] === 4) large++; // (a tile by the bridge has a lattice of its own)
    for (const [da, db] of [[1, 0], [0, 1]]) {
      const next = tiles.get(`${a + da},${b + db}`);
      if (!next) continue;
      pairs++;
      for (let q = 0; q <= 500; q += 1.25) {
        const x = da ? (a + 1) * 500 : a * 500 + q, z = db ? (b + 1) * 500 : b * 500 + q;
        const gap = Math.abs(heightOnField(g, x, z) - heightOnField(next, x, z));
        assert.ok(gap < .001, `${gap.toFixed(3)} m between two tiles at ${x}, ${z}`);
      }
    }
  }
  assert.equal(pairs, 60);
  assert.ok(large > 36 * HALVES * .4, `${large} large cells on the rims`);
});

test('flat ground gets large triangles up to the rim of its tile, and a rim that is not straight keeps the small ones', () => {
  const flat = new Float32Array(N * N).fill(5);
  assert.equal(triangles(flatten(flat, flat.slice())), 5000);
  const bump = new Float32Array(N * N).fill(5);
  bump[42] = 5.5; // (on the rim: 105 m from the corner)
  const sizes = flatten(bump, new Float32Array(N * N));
  assert.equal(bump[42], 5.5);
  assert.deepEqual([sizes[20], sizes[21], sizes[HALVES + 20], sizes[18], sizes[22]], [1, 1, 1, 4, 4]);
});
