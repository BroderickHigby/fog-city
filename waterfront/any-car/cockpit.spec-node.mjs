// The inside of a car taken from the street: every kind of car has a fitted cockpit, the driver
// can see the road over the dash and under the roof, the wheel turns with the hands.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createCockpit, createOpenView } from './cockpit.js';
import { COCKPITS } from './cockpit-fit.mjs';
import { streetVehicles, electricVehicles } from '../street-vehicles.mjs';

const context = new Proxy({}, { get: (_, key) => key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
/** The eyes in the frame of the player's own car (occupants/index.js driverEyes, hair top at 1.45 m). */
const EYE = [-.37, 1.285, -.075];

test('every street family has its own fitted cockpit', () => {
  const families = [...streetVehicles, ...electricVehicles].map((m) => m.id);
  assert.ok(families.length >= 8);
  for (const id of families) assert.ok(COCKPITS[id], id);
});

test('nothing lies between the eyes and the road ahead, and there is a roof, a dash and a door around them', () => {
  for (const id of Object.keys(COCKPITS)) {
    const pit = createCockpit(id);
    pit.look(true);
    pit.group.updateMatrixWorld(true);
    const eye = pit.seat.localToWorld(new T.Vector3(...EYE));
    const solid = [];
    pit.group.traverse((o) => { if (o.isMesh && !o.material.transparent) solid.push(o); });
    const hits = (x, y, z) => new T.Raycaster(eye, new T.Vector3(x, y, z).normalize(), .05, 6).intersectObjects(solid).length;
    for (const x of [-.12, 0, .15, .3]) for (const y of [-.12, -.04, .1]) assert.equal(hits(x, y, -1), 0, `${id}: the road at ${x}, ${y}`);
    assert.ok(hits(0, -.55, -1), id + ': the dash');
    assert.ok(hits(0, 1, .1), id + ': the roof');
    assert.ok(hits(-1, -1.2, -.1), id + ': the door');
    assert.equal(hits(-1, -.05, -.35), 0, id + ': the side window');
    pit.dispose();
  }
});

test('the wheel turns with the front wheels and the windshield shows only from the seat', () => {
  const pit = createCockpit('sedan'), wheel = pit.seat.children[0];
  pit.update(.4, 10, 2000);
  assert.ok(wheel.rotation.z < -.25, 'a right turn is clockwise to the driver');
  const glass = pit.group.children.find((o) => o.material?.transparent);
  assert.equal(glass.visible, false);
  pit.look(true);
  assert.equal(glass.visible, true);
});

test('the low windshield frame of a sports car is put away for the driver only', () => {
  const body = new T.Group(), model = new T.Group();
  const part = (name, y, z) => {
    const mesh = new T.Mesh(new T.BoxGeometry(1, .04, .04), new T.MeshStandardMaterial({ name }));
    mesh.position.set(0, y, z);
    model.add(mesh);
    return mesh;
  };
  const header = part('trim_black', 1.1, -.2), hood = part('paint', .7, -1.5);
  body.add(model);
  const view = createOpenView(body, model, { glass: [[-.7, .885], [-.19, 1.24]], half: [.71, .655], cut: .925 });
  const all = header.geometry.index, paint = hood.geometry.index;
  view.show(true);
  assert.equal(header.geometry.index.count, 0);
  assert.equal(hood.geometry.index, paint);
  view.show(false);
  assert.equal(header.geometry.index, all);
});
