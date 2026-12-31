import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebGLRenderer } from 'three';
import { chip, of, state } from '../air-perf/ready-made.test-chip.mjs';
import { CONTEXT_LADDER } from '../graphics-check/check.mjs';
import { packTexts } from './program-list.mjs';
import { ANSWERED, LOOKING, asThree, createEarly, createMenuPace, joinsTexts, madeAhead } from './early-programs.mjs';

const HIGH = { level: 'high', cinema: false, handheld: false }, LOW = { ...HIGH, level: 'low' };
const listOf = (...names) => ({ ...packTexts(['v', ...names]), states: [state()], programs: names.map((n, i) => [0, i + 1, 'position', 0]), photo: names.length });
/** A first page: its canvases (the first one is for the graphics check only), its clock in the test's hand. */
function page({ list = listOf('a', 'b', 'c', 'd', 'e'), atLow = () => null, quality = HIGH, params = new URLSearchParams(), step = 0, manualShadows = false } = {}) {
  const stage = chip(), made = [], turns = [], doc = { hidden: false };
  let lost = false, asked = false, answered = false, t = 0, frames = [];
  const pace = createMenuPace();
  const own = { isContextLost: () => lost, getExtension: (name) => (name === 'WEBGL_lose_context' ? { loseContext() { lost = true; } } : stage.gl.getExtension(name)) };
  const gl = new Proxy(stage.gl, { get: (o, name) => own[name] ?? o[name] }), tab = new EventTarget();
  const makeCanvas = () => { const canvas = { style: {}, asked: null, getContext(kind, how) { canvas.asked = [kind, how]; return gl; } }; made.push(canvas); return canvas; };
  const early = createEarly();
  const found = [], find = (...asked) => { found.push(asked[2]); return { ok: true, attributes: CONTEXT_LADDER[step], step, manualShadows }; };
  const begin = () => early.begin({ list, atLow, quality, params, doc, page: tab, makeCanvas, find, pace, asked: () => asked, answered: () => answered, frame: (run) => { frames.push(run); }, later: (run, ms) => { turns.push([run, ms]); }, now: () => t });
  return { ...stage, gl, made, found, turns, doc, tab, early, begin, lose() { lost = true; }, press() { asked = true; }, waitsForPictures: () => frames.length, answer() { asked = answered = true; }, picture(after) { t += after; const due = frames; frames = []; for (const run of due) run(t); }, next(after = 8) { t += after; const [run, ms] = turns.shift() ?? assert.fail('nobody comes by any more'); run(); return ms; } };
}

test('the first page begins with the programs of its start, a few at a time, so that its own pictures come in between', async () => {
  // (a few: what keeps the graphics process at work for LOOKING.ahead ms. A lit surface with a pixel text of its own takes it 28 ms, a plain one 7)
  for (const [kind, ms] of [[' RE_IndirectSpecular', 28], ['', 7]]) {
    const names = Array.from({ length: 40 }, (_, i) => `p${i}${kind}`), p = page({ list: listOf(...names) }), drawn = () => of(p.log, 'draw').length, most = Math.ceil(LOOKING.ahead / ms);
    assert.equal(await p.begin(), true);
    assert.deepEqual(of(p.log, 'link'), names.slice(0, LOOKING.most));
    p.link(...names); p.done();
    for (let i = 0; i < 100 && p.turns.length; i++) {
      const before = drawn();
      p.next(70);
      assert.ok(drawn() - before <= most, `${drawn() - before} in one go, ${most} at most`);
      p.done();
    }
    assert.deepEqual(of(p.log, 'draw'), names, 'all of them in the end, in their order');
    assert.equal(p.turns.length, 0, 'and then nobody comes by any more');
    assert.deepEqual(p.problems, []);
  }
});

test('when the press is answered on the screen more goes out at once: nobody looks at the first page any more', async () => {
  const names = Array.from({ length: 80 }, (_, i) => `p${i}`), p = page({ list: listOf(...names) });
  await p.begin();
  p.answer(); p.next();
  assert.equal(of(p.log, 'link').length, ANSWERED.most);
  p.link(...names); p.done(); p.next(); p.done(); p.next();
  assert.ok(of(p.log, 'draw').length > 6);
});

