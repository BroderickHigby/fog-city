// Run by pnpm test:waterfront in CI.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { onlyLate, slowOrStuck, watchMemory } from './late-rest.mjs';

const visit = (more = {}) => ({ browser: 'webkit', late: true, waitedMs: 420_300, state: { failed: false, failure: null, mode: 'driver', rest: { tries: 0 } }, errors: [], missing: [], peakMB: 7704, ...more });

test('only that wait is wrong: the message has the seconds and the memory', () => {
  assert.match(onlyLate(visit()), /ONLY THE TIME.*420 s.*7704 MB \(limit 8192 MB\)/);
  assert.match(onlyLate(visit({ peakMB: null })), /not measured/);
});

test('anything else that is wrong is never called a slow machine', () => {
  for (const more of [{ browser: 'chromium' }, { late: false }, { errors: ['TypeError'] }, { missing: ['404 /assets/a.js'] }, { peakMB: 8193 }, { state: null },
    { state: { mode: 'intro' } }, { state: { mode: 'driver', failed: true } }, { state: { mode: 'driver', failure: {} } }, { state: { mode: 'driver', rest: { tries: 1 } } }]) assert.equal(onlyLate(visit(more)), null, JSON.stringify(more));
});

test('the highest memory of the page process is kept', () => {
  const sizes = [2_000_000, 7_000_000, 3_000_000].map((kb) => `  ${kb} WebKitWebProces\n 9000000 node\n`);
  const watch = watchMemory(1e6, () => sizes.shift());
  assert.equal(watch.stop(), 1953);
  assert.equal(watch.stop(), 6835);
  assert.equal(watch.stop(), 6835);
  assert.equal(watchMemory(1e6, () => ' 9000000 node\n').stop(), null);
});

test('the check is still red then: the words come beside the failure, and the limit is the same', () => {
  const smoke = readFileSync(new URL('./smoke.mjs', import.meta.url), 'utf8'), job = readFileSync(new URL('../../../.github/workflows/waterfront-live-smoke.yml', import.meta.url), 'utf8');
  assert.match(smoke, /report\.ok = false;\s+report\.failure = error\.message;/);
  assert.match(job, /SMOKE_REST_MS: \$\{\{ matrix\.browser == 'webkit' && '420000' \|\| '' \}\}/);
});

test('a page that stopped answering: slow, stuck or gone, and the visit fails in each case', async () => {
  const after = (ms, fail) => new Promise((done, no) => setTimeout(fail ? no : done, ms));
  assert.match(await slowOrStuck(after(20), 60_000, 500), /^SLOW, NOT STUCK.* 60 s/);
  assert.match(await slowOrStuck(after(20, true), 60_000, 500), /^THE PAGE IS GONE/);
  assert.match(await slowOrStuck(new Promise(() => {}), 60_000, 50), /^STUCK/);
  const smoke = readFileSync(new URL('./smoke.mjs', import.meta.url), 'utf8');
  assert.match(smoke, /slowOrStuck\(answer, STEP_MS, undefined, \{ report, started \}\)\);\n      throw error;/);
  assert.match(smoke, /const STEP_MS = Number\(process\.env\.SMOKE_STEP_MS \?\? 60000\);/);
});

test('the late reply has its own timings and never replaces the last good state', async t => {
  const report = { state: { restPending: true } };
  const marks = [['rest-asked', 5], ['rest-in', 7], ['rest-tables-in', 8], ['full-world', 9], ['full-world-done', 15]];
  const state = { elapsedMs: 70, stateMs: 3, restPending: false, rest: { tries: 0, marks }, message: 'omit' };
  t.mock.method(performance, 'now', () => 72_345);
  const details = { report, started: 10_000 };
  assert.match(await slowOrStuck(Promise.resolve(state), 60_000, 500, details), /^SLOW, NOT STUCK/);
  assert.deepEqual(report.state, { restPending: true });
  assert.deepEqual(report.lateRead, { runnerMs: 62_345, stateMs: 3, elapsedMs: 70, restPending: false, tries: 0, marks });
  assert.match(await slowOrStuck(Promise.resolve(null), 60_000, 500, details), /^SLOW, NOT STUCK/);
  assert.equal(report.lateRead.runnerMs, 62_345);
});

test('a rejection or a reply after the grace period leaves no late state', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const details = { report: {}, started: 0 };
  assert.match(await slowOrStuck(Promise.reject(Error('closed')), 60_000, 500, details), /^THE PAGE IS GONE/);
  const { promise, resolve } = Promise.withResolvers();
  const verdict = slowOrStuck(promise, 60_000, 500, details);
  t.mock.timers.tick(500);
  assert.match(await verdict, /^STUCK/);
  resolve({ restPending: false });
  await promise;
  assert.deepEqual(details.report, {});
});
