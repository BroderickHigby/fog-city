import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HOUSES, REPLACED_IDS, ALONG, TOWARD, GROVE_NODE, lotFrame, parkRing, CORNERS, SIDEWALK_BACK } from './site.mjs';
import { buildRow } from './row.js';
import { plantTrees } from './park.js';
import { PLAYGROUND, RESTROOM, TENNIS, BEDS, POSTCARD, inPolygon, onFeature, keptCrowns } from './park-plan.mjs';
import { referenceConifer } from './conifers.js';
import { createAlamoSquare } from './index.js';
import survey from './park-survey.json' with { type: 'json' };
import neighbours from './neighbours.json' with { type: 'json' };
import { neighbourHouse, westerfeld, WESTERFELD } from './neighbours.js';
import { readFileSync as readPack } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { FIRST_M } from '../load-time/near-first.mjs';
import { toldPlace } from '../load-time/used-at.mjs';

const tile = JSON.parse(readFileSync(new URL('../../public/tiles/sf/t-7_4.collider.json', import.meta.url)));
const records = new Map(tile.buildings.map((b) => [b.id, b]));
const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
const nodeAt = (x, z) => roads.nodes.find((n) => Math.hypot(n.x - x, n.z - z) < 0.5);
const along = (x, z) => (x - GROVE_NODE[0]) * ALONG[0] + (z - GROVE_NODE[1]) * ALONG[1];
const east = (x, z) => -((x - GROVE_NODE[0]) * TOWARD[0] + (z - GROVE_NODE[1]) * TOWARD[1]);
// A sloping sidewalk like Steiner's (61.4 m at Grove, 69.1 m at Hayes).
const ground = (x, z) => 61.4 + along(x, z) * 0.075;

test('the street frame sits on the city street graph: Steiner at Grove and Hayes, and the park corners', () => {
  assert.ok(nodeAt(...GROVE_NODE), 'Grove and Steiner node');
  assert.ok(nodeAt(...CORNERS.steinerHayes), 'Hayes and Steiner node');
  for (const c of Object.values(CORNERS)) assert.ok(nodeAt(...c), 'park corner ' + c);
  assert.ok(Math.abs(ALONG[0] * TOWARD[0] + ALONG[1] * TOWARD[1]) < 1e-9);
  assert.ok(TOWARD[0] < -0.9, 'the row faces west, to the park');
});

test('each house replaces its own city footprint, north to south from Grove: 722, 720 ... 710', () => {
  assert.deepEqual(HOUSES.map((h) => h.address.split(' ')[0]), ['722', '720', '718', '716', '714', '712', '710']);
  assert.equal(new Set(REPLACED_IDS).size, HOUSES.length);
  let last = -Infinity;
  for (const h of HOUSES) {
    const b = records.get(h.footprint);
    assert.ok(b, h.address + ' footprint in tile t-7_4');
    const cs = b.footprint.reduce((s, [x, z]) => s + along(x, z), 0) / b.footprint.length;
    assert.ok(cs > h.s0 && cs < h.s1, `${h.address}: footprint centre ${cs.toFixed(1)} inside its lot ${h.s0}-${h.s1}`);
    assert.ok(h.s0 >= last - 1e-9, h.address + ' lots do not overlap');
    last = h.s1;
    const width = h.s1 - h.s0;
    assert.ok(h.form === 'corner' ? width > 8.5 && width < 10 : width > 6.8 && width < 7.3, h.address + ' lot width');
    const backs = b.footprint.map(([x, z]) => east(x, z));
    assert.ok(Math.abs(Math.max(...backs) - h.back) < 0.6, h.address + ' rear wall on the survey');
    assert.ok(new Set(Object.values(h.paint)).size >= 5, h.address + ' paints its own scheme of colours');
  }
  // The apartment house on the Hayes corner is not replaced.
  assert.ok(!REPLACED_IDS.includes('201006.0008586'));
});