test('the menu comes first: its own pictures say how many programs go out at once', async () => {
  const names = Array.from({ length: 400 }, (_, i) => `p${i}`), p = page({ list: listOf(...names) }), out = () => of(p.log, 'link').length;
  await p.begin();
  assert.equal(out(), LOOKING.most);
  for (let i = 0; i < 20; i++) p.picture(17);
  p.next(0);
  assert.equal(out(), 24, 'a quick computer has 24 of them on their way a moment later');
  p.link(...names.slice(0, 24)); p.done();
  p.picture(17); p.picture(400); p.next(0);
  assert.equal(out(), 24 + 12, 'a picture that comes late: half as many');
  for (let i = 0; i < 8; i++) p.picture(400);
  p.link(...names.slice(0, 36)); p.done(); p.next(0);
  assert.equal(out(), 36 + 1, 'and one at a time where all of them are late');
  p.answer(); p.picture(17); p.picture(17);
  assert.equal(p.waitsForPictures(), 0, 'nobody counts them any more once the loading photo stands');
});

test('between a press and its answer nothing goes out: the loading photo is drawn first', async () => {
  const names = Array.from({ length: 80 }, (_, i) => `p${i}`), p = page({ list: listOf(...names) }), out = () => of(p.log, 'link').length;
  await p.begin();
  const before = out();
  p.link(...names.slice(0, before)); p.done(); p.press(); p.next(); p.next();
  assert.deepEqual([out(), of(p.log, 'draw').length], [before, 0]);
  p.answer(); p.next();
  assert.equal(out(), before + ANSWERED.most);
});

test('nothing goes out while the page is in the background', async () => {
  const names = Array.from({ length: 40 }, (_, i) => `p${i}`), p = page({ list: listOf(...names) });
  await p.begin();
  p.doc.hidden = true; p.link(...names); p.done();
  p.next(); p.next();
  assert.deepEqual([of(p.log, 'draw').length, of(p.log, 'link').length], [0, LOOKING.most]);
  p.doc.hidden = false; p.next();
  assert.ok(of(p.log, 'link').length > LOOKING.most);
});

test('the game goes on with the canvas and the programs, and the first page does nothing more', async () => {
  const p = page();
  await p.begin();
  const early = p.early.take();
  assert.equal(early.canvas, p.made.at(-1));
  assert.equal(early.graphics.attributes, CONTEXT_LADDER[0]);
  assert.equal(early.stats.listed, 5);
  const sent = p.log.length;
  p.link('a', 'b'); p.done(); p.next();
  assert.equal(p.log.length, sent);
  assert.equal(p.turns.length, 0);
  p.done(); early.maker.step({ ahead: 60 });
  assert.deepEqual(of(p.log, 'draw'), ['a', 'b']);
  assert.equal(p.early.take(), null, 'once');
});

test('the canvas is opened as three.js opens it with these settings, and has what the texts name', async () => {
  for (const attributes of CONTEXT_LADDER) {
    let asked = null;
    const canvas = { addEventListener() {}, removeEventListener() {}, getContext(kind, how) { asked ??= [kind, how]; return null; } }, { error } = console;
    console.error = () => {};
    try { new WebGLRenderer({ ...attributes, canvas }); } catch { /* (it got no context) */ } finally { console.error = error; }
    assert.deepEqual(['webgl2', asThree(attributes)], asked);
  }
  const p = page();
  await p.begin();
  assert.deepEqual(p.made.at(-1).asked, ['webgl2', asThree(CONTEXT_LADDER[0])]);
  assert.equal(p.made.at(-1).style.display, 'block');
});

test('the chip is as new when the game gets it', async () => {
  // (but for the little pictures of the early draws: they stay, at places that three.js never uses)
  const p = page(), states = () => JSON.stringify([{ ...p.state, textures: Object.entries(p.state.textures).filter(([place, texture]) => texture && parseInt(place) < 0x84c0 + 17) }, [...p.state.on]]);
  p.state.on.delete('SCISSOR_TEST'); p.state.blends = ['ONE', 'ZERO', 'ONE', 'ZERO']; p.state.how = ['FUNC_ADD', 'FUNC_ADD'];
  const fresh = states();
  await p.begin();
  p.link('a', 'b', 'c', 'd', 'e');
  while (p.turns.length) { p.done(); p.next(); }
  assert.equal(of(p.log, 'draw').length, 5);
  assert.equal(states(), fresh);
});

test('a press before the list is here: the game makes its programs itself, and the first page begins nothing', async () => {
  let come;
  const p = page({ list: new Promise((go) => { come = go; }) }), begun = p.begin();
  assert.equal(p.early.take(), null);
  come(listOf('a'));
  assert.equal(await begun, false);
  assert.deepEqual([p.log, p.made.length], [[], 0]);
});

