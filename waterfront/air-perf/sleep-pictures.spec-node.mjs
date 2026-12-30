// Pictures that the page has painted itself sleep packed: every pixel comes back, and the game finds its own canvas as long as it holds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasTexture } from 'three';
import { PIECE_BYTES, loadListPacker } from './sleep-lists.js';
import { STRIP_BYTES, createPictureSleep, show } from './sleep-pictures.js';
import { Canvas, painter } from './painted.fixture.mjs';

const packer = await loadListPacker();
const STILL = 30000;

function page(t, { check = false } = {}) {
  const hands = painter(t), made = [], clock = { t: 1000, step: 0 };
  const pictures = createPictureSleep({ makeCanvas: () => { const c = new Canvas(); made.push(c); return c; }, now: () => (clock.t += clock.step) });
  pictures.sleepWith(packer, { check });
  const night = (source) => { pictures.offer([source], STILL, clock.t); let turns = 0; while (pictures.sleepy()) { pictures.sleep(1e9); turns++; } return turns; };
  /** A frame with time for one step. */
  const one = () => { clock.step = 1; pictures.sleep(1e-9); clock.step = 0; };
  /** As many of them as there is something to do. */
  const all = () => { let n = 0; while (pictures.sleepy()) { one(); n++; } return n; };
  return { ...hands, pictures, made, clock, night, one, all };
}
/** A sign: letters in two colors on one of its own, with soft edges and a clear border. */
function sign(width, height, seed = 1) {
  const canvas = new Canvas(width, height), pen = canvas.getContext('2d');
  pen.fill(20, 90 + seed, 60, 255, 2, 2, width - 4, height - 4);
  for (let x = 6; x + 9 < width; x += 11) { pen.fill(240, 236, 220, 255, x, Math.floor(height / 3), 5, Math.ceil(height / 4)); pen.fill(240, 236, 220, 40 + (x * seed) % 200, x + 5, Math.floor(height / 3), 1, Math.ceil(height / 4)); }
  return new CanvasTexture(canvas);
}
const pixels = (canvas) => canvas.kept.slice();

test('a picture sleeps in a small part of its room, and comes back pixel by pixel in a new canvas', (t) => {
  const { pictures, collect, night, made } = page(t);
  for (const [width, height] of [[1024, 512], [768, 2304], [333, 217], [2048, 186], [200, 200]]) {
    const texture = sign(width, height, width % 7), canvas = texture.image, before = pixels(canvas);
    night(texture.source);
    const own = pictures.asleep(texture.source);
    assert.deepEqual([own.width, own.height], [width, height]);
    assert.ok(own.bytes < width * height * 4 * .2, `${own.bytes} of ${width * height * 4}`);
    assert.deepEqual(pixels(canvas), before, 'packing changes nothing');
    collect(canvas); made.length = 0;
    const again = texture.image;
    assert.equal(pictures.asleep(texture.source), undefined);
    assert.notEqual(again, canvas); assert.deepEqual(made, [again]);
    assert.deepEqual([again.width, again.height], [width, height]);
    assert.deepEqual(pixels(again), before);
    assert.equal(texture.image, again, 'from then on it is the picture of the texture');
    assert.ok(Object.getOwnPropertyDescriptor(texture.source, 'data').writable);
  }
});

test('every color at every opacity comes back', (t) => {
  const { collect, night } = page(t), canvas = new Canvas(256, 256), pen = canvas.getContext('2d');
  // (a column for each opacity, a row for each color as the canvas keeps it)
  for (let a = 0; a < 256; a++) for (let c = 0; c < 256; c++) pen.fill(Math.min(255, Math.round(Math.min(c, a) * 255 / Math.max(a, 1))), 255 - a, c, a, a, c, 1, 1);
  const texture = new CanvasTexture(canvas), before = pixels(canvas);
  night(texture.source); collect(canvas);
  assert.deepEqual(pixels(texture.image), before);
});

test('while somebody holds the canvas or its pen, he and the texture have the same one', (t) => {
  const { pictures, forget, night, made } = page(t);
  const board = sign(640, 320), canvas = board.image;
  night(board.source);
  canvas.getContext('2d').fill(255, 0, 0, 255, 40, 40, 100, 20); // (the game draws on it, and says so afterwards)
  board.needsUpdate = true;
  assert.equal(board.image, canvas);
  // (Safari's engine: the pen alone is held, and the page's name for the canvas behind it is gone)
  const other = sign(640, 320), pen = other.image.getContext('2d'), its = other.image;
  night(other.source); forget(its);
  assert.equal(other.image, pen.canvas);
  assert.deepEqual([pictures.info().woken, made.length], [2, 0]);
});

