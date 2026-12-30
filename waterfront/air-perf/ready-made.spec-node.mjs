import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AddEquation, AdditiveBlending, Color, CustomBlending, NoBlending, NormalBlending, OneFactor, SubtractEquation, ZeroFactor } from 'three';
import { WebGLState } from 'three/src/renderers/webgl/WebGLState.js';
import { packTexts } from '../load-time/program-list.mjs';
import { endUnfollowed, openReadyMade, threeAgain } from './open-ready-made.mjs';
import { AHEAD_MS, ASK_EVERY_MS, createReadyMade, ENOUGH, EVERY_MS, HELD_MOST_MS, HELD_MS, READ_MS } from './ready-made.mjs';
import { DONE, chip, of, program, state, timedChip } from './ready-made.test-chip.mjs';
import { phase } from './ready.js';
import { installShaderGate } from './shader-gate.js';

test('the browser gets them in the order of the list, so many at once', () => {
  const { gl, log, link } = chip(), made = createReadyMade({ gl, programs: ['a', 'b', 'c', 'd'].map((n) => program(n)) });
  made.step({ most: 3, ahead: 0 });
  assert.deepEqual(of(log, 'link'), ['a', 'b', 'c']);
  made.step({ most: 3, ahead: 0 });
  assert.equal(of(log, 'link').length, 3);
  link('a'); made.step({ most: 3, ahead: 0 });
  assert.deepEqual(of(log, 'link'), ['a', 'b', 'c', 'd']);
  assert.equal(made.left, 4); // (linked, and not drawn)
});

