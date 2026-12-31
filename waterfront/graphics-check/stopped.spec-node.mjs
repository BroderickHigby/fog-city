// The graphics stop in the middle of a game: what the window says, and what "Try again" does (issue 913).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HANDHELD_DATA_PX, HANDHELD_TEXTURE_PX, pictureSides } from '../device-profile.mjs';
import { graphicsStopped, noteStopped, quitAndOpen, stoppedHere } from './stopped.mjs';

const LIGHTER = 'The graphics stopped. Press Try again to start with lighter graphics.';
const AGAIN = 'The graphics stopped again. Quit the browser and open it again.';
const PLAIN = 'The graphics stopped. Press Try again to restart the game.';

test('a computer starts lighter, a lighter start says what else helps, a phone and a page that nobody sees go on as before', () => {
  const said = (quality, hidden = false) => { const { lighter, message } = graphicsStopped(quality, { ended: true, hidden }); return [lighter, message]; };
  for (const level of ['high', 'medium', 'low']) assert.deepEqual(said({ level, handheld: false, lighter: false }), [true, LIGHTER], level);
  for (const handheld of [false, true]) assert.deepEqual(said({ level: 'low', handheld, lighter: true }), [true, AGAIN]);
  assert.deepEqual(said({ level: 'low', handheld: true, lighter: false }), [false, PLAIN]);
  for (const lighter of [true, false]) assert.deepEqual(said({ level: 'low', handheld: false, lighter }, true), [false, PLAIN], 'nobody saw it');
});

test('inside the apps there is no browser to quit', () => {
  assert.equal(quitAndOpen(false), 'Quit the browser and open it again.');
  assert.equal(quitAndOpen(true), 'Quit the game and open it again.');
  assert.equal(quitAndOpen(), quitAndOpen(false), 'a page that is no app');
});

test('graphics that may come back by themselves: the game says so first', () => {
  const said = (quality) => { const { lighter, message } = graphicsStopped(quality, { ended: false, hidden: false }); return [lighter, message]; };
  assert.deepEqual(said({ level: 'medium' }), [true, 'The graphics paused. The game goes on by itself in a moment, or press Try again to start with lighter graphics.']);
  assert.deepEqual(said({ level: 'low', handheld: true }), [false, 'The graphics paused. The game goes on by itself in a moment, or press Try again to restart it.']);
  assert.deepEqual(said({ level: 'low', lighter: true }), [true, 'The graphics paused. The game goes on by itself in a moment, or press Try again to restart it.'], 'the button keeps it lighter');
});

test('main.js gives the button to the lighter start, and takes it back when the game goes on by itself', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  const from = main.indexOf('let graphicsPaused = false;'), to = main.indexOf('setGltfRenderer(renderer);', from);
  assert.ok(from > 0 && to > from);
  const run = new Function('scope', `let needsReload = false; const { $, nobodySees, reportGraphicsStopped, renderer, runRecord, airPerf, pageQuality, startLighter, graphicsStopped, whenAsked, showRecovery, recovery, noteStopped } = scope, rendererName = 'Apple GPU'; ${main.slice(from, to)}`);
  const plain = () => {}, startLighter = () => {};
  function page({ ended, hidden = false, pageQuality = { level: 'medium' } }) {
    const canvas = new EventTarget(), button = { onclick: plain }, said = [], reports = [], notes = [];
    const recovery = { open: false, close() { this.open = false; } };
    run({ $: (id) => (id === 'retry-game' ? button : null), nobodySees: () => hidden, reportGraphicsStopped: (message, gpu) => { assert.equal(gpu, 'Apple GPU'); reports.push(message); }, renderer: { domElement: canvas }, runRecord: { note() {} }, airPerf: { shapesLost: () => ended }, pageQuality, startLighter, graphicsStopped,
      whenAsked: (say) => say(), showRecovery: (message) => { said.push(message); recovery.open = true; }, recovery, noteStopped: (yes) => { notes.push(yes); } });
    const send = (type) => canvas.dispatchEvent(new Event(type, { cancelable: true }));
    return { button, said, reports, notes, recovery, stop: () => send('webglcontextlost'), back: () => send('webglcontextrestored') };
  }
  const over = page({ ended: true });
  over.stop(); over.back(); over.stop();
  assert.deepEqual([over.said, over.reports, over.button.onclick, over.recovery.open], [[LIGHTER], [LIGHTER], startLighter, true], 'one report a page');
  const pause = page({ ended: false });
  pause.stop();
  assert.deepEqual([pause.said.length, pause.reports.length, pause.button.onclick], [1, 0, startLighter], 'graphics that may come back are no report');
  pause.back();
  assert.deepEqual([pause.button.onclick, pause.recovery.open], [plain, false]);
  assert.deepEqual([over.notes[0], pause.notes], [true, [true, false]], 'the next page of this tab knows of a stop, and of none that is over');
  for (const [still, reports] of [[page({ ended: true, hidden: true }), []], [page({ ended: true, pageQuality: { level: 'low', handheld: true } }), [PLAIN]]]) {
    still.stop();
    assert.deepEqual([still.said, still.reports, still.button.onclick], [[PLAIN], reports, plain]);
  }
  const twice = page({ ended: true, pageQuality: { level: 'low', lighter: true } });
  twice.stop();
  assert.deepEqual([twice.said, twice.reports, twice.button.onclick], [[AGAIN], [AGAIN], startLighter]);
});

