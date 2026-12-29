import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AddEquation, AdditiveBlending, Color, CustomBlending, NoBlending, NormalBlending, OneFactor, SubtractEquation, ZeroFactor } from 'three';
import { WebGLState } from 'three/src/renderers/webgl/WebGLState.js';
import { packTexts } from '../load-time/program-list.mjs';
import { createReadyMade, ENOUGH, openReadyMade, threeAgain } from './ready-made.mjs';

const SAMPLER = 0x8b5e, SHADOW = 0x8b62, DONE = 0x91b1;
/** A chip that keeps its state, says what it was asked, and links and draws when the test says so. */
function chip() {
  let next = 0, busy = false;
  const thing = (kind) => ({ kind, id: ++next }), names = {}, log = [], linked = new Set(), signs = new Set(), problems = [];
  const state = { program: null, layout: null, array: null, draws: null, reads: null, box: null, unit: 0x84c0, mask: [true, true, true, true], blends: [1, 0, 1, 0], how: [1, 1], on: new Set(['SCISSOR_TEST']), textures: {} };
  const said = {
    CURRENT_PROGRAM: () => state.program, VERTEX_ARRAY_BINDING: () => state.layout, ARRAY_BUFFER_BINDING: () => state.array, DRAW_FRAMEBUFFER_BINDING: () => state.draws, READ_FRAMEBUFFER_BINDING: () => state.reads,
    RENDERBUFFER_BINDING: () => state.box, ACTIVE_TEXTURE: () => state.unit, TEXTURE_BINDING_2D: () => state.textures[`${state.unit} TEXTURE_2D`] ?? null,
  }; // (what the browser knows by itself: all else would be a question to the graphics process)
  // (a question to the graphics process waits for the draws before it: the page would stand still)
  const question = (what) => { if (busy) problems.push(`${what} asked while the last draws are made`); };
  const own = {
    TEXTURE0: 0x84c0, COLOR_ATTACHMENT0: 0x8ce0,
    createProgram: () => ({ ...thing('program'), shaders: [], first: null }), createShader: (kind) => ({ ...thing('shader'), type: kind, text: null }),
    shaderSource: (s, text) => { s.text = text; }, compileShader() {}, attachShader: (p, s) => { p.shaders.push(s); },
    bindAttribLocation: (p, place, name) => { p.first = name; }, linkProgram: (p) => { log.push(['link', p.shaders[1].text]); },
    getProgramParameter(p, what) { if (what === DONE) return linked.has(p.shaders[1].text); if (!p.known) question('a program'); p.known = true; return what === 'LINK_STATUS' ? true : what === 'ACTIVE_UNIFORMS' ? 3 : 0; },
    getActiveUniform: (p, i) => [{ name: 'map', type: SAMPLER, size: 1 }, { name: 'color', type: 0x8b51, size: 1 }, { name: 'shade[0]', type: SHADOW, size: 2 }][i],
    getUniformLocation: (p, name) => name, useProgram: (p) => { state.program = p; }, uniform1iv: (place, units) => { state.program[place] = units; },
    activeTexture: (unit) => { state.unit = unit; }, createTexture: () => thing('texture'), bindTexture: (target, t) => { state.textures[`${state.unit} ${target}`] = t; }, texImage2D() {}, texImage3D() {}, texParameteri() {},
    createFramebuffer: () => ({ ...thing('frame'), at: {} }), bindFramebuffer(target, f) { if (target !== 'READ_FRAMEBUFFER') state.draws = f; if (target !== 'DRAW_FRAMEBUFFER') state.reads = f; },
    createRenderbuffer: () => thing('box'), bindRenderbuffer: (target, b) => { state.box = b; }, renderbufferStorageMultisample(target, samples, format) { state.box.is = [format, samples]; },
    framebufferRenderbuffer: (target, place, what, b) => { state.draws.at[place] = b.is; }, drawBuffers: (list) => { state.draws.colors = list; }, checkFramebufferStatus: () => { question('a picture'); const { 0x8d00: depth, 0x8d20: stencil } = state.draws.at; return depth && stencil && depth !== stencil ? 'FRAMEBUFFER_UNSUPPORTED' : 'FRAMEBUFFER_COMPLETE'; }, deleteFramebuffer() {},
    enable: (what) => { state.on.add(what); }, disable: (what) => { state.on.delete(what); }, isEnabled: (what) => state.on.has(what),
    blendFuncSeparate: (...a) => { state.blends = a; }, blendEquationSeparate: (...a) => { state.how = a; }, colorMask: (...a) => { state.mask = a; },
    createVertexArray: () => ({ ...thing('layout'), rows: [] }), bindVertexArray: (l) => { state.layout = l; }, deleteVertexArray: (l) => { l.gone = true; },
    getAttribLocation: (p, name) => ({ position: 0, normal: 1 })[name] ?? -1, enableVertexAttribArray: (i) => { state.layout.rows.push(i); }, vertexAttribPointer() {}, vertexAttribIPointer() {}, vertexAttribDivisor() {},
    drawArraysInstanced(kind) {
      busy = true;
      log.push(['draw', state.program.shaders[1].text, { kind, at: state.draws.at, colors: state.draws.colors, blend: state.on.has('BLEND') ? [...state.blends, ...state.how] : null, mask: state.mask, cut: state.on.has('SCISSOR_TEST'), rows: state.layout.rows, reads: [state.program.map, state.program['shade[0]']] }]);
    },
    getParameter: (what) => (said[what] ?? assert.fail(`${what} is a question to the graphics process`))(), createBuffer: () => thing('numbers'), bindBuffer: (target, b) => { state.array = b; }, bufferData() {},
    fenceSync: () => thing('fence'), getSyncParameter: (f) => (signs.has(f.id) ? 'SIGNALED' : 'UNSIGNALED'), deleteSync() {}, flush() {}, isContextLost: () => false,
    deleteProgram: (p) => { log.push(['delete', p.shaders[1].text]); }, deleteShader() {}, getExtension: () => ({}),
  };
  const gl = new Proxy(own, { get: (o, name) => (name in o ? o[name] : (names[name] ??= name)) });
  return { gl, log, state, problems, link: (...texts) => { for (const t of texts) linked.add(t); }, done() { busy = false; for (let i = 1; i <= next; i++) signs.add(i); }, rest() { busy = false; } };
}
const state = (more = {}) => ({ kind: 4, blend: null, mask: 15, cover: false, into: { at: { 0x8ce0: ['RGBA16F', 4], 0x8d00: ['DEPTH24', 4] }, colors: [true, false] }, shape: [['position', 0, 3, 5126, false, false, 0, 0, 0], ['gone', 0, 3, 5126, false, false, 0, 0, 0], ['normal', 0, 3, 5120, true, false, 4, 0, 1]], ...more });
const program = (pixel, states = [state()], first = 'position') => ({ vertex: 'v', pixel, first, states });
const of = (log, what) => log.filter(([kind]) => kind === what).map(([, text]) => text);

