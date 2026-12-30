// People who are figures from afar and real bodies near the camera (near-crowd.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { Figures, lookFor } from './figures.js';
import { CLOSE_M, lookLike, outfitOf, standIn } from './near-bodies.js';
import { CROWD_NEAR_MAX, FAR_BODIES, alive, createNearCrowd, crowdFolks, crowdMember, livingCrowd, nearestInView, standingCrowd, stepCrowds, thereAndBack } from './near-crowd.js';
import { outfitLook } from './outfit-looks.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { stand } from './moves.mjs';
import { solvePose } from './rig.mjs';
import { knockOver, stepTumble } from '../promenade/tumble.mjs';
import { J } from '../skateboard/points.mjs';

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

test('where nearly everybody stays a figure (phones, Low), fans, park people and crowds are as colorful as before', (t) => {
  const people = Array.from({ length: 280 }, (_, slot) => crowdMember(500 + slot, { slot, height: 1.7, build: 0 }));
  const light = (c) => .3 * c[0] + .55 * c[1] + .15 * c[2], mean = (looks) => looks.reduce((sum, l) => sum + light(l.torso), 0) / looks.length;
  const bright = people.map((m) => lookLike(m, true));
  bright.forEach((look, i) => {
    assert.deepEqual(look.skin, outfitLook(outfitOf(people[i])).skin, 'the face stays the same when a real body takes over');
    if (!look.print) assert.deepEqual({ ...look, skin: 0 }, { ...lookFor(people[i]), skin: 0 });
  });
  assert.ok(mean(bright) > 1.4 * mean(people.map((m) => m.look)), `${mean(bright)} for ${mean(people.map((m) => m.look))}`);
  assert.ok(bright.filter((l) => Math.max(light(l.torso), light(l.pants)) < .04).length < 28, 'few people all in black');
  // a crowd on a touch screen has no real bodies at all
  globalThis.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' }); t.after(() => { delete globalThis.matchMedia; });
  assert.deepEqual(crowdMember(500, { slot: 0, height: 1.7, build: 0 }).look, bright[0]);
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

/** A crowd in a turned and moved parent, and the car's side of it: what crowdFolks() hands to promenade/crowd.mjs. */
function crowdInTheWay(n = 3, options = {}) {
  const parent = new T.Group(); parent.position.set(300, 5, -200); parent.rotation.y = 0.7; parent.updateMatrixWorld(true);
  const people = row(n), bodies = fakeBodies(), at = [];
  bodies.draw = (e, j) => { bodies.drawn.push(e.m); at.push({ m: e.m, e, j }); return 0; };
  const crowd = createNearCrowd(parent, new Figures(20), { on: true, bodies, ...options });
  const eye = camera(); eye.position.copy(parent.localToWorld(new T.Vector3(0, 1.6, 0))); eye.rotation.y = 0.7; eye.updateMatrixWorld(true);
  const draw = () => { at.length = 0; crowd.draw(people, eye, 1 / 60); return at; };
  return { parent, people, crowd, draw, mine: () => crowdFolks().filter((w) => people.some((e) => e.m.person === w)) };
}

test('everybody of a crowd can be knocked over: handed to the car where they stand in the world', () => {
  const { parent, people, crowd, draw, mine } = crowdInTheWay();
  draw();
  const folks = mine();
  assert.equal(folks.length, 3);
  assert.equal(new Set(folks.map((w) => w.id)).size, 3);
  people.forEach((e, i) => {
    const p = parent.localToWorld(new T.Vector3(e.wx, e.wy, e.wz)), w = folks[i];
    assert.ok(w.knockable && Math.hypot(w.x - p.x, w.y - p.y, w.z - p.z) < 1e-6);
    // faces -z of the parent, that is turned by 0.7: compass bearing -0.7
    assert.ok(Math.abs(Math.sin(w.heading + 0.7)) < 1e-6 && Math.cos(w.heading + 0.7) > 0);
    assert.equal(w.pointsNow().length, 14);
  });
  crowd.rest();
  assert.equal(mine().length, 0, 'nobody of a place that is not drawn');
});

test('a car at 10, 30 and 80 mph: they fall or leap where the car meets them, are drawn there, and stand on their place again', () => {
  for (const mph of [10, 30, 80]) {
    const { parent, people, draw, mine } = crowdInTheWay(1);
    draw();
    const [w] = mine(), v = mph * 0.44704, home = { x: w.x, z: w.z }, env = { height: () => 5, wall: () => false, player: null, back: true };
    const car = { x: w.x, z: w.z + 2, heading: 0, speed: v };
    knockOver(w, car, w.y);
    let far = 0, moved = 0, last = null, up = null;
    for (let tick = 0; tick < 60 * 20 && up === null; tick++) {
      car.z -= v / 60;
      stepTumble(w, { ...env, car, tick });
      const [{ m, e, j }] = draw();
      assert.equal(m, people[0].m);
      // the drawn hips, in the world
      const c = Math.cos(e.wh), s = Math.sin(e.wh), hips = parent.localToWorld(new T.Vector3(e.wx + j.P[0] * c - j.P[2] * s, e.wy + j.P[1], e.wz + j.P[0] * s + j.P[2] * c));
      if (w.fall?.points) {
        const P = w.fall.points, mid = [0, 1, 2].map((k) => (P[J.hipL][k] + P[J.hipR][k]) / 2);
        assert.ok(Math.hypot(hips.x - mid[0], hips.y - mid[1], hips.z - mid[2]) < 1e-3, `${mph} mph, tick ${tick}`);
      }
      far = Math.max(far, Math.hypot(hips.x - home.x, hips.z - home.z));
      if (last) moved = Math.max(moved, hips.distanceTo(last));
      last = hips;
      if (!w.fall) up = tick / 60;
    }
    assert.ok(far > 0.8, `${mph} mph moved them ${far.toFixed(2)} m`);
    assert.ok(moved < 0.45, `${mph} mph: a jump of ${moved.toFixed(2)} m in a frame`);
    assert.ok(up !== null && Math.hypot(w.x - home.x, w.z - home.z) < 0.05, `${mph} mph: back on their place after ${up} s`);
    assert.ok(Math.abs(people[0].wx) < 1e-9 && people[0].wz === -2, 'their own place is untouched');
  }
});

test('riders on a car of their own are not handed over, and what somebody held is gone while they fall', () => {
  const riders = crowdInTheWay(2, { knock: false });
  riders.draw();
  assert.equal(riders.mine().length, 0);
  const crowd = crowdInTheWay(1);
  let held = 0;
  crowd.people[0].after = () => { held++; };
  crowd.draw(); assert.equal(held, 1);
  const [w] = crowd.mine();
  knockOver(w, { x: w.x, z: w.z + 2, heading: 0, speed: 12 }, w.y);
  crowd.draw(); assert.equal(held, 1);
});
