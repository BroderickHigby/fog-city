import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoPrograms, createFirstLooks } from './behind-photo.mjs';

/** A program as three.js has it; `asked`: how often somebody went to the graphics process for its uniforms. */
const program = (name, linked = true) => ({ name, linked, asked: 0, program: {}, usedTimes: 1, isReady() { return this.linked; }, getUniforms() { this.asked++; return { of: name }; }, getAttributes() {} });
/** three.js's draw, as far as it matters here: it asks for the uniforms first, then it draws. */
const drawWith = (p, log) => () => { p.getUniforms(); log.push(p.name); };
const setup = (allowed = Infinity) => { const pace = { left: allowed, noted: 0 }; return { pace, log: [], photo: createPhotoPrograms({ may: () => pace.left-- > 0, note: () => { pace.noted++; } }) }; };

test('a picture leaves out what is not read, asks nothing, and draws it once it was read ahead', () => {
  const { photo, log } = setup(), a = program('a');
  photo.watch(a);
  assert.equal(photo.draw('view', drawWith(a, log)), false);
  photo.picture();
  assert.deepEqual([a.asked, log, photo.ready()], [0, [], false]);
  photo.readAhead(10);
  assert.deepEqual([a.asked, photo.ready(), photo.isRead(a)], [1, true, true]);
  assert.equal(photo.draw('view', drawWith(a, log)), true);
  photo.picture();
  assert.deepEqual([log, photo.left, photo.ready()], [['a'], 0, false]);
});

test('the pace hears what a new program is for: what the picture needs is not counted like what stands out of view', () => {
  const heard = [], photo = createPhotoPrograms({ may: (kind) => heard.push(kind) > 0 }), log = [], all = ['a', 'b', 'c', 'd'].map((n) => program(n));
  for (const p of all) photo.watch(p); photo.readAhead(10);
  for (const [i, kind] of ['view', 'shadow', 'needed', 'aside'].entries()) assert.equal(photo.draw(kind, drawWith(all[i], log)), true);
  assert.deepEqual(heard, ['view', 'shadow', 'needed', 'aside']);
});

test('a program that is still being linked is not read, and nothing waits for it', () => {
  const { photo, log } = setup(), a = program('a', false), b = program('b');
  photo.watch(a); photo.watch(b);
  for (const p of [a, b]) photo.draw('view', drawWith(p, log));
  photo.picture(); photo.readAhead(10);
  assert.deepEqual([a.asked, b.asked], [0, 1]);
  a.linked = true;
  photo.readAhead(10);
  assert.equal(a.asked, 1);
});

test('a picture brings as many new programs as the pace allows, the next one the rest', () => {
  const { photo, pace, log } = setup(2), all = ['a', 'b', 'c'].map((n) => program(n));
  for (const p of all) photo.watch(p);
  photo.readAhead(10);
  assert.deepEqual(all.map((p) => photo.draw('view', drawWith(p, log))), [true, true, false]);
  photo.picture();
  assert.equal(photo.ready(), true, 'the third one can come with the next picture');
  pace.left = 2;
  assert.deepEqual(all.map((p) => photo.draw('view', drawWith(p, log))), [true, true, true]);
  assert.equal(pace.left, 1, 'only a new one counts');
});

test('a missing shadow is told apart from a missing thing, and is over when it is drawn or its program is gone', () => {
  const { photo, log } = setup(), a = program('a'), b = program('b');
  photo.watch(a); photo.watch(b);
  photo.draw('shadow', drawWith(a, log)); photo.draw('view', drawWith(b, log)); photo.picture();
  assert.equal(photo.lacksShadows(), true);
  photo.readAhead(10); photo.draw('shadow', drawWith(a, log));
  assert.equal(photo.lacksShadows(), false, 'drawn');
  const c = program('c'); photo.watch(c); photo.draw('shadow', drawWith(c, log)); photo.picture();
  assert.equal(photo.lacksShadows(), true);
  c.program = undefined;
  assert.equal(photo.lacksShadows(), false, 'three let it go');
});

test('a photograph for a far tree is drawn at once, whatever the pace says', () => {
  const { photo, pace, log } = setup(0), a = program('a');
  photo.watch(a);
  drawWith(a, log)();
  assert.deepEqual([log, pace.noted, photo.left], [['a'], 1, 0]);
});

