import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCurtain, CURTAIN, photoForStart, QUIET, saysLoading } from './curtain.mjs';

/** A curtain with a clock of its own: run(ms, missing) steps 60 frames a second and returns the ms at which it opened, or null. */
function rig() {
  let t = 0;
  const curtain = createCurtain({ now: () => t });
  return {
    curtain,
    run(ms, missing = null, frameMs = 1000 / 60, lacks = null) {
      for (const until = t + ms; t < until;) { t += frameMs; if (curtain.step(missing, frameMs, lacks)) return t; }
      return null;
    },
  };
}

test('no picture, nothing to open', () => {
  const { curtain, run } = rig();
  assert.equal(curtain.closed, false);
  assert.equal(run(500), null);
});

test('it goes once nothing is missing and some frames ran smoothly', () => {
  const { curtain, run } = rig();
  curtain.close();
  assert.equal(run(900, 'cars'), null);
  assert.ok(curtain.closed && curtain.building);
  const at = run(1000);
  assert.ok(at > 900 && at < 900 + 1000 / 60 * (CURTAIN.frames + 3), `opened at ${at}`);
  assert.equal(curtain.closed, false);
  assert.deepEqual(curtain.info().log.map(([name]) => name), ['cars', 'smooth', 'open']);
});

test('a stop behind the picture starts the count of smooth frames again', () => {
  const { curtain, run } = rig();
  curtain.close();
  run(17 * 4);
  assert.equal(run(200, null, 200), null); // one long frame
  assert.ok(curtain.closed);
  assert.ok(run(1000) !== null);
});

test('nothing is waited for for ever', () => {
  const { curtain, run } = rig();
  curtain.close();
  const at = run(CURTAIN.mostMs + 5000, 'city');
  assert.ok(at >= CURTAIN.mostMs && at < CURTAIN.mostMs + 400, `opened at ${at}`);
});

test('streets that arrive slowly are waited for, and so is a picture that lacks something in view, but not for ever', () => {
  const { curtain, run } = rig();
  curtain.close();
  assert.equal(run(30000, 'city'), null, 'a slow line: half a minute for the streets round the start');
  assert.equal(run(5000, null, 1000 / 60, 'view'), null);
  assert.ok(curtain.closed && curtain.building);
  assert.equal(curtain.waits, 'view');
  assert.ok(run(1000) !== null); // (the view is whole now)
  assert.equal(curtain.waits, null);
  curtain.close();
  const at = run(CURTAIN.mostMs + 5000, null, 1000 / 60, 'view');
  assert.ok(at !== null && curtain.info().log.at(-1)[1] >= CURTAIN.mostMs, 'it goes after mostMs');
});

test('a computer that draws 5 frames a second is let in too', () => {
  const { curtain, run } = rig();
  curtain.close();
  const at = run(20000, null, 200);
  assert.ok(at <= CURTAIN.smoothMs + 600, `opened at ${at}`);
});

test('a slow computer pays for the smooth frames once, however often something comes back', () => {
  const { curtain, run } = rig();
  curtain.close();
  for (let i = 0; i < 5; i++) { assert.equal(run(400, null, 200), null); assert.equal(run(400, null, 200, 'view'), null); }
  assert.ok(run(1000, null, 200) !== null);
  curtain.close(); // (and again at the next place)
  assert.equal(run(CURTAIN.smoothMs - 200, null, 200), null);
});

test('something that comes back while the frames are watched is waited for', () => {
  const { curtain, run } = rig();
  curtain.close();
  run(17 * 3);
  assert.equal(run(500, 'textures'), null);
  assert.ok(curtain.building);
  assert.ok(run(1000) !== null);
});

test('the frames of the quiet moment count: the picture goes as soon as that moment is over', () => {
  const { curtain, run } = rig();
  curtain.close();
  run(900, 'city');
  assert.equal(run(350, QUIET), null, 'not before the moment is over');
  assert.equal(curtain.waits, QUIET);
  const at = run(1000);
  assert.ok(at > 1250 && at < 1250 + 1000 / 60 * 3, `opened at ${at}`);
  // A stop at the end of that moment still has to be followed by smooth frames.
  curtain.close();
  run(300, QUIET); run(100, QUIET, 100);
  const from = run(1000 / 60 * (CURTAIN.frames - 2));
  assert.equal(from, null, 'not enough smooth frames since the stop');
  assert.ok(run(1000) !== null);
});

