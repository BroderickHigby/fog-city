import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GARDEN_SHARE, PATH_M, STRIP, gardenPlants, gardenSide, gardensOf, lineOf } from './plan.mjs';
import { createSidewalkGardens, gardenShapes } from './index.js';
import { openings } from '../street-life/openings.mjs';

const json = (n) => JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + n, import.meta.url)));
const roads = json('roads.json'), homes = roads.edges.filter((e) => e.kind === 'residential' && e.points.length > 1 && lineOf(e.points).length > 60);
const street = { id: 'a', kind: 'residential', widthM: 12, points: [[0, 0], [0, -120]] };

test('about one side in two of the home streets, none Downtown or in Chinatown', () => {
  const share = (district) => homes.filter((e) => gardenSide(e, 1, district)).length / homes.length;
  for (const d of ['Sunset/Parkside', 'Excelsior', 'Potrero Hill', 'Bernal Heights', 'Outer Richmond']) assert.ok(share(d) > 0.42 && share(d) < 0.72, d + ' ' + share(d));
  for (const d of ['Financial District/South Beach', 'Chinatown', 'South of Market', 'Tenderloin', null]) assert.equal(share(d), 0);
  const names = new Set(json('districts.json').districts.map((d) => d.name));
  for (const d of Object.keys(GARDEN_SHARE)) assert.ok(names.has(d), d);
});

test('a garden keeps off doors, posts, trees and corners, and leaves the path free', () => {
  // Houses on the right (east) of a street that runs north: walls 4 m from the curb, a garage door every 8 m.
  const pieces = []; for (let z = -8; z > -116; z -= 8) pieces.push({ piece: 'garage', x: 10, z, angle: -Math.PI / 2, sx: 1 });
  const post = { x: 6.6, z: -29 }, shut = openings(pieces, [['t', 6.85, -60.5]]);
  let all = 0;
  for (let i = 0; i < 40; i++) for (const g of gardensOf({ ...street, id: 'a' + i }, 1, (x, z, r) => !shut(x, z, r) && Math.hypot(x - post.x, z - post.z) > r + 0.3)) {
    all++;
    for (const r of g.rows) {
      assert.ok(Math.abs(r.x - (6 + (STRIP.from + STRIP.to) / 2)) < 0.01 && r.nx > 0.99);
      assert.ok(r.z < -10.9 && r.z > -109.1); assert.ok(r.x + r.half + PATH_M < 8.35 + 0.01);
      for (const p of pieces) assert.ok(Math.abs(r.z - p.z) > 1.4, 'garage');
      assert.ok(Math.hypot(r.x - post.x, r.z - post.z) > 0.6 && Math.hypot(r.x - 6.85, r.z + 60.5) > 0.6);
    }
  }
  assert.ok(all > 150, String(all));
});

test('plants stay in their bed, a few hundred in a street', () => {
  for (const g of gardensOf(street, -1, () => true)) {
    const plants = gardenPlants(g);
    assert.ok(plants.length >= 4 && plants.length <= 16);
    for (const p of plants) { assert.ok(Math.abs(p.across) + p.wide < 0.5 && p.height < 1); assert.ok(p.row >= 0 && p.row < g.rows.length - 1 && p.t >= 0 && p.t <= 1); }
  }
});

test('edge and soil face up and out on both sides of the street, on a slope too', () => {
  for (const dir of [1, -1]) {
    const gardens = gardensOf(street, dir, () => true); for (const g of gardens) for (const r of g.rows) r.y = 5 - r.z * 0.2;
    const { rim, soil } = gardenShapes(gardens), n = (o, i) => { const v = (k) => new T.Vector3(...o.xyz.slice(o.index[i + k] * 3, o.index[i + k] * 3 + 3)), a = v(0); return { n: v(1).sub(a).cross(v(2).sub(a)).normalize(), a }; };
    for (let i = 0; i < soil.index.length; i += 3) assert.ok(n(soil, i).n.y > 0.9);
    let up = 0, out = 0, ends = 0;
    for (let i = 0; i < rim.index.length; i += 3) {
      const f = n(rim, i);
      if (Math.abs(f.n.y) > 0.9) { assert.ok(f.n.y > 0); up++; } else if (Math.abs(f.n.z) > 0.9) { const g = gardens.reduce((a, b) => (Math.abs(b.z - f.a.z) - b.half < Math.abs(a.z - f.a.z) - a.half ? b : a)); assert.ok(f.n.z * (f.a.z - g.z) > 0, 'end faces in'); ends++; } else if (Math.abs(f.n.x) > 0.9) { assert.ok(f.n.x * (f.a.x - dir * 6.67) > 0, 'side faces in'); out++; }
    }
    assert.ok(up > 10 && out > 10 && ends > 4);
  }
});

test('drawn only on the stone, after the houses are planned, in three draws', () => {
  const scene = new T.Scene(); let ready = false;
  const layer = createSidewalkGardens(scene, { edges: Array.from({ length: 6 }, (_, i) => ({ ...street, id: 'b' + i, points: [[i * 30, 0], [i * 30, -120]] })) }, {
    stone: (x, z) => (z < -60 ? 3 : null), houses: { district: () => 'Bernal Heights', doors: () => (ready ? () => false : null) }, material: new T.MeshBasicMaterial() });
  layer.update({ x: 60, z: -60 }); assert.equal(layer.info().gardens, 0); assert.ok(layer.info().waiting);
  ready = true; for (let i = 0; i < 60; i++) layer.update({ x: 60, z: -60 });
  assert.ok(layer.info().gardens > 5, JSON.stringify(layer.info()));
  for (const g of layer.near()) for (const r of g.rows) { assert.ok(r.z < -60); assert.equal(r.y, 3); }
  const g = layer.near()[0], hydrant = createSidewalkGardens(scene, { edges: [{ ...street, id: 'b0', points: [[0, 0], [0, -120]] }] }, { stone: () => 3, houses: { district: () => 'Bernal Heights', doors: () => () => false }, things: () => [{ x: g.x, z: g.z }], material: new T.MeshBasicMaterial() });
  hydrant.update({ x: 0, z: -60 }); assert.ok(!hydrant.near().some((o) => o.x === g.x && o.z === g.z));
  let draws = 0; layer.root.traverse((o) => { if (o.isMesh) draws++; }); assert.equal(draws, 3);
});

test('no sidewalk garden on the middle strip of a divided street', () => {
  const half = (id, x, up) => ({ ...street, id, name: 'Wide St', kind: 'arterial', oneway: true, a: up ? 'n' : 's', b: up ? 's' : 'n', points: up ? [[x, 0], [x, -120]] : [[x, -120], [x, 0]] });
  for (let i = 0; i < 12; i++) {
    const layer = createSidewalkGardens(new T.Scene(), { edges: [half('u' + i, 8, true), half('d' + i, -8, false)] }, { stone: () => 3, houses: { district: () => 'Bernal Heights', doors: () => () => false }, material: new T.MeshBasicMaterial() });
    layer.update({ x: 0, z: -60 });
    for (const g of layer.near()) assert.ok(Math.abs(g.x) > 14, String(g.x));
  }
});