test('a linked one is drawn once in each of its states, and the chip is then as it was', () => {
  const stage = chip(), { gl, log } = stage, blend = [770, 771, 1, 771, 32774, 32774];
  stage.state.program = { kind: 'of the game' }; stage.state.textures['33984 TEXTURE_2D'] = { kind: 'of the game too' };
  const before = JSON.stringify([{ ...stage.state, program: null }, [...stage.state.on]]);
  // (three.js sets these two itself)
  const putBack = () => { gl.colorMask(true, true, true, true); gl.blendFuncSeparate(1, 0, 1, 0); gl.blendEquationSeparate(1, 1); gl.disable('BLEND'); };
  const made = createReadyMade({ gl, msaa: 2, putBack, programs: [program('a', [state(), state({ kind: 0, blend, mask: 7, into: { at: { 0x8ce0: ['RGBA', 0] }, colors: [true] } }), state({ into: { at: { 0x8ce0: null }, colors: [true] } })])] });
  made.step(); stage.link('a'); stage.done(); made.step();
  const draws = log.filter(([kind]) => kind === 'draw').map(([, , how]) => how);
  assert.equal(draws.length, 2); // (a picture of an unknown kind: not that one)
  assert.deepEqual(draws[0], { kind: 4, at: { 0x8ce0: ['RGBA16F', 2], 0x8d00: ['DEPTH24', 2] }, colors: [0x8ce0, 'NONE'], blend: null, mask: [true, true, true, true], cut: false, rows: [0, 1], reads: [[17], [21, 21]] });
  assert.deepEqual([draws[1].kind, draws[1].at, draws[1].blend, draws[1].mask], [0, { 0x8ce0: ['RGBA8', 0] }, blend, [true, true, true, false]]);
  assert.equal(made.left, 0); assert.equal(made.stats.drawn, 1);
  const after = JSON.stringify([{ ...stage.state, textures: { '33984 TEXTURE_2D': stage.state.textures['33984 TEXTURE_2D'] } }, [...stage.state.on]]);
  assert.deepEqual(JSON.parse(after)[0], JSON.parse(before)[0]);
  assert.deepEqual([...stage.state.on], ['SCISSOR_TEST']);
  // (three.js has the first 16 places for its pictures; the little ones stay behind them)
  for (const [place, texture] of Object.entries(stage.state.textures)) assert.equal(texture.kind, parseInt(place) < 0x84c0 + 17 ? 'of the game too' : 'texture', place);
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

const many = (n, photo = n) => ({ programs: Array.from({ length: n }, (_, i) => program(`p${i}`)), photo });

test('nothing is asked while the graphics process works; what was asked before is drawn meanwhile, as long as it has less than so much to do', () => {
  let t = 0;
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c', 'd', 'e'], made = createReadyMade({ gl, programs: names.map((n) => program(n)), now: () => t }), step = () => made.step({ ahead: 90 });
  step(); stage.link('a', 'b', 'c', 'd');
  assert.equal(step(), 0, 'it takes in the texts');
  stage.done();
  assert.equal(step(), 3, 'some 30 ms each');
  assert.equal(step(), 0);
  stage.link('e'); t += 40;
  assert.equal(step(), 1, 'one is done by now, as far as one can tell');
  t += 400;
  assert.equal(step(), 0, 'nobody has asked the last one what it reads');
  stage.done(); t += 8;
  assert.equal(step(), 1);
  assert.deepEqual(of(log, 'draw'), names);
  assert.deepEqual(stage.problems, []);
});

test('the graphics process always has the next one at hand, and never much more than it was meant to have', () => {
  for (const [drawMs, ahead] of [[34, 70], [34, 350], [(i) => (i < 16 ? 74 : 15 + (i * 7) % 40), 350], [90, 350], [6, 70]]) {
    const chip = timedChip({ drawMs, ...(drawMs < 10 && { linkMs: 20 }) }), made = createReadyMade({ ...many(150), gl: chip.gl, now: chip.now }), most = [];
    for (let i = 0; made.left && i < 5000; i++) { made.step({ ahead }); most.push([chip.draws.length, chip.onItsWay]); chip.newTask(8); }
    const what = `${drawMs}, ${ahead} ms`;
    assert.equal(made.stats.drawn, 150, what);
    assert.ok(chip.busy > 0.93, `${what}: at work ${Math.round(100 * chip.busy)} % of the time`);
    assert.ok(chip.waited < 30, `${what}: the page waited ${chip.waited} ms`);
    const over = Math.max(...most.filter(([n]) => n > 40).map(([, ms]) => ms));
    assert.ok(over < 1.4 * ahead + (drawMs > 60 ? 90 : 40), `${what}: ${Math.round(over)} ms on the way`);
  }
});

test('in long tasks of the page too, where a fence says nothing new and a guess has to do', () => {
  for (const drawMs of [34, 25, 60]) {
    const chip = timedChip({ drawMs }), made = createReadyMade({ ...many(150), gl: chip.gl, now: chip.now });
    // (tasks of 1.2 s, and somebody comes by in them every 0.3 s)
    for (let i = 0; made.left && i < 400; i++) { made.step({ guess: i % 4 !== 0 }); if (i % 4 === 3) chip.newTask(300); else chip.pass(300); }
    assert.equal(made.stats.drawn, 150);
    assert.ok(chip.busy > 0.88, `${drawMs} ms: at work ${Math.round(100 * chip.busy)} % of the time`);
    assert.ok(chip.waited < 400, `${drawMs} ms: the page waited ${Math.round(chip.waited)} ms`); // (once, for a guess that was too low)
  }
  assert.ok(AHEAD_MS > 2 * 300);
});

test('the game has a question: nothing more goes out until it had its turn, and that is soon', () => {
  const chip = timedChip(), made = createReadyMade({ ...many(150), gl: chip.gl, now: chip.now }), turns = [];
  let since = null;
  const idle = () => { turns.push([chip.now(), chip.onItsWay]); since = null; };
  for (let i = 0; made.left && i < 5000; i++) {
    if (i % 100 === 50) since ??= chip.now();
    made.step({ ahead: 350, idle, asks: () => since !== null });
    if (since !== null) assert.ok(chip.now() - since < ASK_EVERY_MS + 350 + 3 * 34, 'it waits too long');
    chip.newTask(8);
  }
  assert.ok(turns.length > 3 && turns.every(([, ms]) => ms === 0), 'answered at once');
  assert.ok(chip.busy > 0.9, `at work ${Math.round(100 * chip.busy)} % of the time`);
});

test('the game sends pictures there too: a question waits for a fence behind them, and the page does not stand still', () => {
  const run = (told) => {
    const chip = timedChip(), held = [];
    let sent = 0;
    const made = createReadyMade({ ...many(150), gl: chip.gl, now: chip.now, ...(told && { sends: () => sent }) });
    for (let i = 0; made.left && i < 5000; i++) {
      if (i % 40 === 20) { sent++; chip.send(140); }
      const from = chip.now();
      made.step({ ahead: 70, idle: () => {} });
      held.push(chip.now() - from);
      chip.newTask(8);
    }
    return { longest: Math.max(...held), end: chip.now(), left: made.left };
  };
  const blind = run(false), told = run(true);
  assert.ok(blind.longest > 60, `the page stood still for ${blind.longest} ms when nobody told of the pictures`);
  assert.ok(told.longest < 5, `it stands still for ${told.longest} ms`);
  assert.deepEqual([blind.left, told.left], [0, 0]);
  assert.ok(told.end < 1.1 * blind.end, `${told.end} ms against ${blind.end}`);
});

test('inside a long task a guess has to do, and it knows nothing of those pictures: no question goes behind them there, unless somebody waits', () => {
  const run = (waits) => {
    const chip = timedChip(), held = [];
    let sent = 0;
    const made = createReadyMade({ ...many(150), gl: chip.gl, now: chip.now, sends: () => sent, hurry: () => waits });
    // (tasks of 60 ms, and somebody comes by in them every 15)
    for (let i = 0; made.left && i < 5000; i++) {
      if (i % 40 === 21) { sent++; chip.send(140); }
      const from = chip.now();
      made.step({ ahead: 70, guess: i % 4 !== 0 });
      held.push(chip.now() - from);
      if (i % 4 === 3) chip.newTask(15); else chip.pass(15);
    }
    return { longest: Math.round(Math.max(...held)), end: chip.now(), left: made.left };
  };
  const looks = run(false), waits = run(true);
  assert.ok(looks.longest < 40, `the start menu stands still for ${looks.longest} ms`);
  assert.ok(waits.longest > 40, `after the press the graphics process does not rest for it: ${waits.longest} ms`);
  assert.deepEqual([looks.left, waits.left], [0, 0]);
  assert.ok(looks.end < 1.15 * waits.end, `${looks.end} ms against ${waits.end}`);
});

// (Seen on 2026-12-30: the start menu stood still for 0.12 s by the Ferry Building. The pictures of the city came one behind the other, so there was
// never a gap for the question; after half a second it went all the same, and the page waited for the whole row in front of it.)
/** Pictures all the time, the chip always so far behind with them (ms). listens: the game sends none while the maker asks it to. */
function askedInARow({ behind = 0, each = 8, listens = true }) {
  const chip = timedChip(), turns = [];
  let sent = 1, again = 0;
  const made = createReadyMade({ ...many(3), gl: chip.gl, now: chip.now, sends: () => sent, hold: (ms) => { if (listens) again = chip.now() + ms; } });
  chip.send(behind);
  for (let i = 0; i < 1000; i++) {
    if (chip.now() >= again) { sent++; chip.send(each); }
    made.step({ idle: () => { turns.push([Math.round(chip.now()), Math.round(chip.onItsWay)]); }, asks: () => true });
    chip.newTask(8);
  }
  return turns;
}

test('pictures all the time: the game sends none for a moment, the question has its turn, and the page does not stand still', () => {
  for (const how of [{ each: 6 }, { behind: 120 }, { behind: 900 }]) {
    const turns = askedInARow(how), what = JSON.stringify([how, turns]);
    assert.ok(turns.length >= 5, what);
    assert.ok(turns.every(([at], i) => at - (turns[i - 1]?.[0] ?? 0) < HELD_MS + 2 * (how.behind ?? 0) + 130), `it waits too long: ${what}`); // (first for the end of what the maker itself has sent)
    assert.ok(turns.every(([, ms]) => ms === 0), `the page stands still: ${what}`);
  }
});

test('and when the game does not listen, the question waits a few seconds at most', () => {
  const turns = askedInARow({ behind: 120, listens: false });
  assert.ok(turns.length >= 2 && turns.every(([at], i) => at - (turns[i - 1]?.[0] ?? 0) < HELD_MOST_MS + 300), JSON.stringify(turns));
});

test('a question that has gone away does not hurry the next one', () => {
  const chip = timedChip(), turns = [];
  let sent = 1, asks = false;
  const made = createReadyMade({ ...many(3), gl: chip.gl, now: chip.now, sends: () => sent }), step = () => { made.step({ idle: () => { if (asks) turns.push(chip.onItsWay); }, asks: () => asks }); chip.newTask(8); };
  for (let i = 0; i < 100; i++) step();
  assert.equal(made.left, 0);
  asks = true; sent++; chip.send(60); step(); asks = false; // (somebody else has read what it wanted to know)
  for (let ms = 0; ms < 2 * HELD_MOST_MS; ms += 8) step();
  asks = true; sent++; chip.send(120); step();
  assert.deepEqual(turns, [], 'it has only just come');
  for (let i = 0; i < 20; i++) step();
  assert.equal(turns[0], 0);
});

test('somebody waits behind the photo: the question goes at once, whatever pictures are on their way', () => {
  for (const waits of [false, true]) {
    const chip = timedChip(), turns = [];
    let sent = 0;
    const made = createReadyMade({ ...many(3), gl: chip.gl, now: chip.now, sends: () => sent });
    made.goOn({ onDrawn: () => {}, putBack: () => {}, hurry: () => waits }); // (the game takes over what the first page began)
    for (let i = 0; i < 5; i++) { sent++; chip.send(60); made.step({ idle: () => { turns.push(i); }, asks: () => true }); chip.newTask(8); }
    assert.deepEqual(turns, waits ? [0] : [], waits ? 'the graphics process does not rest for it' : 'before the press the page answers, and the question waits');
  }
});

// (Seen on 2026-12-30: the photo came 0.45 s after the press. The browser of the check answers the first question about each program only after some
// ms, and a hundred of them went out in one go, before the press and once more behind it.)
test('behind the start menu the questions about linked programs hold a task of the page no longer than a moment, and all go at once when somebody waits', () => {
  const ASK = 4, run = (waits, guesses) => {
    const chip = timedChip({ askMs: ASK, linkMs: 1 }), tasks = [];
    const made = createReadyMade({ ...many(150), gl: chip.gl, now: chip.now, hurry: () => waits });
    for (let i = 0; made.left && i < 5000; i++) {
      const from = chip.now();
      made.step({ most: 150, ahead: 70 });
      // (a long task of the page, and somebody comes by in it)
      for (let n = 0; n < guesses; n++) { chip.pass(1); made.step({ most: 150, ahead: 70, guess: true }); }
      tasks.push(chip.now() - from - guesses);
      chip.newTask(8);
    }
    return { longest: Math.max(...tasks), end: chip.now(), left: made.left, drawn: made.stats.drawn };
  };
  for (const guesses of [0, 10]) {
    const looks = run(false, guesses), waits = run(true, guesses), what = JSON.stringify({ guesses, looks, waits });
    assert.ok(looks.longest <= READ_MS + ASK, `the start menu stands still: ${what}`);
    assert.ok(waits.longest > 3 * READ_MS, `after the press nothing rests: ${what}`);
    assert.deepEqual([looks.left, waits.left, looks.drawn, waits.drawn], [0, 0, 150, 150], what);
    assert.ok(looks.end < 1.1 * waits.end, `the pauses cost the graphics process next to nothing: ${what}`);
  }
});

test('what the photo waits for goes first', () => {
  const stage = chip(), { gl, log } = stage, made = createReadyMade({ gl, programs: ['a', 'b', 'c', 'd'].map((n) => program(n)), photo: 2 });
  made.step({ ahead: 1 }); stage.link('c', 'd'); stage.done(); made.step({ ahead: 1 });
  stage.link('a', 'b'); stage.done();
  for (let i = 0; i < 4; i++) { made.step({ ahead: 1 }); stage.done(); }
  assert.deepEqual(of(log, 'draw'), ['c', 'a', 'b', 'd']);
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
  made.step({ most: 2 }); stage.link('a', 'b'); stage.done(); made.step({ most: 2, ahead: 1 });
  assert.equal(made.take('v', 'a', 'uv'), undefined); // (another name at place 0)
  const a = made.take('v', 'a', 'position'), b = made.take('v', 'b', 'position'), pa = { name: 'a', program: a.program }, pb = { name: 'b', program: b.program };
  assert.equal(a.shaders.length, 2);
  assert.equal(made.take('v', 'a', 'position'), undefined);
  assert.deepEqual([made.stats.met, made.stats.again, made.stats.other], [2, 1, 1], 'the game has a pair: three.js makes the second one, and these are no texts that the list does not know');
  assert.equal(made.adopt(pa), true); assert.equal(made.adopt(pb), false); assert.equal(made.adopt({ program: { kind: 'of the game' } }), undefined);
  stage.done(); made.step({ ahead: 1 });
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
  assert.deepEqual([of(log, 'link'), made.waits(d), d.isReady()], [['a', 'd'], true, true]); // (it is not drawn yet)
  assert.equal(e.getUniforms(), 'uniforms'); // (somebody uses it)
  assert.deepEqual(of(log, 'link'), ['a', 'd', 'e']);
  link('a'); made.step({ most: 9 });
  assert.deepEqual(of(log, 'link'), ['a', 'd', 'e', 'b', 'c']);
  assert.equal(c.isReady(), true);
  assert.deepEqual([made.stats.early, made.stats.wanted, made.stats.met], [3, 2, 3]);
  assert.equal(made.adopt({ program: { kind: 'of the game' } }), undefined);
});

test('what a picture misses is drawn before all others, then what the photo waits for', () => {
  const stage = chip(), { gl, log, link, done } = stage, names = ['a', 'b', 'c', 'd', 'e'], made = createReadyMade({ gl, programs: names.map((n) => program(n)), photo: 2 });
  made.step(); link(...names); done();
  const [d, e] = ['d', 'e'].map((n) => threes(gl, made.take('v', n, 'position')));
  made.adopt(d); made.adopt(e);
  assert.deepEqual([d, e].map(made.waits), [true, true]);
  made.want(e);
  for (let i = 0; i < 5; i++) { made.step({ ahead: 1 }); done(); }
  assert.deepEqual(of(log, 'draw'), ['e', 'a', 'b', 'c', 'd']);
  assert.deepEqual([made.waits(e), made.stats.wanted], [false, 0]);
  const late = chip(), after = createReadyMade({ gl: late.gl, programs: [program('a')] });
  after.step(); late.link('a');
  const a = threes(late.gl, after.take('v', 'a', 'position'));
  after.adopt(a); after.rests(true);
  assert.equal(after.waits(a), false, 'the photo is gone: the game draws it');
});

test('it says how long the graphics process still needs for what the photo waits for, and for all of the list', () => {
  let t = 0;
  const stage = chip(), names = Array.from({ length: 20 }, (_, i) => `p${i}`), made = createReadyMade({ gl: stage.gl, programs: names.map((n) => program(n)), photo: 10, now: () => t });
  assert.deepEqual(made.secondsLeft, [.34, .68], 'a guess of 34 ms each');
  made.step(); stage.link(...names); t += 100; stage.done(); made.step({ ahead: 136 });
  for (const [i, s] of [.34, .68].entries()) assert.ok(Math.abs(made.secondsLeft[i] - s) < .02, 'four are on their way, and not done yet');
  for (let i = 0; i < 8; i++) { t += 400; stage.done(); made.step({ ahead: 120 }); }
  t += 400; stage.done(); made.step({ ahead: 0 });
  assert.deepEqual(made.secondsLeft, [0, 0]);
  for (let i = 0; i < ENOUGH; i++) made.take('v', `other ${i}`, 'position');
  assert.equal(made.secondsLeft, null, 'this list is of no use here');
});

// (a joined text with two switches: load-time/joined-pixels.mjs)
const JOINED = 'uniform bool fcOn0; uniform bool fcOn1; joined', inUse = (stage, p) => { stage.gl.useProgram(p); return p; };
const joinedOnes = (...on) => on.map((bits, i) => ({ ...program(`own ${i}`), made: { vertex: 'v+', pixel: JOINED, on: bits } }));

test('programs that have a pixel text together: three.js asks with its own texts, the browser gets the joined ones, and each has its own switches and a picture for every name', () => {
  const stage = chip(), { gl, log } = stage, made = createReadyMade({ gl, programs: [...joinedOnes(0b01, 0b10), program('alone')] });
  assert.equal(made.stats.joined, 2);
  const [a, b] = [0, 1].map((n) => made.take('v', `own ${n}`, 'position'));
  assert.deepEqual([a, b].map((row) => row.program.shaders.map((s) => s.text)), [['v+', JOINED], ['v+', JOINED]]);
  made.step(); stage.link(JOINED, 'alone'); stage.done(); made.step();
  assert.deepEqual(of(log, 'draw'), [JOINED, JOINED, 'alone']);
  assert.deepEqual([a, b].map(({ program: p }) => [p.fcOn0, p.fcOn1, p.map, p['shade[0]']]), [[[1], [0], [17], [21, 21]], [[0], [1], [17], [21, 21]]]);
  assert.deepEqual(stage.problems, []);
});

test('three.js uses a joined one before its turn: it is set up then, once, and the program in use stays', () => {
  const stage = chip(), { gl, log } = stage, made = createReadyMade({ gl, programs: [...joinedOnes(0b10, 0b01), program('alone')] }), game = inUse(stage, gl.createProgram());
  const row = made.take('v', 'own 0', 'position'), alone = made.take('v', 'alone', 'position'), p = row.program;
  row.begin();
  assert.deepEqual(of(log, 'link'), [JOINED], 'it goes to the browser at once');
  assert.deepEqual([p.fcOn0, p.fcOn1, p.map, stage.state.program, stage.state.unit], [[0], [1], [17], game, 0x84c0]);
  p.map = 'of the game';
  row.begin(); stage.link(JOINED, 'alone'); stage.done(); made.step(); stage.link(JOINED); stage.done(); made.step();
  assert.equal(p.map, 'of the game', 'what three.js has set since stays');
  alone.begin();
  assert.equal(stage.state.program, null, 'one with its own texts needs nothing');
  // (three.js may have let the program go that is in use: a browser takes it no more)
  const late = made.take('v', 'own 1', 'position'), old = inUse(stage, gl.createProgram()), other = createReadyMade({ gl, programs: joinedOnes(1) }).take('v', 'own 0', 'position');
  old.gone = true;
  other.begin();
  assert.equal(stage.state.program, null);
  assert.ok(late);
});

test('three.js asks again for a joined one: another program of the same texts. The chip knows them, and not three\'s own', () => {
  const stage = chip(), { gl, log } = stage, made = createReadyMade({ gl, programs: joinedOnes(0b11) }), first = made.take('v', 'own 0', 'position'), second = made.take('v', 'own 0', 'position');
  assert.notEqual(first.program, second.program);
  assert.deepEqual([made.stats.again, made.left, made.awaited], [1, 2, 1], 'the photo does not wait for it');
  made.step(); stage.link(JOINED); stage.done(); made.step();
  assert.deepEqual(of(log, 'draw'), [JOINED, JOINED]);
  assert.deepEqual([second.program.fcOn0, second.program.fcOn1], [[1], [1]]);
  made.adopt({ program: second.program });
  made.clear();
  assert.deepEqual(of(log, 'delete'), [JOINED], 'the first one, that nobody has');
  second.begin();
  assert.deepEqual([second.pixel, second.made], [null, { on: 0b11 }], 'the texts are gone');
});

/** The shader gate of a start with this list, behind its photo. frame(): the next one of the page. */
function gateOf(t, programs) {
  const stage = chip(), page = new Set(['loading-photo']), has = (set) => ({ classList: { contains: (name) => set.has(name) } }), before = {}, props = new WeakMap();
  let frame = null;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [name, value] of Object.entries({ document: { documentElement: has(page), body: has(new Set(['city-ready'])) }, location: { search: '' }, requestAnimationFrame: (run) => { frame = run; } })) {
    before[name] = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  t.after(() => { phase.readyMade = null; for (const [name, was] of Object.entries(before)) if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name]; });
  const renderer = {
    getContext: () => stage.gl, extensions: { get: () => true }, debug: {}, info: { programs: [] }, compile() {}, renderBufferDirect() {}, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {}, useProgram() {} },
    properties: { get: (it) => props.get(it) ?? props.set(it, {}).get(it) },
  };
  const maker = createReadyMade({ gl: stage.gl, programs }), made = phase.readyMade = openReadyMade({ renderer, early: { maker, stats: maker.stats }, msaa: 4, options: new URLSearchParams() });
  return { ...stage, page, maker, made, gate: installShaderGate({ renderer }), frame: () => frame() };
}

