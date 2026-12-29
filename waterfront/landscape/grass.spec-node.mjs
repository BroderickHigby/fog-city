import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { makeCurbs, CURB_WIDTH } from '../curbs.mjs';
import { correctPresidioRoads } from '../presidio/mason.mjs';
import { createDrivingSurface } from './driving-surface.mjs';
import { turfDocument } from './make-turf.mjs';
import {
  turfRaster, chunkTufts, grassiness, keepAt, keptCount, densityAt, rasterIndex,
  TUFT_STRIDE, CHUNK_M, MOWN,
} from './turf.mjs';
import { createBladeField, patchBladeShader, BLADE_QUALITY } from './blades.js';
import { patchCoastalGround, TURF_COLOR } from './coastal-shader.mjs';
import surfaces from './surfaces.json' with { type: 'json' };
import turf from './turf.json' with { type: 'json' };

const file = (name) => fs.readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(file(name + '.json'));
const sourceRoads = json('roads');
const { world, roads, route } = prepareWorld(file('world.colliders.bin'), structuredClone(sourceRoads), json('boundary'));
const ground = (x, z) => meshGroundHeight(world, x, z);
const lawns = json('street-grass');
// Outline-only rasters at the photograph's 0.75 m pixels: the clearance cannot lean on the
// photograph's own colours.
const rasters = Object.fromEntries(surfaces.map((site) => {
  const [x0, z0, x1, z1] = site.bounds;
  return [site.id, turfRaster(site, { width: Math.round((x1 - x0) / 0.75), height: Math.round((z1 - z0) / 0.75), clearance: turf.sites[site.id] })];
}));
const roadEnd = route.at(route.length);

function tuftsIn(raster, [x0, z0, x1, z1]) {
  const out = [];
  for (let cx = Math.floor(x0 / CHUNK_M); cx <= Math.floor(x1 / CHUNK_M); cx++)
    for (let cz = Math.floor(z0 / CHUNK_M); cz <= Math.floor(z1 / CHUNK_M); cz++) {
      const data = chunkTufts(raster, cx, cz, ground);
      for (let i = 0; i < data.length; i += TUFT_STRIDE) out.push(data.subarray(i, i + TUFT_STRIDE));
    }
  return out;
}
const segmentDistance = (x, z, [ax, az], [bx, bz]) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
};
// Mason St at Crissy Field (the end of the drive) and the airfield's Mason St edge.
const endBox = [roadEnd.x - 290, -1000, roadEnd.x + 300, -870];
const airfieldEdge = [-6500, -905, -5900, -845];
const endTufts = tuftsIn(rasters.west, endBox), edgeTufts = tuftsIn(rasters.west, airfieldEdge);
// Marina Green beside Marina Blvd, which the drive also passes.
const marinaTufts = tuftsIn(rasters.marina, [-4280, -1310, -3730, -1160]);

test('turf.json is the clearance of the current outlines and the corrected road graph', () => {
  assert.deepEqual(turfDocument(surfaces, sourceRoads), turf);
  assert(turf.sites.west.length > 100 && turf.sites.marina.length > 20);
});

test('the end of Mason St has roadside grass on the marsh side and none on the paved south side', () => {
  const strip = surfaces[0].areas.find((a) => a.kind === 'meadow' && Array.isArray(a.grass));
  assert(strip, 'roadside meadow');
  assert(strip.grass[0] > MOWN[0] && strip.grass[1] <= 0.6);
  assert(surfaces[0].cover?.length === 1, 'photo cover south of Mason St');
  const near = endTufts.filter((t) => Math.hypot(t[0] - roadEnd.x, t[2] - roadEnd.z) < 60);
  assert(near.length > 500, 'roadside tufts within 60 m of the end: ' + near.length);
  // North is -z; the drive heads west-northwest here, so the marsh lies to its right.
  const right = (t) => (t[0] - roadEnd.x) * -Math.cos(roadEnd.heading) + (t[2] - roadEnd.z) * -Math.sin(roadEnd.heading);
  assert(near.every((t) => right(t) < 0), 'every tuft is on the marsh side');
});

