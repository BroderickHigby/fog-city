// Lists of numbers packed without loss: every bit comes back, in small steps, and never from a list that changed meanwhile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PIECE_BYTES, REPEATS, loadListPacker, rowBytes } from './sleep-lists.js';

const packer = await loadListPacker();
const bytes = (list) => new Uint8Array(list.buffer, list.byteOffset, list.byteLength);
const pack = (list, item) => { const job = packer.begin(list, item); let steps = 1; while (!packer.step(job)) steps++; return { job, steps }; };

/** A wall's corners, their directions, colors and corner numbers, as the city's builders write them. */
const corners = (n) => Float32Array.from({ length: n * 3 }, (_, i) => [Math.floor(i / 12) * .37 - 811.25, (i % 7) * 2.6 + .1, 4102.5 + (i % 3)][i % 3]);
/** Walls as two triangles each: the first and the third corner are said twice. */
const walls = (n) => Float32Array.from({ length: n * 18 }, (_, i) => { const wall = Math.floor(i / 18), corner = [0, 1, 2, 0, 2, 3][Math.floor(i / 3) % 6], x = Math.sin(wall) * 900 + (corner % 3 ? 7.31 : 0), z = Math.cos(wall * 1.7) * 700; return [x, corner > 1 ? 14.2 + wall % 5 : 0, z][i % 3]; });
const triangles = (n, Type) => Type.from({ length: n * 3 }, (_, i) => { const t = Math.floor(i / 3), q = (t >> 1) * 4; return q + (t & 1 ? [0, 2, 3] : [0, 1, 2])[i % 3]; });
const noise = (n) => { let s = 7; return Uint32Array.from({ length: n }, () => (s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0)); };

test('a row is a corner, or one or two triangles, and always something the coder takes', () => {
  assert.equal(rowBytes(4, 3), 12); assert.equal(rowBytes(4, 1), 4); assert.equal(rowBytes(4, 16), 64);
  assert.equal(rowBytes(2, 3), 12, 'two triangles of 16-bit numbers'); assert.equal(rowBytes(1, 3), 12); assert.equal(rowBytes(1, 1), 4); assert.equal(rowBytes(1, 28), 28);
  assert.equal(rowBytes(4, 100), 4, 'too long for one row');
  for (const size of [1, 2, 4, 8]) for (let item = 1; item < 80; item++) { const row = rowBytes(size, item); assert.ok(row % 4 === 0 && row >= 4 && row <= 256, `${size} x ${item}: ${row}`); }
});

test('every list comes back bit for bit, whatever its numbers are', () => {
  const odd = new Float32Array(noise(3001).buffer); // (every kind of bits, NaN of many kinds and -0 with them)
  odd[5] = -0; odd[6] = NaN; odd[7] = Infinity; odd[8] = 1e-45;
  const large = corners(9000), middle = large.subarray(300, 24000);
  const lists = [
    ['corners', corners(20001), 3], ['pairs', Float32Array.from({ length: 9002 }, (_, i) => i / 512), 2], ['single numbers', new Float32Array(4097).fill(.4), 1], ['sixteen in a row', corners(4000).slice(0, 11200), 16],
    ['triangles in 16 bits', triangles(7001, Uint16Array), 3], ['triangles in 32 bits', triangles(30000, Uint32Array), 3], ['short directions', Int16Array.from({ length: 16 * 700 }, (_, i) => (i * 977 % 65536) - 32768), 16],
    ['bytes', Uint8Array.from({ length: 28 * 333 + 3 }, (_, i) => i * 31), 28], ['a length that fills no row', Uint8Array.from({ length: 4099 }, (_, i) => i), 1], ['any bits', odd, 3], ['a part of a larger list', middle, 3],
    ['walls', walls(5000), 3], ['one corner said again and again', new Float32Array(30000).fill(12.5), 3], ['one row', new Float32Array([1, 2, 3]), 3], ['less than a row', new Uint8Array([9, 8, 7]), 1],
  ];
  for (const [name, list, item] of lists) {
    const before = bytes(list).slice(), packed = packer.finish(pack(list, item).job, { worth: Infinity });
    assert.ok(packed, name);
    assert.deepEqual(bytes(list), before, `${name}: packing changes nothing`);
    const again = packer.open(packed);
    assert.equal(again.constructor, list.constructor, name); assert.equal(again.length, list.length, name);
    assert.deepEqual(bytes(again), before, name);
    assert.notEqual(again.buffer, list.buffer);
    assert.deepEqual(bytes(packer.open(packed)), before, `${name}: a second time`);
  }
});

