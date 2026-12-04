// node --test waterfront/crash-report.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CRASH_REPORT, takeLastRun, restartReport, createRunRecord } from './crash-report.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), size: () => m.size }; };

test('a run that leaves the ordinary way leaves no record; one that is killed is reported once', () => {
  const storage = memory();
  let t = 1_000_000;
  const run = createRunRecord(storage, { now: () => t });
  assert.equal(takeLastRun(storage), null, 'a first visit: nothing to report');
  run.begin({ mode: 'intro', weather: 'night', quality: 'medium' });
  t += 600_000; run.beat({ mode: 'driver', racing: false });
  t += 20_000; run.weatherChanged('clear');
  t += 3_000; run.beat({ mode: 'driver' });
  // (the tab is killed here: no end())
  const last = takeLastRun(storage);
  assert.deepEqual(restartReport(last), { mode: 'driver', weather: 'clear', quality: 'medium', played_s: 623, since_weather_change_s: 3, weather_changes: 1, graphics_lost: false, racing: false });
  assert.equal(takeLastRun(storage), null, 'reported once');
  const next = createRunRecord(storage, { now: () => t });
  next.begin({ mode: 'intro', weather: 'dusk' });
  next.end();
  assert.equal(storage.size(), 0);
  assert.equal(takeLastRun(storage), null, 'left by pagehide: nothing to report');
});

test('a broken or missing store never throws, and a damaged record is dropped', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(takeLastRun(broken), null);
  const run = createRunRecord(broken);
  assert.equal(run.begin({}), false);
  run.end();
  assert.equal(createRunRecord(null).begin({}), false);
  const storage = memory();
  storage.setItem(CRASH_REPORT.key, '{"started":"x"}');
  assert.equal(takeLastRun(storage), null);
  assert.equal(restartReport(null), null);
  assert.equal(restartReport({ started: 0, at: 5000 }).since_weather_change_s, null);
});
