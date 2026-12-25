import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { TOWER_TOP, cathedralMesh, dressCathedral, fitShape, stairEdges } from './grace-cathedral.mjs';

// The land in front falls about 4.9 m from the doors to the sidewalk.
const lawn = (x, z) => -4.9 * Math.min(1, Math.max(0, (-z - 50) / 28)) - 0.02 * x;

test('the cathedral: sound triangles inside its site, and a bounded count', () => {
  const { position: p, normal: n, color } = cathedralMesh(lawn);
  assert.equal(n.length, p.length); assert.equal(color.length, p.length);
  assert.ok(p.every(Number.isFinite) && n.every(Number.isFinite) && color.every(Number.isFinite));
  assert.ok(p.length / 9 < 19000, 'triangles ' + p.length / 9);
  for (let i = 0; i < p.length; i += 9) {
    const e = [0, 1, 2].map((k) => p[i + 3 + k] - p[i + k]), f = [0, 1, 2].map((k) => p[i + 6 + k] - p[i + k]);
    const c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], area = Math.hypot(...c);
    assert.ok(area > 1e-7, 'triangle ' + i / 9 + ' has no area');
    assert.ok((c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2]) / area > 0.99, 'winding matches the normal');
  }
  for (let i = 0; i < p.length; i += 3) assert.ok(p[i] > -33 && p[i] < 33 && p[i + 1] < 72 && p[i + 2] > -78 && p[i + 2] < 50.5, 'inside the site');
});

test('every stair lies just on the ground, and the flight stays clear of the building next door', () => {
  const plain = cathedralMesh().position.length, { position: p, normal: n } = cathedralMesh(lawn);
  let treads = 0;
  for (let i = plain; i < p.length; i += 9) {
    if (n[i + 1] < 0.99 || n[i + 1] === 1) continue; // the treads tilt with the lawn; the tops of the side walls are level
    treads++;
    for (const k of [0, 3, 6]) {
      const over = p[i + k + 1] - lawn(p[i + k], p[i + k + 2]);
      assert.ok(over > 0 && over < 0.25, `a tread is ${over} m over the ground`);
    }
  }
  assert.equal(treads, 52 * 10 * 2);
  assert.ok(stairEdges(60)[0] > 0.6 && stairEdges(49)[0] < 0);
});

test('the towers end flat, the cross roof stands on the walls, and the spire stays', () => {
  assert.ok(fitShape([-3.4, 53, -43.6])[1] < TOWER_TOP);
  assert.deepEqual(fitShape([8.1, 70, 5.7]), [8.1, 70, 5.7]);
  assert.equal(fitShape([33.02, 36, 5.7])[0], 23.35); assert.equal(fitShape([-21.86, 24, -6.3])[0], -5);
  assert.deepEqual(fitShape([-33, 24, -1.4]), [-33, 24, -1.4]);
});

test('only Grace Cathedral is dressed, with its stone and its bronze doors', () => {
  const make = (name) => { const g = new Group(); g.name = name; g.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())); return g; };
  const other = make('landmark:city-hall'), grace = make('landmark:grace-cathedral');
  dressCathedral(other, () => 0); dressCathedral(grace, () => 0);
  assert.equal(other.children.length, 1); assert.equal(grace.children.length, 3);
});
