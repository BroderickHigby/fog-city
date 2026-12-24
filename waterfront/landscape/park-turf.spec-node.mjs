import test from 'node:test';
import assert from 'node:assert/strict';
import { goldenGateGrass, panhandleGrass, alamoGrass, parkTufts, parkRaster, PANHANDLE_BOUNDS, ALAMO_BOUNDS, DRIVE_CLEAR } from './park-turf.mjs';
import { CHUNK_M, TUFT_STRIDE } from './turf.mjs';
import * as T from 'three';
import { BLADE_QUALITY, createBladeField } from './blades.js';
import { plantTrees as alamoTrees } from '../alamo-square/park.js';
import { squareTrunkRadius } from '../alamo-square/conifers.js';
import { createParkBlades, RETRY_MS, MAX_TRIES } from './park-blades.js';
import { DATA, PATH_WIDTH, plantTrees, COURTS, PLAYGROUND } from '../panhandle/site.mjs';
import { parkRing } from '../alamo-square/site.mjs';
import { onFeature, classAt } from '../alamo-square/park-plan.mjs';
import { insidePolygon } from '../ggp-ground/site.mjs';
import { SHADE_BASE } from '../ggp-ground/mask-codec.mjs';

const flat = () => 0;
/** Every tuft of a lawn in the bounds as { x, y, z, height, rank, color }. */
function tufts(lawn, [x0, z0, x1, z1], step = 1) {
  const out = [];
  for (let cx = Math.floor(x0 / CHUNK_M); cx * CHUNK_M < x1; cx += step) for (let cz = Math.floor(z0 / CHUNK_M); cz * CHUNK_M < z1; cz += step) {
    const d = parkTufts(lawn, cx, cz, flat);
    for (let i = 0; i < d.length; i += TUFT_STRIDE) out.push({ x: d[i], y: d[i + 1], z: d[i + 2], height: d[i + 4], rank: d[i + 6], color: [d[i + 8], d[i + 9], d[i + 10]] });
  }
  return out;
}
const lineDistance = (x, z, points) => {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};

test('Panhandle blades stay on the lawn: none on a path, a road, a court or against a trunk', () => {
  const all = tufts(panhandleGrass(), PANHANDLE_BOUNDS, 3), big = plantTrees().filter(([, , , height]) => height > 18);
  assert.ok(all.length > 20000, `${all.length} tufts`);
  for (const { x, z } of all) {
    assert.ok(insidePolygon(x, z, DATA.outline));
    for (const { ring } of [...COURTS, PLAYGROUND]) assert.ok(!insidePolygon(x, z, ring), `on a court at ${x}, ${z}`);
    for (const p of DATA.paths) assert.ok(lineDistance(x, z, p.points) >= PATH_WIDTH[p.kind] / 2 + 0.1, `on a path at ${x}, ${z}`);
    for (const r of DATA.roads) assert.ok(lineDistance(x, z, r.points) >= r.half + r.walk, `on a road at ${x}, ${z}`);
    for (const [tx, tz] of big) assert.ok(Math.hypot(x - tx, z - tz) > 1.8, `under a trunk at ${x}, ${z}`);
  }
});

test('Alamo Square blades grow on surveyed turf only', () => {
  const [x0, z0, x1, z1] = ALAMO_BOUNDS, survey = { grid: { cell: 1, x0, z0, nx: x1 - x0, nz: z1 - z0 } };
  // West half turf, east half path.
  const classes = Uint8Array.from({ length: survey.grid.nx * survey.grid.nz }, (_, i) => (i % survey.grid.nx < survey.grid.nx / 2 ? 1 : 2));
  const all = tufts(alamoGrass({ survey, classes }), ALAMO_BOUNDS, 2);
  assert.ok(all.length > 5000, `${all.length} tufts`);
  for (const { x, z } of all) {
    assert.equal(classAt(survey, classes, x, z), 1);
    assert.ok(insidePolygon(x, z, parkRing()) && !onFeature(x, z, 0.5));
  }
});

test('Alamo Square blades keep off the tree trunks', () => {
  const [x0, z0, x1, z1] = ALAMO_BOUNDS, survey = { grid: { cell: 1, x0, z0, nx: x1 - x0, nz: z1 - z0 } };
  const classes = new Uint8Array(survey.grid.nx * survey.grid.nz).fill(1), trunks = alamoTrees().map((t) => [t.x, t.z, squareTrunkRadius(t)]);
  const under = (all) => all.filter(({ x, z }) => trunks.some(([tx, tz, r]) => Math.hypot(x - tx, z - tz) < r - 1e-3)).length;
  assert.ok(under(tufts(alamoGrass({ survey, classes }), ALAMO_BOUNDS, 2)) > 0, 'the survey alone does not know the trunks');
  assert.equal(under(tufts(alamoGrass({ survey, classes, trunks }), ALAMO_BOUNDS, 2)), 0);
});

