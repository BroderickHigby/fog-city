// Shapes on the GPU only: what the page still reads of a freed array, and when its GPU buffer goes.
import { test as run } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as T from 'three';
import { createGeometryRelease, mayFree } from './geometry-release.js';
import { INT_2_10_10_10_REV, UNSIGNED_INT_2_10_10_10_REV, packRows, unpackRows } from './thin-lists.js';
import { dropGeometry, dropShapes } from '../../src/render/drop-geometry.ts';
import { loadListPacker } from './sleep-lists.js';
import { thriftyThree } from '../load-time/three-thrift.mjs';

const packer = await loadListPacker();

// Every test runs with three's own upload code twice: as it comes, and as the built game has it (load-time/three-thrift.mjs).
const source = readFileSync(path.join(path.dirname(createRequire(import.meta.url).resolve('three')), 'three.module.js'), 'utf8');
const uploads = (text) => new Function('gl', `${/^function WebGLAttributes\( gl \) \{[\s\S]*?^\}$/m.exec(text)[0]}\nreturn WebGLAttributes( gl );`);
const WAYS = { 'three.js as it comes': uploads(source), 'the built game': uploads(thriftyThree(source)) };
let way = null;
const test = (name, body) => { for (const which of Object.keys(WAYS)) run(`${name} (${which})`, () => { way = which; return body(); }); };

/** A context with real buffers, and three's list of what it has uploaded there. */
function context() {
  const own = {}, live = new Set(), at = {}, log = { reads: 0, deletes: 0, pointer: null, sent: [] };
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, COPY_READ_BUFFER: 3, ARRAY_BUFFER_BINDING: 11, ELEMENT_ARRAY_BUFFER_BINDING: 12, FLOAT: 5126,
    createBuffer: () => { const b = { bytes: null }; live.add(b); return b; },
    deleteBuffer: (b) => { log.deletes++; live.delete(b); b.bytes = null; },
    bindBuffer: (target, b) => { at[target] = b; },
    bufferData: (target, array) => { log.sent.push(array); at[target].bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength).slice(); },
    bufferSubData: (target, offset, array, start = 0, count = array.length) => { const part = array.subarray(start, start + count); at[target].bytes.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offset); },
    vertexAttribPointer: (...a) => { log.pointer = a; },
    getBufferSubData: (target, offset, out) => { log.reads++; new Uint8Array(out.buffer).set(at[target].bytes.subarray(offset, offset + out.byteLength)); },
    getParameter: (name) => at[name - 10] ?? null,
    isContextLost: () => false,
  };
  const three = {
    draw: (attribute, target = gl.ARRAY_BUFFER) => own.update(attribute, target),
    dispose: (attribute) => own.remove(attribute),
    /** What three knows of the uploaded list. */
    knows: (attribute) => ({ ...own.get(attribute), buffer: null }),
    /** What a shader reads of a list of floats: by the pointer that the context really got. */
    shader(attribute) {
      const { buffer } = own.get(attribute);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(3, attribute.itemSize, gl.FLOAT, false, attribute.itemSize * 4, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      const [index, size, type, normalized, stride, offset] = log.pointer, bytes = buffer.bytes.slice().buffer;
      assert.equal(index, 3); assert.equal(offset, 0);
      if (type === gl.FLOAT) { assert.deepEqual([size, normalized, stride], [attribute.itemSize, false, attribute.itemSize * 4]); return new Float32Array(bytes); }
      assert.deepEqual([size, normalized, stride], [4, true, 4]);
      assert.equal(bytes.byteLength, attribute.count * 4);
      return unpackRows(type === INT_2_10_10_10_REV ? 'normal' : 'color', new Uint32Array(bytes));
    },
  };
  Object.assign(own, WAYS[way](gl));
  return { gl, three, live, log, on: (attribute) => new Float32Array(own.get(attribute).buffer.bytes.slice().buffer), bytes: (attribute) => own.get(attribute).buffer.bytes };
}
/** The module on its own classes (the page's go through three's), a clock the test moves, and arrays the test can have collected. */
function setup(options = {}) {
  class Attribute extends T.BufferAttribute {}
  class Interleaved extends T.InterleavedBuffer {}
  class Shape extends T.BufferGeometry {}
  const c = context(), clock = { t: 0 }, heldValues = [];
  const RealRef = globalThis.WeakRef;
  const collectedMemory = new Set();
  globalThis.WeakRef = class { constructor(o) { this.o = o; } deref() { return collectedMemory.has(this.o) ? undefined : this.o; } };
  const release = createGeometryRelease(c.gl, { minBytes: 16, afterMs: 100, thinAfterMs: 50, restMs: 200, holdMs: 1000, now: () => clock.t, classes: [Attribute, Interleaved], Geometry: Shape, registry: { register: (o, rec) => heldValues.push(rec) }, ...options });
  return { ...c, clock, release, Attribute, Interleaved, Shape, heldValues, collect: (memory) => collectedMemory.add(memory), end: () => { globalThis.WeakRef = RealRef; } };
}
const own = (attribute) => 'value' in Object.getOwnPropertyDescriptor(attribute, 'array');
const numbers = () => new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);

