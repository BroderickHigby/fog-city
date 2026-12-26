// The website's counts of the small race (visitors.mjs): the same events as the full game, and nothing in an app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrace } from './trace.js';
import { createVisitors } from './visitors.mjs';

function website({ store = new Map(), ahead = {}, ...more } = {}) {
  const listeners = {}, sent = [], page = {
    __ahead: ahead, time: 0, performance: { now: () => page.time, getEntriesByName: () => [{ startTime: 210.4 }] }, document: { hidden: false },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    addEventListener: (type, fn) => { listeners[type] = fn; }, started: 0,
  };
  const beats = [], tell = createVisitors({ page, send: (event, more) => sent.push([event, more]), start: () => page.started++, every: (fn) => beats.push(fn), ...more });
  return { page, sent, store, tell, beat: () => beats.forEach((fn) => fn()), on: (type, event = {}) => listeners[type]?.(event), at(time, step, more) { page.time = time; tell(step, more); }, names: () => sent.map(([name]) => name) };
}

test('a visit: how long the start took, then every race and its result', () => {
  const v = website();
  v.at(300, 'open'); v.at(2100, 'data'); v.at(4800, 'street-files'); v.at(7400.4, 'ready'); v.at(7450, 'ready');
  assert.deepEqual(v.sent, [['load_timing', { mode: 'small_race', playableMs: 7400, firstPaintMs: 210, hidden: false, at_open: 300, at_data: 2100, at_street_files: 4800 }]]);
  assert.equal(v.page.started, 1, 'the counts are sent from the title on, not before');
  v.at(9000, 'race', { round: 1 }); v.at(12400, 'whole'); v.at(140000, 'finish', { round: 1, place: 2, seconds: 121.4 }); v.at(150000, 'race', { round: 2 });
  assert.deepEqual(v.sent.slice(1), [
    ['game_start', { mode: 'small_race', area: 'default', picked: false }], ['race_start', { course: 'small-race', rematch: false }],
    ['load_settled', { mode: 'small_race', settledMs: 12400, sincePlayableMs: 5000 }],
    ['race_finish', { course: 'small-race', rematch: false, won: false, how: 'finish', position: 2, seconds: 121.4 }], ['race_start', { course: 'small-race', rematch: true }],
  ]);
  v.at(151000, 'race', { round: 3, back: true }); v.at(270000, 'finish', { round: 3, back: true, place: 1, seconds: 118.2 });
  assert.deepEqual(v.sent.slice(-2).map(([, more]) => [more.course, more.won ?? null]), [['small-race-back', null], ['small-race-back', true]], 'the way back is counted by itself');
});

test('the other piece of the street, in a page of its own: its races have its name, and it is no new start of the game', () => {
  const v = website({ piece: 'gate', raced: 1 });
  v.at(300, 'open'); v.at(4000, 'ready'); v.at(5000, 'race', { round: 2 }); v.at(6000, 'whole'); v.at(100000, 'finish', { round: 2, place: 1, seconds: 96.3 }); v.at(110000, 'race', { round: 3, back: true });
  assert.deepEqual(v.sent, [
    ['race_start', { course: 'small-race-gate', rematch: true }], ['race_finish', { course: 'small-race-gate', rematch: true, won: true, how: 'finish', position: 1, seconds: 96.3 }],
    ['race_start', { course: 'small-race-gate-back', rematch: true }],
  ]);
  assert.equal(v.page.started, 1);
  const direct = website({ piece: 'gate' }); direct.at(300, 'open'); direct.at(4000, 'ready'); direct.at(5000, 'race', { round: 1 });
  assert.deepEqual(direct.names(), ['load_timing', 'game_start', 'race_start'], 'who opens this page first starts the game here');
});

test('a start that fails is reported at once, with the step it reached and no address in it', () => {
  const v = website();
  v.at(300, 'open'); v.at(2100, 'data'); v.at(2600, 'fail', { why: '404 https://fogcity.fun/race/street-more.bin?a=1' });
  const [name, report] = v.sent[0];
  assert.equal(name, 'load_failed'); assert.equal(report.stage, 'data'); assert.equal(report.mode, 'small_race'); assert.equal(report.error_message, '404 /race/street-more.bin');
  assert.equal(v.page.started, 1);
});

test('a page that the browser stopped is reported at the next start; one that was left, or waited in the background, is not', () => {
  const v = website();
  v.at(300, 'open'); v.at(7000, 'ready'); v.at(9000, 'race'); v.beat();
  const next = website({ store: v.store });
  assert.equal(next.sent[0][0], 'unexpected_restart'); assert.equal(next.sent[0][1].mode, 'small_race'); assert.equal(next.sent[0][1].racing, true);
  next.on('pagehide');
  assert.deepEqual(website({ store: next.store }).sent, []);
  const third = website(); third.at(300, 'open'); third.at(9000, 'race'); third.at(9500, 'away');
  assert.deepEqual(website({ store: third.store }).sent, []);
  third.at(9900, 'back');
  assert.equal(website({ store: third.store }).sent.length, 1);
});

test('at most five faults are reported, and a fault in the counts does not stop the race', () => {
  const v = website(); v.at(300, 'open');
  for (let i = 0; i < 9; i++) v.on('error', { error: new Error('x' + i) });
  assert.equal(v.names().filter((name) => name === 'js_error').length, 5);
  const broken = createVisitors({ page: website().page, send: () => { throw new Error('no line'); }, start() {}, every() {} });
  assert.doesNotThrow(() => broken('ready'));
});

test('in an app there are no counts; the trace tells its steps', () => {
  assert.equal(website({ ahead: null }).tell, null);
  const told = [], trace = createTrace({ on: false, tell: (...it) => told.push(it) });
  trace.step('race', { round: 1 });
  assert.deepEqual(told, [['race', { round: 1 }]]);
  assert.doesNotThrow(() => createTrace({ on: false, tell: null }).step('race'));
});
