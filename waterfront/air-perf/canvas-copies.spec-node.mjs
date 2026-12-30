// Canvases and number pictures on a phone: far ones small, unseen ones off the graphics chip, the page's own copy untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasTexture, DataTexture, Texture } from 'three';
import { CANVAS_AHEAD_M, CANVAS_FAR_M, CANVAS_NEAR_M, HIDDEN_MS, PER_READING, STILL_MS, SURE_MS, createCanvasCopies } from './canvas-copies.js';
import { createChip } from './chip.fixture.mjs';
import { createPictureSleep } from './sleep-pictures.js';
import { loadListPacker } from './sleep-lists.js';
import * as painted from './painted.fixture.mjs';

class Canvas {
  constructor(width, height) { this.width = width; this.height = height; this.drawn = []; }
  getContext() { return { drawImage: (image, x, y, w, h) => this.drawn.push([image, w, h]) }; }
}

function phone(t, { pictures = null, makeCanvas = () => new Canvas(1, 1) } = {}) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'HTMLCanvasElement');
  if (!pictures) globalThis.HTMLCanvasElement = Canvas;
  t.after(() => { if (before) Object.defineProperty(globalThis, 'HTMLCanvasElement', before); else delete globalThis.HTMLCanvasElement; });
  const { renderer, uploads, size, pixels } = createChip(), copies = createCanvasCopies(renderer, { makeCanvas, pictures });
  let clock = 0;
  return {
    copies, uploads, size,
    /** What the chip has of it. */
    chip: pixels,
    /** The game draws a frame with these textures. */
    draw: (...textures) => { for (const x of textures) renderer.initTexture(x); },
    /** One reading of the scene: [texture, metres] for each wearer. */
    read(seconds, ...worn) { clock += seconds * 1000; for (const [x, d] of worn) copies.saw(x, d); copies.read(clock); },
  };
}
const sign = (name, width = 1024, height = 512) => { const texture = new CanvasTexture(new Canvas(width, height)); texture.name = name; return texture; };
const FAR = CANVAS_FAR_M + 1, NEAR = CANVAS_NEAR_M - 1, AHEAD = CANVAS_AHEAD_M - 1, STILL = STILL_MS / 1000, GONE = HIDDEN_MS / 1000, SURE = SURE_MS / 1000;

test('a far canvas goes to the chip at a quarter of its size, and whole again when the player comes', (t) => {
  const { copies, uploads, size, draw, read } = phone(t);
  const far = sign('far'), canvas = far.image;
  draw(far);
  read(0, [far, FAR]);
  assert.equal(size(far), 1024, 'the game may still be drawing on it');
  read(STILL, [far, FAR]);
  assert.equal(size(far), 256);
  assert.deepEqual(uploads, [['far', 1024, 512], ['far', 256, 128]]);
  assert.equal(far.image, canvas, 'the page keeps its canvas');
  assert.deepEqual([canvas.width, canvas.height], [1024, 512]);
  assert.equal(copies.info().small, 1);
  // (between the two distances nothing changes)
  read(1, [far, (CANVAS_FAR_M + CANVAS_NEAR_M) / 2]); draw(far);
  assert.equal(size(far), 256);
  read(1, [far, NEAR]); draw(far);
  assert.equal(size(far), 1024);
  assert.equal(uploads.length, 3);
});

test('the nearest wearer counts, and textures of one canvas change together', (t) => {
  const { size, draw, read } = phone(t);
  const one = sign('one'), two = one.clone();
  two.needsUpdate = true;
  draw(one, two);
  read(0, [one, FAR], [two, 10]);
  read(STILL, [one, FAR], [two, 10]);
  assert.deepEqual([size(one), size(two)], [1024, 1024]);
  read(1, [one, FAR], [two, FAR]);
  assert.deepEqual([size(one), size(two)], [256, 256]);
  read(1, [one, FAR], [two, NEAR]); draw(one, two);
  assert.deepEqual([size(one), size(two)], [1024, 1024]);
});

