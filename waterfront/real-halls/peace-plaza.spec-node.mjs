import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { PAGODA } from '../district-landmarks/sites.mjs';
import { addPeacePlaza } from './peace-plaza.js';
import { DEEP, HALF, LEVEL, PLANTERS, PLAZA_TREES, STAIRS, createPlazaTop, plazaAt, plazaLocal, plazaRecords } from './peace-plaza.mjs';

const read = (n) => readFileSync(new URL(`../../public/tiles/sf/${n}`, import.meta.url));
const { world } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z), top = createPlazaTop(ground);

test('the plaza is level from its middle to the wall over Geary Boulevard, with the pagoda on it', () => {
  for (let s = -23; s <= 23; s += 2) for (let t = 14; t <= 54; t += 2) {
    if (s > STAIRS.s0 && s < STAIRS.s1 && t > STAIRS.t0) continue;
    const h = top(...plazaAt(s, t));
    assert.ok(Math.abs(h - LEVEL) < 0.25, `${s}, ${t}: ${h.toFixed(2)}`);
    assert.ok(h >= ground(...plazaAt(s, t)) + 0.03, 'over the ground');
  }
  const [s, t] = plazaLocal(PAGODA.x, PAGODA.z);
  assert.ok(s < 0 && t > DEEP / 2 && t < DEEP && s > -HALF, 'southwest quarter');
  assert.equal(top(-3178, 1102.84), null); // Post Street
  assert.equal(top(0, 0), null);
});

test('no step over 25 cm on the way in from Post Street, and the stairs reach Geary Boulevard', () => {
  for (let s = -23; s <= 23; s += 2) for (let t = 0.5; t < 14; t += 0.5) assert.ok(Math.abs(top(...plazaAt(s, t)) - top(...plazaAt(s, t - 0.4))) < 0.12);
  const mid = (STAIRS.s0 + STAIRS.s1) / 2;
  for (let t = STAIRS.t0 + 0.3; t < DEEP; t += 0.3) assert.ok(Math.abs(top(...plazaAt(mid, t)) - top(...plazaAt(mid, t - 0.3))) < 0.25);
  assert.ok(Math.abs(top(...plazaAt(mid, DEEP - 0.01)) - ground(...plazaAt(mid, DEEP + 0.5)) - 0.36) < 0.1);
});

test('walls stop a car at the edge, the stairs and the way in stay open, trees stand in their beds', () => {
  const inside = (s, t) => plazaRecords().some((b) => { const p = b.footprint.map((q) => plazaLocal(...q)); return s >= Math.min(...p.map((q) => q[0])) && s <= Math.max(...p.map((q) => q[0])) && t >= Math.min(...p.map((q) => q[1])) && t <= Math.max(...p.map((q) => q[1])); });
  for (let s = -24; s <= 24; s += 1) {
    const stairs = s > STAIRS.s0 && s < STAIRS.s1;
    assert.equal(inside(s, DEEP - 0.2), !stairs, `wall at ${s}`);
    assert.equal(inside(s, 1), false, 'way in from Post Street');
  }
  for (const [, x, z] of PLAZA_TREES) { const [s, t] = plazaLocal(x, z); assert.ok(PLANTERS.some((p) => Math.abs(p.s - s) < p.a && Math.abs(p.t - t) < p.b)); }
  assert.equal(new Set(PLAZA_TREES.map((r) => r[0])).size, PLAZA_TREES.length);
});

test('the plaza is two draws under 30,000 triangles', () => {
  const scene = new T.Scene(); addPeacePlaza(scene, ground, new T.MeshBasicMaterial());
  assert.equal(scene.children.length, 2);
  const triangles = scene.children.reduce((n, m) => n + m.geometry.index.count / 3, 0);
  assert.ok(triangles < 30000, String(triangles));
  scene.traverse((m) => { if (m.isMesh) for (const v of m.geometry.attributes.position.array) if (!Number.isFinite(v)) assert.fail(m.name); });
});