// (Dec 30: one timed visit of 25. A park far away was built in the last tenth of a second before the photo went, and wore the texts of a program that was there
// already. Nobody sends such a one while the list rests, and the photo waited for it: nine seconds, and without an end in front of the start menu.)
test('the photo is about to go, and a part of the city that comes then asks for one more program: the photo does not stay for it, and it goes to the browser after the photo', (t) => {
  const { log, page, maker, made, gate, frame, link, done } = gateOf(t, joinedOnes(0b01)), take = () => maker.take('v', 'own 0', 'position');
  take(); maker.step(); link(JOINED); done(); maker.step();
  assert.deepEqual([of(log, 'draw'), gate.madeLeft(), gate.madeLeft(true)], [[JOINED], 0, 0], 'all of the list is made');
  gate.madeRests(true);
  take(); made.turn(); frame(); frame();
  assert.deepEqual([made.left, of(log, 'link')], [1, [JOINED]], 'one more, and nobody sends it while the photo stands');
  assert.deepEqual([gate.madeLeft(), gate.madeLeft(true)], [0, 0], 'the photo does not wait for it');
  page.clear(); frame(); frame(); frame();
  assert.deepEqual([made.left, of(log, 'link'), of(log, 'draw')], [0, [JOINED, JOINED], [JOINED]], 'it is linked beside the drive, and its first draw is the game\'s own');
  gate.madeRests(false);
  assert.equal(made.left, 0, 'another photo, later in the drive: the list has nothing to do with it');
  made.clear();
});