test('a clone whose wearer has left the scene does not hold the others at the small size', (t) => {
  const { copies, size, draw, read } = phone(t), one = sign('one'), two = one.clone();
  two.needsUpdate = true;
  draw(one, two);
  read(0, [one, FAR], [two, FAR]); read(STILL, [one, FAR], [two, FAR]);
  assert.deepEqual([size(one), size(two)], [256, 256]);
  read(1, [one, NEAR]); draw(one); // (its wearer went without a word: three still counts it)
  assert.equal(size(one), 1024);
  read(1, [one, FAR]); read(STILL, [one, FAR]);
  assert.equal(size(one), 256);
  one.needsUpdate = true; copies.changed(one); draw(one); // (a chip refuses the whole picture in the room of the small one)
  assert.equal(size(one), 1024);
});

test('a clone that came between two readings holds the small copy for one reading more', (t) => {
  const { size, draw, read } = phone(t), one = sign('one'), late = one.clone();
  draw(one);
  read(0, [one, FAR]); read(STILL, [one, FAR]);
  late.version = 1; draw(late); // (it takes what the chip has)
  assert.equal(size(late), 256);
  read(1, [one, NEAR]); draw(one);
  read(1, [one, NEAR], [late, NEAR]); draw(one, late);
  assert.deepEqual([size(one), size(late)], [1024, 1024]);
});

test('a canvas that the game draws again goes up whole, and small again when it has been still', (t) => {
  const { copies, size, draw, read } = phone(t);
  const board = sign('board');
  draw(board);
  read(0, [board, FAR]);
  read(STILL, [board, FAR]);
  assert.equal(size(board), 256);
  board.needsUpdate = true; copies.changed(board); // (texture-gate.js calls it from the setter)
  assert.equal(size(board), 0, 'the small copy has no room for the new picture');
  draw(board);
  assert.equal(size(board), 1024);
  read(1, [board, FAR]);
  read(STILL - 1, [board, FAR]);
  assert.equal(size(board), 1024);
  read(1, [board, FAR]);
  assert.equal(size(board), 256);
});

test('a picture that nothing shown wears leaves the chip, and comes back whole with its next draw', (t) => {
  const { copies, size, draw, read } = phone(t);
  const hidden = sign('hidden'), numbers = new DataTexture(new Uint8Array(256 * 256 * 4), 256, 256);
  numbers.needsUpdate = true;
  draw(hidden, numbers);
  read(0, [hidden, Infinity], [numbers, Infinity]);
  read(GONE - 1, [hidden, Infinity], [numbers, Infinity]);
  assert.deepEqual([size(hidden), size(numbers)], [1024, 256]);
  read(1, [hidden, Infinity], [numbers, Infinity]);
  assert.deepEqual([size(hidden), size(numbers)], [0, 0]);
  assert.deepEqual([copies.info().away, copies.info().left], [2, 2]);
  draw(hidden, numbers); read(1, [hidden, 5], [numbers, 5]);
  assert.deepEqual([size(hidden), size(numbers)], [1024, 256]);
  assert.equal(copies.info().away, 0);
});

test('a picture that a draw asks for while nothing shown wears it stays from then on', (t) => {
  const { size, draw, read } = phone(t);
  const own = sign('a shader uses it too');
  draw(own);
  read(0, [own, Infinity]); read(GONE, [own, Infinity]);
  assert.equal(size(own), 0);
  draw(own); read(1, [own, Infinity]); read(GONE, [own, Infinity]); read(GONE, [own, Infinity]);
  assert.equal(size(own), 1024);
  // (its wearer was shown while the scene was read, and hidden in what was noted before: the next reading knows better)
  read(1, [own, 5]); read(1, [own, Infinity]); read(GONE, [own, Infinity]);
  assert.equal(size(own), 0);
});