test('a canvas that has lost its graphics is not handed over', async () => {
  const p = page();
  await p.begin();
  p.lose(); p.next();
  assert.equal(p.turns.length, 0);
  assert.equal(p.early.take(), null);
});

test('who goes on to another page leaves no canvas and no programs behind in this one', async () => {
  const p = page();
  await p.begin();
  assert.equal(typeof globalThis.__fcMaking, 'function', 'the loading bar can ask');
  p.tab.dispatchEvent(new Event('pagehide'));
  assert.equal(p.gl.isContextLost(), true, 'the browser has its canvas back');
  assert.equal(globalThis.__fcMaking, undefined);
  p.next();
  assert.equal(p.turns.length, 0, 'nobody works on');
  assert.equal(p.early.take(), null, 'back on this page the game makes its own');
  // (in the game the canvas is the game\'s)
  const played = page();
  await played.begin();
  assert.ok(played.early.take());
  played.tab.dispatchEvent(new Event('pagehide'));
  assert.equal(played.gl.isContextLost(), false);
});

test('a canvas for another picture level is not the game\'s: another tab may have changed the level since', async () => {
  const p = page();
  await p.begin();
  assert.equal(p.early.take({ ...HIGH, level: 'medium' }), null);
  assert.equal(p.gl.isContextLost(), true);
  const same = page({ quality: { ...HIGH, level: 'medium' } });
  await same.begin();
  assert.ok(same.early.take({ ...HIGH, level: 'medium' }));
});

test('nothing begins where the start makes its programs in another way', async () => {
  for (const how of [{ list: null }, { quality: LOW }, { quality: { ...HIGH, cinema: true } }, { quality: { ...HIGH, handheld: true } }, { quality: { ...LOW, handheld: true }, atLow: () => listOf('l') }, { params: new URLSearchParams('programList=0') }, { step: 1 }, { manualShadows: true }]) {
    const p = page(how);
    assert.equal(await p.begin(), false, JSON.stringify(how));
    assert.deepEqual([p.log, p.early.take()], [[], null]);
  }
  assert.deepEqual([madeAhead(HIGH), madeAhead({ ...HIGH, level: 'medium' })], [true, true]);
});

test('the lowest picture level has a list of its own, for a canvas as the game asks for it there', async () => {
  let asked = 0;
  const p = page({ quality: LOW, list: listOf('high'), atLow: () => { asked++; return Promise.resolve(listOf('l1', 'l2')); } });
  assert.equal(await p.begin(), true);
  assert.deepEqual([of(p.log, 'link'), asked], [['l1', 'l2'], 1]);
  assert.equal(p.made.at(-1).asked[1].antialias, false, 'main.js: no antialias at Low');
  assert.deepEqual(p.found, [{ shadows: false }], 'and nobody tries out how the chip draws shadows');
  assert.ok(p.early.take(LOW));
  // (every other level asks for the usual list alone)
  const high = page({ atLow: () => assert.fail('asked for the list of Low') });
  await high.begin();
  assert.deepEqual([high.made.at(-1).asked[1].antialias, high.found], [true, [{ shadows: true }]]);
});

test('joined pixel texts are for Chrome on an Apple chip, where they were measured; a test may say otherwise', () => {
  const gl = (name) => ({ getExtension: () => (name === null ? null : { UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => name });
  const joins = (name, address = '') => joinsTexts(gl(name), new URLSearchParams(address), true);
  for (const name of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)']) assert.equal(joins(name), true, name);
  for (const name of ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel Inc., ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics, Unspecified Version)', 'Apple M1, or similar', 'Adreno (TM) 740', '', null]) assert.equal(joins(name), false, String(name));
  assert.equal(joins('Adreno (TM) 740', '?gpu=Apple M5 Max'), true);
  assert.equal(joins('Adreno (TM) 740', '?joinedPrograms=1'), true);
  assert.equal(joins('ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)', '?joinedPrograms=0'), false);
  // (until a Mac has drawn them nobody gets them but a test that asks for them)
  const APPLE = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)';
  assert.deepEqual(['', '?gpu=Apple M5 Max', '?joinedPrograms=1'].map((address) => joinsTexts(gl(APPLE), new URLSearchParams(address))), [false, false, true]);
});
