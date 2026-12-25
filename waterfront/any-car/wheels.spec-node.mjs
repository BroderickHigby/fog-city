import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { FLEET_TIER_FILES } from '../fleet-tiers.mjs';
import { electricVehicles, streetVehicles } from '../street-vehicles.mjs';
import { restingSuspension } from '../suspension.mjs';
import { familyWheels } from './wheels.mjs';

const model = streetVehicles.find((m) => m.id === 'sedan');
const car = (more) => ({ speed: 0, lateral: 0, yawRate: 0, steer: 0, ...more });
function body() {
  const root = new T.Group(), hubs = {};
  for (const [name, x, z] of [['FL', -.77, -1.33], ['FR', .77, -1.33], ['RL', -.77, 1.33], ['RR', .77, 1.33]]) {
    const hub = hubs[name] = new T.Group();
    hub.name = 'wheel_' + name;
    hub.position.set(x, model.wheelRadiusM, z);
    root.add(hub);
  }
  root.updateMatrix();
  return { root, hubs, wheels: familyWheels(root, model.wheelRadiusM) };
}

test('every street car has four wheels to turn, near and middle', () => {
  const folder = new URL('../../public/models/waterfront-fleet/', import.meta.url);
  for (const { id } of [...streetVehicles, ...electricVehicles]) for (const file of FLEET_TIER_FILES.slice(0, 2)) {
    let bytes;
    try { bytes = readFileSync(new URL(id + file, folder)); } catch { assert.notEqual(file, '.glb', id + ' has its middle file'); continue; }
    const names = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12))).nodes.map((n) => n.name);
    for (const k of ['FL', 'FR', 'RL', 'RR']) assert.ok(names.includes('wheel_' + k), id + file + ' wheel_' + k);
  }
});

test('the wheels roll with the speed, back in reverse, and stand when the car stands', () => {
  const { root, hubs, wheels } = body(), up = root.matrix.elements, dt = .02;
  wheels.update(car({ speed: 10 }), restingSuspension(), up, dt);
  for (const hub of Object.values(hubs)) assert.ok(Math.abs(hub.rotation.x + 10 * dt / model.wheelRadiusM) < 1e-9);
  const at = hubs.FL.rotation.x;
  wheels.update(car(), restingSuspension(), up, dt);
  assert.equal(hubs.FL.rotation.x, at);
  wheels.update(car({ speed: -3 }), restingSuspension(), up, dt);
  assert.ok(hubs.FL.rotation.x > at);
});

test('the front pair steers the way of the wheel, the rear pair stays straight', () => {
  const { root, hubs, wheels } = body();
  wheels.update(car({ steer: .4 }), restingSuspension(), root.matrix.elements, .02);
  assert.ok(hubs.FL.rotation.y < -.3 && hubs.FR.rotation.y < hubs.FL.rotation.y, 'right, the inner wheel more');
  assert.ok(Math.abs(hubs.RL.rotation.y) < 1e-9 && Math.abs(hubs.RR.rotation.y) < 1e-9);
});

test('the wheels stay on the road while the body leans and dives over them', () => {
  const { root, hubs, wheels } = body();
  root.rotation.set(-.03, 0, .04);
  root.position.y = -.03;
  root.updateMatrix();
  wheels.update(car({ speed: 12 }), restingSuspension(), root.matrix.elements, .02);
  for (const [name, hub] of Object.entries(hubs)) {
    const y = hub.position.clone().applyMatrix4(root.matrix).y;
    assert.ok(Math.abs(y - model.wheelRadiusM) < .003, name + ' hub at ' + y);
  }
  // (a car left at the curb has no springs: its wheels stand where the model has them)
  wheels.update(car(), null, root.matrix.elements, .02);
  assert.equal(hubs.FL.position.y, model.wheelRadiusM);
});