test('an uploaded array goes after its time, and reads back the same numbers from the GPU', () => {
  const s = setup();
  try {
    const a = new s.Attribute(numbers(), 3), memory = a.array.buffer;
    s.three.draw(a);
    s.clock.t = 99; s.release.beat();
    assert.equal(own(a), true, 'kept for its time');
    s.clock.t = 100; s.release.beat();
    assert.equal(own(a), false);
    assert.equal(s.release.lost(), true);
    assert.equal(a.count, 3, 'three draws by the count');
    s.three.draw(a);
    assert.equal(s.log.reads, 0, 'drawing reads nothing back');
    s.collect(memory);
    assert.deepEqual([...a.array], [...numbers()]);
    assert.equal(a.getY(2), 8);
    assert.equal(s.log.reads, 1);
    assert.equal(own(a), true, 'kept for good after one read');
    s.clock.t = 1000; a.needsUpdate = true; s.three.draw(a);
    s.clock.t = 2000; s.release.beat();
    assert.equal(own(a), true);
    assert.equal(s.log.reads, 1);
    assert.equal(s.release.info().held, 0);
    assert.equal(s.release.lost(), false);
  } finally { s.end(); }
});

test('numbers written through another reference to the same memory reach the GPU', () => {
  const s = setup();
  try {
    const memory = numbers(), a = new s.Attribute(memory.subarray(3), 3);
    s.three.draw(a); s.clock.t = 100; s.release.beat();
    assert.equal(own(a), false);
    memory[3] = 40;
    a.needsUpdate = true;
    s.three.draw(a);
    assert.deepEqual([...s.on(a)], [40, 5, 6, 7, 8, 9]);
    assert.equal(s.log.reads, 0, 'the memory was still there');
    assert.equal(a.array.buffer, memory.buffer);
  } finally { s.end(); }
});

test('a write after the array went starts from the numbers on the GPU', () => {
  const s = setup();
  try {
    const a = new s.Attribute(numbers(), 3), memory = a.array.buffer;
    s.three.draw(a); s.clock.t = 100; s.release.beat(); s.collect(memory);
    a.setX(1, 50); a.needsUpdate = true; s.three.draw(a);
    assert.deepEqual([...s.on(a)], [1, 2, 3, 50, 5, 6, 7, 8, 9]);
  } finally { s.end(); }
});

test('a shape that is deleted and drawn again keeps its numbers, and no buffer is left behind', () => {
  const s = setup();
  try {
    const a = new s.Attribute(numbers(), 3), memory = a.array.buffer;
    s.three.draw(a); s.clock.t = 100; s.release.beat(); s.collect(memory);
    s.three.dispose(a);
    assert.equal(s.live.size, 1, 'the buffer waits: its attribute can be used again');
    assert.equal(s.release.info().lingering, 1);
    s.three.draw(a);
    assert.deepEqual([...s.on(a)], [...numbers()]);
    assert.equal(s.live.size, 1, 'the old buffer has gone, the new one is drawn');
    assert.equal(s.release.info().lingering, 0);
    s.three.dispose(a);
    assert.equal(s.live.size, 0);
  } finally { s.end(); }
});

test('a deleted shape nothing can reach any more gives its buffer back', () => {
  const s = setup();
  try {
    const a = new s.Attribute(numbers(), 3);
    s.three.draw(a); s.clock.t = 100; s.release.beat();
    s.three.dispose(a);
    assert.equal(s.live.size, 1);
    assert.equal(s.heldValues.length, 1);
    assert.equal(s.release.info().held, 1);
  } finally { s.end(); }
});

test('a shape dropped for good gives its buffers and its numbers back at once', () => {
  const s = setup();
  try {
    const packed = new s.Interleaved(numbers(), 3), g = new T.BufferGeometry();
    g.setAttribute('position', new s.Attribute(numbers(), 3));
    g.setAttribute('normal', new T.InterleavedBufferAttribute(packed, 3, 0));
    g.setIndex(new s.Attribute(new Uint16Array(30), 1));
    const young = new T.BufferGeometry().setAttribute('position', new s.Attribute(numbers(), 3));
    const group = new T.Group();
    group.add(new T.Mesh(g), new T.Group().add(new T.Mesh(young)));
    const parts = [g.attributes.position, packed, g.index];
    for (const part of parts) s.three.draw(part, part === g.index ? s.gl.ELEMENT_ARRAY_BUFFER : s.gl.ARRAY_BUFFER);
    s.clock.t = 100; s.release.beat();
    assert.equal(s.release.info().held, 3);
    s.three.draw(young.attributes.position); // (its numbers are still in the page)
    let gone = 0;
    for (const shape of [g, young]) shape.addEventListener('dispose', () => { gone++; });
    g.addEventListener('dispose', () => parts.forEach((part) => s.three.dispose(part)));
    young.addEventListener('dispose', () => s.three.dispose(young.attributes.position));
    dropShapes(group);
    assert.equal(gone, 2);
    assert.equal(s.live.size, 0, 'no buffer waits for the garbage collector');
    assert.equal(s.log.reads, 0, 'nothing was read back for it');
    assert.equal(s.release.info().lingering, 0);
    assert.equal(s.release.info().held, 0);
    for (const part of [...parts, young.attributes.position]) assert.equal(part.array.length, 0);
    dropGeometry(g); // (again: nothing left to do)
    assert.equal(s.live.size, 0);
  } finally { s.end(); }
});

test('a shape deleted before its time is not freed, and one waiting for another upload keeps its array', () => {
  const s = setup();
  try {
    const a = new s.Attribute(numbers(), 3), b = new s.Attribute(numbers(), 3);
    s.three.draw(a); s.three.draw(b);
    s.three.dispose(a); b.needsUpdate = true;
    s.clock.t = 100; s.release.beat();
    assert.equal(own(a), true); assert.equal(own(b), true);
    assert.equal(s.release.info().waiting, 0);
    s.three.draw(b); s.clock.t = 200; s.release.beat();
    assert.equal(own(b), false, 'its later upload counts again');
  } finally { s.end(); }
});