test('the browser gets them in the order of the list, so many at once', () => {
  const { gl, log, link } = chip(), made = createReadyMade({ gl, programs: ['a', 'b', 'c', 'd'].map((n) => program(n)) });
  made.step({ most: 3, draws: 0 });
  assert.deepEqual(of(log, 'link'), ['a', 'b', 'c']);
  made.step({ most: 3, draws: 0 });
  assert.equal(of(log, 'link').length, 3);
  link('a'); made.step({ most: 3, draws: 0 });
  assert.deepEqual(of(log, 'link'), ['a', 'b', 'c', 'd']);
  assert.equal(made.left, 4); // (linked, and not drawn)
});

test('a linked one is drawn once in each of its states, and the chip is then as it was', () => {
  const stage = chip(), { gl, log } = stage, blend = [770, 771, 1, 771, 32774, 32774];
  stage.state.program = { kind: 'of the game' }; stage.state.textures['33984 TEXTURE_2D'] = { kind: 'of the game too' };
  const before = JSON.stringify([stage.state, [...stage.state.on]]);
  // (three.js sets these two itself)
  const putBack = () => { gl.colorMask(true, true, true, true); gl.blendFuncSeparate(1, 0, 1, 0); gl.blendEquationSeparate(1, 1); gl.disable('BLEND'); };
  const made = createReadyMade({ gl, msaa: 2, putBack, programs: [program('a', [state(), state({ kind: 0, blend, mask: 7, into: { at: { 0x8ce0: ['RGBA', 0] }, colors: [true] } }), state({ into: { at: { 0x8ce0: null }, colors: [true] } })])] });
  made.step(); stage.link('a'); stage.done(); made.step();
  const draws = log.filter(([kind]) => kind === 'draw').map(([, , how]) => how);
  assert.equal(draws.length, 2); // (a picture of an unknown kind: not that one)
  assert.deepEqual(draws[0], { kind: 4, at: { 0x8ce0: ['RGBA16F', 2], 0x8d00: ['DEPTH24', 2] }, colors: [0x8ce0, 'NONE'], blend: null, mask: [true, true, true, true], cut: false, rows: [0, 1], reads: [[0], [4, 4]] });
  assert.deepEqual([draws[1].kind, draws[1].at, draws[1].blend, draws[1].mask], [0, { 0x8ce0: ['RGBA8', 0] }, blend, [true, true, true, false]]);
  assert.equal(made.left, 0); assert.equal(made.stats.drawn, 1);
  const after = JSON.stringify([{ ...stage.state, textures: { '33984 TEXTURE_2D': stage.state.textures['33984 TEXTURE_2D'] } }, [...stage.state.on]]);
  assert.deepEqual(JSON.parse(after)[0], JSON.parse(before)[0]);
  assert.deepEqual([...stage.state.on], ['SCISSOR_TEST']);
  for (const [place, texture] of Object.entries(stage.state.textures)) assert.ok(texture === null || texture.kind === 'of the game too', place);
});

