// The game loads behind the start menu before anybody asks for it (load-time/early-game.mjs). Until the press it answers no key and says nothing,
// and what runs by itself waits until the start is through (asked.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { askForGame, cityStands, createGate, holdKeys, isAsked, offerGame, whenAsked, whenStands } from './asked.mjs';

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

test('what waited for the press begins one part a task, and what a drive needs soon begins when the city stands behind the menu', async () => {
  const ran = [], task = () => new Promise((go) => { setTimeout(go, 0); });
  offerGame();
  assert.equal(isAsked(), false);
  for (const part of ['server', 'profile']) whenAsked(() => ran.push(part));
  whenStands(() => ran.push('loops'));
  await task();
  assert.deepEqual(ran, []);
  cityStands();
  await task();
  assert.deepEqual(ran, ['loops'], 'nobody has pressed: no server hears of the visitor');
  whenStands(() => ran.push('at once'));
  assert.deepEqual(ran.splice(0), ['loops', 'at once']);
  askForGame();
  assert.deepEqual([isAsked(), ran], [true, []], 'the press is answered first');
  await Promise.resolve();
  assert.deepEqual(ran, [], 'and not in the same task');
  await task(); await task(); await task();
  assert.deepEqual(ran.splice(0), ['server', 'profile']);
  // (pressed before the city stands)
  offerGame();
  whenStands(() => ran.push('loops'));
  askForGame();
  await task(); await task();
  assert.deepEqual(ran, ['loops']);
});
