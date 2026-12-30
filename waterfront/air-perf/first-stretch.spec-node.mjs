// The way of the first half minute, and the graphics programs of what nobody sees yet at the start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { MADE_BY_MS, SEEN_SOON_MS, STEP_M, WAY_M, createWayDistance, soonDrawn, staysForPrograms, toWay, wayBehindPoster, wayOf } from './first-stretch.mjs';
import { phase } from './ready.js';
import { standInFor, threePoints, unseenPaints } from './soon-programs.mjs';

const straight = { at: (s, offset) => ({ x: offset, z: -s, heading: 0 }) };

test('the way is a point every few meters, as far as the route goes', () => {
  const way = wayOf(straight, 100);
  assert.equal(way.length, WAY_M / STEP_M + 1);
  assert.deepEqual(way[0], { x: 0, z: -100, heading: 0 });
  assert.equal(way.at(-1).z, -100 - WAY_M);
  const short = wayOf({ at: (s) => (s > 160 ? null : { x: 0, z: -s, heading: 0 }) }, 100);
  assert.equal(short.length, 3);
  assert.equal(wayOf({ at: () => null }, 0), null);
});

test('metres to the way, and to the nearest place where a file is used', () => {
  const way = wayOf(straight, 0);
  assert.ok(Math.abs(toWay(30, -40, way) - Math.hypot(30, 10)) < 1e-9);
  assert.equal(toWay(0, 0, null), Infinity);
  let now = way;
  const metres = createWayDistance(() => now), use = { p: [[500, 0], [12, -300]] };
  assert.equal(metres(use), 12);
  now = null;
  assert.equal(metres(use), Infinity);
  now = way.map((p) => ({ ...p, x: p.x + 100 }));
  assert.equal(metres(use), 88);
  assert.equal(metres({ d: 5 }), Infinity);
});

/** A shape with every kind of data the city uses. */
function shape(count = 9) {
  const g = new T.BufferGeometry(), block = new T.InterleavedBuffer(new Float32Array(count * 8).map((_, i) => i), 8);
  g.setAttribute('position', new T.InterleavedBufferAttribute(block, 3, 0));
  g.setAttribute('normal', new T.InterleavedBufferAttribute(block, 3, 3));
  g.setAttribute('uv', new T.InterleavedBufferAttribute(block, 2, 6));
  g.setAttribute('color', new T.BufferAttribute(new Uint8Array(count * 4), 4, true));
  g.setIndex(new T.BufferAttribute(new Uint32Array(count).map((_, i) => i), 1));
  return g;
}

test('a stand-in keeps the names and the layout of the data, with three points of it', () => {
  const g = shape(), small = threePoints(g);
  assert.deepEqual(Object.keys(small.attributes).sort(), Object.keys(g.attributes).sort());
  for (const [name, a] of Object.entries(g.attributes)) {
    const b = small.attributes[name];
    assert.deepEqual([b.itemSize, b.normalized, b.count, b.constructor, b.offset, b.data?.stride], [a.itemSize, a.normalized, 3, a.constructor, a.offset, a.data?.stride], name);
    for (let i = 0; i < 3; i++) assert.equal(b.getX(i), a.getX(i));
  }
  assert.equal(small.attributes.position.data, small.attributes.uv.data, 'one block of data stays one');
  assert.deepEqual([...small.index.array], [0, 1, 2]);
  assert.equal(threePoints(Object.assign(shape(), { morphAttributes: { position: [] } })), null, 'the shape itself has to do');
  const paint = new T.MeshStandardMaterial(), many = new T.InstancedMesh(g, paint, 40);
  many.setColorAt(0, new T.Color()); many.castShadow = true; many.count = 0;
  const twin = standInFor(many, paint);
  assert.ok(twin.isInstancedMesh && twin.instanceColor && twin.castShadow && twin.count === 1 && twin.material === paint);
  assert.equal(many.count, 0, 'the thing itself stays as it was');
  const bones = new T.SkinnedMesh(g, paint), bone = new T.Bone(); bones.add(bone); bones.bind(new T.Skeleton([bone]));
  assert.equal(standInFor(bones, paint).skeleton, bones.skeleton);
  assert.ok(standInFor(new T.Sprite(new T.SpriteMaterial()), new T.SpriteMaterial()).isSprite);
});