test('no blade stands on a carriageway, a drawn sidewalk or the guided route curbs, at Crissy Field or Marina Green', () => {
  const corrected = correctPresidioRoads(structuredClone(sourceRoads));
  const surface = createDrivingSurface(roads, lawns);
  const curbs = makeCurbs(route, roads, world);
  const box = [-6560, -1320, -3700, -840];
  // Every street segment near the boxes, bucketed in 20 m cells by the reach of its sidewalk.
  const cells = new Map();
  for (const e of corrected.edges) {
    const clear = e.widthM / 2 + (e.kind === 'freeway' || e.kind === 'ramp' ? 1 : CURB_WIDTH);
    for (let i = 1; i < e.points.length; i++) {
      const [a, b] = [e.points[i - 1], e.points[i]];
      if (Math.max(a[0], b[0]) < box[0] - 30 || Math.min(a[0], b[0]) > box[2] + 30 || Math.max(a[1], b[1]) < box[1] - 30 || Math.min(a[1], b[1]) > box[3] + 30) continue;
      for (let cx = Math.floor((Math.min(a[0], b[0]) - clear) / 20); cx <= Math.floor((Math.max(a[0], b[0]) + clear) / 20); cx++)
        for (let cz = Math.floor((Math.min(a[1], b[1]) - clear) / 20); cz <= Math.floor((Math.max(a[1], b[1]) + clear) / 20); cz++) {
          const k = cx + ',' + cz;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push({ id: e.id, a, b, clear });
        }
    }
  }
  assert(marinaTufts.length > 5000, 'Marina Green tufts: ' + marinaTufts.length);
  const tufts = endTufts.concat(edgeTufts, marinaTufts);
  assert(tufts.length > 10000);
  for (const t of tufts) {
    const [x, , z] = t;
    for (const s of cells.get(Math.floor(x / 20) + ',' + Math.floor(z / 20)) ?? [])
      assert(segmentDistance(x, z, s.a, s.b) >= s.clear, `tuft at ${x.toFixed(2)},${z.toFixed(2)} is on ${s.id}`);
    assert.equal(curbs.contact(x, z), 0, `tuft on a route curb at ${x},${z}`);
    assert.notEqual(surface.kind(x, z), 'pavement', `tuft on pavement at ${x},${z}`);
  }
});

test('the airfield keeps its tufts right up to the cleared margin of Mason St', () => {
  // Mown grass reaches the sidewalk: the clearance removes the street, not the lawn beside it.
  const masonClear = edgeTufts.filter((t) => t[2] > -880 && t[0] < -6000);
  assert(masonClear.length > 300, String(masonClear.length));
  assert(edgeTufts.every((t) => t[4] >= MOWN[0] * 0.75 - 1e-6 && t[4] <= MOWN[1] + 1e-6));
});

test('tufts are deterministic, rank-sorted and anchored to the world, not to the chunk list', () => {
  const [cx, cz] = [Math.floor(-6200 / CHUNK_M), Math.floor(-960 / CHUNK_M)];
  const a = chunkTufts(rasters.west, cx, cz, ground), b = chunkTufts(rasters.west, cx, cz, ground);
  assert.deepEqual(a, b);
  assert(a.length / TUFT_STRIDE > 900, 'a full airfield chunk');
  for (let i = TUFT_STRIDE; i < a.length; i += TUFT_STRIDE) assert(a[i + 6] >= a[i + 6 - TUFT_STRIDE]);
  for (let i = 0; i < a.length; i += TUFT_STRIDE) {
    assert(a[i] >= cx * CHUNK_M && a[i] < (cx + 1) * CHUNK_M && a[i + 2] >= cz * CHUNK_M && a[i + 2] < (cz + 1) * CHUNK_M);
    assert(Math.abs(a[i + 1] - ground(a[i], a[i + 2]) - 0.04) < 1e-3, 'root on the drawn ground');
  }
  assert.equal(keptCount(a, 0), 0);
  assert.equal(keptCount(a, 2), a.length / TUFT_STRIDE);
});