// (Dec 30: the photo is calm for a frame, then the last car comes, and it stays. The list had ended with that first frame, whatever was left of it.)
test('a calm moment, and then something else comes: the photo waits for the rest of the list all the same, and the work on it goes on', (t) => {
  const { log, made, gate, frame, link, done } = gateOf(t, ['a', 'b', 'c'].map((n) => program(n)));
  const beat = () => { t.mock.timers.tick(EVERY_MS); done(); };
  frame(); made.turn(); link('a'); done(); beat(); beat();
  assert.deepEqual([of(log, 'draw'), gate.madeLeft()], [['a'], 2]);
  gate.madeRests(true); link('b'); beat(); beat();
  assert.deepEqual([of(log, 'draw'), gate.madeLeft() > 0], [['a'], true], 'a draw would be a stop in the calm moment');
  gate.madeRests(false); link('c');
  for (let i = 0; i < 6; i++) beat();
  assert.deepEqual([of(log, 'draw'), gate.madeLeft(true)], [['a', 'b', 'c'], 0]);
  made.clear();
});

// (the joined texts are drawn beside the own ones in the test browser only: no one has seen each of them on each chip. A refused program draws nothing, and says nothing)
test('a chip that refuses a joined text: the program gets its own two texts after all, in the same place, and the game hears of it once', () => {
  const heard = [], stage = chip(), { gl, log } = stage, made = createReadyMade({ gl, programs: [...joinedOnes(0b01, 0b10), program('alone')], refused: (why) => heard.push(why) });
  stage.refuse(JOINED);
  const row = made.take('v', 'own 0', 'position'), p = row.program;
  made.step(); stage.link(JOINED, 'alone'); stage.done(); made.step();
  assert.deepEqual([of(log, 'link'), of(log, 'draw')], [[JOINED, JOINED, 'alone', 'own 0', 'own 1'], ['alone']]);
  assert.equal(made.waits({ program: p }), true, 'the photo waits for it still');
  stage.link('own 0', 'own 1'); stage.done(); made.step();
  assert.deepEqual(of(log, 'draw'), ['alone', 'own 0', 'own 1']);
  assert.deepEqual([row.program === p, p.shaders.map((s) => s.text), p.fcOn0, p.map], [true, ['v', 'own 0'], undefined, [17]]);
  assert.deepEqual([heard, made.stats.apart, made.left], [['too many words'], 2, 0]);
  row.begin();
  assert.equal(of(log, 'link').length, 5, 'nothing more to do for it');
  // (another program of the same texts is a program of its own)
  const again = made.take('v', 'own 0', 'position');
  assert.notEqual(again.program, p);
  assert.deepEqual(again.program.shaders.map((s) => s.text), ['v', 'own 0']);
  assert.deepEqual(stage.problems, []);
});