test('depth and stencil are one picture, and a program that no picture here fits is left to the game', () => {
  const stage = chip(), { gl, log } = stage, both = { 0x8ce0: ['RGBA8', 4], 0x8d00: ['DEPTH24_STENCIL8', 4], 0x8d20: ['DEPTH24_STENCIL8', 4] };
  const made = createReadyMade({ gl, programs: [program('a', [state({ into: { at: both, colors: [true] } })]), program('b', [state({ into: { at: { 0x8ce0: null }, colors: [true] } })])] });
  const [a, b] = ['a', 'b'].map((n) => ({ program: made.take('v', n, 'position').program }));
  assert.deepEqual([made.adopt(a), made.adopt(b), made.sees(b)], [false, false, true]);
  made.step(); stage.link('a', 'b'); stage.done(); made.step();
  assert.deepEqual(log.filter(([kind]) => kind === 'draw').map(([, text, { at }]) => [text, at]), [['a', { 0x8ce0: ['RGBA8', 4], 0x821a: ['DEPTH24_STENCIL8', 4] }]]);
  assert.deepEqual([made.stats.drawn, made.stats.refused, made.left], [1, 1, 0]);
  assert.equal(made.sees(b), false, 'the game reads and draws it itself');
});

test('nothing is asked and nothing drawn while the graphics process works on the last ones', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c', 'd'], made = createReadyMade({ gl, programs: names.map((n) => program(n)) });
  made.step(); stage.link(...names);
  assert.equal(made.step({ draws: 3 }), 0); // (it takes in the texts)
  stage.done();
  assert.equal(made.step({ draws: 3 }), 3);
  assert.equal(made.step({ draws: 3 }), 0);
  assert.deepEqual(of(log, 'draw'), ['a', 'b', 'c']);
  stage.done(); made.step({ draws: 3 });
  assert.deepEqual(of(log, 'draw'), names);
  assert.deepEqual(stage.problems, []);
});

test('in the middle of a long task the fence says nothing new: a guess has to do, and it learns from an answer that came late', () => {
  let ms = 0;
  const stage = chip(), { gl, log } = stage, names = Array.from({ length: 12 }, (_, i) => `p${i}`), made = createReadyMade({ gl, programs: names.map((n) => program(n)), now: () => ms });
  made.step(); stage.link(...names); stage.done();
  made.step({ draws: 4 }); // (with the last of a task)
  assert.equal(made.step({ draws: 4, guess: true }), 0);
  ms += 1000; stage.rest(); // (done, but the page's fence does not know)
  assert.equal(made.step({ draws: 4 }), 0);
  const ask = gl.getProgramParameter;
  gl.getProgramParameter = (p, what) => { if (what !== DONE) ms += 50; return ask(p, what); }; // (a slower chip than the guess)
  assert.equal(made.step({ draws: 4, guess: true }), 4);
  gl.getProgramParameter = ask;
  stage.rest(); ms += 4 * 55 * 1.5; // (more than the first guess, less than it says now)
  assert.equal(made.step({ draws: 4, guess: true }), 0);
  ms += 4 * 55 * 4;
  assert.equal(made.step({ draws: 4, guess: true }), 4);
  assert.deepEqual(of(log, 'draw'), names);
});

