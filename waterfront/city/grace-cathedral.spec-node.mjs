import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { TOWER_TOP, cathedralMesh, dressCathedral, fitShape } from './grace-cathedral.mjs';

// The land in front falls about 4.9 m from the doors to the sidewalk.
const lawn = (x, z) => -4.9 * Math.min(1, Math.max(0, (-z - 50) / 28)) - 0.02 * x;

test('the cathedral: sound triangles inside its site, and a bounded count', () => {
  const { position: p, normal: n, color } = cathedralMesh(lawn);
  assert.equal(n.length, p.length); assert.equal(color.length, p.length);
  assert.ok(p.every(Number.isFinite) && n.every(Number.isFinite) && color.every(Number.isFinite));
  assert.ok(p.length / 9 < 17000, 'triangles ' + p.length / 9);
  for (let i = 0; i < p.length; i += 9) {
    const e = [0, 1, 2].map((k) => p[i + 3 + k] - p[i + k]), f = [0, 1, 2].map((k) => p[i + 6 + k] - p[i + k]);
    const c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], area = Math.hypot(...c);
    assert.ok(area > 1e-7, 'triangle ' + i / 9 + ' has no area');
    assert.ok((c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2]) / area > 0.99, 'winding matches the normal');
  }
  for (let i = 0; i < p.length; i += 3) assert.ok(p[i] > -33 && p[i] < 33 && p[i + 1] < TOWER_TOP + 3 && p[i + 2] > -77.7 && p[i + 2] < 50.5, 'inside the site');
});

test('every stair lies on the ground, and none steps down on the way up', () => {
  const plain = cathedralMesh().position.length, { position: p, normal: n } = cathedralMesh(lawn), treads = [];
  for (let i = plain; i < p.length; i += 9) if (n[i + 1] > 0.99 && Math.min(p[i], p[i + 3], p[i + 6]) > 2 && Math.max(p[i], p[i + 3], p[i + 6]) < 14.2) treads.push([(p[i + 2] + p[i + 5] + p[i + 8]) / 3, p[i + 1]]);
  assert.ok(treads.length >= 90, 'treads ' + treads.length);
  treads.sort((a, b) => a[0] - b[0]);
  treads.forEach(([z, y], i) => {
    assert.ok(y - lawn(2.1, z) > 0 && y - lawn(14.1, z) < 0.5, `tread at ${z} is ${y}`);
    if (i) assert.ok(y >= treads[i - 1][1] - 1e-9);
  });
});

test('the towers end flat, the cross roof stands on the walls, and the spire stays', () => {
  assert.ok(fitShape([-3.4, 53, -43.6])[1] < TOWER_TOP);
  assert.deepEqual(fitShape([8.1, 70, 5.7]), [8.1, 70, 5.7]);
  assert.equal(fitShape([33.02, 36, 5.7])[0], 23.35); assert.equal(fitShape([-21.86, 24, -6.3])[0], -5);
  assert.deepEqual(fitShape([-33, 24, -1.4]), [-33, 24, -1.4]);
});

test('only Grace Cathedral is dressed, with one extra mesh', () => {
  const make = (name) => { const g = new Group(); g.name = name; g.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())); return g; };
  const other = make('landmark:city-hall'), grace = make('landmark:grace-cathedral');
  dressCathedral(other, () => 0); dressCathedral(grace, () => 0);
  assert.equal(other.children.length, 1); assert.equal(grace.children.length, 2);
});