test('three.js uses a refused one before its turn, or long after the photo: it draws with its own texts from the first time', () => {
  const stage = chip(), { gl, log } = stage, made = createReadyMade({ gl, programs: joinedOnes(0b10, 0b01) }), game = inUse(stage, gl.createProgram());
  stage.refuse(JOINED);
  const [now, late] = [0, 1].map((n) => made.take('v', `own ${n}`, 'position'));
  now.begin();
  assert.deepEqual([of(log, 'link'), now.program.shaders.map((s) => s.text), stage.state.program], [[JOINED, 'own 0'], ['v', 'own 0'], game]);
  stage.link(JOINED, 'own 0'); stage.done(); made.adopt({ program: now.program }); made.adopt({ program: late.program });
  made.rests(true); made.step(); made.clear();
  late.begin();
  assert.deepEqual([of(log, 'link').slice(2), late.program.shaders.map((s) => s.text)], [[JOINED, 'own 1'], ['v', 'own 1']]);
  // (what the first page has found the game hears when it takes over)
  const heard = [];
  made.goOn({ onDrawn() {}, putBack() {}, refused: (why) => heard.push(why) });
  assert.deepEqual(heard, ['too many words']);
});

test('a dear program and a cheap one: so many go out as fit the time', () => {
  let t = 0;
  const stage = chip(), names = Array.from({ length: 30 }, (_, i) => `p${i}`), made = createReadyMade({ gl: stage.gl, programs: names.map((n, i) => ({ ...program(n), cost: i < 4 ? 1 : 0.2 })), photo: 8, now: () => t });
  for (const [i, s] of [4.8 * .034, 9.2 * .034].entries()) assert.ok(Math.abs(made.secondsLeft[i] - s) < 1e-6);
  made.step(); stage.link(...names); stage.done(); t += 8;
  assert.equal(made.step({ ahead: 100 }), 3);
  stage.done(); t += 100;
  assert.equal(made.step({ ahead: 100 }), 11, 'one dear one, and ten for a fifth of it');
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

test('three.js then has the program, the blending and the mask of its own notes on the chip, whatever they said', () => {
  // (three's own state module on a chip that keeps what it is told)
  const real = { blend: null, how: null, mask: null, on: false, program: null }, names = {}, own = {
    useProgram: (p) => { real.program = p; },
    blendFunc: (a, b) => { real.blend = [a, b, a, b]; }, blendFuncSeparate: (...a) => { real.blend = a; }, blendEquation: (a) => { real.how = [a, a]; }, blendEquationSeparate: (...a) => { real.how = a; },
    colorMask: (...a) => { real.mask = a; }, enable: (w) => { if (w === 'BLEND') real.on = true; }, disable: (w) => { if (w === 'BLEND') real.on = false; }, getParameter: () => [0, 0, 1, 1], getExtension: () => null,
  }, gl = new Proxy(own, { get: (o, name) => (name in o ? o[name] : /^[A-Z0-9_]+$/.test(name) ? (names[name] ??= name) : () => ({})) });
  for (const [blending, ...more] of [[NoBlending], [NormalBlending, AddEquation], [AdditiveBlending, AddEquation], [CustomBlending, SubtractEquation, ZeroFactor, ZeroFactor, null, null, null, new Color(0, 0, 0), 0], [CustomBlending, AddEquation, OneFactor, OneFactor, null, null, null, new Color(1, 0, 0), 1]]) {
    const state = new WebGLState(gl, { get: () => false, has: () => false }), again = threeAgain({ state });
    state.setBlending(blending, ...more); state.buffers.color.setMask(false); state.useProgram('its own');
    gl.blendFuncSeparate(7, 7, 7, 7); gl.blendEquationSeparate(7, 7); gl.colorMask(false, true, false, true); gl.useProgram(null); // (what the early draws leave)
    again();
    assert.equal(state.useProgram('its own'), true, 'it sets it again');
    assert.equal(real.program, 'its own');
    assert.deepEqual([real.on, real.mask, real.how.includes(7), real.blend.includes(7)], [false, [true, true, true, true], false, false]);
    state.setBlending(NormalBlending, AddEquation);
    assert.deepEqual([real.on, real.how, real.blend], [true, ['FUNC_ADD', 'FUNC_ADD'], ['SRC_ALPHA', 'ONE_MINUS_SRC_ALPHA', 'ONE', 'ONE_MINUS_SRC_ALPHA']]);
  }
});

test('the photo waits for the first ones only, and once the game shows, nothing is drawn here any more', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c', 'd'], made = createReadyMade({ gl, programs: names.map((n) => program(n)), photo: 2 });
  assert.equal(made.awaited, 2);
  made.step(); stage.link('a', 'b', 'c'); stage.done(); made.step({ ahead: 60 });
  assert.deepEqual(of(log, 'draw'), ['a', 'b']);
  assert.equal(made.awaited, 0);
  assert.equal(made.left, 2);
  made.rests(true); stage.link('d'); stage.done();
  assert.equal(made.step(), 0);
  assert.deepEqual(of(log, 'draw'), ['a', 'b']);
  assert.equal(made.left, 0);
  // (linked, not drawn: three gets it, and its first draw has its turn like any other)
  const row = made.take(program('d').vertex, program('d').pixel, 'position');
  assert.equal(made.adopt({ program: row.program }), false);
});

test('something else comes before the photo goes: the work on the list goes on where it was', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c', 'd', 'e'], made = createReadyMade({ gl, programs: names.map((n) => program(n)), photo: 1 });
  made.step(); stage.link('a', 'b', 'c'); stage.done(); made.step({ ahead: 1 }); stage.done();
  assert.deepEqual([of(log, 'draw'), made.left], [['a'], 4]);
  made.rests(true); stage.link('d'); made.step(); stage.done();
  assert.deepEqual([of(log, 'draw'), made.left], [['a'], 1], 'd is linked, no more');
  made.rests(false);
  assert.equal(made.left, 4, 'three of them still need their first draw');
  stage.link('e');
  for (let i = 0; i < 3; i++) { made.step(); stage.done(); }
  assert.deepEqual([of(log, 'draw'), made.left], [names, 0]);
});

