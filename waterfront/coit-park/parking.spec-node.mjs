import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {drapePavement} from '../../src/render/pavement-drape.ts';
import { levelTile } from '../road-level/index.mjs';
import {gradeTelegraphTile} from '../city-surfaces/telegraph.mjs';
import {prepareTelegraphMesh} from '../city-surfaces/telegraph-render.js';
import {roadGround} from '../crossings/streets.mjs';
import {planKerb, pointGrid} from '../street-life/plan.mjs';
import {streetModel} from '../street-vehicles.mjs';
import {roadSurface} from '../wet-pavement/road-surface.js';
import {prepareWorld} from '../world.mjs';
import {addCoitPlaza, parkedInStalls, stalls, TOWER} from './plaza.js';

const read = file => readFileSync(new URL('../../public/' + file, import.meta.url));
const tile = file => read('tiles/sf/' + file);
const json = file => JSON.parse(tile(file));
const {world, roads} = prepareWorld(tile('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const ground = (x, z) => roadGround(world, x, z);

test('both Coit car tiers sit on the drawn Telegraph Hill road at the same four tyre patches', async t => {
  // Decode the shipped models without needing a browser to open their textures.
  const previous = {self: globalThis.self, createImageBitmap: globalThis.createImageBitmap};
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({width: 1, height: 1});
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const loader = createTileLoader();
  const parse = async bytes => (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')).scene;
  const model = async (id, suffix) => (await parse(read('models/waterfront-fleet/' + id + suffix))).getObjectByName(id);

  // TileStreamer splits coarse road triangles at the terrain lattice on admission.
  const root = await parse(tile('t-3_-2.glb'));
  const {ground: field} = (raw => levelTile(gradeTelegraphTile(raw), raw.ground))(json('t-3_-2.collider.json'));
  prepareTelegraphMesh(root, field);
  const road = root.getObjectByName('roads');
  road.geometry = drapePavement(road.geometry, road.matrixWorld, [field]) ?? road.geometry;
  const pavement = roadSurface(root, [road.material]);
  pavement.refresh();

  let samples = 0;
  const state = addCoitPlaza(new T.Scene(), (x, z) => { samples++; return ground(x, z); }, {
    loadVehicle: id => model(id, '.glb'),
    loadVehicleFar: id => model(id, '.lod2.glb'),
  });
  const eye = {x: TOWER[0], y: ground(...TOWER), z: TOWER[1]};
  state.update(eye);
  await state.carsReady;
  const initialSamples = samples;
  const cars = parkedInStalls();
  function matrices(suffix) {
    const result = [];
    for (const mesh of state.cars.children) {
      if (!mesh.visible || !mesh.name.endsWith(suffix)) continue;
      const family = mesh.name.split(':')[2];
      const row = cars.filter(c => c.model === family);
      assert.equal(mesh.count, row.length);
      for (const [i, c] of row.entries()) {
        const matrix = new T.Matrix4();
        mesh.getMatrixAt(i, matrix);
        assert.ok(Math.abs(matrix.elements[12] - c.x - Math.sin(c.heading) * c.nudge) < .0001);
        assert.ok(Math.abs(matrix.elements[14] - c.z + Math.cos(c.heading) * c.nudge) < .0001);
        result[c.index] = matrix;
      }
    }
    return result;
  }
  state.update(eye);
  const contact = state.cars.getObjectByName('parked:contact');
  assert.equal(contact.count, cars.length);
  assert.equal(contact.visible, true);
  const near = matrices(':rest');
  assert.deepEqual(matrices(':paint'), near);
  state.update({...eye, y: eye.y + 200});
  assert.deepEqual(matrices(':far'), near);
  assert.equal(contact.visible, false, 'distant lots skip the contact shadows');
  state.update(eye);
  assert.deepEqual(matrices(':rest'), near);
  assert.equal(contact.visible, true);
  assert.equal(samples, initialSamples, 'tier changes reuse the original parking poses');

  const errors = [];
  for (const car of cars) {
    assert.ok(near[car.index], 'missing car in stall ' + car.index);
    for (const {hub, radiusM} of Object.values(streetModel(car.model).wheels)) {
      const p = new T.Vector3(...hub);
      p.y -= radiusM;
      p.applyMatrix4(near[car.index]);
      const y = pavement.height(p.x, p.z);
      assert.ok(Number.isFinite(y), 'missing road in stall ' + car.index);
      errors.push(Math.abs(p.y - y));
    }
  }
  assert.equal(errors.length, 38 * 4);
  // A rigid chassis straddling a crease can only fit the average plane there.
  errors.sort((a, b) => a - b);
  assert.ok(errors.at(-1) < .05, 'worst tyre gap ' + errors.at(-1));
  assert.ok(errors[Math.floor(.9 * errors.length)] < .03, '90% of tyres within 3 cm of the road');
  assert.ok(errors[errors.length / 2] < .01, 'most tyres within 1 cm of the road');
});

test('the kerb planner leaves the perpendicular bays clear and keeps the opposite and downhill rows', () => {
  const {occupied} = addCoitPlaza(new T.Scene(), ground);
  const bays = stalls();
  assert.equal(bays.length, 60);
  assert.ok(bays.every(c => occupied(c.x, c.z)), 'empty bays are reserved before the models arrive');
  const degree = new Map(), rules = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  for (const r of json('parking.json').rules) {
    const key = r.edge + '/' + r.side;
    if (!rules.has(key)) rules.set(key, new Set());
    rules.get(key).add(r.kind);
  }
  const hydrants = pointGrid(json('hydrants.json').hydrants.map(h => [h.x, h.z]));
  const noPark = pointGrid(json('street-signs.json').curb
    .filter(c => c.kind === 'noParking' || c.kind === 'tow').map(c => [c.x, c.z]));
  const plan = occupied => planKerb([-1230, -881, -985, -660], {roads, degree, ground, rules, hydrants, noPark, occupied, packed: true}).cars;
  const before = plan(), after = plan(occupied);
  const inBay = c => bays.some(b => Math.hypot(c.x - b.x, c.z - b.z) < 4);
  // (a car beside an emptied place may be of another type now, so lengths and places move a little)
  const kept = before.filter(c => !inBay(c));
  assert.ok(before.length - kept.length > 10, 'the planner would fill the bays');
  assert.ok(after.every(c => !inBay(c)), 'no car in a bay');
  assert.ok(Math.abs(after.length - kept.length) <= 4, `${after.length} of ${kept.length} other cars stay`);
  assert.ok(after.some(c => c.id.startsWith('c12479001L:')));
  assert.ok(after.some(c => c.id.startsWith('c12479002R:') && c.y < 70));
});
