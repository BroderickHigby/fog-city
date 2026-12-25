// The Golden Gate Bridge against its published figures (Golden Gate Bridge, Highway and Transportation District,
// "Statistics & Data"): main span 4,200 ft, towers 746 ft over the water, cable sag 470 ft, side spans 1,125 ft,
// suspender ropes 50 ft apart, cables 90 ft apart, and the paint, International Orange.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { TOWER_Z, readCables } from './bridge-detail.js';
import { addRoadLamps, lampCenters } from './bridge-lamps.js';

const FT = 0.3048, near = (value, real, share, what) => assert.ok(Math.abs(value - real) <= real * share, `${what}: ${value.toFixed(1)} m, real ${real.toFixed(1)} m`);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const model = await io.read(fileURLToPath(new URL('../../public/models/golden-gate-span.glb', import.meta.url)));
const part = (name) => model.getRoot().listNodes().filter((n) => n.getName() === name && n.getMesh());
const points = (node) => node.getMesh().listPrimitives().flatMap((p) => {
  const at = p.getAttribute('POSITION'), m = node.getWorldMatrix(), e = [0, 0, 0];
  return Array.from({ length: at.getCount() }, (_, i) => { at.getElement(i, e); return [0, 1, 2].map((k) => e[0] * m[k] + e[1] * m[4 + k] + e[2] * m[8 + k] + m[12 + k]); });
});
const rope = part('cables').flatMap(points);
const { ropes, cables } = readCables({ count: rope.length, getX: (i) => rope[i][0], getY: (i) => rope[i][1], getZ: (i) => rope[i][2] });

test('spans, towers and cable sag are the real ones', () => {
  near(Math.abs(TOWER_Z[1] - TOWER_Z[0]), 4200 * FT, 0.01, 'main span');
  near(Math.max(...part('towers').flatMap(points).map((p) => p[1])), 746 * FT, 0.01, 'tower height');
  for (const cable of cables) {
    const line = cable.slice().sort((a, b) => a[2] - b[2]), at = (z) => line.reduce((s, p) => (Math.abs(p[2] - z) < Math.abs(s[2] - z) ? p : s));
    near(at(0)[1] - at(-640)[1], 470 * FT, 0.03, 'sag');
    // The side span ends where the cable comes down to the deck (68 to 76 m); from there it runs to the anchorage.
    near(line.find((p) => p[2] > 20 && p[1] < 76)[2], 1125 * FT, 0.03, 'side span');
    // One unbroken curve: no gap, and between the towers it only bends upward.
    for (let i = 1; i < line.length; i++) if (line[i][2] > -1625 && line[i][2] < 340) assert.ok(line[i][2] - line[i - 1][2] < 30, `gap at ${line[i][2].toFixed(0)}`);
    const main = line.filter((p) => p[2] >= -1280.5 && p[2] <= 0.5);
    for (let i = 2; i < main.length; i++) {
      const slope = (a, b) => (b[1] - a[1]) / (b[2] - a[2]);
      assert.ok(slope(main[i - 1], main[i]) >= slope(main[i - 2], main[i - 1]) - 1e-3, `a kink at ${main[i][2].toFixed(0)}`);
    }
  }
  near(cables[0][0][0] - cables[1][0][0], 90 * FT, 0.12, 'between the cables');
});

test('a rope hangs from each cable every 50 feet, plumb, from tower to tower', () => {
  for (const side of [1, -1]) {
    const z = ropes.filter((r) => Math.sign(r.top[0]) === side).map((r) => r.top[2]).sort((a, b) => a - b);
    assert.ok(z.length > 120, `${z.length} ropes`);
    for (let i = 1; i < z.length; i++) if (!TOWER_Z.some((t) => z[i - 1] < t && z[i] > t)) near(z[i] - z[i - 1], 50 * FT, 0.02, `rope at ${z[i].toFixed(0)}`);
  }
  for (const r of ropes) assert.ok(Math.abs(r.top[2] - r.foot[2]) < 0.2);
});

test('the paint is International Orange (sRGB 192 54 44)', () => {
  const paint = model.getRoot().listMaterials().find((m) => m.getName() === 'paint_bridge_orange'), srgb = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const got = paint.getBaseColorFactor().slice(0, 3).map(srgb);
  [192, 54, 44].forEach((v, i) => assert.ok(Math.abs(got[i] - v) < 16, got.map(Math.round).join(' ')));
});

test('at night every roadway lamp of the model has a glow, on both sides, at an even pace along the deck', () => {
  const lamp = part('lights').flatMap((n) => n.getMesh().listPrimitives()).find((p) => p.getMaterial().getName() === 'light_bridge_lamp').getAttribute('POSITION');
  const e = [0, 0, 0], xyz = Array.from({ length: lamp.getCount() }, (_, i) => [...lamp.getElement(i, e)]);
  const at = new THREE.Float32BufferAttribute(xyz.flat(), 3), lamps = lampCenters(at);
  for (const side of [1, -1]) {
    const z = lamps.filter((l) => Math.sign(l[0]) === side).map((l) => l[2]).sort((a, b) => a - b);
    assert.ok(z.length >= 40, `${z.length} lamps`);
    for (let i = 1; i < z.length; i++) assert.ok(z[i] - z[i - 1] > 10 && z[i] - z[i - 1] < 70, `gap ${(z[i] - z[i - 1]).toFixed(0)} m`);
  }
  const model = new THREE.Group(), glass = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', at), new THREE.MeshStandardMaterial({ name: 'light_bridge_lamp' }));
  glass.position.set(3, 0, 0); model.position.set(100, 5, 0); model.add(glass);
  assert.equal(addRoadLamps(model), lamps.length);
  const glow = model.getObjectByName('gg-road-lamps');
  assert.equal(glow.visible, false, 'dark by day');
  assert.equal(glow.userData.nightLight, true);
  assert.ok(Math.abs(glow.position.x - 3) < 1e-6, 'it stands where the lamp glass stands');
  assert.equal(addRoadLamps(model), lamps.length, 'a second pass adds nothing');
  assert.equal(model.children.filter((c) => c.name === 'gg-road-lamps').length, 1);
});
