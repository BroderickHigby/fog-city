import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { readTreeGlb } from '../street-canopy/tree-crowns.js';
import { innerFoliage, closedCrown } from './inner-foliage.mjs';

const read = (name) => { const b = fs.readFileSync(new URL(`../../public/models/vegetation/${name}.glb`, import.meta.url)); return readTreeGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

/** Share of the crown's outline, seen from the side `turn`, that has no leaf in it. */
function gaps(geometries, turn) {
  const N = 40, seen = new Uint8Array(N * N), pts = [];
  for (const g of geometries) {
    const p = g.getAttribute('position'), ix = g.index;
    for (let i = 0; i < ix.count; i += 3) for (let a = 0; a <= 4; a++) for (let b = 0; a + b <= 4; b++) {
      const w = [a / 4, b / 4, 1 - (a + b) / 4], q = [0, 0, 0];
      for (let k = 0; k < 3; k++) { const v = ix.getX(i + k); q[0] += w[k] * p.getX(v); q[1] += w[k] * p.getY(v); q[2] += w[k] * p.getZ(v); }
      pts.push([q[0] * Math.cos(turn) + q[2] * Math.sin(turn), q[1]]);
    }
  }
  for (const [x, y] of pts) { const i = Math.floor((x / 6 + 0.5) * N), j = Math.floor((y - 5.4) / 5.4 * N); if (i >= 0 && i < N && j >= 0 && j < N) seen[j * N + i] = 1; }
  let inside = 0, open = 0;
  for (let i = 0; i < N; i++) { const js = []; for (let j = 0; j < N; j++) if (seen[j * N + i]) js.push(j); if (js.length) { inside += js.at(-1) - js[0] + 1; open += js.at(-1) - js[0] + 1 - js.length; } }
  return open / inside;
}

test('a cypress and a pine carry a closed crown, not a few pads apart; a broadleaf keeps its one layer', async () => {
  for (const [name, species] of [['conifer-cypress', 'cypress'], ['conifer-pine', 'pine']]) {
    const [full, light] = await Promise.all([read(name), read(name + '_lod1')]);
    const inner = innerFoliage(light.leaves, species, 10.5);
    assert.equal(inner, innerFoliage(light.leaves, species, 10.5), 'made once');
    assert.ok(inner.index.count / 3 < 3000, `${inner.index.count / 3} triangles`);
    for (const turn of [0, 1, 2]) {
      const before = gaps([full.leaves, light.leaves], turn), after = gaps([full.leaves, inner], turn);
      assert.ok(after < 0.1 && (species === 'pine' || after < before * 0.75), `${name} from ${turn}: ${before.toFixed(2)} open before, ${after.toFixed(2)} now`);
    }
  }
  const round = (await read('broadleaf-round_lod1')).leaves;
  assert.equal(innerFoliage(round, 'round', 8), round);
});

test('a street conifer has the closed crown in one mesh, darker inside, and clear of a truck below', async () => {
  for (const [name, species] of [['conifer-cypress', 'cypress'], ['conifer-pine', 'pine']]) {
    const [full, light] = await Promise.all([read(name), read(name + '_lod1')]);
    const crown = closedCrown(full.leaves, light.leaves, species, 10.5), n = full.leaves.getAttribute('position').count, color = crown.getAttribute('color');
    crown.computeBoundingBox();
    assert.ok(crown.boundingBox.min.y > 4.4, `${name} leaves from ${crown.boundingBox.min.y} m`);
    const mean = (from, to) => { let s = 0; for (let i = from; i < to; i++) s += color.getY(i); return s / (to - from); };
    assert.ok(mean(n, color.count) < mean(0, n) * 0.85, 'the inside is darker');
    assert.ok(gaps([crown], 0) < 0.1);
  }
});