test('reading stops when its time is up, and what the last picture left out comes first', () => {
  let t = 0;
  const photo = createPhotoPrograms({ may: () => true, now: () => t++ }), all = ['a', 'b', 'c', 'd'].map((n) => program(n));
  for (const p of all) photo.watch(p);
  photo.draw('view', drawWith(all[3], [])); photo.picture();
  photo.readAhead(2);
  assert.deepEqual(all.map((p) => p.asked), [1, 0, 0, 1]);
});

test('those that are made elsewhere: nobody reads them here, and a picture comes when all that the last one lacked are made', () => {
  const { photo, log } = setup(), [a, b, c] = ['a', 'b', 'c'].map((n) => program(n));
  for (const p of [a, b]) { photo.watch(p); photo.draw('view', drawWith(p, log)); }
  photo.picture(); photo.readAhead(10, () => true);
  assert.deepEqual([a.asked, b.asked, photo.ready()], [0, 0, false]);
  photo.known(a);
  assert.equal(photo.ready(), false);
  photo.known(b);
  assert.equal(photo.ready(), true);
  assert.deepEqual([a, b].map((p) => photo.draw('view', drawWith(p, log))), [true, true]);
  photo.picture();
  assert.equal(photo.ready(), false);
  photo.watch(c); photo.watch(a); // (one of the game's own is read as soon as it can be: it does not wait for the others)
  for (const p of [a, c]) photo.draw('view', drawWith(p, log));
  photo.picture(); photo.readAhead(10, (p) => p === a);
  assert.deepEqual([c.asked, photo.ready()], [1, true]);
});

test('in a drive only what the last picture left out is read, and it is drawn once its program is linked', () => {
  const { photo, log } = setup(), a = program('a', false), b = program('b');
  photo.watch(a); photo.watch(b);
  const next = () => { photo.picture(); photo.readAhead(4, undefined, []); return photo.draw('shadow', drawWith(a, log)); };
  assert.deepEqual([next(), next(), a.asked], [false, false, 0]);
  a.linked = true;
  assert.deepEqual([next(), a.asked, b.asked, log], [true, 2, 0, ['a']]);
  assert.equal(photo.stats.drawn, 1);
});

test('any other error of a draw goes on its way', () => {
  const { photo } = setup();
  assert.throws(() => photo.draw('view', () => { throw new Error('no shape'); }), /no shape/);
});

test('when the photo goes every program answers for itself again', () => {
  const { photo, log } = setup(0), a = program('a'), own = a.getUniforms;
  photo.watch(a);
  assert.notEqual(a.getUniforms, own);
  photo.end();
  assert.equal(a.getUniforms, own);
  assert.equal(photo.draw('view', drawWith(a, log)), true);
});

test('behind the start menu a picture draws new things for a short time, and the next picture goes on; what was drawn once always comes', () => {
  let now = 0, asked = false;
  const looks = createFirstLooks({ off: () => asked, most: 30, now: () => now });
  const things = Array.from({ length: 10 }, (_, i) => ({ i })), ready = new Set(things.slice(1));
  /** A picture: what it had. */
  const picture = (cost = 8) => {
    const had = [];
    for (const thing of things) if (looks.may(thing) && looks.draw(thing, () => { now += cost; return ready.has(thing); })) had.push(thing.i);
    looks.picture();
    return had;
  };
  assert.deepEqual(picture(), [1, 2, 3], 'the first one had no program, and counts all the same');
  assert.equal(looks.left, true);
  assert.deepEqual(picture(), [1, 2, 3, 4, 5, 6], 'what came before costs nothing of the time');
  ready.add(things[0]);
  assert.deepEqual(picture(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(looks.left, false, 'nothing is left');
  things.push({ i: 10 }, { i: 11 }); for (const thing of things) ready.add(thing);
  assert.deepEqual(picture(40), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(looks.left, true);
  asked = true; things.push({ i: 12 }, { i: 13 }); for (const thing of things) ready.add(thing);
  assert.deepEqual(picture(40), Array.from({ length: 14 }, (_, i) => i), 'from the press on all of it');
  assert.equal(looks.left, false);
});
