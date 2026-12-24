// On a slow start, files the first frame does not wait for are held until it is on screen
// (after-frame.mjs; the gate in index.js applies it).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AFTER_FRAME, ALONE_MS, IDLE_RELEASE_MS, STUCK_MS, afterFrame, createLaterHold } from './after-frame.mjs';
import { OPENING } from './opening-plan.mjs';
import { HEAVY, makeClassifier } from './policy.mjs';

const POLICY = JSON.parse(fs.readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));

test('each held file exists, is one the gate lets through at the start, and is not in the bar\'s plan', () => {
  const { classify } = makeClassifier(POLICY);
  const planned = new Set([...OPENING.first, ...OPENING.late]);
  for (const key of AFTER_FRAME) {
    assert.ok(fs.existsSync(fileURLToPath(new URL('../../public/' + key, import.meta.url))), key + ' is missing');
    assert.equal(classify('http://127.0.0.1/city-assets/' + key), 'start', key + ': the gate holds it in another way already');
    assert.ok(afterFrame(key));
    assert.ok(!planned.has('city-assets/' + key), key + ': the loading bar would wait for bytes that come after the frame');
  }
  assert.equal(afterFrame('models/humanoid-vat-adult-lod0.bin'), false, 'the people are on the street in the first frame');
  assert.equal(afterFrame(null), false);
  assert.ok(AFTER_FRAME.some((key) => HEAVY.test(key)) && AFTER_FRAME.some((key) => !HEAVY.test(key)), 'models and plain data alike');
});

/** A hold with a hand-turned clock: requests in flight, time since the last one moved. */
function bench() {
  const state = { inflight: 0, idle: 0, timers: new Set(), alarms: [] };
  const hold = createLaterHold({
    busy: () => state.inflight, idleFor: () => state.idle,
    every: (fn) => { state.timers.add(fn); return fn; }, stop: (fn) => state.timers.delete(fn),
    after: (fn, ms) => { state.alarms.push([fn, ms]); },
  });
  const tick = () => { for (const fn of [...state.timers]) fn(); };
  return { state, hold, tick };
}
const settled = async (promise) => { let done = false; promise.then(() => { done = true; }); await new Promise((r) => setImmediate(r)); return done; };

test('held files go when the first frame is on screen, and nothing is held after it', async () => {
  const { state, hold, tick } = bench();
  state.inflight = 3;
  const driver = hold.wait(), shops = hold.wait();
  assert.equal(hold.held(), 2);
  assert.equal(state.timers.size, 1, 'one watch for all');
  tick();
  assert.equal(await settled(driver), false, 'the line is busy with the files the frame waits for');
  hold.open();
  assert.equal(await settled(driver), true);
  assert.equal(await settled(shops), true);
  assert.equal(hold.held(), 0);
  assert.equal(state.timers.size, 0, 'the watch stops');
  assert.equal(await settled(hold.wait()), true, 'after the frame a file goes at once');
  assert.equal(state.timers.size, 0);
});

test('a free line lets the held files go before the frame: the start may wait for one of them after all', async () => {
  const { state, hold, tick } = bench();
  state.inflight = 1;
  const file = hold.wait();
  state.inflight = 0; state.idle = IDLE_RELEASE_MS - 100;
  tick();
  assert.equal(await settled(file), false, 'not yet: the next request of the start may be a moment away');
  state.idle = IDLE_RELEASE_MS + 1;
  state.inflight = 1; // a new request is on the line
  tick();
  assert.equal(await settled(file), false);
  state.inflight = 0;
  tick();
  assert.equal(await settled(file), true);
  assert.equal(state.timers.size, 0);
  // A later file is held again while the frame has not come.
  state.inflight = 2; state.idle = 0;
  const next = hold.wait();
  tick();
  assert.equal(await settled(next), false);
  assert.equal(state.timers.size, 1);
});

test('a request that hangs does not keep the held files back: nothing moving for STUCK_MS lets them go', async () => {
  const { state, hold, tick } = bench();
  state.inflight = 1; // (it never answers)
  const file = hold.wait();
  state.idle = STUCK_MS - 100;
  tick();
  assert.equal(await settled(file), false, 'a large file may be arriving in one long piece');
  state.idle = STUCK_MS + 1;
  tick();
  assert.equal(await settled(file), true);
  assert.equal(await file, false, 'let go before the frame');
  assert.equal(state.timers.size, 0);
});

test('after the frame the held files have the line to themselves until they are in', async () => {
  const { hold } = bench();
  let rest = 0;
  const driver = hold.wait(), shops = hold.wait();
  hold.open(() => { rest++; });
  assert.equal(await driver, true, 'the gate reads this file to its end and reports it');
  assert.equal(await shops, true);
  assert.equal(hold.alone(), true);
  assert.equal(rest, 0, 'the other held files wait');
  hold.arrived();
  assert.equal(hold.alone(), true);
  hold.arrived();
  assert.equal(hold.alone(), false);
  assert.equal(rest, 1);
  hold.arrived(); // (a report too many changes nothing)
  assert.equal(rest, 1);
  assert.equal(await hold.wait(), false, 'a file asked for after the frame is not one of them');
});

test('a held file that does not come in does not keep the others back for long', async () => {
  const { state, hold } = bench();
  let rest = 0;
  hold.wait();
  hold.open(() => { rest++; });
  assert.equal(rest, 0);
  assert.deepEqual(state.alarms.map(([, ms]) => ms), [ALONE_MS]);
  state.alarms[0][0]();
  assert.equal(hold.alone(), false);
  assert.equal(rest, 1);
  hold.arrived(); // (it came in after all)
  assert.equal(rest, 1);
});

test('with nothing held, the frame lets the others go at once; a file let go by a free line is not counted', async () => {
  const fast = bench();
  let rest = 0;
  fast.hold.open(() => { rest++; });
  assert.equal(rest, 1);
  assert.equal(fast.hold.alone(), false);
  assert.equal(fast.state.alarms.length, 0);

  const { state, hold, tick } = bench();
  const file = hold.wait();
  state.idle = IDLE_RELEASE_MS + 1;
  tick();
  assert.equal(await file, false, 'let go before the frame: the gate does not report it');
  rest = 0;
  hold.open(() => { rest++; });
  assert.equal(rest, 1);
  hold.open(() => { rest++; }); // (the frame comes once)
  assert.equal(rest, 1);
});