test('index and interleaved arrays go too; small, changing and instance arrays stay', () => {
  const s = setup();
  try {
    const index = new s.Attribute(new Uint16Array(30), 1), packed = new s.Interleaved(numbers(), 3);
    s.three.draw(index, s.gl.ELEMENT_ARRAY_BUFFER); s.three.draw(packed);
    s.clock.t = 100; s.release.beat();
    assert.equal(own(index), false); assert.equal(own(packed), false);
    const read = new T.InterleavedBufferAttribute(packed, 3, 0);
    s.collect(packed); // (nothing of this name is collected: the memory is still held)
    assert.equal(read.getZ(1), 6);
    assert.equal(mayFree(new T.BufferAttribute(new Float32Array(3), 3), 16), false);
    assert.equal(mayFree(new T.BufferAttribute(new Float32Array(30), 3).setUsage(T.DynamicDrawUsage), 16), false);
    assert.equal(mayFree(new T.InstancedBufferAttribute(new Float32Array(32), 16), 16), false);
    assert.equal(mayFree(new T.InstancedInterleavedBuffer(new Float32Array(32), 16), 16), false);
    assert.equal(mayFree(new T.BufferAttribute(new Float32Array(30), 3), 16), true);
  } finally { s.end(); }
});

test("another renderer's upload is not taken for this context's", () => {
  const s = setup();
  try {
    const other = context(), a = new s.Attribute(numbers(), 3);
    s.gl.createBuffer(); // (a buffer of this context that no attribute uses: a uniform block's)
    other.three.draw(a);
    s.clock.t = 100; s.release.beat();
    assert.equal(own(a), true, 'its only GPU copy is in the other context');
    s.three.draw(a); s.clock.t = 300; s.release.beat();
    assert.equal(own(a), false);
  } finally { s.end(); }
});

/** Normals in many directions, and colors from black to white. */
const directions = Float32Array.from({ length: 60 }, (_, i) => { const k = Math.floor(i / 3), a = k * 2.4, y = 1 - k / 9.5, r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)][i % 3]; });
const shades = Float32Array.from({ length: 60 }, (_, i) => (i * 7 % 60) / 59);
const near = (a, b, most) => { assert.equal(a.length, b.length); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= most, `${i}: ${v} for ${b[i]}`)); };

test('a normal and a color fit in 4 bytes, and what matters stays exact', () => {
  near(unpackRows('normal', packRows('normal', directions)), directions, .00098);
  near(unpackRows('color', packRows('color', shades)), shades, .00049);
  const exact = new Float32Array([0, 1, 0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 1.00001, 0, 0]);
  near(unpackRows('normal', packRows('normal', exact)), [0, 1, 0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 1, 0, 0], 0);
  near(unpackRows('color', packRows('color', new Float32Array([0, 0, 0, 1, 1, 1]))), [0, 0, 0, 1, 1, 1], 0);
  const grey = unpackRows('color', packRows('color', new Float32Array([.3, .3, .3])));
  assert.equal(grey[0], grey[1]); assert.equal(grey[1], grey[2]);
  // Numbers that a row cannot hold: the list stays as it is, or is pulled into range when its buffer holds rows already.
  for (const bad of [[0, 2, 0], [0, -1.5, 0], [NaN, 0, 1]]) assert.equal(packRows('normal', new Float32Array(bad)), null);
  for (const bad of [[0, 1.2, 0], [-.1, 0, 0], [0, 0, NaN]]) assert.equal(packRows('color', new Float32Array(bad)), null);
  near(unpackRows('normal', packRows('normal', new Float32Array([0, 2, -3]), true)), [0, 1, -1], 0);
  near(unpackRows('color', packRows('color', new Float32Array([1.2, -.1, NaN]), true)), [1, 0, 0], 0);
});

test('normals and colors go to the GPU in 4 bytes a corner, and the shader reads the same numbers', () => {
  const s = setup();
  try {
    const g = new s.Shape(), add = (name, list, size = 3) => { const a = new s.Attribute(list.slice(), size); g.setAttribute(name, a); s.three.draw(a); return a; };
    const normal = add('normal', directions), color = add('color', shades), position = add('position', directions), light = add('light', shades);
    near(s.three.shader(normal), directions, .00098); assert.equal(s.log.pointer[2], INT_2_10_10_10_REV);
    near(s.three.shader(color), shades, .00049); assert.equal(s.log.pointer[2], UNSIGNED_INT_2_10_10_10_REV);
    for (const [a, list] of [[position, directions], [light, shades]]) { near(s.three.shader(a), list, 0); assert.equal(s.log.pointer[2], s.gl.FLOAT); }
    assert.equal(s.release.info().thinSent, 2);
    assert.deepEqual([...normal.array], [...directions], 'the page still has its own numbers');
    const memory = normal.array.buffer;
    s.clock.t = 100; s.release.beat(); s.collect(memory);
    assert.equal(own(normal), false);
    near(normal.array, directions, .00098);
    assert.equal(s.log.reads, 1); assert.equal(own(normal), true);
  } finally { s.end(); }
});