test('a city shape takes much less room, and a list that packing does not make smaller is left alone', () => {
  const list = corners(40000), packed = packer.finish(pack(list, 3).job);
  assert.ok(packed.bytes < list.byteLength * .5, `${packed.bytes} of ${list.byteLength}`);
  assert.equal(packed.bytes, packed.pieces.reduce((s, p) => s + p.rows.byteLength + (p.tells?.byteLength ?? 0), 0) + (packed.tail?.byteLength ?? 0));
  const index = triangles(40000, Uint32Array);
  assert.ok(packer.finish(pack(index, 3).job).bytes < index.byteLength * .3);
  assert.equal(packer.finish(pack(noise(30000), 1).job), null, 'random bits stay as they are');
});

test('a corner that was said a few corners before is left out', () => {
  const list = walls(8000), packed = packer.finish(pack(list, 3).job);
  const said = packed.pieces.reduce((s, p) => s + p.kept, 0);
  assert.ok(said < list.length / 3 * .68, `${said} of ${list.length / 3}`);
  // Rows of every width that come again after every distance, and just too far back.
  let s = 5; const next = (n) => (s = Math.imul(s ^ (s >>> 13), 0x5bd1e995) + 0x3c6ef372 >>> 0) % n;
  for (const width of [1, 2, 3, 4, 7, 16, 64]) {
    const list = new Uint32Array(width * 3000);
    for (let i = 0; i < 3000; i++) {
      const back = next(3) ? 1 + next(REPEATS + 3) : 0;
      for (let j = 0; j < width; j++) list[i * width + j] = back && back <= i ? list[(i - back) * width + j] : next(1 << 20);
      if (back && next(4) === 0) list[i * width + width - 1] ^= 1; // (the same but for its last number)
    }
    const packed = packer.finish(pack(list, width).job, { worth: Infinity });
    assert.deepEqual(packer.open(packed), list, `${width} numbers in a row`);
    assert.ok(packed.pieces[0].kept < Math.min(3000, packed.step / packed.row) * .75);
  }
});

test('the work can stop after every piece', () => {
  const list = corners(60000), { steps } = pack(list, 3);
  assert.equal(steps, Math.ceil(list.byteLength / (Math.floor(PIECE_BYTES / 12) * 12)));
  assert.ok(steps > 10);
  assert.equal(pack(corners(3), 3).steps, 1);
});

test('a list that somebody writes to while it is packed is not taken', () => {
  for (const [where, value] of [[0, 5], [9000, -.5], [170000, 12]]) {
    const list = corners(60000), job = packer.begin(list, 3);
    for (let i = 0; i < 9; i++) packer.step(job);
    list[where] = value; // (some of these are in pieces that are packed already)
    while (!packer.step(job));
    const packed = packer.finish(job), done = where * 4 < 9 * Math.floor(PIECE_BYTES / 12) * 12;
    if (done) assert.equal(packed, null, `a change at ${where}`);
    else assert.equal(packer.open(packed)[where], value, `a change at ${where}, before its piece was packed`);
  }
});

test('the numbers can be checked again when they come back', () => {
  const list = corners(30000), packed = packer.finish(pack(list, 3).job), again = packer.open(packed);
  assert.equal(packer.same(packed, again), true);
  again[777] += 1;
  assert.equal(packer.same(packed, again), false);
});