test('in the quiet moment a view that lacks something, or a file that comes, is waited for', () => {
  const { curtain, run } = rig();
  curtain.close();
  assert.equal(run(400, QUIET, 1000 / 60, 'view'), null);
  assert.equal(curtain.waits, 'view');
  assert.ok(curtain.building);
  run(200, QUIET);
  assert.equal(run(500, 'files'), null);
  assert.ok(curtain.building);
  assert.equal(run(1000 / 60 * 3), null, 'the count begins again');
  assert.ok(run(1000) !== null);
  // (and nothing keeps the picture for ever)
  curtain.close();
  assert.ok(run(CURTAIN.mostMs + 5000, QUIET, 1000 / 60, 'view') !== null);
});

test('it closes again for the next race', () => {
  const { curtain, run } = rig();
  curtain.close(); assert.ok(run(1000) !== null);
  curtain.close();
  assert.ok(curtain.closed);
  assert.equal(run(300, 'still'), null);
  assert.ok(run(1000) !== null);
  curtain.close(); curtain.drop();
  assert.equal(curtain.closed, false);
});

test('while a slow line still brings something the picture stays, also past its usual limit', () => {
  let t = 0, here = 0;
  const curtain = createCurtain({ now: () => t }), step = (missing) => { t += 100; return curtain.step(missing, 16, null, here); };
  curtain.close();
  // a file every two seconds, for a minute
  while (t < 60000) { if (t % 2000 === 0) here++; assert.equal(step('files ahead'), false, `gone at ${t} ms with files on the way`); }
  assert.ok(t > CURTAIN.mostMs && curtain.waits === 'files ahead');
  // the line has stopped: after stillMs without anything new nobody waits any longer
  const stopped = t;
  while (!step('files ahead')) assert.ok(t < stopped + CURTAIN.stillMs + 1500, 'one file that never comes holds the game up');
  assert.ok(t - stopped >= CURTAIN.stillMs - 2100);
});

test('on a slow graphics chip, where few frames draw a picture, it goes only after one that was drawn with everything there', () => {
  let t = 0;
  const curtain = createCurtain({ now: () => t }), step = (missing, drawn, lacks = null) => { t += 16; return curtain.step(missing, 16, lacks, null, drawn); };
  const steps = (many, ...what) => { for (let i = 0; i < many; i++) if (step(...what)) return i + 1; return null; };
  curtain.close();
  steps(20, 'cars', true);
  // (the cars of the race came after the last picture: whoever saw the game now would see the street without them)
  assert.equal(steps(200, null, false), null, 'the photo went, and no picture had the cars yet');
  assert.ok(steps(1, null, true) !== null, 'one picture had everything, and the frames since then were smooth');
  // (that picture leaves something out: the next ones bring it, and the one that has all of it is enough)
  curtain.close();
  steps(20, 'cars', true); steps(20, null, false);
  assert.equal(steps(1, null, true, 'view'), null);
  assert.equal(steps(60, null, false, 'view'), null);
  assert.equal(steps(1, null, true), null, 'the smooth frames begin now');
  assert.ok(steps(CURTAIN.frames + 1, null, false) !== null, 'it had everything: nobody waits for another one');
  // (a picture of the quiet moment has everything too, but not one from before something else came)
  curtain.close();
  steps(20, 'city', true); steps(5, QUIET, false); steps(1, QUIET, true); steps(10, QUIET, false);
  assert.equal(steps(1, null, false), 1);
  curtain.close();
  steps(20, 'city', true); steps(3, QUIET, true); steps(3, 'files', false); steps(10, QUIET, false);
  assert.equal(steps(200, null, false), null);
  // (and nobody waits for ever for a chip that draws nothing any more)
  curtain.close();
  const at = steps((CURTAIN.mostMs + 1000) / 16, null, false);
  assert.ok(at !== null && at * 16 >= CURTAIN.mostMs, `it went after ${at * 16} ms`);
});