test('with a batch come first its questions, then the texts of the next programs, then its draws', () => {
  const stage = chip(), { gl, log } = stage, made = createReadyMade({ gl, programs: ['a', 'b', 'c', 'd'].map((n) => program(n)) });
  made.step({ most: 2 }); stage.link('a', 'b'); stage.done();
  made.step({ most: 2 });
  assert.deepEqual(log.map(([what, text]) => `${what} ${text}`), ['link a', 'link b', 'link c', 'link d', 'draw a', 'draw b']);
  assert.deepEqual(stage.problems, []);
});

test('three.js gets the program of the same texts, once, and hears whether it was drawn', () => {
  const stage = chip(), { gl } = stage, heard = [], made = createReadyMade({ gl, programs: ['a', 'b', 'c'].map((n) => program(n)), onDrawn: (p) => heard.push(p.name) });
  made.step({ most: 2 }); stage.link('a', 'b'); stage.done(); made.step({ most: 2, draws: 1 });
  assert.equal(made.take('v', 'a', 'uv'), undefined); // (another name at place 0)
  const a = made.take('v', 'a', 'position'), b = made.take('v', 'b', 'position'), pa = { name: 'a', program: a.program }, pb = { name: 'b', program: b.program };
  assert.equal(a.shaders.length, 2);
  assert.equal(made.take('v', 'a', 'position'), undefined);
  assert.equal(made.adopt(pa), true); assert.equal(made.adopt(pb), false); assert.equal(made.adopt({ program: { kind: 'of the game' } }), undefined);
  stage.done(); made.step({ draws: 1 });
  assert.deepEqual(heard, ['b']);
});

/** three's own object for a program: it asks the browser. */
const threes = (gl, { program }) => ({ program, isReady: () => gl.getProgramParameter(program, DONE), getUniforms: () => 'uniforms', getAttributes: () => 'attributes' });

test('one whose turn has not come keeps its place: for three.js it is not linked yet, and who misses it sends it at once', () => {
  const { gl, log, link } = chip(), made = createReadyMade({ gl, programs: ['a', 'b', 'c', 'd', 'e'].map((n) => program(n)) });
  made.step({ most: 1 });
  const [c, d, e] = ['c', 'd', 'e'].map((n) => threes(gl, made.take('v', n, 'position')));
  for (const p of [c, d, e]) assert.equal(made.adopt(p), false);
  link('c', 'd', 'e'); // (a browser says of a program that nobody has asked it to link that it is done with it)
  assert.deepEqual([c, d, e].map((p) => [made.waits(p), p.isReady()]), [[true, false], [true, false], [true, false]]);
  made.want(d);
  assert.deepEqual([of(log, 'link'), made.waits(d), d.isReady()], [['a', 'd'], false, true]);
  assert.equal(e.getUniforms(), 'uniforms'); // (somebody uses it)
  assert.deepEqual(of(log, 'link'), ['a', 'd', 'e']);
  link('a'); made.step({ most: 9 });
  assert.deepEqual(of(log, 'link'), ['a', 'd', 'e', 'b', 'c']);
  assert.equal(c.isReady(), true);
  assert.deepEqual([made.stats.early, made.stats.wanted, made.stats.met], [3, 2, 3]);
  assert.equal(made.adopt({ program: { kind: 'of the game' } }), undefined);
});

test('one that the game has drawn, or let go, is not drawn again', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c'], made = createReadyMade({ gl, programs: names.map((n) => program(n)) });
  made.step(); stage.link(...names); stage.done();
  const [a, b] = names.map((n) => ({ name: n, program: made.take('v', n, 'position').program }));
  made.adopt(a); made.adopt(b); b.program = undefined;
  made.step({ used: (p) => p === a });
  assert.deepEqual(of(log, 'draw'), ['c']);
});

test('a browser with other texts gets no more of them, only what three.js has already', () => {
  const { gl, log } = chip(), made = createReadyMade({ gl, programs: Array.from({ length: 9 }, (_, i) => program(`p${i}`)) });
  made.step({ most: 2 });
  made.adopt(threes(gl, made.take('v', 'p7', 'position')));
  assert.equal(made.fits, true);
  for (let i = 0; i < ENOUGH; i++) made.take('v', `other ${i}`, 'position');
  made.step({ most: 9 });
  assert.deepEqual(of(log, 'link'), ['p0', 'p1', 'p7']);
  assert.deepEqual([made.stats.over, made.fits], ['other texts', false]);
});