test('a list that waits for its first draw keeps 4 bytes a corner in the page, and none after the draw', () => {
  const s = setup();
  try {
    const g = new s.Shape(), a = new s.Attribute(directions.slice(), 3), memory = a.array.buffer;
    g.setAttribute('normal', a);
    s.clock.t = 49; s.release.beat();
    assert.equal(own(a), true, 'its shape may still be in the making');
    s.clock.t = 50; s.release.beat(); s.collect(memory);
    assert.equal(own(a), false);
    assert.equal(a.count, 20);
    assert.equal(s.release.info().thinKept, 1);
    assert.equal(s.release.info().held, 0, 'its numbers are not on the chip only');
    s.three.draw(a);
    near(s.three.shader(a), directions, .00098);
    assert.equal(own(a), false, 'the numbers that three asked for are gone again');
    assert.equal(s.release.info().thinKept, 0); assert.equal(s.release.info().held, 1);
    assert.equal(s.log.reads, 0);
    s.three.dispose(a); s.three.draw(a); // (deleted, and drawn again)
    near(s.three.shader(a), directions, .00098);
    assert.equal(s.live.size, 1);
  } finally { s.end(); }
});

test('the game reads, changes or replaces a list in its short form as before', () => {
  const s = setup();
  try {
    const make = (list) => { const a = new s.Attribute(list.slice(), 3); new s.Shape().setAttribute('color', a); return a; };
    const read = make(shades), changed = make(shades), other = make(shades), shared = shades.slice(), written = new s.Attribute(shared, 3), sent = make(shades);
    new s.Shape().setAttribute('color', written); s.three.draw(sent);
    const memories = [read, changed, other].map((a) => a.array.buffer);
    s.clock.t = 50; s.release.beat(); memories.forEach(s.collect);
    assert.equal(s.release.info().thinKept, 4, 'one is on the GPU already');
    near(read.array, shades, .00049); assert.equal(read.array, read.array); assert.equal(own(read), true);
    changed.setX(2, .5); changed.needsUpdate = true; s.three.draw(changed);
    const want = shades.slice(); want[6] = .5;
    near(s.three.shader(changed), want, .0005);
    other.array = new Float32Array(60).fill(.25); s.three.draw(other);
    near(s.three.shader(other), new Float32Array(60).fill(.25), .0005);
    shared[0] = 1; s.three.draw(written); // (the page's code still holds this list, so its numbers count)
    assert.ok(s.three.shader(written)[0] === 1);
    s.clock.t = 400; s.release.beat(400); s.release.beat(401);
    assert.equal(own(read), true, 'a list that was read stays');
    // A change of a drawn list goes up whole, also when three names a part of it.
    sent.setXYZ(4, .1, .2, 7); sent.addUpdateRange(12, 3); sent.needsUpdate = true; s.three.draw(sent);
    const after = shades.slice(); after.set([.1, .2, 1], 12);
    near(s.three.shader(sent), after, .0005);
  } finally { s.end(); }
});

test('lists that cannot take the short form go up as they are', () => {
  const s = setup();
  try {
    const ball = directions.slice(), rows = [
      ['normal', new s.Attribute(directions.map((v) => v * 5), 3)], // (longer than 1)
      ['color', new s.Attribute(shades.map((v) => v * 3), 3)], // (brighter than white)
      ['color', new s.Attribute(shades.slice(), 4)],
      ['normal', new s.Attribute(directions.slice(), 3).setUsage(T.DynamicDrawUsage)],
      ['normal', new s.Attribute(ball, 3)], // (a ball: its corners are its normals)
    ];
    for (const [name, a] of rows) {
      const list = a.array.slice(), g = new s.Shape();
      g.setAttribute(name, a);
      if (a.array === ball) g.setAttribute('position', new s.Attribute(ball, 3));
      s.clock.t += 60; s.release.beat(s.clock.t);
      assert.equal(own(a), true);
      s.three.draw(a);
      near(s.three.shader(a), list, 0);
    }
    const first = new s.Shape(); // (the same ball with its corners set first)
    first.setAttribute('position', new s.Attribute(ball, 3)); first.setAttribute('normal', new s.Attribute(ball, 3));
    s.three.draw(first.attributes.normal); near(s.three.shader(first.attributes.normal), ball, 0);
    assert.equal(s.release.info().thinSent, 0); assert.equal(s.release.info().thinKept, 0);
    // An interleaved list that is on the GPU only is not read for its name.
    const packed = new s.Interleaved(numbers(), 3); s.three.draw(packed); s.clock.t += 100; s.release.beat(s.clock.t);
    new s.Shape().setAttribute('normal', new T.InterleavedBufferAttribute(packed, 3, 0));
    assert.equal(own(packed), false); assert.equal(s.release.info().reused, 0);
  } finally { s.end(); }
});

