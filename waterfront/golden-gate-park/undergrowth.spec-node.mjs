import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { MASK, MASK_W, MASK_H, decodeDistance, KEEP_BELOW } from '../ggp-ground/mask-codec.mjs';
import { parkRoads, kerbDistance } from '../ggp-ground/site.mjs';
import { inBowl } from '../ggp-concourse/layout.mjs';
import { bushOf, bushesNear, GREENS, COLUMNS, ROWS, holds, STEP } from './undergrowth.mjs';
import { createUndergrowth } from './undergrowth.js';

const at = (p) => new URL(p, import.meta.url), bits = new Uint8Array(readFileSync(at('./undergrowth.bin')));
const all = []; for (let k = 0; k < ROWS; k++) for (let i = 0; i < COLUMNS; i++) if (holds(bits, i, k)) all.push({ i, k, ...bushOf(i, k) });

test('every bush stands clear of paths, beds, courts, water, the Concourse and the curbs', () => {
  const mask = decodePng(readFileSync(at('../ggp-ground/mask.png'))), px = mask.data.length / (MASK_W * MASK_H);
  const roads = parkRoads(JSON.parse(readFileSync(at('../../public/tiles/sf/roads.json'), 'utf8')));
  for (const b of all) {
    const o = (Math.floor(b.z - MASK.z0) * MASK_W + Math.floor(b.x - MASK.x0)) * px, name = `${b.x.toFixed(0)}, ${b.z.toFixed(0)}`;
    assert.ok(mask.data[o + 2] >= KEEP_BELOW, 'on a bed, court or pond: ' + name);
    assert.ok(Math.min(decodeDistance(mask.data[o]), decodeDistance(mask.data[o + 1])) > b.wide + 0.6, 'on a path: ' + name);
    assert.ok(kerbDistance(roads, b.x, b.z).d > b.wide + 3.9, 'at a curb: ' + name);
    assert.ok(!inBowl(b.x, b.z));
  }
});

test('bushes stand in groups of different greens and sizes, in the woods only', () => {
  assert.ok(all.length > 20000 && all.length < 50000, String(all.length));
  const beside = all.filter((b) => { for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) if ((a || c) && holds(bits, b.i + a, b.k + c)) return true; return false; });
  assert.ok(beside.length > all.length * 0.95, 'alone: ' + (all.length - beside.length));
  const greens = GREENS.map((_, g) => all.filter((b) => b.green === g).length / all.length);
  assert.ok(greens.filter((share) => share > 0.08).length >= 3, greens.map((g) => g.toFixed(2)).join(' '));
  const heights = all.map((b) => b.height).sort((a, b) => a - b);
  assert.ok(heights[Math.floor(heights.length * 0.9)] > heights[Math.floor(heights.length * 0.1)] * 1.8);
  assert.ok(heights.at(-1) < 3.2, 'the driver sees over the lawns');
  assert.ok(bits.length < 100000);
});

test('at most two draws and 350,000 triangles, listed quickly', async () => {
  const real = globalThis.fetch, scene = new T.Group();
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => bits.buffer });
  try {
    const drawn = createUndergrowth(scene, () => 60);
    let most = 0, worst = 0, x = -9000;
    drawn.update({ x, y: 62, z: 2800 }); await new Promise((r) => setTimeout(r, 5));
    for (x = -10200; x < -5300; x += 170) for (const z of [2450, 2800, 3150]) {
      const t = performance.now(); drawn.update({ x, y: 62, z }); worst = Math.max(worst, performance.now() - t);
      const meshes = []; drawn.root.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
      assert.ok(meshes.length <= 2);
      most = Math.max(most, meshes.reduce((n, o) => n + o.count * o.geometry.attributes.position.count / 3, 0));
      let near = 0; bushesNear(bits, x, z, 180, (i, k) => { const b = bushOf(i, k); if (Math.hypot(b.x - x, b.z - z) <= 180) near++; });
      assert.equal(drawn.info().near + drawn.info().far, near, 'every bush in reach is drawn');
    }
    assert.ok(most > 50000 && most < 350000, String(most));
    console.log('triangles at most', most, 'listing ms', worst.toFixed(1), 'step', STEP);
  } finally { globalThis.fetch = real; }
});
