import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createShadowTurns, goesFree, rankOf } from './shader-gate.js';

const camera = new T.PerspectiveCamera(); camera.updateMatrixWorld(true);
const box = (x, z, paint = '', parent = null) => {
  const m = new T.Mesh(new T.BoxGeometry(4, 4, 4), new T.MeshStandardMaterial({ name: paint }));
  m.position.set(x, 0, z); (parent ?? new T.Group()).add(m); m.parent.updateMatrixWorld(true); m.geometry.computeBoundingSphere();
  return m;
};
const rank = (o, now = {}, missed = () => false) => rankOf(o, o.material, camera, { settling: false, ...now }, missed);

test('a drive cannot begin without roads, the own car and a landmark near by; what is near comes next, the rest last', () => {
  const cab = new T.Group(), door = box(300, 0, 'paint', cab), hall = new T.Group(); hall.name = 'landmark:ferry-building';
  assert.equal(rank(box(900, 0, 'fc:road')), 0);
  assert.equal(rank(door, { mine: () => cab }), 0);
  assert.equal(rank(box(80, 0, 'stone', hall)), 0);
  assert.equal(rank(box(400, 0, 'stone', hall)), 2);
  assert.equal(rank(box(40, 0)), 1);
  assert.equal(rank(box(400, 0)), 2);
});

test('behind the poster what somebody would miss is as urgent as what is near; in a drive it is not', () => {
  const tower = box(700, 0), missed = (o) => o === tower;
  assert.equal(rank(tower, { settling: true }, missed), 1);
  assert.equal(rank(tower, {}, missed), 2);
});

test('in a drive the better version of a landmark waits for its turn: the old one stands there; behind the poster it does not wait', () => {
  const hall = new T.Group(); hall.name = 'landmark:ferry-building';
  const wall = box(20, 0, 'fc:building', hall), leftOut = { better: (o) => o === wall };
  assert.equal(rank(wall, { leftOut }), 1);
  assert.equal(rank(wall, { leftOut, settling: true }), 0);
  assert.equal(rank(box(20, 0, 'stone', hall), { leftOut }), 0, 'a wall with nothing in its place is still first');
});

test('what has no view test is drawn when it is asked for, but for bodies and what says that it can wait', () => {
  const effect = box(0, 0), body = box(0, 0), parked = box(0, 0), wall = box(0, 0);
  effect.frustumCulled = body.frustumCulled = parked.frustumCulled = false;
  body.userData.crowdCompact = true; parked.userData.inTurn = true;
  assert.deepEqual([effect, body, parked, wall].map(goesFree), [true, false, false, false]);
});

test('a drive makes one new program for a shadow a picture, and none while another new program is on its way', () => {
  const turns = createShadowTurns(), depth = new T.MeshDepthMaterial(), other = new T.MeshDepthMaterial({ alphaTest: 0.5 });
  const wall = box(0, 0), many = new T.InstancedMesh(wall.geometry, wall.material, 3);
  assert.ok(turns.isNew(depth, wall));
  assert.equal(turns.may(false), false, 'other programs are on their way');
  assert.equal(turns.may(true), true);
  turns.drawn(depth, wall, true);
  assert.ok(!turns.isNew(depth, box(9, 9)), 'the next wall has its program');
  assert.ok(turns.isNew(depth, many) && turns.isNew(other, wall), 'many copies at once, or another paint, need one of their own');
  assert.equal(turns.may(true), false, 'one a picture');
  turns.picture();
  assert.equal(turns.may(true), true);
  turns.drawn(depth, many, false);
  assert.equal(turns.may(true), true, 'a shadow whose program was there costs nothing');
});