// Shapes that wait long for their first draw sleep packed (sleep-lists.js; issue 600, tests 17 and 18).
const CORNERS = 900;
const some = (Type, item, of) => Type.from({ length: CORNERS * item }, (_, i) => of(Math.floor(i / item), i % item));
const place = () => some(Float32Array, 3, (corner, k) => [Math.floor(corner / 6) * 3.7 - 811.3, corner % 2 * 14.2, 4102.5][k]);
const facing = () => some(Float32Array, 3, (corner, k) => [[0, 0, 1], [1, 0, 0]][Math.floor(corner / 6) % 2][k]);
const tint = () => some(Float32Array, 3, (corner, k) => (Math.floor(corner / 6) % 5 * 3 + k) / 20);
const same = (list, other) => assert.deepEqual(new Uint8Array(list.buffer, list.byteOffset, list.byteLength), new Uint8Array(other.buffer, other.byteOffset, other.byteLength));
/** The same numbers, normals and colors as near as their 4 bytes a corner say them. */
const alike = (list, other) => (other instanceof Float32Array && other.length === CORNERS * 3 ? near(list, other, .001) : same(list, other));
/** A wall with every kind of list that the city's shapes have. */
function wall(s, { drop = [] } = {}) {
  const g = new s.Shape(), lists = { position: [place(), 3], normal: [facing(), 3], color: [tint(), 3], uv: [some(Float32Array, 2, (c, k) => (c % 6 + k) / 8), 2], window: [some(Uint8Array, 4, (c, k) => c % 6 + k), 4] };
  for (const [name, [list, item]] of Object.entries(lists)) if (!drop.includes(name)) g.setAttribute(name, new s.Attribute(list, item));
  const both = new s.Interleaved(some(Float32Array, 8, (c, k) => c % 12 + k / 4), 8);
  g.setAttribute('part', new T.InterleavedBufferAttribute(both, 3, 0)); g.setAttribute('floor', new T.InterleavedBufferAttribute(both, 1, 5));
  g.setIndex(new s.Attribute(some(Uint16Array, 2, (c, k) => c * 2 + k), 1));
  const all = [...Object.keys(lists).filter((name) => !drop.includes(name)).map((name) => g.attributes[name]), both, g.index];
  return { g, all, before: all.map((a) => a.array.slice()), target: (a) => (a === g.index ? s.gl.ELEMENT_ARRAY_BUFFER : s.gl.ARRAY_BUFFER) };
}
/** The game's beats and frames until everything that may sleep does. */
function night(s, ms = 200) {
  s.clock.t += 50; s.release.beat(); // (normals and colors take their short form first)
  s.clock.t += ms - 50; s.release.beat();
  for (let i = 0; i < 400 && s.release.sleepy(); i++) s.release.sleep(1);
}
const asleep = (s) => s.release.info().asleep;

test('a shape that nobody draws sleeps packed, and its first draw sends the same numbers', () => {
  for (const thin of [true, false]) {
    const s = setup({ packer, thin }), plain = setup({ thin });
    try {
      const a = wall(s), b = wall(plain), memories = a.all.map((x) => x.array.buffer);
      s.clock.t = 199; s.release.beat(); s.release.sleep(100);
      assert.equal(asleep(s), 0, 'it rests for its time first');
      s.clock.t = 0; night(s); memories.forEach(s.collect);
      plain.clock.t = 50; plain.release.beat();
      assert.equal(asleep(s), a.all.length);
      for (const x of a.all) assert.equal(own(x), false);
      const { asleepMB, asleepPackedMB } = s.release.info();
      assert.ok(asleepPackedMB < asleepMB / 3, `${asleepPackedMB} of ${asleepMB} MB`);
      assert.equal(s.release.info().held, 0, 'nothing of it is on the chip only');
      assert.equal(a.g.attributes.position.count, CORNERS, 'three draws by the count');
      a.all.forEach((x, i) => {
        s.three.draw(x, a.target(x)); plain.three.draw(b.all[i], b.target(b.all[i]));
        same(s.bytes(x), plain.bytes(b.all[i])); assert.deepEqual(s.three.knows(x), plain.three.knows(b.all[i]));
        assert.equal(own(x), false, 'its numbers are on the chip only from now on');
      });
      assert.equal(asleep(s), 0); assert.equal(s.release.info().held, a.all.length); assert.equal(s.log.reads, 0);
      assert.equal(s.release.info().woken, a.all.length); assert.equal(s.release.info().wokenByReads, 0);
    } finally { s.end(); plain.end(); }
  }
});

test('what waits in its short or packed form goes to the chip without a list of its own in the page', () => {
  if (way !== 'the built game') return; // (plain three.js asks for `array`)
  const s = setup({ packer });
  try {
    const short = new s.Shape(), waits = new s.Attribute(facing(), 3), memory = waits.array.buffer; // (it is drawn before its time to sleep)
    short.setAttribute('normal', waits);
    s.clock.t = 50; s.release.beat(); s.collect(memory);
    s.three.draw(waits);
    same(s.three.shader(waits), facing());
    assert.equal(s.release.info().thinRead, 0); assert.equal(s.release.info().thinKept, 0); assert.equal(s.release.info().held, 1);
    const { all, before, target } = wall(s), memories = all.map((x) => x.array.buffer);
    night(s); memories.forEach(s.collect);
    assert.equal(asleep(s), all.length);
    s.log.sent.length = 0;
    for (const x of all) { s.three.draw(x, target(x)); assert.equal(own(x), false); }
    assert.equal(new Set(s.log.sent.map((list) => list.buffer)).size, 1, 'one memory serves them all');
    assert.equal(asleep(s), 0); assert.equal(s.release.info().woken, all.length); assert.equal(s.release.info().wokenByReads, 0); assert.equal(s.release.info().held, all.length + 1);
    all.forEach((x, i) => alike(x.array, before[i])); // (read back from the chip)
    assert.equal(s.log.reads, all.length);
  } finally { s.end(); }
});

