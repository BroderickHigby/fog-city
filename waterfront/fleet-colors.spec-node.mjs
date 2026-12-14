import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STREET_COLORS } from './fleet-colors.mjs';
import { parkedTint } from './sports-cars.mjs';
import { electricVehicles, sportsVehicles, streetVehicles } from './street-vehicles.mjs';
import { fleetPaint } from './taxi-lighting/fleet-materials.js';
import { createTrafficView } from './traffic-view.js';

test('traffic and EV paint persists across model upgrades and parking', async t => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => {
    const scene = new T.Group();
    scene.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ name: 'paint' })));
    return { scene };
  });
  const vehicles = [...streetVehicles, ...electricVehicles].map(model => ({ model }));
  vehicles[0].paint = '#713563';
  const { group } = await createTrafficView(new T.Scene(), { vehicles });
  const paints = () => group.getObjectsByProperty('isMesh', true).map(o => '#' + o.material.color.getHexString());
  const expected = vehicles.map((v, i) => i ? STREET_COLORS[i] : '#713563');
  assert.deepEqual(paints(), expected);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(paints().length > vehicles.length, 'full tiers loaded');
  assert.deepEqual(new Set(paints()), new Set(expected));
  assert.deepEqual(vehicles.map(v => parkedTint(v, STREET_COLORS)), expected);
  assert.equal(parkedTint({ model: sportsVehicles[0], tint: 3 }, STREET_COLORS), sportsVehicles[0].tints[3]);
});

test('grid highlights stay close to the mapped finish without adding a clearcoat shader', () => {
  const starter = new T.MeshStandardMaterial({ name: 'paint', roughness: .38, metalness: .28 });
  const grid = fleetPaint(starter);
  assert.equal(grid.type, starter.type);
  assert.ok(grid.metalness > starter.metalness && grid.metalness < 1);
  assert.ok(grid.roughness < starter.roughness);
  const mask = new T.Texture();
  const full = new T.MeshPhysicalMaterial({ name: 'paint', metalnessMap: mask, roughnessMap: mask, metalness: 1 });
  const mapped = fleetPaint(full);
  assert.equal(mapped.metalnessMap, mask);
  assert.equal(mapped.metalness, 1);
  assert.ok(mapped.ior > full.ior);
  // The shipped sedan's roughness channel averages ~0.78 across the body.
  assert.ok(Math.abs(grid.roughness - mapped.roughness * .78) < .02);
});
