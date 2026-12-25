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
