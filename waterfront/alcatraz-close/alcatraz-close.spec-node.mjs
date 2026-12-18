// Alcatraz close detail: cost, placement on the far island, and the Node fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cellhouseFacades, dockSign, towerBand, surfBand, seabirds, fogRing, DOCK_SIGN } from './parts.mjs';
import { attachAlcatrazClose } from './index.js';
import { alcatrazGround, ALCATRAZ_FRAME } from '../art/alcatraz.js';

const tris = (d) => d.index.length / 3;
const ok = (d) => d.position.length / 3 === d.uv.length / 2 && d.color.length === d.position.length && d.index.every((i) => i * 3 < d.position.length);

test('the close layer stays small: under 6k triangles in all', () => {
  const f = cellhouseFacades(), s = dockSign();
  const parts = [f.wall, f.glass, f.lit, s.body, s.front, towerBand(), surfBand()];
  assert.ok(parts.every(ok), 'every part fills position, uv, colour and a valid index');
  const total = parts.reduce((a, d) => a + tris(d), 0);
  assert.ok(total < 6000, `${total} triangles`);
  assert.ok(tris(f.glass) + tris(f.lit) >= 2 * (48 + 4 * 3 * 2 + 13 * 3), 'every window has its glass');
});

test('facades stand on the cellhouse plateau and the sign on Building 64', () => {
  const f = cellhouseFacades();
  for (let i = 1; i < f.wall.position.length; i += 3) assert.ok(f.wall.position[i] > 39 && f.wall.position[i] < 56);
  // The sign hangs above the dock apron (4.6 m) at the second and third floors.
  assert.ok(DOCK_SIGN.y0 > 4.6 && DOCK_SIGN.y1 < 4.6 + 17);
});

test('surf lies on the water all round the island; birds and fog surround it', () => {
  const s = surfBand();
  for (let i = 1; i < s.position.length; i += 3) assert.ok(Math.abs(s.position[i] - .16) < 1e-6);
  const b = seabirds();
  assert.ok(b.sit.length > 0 && b.fly.length > 0);
  for (const p of b.fly) assert.ok(p.y > 15, 'flying gulls are in the air');
  for (const p of b.sit) {
    const [u, v] = ALCATRAZ_FRAME.toIsland(p.x, p.z);
    assert.ok(Math.abs(p.y - .15 - alcatrazGround(u, v)) < .01, 'perched gulls stand on the ground');
  }
  const sides = new Set(fogRing().map((p) => { const [u, v] = ALCATRAZ_FRAME.toIsland(p.x, p.z); return (u > 0) + 2 * (v > 0); }));
  assert.equal(sides.size, 4, 'fog on every side of the island');
});

test('in Node (no document) the hook does nothing', () => {
  const mesh = { onBeforeRender: null };
  assert.equal(attachAlcatrazClose(mesh, {}), null);
  assert.equal(mesh.onBeforeRender, null);
});
