import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { pointInPolygon } from '../../src/sim/world.ts';
import { createCrissyBuildings } from './index.js';
import { LOTS, REPLACED, place } from './plans.mjs';
import { openings, spaced } from './model.js';

const tiles = decodeColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url)))).tiles;
const records = new Map(tiles.flatMap((t) => t.buildings).map((b) => [b.id, b]));

test('every lot replaces a building of the city, and its walls stand on that building\'s plan', () => {
  for (const id of REPLACED) assert.ok(records.has(id), id);
  for (const lot of LOTS) {
    const ring = records.get(lot.id).footprint;
    const near = ([x, z]) => pointInPolygon(x, z, ring) || ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < 1.2;
    });
    let inside = 0, all = 0;
    for (const { s, t } of lot.blocks) for (const p of s) for (const q of t) { all++; inside += near(place(lot.frame, p, q)) ? 1 : 0; }
    assert.ok(inside / all > 0.7, `${lot.name}: ${inside} of ${all} corners on the plan`);
  }
});

test('roofs keep to the survey\'s heights', () => {
  for (const lot of LOTS) {
    const b = records.get(lot.id), tower = records.get(`${lot.id}-tower`), top = Math.max(b.topY, tower?.topY ?? 0) - lot.foot;
    const ours = Math.max(...lot.blocks.map((k) => (k.ridge ?? k.eave) + (k.monitor?.rise ?? 0)));
    assert.ok(ours < top + 2.4 && ours > top * 0.6, `${lot.name}: ${ours.toFixed(1)} m, survey ${top.toFixed(1)} m`);
  }
});

test('openings stay inside their wall and do not overlap', () => {
  assert.deepEqual(spaced(4, 5, 6), []);
  for (const lot of LOTS) for (const block of lot.blocks) for (const [key, face] of Object.entries(block.faces)) {
    const length = key[1] === 's' ? block.t[1] - block.t[0] : block.s[1] - block.s[0], list = openings(face, length, block.eave, block.base);
    for (const h of list) assert.ok(h.u0 >= 0 && h.u1 <= length && h.y1 > h.y0, `${lot.name} ${key}`);
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => assert.ok(a.u1 <= b.u0 + 1e-6 || b.u1 <= a.u0 + 1e-6 || a.y1 <= b.y0 + 1e-6 || b.y1 <= a.y0 + 1e-6, `${lot.name} ${key}`)));
  }
});

test('the whole row is a few draws and hides what it replaces', () => {
  const scene = new T.Scene(), site = createCrissyBuildings(scene, { tiles }), info = site.info();
  assert.equal(info.buildings, LOTS.length);
  assert.deepEqual([...site.replacedIds].sort(), [...REPLACED].sort());
  assert.ok(info.draws <= 8 && info.triangles < 60000, `${info.draws} draws, ${info.triangles} triangles`);
  scene.traverse((m) => { if (m.isMesh) for (const v of m.geometry.attributes.position.array) if (!Number.isFinite(v)) assert.fail(m.name); });
  site.update({ x: 0, z: 0 });
  assert.ok(scene.children.every((g) => !g.visible));
  site.update({ x: -6455, z: -935 });
  assert.ok(scene.children.every((g) => g.visible));
  site.dispose();
  assert.equal(scene.children.length, 0);
});