test('it says when the photo had what it waits for, and how fast the others went', () => {
  let t = 0;
  const stage = chip(), names = Array.from({ length: 30 }, (_, i) => `p${i}`), made = createReadyMade({ gl: stage.gl, programs: names.map((n) => program(n)), photo: 10, now: () => t });
  const next = (...linked) => { t += 100; stage.link(...linked); stage.done(); made.step(); };
  next(); next(...names.slice(0, 5)); next(...names.slice(5, 10));
  assert.deepEqual([made.stats.photoLinked, made.stats.photoDrawn], [300, 300]);
  next(...names.slice(10)); next(); next();
  assert.deepEqual(made.stats.went, [[400, 30, 30]]);
  assert.equal(made.stats.photo, 10);
});

test('its draws tell whether an earlier visit left the versions of the chip, but not when the page was in a long task meanwhile', () => {
  // (one is drawn at a time, in `each` ms, and somebody comes by every `gap` ms)
  const afterVisit = (each, gap) => {
    let t = 0, doneAt = 0;
    const stage = chip(), names = Array.from({ length: 60 }, (_, i) => `p${i}`), made = createReadyMade({ gl: stage.gl, programs: names.map((n) => program(n)), now: () => t });
    made.step(); stage.link(...names);
    for (; made.left; t += gap) {
      if (t >= doneAt) stage.done();
      const drawn = made.step({ ahead: 1 });
      if (drawn) doneAt = t + drawn * each;
    }
    return made.stored;
  };
  assert.deepEqual([afterVisit(1, 8), afterVisit(45, 8), afterVisit(1, 1000), afterVisit(45, 1000)], [true, false, false, false]);
});

