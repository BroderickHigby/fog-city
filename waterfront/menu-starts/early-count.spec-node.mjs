import test from 'node:test';
import assert from 'node:assert/strict';
import { countedLead, earlyChimeDue, EARLY_CHIMES, ETA_LATE_MS } from './early-count.mjs';

const step = { intervalMs: 1000 };

test('no chime sounds early without an estimate of the first frame', () => {
  assert.equal(earlyChimeDue({ counted: 0, lastAt: 0, now: 500, etaS: null, ...step }), false);
  assert.equal(earlyChimeDue({ counted: 0, lastAt: 0, now: 500, etaS: NaN, ...step }), false);
});

test('"3" waits until the first frame is two steps away less the measured lateness; "2" follows one step later whatever the estimate', () => {
  assert.equal(earlyChimeDue({ counted: 0, lastAt: 0, now: 100, etaS: 2.0, ...step }), false);
  assert.equal(earlyChimeDue({ counted: 0, lastAt: 0, now: 100, etaS: (2000 - ETA_LATE_MS + 1) / 1000, ...step }), false);
  assert.equal(earlyChimeDue({ counted: 0, lastAt: 0, now: 500, etaS: (2000 - ETA_LATE_MS) / 1000, ...step }), true);
  assert.equal(earlyChimeDue({ counted: 1, lastAt: 500, now: 1400, etaS: 0.2, ...step }), false);
  assert.equal(earlyChimeDue({ counted: 1, lastAt: 500, now: 1500, etaS: 1.6, ...step }), true);
  assert.equal(earlyChimeDue({ counted: 1, lastAt: 500, now: 1500, etaS: null, ...step }), true); // the estimate ran out
});

test('"1" is never early', () => {
  assert.equal(earlyChimeDue({ counted: EARLY_CHIMES, lastAt: 0, now: 5000, etaS: 0, ...step }), false);
});

test('the race goes on from the early count, short of the next chime', () => {
  const at = { intervalMs: 1000, hz: 60 };
  assert.equal(countedLead({ counted: 0, sinceLastMs: 0, ...at }), null);
  assert.equal(countedLead({ counted: 1, sinceLastMs: 0, ...at }), 0);
  assert.equal(countedLead({ counted: 1, sinceLastMs: 500, ...at }), 30);
  assert.equal(countedLead({ counted: 2, sinceLastMs: 250, ...at }), 75);
  assert.equal(countedLead({ counted: 2, sinceLastMs: 9000, ...at }), 119); // a late street: "1" sounds at once
});

test('a staged race start with a lead skips the chimes already sounded and keeps the last one', async () => {
  const { startNow, stepRace, createRaceState, TIMING, GO_TICK } = await import('../race/state.mjs');
  const idle = createRaceState();
  const plain = startNow(idle, null, true, true);
  assert.deepEqual(plain.events.filter((e) => e.type === 'honk').map((e) => e.n), [1]);
  assert.equal(plain.state.t, TIMING.countIn);
  const led = startNow(idle, null, true, true, 75);
  assert.equal(led.state.phase, 'countdown');
  assert.equal(led.state.t, TIMING.countIn + 75);
  assert.deepEqual(led.events.filter((e) => e.type === 'honk'), []);
  const late = startNow(idle, null, true, true, 100000);
  assert.equal(late.state.t, TIMING.countIn + 2 * TIMING.honkGap - 1);
  assert.ok(late.state.t < GO_TICK);
  const next = stepRace(late.state, {});
  assert.deepEqual(next.events.filter((e) => e.type === 'honk').map((e) => e.n), [3]);
});
