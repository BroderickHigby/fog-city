// Canvases and number pictures on a phone: far ones small, unseen ones off the graphics chip, the page's own copy untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasTexture, DataTexture, Texture } from 'three';
import { CANVAS_FAR_M, CANVAS_NEAR_M, HIDDEN_MS, PER_READING, STILL_MS, createCanvasCopies } from './canvas-copies.js';

class Canvas {
  constructor(width, height) { this.width = width; this.height = height; this.drawn = []; }
  getContext() { return { drawImage: (image, x, y, w, h) => this.drawn.push([image, w, h]) }; }
}

function phone(t) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'HTMLCanvasElement');
  globalThis.HTMLCanvasElement = Canvas;
  t.after(() => { if (before) Object.defineProperty(globalThis, 'HTMLCanvasElement', before); else delete globalThis.HTMLCanvasElement; });
  const known = new Map(); // texture -> what three keeps for it
  const uploads = [];
  const renderer = {
    properties: { has: (o) => known.has(o), get: (o) => { if (!known.has(o)) known.set(o, {}); return known.get(o); } },
    // (as three does it: nothing without a new version, and dispose() forgets the texture)
    initTexture(texture) {
      const own = renderer.properties.get(texture);
      if (texture.version === 0 || own.version === texture.version) return;
      Object.assign(own, { version: texture.version, __webglTexture: {}, width: texture.image.width });
      uploads.push([texture.name, texture.image.width, texture.image.height]);
      if (!own.heard) { own.heard = true; texture.addEventListener('dispose', () => known.delete(texture)); }
    },
  };
  const copies = createCanvasCopies(renderer, { makeCanvas: () => new Canvas(1, 1) });
  let clock = 0;
  return {
    copies, uploads,
    size: (texture) => (known.get(texture)?.__webglTexture ? known.get(texture).width : 0),
    /** The game draws a frame with these textures. */
    draw: (...textures) => { for (const x of textures) renderer.initTexture(x); },
    /** One reading of the scene: [texture, metres] for each wearer. */
    read(seconds, ...worn) { clock += seconds * 1000; for (const [x, d] of worn) copies.saw(x, d); copies.read(clock); },
  };
}
const sign = (name, width = 1024, height = 512) => { const texture = new CanvasTexture(new Canvas(width, height)); texture.name = name; return texture; };
const FAR = CANVAS_FAR_M + 1, NEAR = CANVAS_NEAR_M - 1, STILL = STILL_MS / 1000, GONE = HIDDEN_MS / 1000;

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