test('what the game draws or replaces while it is packed stays awake', (t) => {
  const { pictures, clock } = page(t);
  const drawn = sign(1024, 1024), replaced = sign(1024, 1024), other = new Canvas(64, 64);
  for (const [texture, change] of [[drawn, () => { drawn.image.getContext('2d').fill(1, 2, 3); drawn.needsUpdate = true; }], [replaced, () => { replaced.image = other; }]]) {
    pictures.offer([texture.source], STILL, clock.t);
    clock.step = 1; pictures.sleep(6); clock.step = 0;
    assert.ok(pictures.sleepy(), 'it is under way');
    change();
    while (pictures.sleepy()) pictures.sleep(1e9);
    assert.equal(pictures.asleep(texture.source), undefined);
  }
  assert.equal(replaced.image, other);
  assert.equal(pictures.info().slept, 0);
});

test('a source that sleeps takes another picture', (t) => {
  const { pictures, night } = page(t), texture = sign(400, 300), other = new Canvas(64, 64);
  night(texture.source);
  texture.image = other;
  assert.equal(texture.image, other); assert.equal(pictures.asleep(texture.source), undefined);
});

test('a picture that packing does not make smaller stays as it is, and is not tried again', (t) => {
  const { pictures, night, clock } = page(t), canvas = new Canvas(300, 300);
  let s = 9; const any = (most) => (s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0) % most;
  for (let i = 0; i < canvas.kept.length; i += 4) { const a = 128 + any(128); for (let k = 0; k < 3; k++) canvas.kept[i + k] = any(a + 1); canvas.kept[i + 3] = a; } // (every color and opacity by chance)
  const texture = new CanvasTexture(canvas);
  night(texture.source);
  assert.equal(texture.image, canvas); assert.equal(pictures.info().notWorth, 1);
  clock.t += 1e9; pictures.offer([texture.source], STILL, clock.t);
  assert.ok(!pictures.sleepy());
});

test('a canvas without a pen, or one that nobody may read, is left alone', (t) => {
  const { pictures, night, clock } = page(t), deep = sign(300, 300), foreign = sign(300, 300);
  deep.image.getContext = () => null; foreign.image.foreign = true;
  for (const texture of [deep, foreign]) { night(texture.source); clock.t += 1e9; pictures.offer([texture.source], STILL, clock.t); assert.ok(!pictures.sleepy()); assert.ok(texture.image.width === 300); }
  assert.equal(pictures.info().slept, 0);
});

test('packing stops when its time in the frame is over, and goes on in the next one', (t) => {
  const { pictures, clock } = page(t), texture = sign(1024, 2048), strips = 1024 * 2048 * 4 / STRIP_BYTES, steps = strips * (1 + STRIP_BYTES / PIECE_BYTES);
  pictures.offer([texture.source], STILL, clock.t);
  clock.step = .5; // (each step takes half a millisecond of this clock)
  assert.ok(pictures.sleep(4) <= 4);
  let frames = 1; while (pictures.sleepy()) { assert.ok(pictures.sleep(4) <= 4); frames++; }
  clock.step = 0;
  assert.ok(pictures.asleep(texture.source)); assert.equal(pictures.asleep(texture.source).strips.length, strips);
  assert.ok(frames >= steps / 8, `${frames} frames for ${steps} steps`);
  assert.equal(pictures.sleep(4), 0);
});

test('one that was woken rests longer each time before it sleeps again', (t) => {
  const { pictures, clock } = page(t), texture = sign(400, 300);
  const sleepsAfter = (ms) => { clock.t += ms; pictures.offer([texture.source], STILL, clock.t); while (pictures.sleepy()) pictures.sleep(1e9); return Boolean(pictures.asleep(texture.source)); };
  assert.ok(sleepsAfter(0)); void texture.image;
  assert.ok(!sleepsAfter(STILL)); assert.ok(sleepsAfter(STILL)); void texture.image;
  assert.ok(!sleepsAfter(STILL * 3)); assert.ok(sleepsAfter(STILL));
});

test('a picture is opened for one use, a strip at a time, and sleeps on', (t) => {
  const { pictures, collect, night, made, all } = page(t), texture = sign(1024, 2048), { source } = texture, canvas = source.data, before = pixels(canvas), strips = 1024 * 2048 * 4 / STRIP_BYTES;
  /** The picture that a use gets, and after how many steps. */
  const get = (look = pixels) => { let got; pictures.order([{ source, use: (it) => { got = look(it); } }]); const steps = all(); return [got, steps]; };
  assert.deepEqual(get((it) => it), [canvas, 1], 'awake: its canvas');
  night(source);
  assert.deepEqual(get((it) => it), [canvas, 1], 'the game holds it');
  collect(canvas); made.length = 0;
  for (let i = 0; i < 2; i++) assert.deepEqual(get(), [before, strips + 1]);
  assert.throws(() => get(() => { throw new Error('lost'); }), /lost/);
  assert.equal(pictures.sleepy(), false, 'one that fails is not tried again and again');
  assert.equal(made.length, 1, 'one canvas for all of them');
  assert.deepEqual([made[0].width, made[0].height], [1, 1], 'and its memory goes at once');
  assert.ok(pictures.asleep(source)); assert.deepEqual([pictures.info().woken, pictures.info().lent], [0, 3]);
});

