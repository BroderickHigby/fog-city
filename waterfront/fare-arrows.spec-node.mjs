import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { makeRoute } from './route.mjs';
import { fareArrows, fareDirection } from './fare-arrows.mjs';
import { createMarkers } from './markers.js';

const route = makeRoute({
  edges: [{ name: 'Approach', width: 12, lanes: 2, points: [[0,0],[0,-96],[192,-96]] }],
});
const pickup = route.at(72, 4), drop = route.at(240, 4);
const cab = s => route.at(s, route.lane(s));

test('the cue stays on its lane as the taxi advances and aims the final arrow at the curb', () => {
  const a = fareArrows(route, pickup, cab(0));
  assert.deepEqual(a.map(p => p.z), [-12, -24, -36, -48]);
  const b = fareArrows(route, pickup, cab(4));
  assert.deepEqual(a.map(p => p.z), b.slice(0,a.length).map(p => p.z));
  for (const p of a) {
    assert.equal(p.x, route.lane(-p.z));
    assert.ok(p.z < 0 && p.z > pickup.z + 8);
  }
  assert.ok(fareArrows(route, pickup, cab(36)).at(-1).heading > 0);
  assert.equal(fareArrows(route, pickup, cab(69)).length, 0);
});

test('a right turn faces the approaching cab, then the route follows the cross street', () => {
  const a = fareArrows(route, drop, pickup);
  const turn = a.find(p => p.upright);
  assert.equal(turn.heading, 0);
  assert.equal(turn.roll, -Math.PI / 2);
  assert.equal(a.at(-1), turn);
  const after = fareArrows(route, drop, cab(100))[0];
  assert.equal(after.heading, Math.PI / 2);
  assert.equal(after.z, -96 + route.lane(96));
  assert.ok(a.every(p => p.x <= 108));
});

test('a return trip uses the opposite lane and reverses the turn', () => {
  const car = { ...route.at(132, -2), heading: -Math.PI / 2 };
  const a = fareArrows(route, route.at(12, -4), car);
  const turn = a.find(p => p.upright);
  assert.equal(turn.roll, Math.PI / 2);
  assert.equal(turn.heading, 3 * Math.PI / 2);
  const southbound = { ...route.at(84, -2), heading: Math.PI };
  assert.equal(fareArrows(route, route.at(12, -4), southbound).at(-1).x, -route.lane(24));
});

test('off-route or facing away, a single cue points back rather than cutting through blocks', () => {
  for (const [car, roll] of [
    [{ x: 44, z: 0, heading: 0 }, 1],
    [{ x: -44, z: 0, heading: 0 }, -1],
    [{ ...cab(12), heading: Math.PI }, -1],
  ]) {
    const a = fareArrows(route, pickup, car);
    assert.equal(a.length, 1);
    assert.ok(a[0].upright);
    if (car.heading === Math.PI) assert.ok(Math.abs(a[0].roll) > 3);
    else assert.equal(Math.sign(a[0].roll), roll);
    assert.ok(Math.abs(Math.hypot(a[0].x-car.x, a[0].z-car.z)-6) < 1e-6);
  }
});

test('one occluded mesh follows the grade, changes color on boarding and clears with the booking', () => {
  const scene = new T.Scene();
  const ground = (x,z) => 30 - z * .14;
  const draw = createMarkers(scene, ground, false);
  const mesh = scene.getObjectByName('fare:route-arrows');
  assert.ok(mesh.isInstancedMesh && mesh.material.depthTest && !mesh.visible);
  const fare = { phase:'pickup', streetRoute:route, pickup, drop };
  draw(fare, pickup, 1, cab(0));
  assert.equal(mesh.material.color.getHexString(), '97f0c7');
  assert.ok(mesh.visible && mesh.count > 0);
  const m = new T.Matrix4(), pos = new T.Vector3();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    pos.setFromMatrixPosition(m);
    assert.ok(Math.abs(pos.y - ground(pos.x,pos.z) - 4.15) < .001);
  }
  draw({...fare,phase:'drop'}, drop, 2, pickup);
  assert.equal(mesh.material.color.getHexString(), 'ffd58c');
  assert.ok(mesh.count > 0 && mesh.count <= 9);
  draw(null, null, 3, drop);
  assert.ok(!mesh.visible && mesh.count === 0);
  draw({phase:'pickup'}, pickup, 4, cab(0));
  assert.ok(!mesh.visible && mesh.parent.visible); // a stop without a routed fare still has its ring
});

test('the compass looks down the road before a corner and reports routed distance', () => {
  const from = cab(0);
  const approach = fareDirection(route, drop, from);
  assert.ok(Math.abs(approach.bearing) < .01);
  assert.ok(approach.metres > Math.hypot(from.x - drop.x, from.z - drop.z));
  assert.ok(fareDirection(route, drop, cab(91)).bearing > .3);
});