test('a phone that is turned behind the photo: its canvas is empty, and the photo waits for one more picture', () => {
  let t = 0;
  const curtain = createCurtain({ now: () => t }), steps = (many, missing, drawn) => { for (let i = 0; i < many; i++) { t += 16; if (curtain.step(missing, 16, null, null, drawn)) return i + 1; } return null; };
  curtain.close();
  steps(20, 'cars', true);
  assert.equal(steps(3, null, true), null); // (drawn with everything there, and the smooth frames have begun)
  curtain.emptied();
  assert.equal(steps(60, null, false), null, 'the photo went, and there was nothing behind it');
  assert.ok(steps(1, null, true) !== null);
  // (main.js says so wherever the canvas gets its size)
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /function resizeView\(\) \{[\s\S]{0,1200}?\n    airPhase\.emptied\?\.\(\);[^\n]*\n  \}\n  resizeView\(\);/);
  assert.match(main, /\n  airPhase\.emptied = curtain\.emptied;/);
});

test('nobody waits longer than lastMs, whatever comes', () => {
  let t = 0, here = 0;
  const curtain = createCurtain({ now: () => t });
  curtain.close();
  do { t += 100; here++; } while (!curtain.step('files', 16, null, here));
  assert.ok(t >= CURTAIN.lastMs && t < CURTAIN.lastMs + 1000, `gone at ${t} ms`);
});

test('behind the start menu nobody waits: the picture stays until the city is complete, however long that takes', () => {
  let t = 0, asked = false;
  const curtain = createCurtain({ now: () => t, waited: () => asked }), step = (missing, ms = 100) => { t += ms; return curtain.step(missing, 16, null, 0); };
  curtain.close();
  while (t < 3 * CURTAIN.lastMs) assert.equal(step('city'), false, `an unfinished street at ${t} ms`);
  let frames = 0;
  while (!step(null, 16)) assert.ok(++frames < 20, 'complete: it goes at once');
  // (pressed after that time: a line that has stopped keeps nobody waiting, and one that brings something has lastMs from the press on)
  curtain.close();
  for (const until = t + 2 * CURTAIN.lastMs; t < until;) step('files');
  asked = true;
  const at = t;
  while (!step('files')) assert.ok(t - at < 1500, 'nothing new came for a long time');
  asked = false;
  curtain.close();
  let here = 0;
  const comes = () => { t += 100; here++; return curtain.step('files', 16, null, here); };
  for (const until = t + 2 * CURTAIN.lastMs; t < until;) assert.equal(comes(), false);
  asked = true;
  const press = t;
  while (!comes()) { /* a file every 0.1 s */ }
  assert.ok(t - press >= CURTAIN.lastMs && t - press < CURTAIN.lastMs + 1000, `${t - press} ms after the press`);
});

test('the time that the tab was behind another one does not count', () => {
  let t = 0;
  const curtain = createCurtain({ now: () => t }), step = (ms = 100) => { t += ms; return curtain.step('city', 16, null, 0); };
  curtain.close();
  for (let i = 0; i < 50; i++) assert.equal(step(), false);
  assert.equal(step(CURTAIN.lastMs + 10000), false, 'back in the tab: nothing was built meanwhile');
  let more = 0;
  while (!step()) { more += 100; assert.ok(more < CURTAIN.mostMs, 'the limit counts on from where it stood'); }
  assert.ok(more > CURTAIN.mostMs - 6000, `gone ${more} ms after the way back`);
});

test('the menu says that streets are loading behind the photo only, or when a start waits for them', () => {
  for (const ready of [false, true]) assert.equal(saysLoading({ choice: null, ready, shown: true }), false, 'the line flashes in the menu while the rest of the city comes');
  assert.equal(saysLoading({ choice: null, ready: false, shown: false }), true);
  assert.equal(saysLoading({ choice: null, ready: true, shown: false }), false);
  for (const shown of [false, true]) assert.equal(saysLoading({ choice: 'driver', ready: false, shown }), true);
});

test('Start race over a city that is not complete: the loading photo comes back', () => {
  for (const waits of ['start', 'city', 'files', 'textures', 'shaders']) assert.equal(photoForStart({ ready: false, waits }), true, waits);
  assert.equal(photoForStart({ ready: false, waits: null }), false, 'complete: the photo would only flash up');
  assert.equal(photoForStart({ ready: true, waits: null }), false);
});
