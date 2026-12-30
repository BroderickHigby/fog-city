// The game loads behind the start menu before anybody asks for it (load-time/early-game.mjs). Until the press it answers no key and says nothing,
// and what runs by itself waits until the start is through (asked.mjs).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { ANSWER_MS, askForGame, cityStands, createGate, holdKeys, isAnswered, isAsked, LATE_MS, offerGame, whenAnswered, whenAsked, whenStands } from './asked.mjs';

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

// (Dec 30: a controller pressed Start race while the game was in the middle of its start. The photo came 3.6 s later on a slow computer, once in ten visits.)
test('the press has its answer when a frame of the page was drawn after it, or after a moment where no frame comes', () => {
  const press = () => { const its = { frames: [], timers: [] }; askForGame({ frame: (run) => its.frames.push(run), later: (run, ms) => its.timers.push([run, ms]) }); return its; };
  let shown = 0;
  offerGame();
  assert.equal(isAnswered(), false);
  whenAnswered(() => { shown++; });
  const { frames, timers } = press();
  assert.deepEqual([isAsked(), isAnswered(), frames.length, timers.map(([, ms]) => ms)], [true, false, 1, [ANSWER_MS]]);
  frames[0]();
  assert.equal(isAnswered(), false, 'what a frame asks for runs before it is drawn');
  assert.equal(timers[1][1], 0);
  timers[1][0]();
  assert.equal(isAnswered(), true);
  return Promise.resolve().then(() => {
    assert.equal(shown, 1);
    timers[0][0]();
    const again = press();
    assert.deepEqual([again.frames, again.timers, isAnswered()], [[], [], true], 'only the first press has to be answered');
    // (another tab is in front: no frame comes)
    offerGame();
    const hidden = press();
    hidden.timers[0][0]();
    assert.equal(isAnswered(), true);
  });
});

test('while somebody looks at the page, full speed waits for the frame with the photo, however late it comes', () => {
  const waits = (hidden) => {
    const timers = [], had = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { value: { hidden }, configurable: true });
    try { offerGame(); askForGame({ frame: () => {}, later: (run, ms) => timers.push([run, ms]) }); }
    finally { if (had) Object.defineProperty(globalThis, 'document', had); else delete globalThis.document; }
    timers[0][0]();
    assert.equal(isAnswered(), true, 'and it does not wait for ever');
    return timers.map(([, ms]) => ms);
  };
  // (a busy graphics process shows a frame after 0.2 s and more)
  assert.ok(LATE_MS >= 1000 && ANSWER_MS <= 100);
  assert.deepEqual([waits(false), waits(true)], [[LATE_MS], [ANSWER_MS]]);
});

test('work at full speed begins when the press has its answer on the screen, not with the press', () => {
  // (in the frame of the press it would go to the graphics process in front of the loading photo, and that would show up to 0.7 s later)
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const gates = readdirSync(new URL('../air-perf/', import.meta.url)).filter((file) => /\.m?js$/.test(file) && !file.includes('.spec-'));
  assert.ok(gates.length > 20);
  for (const file of gates) assert.doesNotMatch(read(`air-perf/${file}`), /\b(isAsked|whenAsked)\b/, file);
  const main = read('main.js');
  assert.match(main, /if \(!isAnswered\(\)\) \{ airPhase\.share = MENU_SHARE; whenAnswered\(\(\) => \{ airPhase\.share = 1; \}\); \}/);
  // (until then a frame draws a picture or builds, never both)
  assert.match(main, /airPhase\.draws = !isAnswered\(\) && /);
  assert.match(main, /const drew = isAnswered\(\) \? pictureDue\(\) : airPhase\.draws;/);
  assert.match(read('load-time/early-programs.mjs'), /answered = isAnswered\b/);
  assert.match(read('load-time/early-city.mjs'), /ownMap\(\{ near = false, pressed = isAnswered,/);
});