test('a lawn whose picture cannot be read loses its blades, and the other lawns keep theirs', () => {
  const field = createBladeField(new T.Scene(), { ground: flat }), warn = console.warn; let warned = 0;
  const lawn = () => () => ({ share: 1, low: 0.05, high: 0.1, lift: 0.03, color: [0.1, 0.2, 0.1] });
  field.addSite(parkRaster('bad', [0, 0, 16, 16], () => { throw new Error('no 2D context'); }));
  field.addSite(parkRaster('good', [0, 0, 16, 16], lawn));
  console.warn = () => { warned++; };
  try { for (let i = 0; i < 20; i++) field.update({ x: 4 + i, z: 4, heading: 0 }, i, 1); } finally { console.warn = warn; }
  assert.equal(warned, 1);
  assert.ok(field.info().tufts > 0);
});

test('a park whose data fails to load is asked for again, a few times only', async () => {
  let time = 0, asked = 0;
  const sites = [], warn = console.warn; console.warn = () => {};
  try {
    const park = { id: 'p', bounds: [0, 0, 10, 10], load: async () => { if (++asked < 3) throw new Error('offline'); return () => null; } };
    const blades = createParkBlades({ addSite: (s) => sites.push(s) }, { parks: [park], now: () => time });
    const step = async () => { blades.update({ x: 5, z: 5 }); await new Promise((done) => setImmediate(done)); };
    await step(); await step();
    assert.equal(asked, 1, 'not every frame');
    for (let i = 0; i < 6; i++) { time += RETRY_MS; await step(); }
    assert.deepEqual([asked, sites.length], [3, 1]);
    asked = -100; const never = createParkBlades({ addSite() {} }, { parks: [park], now: () => time });
    for (let i = 0; i < 9; i++) { time += RETRY_MS; never.update({ x: 5, z: 5 }); await new Promise((done) => setImmediate(done)); }
    assert.equal(asked, -100 + MAX_TRIES);
  } finally { console.warn = warn; }
});

test('Golden Gate Park blades keep off drives, stop at the park edge and wait for the mask', () => {
  const outline = [[-6000, 2500], [-5900, 2510], [-5905, 2600], [-6000, 2590]], drives = [{ points: [[-5990, 2540], [-5910, 2560]], half: 5 }], box = [-6010, 2490, -5890, 2610];
  const open = [255, 255, SHADE_BASE], lawn = (mask) => goldenGateGrass({ maskAt: () => mask, outline, drives });
  const all = tufts(lawn(open), box);
  assert.ok(all.length > 5000, `${all.length} tufts`);
  for (const { x, z } of all) {
    assert.ok(insidePolygon(x, z, outline), `outside at ${x}, ${z}`);
    assert.ok(lineDistance(x, z, drives[0].points) >= 5 + DRIVE_CLEAR - 1e-3);
  }
  assert.equal(tufts(lawn(null), box).length, 0);
  assert.equal(tufts(lawn([255, 255, 255]), box).length, 0, 'no lawn in deep shade');
});

test('a chunk is the same each time, sorted by rank, low, and marked with the ground\'s own colour', () => {
  const site = parkRaster('pan', PANHANDLE_BOUNDS, panhandleGrass()), cx = Math.floor(-4650 / CHUNK_M), cz = Math.floor(2517 / CHUNK_M);
  let checked = 0;
  for (let i = -3; i < 4; i++) {
    const a = site.tufts(cx + i, cz, flat);
    assert.deepEqual(a, site.tufts(cx + i, cz, flat));
    for (let k = 0; k < a.length; k += TUFT_STRIDE) {
      if (k) assert.ok(a[k + 6] >= a[k + 6 - TUFT_STRIDE]);
      assert.ok(a[k + 4] > 0.02 && a[k + 4] < 0.32, `blade ${a[k + 4]} m`);
      assert.ok(a[k + 8] < 0 && a[k + 9] > 0 && a[k + 10] > 0);
      checked++;
    }
  }
  assert.ok(checked > 200);
  assert.ok(BLADE_QUALITY.high.capacity <= 14000, 'the parks share the coast\'s one draw and its budget');
});
