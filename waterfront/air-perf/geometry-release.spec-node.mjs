// Shapes on the GPU only: what the page still reads of a freed array, and when its GPU buffer goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createGeometryRelease, mayFree } from './geometry-release.js';
import { dropGeometry, dropShapes } from '../../src/render/drop-geometry.ts';

/** A context with real buffers, and three's own steps for an attribute (WebGLAttributes: createBuffer, updateBuffer, remove). */
function context() {
  const live = new Set(), at = {}, own = new WeakMap(), log = { reads: 0, deletes: 0 };
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, COPY_READ_BUFFER: 3, ARRAY_BUFFER_BINDING: 11, ELEMENT_ARRAY_BUFFER_BINDING: 12,
    createBuffer: () => { const b = { bytes: null }; live.add(b); return b; },
    deleteBuffer: (b) => { log.deletes++; live.delete(b); b.bytes = null; },
    bindBuffer: (target, b) => { at[target] = b; },
    bufferData: (target, array) => { at[target].bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength).slice(); },
    getBufferSubData: (target, offset, out) => { log.reads++; new Uint8Array(out.buffer).set(at[target].bytes.subarray(offset, offset + out.byteLength)); },
    getParameter: (name) => at[name - 10] ?? null,
    isContextLost: () => false,
  };
  const three = {
    draw(attribute, target = gl.ARRAY_BUFFER) {
      const data = own.get(attribute);
      if (!data) {
        const array = attribute.array, buffer = gl.createBuffer();
        gl.bindBuffer(target, buffer); gl.bufferData(target, array); attribute.onUploadCallback();
        own.set(attribute, { buffer, version: attribute.version, size: array.byteLength });
      } else if (data.version < attribute.version) {
        assert.equal(data.size, attribute.array.byteLength);
        const array = attribute.array;
        gl.bindBuffer(target, data.buffer); gl.bufferData(target, array); attribute.onUploadCallback();
        data.version = attribute.version;
      }
    },
    dispose(attribute) { const data = own.get(attribute); if (data) { gl.deleteBuffer(data.buffer); own.delete(attribute); } },
  };
  return { gl, three, live, log, on: (attribute) => new Float32Array(own.get(attribute).buffer.bytes.slice().buffer) };
}
/** The module on its own classes (the page's go through three's), a clock the test moves, and arrays the test can have collected. */
function setup() {
  class Attribute extends T.BufferAttribute {}
  class Interleaved extends T.InterleavedBuffer {}
  const c = context(), clock = { t: 0 }, heldValues = [];
  const RealRef = globalThis.WeakRef;
  const collectedMemory = new Set();
  globalThis.WeakRef = class { constructor(o) { this.o = o; } deref() { return collectedMemory.has(this.o) ? undefined : this.o; } };
  const release = createGeometryRelease(c.gl, { minBytes: 16, afterMs: 100, now: () => clock.t, classes: [Attribute, Interleaved], registry: { register: (o, rec) => heldValues.push(rec) } });
  return { ...c, clock, release, Attribute, Interleaved, heldValues, collect: (memory) => collectedMemory.add(memory), end: () => { globalThis.WeakRef = RealRef; } };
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
