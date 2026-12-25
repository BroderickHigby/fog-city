// Behind the loading picture everything is drawn once: what is left out there makes its shader in the middle of a race.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, InstancedMesh, Mesh, MeshBasicMaterial, Scene } from 'three';
import { drawEveryKind } from './warm.js';

const drawn = (scene, only) => { let seen = []; drawEveryKind({ render: (s) => { seen = []; s.traverseVisible((it) => { if (it.isMesh) seen.push(it.name); }); } }, scene, null, only); return seen.sort(); };
const mesh = (name, geometry, material, more = {}) => Object.assign(new Mesh(geometry, material), { name }, more);
const many = (name, geometry, material, more = {}) => Object.assign(new InstancedMesh(geometry, material, 4), { name, count: 0 }, more);

test('one car and many cars of the same shape are two kinds: the parked sedan got its shadow shader 13 seconds after Go', () => {
  const scene = new Scene(), shape = new BoxGeometry(1, 1, 1), shade = new MeshBasicMaterial();
  scene.add(mesh('rival', shape, shade, { castShadow: true }), many('parked', shape, shade, { castShadow: true, visible: false }), mesh('another rival', shape, shade, { castShadow: true }));
  assert.deepEqual(drawn(scene), ['parked', 'rival']);
});

test('what throws a shadow and what does not, another shape and another material are kinds of their own; the same again is drawn once', () => {
  const scene = new Scene(), a = new BoxGeometry(1, 1, 1), b = new BoxGeometry(2, 1, 1), one = new MeshBasicMaterial(), two = new MeshBasicMaterial();
  scene.add(mesh('a', a, one), mesh('a again', a, one), mesh('a with a shadow', a, one, { castShadow: true }), mesh('b', b, one), mesh('a of another paint', a, two), many('many a', a, one), many('many a again', a, one));
  assert.deepEqual(drawn(scene), ['a', 'a of another paint', 'a with a shadow', 'b', 'many a']);
  assert.deepEqual(drawn(scene, new Set(scene.children.slice(1, 3))), ['a again', 'a with a shadow'], 'only these');
});

test('afterwards everything is as it was', () => {
  const scene = new Scene(), it = many('parked', new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), { visible: false, frustumCulled: true }); scene.add(it);
  let during; drawEveryKind({ render: () => { during = [it.visible, it.frustumCulled, it.count]; } }, scene, null);
  assert.deepEqual(during, [true, false, 1]); assert.deepEqual([it.visible, it.frustumCulled, it.count], [false, true, 0]);
});
