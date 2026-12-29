import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('a race is left like that too with the key E, never with the controller\'s X: one press only says how, and the notice names the same (issues 491, 709)', () => {
  const src = (file) => readFileSync(new URL(file, import.meta.url), 'utf8'), main = src('../main.js'), race = src('../race/index.js');
  const part = (from, to) => main.slice(main.indexOf(from), main.indexOf(to));
  assert.match(part('function holdToLeaveRace(', 'function requestRider('), /holdToStop\(\(\) => \{ race\.stop\(car\);[^]*'Hold E to leave the race'/);
  assert.match(part('function requestRider(', 'function toggleFare('), /else if \(byKey\) holdToLeaveRace\(\)/, 'only the key E brings the line up in a race');
  assert.match(race, /touchKeys \|\| onPad \? 'To leave the race: Menu, Leave race' : 'Hold E to leave the race'/);
  assert.doesNotMatch(part('function requestRider(', 'function toggleFare('), /race\.stop/, 'a press by habit ends no race');
  assert.equal(main.match(/riderKeyDown = false;/g).length, 4, 'at the start, when the key comes up, and wherever all keys are let go');
});

test('X ends what is on before anything else can take the key, and is left alone when nothing is on', async () => {
  // (on foot a gun is carried low and main.js takes X to raise it: a look through a coin viewer could not be ended)
  const { stopKey } = await import('./hold-stop.js'), was = globalThis.addEventListener;
  let hear = null, first = null, on = false, ended = 0, may = true;
  globalThis.addEventListener = (type, fn, capture) => { hear = fn; first = type === 'keydown' && capture === true; };
  try { stopKey(() => { ended++; return may; }, () => on); } finally { globalThis.addEventListener = was; }
  assert.equal(first, true, 'heard on the way down, before the keys of the game');
  const press = (key, more = {}) => { const e = { key, target: null, taken: 0, preventDefault() { e.taken++; }, stopImmediatePropagation() { e.taken++; }, ...more }; hear(e); return e.taken; };
  assert.equal(press('x'), 0); assert.equal(ended, 0, 'nothing is on');
  on = true;
  assert.equal(press('x'), 2); assert.equal(press('X'), 2); assert.equal(ended, 2);
  for (const other of [press('y'), press('x', { repeat: true }), press('x', { ctrlKey: true }), press('x', { target: { tagName: 'INPUT' } })]) assert.equal(other, 0);
  assert.equal(ended, 2);
  may = false; assert.equal(press('x'), 0, 'who does not end it leaves the key to the others');
});