test('one that the game lets go and draws again counts as whole', (t) => {
  const { copies, size, draw, read } = phone(t), board = sign('board');
  draw(board);
  read(0, [board, FAR]); read(STILL, [board, FAR]);
  assert.equal(size(board), 256);
  board.dispose(); read(1, [board, FAR]);
  assert.equal(copies.info().small, 0);
  draw(board); read(1, [board, FAR]);
  assert.deepEqual([size(board), copies.info().small], [256, 1]);
});

test('only a few change at once, the nearest first', (t) => {
  const { size, draw, read } = phone(t);
  const all = Array.from({ length: 5 }, (_, i) => sign(`sign ${i}`));
  draw(...all);
  read(0, ...all.map((x) => [x, FAR])); read(STILL, ...all.map((x) => [x, FAR]));
  assert.equal(all.filter((x) => size(x) === 256).length, PER_READING);
  read(1, ...all.map((x) => [x, FAR])); read(1, ...all.map((x) => [x, FAR]));
  assert.equal(all.filter((x) => size(x) === 256).length, 5);
  read(1, ...all.map((x, i) => [x, 100 - i])); draw(...all);
  assert.deepEqual(all.map(size), [256, 256, 256, 1024, 1024]);
});

test('what the page cannot send again, and what is small already, is left alone', (t) => {
  const { size, draw, read } = phone(t);
  const spent = new DataTexture(new Uint8Array(256 * 256 * 4), 256, 256), tiny = sign('tiny', 128, 128), file = new Texture({ width: 1024, height: 1024 }), waiting = sign('never drawn');
  spent.needsUpdate = file.needsUpdate = true;
  draw(spent, tiny, file);
  spent.source.data = { data: null, width: 256, height: 256 }; spent.source.dataReady = false; // (src/render/crowd-avatar-compact.ts lets the numbers go)
  for (const d of [FAR, Infinity]) { read(0, [spent, d], [tiny, d], [file, d], [waiting, d]); read(STILL, [spent, d], [tiny, d], [file, d], [waiting, d]); }
  assert.deepEqual([size(spent), size(tiny), size(file), size(waiting)], [256, 128, 1024, 0]);
});

// --- the page's own canvas sleeps (sleep-pictures.js) ---
async function sleepers(t) {
  const hands = painted.painter(t), clock = { t: 0 }, woken = [];
  const makeCanvas = () => new painted.Canvas(), pictures = createPictureSleep({ makeCanvas, now: () => clock.t });
  pictures.sleepWith(await loadListPacker(), { check: true });
  pictures.watch((source) => woken.push(source));
  const game = phone(t, { pictures, makeCanvas });
  const board = (name, color) => { const canvas = new painted.Canvas(1024, 512); canvas.getContext('2d').fill(...color); canvas.getContext('2d').fill(250, 250, 250, 255, 100, 200, 60, 80); const texture = new CanvasTexture(canvas); texture.name = name; return texture; };
  return {
    ...game, ...hands, pictures, woken, board,
    /** One reading of the scene, and all the frames that its work takes. */
    read(seconds, ...worn) { clock.t += seconds * 1000; game.read(seconds, ...worn); while (pictures.sleepy()) pictures.sleep(1e9); },
    /** The page clears its memory: what nobody in the game holds is gone. */
    clear(...canvases) { for (const canvas of canvases) hands.collect(canvas); },
  };
}

test('a canvas sleeps when the game has left it alone, and no reading of the scene wakes it', async (t) => {
  const { copies, size, draw, read, clear, woken, board } = await sleepers(t), sign = board('sign', [20, 90, 60]), canvas = sign.image;
  draw(sign);
  read(0, [sign, 50]); read(STILL - 1, [sign, 50]);
  assert.ok(!copies.sleeps(sign.source), 'the game may still be drawing on it');
  read(1, [sign, 50]); clear(canvas);
  assert.ok(copies.sleeps(sign.source));
  for (let i = 0; i < 4; i++) { read(5, [sign, 50]); draw(sign); }
  assert.deepEqual([woken.length, size(sign), copies.info().asleep, copies.info().asleepMB], [0, 1024, 1, 2.1]);
  assert.ok(copies.info().packedMB < .2);
});

