// Behind the loading picture everything is drawn once: what is left out there makes its shader in the middle of a race.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BackSide, BoxGeometry, DoubleSide, InstancedMesh, Mesh, MeshBasicMaterial, Scene } from 'three';
import { drawEveryKind, steadyShadows } from './warm.js';

const drawn = (scene, only) => { let seen = []; drawEveryKind({ render: (s) => { seen = []; s.traverseVisible((it) => { if (it.isMesh) seen.push(it.name); }); } }, scene, null, only); return seen.sort(); };
const mesh = (name, geometry, material, more = {}) => Object.assign(new Mesh(geometry, material), { name }, more);
const many = (name, geometry, material, more = {}) => Object.assign(new InstancedMesh(geometry, material, 4), { name, count: 0 }, more);

test('one car and many cars of the same shape are two kinds', () => {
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

test('a shadow material draws one kind of mesh, so its program never changes: the parked sedan got a new one 13 seconds after Go', () => {
  const scene = new Scene(), full = new BoxGeometry(1, 1, 1), thin = new BoxGeometry(1, 1, 1).deleteAttribute('normal'), shade = new MeshBasicMaterial(), leaf = new MeshBasicMaterial({ side: DoubleSide }), casts = { castShadow: true };
  const wall = mesh('wall', thin, shade, casts), house = mesh('house', full, shade, casts), caster = many('caster', thin, shade, casts), parked = many('parked', full, shade, casts), traffic = many('traffic', full, shade, casts), tree = many('tree', full, leaf, casts);
  scene.add(wall, house, caster, parked, traffic, tree, mesh('no shadow', full, shade)); steadyShadows(scene);
  const of = (it) => it.customDepthMaterial; assert.equal(new Set([wall, house, caster, parked, tree].map(of)).size, 5); assert.equal(of(traffic), of(parked)); assert.equal(of(scene.getObjectByName('no shadow')), undefined);
  assert.deepEqual([of(parked).side, of(tree).side], [BackSide, DoubleSide]);
  // (a piece of the street that comes in later takes the same ones)
  const later = new Scene(); later.add(many('parked there', full, shade, casts)); steadyShadows(later); assert.equal(of(later.children[0]), of(parked));
});

test('what has its own shadow shader keeps it, and a cut-out picture keeps the one of three', () => {
  const scene = new Scene(), shape = new BoxGeometry(1, 1, 1), own = new MeshBasicMaterial(), people = mesh('people', shape, new MeshBasicMaterial(), { castShadow: true, customDepthMaterial: own }), leaves = mesh('leaves', shape, new MeshBasicMaterial({ alphaTest: .5 }), { castShadow: true });
  scene.add(people, leaves); steadyShadows(scene); assert.equal(people.customDepthMaterial, own); assert.equal(leaves.customDepthMaterial, undefined);
});
