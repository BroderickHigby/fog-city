import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterDownloads } from './after-downloads.mjs';

const flush = () => new Promise((resolve) => setImmediate(resolve));
const base = 'https://fogcity.test/play/';

/** A stand-in for PerformanceObserver: `emit(...urls)` reports finished downloads. */
function fakeObserver(t) {
  const made = [];
  class Observer {
    constructor(callback) { this.callback = callback; this.options = null; this.disconnected = false; made.push(this); }
    observe(options) { this.options = options; }
    disconnect() { this.disconnected = true; }
    emit(...names) { this.callback({ getEntries: () => names.map((name) => ({ name, entryType: 'resource' })) }); }
  }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'PerformanceObserver');
  Object.defineProperty(globalThis, 'PerformanceObserver', { value: Observer, configurable: true, writable: true });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'PerformanceObserver', before);
    else delete globalThis.PerformanceObserver;
  });
  return made;
}

/** The promise's state after the pending callbacks ran: 'open' or 'waiting'. */
async function state(promise) {
  let open = false;
  promise.then(() => { open = true; });
  await flush();
  return open ? 'open' : 'waiting';
}

test('opens once every file is downloaded, in any order and over several reports', async (t) => {
  const made = fakeObserver(t);
  const gate = afterDownloads(['./assets/cab-grid-1.glb', '/play/assets/sky.hdr', null], { base, settled: new Promise(() => {}) });
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].options, { type: 'resource', buffered: true });
  made[0].emit(base + 'assets/sky.hdr', base + 'assets/other.glb');
  assert.equal(await state(gate), 'waiting');
  made[0].emit(base + 'assets/cab-grid-1.glb');
  assert.equal(await state(gate), 'open');
  assert.equal(made[0].disconnected, true);
});

test('opens when the loads that read the files settle, worked or failed', async (t) => {
  const made = fakeObserver(t);
  let fail;
  const gate = afterDownloads(['./assets/cab.glb'], { base, settled: new Promise((resolve, reject) => { fail = reject; }) });
  assert.equal(await state(gate), 'waiting');
  fail(Error('no taxi'));
  assert.equal(await state(gate), 'open');
  assert.equal(made[0].disconnected, true);
});

test('opens after the time limit when nothing reports', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const made = fakeObserver(t);
  const gate = afterDownloads(['./assets/cab.glb'], { base, limitMs: 5000, settled: new Promise(() => {}) });
  t.mock.timers.tick(4999);
  assert.equal(await state(gate), 'waiting');
  t.mock.timers.tick(1);
  assert.equal(await state(gate), 'open');
  assert.equal(made[0].disconnected, true);
});

test('without files to watch, or without PerformanceObserver, it waits for the loads', async (t) => {
  const made = fakeObserver(t);
  let settle;
  const none = afterDownloads([null, ''], { base, settled: new Promise((resolve) => { settle = resolve; }) });
  assert.equal(made.length, 0);
  assert.equal(await state(none), 'waiting');
  settle();
  assert.equal(await state(none), 'open');

  delete globalThis.PerformanceObserver;
  let settleToo;
  const bare = afterDownloads(['./assets/cab.glb'], { base, settled: new Promise((resolve) => { settleToo = resolve; }) });
  assert.equal(await state(bare), 'waiting');
  settleToo();
  assert.equal(await state(bare), 'open');
});

test('an observer that refuses the resource type leaves it to the loads', async (t) => {
  const made = fakeObserver(t);
  globalThis.PerformanceObserver.prototype.observe = () => { throw new TypeError('resource timing is off'); };
  let settle;
  const gate = afterDownloads(['./assets/cab.glb'], { base, settled: new Promise((resolve) => { settle = resolve; }) });
  assert.equal(made.length, 1);
  assert.equal(await state(gate), 'waiting');
  settle();
  assert.equal(await state(gate), 'open');
});
