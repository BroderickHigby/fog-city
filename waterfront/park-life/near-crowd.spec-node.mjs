// People who are figures from afar and real bodies near the camera (near-crowd.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { Figures } from './figures.js';
import { CLOSE_M, outfitOf, standIn } from './near-bodies.js';
import { CROWD_NEAR_MAX, FAR_BODIES, alive, createNearCrowd, crowdMember, livingCrowd, nearestInView, standingCrowd, stepCrowds, thereAndBack } from './near-crowd.js';
import { outfitLook } from './outfit-looks.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { stand } from './moves.mjs';
import { solvePose } from './rig.mjs';

/** Stands in for createNearBodies: everybody asked for has a file. */
function fakeBodies() {
  const b = { drawn: [], asked: 0, ended: 0,
    ahead(list) { b.asked = list.length; }, begin() { b.drawn = []; }, end() { b.ended++; },
    choose: (list) => new Set(list.slice(0, CROWD_NEAR_MAX)), draw(e) { b.drawn.push(e.m); }, info: () => ({}) };
  return b;
}
const row = (n, gap = 2) => Array.from({ length: n }, (_, i) => {
  const m = crowdMember(700 + i * 31, { height: 1.7, build: 0 });
  return { m, wx: 0, wy: 0, wz: -2 - i * gap, wh: 0, pose: stand(m.d) };
});
const camera = (x = 0, z = 0) => { const c = new T.PerspectiveCamera(); c.position.set(x, 1.6, z); c.updateMatrixWorld(true); return c; };

test('everybody is drawn once: a real body near the camera, a figure farther on', () => {
  const figures = new Figures(40), bodies = fakeBodies(), people = row(30, 3);
  const crowd = createNearCrowd(new T.Group(), figures, { on: true, bodies });
  for (const z of [0, -20, -40, 3]) {
    crowd.draw(people, camera(0, z), 1 / 60);
    assert.equal(bodies.drawn.length + figures.m.head.n, 30);
    assert.equal(new Set(bodies.drawn).size, bodies.drawn.length);
    for (const e of people) if (e.dist < CLOSE_M && e.wz < z) assert.ok(crowd.isBody(e.m), `a figure at ${e.dist.toFixed(1)} m`);
  }
});

test('at most 8 bodies beyond 12 m, and nobody closer than that is left a figure', () => {
  const eye = { x: 0, z: 0 }, dir = { x: 0, z: -1 };
  const list = Array.from({ length: 24 }, (_, i) => ({ wx: 0, wz: -3 - i, dist: 3 + i }));
  assert.equal(nearestInView(list.filter((e) => e.dist > CLOSE_M), eye, dir).length, FAR_BODIES);
  assert.equal(nearestInView(list, eye, dir).filter((e) => e.dist < CLOSE_M).length, 9);
  assert.equal(nearestInView([{ wx: 0, wz: 20, dist: 20 }], eye, dir).length, 0, 'nobody behind the camera');
});

test('a phone keeps the simple people and asks for no body file', () => {
  const far = new T.Group(), parent = new T.Group();
  assert.equal(standingCrowd(parent, 'x', [{ x: 0, y: 0, z: 0, heading: 0, seed: 8 }], [0, 0], far, false), null);
  assert.equal(parent.children.length, 0);
  assert.ok(far.visible);
  assert.equal(createNearCrowd(new T.Group(), new Figures(2), { on: false }).near, null);
});

test('a place swaps its simplest people for the others at the radius, never both and never none', () => {
  const far = new T.Group(), parent = new T.Group(), figures = new Figures(6), people = row(5), bodies = fakeBodies();
  parent.add(far, figures.group);
  livingCrowd(parent, figures, () => people, { centre: [0, 0], radius: 100, far, on: true, bodies });
  assert.ok(far.visible && !figures.group.visible);
  for (const [z, near] of [[150, false], [90, true], [10, true], [150, false]]) {
    stepCrowds(camera(0, z), z);
    assert.equal(figures.group.visible, near); assert.equal(far.visible, !near);
    assert.equal(near ? figures.m.head.n + bodies.drawn.length : bodies.drawn.length, near ? 5 : 0);
  }
  parent.visible = false; stepCrowds(camera(0, 10), 5);
  assert.ok(far.visible, 'a hidden place does no work');
});

test('somebody who waits for a file wears a loaded outfit of the same kind', () => {
  const f = (n) => `models/crowd/${n}.glb`;
  assert.equal(standIn(f('Female_Adult_01'), 80, [f('Male_Adult_02'), f('Female_Adult_05')]), f('Female_Adult_05'));
  assert.equal(standIn(f('Female_Adult_01'), 80, [f('Male_Adult_02')]), f('Male_Adult_02'));
  assert.equal(standIn(f('Female_Adult_01'), 80, []), null);
});

test('people who stand still move a little, and their feet stay where they are', () => {
  const m = crowdMember(4242, { height: 1.7, build: 0 }), base = stand(m.d);
  const a = solvePose(m.d, alive(base, 1, m.seed)), b = solvePose(m.d, alive(base, 3, m.seed));
  assert.notDeepEqual(a.head, b.head);
  assert.deepEqual(a.anL, b.anL); assert.deepEqual(a.anR, b.anR);
});

test('a figure wears the clothes of its real body', () => {
  for (const file of CROWD_FILES) assert.ok(outfitLook(file), file);
  for (let slot = 0; slot < 28; slot++) {
    const m = crowdMember(500 + slot, { slot, height: 1.7, build: 0 });
    assert.deepEqual(m.look.skin, outfitLook(outfitOf(m)).skin);
    if (!m.look.print) assert.deepEqual(m.look.torso, outfitLook(outfitOf(m)).torso);
  }
});

test('neighbors in a list are never the same person', () => {
  const files = Array.from({ length: 60 }, (_, slot) => outfitOf(crowdMember(8300 + slot, { slot, height: 1.7, build: 0 })));
  for (let i = 1; i < files.length; i++) assert.notEqual(files[i], files[i - 1], 'at ' + i);
});

test('a walk there and back has no jump in place or direction', () => {
  let last = thereAndBack(0, 7, 0.75);
  for (let t = 1 / 60; t < 60; t += 1 / 60) {
    const now = thereAndBack(t, 7, 0.75);
    assert.ok(Math.abs(now.s - last.s) < 0.02, 'place at ' + t);
    const d = now.turn - last.turn;
    assert.ok(Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 0.06, 'direction at ' + t);
    last = now;
  }
});