test('the row builds whole, steps up the slope toward Hayes, and keeps to its budgets', () => {
  const origin = [-3445, 64, 2135];
  const { near, far, houses } = buildRow(ground, origin);
  const nearTriangles = Object.values(near).reduce((s, m) => s + m.triangles, 0);
  const farTriangles = Object.values(far).reduce((s, m) => s + m.triangles, 0);
  assert.ok(nearTriangles > 30000 && nearTriangles < 150000, 'near triangles ' + nearTriangles);
  assert.ok(farTriangles < 3000, 'far triangles ' + farTriangles);
  for (const m of [...Object.values(near), ...Object.values(far)]) assert.ok(m.p.every(Number.isFinite));
  for (let i = 2; i < houses.length; i++) assert.ok(houses[i].datum > houses[i - 1].datum, houses[i].address + ' stands higher than its northern neighbour');
  for (const h of houses) {
    const tall = h.peak - h.datum;
    assert.ok(tall > 13.5 && tall < 16.5, `${h.address} is ${tall.toFixed(1)} m to the peak`);
  }
  // Every house stands on its lot: the near geometry stays inside the lots, out to the stair on the sidewalk.
  const pos = near.paint.p;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] + origin[0], z = pos[i + 2] + origin[2];
    assert.ok(along(x, z) > HOUSES[0].s0 - 2.5 && along(x, z) < HOUSES.at(-1).s1 + 0.8, 'inside the block');
    assert.ok(east(x, z) > SIDEWALK_BACK - 2.4 && east(x, z) < 30, 'between the sidewalk and the rear lot line');
  }
  // Lit rooms for the night: a share of the glass carries the light flag.
  const lit = near.glass.l.filter((v) => v === 1).length / near.glass.l.length;
  assert.ok(lit > 0.15 && lit < 0.7, 'lit glass share ' + lit.toFixed(2));
});

test('the park survey, features and trees stay inside the square and keep the postcard lawn open', () => {
  const ring = parkRing();
  const inPark = (x, z, m = 0) => inPolygon(x, z, ring) && ring.every((p, i) => {
    const q = ring[(i + 1) % 4], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz);
    return Math.abs((x - p[0]) * dz - (z - p[1]) * dx) / l >= m;
  });
  for (const f of [PLAYGROUND, RESTROOM, TENNIS, ...BEDS]) assert.ok(inPark(f.x, f.z, 8), 'feature inside the park');
  // The postcard lawn runs from the hilltop to the Steiner sidewalk (its east points reach over the street).
  for (const p of POSTCARD) assert.ok(p[0] > -3600 && p[0] < -3440 && p[1] > 2090 && p[1] < 2210, 'postcard lawn on the east side');
  assert.ok(survey.crowns.length > 120);
  const kept = keptCrowns(survey.crowns);
  for (const [x, z] of kept) { assert.ok(inPark(x, z), 'crown in the park'); assert.ok(!onFeature(x, z, -1.5)); }
  const trees = plantTrees();
  const forms = new Set(trees.map((t) => t.form));
  for (const f of ['cypress', 'pine', 'willow', 'ficus', 'broad']) assert.ok(forms.has(f), 'has ' + f);
  for (const t of trees) {
    assert.ok(!(t.form !== 'ficus' && inPolygon(t.x, t.z, POSTCARD) && t.form !== 'willow'), 'no tree on the postcard lawn');
    assert.ok(t.height > 4 && t.height <= 25 && t.crown > 3 && t.crown < 30, t.form + " " + t.height + " " + t.crown);
  }
  const image = statSync(new URL('./park-ground.webp', import.meta.url));
  assert.ok(image.size > 50000 && image.size < 2_000_000, 'ground image size');
});

test('the reference conifers stay light', () => {
  for (const [kind, v] of [['cypress', 0], ['cypress', 2], ['pine', 1]]) {
    const g = referenceConifer(kind, v);
    const tris = ['core', 'sprays', 'wood'].reduce((s, k) => s + g[k].getAttribute('position').count / 3, 0);
    assert.ok(tris < 2200, kind + ' triangles ' + tris);
    assert.ok(g.core.boundingSphere.radius < 13);
  }
});

