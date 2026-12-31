// The graphics stop in the middle of a game: what the window says, and what "Try again" does (issue 913).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HANDHELD_DATA_PX, HANDHELD_TEXTURE_PX, pictureSides } from '../device-profile.mjs';
import { graphicsStopped } from './stopped.mjs';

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
  const run = new Function('scope', `let needsReload = false; const { $, nobodySees, reportGraphicsStopped, renderer, runRecord, airPerf, pageQuality, startLighter, graphicsStopped, whenAsked, showRecovery, recovery } = scope, rendererName = 'Apple GPU'; ${main.slice(from, to)}`);
  const plain = () => {}, startLighter = () => {};
  function page({ ended, hidden = false, pageQuality = { level: 'medium' } }) {
    const canvas = new EventTarget(), button = { onclick: plain }, said = [], reports = [];
    const recovery = { open: false, close() { this.open = false; } };
    run({ $: (id) => (id === 'retry-game' ? button : null), nobodySees: () => hidden, reportGraphicsStopped: (message, gpu) => { assert.equal(gpu, 'Apple GPU'); reports.push(message); }, renderer: { domElement: canvas }, runRecord: { note() {} }, airPerf: { shapesLost: () => ended }, pageQuality, startLighter, graphicsStopped,
      whenAsked: (say) => say(), showRecovery: (message) => { said.push(message); recovery.open = true; }, recovery });
    const send = (type) => canvas.dispatchEvent(new Event(type, { cancelable: true }));
    return { button, said, reports, recovery, stop: () => send('webglcontextlost'), back: () => send('webglcontextrestored') };
  }
  const over = page({ ended: true });
  over.stop(); over.back(); over.stop();
  assert.deepEqual([over.said, over.reports, over.button.onclick, over.recovery.open], [[LIGHTER], [LIGHTER], startLighter, true], 'one report a page');
  const pause = page({ ended: false });
  pause.stop();
  assert.deepEqual([pause.said.length, pause.reports.length, pause.button.onclick], [1, 0, startLighter], 'graphics that may come back are no report');
  pause.back();
  assert.deepEqual([pause.button.onclick, pause.recovery.open], [plain, false]);
  for (const [still, reports] of [[page({ ended: true, hidden: true }), []], [page({ ended: true, pageQuality: { level: 'low', handheld: true } }), [PLAIN]]]) {
    still.stop();
    assert.deepEqual([still.said, still.reports, still.button.onclick], [[PLAIN], reports, plain]);
  }
  const twice = page({ ended: true, pageQuality: { level: 'low', lighter: true } });
  twice.stop();
  assert.deepEqual([twice.said, twice.reports, twice.button.onclick], [[AGAIN], [AGAIN], startLighter]);
});

test('a lighter start opens no picture over 1,024 pixels a side, any other computer opens them as they are', () => {
  const at = (quality, search = '') => { const { capPx, dataPx } = pictureSides(quality, new URLSearchParams(search)); return [capPx, dataPx]; };
  assert.deepEqual(at({ level: 'low', lighter: true }), [1024, 512]);
  for (const level of ['low', 'medium', 'high']) assert.deepEqual(at({ level, handheld: false, lighter: false }), [0, 0], level);
  assert.deepEqual(at({ level: 'low', handheld: true, lighter: false }), [HANDHELD_TEXTURE_PX, HANDHELD_DATA_PX]);
  assert.deepEqual(at({ level: 'medium' }, 'texMax=1024'), [1024, 512], 'for measurements');
  const governor = readFileSync(new URL('../air-perf/governor.js', import.meta.url), 'utf8'), gate = governor.slice(governor.indexOf('= installTextureGate({'));
  assert.ok(gate.slice(0, gate.indexOf('});')).includes('...pictureSides(pageQuality, params)'), 'the texture gate gets these sides');
});
