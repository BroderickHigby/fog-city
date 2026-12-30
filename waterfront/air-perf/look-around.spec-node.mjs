import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLeftOut, createLookAround, isMissed, mayPrepare, BEHIND, COUNT, GIVE_UP_FRAMES, HAND_OVER_MS, UNASKED_FRAMES, MAX_OPEN, NEW_PER_FRAME, RADIUS_M, AHEAD_S } from './look-around.js';
import { installLookAround, lookAround } from '../../src/render/look-around.ts';

const box = (x, z) => {
  const m = new T.Mesh(new T.BoxGeometry(2, 2, 2), new T.MeshBasicMaterial());
  m.position.set(x, 0, z); m.updateMatrixWorld(true); m.geometry.computeBoundingSphere();
  return m;
};
function setup(...meshes) {
  const root = new T.Group(), open = new Set();
  let t = 1000;
  root.add(...meshes);
  const picker = createLookAround({ open, now: () => t });
  return { root, open, picker, frame: (way) => { t += 16; picker.frame(root, { x: 0, z: 0 }, way); } };
}

test('prepares what is near and not yet drawn, nearest first, a few at a time', () => {
  const near = box(0, 20), mid = box(60, 0), rest = Array.from({ length: 30 }, (_, i) => box(-70 - i, 0)), far = box(0, RADIUS_M + 40), shown = box(5, 5);
  const s = setup(far, ...rest, mid, near, shown);
  s.picker.reached(shown);
  s.frame();
  assert.deepEqual([...s.open], [near, mid]);
  assert.equal(NEW_PER_FRAME, 2);
  for (let i = 0; i < 20; i++) { for (const o of s.open) s.picker.asked(o); s.frame(); }
  assert.equal(s.open.size, MAX_OPEN);
  assert.ok(!s.open.has(shown) && !s.open.has(far));
});

test('behind the loading photo a frame brings many of them, and few again as soon as the photo goes', () => {
  const root = new T.Group(), open = new Set(), things = Array.from({ length: 2 * BEHIND.each + 40 }, (_, i) => box(0, 20 + i / 2));
  let limits = BEHIND, t = 1000;
  root.add(...things);
  const picker = createLookAround({ open, now: () => t, limitsNow: () => limits }), frame = () => { t += 100; for (const o of [...open]) { picker.asked(o); picker.reached(o); } picker.frame(root, { x: 0, z: 0 }); };
  frame();
  assert.equal(open.size, BEHIND.each);
  frame();
  assert.deepEqual([picker.stats.prepared, open.size], [BEHIND.each, BEHIND.each]);
  limits = COUNT;
  frame();
  assert.deepEqual([picker.stats.prepared, open.size], [2 * BEHIND.each, COUNT.each]);
  assert.ok(BEHIND.each >= 5 * COUNT.each);
});

test('an object leaves once every part of it got through the gates, and is not picked again', () => {
  const a = box(0, 20), s = setup(a);
  s.frame();
  s.picker.asked(a); s.picker.asked(a); s.picker.reached(a); // (one of two parts still waits for its picture)
  s.frame();
  assert.ok(s.open.has(a));
  s.picker.asked(a); s.picker.asked(a); s.picker.reached(a); s.picker.reached(a);
  s.frame();
  assert.equal(s.open.size, 0);
  assert.equal(s.picker.stats.prepared, 1);
  for (let i = 0; i < 60; i++) s.frame();
  assert.equal(s.open.size, 0);
});

test('an object that never gets ready gives its place back', () => {
  const s = setup(box(0, 20));
  for (let i = 0; i < GIVE_UP_FRAMES + 3; i++) { for (const o of s.open) s.picker.asked(o); s.frame(); }
  assert.equal(s.open.size, 0);
  assert.equal(s.picker.stats.gaveUp, 1);
  const quiet = setup(box(0, 20));
  for (let i = 0; i < UNASKED_FRAMES + 2; i++) quiet.frame();
  assert.equal(quiet.open.size, 0);
  assert.equal(quiet.picker.stats.unasked, 1);
});

test('reaches further along the way the car goes, and leaves hidden objects and draw hooks alone', () => {
  const ahead = box(0, RADIUS_M + 60), hidden = box(0, 10), mirror = box(10, 0);
  hidden.visible = false; mirror.onBeforeRender = () => {};
  assert.equal(mayPrepare(mirror), false);
  const still = setup(ahead, hidden, mirror); still.frame();
  assert.equal(still.open.size, 0);
  const s = setup(ahead, hidden, mirror); s.frame({ x: 0, z: 80 / AHEAD_S });
  assert.deepEqual([...s.open], [ahead]);
});

test('an object being prepared passes the view test from behind the camera, others do not', () => {
  installLookAround();
  const camera = new T.PerspectiveCamera(); camera.updateMatrixWorld();
  const view = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const behind = box(0, 50), other = box(0, 50);
  lookAround.add(behind);
  assert.equal(view.intersectsObject(behind), true);
  assert.equal(view.intersectsObject(other), false);
  lookAround.delete(behind);
  assert.equal(view.intersectsObject(behind), false);
});

/** A picture that asks for these objects and cannot draw the ones that are `late`. */
const picture = (out, asked, late = []) => { for (const o of [...asked, ...late]) out.asked(o); for (const o of late) out.add(o); out.picture(); };