test('the newest list of orders counts, its first picture first, and one that is half open goes on', (t) => {
  const { pictures, collect, night, made, one, all } = page(t), [a, b] = [sign(1024, 2048), sign(1024, 2048, 3)], before = [a, b].map((x) => pixels(x.image)), used = [];
  const order = (name, { source }) => ({ source, use: (it) => used.push([name, pixels(it)]) });
  for (const x of [a, b]) { const canvas = x.image; night(x.source); collect(canvas); }
  made.length = 0;
  pictures.order([order('a', a), order('b', b)]); one(); one();
  pictures.order([order('b', b), order('a, later', a)]); // (both are wanted still)
  assert.equal(all(), 2 * 5 - 2);
  assert.deepEqual(used.map(([name]) => name), ['a, later', 'b']); assert.deepEqual(used.map(([, it]) => it), before);
  used.length = 0;
  pictures.order([order('a', a)]); one();
  pictures.order([]);
  assert.equal(pictures.sleepy(), false); assert.deepEqual([made[0].width, made[0].height], [1, 1]);
  assert.equal(all(), 0); assert.equal(used.length, 0);
});

test('a picture that wakes while it is opened is used as it is now', (t) => {
  const { pictures, collect, night, made, one, all } = page(t), texture = sign(1024, 2048), { source } = texture, old = source.data;
  night(source); collect(old); made.length = 0;
  let got = null;
  pictures.order([{ source, use: (it) => { got = it; } }]);
  one(); one();
  const canvas = texture.image; canvas.getContext('2d').fill(1, 2, 3, 255, 0, 0, 9, 9); // (the game draws on it)
  all();
  assert.equal(got, canvas); assert.equal(pictures.info().lent, 0);
  assert.deepEqual(made.map((it) => it === canvas ? 'its own' : it.width), [1, 'its own']);
});

test('one that is ordered without a use is awake from then on, in a canvas of its own', (t) => {
  const { pictures, collect, night, made, all } = page(t), [a, b] = [sign(1024, 2048), sign(400, 300, 3)], before = [a, b].map((x) => pixels(x.image));
  for (const x of [a, b]) { const canvas = x.image; night(x.source); collect(canvas); }
  made.length = 0;
  pictures.order([{ source: a.source }]);
  assert.equal(all(), 5);
  assert.equal(pictures.asleep(a.source), undefined); assert.equal(a.image, made[0]); assert.deepEqual(pixels(a.image), before[0]);
  let got; pictures.order([{ source: b.source, use: (it) => { got = [it, pixels(it)]; } }]); all();
  assert.equal(got[0], made[1], 'the next one is opened on another'); assert.deepEqual(got[1], before[1]); assert.deepEqual(pixels(a.image), before[0]);
  assert.equal(pictures.info().woken, 0);
  night(a.source);
  assert.ok(pictures.asleep(a.source), 'and it need not rest longer than others before it sleeps again');
  pictures.order([{ source: a.source }]); all(); // (the game still holds its canvas)
  assert.equal(pictures.asleep(a.source), undefined); assert.equal(a.image, made[0]);
});

test('orders come before packing', (t) => {
  const { pictures, clock, all } = page(t), [a, b] = [sign(400, 300), sign(400, 300, 3)], used = [];
  pictures.offer([a.source], STILL, clock.t);
  pictures.order([{ source: b.source, use: () => used.push(Boolean(pictures.asleep(a.source))) }]);
  all();
  assert.deepEqual(used, [false]); assert.ok(pictures.asleep(a.source));
});

test('a source shows another picture for the time of one use only', (t) => {
  const { pictures, collect, night } = page(t), texture = sign(400, 300), canvas = texture.image, before = pixels(canvas), small = new Canvas(100, 75);
  assert.equal(show(texture.source, small, () => texture.image), small); assert.equal(texture.image, canvas);
  night(texture.source); collect(canvas);
  assert.equal(show(texture.source, small, () => texture.image), small);
  assert.throws(() => show(texture.source, small, () => { throw new Error('lost'); }), /lost/);
  assert.ok(pictures.asleep(texture.source));
  assert.deepEqual(pixels(texture.image), before);
});

test('the check finds a picture that comes back changed', (t) => {
  const { pictures, collect, night } = page(t, { check: true }), good = sign(400, 300), bad = sign(400, 300, 5);
  for (const texture of [good, bad]) { const canvas = texture.image; night(texture.source); collect(canvas); }
  void good.image; assert.equal(pictures.info().wrong, 0);
  const { strips } = pictures.asleep(bad.source); strips[0].pieces[0].rows[strips[0].pieces[0].rows.length - 1] ^= 1;
  void bad.image; assert.equal(pictures.info().wrong, 1);
});
