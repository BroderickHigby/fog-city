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

/** Safari's engine: a question stops the page until the browser has made all it was given, one after the other, `each` ms long. */
function safari(t, { each }) {
  const page = { t: 1000, stops: [], reads: [] }, sent = [];
  t.mock.method(performance, 'now', () => page.t);
  const wait = () => { const done = sent.at(-1)?.done ?? 0; if (done > page.t) { page.stops.push(done - page.t); page.t = done; } };
  const gl = { compileShader() {}, getAttachedShaders: () => [], linkProgram(p) { p.at = page.t; p.done = Math.max(page.t, sent.at(-1)?.done ?? 0) + each; sent.push(p); } };
  const queue = createLinkQueue({ gl, read: (p) => { wait(); page.t += 5; page.reads.push(p.name); } });
  const make = (name) => { const program = {}; let ready = false; gl.linkProgram(program); const p = { name, program, isReady() { if (!ready) wait(); return ready ||= page.t >= program.done; } }; queue.adopt(p); return p; };
  queue.begin();
  const all = (n) => queue.making(() => Array.from({ length: n }, (_, i) => make(i)));
  return { page, sent, queue, all, make, open: () => sent.filter((p) => p.done > page.t).length };
}

test("Safari's engine: what the photo waits for only goes before the others, and one question a turn is all", (t) => {
  const { page, sent, queue, all } = safari(t, { each: 95 }), list = all(20);
  queue.want(list[19], 0); queue.want(list[2], 1); queue.want(list[17], 0);
  assert.equal(sent.length, 0);
  queue.turn({ restMs: 30 });
  assert.deepEqual([19, 17, 2, 0].map((i) => sent.indexOf(list[i].program)), [0, 1, 2, 3]);
  assert.equal(sent.length, 4, 'a few find out how quick the browser is');
  assert.ok(list.every(queue.waits));
  page.t += 40; queue.turn({ restMs: 30 });
  assert.deepEqual(page.reads, [19, 17, 2, 0]);
  assert.equal(page.stops.length, 1, 'one question for all, and the reading waits for nothing');
  assert.equal(list.filter(queue.waits).length, 16);
  assert.equal(sent.length, 10, 'as many as it makes in half a second');
});

test('nobody else asks there about a program that the browser still has: three does it every 10 ms for what it compiles', (t) => {
  const { page, queue, all, make } = safari(t, { each: 95 }), list = [...all(30), make('of a draw')], from = page.t;
  while (page.reads.length < 31 && page.t < from + 20000) { page.t += 10; queue.turn({ restMs: 30 }); page.t += 5; for (const p of list) if (p.isReady()) assert.ok(page.reads.includes(p.name)); }
  const stood = page.stops.reduce((ms, s) => ms + s, 0);
  assert.ok(stood < (page.t - from) * .6, `${stood} of ${page.t - from} ms`);
  assert.ok(list.every((p) => p.isReady()));
});

test('a slow browser gets as many as it makes in half a second, a quick one twelve', (t) => {
  for (const [each, longest, most] of [[3, 50, MOST], [95, 600, 6], [400, 1600, 1]]) {
    const { page, sent, queue, all } = safari(t, { each }), lots = [];
    all(60);
    while (sent.length < 60) { page.t += 16; const had = sent.length; queue.turn({ restMs: 30 }); if (sent.length > had) lots.push(sent.length - had); }
    assert.ok(Math.max(0, ...page.stops) <= longest, `${each}: ${page.stops}`);
    assert.equal(lots.at(-2), most, `${each}: ${lots}`);
    t.mock.restoreAll();
  }
});

test('there the page has as long for its own work as the last question took', (t) => {
  const { page, sent, queue, all } = safari(t, { each: 95 });
  all(120);
  const from = page.t;
  while (sent.length < 120) { page.t += 16; queue.turn({ restMs: 30 }); }
  const stood = page.stops.reduce((ms, s) => ms + s, 0);
  assert.ok(Math.max(...page.stops) <= 600);
  assert.ok(stood < (page.t - from) * .55, `${stood} of ${page.t - from} ms`);
  assert.ok(page.t - from < 108 * (95 + 5) * 1.1, `the browser hardly ever has nothing to do: ${page.t - from} ms`);
});

test('there in a drive few go at once: no question waits long, and programs that lie in the store all come soon', (t) => {
  for (const [each, longest, all26] of [[95, 120, 4500], [3, 1, 2000]]) {
    const { page, sent, queue, all, open } = safari(t, { each });
    for (let i = 0; i < 200; i++) { page.t += 16; queue.turn({ restMs: 200, readMs: 3, drive: true }); } // (a while in which nothing new comes says nothing about the next)
    all(26);
    const from = page.t, reads = [];
    for (let had = 0; page.reads.length < 26 && page.t < from + 20000; had = page.reads.length) { page.t += 16; queue.turn({ restMs: 200, readMs: 3, drive: true }); reads.push(page.reads.length - had); }
    assert.ok(Math.max(0, ...page.stops) <= longest, `${each}: ${page.stops}`);
    assert.ok(page.t - from < all26, `${each}: ${page.t - from} ms`);
    assert.equal(Math.max(...reads), 1, 'one is read in a frame');
    assert.equal(open(), 0); assert.equal(sent.length, 26);
    t.mock.restoreAll();
  }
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
