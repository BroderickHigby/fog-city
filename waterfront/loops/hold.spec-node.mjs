import test from 'node:test';
import assert from 'node:assert/strict';
import { createHold, HOLD } from './hold.mjs';

const DT = 1 / 60;
/** Holds X for `seconds`, then lets go for `after`: how often it ended something, and what the line did. */
function play(seconds, after = 0) {
  const hold = createHold();
  hold.press();
  let ends = 0, at = null;
  for (let t = DT; t < seconds + after; t += DT) if (hold.step(DT, t < seconds)) { ends++; at ??= t; }
  return { hold, ends, at };
}

test('one press ends nothing: the line comes, and goes after a moment', () => {
  const short = play(0.12, 0.5);
  assert.equal(short.ends, 0);
  assert.ok(short.hold.up(), 'the player reads what to do');
  assert.equal(short.hold.part(), 0, 'and the bar is empty again');
  assert.equal(play(0.12, HOLD.readS + 0.1).hold.up(), false);
});

test('X held for less than a second ends it, once', () => {
  const long = play(3);
  assert.equal(long.ends, 1);
  assert.ok(long.at > 0.6 && long.at < 0.8, String(long.at));
  assert.equal(long.hold.up(), false, 'the line goes with it');
});

test('the bar fills while X is down, and a second press begins again', () => {
  const hold = createHold();
  assert.equal(hold.up(), false);
  hold.press();
  for (let i = 0; i < 21; i++) assert.equal(hold.step(DT, true), false);
  assert.ok(Math.abs(hold.part() - 0.5) < 0.02, String(hold.part()));
  hold.step(DT, false);
  hold.press();
  assert.equal(hold.part(), 0);
  for (let i = 0; i < 21; i++) assert.equal(hold.step(DT, true), false, 'two short presses are not one long one');
});

test('what is over takes the line away with it', () => {
  const hold = createHold();
  hold.press(); hold.step(DT, true); hold.drop();
  assert.equal(hold.up(), false);
  assert.equal(hold.step(DT, true), false);
});