test('the first draws of the game itself count too, and what it asks has its turn when nothing is on its way, before the next draws', () => {
  const stage = chip(), { gl, log } = stage, names = ['a', 'b', 'c'], made = createReadyMade({ gl, programs: names.map((n) => program(n)) }), idle = () => { log.push(['ask', '']); };
  const next = (how) => { log.length = 0; made.step({ ahead: 1, idle, ...how }); return log.map(([what, text]) => `${what} ${text}`.trim()); };
  made.step({ ahead: 0 }); stage.link(...names); stage.done(); made.step({ ahead: 0 });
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
  made.rests(true);
  assert.equal(made.sees(a), false);
});

test('somebody comes by all the time from the first turn on until the game shows, and it is the gate once that follows', async () => {
  const stage = chip(), wait = () => new Promise((go) => { setTimeout(go, 40); }), goes = [];
  const renderer = { getContext: () => stage.gl, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {}, useProgram() {} } };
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
  made.rests(true);
  const so = goes.length;
  made.turn(); await wait();
  assert.equal(goes.length, so);
  made.rests(false); made.rests(false); made.rests(true); made.rests(false); await wait();
  assert.ok(goes.length > so, 'the photo stays a little longer');
  const { length } = goes;
  await wait();
  assert.ok(goes.length - length <= 40 / EVERY_MS + 1, `one beat, not one for each time: ${goes.length - length}`);
  made.clear();
});

