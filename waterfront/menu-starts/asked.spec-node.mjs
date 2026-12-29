// The first page may begin the game before anybody asks for it (load-time/early-game.mjs). Until the press it answers no key and says nothing,
// and what runs by itself waits until the start is through (asked.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGate, holdKeys } from './asked.mjs';

test('what waits for a gate runs when it opens: each once, in its order, and one that fails does not stop the next', async () => {
  const told = [], ran = [], gate = createGate((run) => { Promise.resolve().then(run).catch((error) => told.push(error.message)); });
  assert.ok(gate.isOpen(), 'a page that asks for the game as it opens never meets a shut gate');
  gate.whenOpen(() => ran.push('at once'));
  assert.deepEqual(ran, ['at once']);

  gate.shut();
  gate.whenOpen(() => ran.push('sound'));
  gate.whenOpen(() => { throw Error('a part fails'); });
  gate.whenOpen(() => { ran.push('loop'); gate.whenOpen(() => ran.push('asked in the loop')); });
  await null;
  assert.deepEqual([gate.isOpen(), ran], [false, ['at once']]);

  const all = gate.open();
  ran.push('the press goes on');
  await all;
  assert.deepEqual(ran, ['at once', 'the press goes on', 'sound', 'loop', 'asked in the loop'], 'open() is told when all that waited has run');
  await null;
  assert.deepEqual(told, ['a part fails']);
  gate.open();
  await null;
  assert.equal(ran.length, 5, 'and nothing runs a second time');
});

test('a key reaches the first page, and the game only when it is asked for and its start is through', () => {
  const page = new EventTarget(), asked = createGate(), through = createGate(), heard = [];
  page.addEventListener('keydown', () => heard.push('page'));
  asked.shut();
  holdKeys(page, [asked, through]);
  through.shut();
  for (const name of ['keydown', 'keyup', 'pointerdown']) page.addEventListener(name, () => heard.push(`game ${name}`));
  const press = () => { heard.length = 0; for (const name of ['keydown', 'keyup']) page.dispatchEvent(new Event(name)); return heard.join(', '); };
  assert.equal(press(), 'page');
  asked.open();
  assert.equal(press(), 'page', 'pressed, but the car is not there yet');
  through.open();
  assert.equal(press(), 'page, game keydown, game keyup');
});
