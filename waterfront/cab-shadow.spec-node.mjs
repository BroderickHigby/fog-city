import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, Object3D, PlaneGeometry, Vector3 } from 'three';
import { placeCabShadow } from './cab-shadow.mjs';
import { pointInPolygon } from './south-waterfront/plan.mjs';
import { FERRY } from './south-waterfront/sites.mjs';

// Opening race, station 80 m, 22 m right of the centerline. Sloping terrain
// puts the old shadow at 2.351 m, well underneath the flat 3.280 m deck.
const plaza = { x: 78.389, z: 113.301, y: 2.089, heading: -.706, grounded: true };
const basin = FERRY.decks.find(d => d.id === 'ferry-south-basin');
const ferry = (x, z) => pointInPolygon(x, z, basin.polygon) ? 3.28 : null;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} vs ${expected}`);
const noLookup = () => assert.fail('Unexpected deck lookup');

function pose(car, deckAt, drop = 0, landing = null) {
  const chassis = new Object3D();
  chassis.rotation.set(-.111, -car.heading, -.097, 'YXZ');
  const shadow = new Mesh(new PlaneGeometry(3.1, 5.9));
  placeCabShadow(shadow, chassis, car, drop, landing, deckAt);
  return { shadow, chassis };
}

test('Ferry plaza shadow lies just above the paving across its full footprint and follows the cab heading', () => {
  const { shadow } = pose(plaza, ferry);
  assert.equal(shadow.visible, true);
  near(shadow.material.opacity, 1);
  near(shadow.scale.x, 1);
  near(shadow.position.y, 3.28 + .015);
  shadow.updateMatrixWorld();
  const vertices = shadow.geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const p = new Vector3().fromBufferAttribute(vertices, i).applyMatrix4(shadow.matrixWorld);
    near(p.y, ferry(p.x, p.z) + .015);
  }
  const across = new Vector3(1, 0, 0).applyQuaternion(shadow.quaternion);
  near(across.x, Math.cos(plaza.heading));
  near(across.z, Math.sin(plaza.heading));
});

test('mixed plaza edge, ramp, lower deck and street retain the terrain pose', () => {
  const edge = { ...plaza, x: 71.921, z: 118.816, y: 2.954 };
  assert.equal(ferry(edge.x, edge.z), 3.28, 'center is on the deck, two corners are off');
  for (const [car, deckAt] of [
    [edge, ferry],
    [plaza, (x, z) => 3.28 + .08 * (z - plaza.z)],
    [plaza, () => 2.30],
    [plaza, () => null],
  ]) {
    const { shadow, chassis } = pose(car, deckAt);
    near(shadow.position.y, car.y + .262);
    near(shadow.quaternion.angleTo(chassis.rotateX(-Math.PI / 2).quaternion), 0);
  }
});

test('crossing drop still lowers the street shadow', () => {
  const { shadow } = pose(plaza, () => null, .172);
  near(shadow.position.y, plaza.y + .262 - .172);
});

test('airborne shadow stays hidden without a landing plane and skips deck lookups', () => {
  assert.equal(pose({ ...plaza, grounded: false }, noLookup).shadow.visible, false);
});

test('landing plane takes precedence, tracks its slope and caps shadow expansion', () => {
  const landing = { h: 1.5, slopeF: .12, slopeR: -.09 };
  for (const rise of [-.2, 2, 6]) {
    const car = { ...plaza, grounded: false, y: landing.h + rise };
    const { shadow } = pose(car, noLookup, .1, landing);
    assert.equal(shadow.visible, true);
    near(shadow.position.y, landing.h + .262 - .1);
    near(shadow.material.opacity, 1 / (1 + .55 * Math.max(0, rise)));
    near(shadow.scale.x, 1 + .09 * Math.max(0, Math.min(4, rise)));
    const plane = new Object3D();
    plane.rotation.set(Math.atan(landing.slopeF), -car.heading, Math.atan(landing.slopeR), 'YXZ');
    near(shadow.quaternion.angleTo(plane.rotateX(-Math.PI / 2).quaternion), 0);
  }
});
