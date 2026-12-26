// node --test waterfront/marina-landmarks/fort-mason-yard.spec-node.mjs
// The yard of Fort Mason Center is paved and level to its seawall, and its stalls and parked cars fit it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { groundWater, meshGroundHeight } from '../../src/sim/world.ts';
import { createGroundCover } from '../city/ground-cover.js';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { BUILDING_A, PIER_SHEDS, STOREHOUSES, STOREHOUSE_FORM } from './sites.mjs';
import { pointInRing } from './geometry.js';
import { rectFrame } from './parts.js';
import { PIER_DOORS, WALL_END, YARD, createYard, deckToWall, inYard, yardAt, yardLocal, yardParkedCars, yardStalls } from './fort-mason-yard.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const yard = createYard(ground);
const { stalls } = yardStalls();

test('the frame is the inverse of itself, and the seawall runs square to the halls and in front of the piers', () => {
  const [s, t] = yardLocal(...yardAt(37, 12));
  assert.ok(Math.abs(s - 37) < 1e-3 && Math.abs(t - 12) < 1e-3);
  for (const def of PIER_SHEDS) { const gap = deckToWall(def); assert.ok(gap > 4 && gap < 8, `${def.id}: ${gap}`); }
  for (const def of STOREHOUSES) assert.ok(Math.abs(yardLocal(...def.nw)[1] - yardLocal(...def.ne)[1]) < .5, def.id);
});

test('the paving is level to the wall, for shoes and for tires, and never under the ground', () => {
  for (let s = 6; s < WALL_END - 14; s += 3) for (const t of [.6, 3, 8, 15, 26]) {
    const [x, z] = yardAt(s, t), top = yard.top(x, z), y = ground(x, z);
    assert.ok(top >= yard.deck && top >= y + .149, `${s},${t}`);
    assert.ok(top < yard.deck + .75, `${s},${t}: a step of ${top - yard.deck}`);
    if (y < yard.deck - .25) assert.equal(yard.edge(x, z), yard.deck);
  }
  assert.equal(yard.top(...yardAt(40, -2)), null);
  assert.equal(yard.edge(...yardAt(40, -2)), null);
});

// (from 176 m on the shore bank of the road begins, under Pier 3)
test('the wall stands in water between the piers: no beach in front of it', () => {
  for (const [a, b] of [[20, PIER_DOORS[1][0]], [PIER_DOORS[1][1], PIER_DOORS[2][0]]]) {
    for (let s = a + 1; s < Math.min(b - 1, 176); s += 3) assert.ok(ground(...yardAt(s, -1)) < 1.3, `ground ${ground(...yardAt(s, -1)).toFixed(2)} at ${s}`);
  }
  assert.ok(groundWater(world, ...yardAt(50, -14)));
});

test('no lawn grows in the yard', () => {
  const cover = createGroundCover({ roads, cells: null });
  const pos = [];
  for (let s = 20; s < 180; s += 8) for (let t = 4; t < 28; t += 8) for (const [a, b] of [[0, 0], [0, 5], [5, 0]]) { const [x, z] = yardAt(s + a, t + b); pos.push(x, 6, z); }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(pos.map(() => .5), 3));
  assert.equal(cover.tintNear(geo, new T.Matrix4()), 0);
});

test('every stall lies on the paving, clear of the halls, their docks, the pier doors, the road and each other', () => {
  assert.ok(stalls.length > 150, `${stalls.length}`);
  const halls = [...STOREHOUSES.map((d) => [d, STOREHOUSE_FORM.dockWidth]), [BUILDING_A, 3]].map(([d, pad]) => {
    const f = rectFrame(d);
    return [f.at(-pad, -1), f.at(f.W + pad, -1), f.at(f.W + pad, f.L + 1), f.at(-pad, f.L + 1)];
  });
  const lane = roads.edges.filter((e) => e.name === 'Lower Fort Mason St');
  assert.equal(lane.length, 1);
  for (const st of stalls) {
    for (const [x, z] of [...st.corners, [st.x, st.z]]) {
      assert.ok(pointInRing(x, z, YARD), st.id);
      assert.ok(!halls.some((h) => pointInRing(x, z, h)), `${st.id} at a hall`);
      const [s, t] = yardLocal(x, z);
      assert.ok(t > 28 || !PIER_DOORS.some(([a, b]) => s > a && s < b), `${st.id} at a pier door`);
      for (const e of lane) for (let i = 1; i < e.points.length; i++) {
        const [a, b] = [e.points[i - 1], e.points[i]], dx = b[0] - a[0], dz = b[1] - a[1];
        const k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
        assert.ok(Math.hypot(x - a[0] - dx * k, z - a[1] - dz * k) > roadHalfWidth(e) + 3, `${st.id} on the road`);
      }
    }
  }
  for (let i = 0; i < stalls.length; i++) for (let j = i + 1; j < stalls.length; j++) {
    assert.ok(Math.hypot(stalls[i].x - stalls[j].x, stalls[i].z - stalls[j].z) > 2.6, `${stalls[i].id} ${stalls[j].id}`);
  }
});

test('the parked cars stand in stalls on the paving, the same ones every time', () => {
  const cars = yardParkedCars(ground);
  assert.ok(cars.length > 40 && cars.length < 100, `${cars.length}`);
  assert.deepEqual(cars.map((c) => c.id), yardParkedCars(ground).map((c) => c.id));
  assert.equal(new Set(cars.map((c) => c.id)).size, cars.length);
  for (const { state } of cars) {
    const st = stalls.find((p) => p.x === state.x && p.z === state.z);
    assert.ok(st && inYard(state.x, state.z));
    const off = Math.abs(Math.sin(state.heading - st.heading));
    assert.ok(off < 1e-6);
  }
});
