import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLinkQueue, MOST, MOST_IN_PLAY } from './link-queue.mjs';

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

/** Safari's engine: a question stops the page until the browser has made all it was given, one after the other, `each` ms long.
 *  page.busy: ms that each question waits for something else as well (pictures, the chip); page.odd: only the next one. */
function safari(t, { each, known }) {
  const page = { t: 1000, stops: [], reads: [], busy: 0, odd: 0 }, sent = [];
  t.mock.method(performance, 'now', () => page.t);
  const wait = () => { const done = Math.max(page.t, sent.at(-1)?.done ?? 0) + page.busy + page.odd; page.odd = 0; if (done > page.t) { page.stops.push(done - page.t); page.t = done; } };
  const gl = { compileShader() {}, getAttachedShaders: () => [], linkProgram(p) { p.at = page.t; p.done = Math.max(page.t, sent.at(-1)?.done ?? 0) + each; sent.push(p); } };
  const queue = createLinkQueue({ gl, known, read: (p) => { wait(); page.t += 5; page.reads.push(p.name); } });
  const make = (name) => { const program = {}; let ready = false; gl.linkProgram(program); const p = { name, program, isReady() { if (!ready) wait(); return ready ||= page.t >= program.done; }, getUniforms: wait, getAttributes: wait }; queue.adopt(p); return p; };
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

test('a slow browser gets as many as it makes in half a second, a quick one twelve, and the page has as long for its own work as the last question took', (t) => {
  for (const [each, longest, most] of [[3, 50, MOST], [95, 600, 6], [400, 1600, 1]]) {
    const { page, sent, queue, all } = safari(t, { each }), lots = [], from = page.t;
    all(60);
    while (sent.length < 60) { page.t += 16; const had = sent.length; queue.turn({ restMs: 30 }); if (sent.length > had) lots.push(sent.length - had); }
    const stood = page.stops.reduce((ms, s) => ms + s, 0), all60 = page.t - from;
    assert.ok(Math.max(0, ...page.stops) <= longest && stood < all60 * .55, `${each}: ${page.stops}, ${stood} of ${all60} ms`);
    assert.ok(each < 95 || all60 < 60 * (each + 5) * 1.1, `the browser hardly ever has nothing to do: ${all60} ms`);
    assert.equal(lots.at(-2), most, `${each}: ${lots}`);
    t.mock.restoreAll();
  }
});

/** A start with twenty programs behind the photo, then a while of a drive in which nothing new comes. new(n): so many new ones, and how long until all are read. */
function driving(t, how) {
  const it = safari(t, how), { page, queue, all } = it, step = () => { page.t += 16; queue.turn({ restMs: 200, readMs: 3, drive: true }); };
  all(20);
  while (page.reads.length < 20) { page.t += 16; queue.turn({ restMs: 30 }); }
  for (let i = 0; i < 200; i++) step();
  page.stops.length = 0; it.perFrame = [];
  it.new = (n) => { const from = page.t, end = page.reads.length + n; all(n); while (page.reads.length < end && page.t < from + 60000) { const had = page.reads.length; step(); it.perFrame.push(page.reads.length - had); } return page.t - from; };
  return Object.assign(it, { step });
}

test('there in a drive few go at once: no question waits long, few wait at all, and programs that lie in the store all come soon', (t) => {
  for (const [each, longest, times, all26] of [[3, 1, 0, 2500], [95, 120, 1, 3500], [250, 60, 3, 9000], [400, 210, 3, 13500]]) {
    const { page, sent, open, perFrame, new: more } = driving(t, { each }), ms = more(26);
    assert.ok(Math.max(0, ...page.stops) <= longest && page.stops.length <= times, `${each}: ${page.stops}`);
    assert.ok(ms < all26, `${each}: ${ms} ms`); assert.equal(Math.max(...perFrame), 1, 'one is read in a frame');
    assert.equal(open(), 0); assert.equal(sent.length, 46);
    t.mock.restoreAll();
  }
});

test('there nothing keeps them away in a drive for long: not a question that waited for something else, nor a page that stood in the background', (t) => {
  for (const [what, before, longest] of [
    ['one question waits half a second for something else', ({ page }) => { page.odd = 500; }, 6000],
    ['each question waits a little for something else', ({ page }) => { page.busy = 40; }, 7000],
    ['the page is away for a while, with one on its way', ({ page, all, sent, step }) => { all(1); while (sent.length < 21) step(); page.t += 20000; page.odd = 40; }, 6000],
  ]) {
    const it = driving(t, { each: 95 });
    before(it);
    const ms = it.new(20);
    assert.ok(ms < longest, `${what}: ${ms} ms`);
    t.mock.restoreAll();
  }
});

test('there a drive does not wait for the programs that went out before it either: its first question comes when they must be done, and never do more than 4 go at once', (t) => {
  for (const each of [40, 95, 250]) for (const odd of [0, 40]) { // (odd: that question waits for something else)
    const { page, sent, queue, all, open } = safari(t, { each }), lots = [];
    all(60);
    while (sent.length < 30) { page.t += 16; queue.turn({ restMs: 30 }); }
    const had = page.reads.length, from = page.t, step = () => { const n = sent.length; page.t += 16; queue.turn({ restMs: 200, readMs: 3, drive: true }); lots.push(sent.length - n); };
    assert.ok(open() > 0, 'the photo goes, and the browser has work');
    page.stops.length = 0; page.odd = odd;
    while (page.reads.length === had) step();
    assert.deepEqual(page.stops, odd ? [odd] : [], String(each));
    assert.ok(page.t - from < 650 + odd);
    for (let i = 0; i < 300; i++) step();
    assert.ok(Math.max(...lots) <= MOST_IN_PLAY, `${each}: ${lots.filter(Boolean)}`);
    t.mock.restoreAll();
  }
});

test('there one that somebody else reads is done: nothing waits for the row any more, and the row does not read it again', (t) => {
  const known = [], { page, queue, make } = safari(t, { each: 95, known: (p) => known.push(p.name) }), p = make('of a draw');
  assert.ok(queue.waits(p)); p.getUniforms();
  assert.deepEqual([queue.waits(p), known, queue.flying], [false, ['of a draw'], 0]);
  for (let i = 0; i < 40; i++) { page.t += 16; queue.turn({ restMs: 30 }); }
  assert.deepEqual(page.reads, []);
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