test('the photograph removes paths, pavement, bare mud and water-blue pixels from the turf', () => {
  const tan = [0.55, 0.51, 0.44], scrub = [0.35, 0.38, 0.36], path = [0.72, 0.68, 0.62];
  const pavement = [0.6, 0.62, 0.65], mud = [0.48, 0.49, 0.48];
  assert(grassiness(...tan, 0.5) > 0.95, 'dry airfield turf');
  assert(grassiness(...scrub, 0.4) > 0.9, 'grey-green roadside scrub');
  assert(grassiness(...path, 0.52) < 0.02, 'a pale path through the turf');
  assert(grassiness(...pavement, 0.6) < 0.02, 'pavement');
  assert(grassiness(...mud, 0.48) < 0.02, 'marsh mud');
  // A synthetic site: tan turf crossed by a 3 m path.
  const site = { id: 'test', bounds: [0, 0, 60, 30], areas: [{ kind: 'meadow', ring: [[0, 0], [60, 0], [60, 30], [0, 30]] }] };
  const width = 80, height = 40, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = Math.abs(x - 40) < 2 ? path : tan, p = (y * width + x) * 4;
      data.set([...c.map((v) => Math.round(v * 255)), 255], p);
    }
  const r = turfRaster(site, { photo: { width, height, data } });
  assert(densityAt(r, 10, 15) > 0.95 && densityAt(r, 50, 15) > 0.95);
  assert.equal(r.density[rasterIndex(r, 30, 15)], 0);
});

test('fewer tufts stand farther from the cab, and the whole share is kept near it', () => {
  const { near, power } = BLADE_QUALITY.high;
  assert(keepAt(0, near, power) >= 1.25 && keepAt(near, near, power) >= 1.25 - 1e-9);
  let last = Infinity;
  for (let d = near; d <= 60; d += 2) {
    const k = keepAt(d, near, power);
    assert(k <= last);
    last = k;
  }
  assert(keepAt(40, near, power) < 0.03);
});

test('the blade field stays within its budget in the middle of the airfield and builds around the cab', () => {
  const scene = new T.Scene();
  const field = createBladeField(scene, { ground, quality: 'high' });
  for (const r of Object.values(rasters)) field.addSite(r);
  const cab = { x: -6200, z: -960, heading: 1.2 };
  for (let i = 0; i < 400; i++) {
    const before = field.info().generated;
    field.update(cab, i / 60);
    if (i > 2 && field.info().generated === before) break;
  }
  const info = field.info(), geometry = scene.getObjectByName('Coastal grass blades').geometry;
  assert.equal(geometry.instanceCount, info.tufts);
  assert(info.tufts > 3000 && info.tufts <= BLADE_QUALITY.high.capacity, String(info.tufts));
  const a = geometry.getAttribute('tuftA');
  for (let i = 0; i < info.tufts; i++) assert(Math.hypot(a.getX(i) - cab.x, a.getZ(i) - cab.z) <= BLADE_QUALITY.high.radius + 1.5);
  // On Mason St at the end of the drive: only the roadside strip has blades.
  field.update({ x: roadEnd.x, z: roadEnd.z, heading: roadEnd.heading }, 10);
  for (let i = 0; i < 200; i++) field.update({ x: roadEnd.x, z: roadEnd.z, heading: roadEnd.heading }, 10 + i / 60);
  assert(field.info().tufts > 200 && field.info().tufts < info.tufts);
});

test('every shader patch point exists in the installed three.js', () => {
  const standard = () => ({ vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader, uniforms: {} });
  const blades = patchBladeShader(standard()), groundShader = patchCoastalGround(standard());
  assert.match(blades.vertexShader, /grassFocus/);
  assert.match(blades.fragmentShader, /directSpecular \*= 0\.0/);
  assert.match(groundShader.fragmentShader, /turfMap/);
  assert.match(groundShader.fragmentShader, /fcReliefNormal|relief \* turf/);
});

test('the Crissy Field grass stays a live green (keep list, issue 529)', () => {
  const [fresh, dry] = [...TURF_COLOR.slice(TURF_COLOR.indexOf('vec3 leaf')).matchAll(/vec3\( ([\d.]+), ([\d.]+), ([\d.]+) \)/g)].map((m) => m.slice(1).map(Number));
  for (const [r, g, b] of [fresh, dry]) assert.ok(g > r * 1.9 && g > b * 3, `green, not olive: ${r} ${g} ${b}`);
  assert.doesNotMatch(TURF_COLOR.slice(TURF_COLOR.indexOf('vec3 turfColor')), /lawnOlive/, 'the photograph itself is not tinted');
});
