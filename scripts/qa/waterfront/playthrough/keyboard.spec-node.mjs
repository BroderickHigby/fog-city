// The keyboard player (keys.page.js) keeps a copy of the game's key steering model, so it can pick the key
// that brings the wheel nearest to the angle the driver wants. The copy must agree with the game's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyboardSteering } from '../../../../waterfront/keyboard-steering.mjs';
import { RACE_KEYS } from '../../../../waterfront/race/tune.mjs';

const text = readFileSync(new URL('./keys.page.js', import.meta.url), 'utf8');
const pick = (name) => {
  const m = text.match(new RegExp(`^  const ${name} = \\([\\s\\S]*?\\n  };\\n`, 'm')) ?? text.match(new RegExp(`^  const ${name} = [^\\n]*?;`, 'm'));
  assert.ok(m, `keys.page.js has ${name}`);
  return m[0] + '\n';
};
// eslint-disable-next-line no-new-func
const copy = new Function(`${pick('TODAY')}${pick('RACE')}${pick('steerModel')}${pick('unease')}return { TODAY, RACE, steerModel, unease };`)();

test('the copy of the key steering model agrees with the game, on the road and in a race', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 4000; n++) {
    const previous = random() * 2 - 1, direction = [-1, 0, 1][Math.floor(random() * 3)], speed = random() * 40 - 5, dt = [1 / 60, 1 / 30, .1][n % 3];
    assert.ok(Math.abs(copy.steerModel(previous, direction, speed, dt, copy.TODAY) - keyboardSteering(previous, direction, speed, dt)) < 1e-12);
    assert.ok(Math.abs(copy.steerModel(previous, direction, speed, dt, copy.RACE) - keyboardSteering(previous, direction, speed, dt, RACE_KEYS)) < 1e-12);
  }
  for (const k of ['wind', 'windDrop', 'unwind']) assert.equal(copy.RACE[k], RACE_KEYS[k]);
});

test('unease undoes the game\'s easing of the key wheel', () => {
  for (let k = -1; k <= 1; k += .05) {
    const steer = k * (.62 + .38 * Math.abs(k));
    assert.ok(Math.abs(copy.unease(steer) - k) < 1e-9);
  }
});

test('tapping the keys holds a small angle: the best key each step keeps the wheel near the wanted one', () => {
  // 3 s at 20 m/s wanting a steer of 0.15: the wheel stays within 0.12 of it after the first half second.
  let wheel = 0, worst = 0;
  const want = copy.unease(.15);
  for (let t = 0; t < 180; t++) {
    let best = copy.steerModel(wheel, 0, 20, 1 / 60, copy.TODAY);
    for (const dir of [-1, 1]) { const next = copy.steerModel(wheel, dir, 20, 1 / 60, copy.TODAY); if (Math.abs(next - want) < Math.abs(best - want)) best = next; }
    wheel = best;
    if (t > 30) worst = Math.max(worst, Math.abs(wheel - want));
  }
  assert.ok(worst < .12, `worst ${worst}`);
});

test('the key that went down last repeats while it is held, as a keyboard sends it, and Shift does not', () => {
  const sent = [], body = { dispatchEvent: (e) => sent.push(e) }, clock = { t: 1000 };
  class Key { constructor(type, init) { Object.assign(this, { type }, init); } }
  const pt = { views: {}, key: () => null, finding: () => {} };
  // eslint-disable-next-line no-new-func
  new Function('pt', 'document', 'KeyboardEvent', 'performance', text)(pt, { activeElement: body, body, documentElement: null }, Key, { now: () => clock.t });
  const poll = (ms) => { clock.t += ms; pt.inputHook({ throttle: 1 }, null, 1); };
  pt.keys.down('w');
  for (let n = 0; n < 5; n++) poll(90);
  assert.equal(sent.length, 1, 'nothing in the first half second');
  for (let n = 0; n < 10; n++) poll(40);
  const w = sent.filter((e) => e.repeat);
  assert.ok(w.length >= 9 && w.every((e) => e.type === 'keydown' && e.key === 'w'), `${w.length} repeats`);
  pt.keys.down('a'); pt.keys.down('Shift');
  sent.length = 0;
  for (let n = 0; n < 20; n++) poll(40);
  assert.deepEqual([...new Set(sent.map((e) => e.key.toLowerCase()))], ['a'], 'the last key only');
  pt.keys.up('a');
  sent.length = 0;
  for (let n = 0; n < 20; n++) poll(40);
  assert.deepEqual(sent, [], 'and no other key takes over');
});