test('at the end the programs go that nobody has asked for', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c'], made = createReadyMade({ gl, programs: names.map((n) => program(n)) });
  made.step({ most: 2 }); stage.link('a', 'b'); stage.done(); made.step({ most: 2 });
  made.adopt({ name: 'a', program: made.take('v', 'a', 'position').program });
  made.clear();
  assert.deepEqual(of(log, 'delete'), ['b', 'c']);
  assert.equal(made.left, 0);
  assert.equal(made.take('v', 'b', 'position'), undefined);
});

test('three.js then has the blending and the mask of its own notes on the chip, whatever they said', () => {
  // (three's own state module on a chip that keeps what it is told)
  const real = { blend: null, how: null, mask: null, on: false }, names = {}, own = {
    blendFunc: (a, b) => { real.blend = [a, b, a, b]; }, blendFuncSeparate: (...a) => { real.blend = a; }, blendEquation: (a) => { real.how = [a, a]; }, blendEquationSeparate: (...a) => { real.how = a; },
    colorMask: (...a) => { real.mask = a; }, enable: (w) => { if (w === 'BLEND') real.on = true; }, disable: (w) => { if (w === 'BLEND') real.on = false; }, getParameter: () => [0, 0, 1, 1], getExtension: () => null,
  }, gl = new Proxy(own, { get: (o, name) => (name in o ? o[name] : /^[A-Z0-9_]+$/.test(name) ? (names[name] ??= name) : () => ({})) });
  for (const [blending, ...more] of [[NoBlending], [NormalBlending, AddEquation], [AdditiveBlending, AddEquation], [CustomBlending, SubtractEquation, ZeroFactor, ZeroFactor, null, null, null, new Color(0, 0, 0), 0], [CustomBlending, AddEquation, OneFactor, OneFactor, null, null, null, new Color(1, 0, 0), 1]]) {
    const state = new WebGLState(gl, { get: () => false, has: () => false }), again = threeAgain({ state });
    state.setBlending(blending, ...more); state.buffers.color.setMask(false);
    gl.blendFuncSeparate(7, 7, 7, 7); gl.blendEquationSeparate(7, 7); gl.colorMask(false, true, false, true); // (what the early draws leave)
    again();
    assert.deepEqual([real.on, real.mask, real.how.includes(7), real.blend.includes(7)], [false, [true, true, true, true], false, false]);
    state.setBlending(NormalBlending, AddEquation);
    assert.deepEqual([real.on, real.how, real.blend], [true, ['FUNC_ADD', 'FUNC_ADD'], ['SRC_ALPHA', 'ONE_MINUS_SRC_ALPHA', 'ONE', 'ONE_MINUS_SRC_ALPHA']]);
  }
});

test('the photo waits for the first ones only, and once the game shows, nothing is drawn here any more', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c', 'd'], made = createReadyMade({ gl, programs: names.map((n) => program(n)), photo: 2 });
  assert.equal(made.awaited, 2);
  made.step(); stage.link('a', 'b', 'c'); stage.done(); made.step({ draws: 2 });
  assert.deepEqual(of(log, 'draw'), ['a', 'b']);
  assert.equal(made.awaited, 0);
  assert.equal(made.left, 2);
  made.shown(); stage.link('d'); stage.done();
  assert.equal(made.step(), 0);
  assert.deepEqual(of(log, 'draw'), ['a', 'b']);
  assert.equal(made.left, 0);
  // (linked, not drawn: three gets it, and its first draw has its turn like any other)
  const row = made.take(program('d').vertex, program('d').pixel, 'position');
  assert.equal(made.adopt({ program: row.program }), false);
});

test('it says when the photo had what it waits for, and how fast the others went', () => {
  let t = 0;
  const stage = chip(), names = Array.from({ length: 30 }, (_, i) => `p${i}`), made = createReadyMade({ gl: stage.gl, programs: names.map((n) => program(n)), photo: 10, now: () => t });
  const next = (...linked) => { t += 100; stage.link(...linked); stage.done(); made.step({ draws: 20 }); };
  next(); next(...names.slice(0, 5)); next(...names.slice(5, 10));
  assert.deepEqual([made.stats.photoLinked, made.stats.photoDrawn], [300, 300]);
  next(...names.slice(10)); next(); next();
  assert.deepEqual(made.stats.went, [[500, 30, 30]]); // (twelve questions in one go)
  assert.equal(made.stats.photo, 10);
});

