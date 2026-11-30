// Alcatraz in the far-land mesh: budget, outline, skyline and winding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toLocal } from '../../src/geo/project.ts';
import { alcatrazHeight, pushAlcatraz } from './alcatraz.js';
import { buildLandGeometry, LANDMASSES } from './landforms.js';

const build = () => { const out = { positions: [], normals: [], albedo: [], shade: [], index: [] }; pushAlcatraz(out); return out; };

test('Alcatraz stays inside its triangle budget and fills every attribute', () => {
  const out = build(), verts = out.positions.length / 3;
  assert.ok(out.index.length / 3 < 16000, `${out.index.length / 3} triangles`);
  assert.equal(out.normals.length, verts * 3);
  assert.equal(out.albedo.length, verts * 3);
  assert.equal(out.shade.length, verts);
  assert.ok(out.index.every((i) => i >= 0 && i < verts), 'every index points at a vertex');
  assert.ok(out.albedo.every((c) => c >= 0 && c <= 1) && out.shade.every((s) => s > .5 && s < 1.2));
});

test('the island has its real size, summit and open water around it', () => {
  const out = build();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, top = -Infinity;
  for (let i = 0; i < out.positions.length; i += 3) {
    if (out.positions[i + 1] < .3) continue;
    minX = Math.min(minX, out.positions[i]); maxX = Math.max(maxX, out.positions[i]);
    minZ = Math.min(minZ, out.positions[i + 2]); maxZ = Math.max(maxZ, out.positions[i + 2]);
    top = Math.max(top, out.positions[i + 1]);
  }
  const long = Math.hypot(maxX - minX, maxZ - minZ);
  assert.ok(long > 480 && long < 640, `long axis ${long.toFixed(0)} m`);
  const summit = toLocal(37.8268, -122.4229);
  assert.ok(Math.abs(alcatrazHeight(summit.x, summit.z) - 41) < 3, 'the cellhouse plateau is 41 m');
  // The water tower (about 29 m on a 31 m shelf) and the lighthouse stand above the cellhouse roof.
  assert.ok(top > 58 && top < 75, `skyline top ${top.toFixed(1)} m`);
  for (const [lat, lon] of [[37.8240, -122.4180], [37.8300, -122.4290], [37.8235, -122.4245]]) {
    const p = toLocal(lat, lon);
    assert.ok(alcatrazHeight(p.x, p.z) < -1, `${lat},${lon} is water`);
  }
});

test('ground triangles face up and the landforms carry the island in the one mesh', () => {
  const out = build(), p = out.positions;
  let down = 0, ground = 0;
  for (let t = 0; t < out.index.length; t += 3) {
    const [a, b, c] = [out.index[t] * 3, out.index[t + 1] * 3, out.index[t + 2] * 3];
    if (out.normals[a + 1] < .5 || out.normals[b + 1] < .5 || out.normals[c + 1] < .5) continue;
    const ny = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
    ground++;
    if (ny <= 0) down++;
  }
  assert.ok(ground > 5000 && down === 0, `${down} of ${ground} level triangles face down`);
  const land = buildLandGeometry(LANDMASSES.filter((m) => m.id === 'alcatraz'));
  assert.equal(land.attributes.aShade.count, land.attributes.position.count);
});