test('another renderer that draws a sleeping shape gets its numbers', () => {
  const s = setup({ packer });
  try {
    const { all, before, target } = wall(s), memories = all.map((x) => x.array.buffer), other = context();
    night(s); memories.forEach(s.collect);
    all.forEach((x, i) => { other.three.draw(x, target(x)); alike(new before[i].constructor(other.bytes(x).slice().buffer), before[i]); });
    all.forEach((x) => s.three.draw(x, target(x)));
    same(s.three.shader(all[1]), before[1]); same(s.bytes(all[0]), before[0]);
  } finally { s.end(); }
});

test('the game reads, changes or replaces a sleeping list as if it had never slept', () => {
  const s = setup({ packer });
  try {
    const { g, all, before, target } = wall(s, { drop: ['normal', 'color'] }), [position, uv, bytes, both, index] = all;
    const memories = all.map((x) => x.array.buffer);
    night(s); memories.forEach(s.collect);
    same(position.array, before[0]); assert.equal(position.array, position.array); assert.equal(own(position), true);
    assert.equal(new T.InterleavedBufferAttribute(both, 1, 5).getX(7), before[3][7 * 8 + 5]);
    assert.equal(s.release.info().wokenByReads, 2);
    uv.setX(3, .125); uv.needsUpdate = true; s.three.draw(uv);
    const want = before[1].slice(); want[6] = .125; same(s.bytes(uv), want);
    bytes.array = new Uint8Array(CORNERS * 4).fill(9); s.three.draw(bytes);
    same(s.bytes(bytes), new Uint8Array(CORNERS * 4).fill(9));
    s.three.draw(index, target(index)); same(s.bytes(index), before[4]);
    assert.equal(asleep(s), 0);
    assert.equal(g.clone().attributes.position.count, CORNERS);
  } finally { s.end(); }
});

test('normals and colors that the game has read, in their short form or asleep, leave the page after their draw like the others', () => {
  for (const sleeping of [false, true]) {
    const s = setup({ packer });
    try {
      const [normal, color] = wall(s, { drop: ['position', 'uv', 'window'] }).all, both = [normal, color], memories = both.map((a) => a.array.buffer);
      if (sleeping) night(s); else { s.clock.t += 50; s.release.beat(); }
      memories.forEach(s.collect);
      assert.deepEqual(both.map(own), [false, false]);
      near(normal.array, facing(), .001); near(color.array, tint(), .0005);
      assert.deepEqual(both.map(own), [true, true]);
      night(s); // (nobody draws them: they rest once more)
      assert.deepEqual(both.map(own), [false, false]);
      assert.equal(normal.getZ(0), 1); assert.ok(Math.abs(color.getY(6) - .2) < .0005);
      const read = both.map((a) => a.array.buffer);
      for (const a of both) s.three.draw(a);
      s.clock.t += 100; s.release.beat(); read.forEach(s.collect);
      assert.deepEqual(both.map(own), [false, false], 'on the chip only');
      near(s.three.shader(normal), facing(), .001); near(s.three.shader(color), tint(), .0005);
      assert.equal(s.release.info().held, 2);
    } finally { s.end(); }
  }
});

test('?geomSleep=check: a list that somebody has written to after it lay down shows, and its new numbers go to the chip', () => {
  const s = setup();
  s.release.sleepWith(packer, { check: true });
  try {
    const { all, target } = wall(s), lists = all.map((a) => a.array), [position, normal] = all;
    night(s); lists.forEach((list) => s.collect(list.buffer));
    assert.equal(asleep(s), all.length);
    for (const a of all.slice(2)) s.three.draw(a, target(a));
    assert.deepEqual([s.release.info().wokenWrong, s.release.info().changedLate], [0, 0]);
    lists[0][4] = 99; lists[1].set([0, 1, 0]);
    s.three.draw(position); assert.equal(normal.getY(0), 1); s.three.draw(normal);
    assert.deepEqual([s.release.info().wokenWrong, s.release.info().changedLate], [0, 2]);
    same(s.bytes(position), lists[0]); near(s.three.shader(normal), lists[1], .001);
  } finally { s.end(); }
});

test('all that one frame spends here is counted together, but for the frames that nobody sees', () => {
  let s = null;
  const slow = (ms, name) => (...args) => { s.clock.t += ms; return packer[name](...args); };
  s = setup({ packer: { ...packer, open: slow(2, 'open'), openOnce: slow(2, 'openOnce'), step: slow(1, 'step') } });
  try {
    const { all, target } = wall(s), memories = all.map((a) => a.array.buffer), draw = (from, to) => { for (const a of all.slice(from, to)) s.three.draw(a, target(a)); };
    night(s); memories.forEach(s.collect);
    assert.equal(asleep(s), all.length); assert.ok(s.release.info().mostMs <= 1, `${s.release.info().mostMs} ms`);
    s.release.sleep(0, false); draw(0, 4); s.release.sleep(0);
    assert.equal(s.release.info().wakeFrameMs, 8); assert.ok(s.release.info().mostMs <= 1);
    draw(4, 5);
    const late = new s.Shape(); late.setAttribute('position', new s.Attribute(place(), 3));
    s.release.sleep(0); assert.equal(s.release.info().mostMs, 2);
    s.clock.t += 200; s.release.beat(); s.release.sleep(3); draw(5, 7); s.release.sleep(0);
    assert.equal(s.release.info().mostMs, 5, 'one step of the packer and two lists that woke');
  } finally { s.end(); }
});

