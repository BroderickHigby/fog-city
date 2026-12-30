// Run: node --test waterfront/hawk-hill/finish.spec-node.mjs
// The end of the Hawk Hill ride (issue 877): the clock runs from the Welcome Center to the top, the finish comes once,
// the best time is kept, and a rider who goes back to the start begins a new try.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFinishClock, clockText, GO_S, STOP_BACK } from './finish.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const LENGTH = 6174;

test('the clock counts from the start line to the top, and finishes once', () => {
  const c = createFinishClock(LENGTH, memory());
  assert.equal(c.step(50, 5, 0), null, 'not yet past the start line');
  assert.equal(c.step(GO_S + 1, 0, 1000), null);
  assert.equal(c.running, false, 'standing still at the start does not start the clock');
  c.step(GO_S + 2, 4, 2000);
  assert.equal(c.running, true);
  assert.equal(c.step(LENGTH - STOP_BACK - 1, 4, 600000), null, 'just short of the top');
  const done = c.step(LENGTH - 2.5, 0, 602000);
  assert.ok(done, 'the bike stopped at the summit wall finishes');
  assert.equal(done.seconds, 600);
  assert.equal(done.newBest, true);
  assert.equal(c.step(LENGTH - 2.5, 0, 603000), null, 'the finish comes once');
});

test('the best time is kept on the device and only beaten by a faster ride', () => {
  const store = memory();
  const ride = (seconds) => { const c = createFinishClock(LENGTH, store); c.step(GO_S + 2, 4, 0); return c.step(LENGTH - 3, 0, seconds * 1000); };
  assert.equal(ride(700).newBest, true);
  const slower = ride(800);
  assert.equal(slower.newBest, false);
  assert.equal(slower.best, 700);
  const faster = ride(650);
  assert.equal(faster.newBest, true);
  assert.equal(faster.best, 650);
});

test('going back to the start begins a new try; reset clears a finish', () => {
  const c = createFinishClock(LENGTH, memory());
  c.step(GO_S + 2, 4, 0);
  c.step(GO_S - 40, 4, 5000);
  assert.equal(c.running, false);
  c.step(GO_S + 2, 4, 10000);
  assert.equal(c.step(LENGTH - 3, 0, 70000).seconds, 60);
  c.reset();
  assert.equal(c.running, false);
  c.step(GO_S + 2, 4, 0);
  assert.ok(c.step(LENGTH - 3, 0, 1000), 'after reset the ride can finish again');
});

test('the time reads as minutes and seconds', () => {
  assert.equal(clockText(754.2), '12:34');
  assert.equal(clockText(59.6), '1:00');
});