test('its draws tell whether an earlier visit left the versions of the chip, but not when the page was in a long task meanwhile', () => {
  // (ten are drawn at a time, `each` ms for one, and somebody comes by every `gap` ms)
  const afterVisit = (each, gap) => {
    let t = 0, doneAt = 0, batches = 0;
    const stage = chip(), names = Array.from({ length: 60 }, (_, i) => `p${i}`), made = createReadyMade({ gl: stage.gl, programs: names.map((n) => program(n)), now: () => t });
    made.step(); stage.link(...names);
    for (; batches < 4; t += gap) {
      if (t >= doneAt) stage.done();
      const drawn = made.step({ draws: 10 });
      if (drawn) { batches++; doneAt = t + drawn * each; }
    }
    return made.stored;
  };
  assert.deepEqual([afterVisit(1, 8), afterVisit(45, 8), afterVisit(1, 1000), afterVisit(45, 1000)], [true, false, false, false]);
});

test('the first draws of the game itself count too, and what it asks has its turn when nothing is on its way, before the next draws', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c'], made = createReadyMade({ gl, programs: names.map((n) => program(n)) }), idle = () => { log.push(['ask', '']); };
  const next = (how) => { log.length = 0; made.step({ draws: 1, idle, ...how }); return log.map(([what, text]) => `${what} ${text}`.trim()); };
  made.step({ draws: 0 }); stage.link(...names); stage.done(); made.step({ draws: 0 });
  made.after(2);
  assert.deepEqual(next(), []);
  stage.done();
  assert.deepEqual(next({ guess: true }), ['draw a'], 'a question could wait in the middle of a long task');
  stage.done();
  assert.deepEqual(next(), ['ask', 'draw b']);
  assert.deepEqual(next(), []);
  stage.done(); next(); stage.done();
  assert.deepEqual(next(), ['ask'], 'nothing is left to draw');
});

test('it sees to its own programs as long as it draws them', () => {
  const stage = chip(), made = createReadyMade({ gl: stage.gl, programs: [program('a')] }), a = { program: made.take('v', 'a', 'position').program };
  assert.deepEqual([made.sees(a), made.sees({ program: { kind: 'of the game' } })], [true, false]);
  made.shown();
  assert.equal(made.sees(a), false);
});

test('somebody comes by all the time from the first turn on until the game shows, and it is the gate once that follows', async () => {
  const stage = chip(), wait = () => new Promise((go) => { setTimeout(go, 40); }), goes = [];
  const renderer = { getContext: () => stage.gl, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {} } };
  const list = { ...packTexts(['v', 'a', 'b']), states: [state()], programs: [[0, 1, 'position', 0], [0, 2, 'position', 0]], photo: 1 };
  const made = openReadyMade({ renderer, list, msaa: 4, options: new URLSearchParams(), photo: true });
  await made.here; await wait();
  assert.deepEqual(stage.log, []);
  made.turn(); stage.link('a', 'b'); stage.done(); await wait();
  assert.deepEqual(stage.log.map(([what, text]) => `${what} ${text}`), ['link a', 'link b', 'draw a', 'draw b']);
  made.follow((guess) => { goes.push(guess); });
  made.turn(); await wait();
  assert.equal(goes[0], true, 'between two pieces of the start');
  assert.ok(goes.length > 1 && goes.slice(1).every((guess) => guess === false), 'and by the clock');
  made.shown();
  const so = goes.length;
  made.turn(); await wait();
  assert.equal(goes.length, so);
  made.clear();
});

test('the city loads behind the start menu: nobody goes on with the list there, so three.js gets no program from it', async () => {
  const stage = chip(), page = (...classes) => ({ documentElement: { classList: { contains: (name) => classes.includes(name) } } });
  const renderer = { getContext: () => stage.gl, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {} } };
  const list = { ...packTexts(['v', 'a']), states: [state()], programs: [[0, 1, 'position', 0]], photo: 1 };
  const open = (options = '') => openReadyMade({ renderer, list, msaa: 4, options: new URLSearchParams(options) });
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    globalThis.document = page();
    assert.equal(open(), null, 'behind the start menu');
    assert.equal(globalThis.__fcReadyMade, undefined);
    globalThis.document = page('loading-photo');
    assert.equal(open('photoWork=0'), null, 'the gate does nothing behind the photo');
    const made = open();
    assert.ok(made, 'behind the loading photo');
    await made.here; made.clear();
  } finally { if (before) Object.defineProperty(globalThis, 'document', before); else delete globalThis.document; }
});
