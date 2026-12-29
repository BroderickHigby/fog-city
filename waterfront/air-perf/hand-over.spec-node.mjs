import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { besideOld, createStandIns, prepareModel, takeOver, whenDrawn } from './hand-over.js';
import { createLeftOut } from './look-around.js';
import { phase } from './ready.js';

const model = () => new T.Group().add(new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial()));
const ticks = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('without a renderer that leaves things out, the old version goes at once', async (t) => {
  const before = phase.leftOut; phase.leftOut = undefined; t.after(() => { phase.leftOut = before; });
  const left = [], full = model();
  whenDrawn([full], () => left.push('palms'));
  await takeOver(full, () => left.push('stand-in'));
  assert.deepEqual(left, ['palms', 'stand-in']);
  assert.equal(full.visible, true);
  assert.equal(prepareModel(null), null);
});

test('a better model is out of sight until it is ready, and the old one stays until it is drawn', async (t) => {
  const before = phase.leftOut; phase.leftOut = createLeftOut(); t.after(() => { phase.leftOut = before; });
  const left = [], full = model(), part = full.children[0];
  let gone = false;
  new T.Scene().add(full);
  const done = takeOver(full, () => left.push('stand-in')).then(() => { gone = true; });
  assert.equal(full.visible, false);
  await ticks();
  assert.equal(full.visible, true); // (no programs to wait for here)
  for (let i = 0; i < 2; i++) { phase.leftOut.asked(part); phase.leftOut.add(part); phase.leftOut.picture(); }
  await ticks();
  assert.deepEqual(left, []); assert.equal(gone, false);
  phase.leftOut.asked(part); phase.leftOut.picture();
  await done;
  assert.deepEqual(left, ['stand-in']);
});

test('a litter bin that comes beside its old version is known as coming until two pictures had it', (t) => {
  const before = phase.leftOut; phase.leftOut = createLeftOut(); t.after(() => { phase.leftOut = before; });
  const left = [], bin = model();
  new T.Scene().add(bin);
  besideOld([bin], () => left.push('box'));
  const picture = (late) => { phase.leftOut.asked(bin.children[0]); if (late) phase.leftOut.add(bin.children[0]); phase.leftOut.picture(); return [phase.coming.has(bin), left.length]; };
  assert.deepEqual([picture(true), picture(true), picture(false)], [[true, 0], [true, 0], [false, 1]]);
});

test('the simpler body of a person is drawn until the better one was drawn whole', (t) => {
  const before = phase.leftOut; phase.leftOut = createLeftOut(); t.after(() => { phase.leftOut = before; });
  const standsIn = createStandIns(), body = model(), part = body.children[0];
  new T.Scene().add(body);
  const frame = (late) => { const both = standsIn(body); phase.leftOut.asked(part); if (late) phase.leftOut.add(part); phase.leftOut.picture(); return both; };
  assert.deepEqual([frame(true), frame(true), frame(true), frame(false), frame(false), frame(false)], [true, true, true, true, false, false]);
  phase.leftOut = undefined;
  assert.equal(createStandIns()(body), false); // (nothing leaves things out: the better one is there at once)
});

test('trees that change to a better model keep the simpler one until bark and leaves were both drawn', (t) => {
  const before = phase.leftOut; phase.leftOut = createLeftOut(); t.after(() => { phase.leftOut = before; });
  let sorted = 0;
  const standsIn = createStandIns(() => sorted++), bark = model(), leaves = model();
  new T.Scene().add(bark, leaves);
  const frame = (late) => {
    const both = standsIn(bark, leaves);
    for (const [part, isLate] of [[bark.children[0], false], [leaves.children[0], late]]) { phase.leftOut.asked(part); if (isLate) phase.leftOut.add(part); }
    phase.leftOut.picture();
    return both;
  };
  assert.deepEqual([frame(true), frame(true), frame(false)], [true, true, true]);
  assert.equal(sorted, 1); // (told once: the trees are sorted again, and the simpler ones go)
  assert.deepEqual([frame(false), sorted], [false, 1]);
  phase.leftOut = undefined;
  assert.equal(createStandIns(() => sorted++)(model()), false);
  assert.equal(sorted, 1); // (it was there at once: nothing to sort again)
});

test('with { unseen }: the better body leaves no mark in the pictures that still have the simpler one, then it is seen', (t) => {
  const before = phase.leftOut; phase.leftOut = createLeftOut(); t.after(() => { phase.leftOut = before; });
  const standsIn = createStandIns(undefined, { unseen: true }), body = model(), other = body.clone(), part = body.children[0]; // (two bodies of one file share their material)
  new T.Scene().add(body, other);
  const marks = (mesh) => { mesh.onBeforeRender(null, null, null, mesh.geometry, mesh.material, null); const m = mesh.material, seen = m.depthFunc !== T.NeverDepth; assert.ok(m.colorWrite && m.depthWrite); /* (with another color mask a Mac builds the program twice) */ mesh.onAfterRender(null, null, null, mesh.geometry, m, null); return seen; };
  const frame = () => { const both = standsIn(body), seen = marks(part); phase.leftOut.asked(part); phase.leftOut.picture(); return [both, seen, marks(other.children[0])]; };
  assert.deepEqual([frame(), frame()], [[true, false, true], [true, false, true]]);
  assert.equal(marks(part), false); // (one more picture of the same step still has the simpler one in it)
  assert.deepEqual([frame(), frame()], [[false, true, true], [false, true, true]]);
  assert.equal(Object.hasOwn(part, 'onBeforeRender'), false); // (nothing is left behind)
  // Somebody farther away is only asked about in every fourth picture: the body waits for that too.
  const waiting = [], raf = globalThis.requestAnimationFrame; globalThis.requestAnimationFrame = (f) => waiting.push(f); t.after(() => { globalThis.requestAnimationFrame = raf; });
  const far = model(), leg = far.children[0]; body.parent.add(far);
  for (let k = 0, both = true; k < 12; k++) {
    for (const f of waiting.splice(0)) f();
    if (k % 4 === 0) both = standsIn(far);
    assert.equal(marks(leg), !both, 'picture ' + k); phase.leftOut.asked(leg); phase.leftOut.picture();
  }
  // Nobody asks any more: it is not left without a mark for good.
  const last = model(), arm = last.children[0]; body.parent.add(last); standsIn(last);
  for (let k = 0; k < 30; k++) { for (const f of waiting.splice(0)) f(); phase.leftOut.asked(arm); phase.leftOut.picture(); }
  assert.equal(marks(arm), true);
  phase.leftOut = undefined;
  const alone = model(); assert.equal(createStandIns(undefined, { unseen: true })(alone), false); assert.equal(marks(alone.children[0]), true);
});