test('nobody follows the list: it ends, and what three.js has got from it is linked before three.js asks for it', async () => {
  const stage = chip(), { gl, log } = stage, sent = (name) => of(log, 'link').includes(name), texts = ['v', 'a', 'b', 'c'];
  const renderer = { getContext: () => gl, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {}, useProgram() {} } };
  const list = { ...packTexts(texts), states: [state()], programs: [1, 2, 3].map((i) => [0, i, 'position', 0]), photo: 3 };
  const made = openReadyMade({ renderer, list, msaa: 4, options: new URLSearchParams(), photo: true });
  await made.here;
  // (a browser says of a program that it was never asked to link that it is done with it: three.js reads its inputs then, finds none, and never asks again)
  const { program: its } = globalThis.__fcReadyMade.take('v', 'b', 'position'), b = { program: its, isReady: () => !sent('b') || gl.getProgramParameter(its, DONE), getUniforms: () => (sent('b') ? 'uniforms' : 'nothing') };
  assert.deepEqual([b.isReady(), b.getUniforms()], [true, 'nothing'], 'this is the fault');
  endUnfollowed(made, [b, { program: { kind: 'of the game' } }]);
  assert.deepEqual([of(log, 'link'), b.isReady(), b.getUniforms()], [['b'], false, 'uniforms']);
  assert.equal(globalThis.__fcReadyMade, undefined, 'three.js makes the others itself');
  made.turn(); await new Promise((go) => { setTimeout(go, 40); });
  assert.deepEqual(log.map(([what, text]) => `${what} ${text}`), ['link b'], 'nothing more is sent, drawn or thrown away');
  assert.deepEqual([made.left, made.awaited], [0, 0]);
  endUnfollowed(null, undefined); // (Safari, a phone or Low: there is no list)
});

test('the game reports a joined text that its chip refuses, also when the first page has met it', () => {
  const heard = [], stage = chip(), { gl } = stage, maker = createReadyMade({ gl, programs: joinedOnes(0b01) });
  const renderer = { getContext: () => gl, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {}, useProgram() {} } };
  stage.refuse(JOINED); maker.step(); stage.link(JOINED); stage.done(); maker.step();
  openReadyMade({ renderer, early: { maker, stats: maker.stats }, msaa: 4, options: new URLSearchParams(), photo: true, refused: (why) => heard.push(why) }).clear();
  assert.deepEqual(heard, ['too many words']);
});

test('when the graphics stop and come back, three.js gets no program from before', async () => {
  const stage = chip(), canvas = new EventTarget();
  const renderer = { domElement: canvas, getContext: () => stage.gl, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {}, useProgram() {} } };
  const made = openReadyMade({ renderer, list: { ...packTexts(['v', 'a', 'b']), states: [state()], programs: [[0, 1, 'position', 0], [0, 2, 'position', 0]], photo: 2 }, msaa: 4, options: new URLSearchParams(), photo: true });
  await made.here;
  made.turn(); stage.link('a', 'b'); stage.done();
  assert.ok(globalThis.__fcReadyMade.take('v', 'a', 'position').program, 'three.js asks here');
  canvas.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(globalThis.__fcReadyMade, undefined, 'and from now on it makes its own');
  assert.deepEqual([made.left, made.awaited], [0, 0], 'the loading photo waits for none of them');
});

test('a program that three has let go is never touched again', () => {
  const { gl, state: now, link, done } = chip(), maker = createReadyMade({ gl, programs: [program('a')] }), old = gl.createProgram();
  gl.useProgram(old);
  maker.step(); link('a'); done();
  gl.attachShader(old, { text: 'old' }); gl.attachShader(old, { text: 'old' }); gl.deleteProgram(old);
  maker.step();
  assert.deepEqual([maker.stats.drawn, now.program], [1, null]);
});

test('the list is used only while the photo hides the game: with an open view nobody goes on with it, so three.js gets no program from it', async () => {
  const stage = chip(), page = (...classes) => ({ documentElement: { classList: { contains: (name) => classes.includes(name) } } });
  const renderer = { getContext: () => stage.gl, state: { buffers: { color: { reset() {}, setMask() {} } }, setBlending() {} } };
  const list = { ...packTexts(['v', 'a']), states: [state()], programs: [[0, 1, 'position', 0]], photo: 1 };
  const open = (options = '') => openReadyMade({ renderer, list, msaa: 4, options: new URLSearchParams(options) });
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    globalThis.document = page();
    assert.equal(open(), null, 'the player sees the game');
    assert.equal(globalThis.__fcReadyMade, undefined);
    globalThis.document = page('loading-photo');
    assert.equal(open('photoWork=0'), null, 'the gate does nothing behind the photo');
    const made = open();
    assert.ok(made, 'behind the loading photo');
    await made.here; made.clear();
  } finally { if (before) Object.defineProperty(globalThis, 'document', before); else delete globalThis.document; }
});