test('a list that the game read and did not change goes back to sleep soon, and nothing is packed for that', () => {
  let steps = 0;
  const s = setup({ packer: { ...packer, step(job) { steps++; return packer.step(job); } }, readMs: 20 });
  try {
    const { all, before } = wall(s), memories = all.map((x) => x.array.buffer), [position, , , uv, , both, index] = all;
    night(s); memories.forEach(s.collect);
    const packed = steps, read = [position, index, both, uv];
    same(position.array, before[0]); index.getX(7); both.array.at(3); uv.setX(3, .125);
    s.clock.t += 19; s.release.beat();
    for (const x of read) assert.equal(own(x), true, 'its reader has some time');
    const reader = position.array;
    s.clock.t += 1; s.release.beat();
    assert.deepEqual(read.map(own), [false, false, false, true], 'the one with another number stays awake');
    assert.equal(steps, packed); assert.equal(asleep(s), all.length - 1);
    assert.equal(position.array.buffer, reader.buffer, 'whoever still holds the list and who asks again have the same one');
    s.clock.t += 20; s.release.beat(); s.collect(reader.buffer);
    s.three.draw(position); same(s.bytes(position), before[0]); s.three.draw(index, s.gl.ELEMENT_ARRAY_BUFFER); same(s.bytes(index), before[6]);
    assert.equal(uv.getX(3), .125);
    night(s);
    assert.equal(own(uv), false, 'it sleeps with its new number after the usual time');
    s.three.draw(uv); const want = before[3].slice(); want[6] = .125; same(s.bytes(uv), want);
  } finally { s.end(); }
});

test('a list that only the game read sleeps again, but not for ever', () => {
  const s = setup({ packer });
  try {
    const g = new s.Shape(), a = new s.Attribute(place(), 3); g.setAttribute('position', a);
    let nights = 0;
    for (let i = 0; i < 12; i++) { const memory = own(a) ? a.array.buffer : null; night(s); if (memory) s.collect(memory); if (asleep(s)) nights++; same(a.array, place()); assert.equal(own(a), true); }
    assert.ok(nights >= 2 && nights < 8, `${nights} times`);
    s.three.draw(a); s.clock.t += 100; s.release.beat();
    assert.equal(own(a), false, 'drawn at last, it goes from the page like any other');
  } finally { s.end(); }
});

test('numbers that somebody still has to read stay in the page until then, but not for ever', () => {
  const s = setup();
  try {
    const wanted = new Set(), lists = [0, 1, 2].map(() => new s.Attribute(numbers(), 3));
    s.release.waitFor((list) => wanted.has(list));
    for (const a of lists) s.three.draw(a);
    wanted.add(lists[0]).add(lists[1]);
    s.clock.t = 100; s.release.beat();
    assert.deepEqual(lists.map(own), [true, true, false]);
    wanted.delete(lists[0]);
    s.clock.t = 150; s.release.beat();
    assert.deepEqual(lists.map(own), [false, true, false], 'it goes once it was read');
    s.clock.t = 1099; s.release.beat();
    assert.deepEqual(lists.map(own), [false, true, false]);
    s.clock.t = 1100; s.release.beat();
    assert.deepEqual(lists.map(own), [false, false, false], 'nobody came for it');
    assert.equal(s.log.reads, 0);
  } finally { s.end(); }
});

test('a shape goes to sleep without the lists that somebody still has to read, and they follow', () => {
  const s = setup();
  try {
    const { g, all } = wall(s), other = wall(s), wanted = new Set([g.attributes.position, g.index]);
    s.release.waitFor((list) => wanted.has(list)); s.release.sleepWith(packer);
    const awake = () => all.filter(own);
    s.clock.t = 60; s.release.beat(); // (their short form)
    s.clock.t = 200; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.deepEqual(awake(), [g.attributes.position, g.index]);
    assert.equal(other.all.some(own), false);
    wanted.delete(g.index);
    s.clock.t = 300; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.deepEqual(awake(), [g.attributes.position]);
    s.clock.t = 1199; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.deepEqual(awake(), [g.attributes.position]);
    s.clock.t = 1200; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.deepEqual(awake(), [], 'nobody came for it');
  } finally { s.end(); }
});

test('who still has to read is asked with the time at which the list came', () => {
  const s = setup();
  try {
    let looked = 0; // (when he last looked for shapes to read)
    const { all } = wall(s), drawn = new s.Attribute(numbers(), 3), asked = [];
    s.release.waitFor((list, at) => { asked.push([list, at]); return at > looked; }); s.release.sleepWith(packer);
    s.clock.t = 30; s.three.draw(drawn);
    s.clock.t = 200; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.equal(own(drawn), true, 'he has not looked since it was drawn');
    assert.deepEqual(asked.find(([list]) => list === drawn), [drawn, 30]);
    assert.equal(all.some(own), false, 'he has looked since they were made');
    looked = 210;
    s.clock.t = 250; s.release.beat();
    assert.equal(own(drawn), false);
    s.clock.t = 260; const late = wall(s);
    s.clock.t = 460; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.equal(late.all.every((x) => own(x) || x === late.g.attributes.normal || x === late.g.attributes.color), true);
    looked = 470;
    s.clock.t = 480; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.equal(late.all.some(own), false);
  } finally { s.end(); }
});