test('createAlamoSquare adds one group and hands main.js the replaced footprints', () => {
  const scene = new T.Scene();
  // The park's lawn stands 1.5 m above the sidewalks once inside the edge, as along Fulton and Hayes.
  const ring = parkRing();
  const terrain = (x, z) => ground(x, z) + (inPolygon(x, z, ring) ? Math.min(1.5, ring.reduce((m, p, i) => {
    const q = ring[(i + 1) % 4], dx = q[0] - p[0], dz = q[1] - p[1];
    return Math.min(m, Math.abs((x - p[0]) * dz - (z - p[1]) * dx) / Math.hypot(dx, dz));
  }, Infinity) * 0.5) : 0);
  const a = createAlamoSquare(scene, { tiles: [] }, { quality: 'high', ground, terrain });
  assert.deepEqual(a.replacedIds.slice(0, REPLACED_IDS.length), [...REPLACED_IDS]);
  assert.equal(new Set(a.replacedIds).size, a.replacedIds.length, 'no footprint replaced twice');
  assert.equal(scene.children.length, 1);
  assert.equal(scene.children[0].name, 'Alamo Square');
  const info = a.info();
  assert.equal(info.houses.length, 7);
  assert.ok(info.park.walls >= 4 && info.park.grand >= 8, 'edge walls and the grand stair ' + JSON.stringify(info.park));
  a.dispose();
  assert.equal(scene.children.length, 0);
  void lotFrame;
});

test('the houses round the other three sides replace real city footprints facing the park, in a light tier', () => {
  const pack = decodeColliderPack(new Uint8Array(readPack(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))));
  const all = new Map(pack.tiles.flatMap((t) => t.buildings.map((b) => [b.id, b])));
  const ids = neighbours.houses.map((r) => r[0]);
  assert.ok(ids.length >= 40);
  assert.ok(ids.includes(WESTERFELD), 'the Westerfeld house on Fulton and Scott');
  for (const id of ids) { assert.ok(all.has(id), id + ' is a city footprint'); assert.ok(!REPLACED_IDS.includes(id)); }
  for (const side of ['Fulton', 'Scott', 'Hayes']) assert.ok(neighbours.houses.filter((r) => r[1] === side).length >= 10, side);
  let s = 1; const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const scheme = ['#7f8b78', '#ece5d2', '#4b3a2c', '#5e6a55'];
  for (const style of ['italianate', 'stick', 'queen']) {
    const h = neighbourHouse(style, 7.6, 24, 14, 1, scheme, rand);
    const tris = Object.values(h.meshers).reduce((t, m) => t + m.triangles, 0);
    assert.ok(tris > 400 && tris < 4000, style + ' triangles ' + tris);
    assert.ok(h.peak > 11 && h.peak < 19, style + ' height ' + h.peak);
  }
  const w = westerfeld(13, 28, 2, rand);
  assert.ok(w.peak > 20, 'the belvedere rises above the cornice');
});

test('the start on Fillmore Street, 250 m from the square, waits for none of its benches, bins and mast lamps', (t) => {
  const start = { x: -3369, z: 1769 }, { nx, nz } = survey.grid;
  // (the models are asked for in a page only, and benches and bins once the picture with the park's paths is read: here a path every 20 m)
  const data = Array.from({ length: nx * nz * 4 }, (_, i) => 32 * (Math.floor(i / 4 / nx) % 40 < 4 ? 2 : 1));
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }) }) };
  globalThis.Image = class { width = nx; height = nz; set src(_) { this.onload(); } };
  t.after(() => { delete globalThis.document; delete globalThis.Image; });
  for (const loader of [GLTFLoader, T.TextureLoader]) t.mock.method(loader.prototype, 'load', () => new T.Texture());
  createAlamoSquare(new T.Scene(), { tiles: [] }, { quality: 'high', ground, terrain: ground }).dispose();
  for (const file of ['bench-city', 'litter-bin_lod1', 'lamp-cobra']) {
    const { uses } = toldPlace(`models/street/${file}.glb`), places = uses.flatMap(({ p, reach }) => p.map(([x, z]) => ({ far: Math.hypot(x - start.x, z - start.z), reach })));
    assert.ok(places.length > 1, file + ' stands in the square');
    // (a file that is drawn from nearer only does not hold the loading photo: ../load-time/near-first.mjs)
    assert.deepEqual(places.filter(({ far, reach }) => far <= Math.min(reach, FIRST_M)), [], file);
  }
});
