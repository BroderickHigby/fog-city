// Shapes on the GPU only: what the page still reads of a freed array, and when its GPU buffer goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createGeometryRelease, mayFree } from './geometry-release.js';
import { INT_2_10_10_10_REV, UNSIGNED_INT_2_10_10_10_REV, packRows, unpackRows } from './thin-lists.js';
import { dropGeometry, dropShapes } from '../../src/render/drop-geometry.ts';

/** A context with real buffers, and three's own steps for an attribute (WebGLAttributes: createBuffer, updateBuffer, remove). */
function context() {
  const live = new Set(), at = {}, own = new WeakMap(), log = { reads: 0, deletes: 0, pointer: null };
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, COPY_READ_BUFFER: 3, ARRAY_BUFFER_BINDING: 11, ELEMENT_ARRAY_BUFFER_BINDING: 12, FLOAT: 5126,
    createBuffer: () => { const b = { bytes: null }; live.add(b); return b; },
    deleteBuffer: (b) => { log.deletes++; live.delete(b); b.bytes = null; },
    bindBuffer: (target, b) => { at[target] = b; },
    bufferData: (target, array) => { at[target].bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength).slice(); },
    bufferSubData: (target, offset, array, start = 0, count = array.length) => { const part = array.subarray(start, start + count); at[target].bytes.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offset); },
    vertexAttribPointer: (...a) => { log.pointer = a; },
    getBufferSubData: (target, offset, out) => { log.reads++; new Uint8Array(out.buffer).set(at[target].bytes.subarray(offset, offset + out.byteLength)); },
    getParameter: (name) => at[name - 10] ?? null,
    isContextLost: () => false,
  };
  const three = {
    draw(attribute, target = gl.ARRAY_BUFFER) {
      const data = own.get(attribute);
      if (!data) {
        const array = attribute.array, buffer = gl.createBuffer();
        gl.bindBuffer(target, buffer); gl.bufferData(target, array, attribute.usage); attribute.onUploadCallback();
        own.set(attribute, { buffer, version: attribute.version, size: array.byteLength });
      } else if (data.version < attribute.version) {
        assert.equal(data.size, attribute.array.byteLength);
        const array = attribute.array, ranges = attribute.updateRanges;
        gl.bindBuffer(target, data.buffer);
        if (!ranges.length) gl.bufferSubData(target, 0, array);
        for (const { start, count } of ranges) gl.bufferSubData(target, start * array.BYTES_PER_ELEMENT, array, start, count);
        attribute.clearUpdateRanges(); attribute.onUploadCallback();
        data.version = attribute.version;
      }
    },
    dispose(attribute) { const data = own.get(attribute); if (data) { gl.deleteBuffer(data.buffer); own.delete(attribute); } },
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
  return { gl, three, live, log, on: (attribute) => new Float32Array(own.get(attribute).buffer.bytes.slice().buffer) };
}
/** The module on its own classes (the page's go through three's), a clock the test moves, and arrays the test can have collected. */
function setup() {
  class Attribute extends T.BufferAttribute {}
  class Interleaved extends T.InterleavedBuffer {}
  class Shape extends T.BufferGeometry {}
  const c = context(), clock = { t: 0 }, heldValues = [];
  const RealRef = globalThis.WeakRef;
  const collectedMemory = new Set();
  globalThis.WeakRef = class { constructor(o) { this.o = o; } deref() { return collectedMemory.has(this.o) ? undefined : this.o; } };
  const release = createGeometryRelease(c.gl, { minBytes: 16, afterMs: 100, thinAfterMs: 50, now: () => clock.t, classes: [Attribute, Interleaved], Geometry: Shape, registry: { register: (o, rec) => heldValues.push(rec) } });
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
    assert.equal(s.release.lost(), false, 'its numbers do not go with the graphics context');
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