test('a tab knows that its graphics stopped until some have worked again, for ten minutes at most', (t) => {
  const kept = new Map(), storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: (key) => { kept.delete(key); } };
  const own = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  try {
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    assert.equal(stoppedHere(), false);
    noteStopped(true); assert.equal(stoppedHere(), true);
    noteStopped(false); assert.deepEqual([stoppedHere(), kept.size], [false, 0]);
    // (a browser brings its tabs back with what they kept: on another day the graphics may be turned off)
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    noteStopped(true);
    now += 9 * 60000; assert.equal(stoppedHere(), true);
    now += 2 * 60000; assert.equal(stoppedHere(), false);
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new Error('refused'); } });
    noteStopped(true); assert.equal(stoppedHere(), false, 'a browser that keeps nothing');
  } finally { if (own) Object.defineProperty(globalThis, 'sessionStorage', own); else delete globalThis.sessionStorage; }
});

test('the ten minutes begin when the page goes: somebody may press Try again an hour after the stop', async (t) => {
  const kept = new Map(), its = ['sessionStorage', 'addEventListener'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  let leaves = null, now = Date.now();
  t.mock.method(Date, 'now', () => now);
  try {
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: (key) => { kept.delete(key); } } });
    Object.defineProperty(globalThis, 'addEventListener', { configurable: true, value: (type, run) => { if (type === 'pagehide') leaves = run; } });
    const page = await import('./stopped.mjs?another-page');
    page.noteStopped(true);
    now += 3600000; leaves(); now += 1000;
    assert.equal(page.stoppedHere(), true);
    page.noteStopped(false); leaves();
    assert.equal(page.stoppedHere(), false, 'a page whose graphics work leaves no mark');
    // (a page that got no graphics to see them stop leaves the mark and its time as they are)
    for (const [minutes, still] of [[5, true], [20, false]]) {
      kept.set('fogcity.graphics.stopped', String(now - minutes * 60000)); leaves();
      assert.equal(page.stoppedHere(), still, `${minutes} minutes`);
    }
  } finally { for (const [name, own] of its) if (own) Object.defineProperty(globalThis, name, own); else delete globalThis[name]; }
});

test('a small graphics chip gets no picture over the room of 1,024 x 1,024 pixels: at Medium and at a High that came by itself; a lighter start none over 1,024 a side (issue 939)', () => {
  const at = (quality, search = '') => pictureSides({ handheld: false, lighter: false, raised: false, ...quality }, new URLSearchParams(search));
  const whole = { capPx: 0, dataPx: 0 }, small = { capPx: 1024, dataPx: 512, byRoom: true, wholeNumbers: true, thrifty: false }, phone = { capPx: HANDHELD_TEXTURE_PX, dataPx: HANDHELD_DATA_PX };
  assert.deepEqual([at({ level: 'medium' }), at({ level: 'high', raised: true })], [small, small]);
  assert.deepEqual(at({ level: 'low', lighter: true }), { capPx: 1024, dataPx: 512, wholeNumbers: true }, 'after a stop: as light as before, but a map that a shader reads as numbers is whole');
  assert.deepEqual([at({ level: 'low' }), at({ level: 'high' })], [whole, whole], 'as the files are');
  assert.deepEqual(at({ level: 'low', handheld: true }), phone, 'a phone as before');
  assert.deepEqual([at({ level: 'high' }, 'texMax=1024'), at({ level: 'medium' }, 'texMax=2048')], [{ capPx: 1024, dataPx: 512, wholeNumbers: true }, { capPx: 2048, dataPx: 1024, wholeNumbers: true }], 'for measurements');
  assert.deepEqual([at({ level: 'medium' }, 'texMax=0'), at({ level: 'low', handheld: true }, 'texMax=0')], [whole, phone], 'texMax=0: as the files are, but never on a phone');
  const governor = readFileSync(new URL('../air-perf/governor.js', import.meta.url), 'utf8'), gate = governor.slice(governor.indexOf('= installTextureGate({'));
  assert.ok(gate.slice(0, gate.indexOf('});')).includes('...pictureSides(pageQuality, params)'), 'the texture gate gets these sides');
});
