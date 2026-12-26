// The "Next:" tip's words (next-tip.mjs): with a keyboard it names the key, on a touch screen it never does.
//   node --test waterfront/sticky/next-tip.spec-node.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fareTip, riderNear, tipHidden } from './next-tip.mjs';

test('with a keyboard the tip names the key', () => {
  assert.deepEqual(fareTip(), { label: 'Find a fare', key: 'E' });
  assert.deepEqual(fareTip({ walking: true }), { label: 'Find a fare', key: 'car, then E' });
  assert.deepEqual(fareTip({ shift: true }), { label: 'Next fare', key: 'E · find a fare' });
  assert.deepEqual(fareTip({ shift: true, walking: true }), { label: 'Next fare', key: 'get back in the car, then E' });
});

test('on a touch screen it names none', () => {
  for (const shift of [false, true]) for (const walking of [false, true]) {
    const tip = fareTip({ shift, walking, touch: true });
    assert.equal(tip.label, shift ? 'Next fare' : 'Find a fare');
    assert.equal(tip.key, walking ? 'get back in the car' : null);
    assert.doesNotMatch(tip.label + ' ' + (tip.key ?? ''), /\b[A-Z]\b/);
  }
});

test('while a rider waves beside the car, "Pick up rider" is the one next step', () => {
  assert.equal(riderNear({ distance: 27.9 }), true);
  for (const hail of [{ distance: 28 }, null, undefined]) assert.equal(riderNear(hail), false);
  for (const touch of [false, true]) {
    assert.equal(tipHidden({ rider: true, touch }), true);
    assert.equal(tipHidden({ rider: true, walking: true, touch }), false, 'on foot nobody gets in');
  }
});

test('the race has no tip, and it leaves room for the shift card on a phone', () => {
  assert.equal(tipHidden(), false);
  assert.equal(tipHidden({ race: true }), true);
  assert.equal(tipHidden({ race: true, touch: true }), true);
  assert.equal(tipHidden({ shift: true, walking: true }), false);
  assert.equal(tipHidden({ shift: true, walking: true, touch: true }), true);
  assert.equal(tipHidden({ shift: true, touch: true }), false);
  assert.equal(tipHidden({ walking: true, touch: true }), false);
});