test('it says where the places and triangles of a shape are', () => {
  const s = setup();
  try {
    const { g, target } = wall(s), { position } = g.attributes;
    s.release.sleepWith(packer);
    assert.equal(s.release.where(g), 1, 'in the page');
    s.clock.t = 200; s.release.beat(); while (s.release.sleepy()) s.release.sleep(50);
    assert.equal(s.release.where(g), 2, 'packed');
    s.three.draw(position);
    assert.equal(s.release.where(g), 3, 'one of them is on the chip only');
    const young = wall(s).g;
    for (const x of [young.attributes.position, young.index]) s.three.draw(x, x === young.index ? s.gl.ELEMENT_ARRAY_BUFFER : s.gl.ARRAY_BUFFER);
    assert.equal(s.release.where(young), 0, 'in the page and on the chip: they leave the page soon');
    s.clock.t = 300; s.release.beat();
    assert.equal(s.release.where(young), 3);
    young.attributes.position.getX(0); young.index.getX(0);
    assert.equal(s.release.where(young), 1, 'read once, they stay');
    s.three.draw(g.index, target(g.index));
    assert.equal(s.release.where(g), 3);
    assert.equal(s.release.where(new s.Shape().setAttribute('position', new s.Attribute(new Float32Array(3), 3))), 1, 'small, and without triangles of its own');
    const data = new s.Interleaved(numbers(), 3), mixed = new s.Shape().setAttribute('position', new T.InterleavedBufferAttribute(data, 3, 0));
    s.three.draw(mixed.attributes.position);
    assert.equal(s.release.where(mixed), 0);
  } finally { s.end(); }
});

test('numbers that other code still holds stay the ones that count', () => {
  const s = setup({ packer });
  try {
    const list = place(), a = new s.Attribute(list, 3); new s.Shape().setAttribute('position', a);
    night(s);
    assert.equal(asleep(s), 1);
    list[4] = 99; // (the builder kept its list, and writes to it)
    s.three.draw(a);
    same(s.bytes(a), list);
  } finally { s.end(); }
});

test('a shape in the making, and one that is written to while it is packed, stay awake', () => {
  const slow = { ...packer, step(job) { clock.t += 1; return packer.step(job); } }, long = () => Float32Array.from({ length: 90000 }, (_, i) => i % 900);
  const s = setup({ packer: slow, afterMs: 1e6 }), { clock } = s;
  try {
    const g = new s.Shape(), a = new s.Attribute(place(), 3); g.setAttribute('position', a);
    clock.t = 150; g.setAttribute('uv', new s.Attribute(place(), 3)); // (its builder is still at it)
    clock.t = 210; s.release.beat(); s.release.sleep(50);
    assert.equal(asleep(s), 0);
    clock.t = 350; s.release.beat(); s.release.sleep(50);
    assert.equal(asleep(s), 2);
    const large = new s.Attribute(long(), 3), drawn = new s.Attribute(long(), 3); new s.Shape().setAttribute('position', large); new s.Shape().setAttribute('position', drawn);
    clock.t += 200; s.release.beat();
    assert.ok(s.release.sleep(3) <= 3.5, 'the work stops when its time is over');
    assert.equal(asleep(s), 2); assert.equal(s.release.sleepy(), true);
    large.array[5] = 1.25;
    for (let i = 0; i < 3; i++) s.release.sleep(3);
    assert.equal(own(large), true); assert.equal(large.array[5], 1.25);
    s.three.draw(drawn);
    while (s.release.sleepy()) s.release.sleep(3);
    assert.equal(own(drawn), true, 'it has been drawn meanwhile');
    same(s.bytes(drawn), long());
    assert.equal(asleep(s), 2);
  } finally { s.end(); }
});

test('what is drawn, changes, is small or comes without the packer does not sleep', () => {
  const s = setup({ packer }), none = setup();
  try {
    const g = new s.Shape(), add = (name, a) => { g.setAttribute(name, a); return a; };
    const drawn = add('position', new s.Attribute(place(), 3)), moving = add('a', new s.Attribute(place(), 3).setUsage(T.DynamicDrawUsage)), small = add('b', new s.Attribute(new Float32Array(3), 3)), each = add('c', new T.InstancedBufferAttribute(place(), 3));
    const odd = add('d', new s.Attribute(Float32Array.from({ length: 2700 }, (_, i) => Math.sin(i * i) * 1e3), 3)); // (packing makes it no smaller)
    s.three.draw(drawn);
    night(s);
    for (const a of [moving, small, each, odd]) assert.equal(own(a), true);
    assert.equal(asleep(s), 0); assert.equal(own(drawn), false);
    const w = wall(none); none.clock.t = 1000; none.release.beat(); assert.equal(none.release.sleep(50), 0); assert.equal(own(w.all[0]), true);
    none.release.sleepWith(packer); // (its code comes after the page's own)
    none.release.beat(); none.release.sleep(50);
    assert.equal(asleep(none), w.all.length);
  } finally { s.end(); none.end(); }
});

test('a sleeping shape that goes for good gives everything back', () => {
  const Real = globalThis.FinalizationRegistry, known = [];
  let collected = null;
  globalThis.FinalizationRegistry = class { constructor(call) { collected = call; } register(o, rec) { known.push([o, rec]); } };
  const s = setup({ packer, registry: null });
  globalThis.FinalizationRegistry = Real;
  try {
    const { g, all } = wall(s), other = wall(s);
    night(s);
    assert.equal(asleep(s), all.length + other.all.length);
    dropGeometry(g);
    assert.equal(asleep(s), other.all.length);
    for (const a of all) assert.equal(a.array.length, 0);
    for (const [o, rec] of known) if (other.all.includes(o)) collected(rec); // (the collector took them)
    assert.equal(asleep(s), 0); assert.equal(s.release.info().asleepMB, 0); assert.equal(s.live.size, 0);
  } finally { s.end(); }
});