test('one that sleeps goes small and whole again without waking, and the chip gets the same pixels', async (t) => {
  const { copies, uploads, size, chip, draw, read, clear, woken, board } = await sleepers(t), asleep = board('asleep', [20, 90, 60]), awake = board('awake', [20, 90, 60]), canvas = asleep.image, whole = canvas.kept.slice();
  draw(asleep, awake);
  read(0, [asleep, 50]); read(STILL, [asleep, 50]); clear(canvas);
  assert.ok(copies.sleeps(asleep.source));
  read(1, [asleep, FAR]);
  assert.equal(size(asleep), 256);
  read(1, [asleep, NEAR]);
  assert.equal(size(asleep), 1024, 'at once, not with its next draw');
  assert.deepEqual(chip(asleep), whole);
  draw(asleep);
  assert.deepEqual(uploads.filter(([name]) => name === 'asleep'), [['asleep', 1024, 512], ['asleep', 256, 128], ['asleep', 1024, 512]]);
  assert.ok(copies.sleeps(asleep.source)); assert.equal(woken.length, 0);
});

test('one that sleeps is opened before it leaves the chip, and a small copy waits there for its next draw', async (t) => {
  const { copies, size, chip, draw, read, clear, woken, board } = await sleepers(t), sign = board('sign', [200, 20, 60]), canvas = sign.image, whole = canvas.kept.slice();
  draw(sign);
  read(0, [sign, 50]); read(STILL, [sign, 50]); clear(canvas);
  assert.ok(copies.sleeps(sign.source));
  read(1, [sign, Infinity]); read(GONE, [sign, Infinity]);
  assert.deepEqual([size(sign), copies.sleeps(sign.source)], [1024, false]);
  read(1, [sign, Infinity]);
  assert.deepEqual([size(sign), copies.info().away], [0, 1]);
  read(SURE - 1, [sign, Infinity]);
  assert.equal(size(sign), 0, 'a shader may still draw it');
  for (let i = 0; i < 4; i++) read(GONE, [sign, Infinity]);
  assert.deepEqual([size(sign), copies.info().away, copies.info().small, copies.sleeps(sign.source)], [256, 1, 1, true]);
  draw(sign); // (its wearer is shown again)
  assert.equal(size(sign), 256);
  read(1, [sign, 50]); draw(sign);
  assert.equal(size(sign), 1024); assert.deepEqual(chip(sign), whole);
  assert.ok(copies.sleeps(sign.source)); assert.deepEqual([woken.length, copies.info().wrong], [0, 0]);
});

test('one that a shader draws though nothing shown wears it is not opened by that draw, and stays whole', async (t) => {
  const { copies, size, chip, draw, read, clear, woken, board } = await sleepers(t), sign = board('sign', [200, 20, 60]), canvas = sign.image, whole = canvas.kept.slice();
  draw(sign);
  read(0, [sign, 50]); read(STILL, [sign, 50]); clear(canvas);
  read(1, [sign, Infinity]);
  for (let i = 0; i < 40; i++) { read(2, [sign, Infinity]); draw(sign); }
  assert.deepEqual([size(sign), woken.length], [1024, 0]); assert.deepEqual(chip(sign), whole);
  assert.equal(copies.info().left, 1, 'it left once, and was asked for');
  assert.ok(copies.sleeps(sign.source), 'the chip has it: the page need not keep it');
});

