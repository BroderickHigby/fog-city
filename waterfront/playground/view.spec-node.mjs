// The badges of the playground's markers: a name is drawn when its badge is first seen, and never many in one frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';

let drawn = 0;
const pen = new Proxy({ measureText: () => ({ width: 100 }) }, { get: (own, name) => own[name] ?? (() => {}), set: () => true });
globalThis.document = { createElement: () => { drawn++; return { width: 0, height: 0, getContext: () => pen }; } };
const { createPlaygroundView } = await import('./view.js');
const { KINDS } = await import('./challenges.mjs');

const kind = Object.keys(KINDS)[0];
/** `count` markers in a row, 100 m apart, on flat ground. */
function city(count) {
  drawn = 0;
  const scene = new T.Scene(), view = createPlaygroundView(scene, () => 0);
  for (let i = 0; i < count; i++) view.addMarker({ id: `m${i}`, kind, name: `Marker ${i}`, start: { x: i * 100, z: 0 } });
  const badges = view.root.children.filter((g) => g.name.startsWith('playground-marker:')).map((g) => g.children.find((o) => o.isSprite));
  return { view, badges, seen: () => badges.filter((b) => b.visible).length };
}

test('no name is drawn before its badge is seen, and a drive draws only those beside its street', () => {
  const { view, seen } = city(20);
  assert.equal(drawn, 0);
  for (let i = 0; i < 9; i++) view.update(1 / 60, { x: 0, y: 2, z: 0 });
  assert.deepEqual([drawn, seen()], [3, 3], 'the three within 300 m');
  view.update(1 / 60, { x: 0, y: 2, z: 0 }, { quiet: true });
  assert.equal(seen(), 0, 'none while a fare is on');
});

test('from the air all names are wanted at once: one is drawn in a frame, and none is shown empty', () => {
  const { view, badges, seen } = city(20), empty = badges[0].material.map;
  for (let frame = 1; frame <= 25; frame++) {
    const before = drawn;
    view.update(1 / 60, { x: 900, y: 400, z: 0 });
    assert.ok(drawn - before <= 1, `${drawn - before} names in frame ${frame}`);
    assert.equal(seen(), Math.min(frame, 20));
    assert.ok(badges.every((b) => !b.visible || b.material.map !== empty), 'no badge without its name');
  }
  assert.equal(drawn, 20);
});
