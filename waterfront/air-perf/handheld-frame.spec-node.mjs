// The frame-rate watch on a phone: the finer picture goes when it costs frames, and stays when it does not.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
Object.assign(globalThis, {
  window: globalThis,
  location: { search: '?shaderGate=0&texGate=0&geomFree=0&shadowProxy=0&hiddenSkip=0', pathname: '/', hash: '' },
  history: { state: null, replaceState(state) { this.state = state; } },
  localStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) },
  document: { hidden: false, body: { classList: { contains: (name) => name === 'city-ready' || name === 'city-shown' } }, addEventListener() {}, createElement: () => ({ getContext: () => null }), createElementNS: () => ({}) },
  devicePixelRatio: 3, innerWidth: 874, innerHeight: 402, MessageChannel: undefined, // (deliveries.js would keep the test open)
});
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) Mobile/15E148', maxTouchPoints: 5, hardwareConcurrency: 6 } });
const frames = [];
globalThis.requestAnimationFrame = (callback) => frames.push(callback);
const { installAirPerf, letSleep } = await import('./governor.js');
const { phase } = await import('./ready.js');
const { sizeHandheld } = await import('./handheld-frame.js');
const { lookPixels } = await import('../../src/render/pass-cull.ts');
const { pageQuality } = await import('../load-time/quality.js');

/** Play for some seconds on a phone whose frames take frameMs(pixel ratio). */
function play(seconds, frameMs) {
  frames.length = 0;
  const size = { x: 0, y: 0, ratio: 1 };
  const renderer = {
    getPixelRatio: () => size.ratio,
    getSize: (to) => to.set(size.x, size.y),
    setDrawingBufferSize(x, y, ratio) { Object.assign(size, { x, y, ratio }); },
    getContext: () => ({}),
  };
  const watch = installAirPerf({ renderer, look: { settings: { msaa: 0, ao: {} }, setLevel() {} } });
  sizeHandheld(renderer, 874, 402, watch.mostRatio);
  const first = size.ratio;
  for (let t = 0; t < seconds * 1000; t += frameMs(size.ratio)) for (const callback of frames.splice(0)) callback(t);
  return { first, last: size.ratio, steps: watch.steps, most: watch.mostRatio };
}

test('this page is a phone at Low that nobody asked for', () => assert.deepEqual({ ...pageQuality }, { level: 'low', source: 'auto', cinema: false, handheld: true }));

test('a fast phone keeps two pixels for one, with the objects of one', () => {
  assert.deepEqual(play(60, () => 16.7), { first: 2, last: 2, steps: [], most: undefined });
  assert.equal(lookPixels.perPixel, 2);
});

test('a phone whose graphics chip is the limit goes to 1.4, and to 1 when that is not enough', () => {
  assert.deepEqual(play(90, (ratio) => (ratio > 1.4 ? 33.3 : 16.7)), { first: 2, last: 1.4, steps: ['pixel-ratio'], most: 1.4 });
  assert.equal(lookPixels.perPixel, 1.4);
  assert.deepEqual(play(90, (ratio) => (ratio > 1.4 ? 50 : ratio > 1 ? 33.3 : 25)).steps.slice(0, 2), ['pixel-ratio', 'pixel-ratio']);
});

test('a step that does not make frames shorter is taken back (Low Power Mode: 30 frames a second whatever it draws)', () => {
  assert.deepEqual(play(90, () => 33.3), { first: 2, last: 2, steps: ['pixel-ratio', 'pixel-ratio-back'], most: 2 });
});

test('shapes that wait are packed for 4 ms of a frame at most, also where frames are long, and not while the game waits for the city', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // (the packer's own code does not come here)
  const { stretch, settling } = phase, asked = [];
  try {
    frames.length = 0;
    letSleep([{ it: { sleepy: () => true, sleep(ms, seen) { asked.push([ms, seen]); return ms; }, sleepWith() {} }, check: false }]);
    for (const [slower, waits] of [[1, false], [3, false], [1, true]]) { Object.assign(phase, { stretch: slower, settling: waits }); for (const callback of frames.splice(0)) callback(0); }
    assert.deepEqual(asked, [[4, true], [4, true], [0, false]]);
  } finally { Object.assign(phase, { stretch, settling }); frames.length = 0; }
});

test('shapes and pictures take turns: a frame has the first step of one of them, however long it is', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { stretch, settling, room } = phase, took = [], free = [4, 4, 0, 4, 4, 4, 4];
  const kind = (name, turns) => ({ it: { sleepy: () => turns > 0, sleep(ms) { if (!(ms > 0) || turns-- <= 0) return 0; took.at(-1).push(name); return 3.9; }, sleepWith() {} }, check: false });
  try {
    frames.length = 0;
    Object.assign(phase, { stretch: 1, settling: false, room: () => free[took.length - 1] });
    letSleep([kind('shapes', 4), kind('pictures', 2)]);
    for (let i = 0; i < free.length; i++) { took.push([]); for (const callback of frames.splice(0)) callback(0); }
    assert.deepEqual(took, [['shapes'], ['pictures'], [], ['shapes'], ['pictures'], ['shapes'], ['shapes']]);
  } finally { Object.assign(phase, { stretch, settling, room }); frames.length = 0; }
});