test('what the gates left out of a picture is known until the next picture', () => {
  const out = createLeftOut(), a = box(0, 20), b = box(5, 20);
  assert.equal(out.size, 0);
  out.add(a); out.add(a); out.add(b);
  assert.equal(out.size, 0); // (that picture is still being drawn)
  out.picture();
  assert.equal(out.size, 2);
  out.add(a); out.picture();
  assert.equal(out.size, 1);
  out.picture();
  assert.equal(out.size, 0);
});

test('somebody would miss a solid thing in the street or a landmark, not a small or a far one', () => {
  const camera = new T.PerspectiveCamera(50, 1.6); camera.updateMatrixWorld();
  const sized = (size, z, more = {}) => {
    const m = new T.Mesh(new T.BoxGeometry(size, size, size), new T.MeshBasicMaterial(more));
    m.position.z = -z; m.updateMatrixWorld(true); m.geometry.computeBoundingSphere();
    return m;
  };
  assert.equal(isMissed(sized(12, 100), camera), true, 'a house');
  assert.equal(isMissed(sized(1, 100), camera), false, 'a small thing');
  assert.equal(isMissed(sized(1, 5), camera), true, 'the same thing close by');
  assert.equal(isMissed(sized(12, 100, { transparent: true }), camera), false, 'a pane of glass');
  assert.equal(isMissed(sized(12, 100, { colorWrite: false }), camera), false, 'what only throws a shadow');
  assert.equal(isMissed(sized(120, 1500), camera), false, 'a block of houses far away');
  for (const name of ['landmark:tower', 'landmark-light:tower']) {
    const tower = new T.Group(), wall = sized(120, 1500);
    tower.name = name; tower.add(wall);
    assert.equal(isMissed(wall, camera), true, name);
  }
  const out = createLeftOut(), house = sized(12, 100), cup = sized(1, 100);
  out.add(cup); out.picture();
  assert.equal(out.lacks(camera), false);
  out.add(cup); out.add(house); out.picture();
  assert.equal(out.lacks(camera), true);
  assert.equal(out.parts().length, 2);
});

test('nobody misses a better version while the old one still stands there', () => {
  const camera = new T.PerspectiveCamera(50, 1.6); camera.updateMatrixWorld();
  const out = createLeftOut(), better = new T.Group(), wall = new T.Mesh(new T.BoxGeometry(12, 12, 12), new T.MeshBasicMaterial()), left = [];
  wall.position.z = -60; better.add(wall); new T.Scene().add(better); better.updateMatrixWorld(true); wall.geometry.computeBoundingSphere();
  out.add(wall); out.picture();
  assert.equal(out.lacks(camera), true);
  out.whenDrawn([better], () => left.push('old'));
  picture(out, [], [wall]);
  assert.equal(out.lacks(camera), false);
  picture(out, [wall]);
  assert.deepEqual(left, ['old']);
  picture(out, [], [wall]);
  assert.equal(out.lacks(camera), true); // (nothing stands in for it any more)
});

test('a model leaves only once two pictures showed its better version and the last one had all of it', () => {
  const out = createLeftOut(), better = new T.Group(), part = box(0, 20), other = box(9, 20), left = [];
  better.add(new T.Group().add(part)); new T.Scene().add(better);
  out.whenDrawn([better], () => left.push('old'));
  picture(out, [], [part]);
  picture(out, [], [part]);
  assert.deepEqual(left, []); // (a part of it waits for its program)
  picture(out, [part], [other]); // (something else is left out: no reason to wait)
  assert.deepEqual(left, ['old']);
  picture(out, [part]);
  assert.deepEqual(left, ['old']);
  out.whenDrawn([better], () => left.push('at once'));
  picture(out, [part]);
  assert.deepEqual(left, ['old']); // (the first picture may have been drawn before the better version came)
  picture(out, [part]);
  assert.deepEqual(left, ['old', 'at once']);
});

test('a model that nobody looks at stays until its better version was seen', () => {
  let t = 0;
  const out = createLeftOut({ now: () => t }), better = new T.Group(), part = box(0, 20), other = box(9, 20), left = [];
  better.add(part); new T.Scene().add(better);
  out.whenDrawn([better], () => left.push('old'));
  for (let i = 0; i < 9; i++) { t += HAND_OVER_MS; picture(out, [other]); }
  assert.deepEqual(left, []); // (its programs were never drawn: a gap would show when the player turns round)
  picture(out, [], [part]);
  picture(out, [], [part]);
  assert.deepEqual(left, []);
  picture(out, [part]);
  assert.deepEqual(left, ['old']);
});

test('a model in view does not stay for ever, and one that leaves may bring the next', () => {
  let t = 0;
  const out = createLeftOut({ now: () => t }), part = box(0, 20), left = [];
  new T.Scene().add(part);
  out.whenDrawn([part], () => { left.push('first'); out.whenDrawn([part], () => left.push('second')); });
  for (let i = 0; i < 9; i++) { t += 100; picture(out, [], [part]); }
  assert.deepEqual(left, []);
  t += HAND_OVER_MS; picture(out, [], [part]);
  assert.deepEqual(left, ['first']);
  picture(out, [part]); picture(out, [part]);
  assert.deepEqual(left, ['first', 'second']);
});

test('when a better version leaves the scene again, nobody waits for it any more', () => {
  const out = createLeftOut(), scene = new T.Scene(), better = box(0, 20), left = [];
  scene.add(better);
  out.whenDrawn([better], () => left.push('old'));
  picture(out, [], [better]);
  scene.remove(better);
  picture(out, []);
  assert.deepEqual(left, ['old']); // (else the old one would stand there for ever)
  picture(out, [better]); picture(out, [better]);
  assert.deepEqual(left, ['old']);
});
