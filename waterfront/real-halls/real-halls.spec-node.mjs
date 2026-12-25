import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { pointInPolygon } from '../../src/sim/world.ts';
import { runSteps } from '../air-perf/steps.mjs';
import { openings } from '../crissy-buildings/model.js';
import { place } from '../crissy-buildings/plans.mjs';
import { EXCLUDED_IDS } from '../street-life/excluded-ids.mjs';
import { inShipyard, planBuilding } from '../street-life/plan.mjs';
import { pier70Steps, japanCenterSteps } from './index.js';
import { PIER_70 } from './pier-70.mjs';
import { JAPAN_CENTER } from './japan-center.mjs';

const tiles = decodeColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url)))).tiles;
const all = tiles.flatMap((t) => t.buildings), records = new Map(all.map((b) => [b.id, b]));
const LOTS = [...PIER_70, ...JAPAN_CENTER];

test('every hall stands on its building\'s plan and keeps the survey\'s height', () => {
  for (const lot of LOTS) {
    const b = records.get(lot.id), tower = records.get(`${lot.id}-tower`), ring = b.footprint;
    const near = ([x, z]) => pointInPolygon(x, z, ring) || ring.some((a, i) => {
      const c = ring[(i + 1) % ring.length], dx = c[0] - a[0], dz = c[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < 1.5;
    });
    let inside = 0, count = 0;
    for (const { s, t } of lot.blocks) for (const p of s) for (const q of t) { count++; inside += near(place(lot.frame, p, q)) ? 1 : 0; }
    assert.ok(inside / count > 0.7, `${lot.name}: ${inside} of ${count} corners on the plan`);
    const top = Math.max(b.topY, tower?.topY ?? 0) - lot.foot, ours = Math.max(...lot.blocks.map((k) => (k.ridge ?? k.eave) + (k.monitor?.rise ?? 0)));
    assert.ok(ours < top + 2.4 && ours > top * 0.6, `${lot.name}: ${ours.toFixed(1)} m, survey ${top.toFixed(1)} m`);
  }
});

test('openings stay inside their wall and do not overlap', () => {
  for (const lot of LOTS) for (const block of lot.blocks) for (const [key, face] of Object.entries(block.faces)) {
    const length = key[1] === 's' ? block.t[1] - block.t[0] : block.s[1] - block.s[0], list = openings(face, length, block.eave, block.base);
    for (const h of list) assert.ok(h.u0 >= 0 && h.u1 <= length && h.y1 > h.y0, `${lot.name} ${key}`);
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => assert.ok(a.u1 <= b.u0 + 1e-6 || b.u1 <= a.u0 + 1e-6 || a.y1 <= b.y0 + 1e-6 || b.y1 <= a.y0 + 1e-6, `${lot.name} ${key}`)));
  }
});

test('no building of the shipyard gets a bay window, a home garage or a stoop', () => {
  const yard = all.filter((b) => { const [x, z] = b.footprint[0]; return inShipyard(x, z); });
  assert.ok(yard.length > 60);
  const ctx = { index: { near: () => [] }, ground: () => 0, district: () => 'Potrero Hill' };
  for (const b of yard) if (inShipyard(...b.footprint.reduce((s, p) => [s[0] + p[0] / b.footprint.length, s[1] + p[1] / b.footprint.length], [0, 0]))) assert.equal(planBuilding(b, ctx).pieces.length, 0, b.id);
  for (const lot of LOTS) assert.ok(EXCLUDED_IDS.has(lot.id), lot.id);
});

test('a site is a few draws, hides what it replaces and goes away far off', () => {
  for (const [steps, lots, most] of [[pier70Steps, PIER_70, 90000], [japanCenterSteps, JAPAN_CENTER, 8000]]) {
    const scene = new T.Scene(), site = runSteps(steps(scene, { tiles }, { quality: 'high' })), info = site.info();
    assert.equal(info.buildings, lots.length);
    assert.ok(info.draws <= 5 && info.triangles < most, `${info.draws} draws, ${info.triangles} triangles`);
    site.update({ x: -9000, z: 0 });
    assert.ok(scene.children.every((g) => !g.visible));
    site.update({ x: lots[0].frame[0], z: lots[0].frame[1] });
    assert.ok(scene.children.every((g) => g.visible));
    site.dispose();
    assert.equal(scene.children.length, 0);
  }
});
