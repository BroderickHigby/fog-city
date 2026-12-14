// The relics' world view without a screen (three runs in Node; nothing is drawn): four places at most, a
// burst keeps its place until it ends, a relic picked up before it was drawn still bursts, the pool of light
// lies on the slope, the beam faces the camera and fades out beyond the radar's range.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { LIVE_MAX, RADAR_M } from './rules.mjs';
import { baseGeometry, createRelicView, relicGeometry } from './view.js';

const relics = [0, 1, 2, 3, 4, 5].map((i) => ({ id: 'r' + i, set: ['dotcom', 'web2', 'apps', 'crypto', 'ai', 'web2'][i], x: i * 200, z: 0 }));
const make = (ground = () => 0) => {
  const scene = new T.Scene();
  return { scene, view: createRelicView({ scene, relics, ground }) };
};
const live = (v) => v.info().live.map((l) => l.id);

test('one object a set and one base for all, with colors, under about two thousand triangles together', () => {
  const base = baseGeometry();
  base.computeBoundingBox();
  assert.ok(base.boundingBox.min.y > -1.3 && base.boundingBox.max.y < 0.6, 'the base reaches 1.2 m into the ground');
  for (const set of ['dotcom', 'web2', 'apps', 'crypto', 'ai']) {
    const g = relicGeometry(set);
    assert.ok(g.attributes.color && g.attributes.position.count > 100, set);
    assert.ok((g.attributes.position.count + base.attributes.position.count) / 3 < 2000, set + ': ' + g.attributes.position.count / 3);
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.y < 2.4 && g.boundingBox.min.y > 0.55, set + ' sits on the base, about two metres up at most');
  }
});

test('it adds one group to the scene, draws only the pool it is given and frees the rest', () => {
  const { scene, view } = make();
  assert.equal(scene.children.length, 1);
  view.sync(Int16Array.from([0, 1, 2, 3]));
  assert.deepEqual(live(view), ['r0', 'r1', 'r2', 'r3']);
  view.sync(Int16Array.from([4, 1, -1, -1]));
  assert.deepEqual(live(view).sort(), ['r1', 'r4']);
  view.sync(Int16Array.from([-1, -1, -1, -1]));
  assert.deepEqual(live(view), []);
  assert.equal(view.root.children.length, LIVE_MAX + 1, 'four places and the burst ring, made once');
});

test('a burst keeps its place while the pool moves on, then gives it back', () => {
  const { view } = make();
  view.sync(Int16Array.from([2, -1, -1, -1]));
  view.frame(0.016, 400, 10);
  assert.equal(view.found(2), true);
  view.sync(Int16Array.from([3, -1, -1, -1]));
  assert.deepEqual(live(view).sort(), ['r2', 'r3']);
  assert.equal(view.info().live.find((l) => l.id === 'r2').state, 'found');
  for (let i = 0; i < 70; i++) view.frame(0.016, 400, 10);
  assert.deepEqual(live(view), ['r3']);
});

test('a relic picked up before it was ever drawn still bursts, in a free place or the farthest one', () => {
  const { view } = make();
  assert.equal(view.found(5), true);
  assert.equal(view.info().live[0].state, 'found');
  const full = make().view;
  full.sync(Int16Array.from([0, 1, 2, 3]));
  full.frame(0.016, 0, 0);
  assert.equal(full.found(5), true);
  assert.ok(!live(full).includes('r3'), 'the farthest one made room');
});

