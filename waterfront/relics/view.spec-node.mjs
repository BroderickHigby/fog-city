// The relics' world view without a screen (three runs in Node; nothing is drawn): four places at most, a
// burst keeps its place until it ends, a relic picked up before it was drawn still bursts, the pool of light
// lies on the slope, the beam faces the camera and fades out beyond the radar's range.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { LIVE_MAX, RADAR_M } from './rules.mjs';
import { createRelicView, relicGeometry } from './view.js';

const relics = [0, 1, 2, 3, 4, 5].map((i) => ({ id: 'r' + i, set: ['dotcom', 'web2', 'apps', 'crypto', 'ai', 'web2'][i], x: i * 200, z: 0 }));
const make = (ground = () => 0) => {
  const scene = new T.Scene();
  return { scene, view: createRelicView({ scene, relics, ground }) };
};
const live = (v) => v.info().live.map((l) => l.id);

test('one geometry a set, each a closed solid with colors, under about two thousand triangles', () => {
  for (const set of ['dotcom', 'web2', 'apps', 'crypto', 'ai']) {
    const g = relicGeometry(set);
    assert.ok(g.attributes.color && g.attributes.position.count > 100, set);
    assert.ok(g.attributes.position.count / 3 < 2000, set + ': ' + g.attributes.position.count / 3);
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.y < 2.4 && g.boundingBox.min.y > -1.3, set + ' stands about two metres tall');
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
