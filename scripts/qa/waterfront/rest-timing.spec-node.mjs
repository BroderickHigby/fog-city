import test from 'node:test';
import assert from 'node:assert/strict';
import { restTiming, visibleCity } from './rest-timing.mjs';

test('unchanged responses count and page marks use their own clock', async () => {
  const metrics = {};
  let now = 0;
  const run = restTiming(metrics, () => now);
  const rest = { marks: [['full-world', 405054]] };
  for (const duration of [12, 5000, 10]) {
    now += 1000;
    await run(() => { now += duration; return { rest, elapsedMs: 405054 + now, restPending: true }; });
  }
  assert.equal(metrics.observedSettledMs, undefined);
  rest.marks.push(['full-world-done', 425054]);
  await run(() => ({ rest, elapsedMs: 427155, restPending: false }));
  assert.deepEqual(metrics, { maxReadMs: 5000, maxResponseGapMs: 6000, lastPendingMs: 8022,
    observedSettledMs: 22101, worldWorkMs: 20000 });
});

test('a timeout stays a failure and cannot supply a completed gap', async () => {
  const metrics = {};
  let now = 0;
  const run = restTiming(metrics, () => now);
  await run(() => null);
  now += 1000;
  const failure = Error('timeout');
  await assert.rejects(run(async () => { now += 60000; throw failure; }), e => e === failure);
  assert.deepEqual(metrics, { maxReadMs: 0, failedReadMs: 60000, unansweredGapMs: 61000 });
});

test('older sites without marks have no timing estimate', async () => {
  const metrics = {};
  const state = { restPending: false, elapsedMs: 55 };
  assert.equal(await restTiming(metrics, () => 4)(() => state), state);
  assert.deepEqual(metrics, { maxReadMs: 0 });
});

test('the city and the end of the poster fade are independent requirements', () => {
  const sample = photo => visibleCity({ restPending: false, photo }, true);
  for (const phase of ['build', 'smooth']) {
    assert.equal(sample({ loading: true, shown: false, curtain: { phase } }), false);
  }
  assert.equal(sample({ fading: true, shown: true, loading: false }), false);
  assert.equal(sample({ gone: true, shown: true }), true);
  assert.equal(visibleCity({ restPending: true, photo: { gone: true } }, true), false);
});

test('a stuck or unaccounted poster never counts as ready', () => {
  for (const photo of [null, { loading: true, shown: true }, { loading: true, curtain: { phase: 'open' } }, { gone: false }]) {
    assert.throws(() => visibleCity({ restPending: false, photo }, true), /loading photo/);
  }
  assert.equal(visibleCity({ restPending: false, photo: null }, false), true);
});