test('every paint near the way is found once, hidden or not', () => {
  const scene = new T.Scene(), group = new T.Group(), stage = new T.Group(), met = new WeakMap(), g = shape();
  const [a, b, c, d, e] = Array.from({ length: 5 }, (_, i) => new T.MeshStandardMaterial({ name: 'abcde'[i] }));
  const put = (parent, material, x = 0) => { const o = new T.Mesh(g, material); o.position.x = x; parent.add(o); return o; };
  put(scene, a); put(scene, a, 5); put(group, b); put(scene, c, 900); put(stage, d); group.visible = false;
  const both = put(scene, [a, e]);
  scene.add(group, stage);
  const look = () => [...unseenPaints(scene, { met, away: (o) => o.position.x, skip: stage })].map(([, m]) => m.name).sort();
  assert.deepEqual(look(), ['a', 'b', 'e']);
  assert.deepEqual(look(), [], 'once');
  // the same paint on another kind of object is another program, and what comes near later is found then
  const many = new T.InstancedMesh(g, a, 3); scene.add(many);
  scene.children.find((o) => o.material === c).position.x = 10;
  assert.deepEqual(look(), ['a', 'c']);
  assert.ok(both.visible);
});

test('things that a drive shows soon are told to the graphics programs', () => {
  phase.soon = undefined;
  const group = new T.Group(), mesh = new T.Mesh(shape(), new T.MeshBasicMaterial()), sprite = new T.Sprite(new T.SpriteMaterial());
  group.add(mesh, new T.Object3D());
  soonDrawn(group, null, sprite);
  assert.deepEqual([...phase.soon], [mesh, sprite]);
  phase.soon = undefined;
});

test('the poster stays for the programs of the first seconds, for the others only while the start is young, and both count from the press', () => {
  const at = (sincePress, more, asked = 0) => staysForPrograms({ now: asked + sincePress, asked, awaited: 0, left: 0, ...more });
  for (const asked of [0, 4000, 60000]) {
    assert.equal(at(1000, {}, asked), false, 'all are made: a quick start waits for nothing');
    assert.deepEqual([at(MADE_BY_MS - 1, { left: 9 }, asked), at(MADE_BY_MS, { left: 9 }, asked)], [true, false]);
    assert.deepEqual([at(MADE_BY_MS - 1, { ahead: true }, asked), at(MADE_BY_MS, { ahead: true }, asked)], [true, false]);
    assert.deepEqual([at(MADE_BY_MS, { awaited: 1, left: 9 }, asked), at(SEEN_SOON_MS, { awaited: 1, left: 9 }, asked)], [true, false]);
  }
});

test('the way has its turn behind the poster while the start is young, and never on a slow line: its files come after the poster there', () => {
  for (const asked of [0, 60000]) {
    assert.deepEqual([wayBehindPoster({ now: asked + MADE_BY_MS - 1, asked }), wayBehindPoster({ now: asked + MADE_BY_MS, asked })], [true, false]);
    assert.equal(wayBehindPoster({ now: asked + 1, asked, slow: true }), false);
  }
  // The gate of the files and the poster go by the same word: else the poster waits nine seconds for files that nobody lets through.
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /const slow = curtain\.closed && slowLine\(\);/);
  assert.match(main, /young = makes && wayBehindPoster\(\{ now: performance\.now\(\), asked: askedAt\(\), slow \}\)/);
  assert.match(main, /if \(airPhase\.ahead && \(!busyAhead \|\| slow \|\|/, 'a line that turns slow ends the turn that has begun');
  assert.match(readFileSync(new URL('../load-time/index.js', import.meta.url), 'utf8'), /export const slowLine = \(\) => ON && street\.slow;/);
});