test('one that is small already keeps its small copy when nothing shown wears it any more', async (t) => {
  const { copies, uploads, size, draw, read, clear, woken, board } = await sleepers(t), sign = board('sign', [200, 20, 60]), canvas = sign.image;
  draw(sign);
  read(0, [sign, FAR]); read(STILL, [sign, FAR]); read(1, [sign, FAR]); clear(canvas);
  assert.deepEqual([size(sign), copies.sleeps(sign.source)], [256, true]);
  for (let i = 0; i < 4; i++) read(GONE, [sign, Infinity]);
  assert.deepEqual([size(sign), copies.sleeps(sign.source), uploads.length, copies.info().left], [256, true, 2, 0]);
  read(1, [sign, 50]); draw(sign);
  assert.deepEqual([size(sign), woken.length], [1024, 0]);
});

test('one that no draw has asked for yet has a small copy on the chip before it sleeps, and goes whole when the player is near', async (t) => {
  const { copies, uploads, size, chip, draw, read, clear, woken, board } = await sleepers(t);
  const behind = board('behind', [20, 90, 60]), beside = board('beside', [20, 90, 60]), hidden = board('hidden', [20, 90, 60]), canvases = [behind.image, beside.image, hidden.image], whole = behind.image.kept.slice();
  const at = (d) => [[behind, d], [beside, 40], [hidden, Infinity]];
  read(0, ...at(NEAR)); read(STILL - 1, ...at(NEAR));
  assert.equal(uploads.length, 0);
  read(1, ...at(NEAR)); read(1, ...at(NEAR)); clear(...canvases);
  assert.deepEqual(uploads.map(([name, width]) => [name, width]).sort(), [['behind', 256], ['beside', 1024], ['hidden', 256]]);
  for (const texture of [behind, beside, hidden]) assert.ok(copies.sleeps(texture.source), texture.name);
  draw(behind, beside, hidden); read(1, ...at(NEAR)); read(GONE, ...at(NEAR));
  assert.deepEqual([size(behind), uploads.length], [256, 3], 'it is sharp enough from there');
  read(1, ...at(AHEAD)); draw(behind);
  assert.equal(size(behind), 1024); assert.deepEqual(chip(behind), whole);
  read(1, ...at(NEAR)); read(1, ...at(FAR)); read(1, ...at(NEAR));
  assert.equal(size(behind), 1024, 'from then on it is like the others');
  assert.equal(woken.length, 0);
});

test('one that the game itself reads wakes, and rests longer the second time', async (t) => {
  const { copies, draw, read, clear, woken, board } = await sleepers(t), sign = board('sign', [200, 20, 60]), whole = sign.image.kept.slice();
  draw(sign);
  read(0, [sign, 50]); read(STILL, [sign, 50]); clear(sign.source.data);
  assert.deepEqual(sign.image.kept, whole);
  assert.equal(woken.length, 1);
  read(1, [sign, 50]); read(STILL, [sign, 50]);
  assert.ok(!copies.sleeps(sign.source), 'it rests longer the second time');
  read(STILL, [sign, 50]);
  assert.ok(copies.sleeps(sign.source));
  assert.equal(copies.info().wrong, 0);
});

test('the game draws on one that sleeps: its own canvas goes up', async (t) => {
  const { copies, size, chip, draw, read, board } = await sleepers(t), sign = board('sign', [20, 90, 60]), canvas = sign.image;
  draw(sign);
  read(0, [sign, FAR]); read(STILL, [sign, FAR]); read(1, [sign, FAR]);
  assert.deepEqual([size(sign), copies.sleeps(sign.source)], [256, true]);
  canvas.getContext('2d').fill(1, 2, 3, 255, 10, 10, 30, 30);
  assert.equal(sign.image, canvas); sign.needsUpdate = true; copies.changed(sign); // (texture-gate.js calls it from the setter)
  draw(sign);
  assert.equal(size(sign), 1024); assert.deepEqual(chip(sign), canvas.kept);
});

test('a canvas of which the game has not said that it is finished stays awake', async (t) => {
  const { copies, read, board } = await sleepers(t), sign = board('sign', [20, 90, 60]);
  sign.version = sign.source.version = 0;
  read(0, [sign, 50]); read(STILL * 3, [sign, 50]);
  assert.ok(!copies.sleeps(sign.source));
});