test('the pool of light lies on the slope and the relic stands on the ground', () => {
  const slope = (x, z) => 0.25 * (x - 600) + 7 - 0.1 * z;
  const { view } = make(slope);
  view.sync(Int16Array.from([3, -1, -1, -1]));
  view.frame(0.016, 600, 30);
  const group = view.root.children.find((c) => c.isGroup && c.visible);
  assert.ok(Math.abs(group.position.y - 7) < 1e-9, 'its height is the ground there');
  const pool = group.children[2];
  view.root.updateMatrixWorld(true);
  for (const [lx, lz] of [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) {
    const p = new T.Vector3(lx, 0, lz).applyMatrix4(pool.matrixWorld);
    assert.ok(Math.abs(p.y - slope(p.x, p.z)) < 0.25, `pool edge at ${lx},${lz}: ${(p.y - slope(p.x, p.z)).toFixed(2)} m off the ground`);
  }
});

test('the beam turns to the camera and is out of sight beyond the radar range', () => {
  const { view } = make();
  view.sync(Int16Array.from([0, -1, -1, -1]));
  const group = view.root.children.find((c) => c.isGroup && c.visible);
  const beam = group.children[1];
  view.frame(0.016, 100, 0);
  assert.ok(Math.abs(beam.rotation.y - Math.PI / 2) < 1e-9, 'facing +x, where the camera is');
  assert.ok(view.info().live[0].beam > 0.4);
  view.frame(0.016, 0, RADAR_M + 40);
  assert.equal(view.info().live[0].beam, 0);
  assert.equal(view.info().live[0].solid, false, 'and the object is not drawn far away');
  view.frame(0.016, 0, 250);
  assert.ok(beam.scale.x > 1.5, 'far away the beam is wider, to stay a few pixels wide');
});

test('?relics=show: the beam is seen at any distance', () => {
  const scene = new T.Scene();
  const view = createRelicView({ scene, relics, showAll: true });
  view.sync(Int16Array.from([0, -1, -1, -1]));
  view.frame(0.016, 0, 5000);
  assert.ok(view.info().live[0].beam > 0.3);
});

test('the other sets\' shapes are built in idle time, one a slice, and not after dispose', () => {
  const queue = [];
  const view = createRelicView({ scene: new T.Scene(), relics, idle: (fn) => queue.push(fn) });
  assert.equal(view.info().shapes, 1, 'one shape at attach (the compile)');
  assert.equal(queue.length, 1, 'one slice waiting');
  queue.shift()();
  assert.equal(view.info().shapes, 2);
  while (queue.length) queue.shift()();
  assert.equal(view.info().shapes, 5, 'all five sets');
  const other = createRelicView({ scene: new T.Scene(), relics, idle: (fn) => queue.push(fn) });
  other.dispose();
  while (queue.length) queue.shift()();
  assert.equal(other.info().shapes, 1, 'nothing is built after dispose');
});

test('motes rise round the foot of the beam near the relic, and none far away', () => {
  const { view } = make();
  view.sync(Int16Array.from([0, -1, -1, -1]));
  const group = view.root.children.find((c) => c.isGroup && c.visible);
  const motes = group.children[3];
  assert.ok(motes.isPoints, 'the fourth piece is the motes');
  view.frame(0.016, 40, 0);
  assert.equal(view.info().live[0].motes, true);
  const first = Array.from(motes.geometry.attributes.position.array);
  for (let i = 0; i < 30; i++) view.frame(0.016, 40, 0);
  const pos = motes.geometry.attributes.position.array, col = motes.geometry.attributes.color.array;
  let rose = 0;
  for (let i = 0; i < pos.length / 3; i++) {
    assert.ok(Math.hypot(pos[i * 3], pos[i * 3 + 2]) < 1.5, 'in the column');
    assert.ok(pos[i * 3 + 1] >= 0.5 && pos[i * 3 + 1] < 10, 'between the base and ten metres');
    assert.ok(col[i * 4 + 3] >= 0 && col[i * 4 + 3] <= 1);
    if (pos[i * 3 + 1] > first[i * 3 + 1]) rose++;
  }
  assert.ok(rose >= pos.length / 3 - 2, 'they climb (one or two start again at the bottom)');
  view.frame(0.016, 200, 0);
  assert.equal(view.info().live[0].motes, false, 'far away: the beam alone');
});

test('the burst takes the object up and away fast, so it never grows in front of the camera', () => {
  const { view } = make();
  view.sync(Int16Array.from([1, -1, -1, -1]));
  view.frame(0.016, 210, 0);
  view.found(1);
  const group = view.root.children.find((c) => c.isGroup && c.visible);
  const solid = group.children[0];
  let most = 0;
  for (let t = 0; t < 0.42; t += 0.016) { view.frame(0.016, 210, 0); most = Math.max(most, solid.scale.x); }
  assert.ok(most < 1.25, 'it hardly grows: ' + most.toFixed(2));
  assert.ok(solid.position.y > 4, 'halfway through it is high up: ' + solid.position.y.toFixed(2));
  assert.ok(solid.scale.x < 0.35, 'and small: ' + solid.scale.x.toFixed(2));
  const base = group.children[4];
  assert.ok(base.position.y < -0.2 && base.position.y > -1, 'the base stays, sinking: ' + base.position.y.toFixed(2));
});
