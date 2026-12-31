import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLinkQueue, MOST } from './link-queue.mjs';

/** A graphics context that writes down what reaches the browser, and three.js's way to make a program with it. */
function stage(how = {}) {
  const calls = [], gl = {
    compileShader(s) { calls.push(`compile ${s.name}`); }, linkProgram(p) { calls.push(`link ${p.name}`); }, getAttachedShaders: (p) => p.shaders,
  };
  const queue = createLinkQueue({ gl, ...how }), linked = new Set();
  const make = (name) => {
    const shaders = [{ name: `${name}.v` }, { name: `${name}.f` }], own = { name, shaders };
    for (const s of shaders) gl.compileShader(s);
    gl.linkProgram(own);
    const p = { program: own, uses: 0, isReady: () => linked.has(name), getUniforms: () => { p.uses++; return `${name} uniforms`; }, getAttributes: () => `${name} attributes` };
    queue.adopt(p);
    return p;
  };
  return { calls, gl, queue, linked, make, all: (...names) => queue.making(() => names.map(make)) };
}
const links = (calls) => calls.filter((c) => c.startsWith('link')).map((c) => c.slice(5));

test('before begin() each program goes to the browser at once, as three asked for it', () => {
  const { calls, all, queue } = stage();
  all('a');
  assert.deepEqual(calls, ['compile a.v', 'compile a.f', 'link a']);
  assert.equal(queue.left, 0); assert.equal(queue.flying, 1);
});

test('then they wait, and what somebody misses goes first; the rest in the order in which it came', () => {
  const { calls, all, queue } = stage();
  queue.begin();
  const [a, b, c, d] = all('a', 'b', 'c', 'd');
  assert.deepEqual(calls, []);
  assert.equal(a.isReady(), false);
  queue.want(d, 1); queue.want(c, 2); queue.want(c, 3); // (never back)
  queue.frame(true, 0);
  assert.deepEqual(queue.stats.rows, [0, 1, 1, 2]);
  queue.frame(true, 2);
  assert.deepEqual(calls, ['compile d.v', 'compile d.f', 'link d', 'compile c.v', 'compile c.f', 'link c']);
  queue.frame(true, 2);
  assert.deepEqual(links(calls), ['d', 'c'], 'two are with the browser: no more until one is linked');
  assert.ok(queue.waits(a) && queue.waits(b) && !queue.waits(d));
});

test('what the photo waits for goes at once, however many are with the browser', () => {
  const { calls, all, queue } = stage();
  queue.begin();
  const [, b, c] = all('a', 'b', 'c', 'd');
  queue.want(b, 0); queue.want(c, 0);
  assert.deepEqual(links(calls), ['b', 'c']);
  queue.frame(true, 2);
  assert.deepEqual(links(calls), ['b', 'c'], 'the others wait until those are through');
  assert.deepEqual(queue.stats.rows, [0, 0, 0, 2]);
});

test('with `inTurn` what the photo waits for only goes before the others: no more at once than a frame allows', () => {
  const { calls, all, queue, linked } = stage({ inTurn: true });
  queue.begin();
  const [, b, c, d] = all('a', 'b', 'c', 'd');
  queue.want(d, 0); queue.want(b, 1); queue.want(c, 0);
  assert.deepEqual(links(calls), []);
  queue.frame(true, 1);
  assert.deepEqual(links(calls), ['d']);
  linked.add('d'); queue.frame(true, 2);
  assert.deepEqual(links(calls), ['d', 'c', 'b']);
});

test('with `inTurn` only the row asks: one that the browser has waits until then, and what is linked is told before more is sent', () => {
  const told = [], { calls, all, queue, linked } = stage({ inTurn: true, linked: (p) => told.push(`${p.program.name} after ${links(calls).length}`) });
  queue.begin();
  const [a, b, c] = all('a', 'b', 'c');
  queue.frame(true, 2);
  linked.add('a').add('b');
  assert.deepEqual([a, b, c].map(queue.waits), [true, true, true]);
  queue.frame(true, 2);
  assert.deepEqual(told, ['a after 2', 'b after 2']);
  assert.deepEqual([a, b, c].map(queue.waits), [false, false, true]);
  assert.deepEqual(links(calls), ['a', 'b', 'c']);
});

test('a frame may leave out what nobody has asked for', () => {
  const { calls, all, queue } = stage();
  queue.begin();
  const [, b, c] = all('a', 'b', 'c');
  queue.want(b, 1); queue.want(c, 2);
  queue.frame(true, 9, 2);
  assert.deepEqual(links(calls), ['b']);
  queue.frame(true, 9);
  assert.deepEqual(links(calls), ['b', 'c', 'a']);
});

test('a linked one makes room, but only a frame that may ask sees that', () => {
  const { calls, all, queue, linked } = stage();
  queue.begin();
  all('a', 'b', 'c');
  queue.frame(true, 1); linked.add('a');
  queue.frame(false, 1);
  assert.deepEqual(links(calls), ['a']);
  queue.frame(true, 1);
  assert.deepEqual(links(calls), ['a', 'b']);
});

test('somebody who uses a waiting program sends it at once, and its functions are its own again', () => {
  const { calls, all, queue, linked } = stage();
  queue.begin();
  const [a] = all('a');
  const before = a.getUniforms;
  assert.equal(a.getUniforms(), 'a uniforms');
  assert.deepEqual(links(calls), ['a']);
  assert.notEqual(a.getUniforms, before);
  linked.add('a');
  assert.equal(a.isReady(), true); assert.equal(a.getAttributes(), 'a attributes'); assert.equal(a.uses, 1);
  assert.equal(queue.stats.now, 1);
});

test("somebody else's way round getUniforms stays (behind-photo.mjs)", () => {
  const { all, queue } = stage();
  queue.begin();
  const [a] = all('a');
  const own = a.getUniforms, outer = a.getUniforms = function () { return own.call(this); };
  a.getUniforms();
  assert.equal(a.getUniforms, outer);
});

test('a program that is not one of three.js goes as it always did, and so does one that three makes at a draw', () => {
  const { calls, gl, queue, make } = stage();
  queue.begin();
  gl.linkProgram({ name: 'raw', shaders: [] });
  make('drawn');
  assert.deepEqual(links(calls), ['raw', 'drawn']);
  queue.making(() => gl.linkProgram({ name: 'lost', shaders: [] }));
  assert.deepEqual(links(calls), ['raw', 'drawn', 'lost']);
});

test('a waiting program that three let go never reaches the browser and does not stop the others', () => {
  const { calls, all, queue } = stage();
  queue.begin();
  const [a] = all('a', 'b');
  a.program = undefined;
  queue.frame(true);
  assert.deepEqual(links(calls), ['b']);
  assert.equal(queue.left, 0);
});

test(`${MOST} at once, unless said otherwise`, () => {
  const { calls, all, queue } = stage();
  queue.begin();
  all(...Array.from({ length: 30 }, (_, i) => `p${i}`));
  queue.frame(true);
  assert.equal(links(calls).length, MOST);
});
