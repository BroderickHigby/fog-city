// The rules of the play test (reveal.mjs), on made-up frames: a good start passes, and each fault breaks its own rule.
import assert from 'node:assert/strict';
import test from 'node:test';
import { judge } from './reveal.mjs';

const car = [10, 1, 20, 0, 0, 0];
const frame = (t, more) => ({ t, front: 'on', covered: true, built: true, phase: 'countdown', digit: null, again: false, dark: false, game: true, draws: 1, cars: { 'race-rival:a#1': car }, race: [['a', 12, true]], ...more });
/** Two seconds behind the picture, one while it goes, then the count and the race. `change(frame, index)` spoils it. */
const start = (change = () => ({})) => Array.from({ length: 80 }, (_, i) => {
  const more = i < 20 ? {} : i < 30 ? { front: 'out' } : i < 60 ? { front: null, digit: String(3 - Math.floor((i - 30) / 10)) } : { front: null, phase: 'racing' };
  const f = frame(i * 100, i === 20 ? { ...more, lacks: [] } : more);
  return { ...f, ...change(f, i) };
});
const broken = (frames) => Object.entries(judge(frames)).filter(([rule, why]) => rule !== 'info' && why).map(([rule, why]) => `${rule}: ${why}`);

test('a good start breaks no rule', () => assert.deepEqual(broken(start()), []));

test('the picture may not go while a part around the start is still to come', () => {
  assert.deepEqual(broken(start((f, i) => (i === 20 ? { lacks: ['landmarks', 'trees'] } : {}))), ['whole: landmarks and trees still to come when the picture began to go']);
  // (what it lacked before that moment is what it waited for)
  assert.deepEqual(broken(start((f, i) => (i === 12 ? { lacks: ['trees'] } : {}))), []);
});

test('a car that moves on the grid, a car that is not drawn and a digit in front of the picture are faults', () => {
  assert.match(broken(start((f, i) => (i === 40 ? { cars: { 'race-rival:a#1': [10, 1.01, 20, 0, 0, 0] } } : {})))[0], /^still: race-rival:a#1 moved 10\.0 mm/);
  assert.match(broken(start((f, i) => (i >= 20 && i < 24 ? { race: [['a', 12, false]] } : {})))[0], /^drawn: a, 12 m in front, is not drawn/);
  assert.match(broken(start((f, i) => (i === 10 ? { digit: '3' } : {})))[0], /^count: "3" stood while the picture was still there/);
});

test('a game that stands still after the picture went is a fault, a few frames without a draw are none', () => {
  const none = (from, to) => broken(start((f, i) => (i >= from && i < to ? { draws: 0 } : {})));
  assert.deepEqual(none(25, 34), []);
  assert.deepEqual(none(25, 37), ['black: no new picture for a second, 0.4 s after the picture began to go']);
});
