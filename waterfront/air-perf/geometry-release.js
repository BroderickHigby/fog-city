// Shapes live on the GPU only (air-perf 5, 2026-12-23). three keeps the numbers of every shape (its attributes'
// typed arrays) for as long as the shape lives, beside the copy it uploaded: some 260 MB once the city has
// settled. iPhone Safari stops a page near 2 GB. So on a phone or tablet at Low (device-profile.mjs), once a
// shape's array has been on the GPU for FREE_AFTER_MS with no other upload:
//   - `attribute.array` becomes a getter and the page lets the array go. three itself reads the array only to
//     upload it (WebGLAttributes), so a drawn frame never calls the getter.
//   - code that does read it later (a ray test, a merge, a tint) gets the same numbers: the same memory when
//     something else still holds it (so numbers written through another reference are seen), else a copy read
//     back from the GPU. That attribute then keeps its array for good: one read-back at most each.
//   - a buffer three deletes (geometry.dispose()) while its attribute could still be used again is deleted once
//     the attribute has been read, uploaded again or collected.
//   - when the graphics context is lost the shapes are gone with it: the page has to load again. main.js asks
//     lost() and offers a reload, where it waits for the context on a computer.
// Small arrays, instance matrices, and shapes marked as changing keep their arrays.
// ?geomFree=0 turns it off, ?geomFree=1 turns it on for a computer. window.__airPerf.info().geometry has its counts.
import * as T from 'three';

/** Arrays under this size are kept: they are many and weigh little. */
export const FREE_MIN_BYTES = 4096;
/** How long after its last upload an array is kept (code that builds from a shape it just drew runs in that time). */
export const FREE_AFTER_MS = 5000;
/** Arrays let go per beat, and the time between two beats. */
export const FREE_PER_BEAT = 400;
export const BEAT_MS = 500;

/** Whether an attribute's array may go once the GPU has it. */
export function mayFree(attribute, minBytes = FREE_MIN_BYTES) {
  if (attribute.isInstancedBufferAttribute || attribute.isInstancedInterleavedBuffer) return false; // (rewritten as things move)
  if (attribute.usage !== T.StaticDrawUsage) return false;
  return (attribute.array?.byteLength ?? 0) >= minBytes;
}

/**
 * gl: the WebGL 2 context three draws with. Installs itself on three's attribute classes and on this context's
 * createBuffer and deleteBuffer, and returns { beat(now), info(), lost() }. The caller runs beat() now and then.
 */
export function createGeometryRelease(gl, { minBytes = FREE_MIN_BYTES, afterMs = FREE_AFTER_MS, now = () => performance.now(),
  classes = [T.BufferAttribute, T.InterleavedBuffer], registry = null } = {}) {
  const stats = { on: true, freed: 0, freedMB: 0, held: 0, heldMB: 0, readBack: 0, readBackMB: 0, readBackMs: 0, reused: 0, waiting: 0, lingering: 0 };
  const records = new WeakMap(); // attribute (or InterleavedBuffer) -> its record
  const owners = new WeakMap(); // GL buffer -> the record of the attribute it holds
  const collected = registry ?? new FinalizationRegistry((rec) => gone(rec));
  let waiting = []; // uploaded, not yet let go
  let made = null; // the buffer three has just created
  let freedBytes = 0, readBytes = 0, heldBytes = 0;
  let onReadBack = null;

  const createBuffer = gl.createBuffer.bind(gl), deleteBuffer = gl.deleteBuffer.bind(gl);
  gl.createBuffer = () => (made = createBuffer());
  gl.deleteBuffer = (buffer) => {
    const rec = buffer && owners.get(buffer);
    if (rec) rec.dropped = true; // (three has forgotten it: the attribute's next upload makes another buffer)
    if (rec?.free) { rec.lingers = true; stats.lingering++; return; }
    deleteBuffer(buffer);
  };
  /** A freed attribute's buffer that three no longer uses goes once nothing can ask for its numbers. */
  function settle(rec) {
    if (!rec.lingers) return;
    rec.lingers = false; stats.lingering--;
    deleteBuffer(rec.buffer);
  }
  /** Its numbers are in the page again, or nothing can ask for them any more. */
  function unfree(rec) {
    rec.free = false; rec.keep = true; rec.memory = null;
    heldBytes -= rec.bytes; stats.held--;
    settle(rec);
  }
  function gone(rec) { if (rec.free) unfree(rec); }

  // (this context's own upload: three has the buffer bound. Another renderer, as the garage's, has its own context)
  const bound = (buffer) => gl.getParameter(gl.ARRAY_BUFFER_BINDING) === buffer || gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING) === buffer;
  /** three has uploaded this attribute, for the first time or again. */
  function uploaded(attribute) {
    const buffer = made;
    made = null;
    if (!mayFree(attribute, minBytes)) return;
    let rec = records.get(attribute);
    if (rec && !rec.dropped) { if (!bound(rec.buffer)) return; }
    else {
      if (!buffer || !bound(buffer)) return;
      records.set(attribute, (rec = { buffer, keep: rec?.keep ?? false, free: false, dropped: false, lingers: false, at: 0, version: 0, queued: false }));
      owners.set(buffer, rec);
    }
    rec.at = now(); rec.version = attribute.version;
    if (rec.keep || rec.queued) return;
    rec.queued = true;
    waiting.push(attribute);
  }

  function free(attribute, rec) {
    const array = attribute.array;
    rec.Type = array.constructor; rec.length = array.length; rec.byteOffset = array.byteOffset; rec.bytes = array.byteLength;
    rec.memory = new WeakRef(array.buffer); // (the memory, not this view of it: another view may still write to it)
    rec.free = true;
    collected.register(attribute, rec);
    freedBytes += rec.bytes; heldBytes += rec.bytes; stats.freed++; stats.held++;
    Object.defineProperty(attribute, 'array', { configurable: true, enumerable: true, get: readArray, set: writeArray });
  }
  const plain = (attribute, value) => Object.defineProperty(attribute, 'array', { value, configurable: true, enumerable: true, writable: true });
  function readArray() {
    const rec = records.get(this);
    const memory = rec.memory.deref();
    let array;
    if (memory) { array = new rec.Type(memory, rec.byteOffset, rec.length); stats.reused++; }
    else {
      const t = now();
      array = new rec.Type(rec.length);
      gl.bindBuffer(gl.COPY_READ_BUFFER, rec.buffer);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, array);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
      stats.readBack++; readBytes += rec.bytes; stats.readBackMs += now() - t;
      onReadBack?.(this, rec.bytes);
    }
    plain(this, array);
    unfree(rec);
    return array;
  }
  function writeArray(value) { plain(this, value); unfree(records.get(this)); }

  for (const { prototype } of classes) {
    const before = prototype.onUploadCallback;
    prototype.onUploadCallback = function () { before?.call(this); uploaded(this); };
  }

  function beat(time = now()) {
    if (gl.isContextLost?.()) return;
    const later = [];
    let n = 0;
    for (const attribute of waiting) {
      const rec = records.get(attribute);
      if (!rec.dropped && (n >= FREE_PER_BEAT || time - rec.at < afterMs)) { later.push(attribute); continue; }
      rec.queued = false;
      // (deleted, or marked for another upload: three reads the array for that, and the upload queues it again)
      if (rec.dropped || rec.keep || attribute.version !== rec.version || !mayFree(attribute, minBytes)) continue;
      free(attribute, rec);
      n++;
    }
    waiting = later;
  }

  return {
    beat,
    /** With the graphics context gone, whether shapes went with it. */
    lost: () => stats.held > 0,
    info: () => ({ ...stats, waiting: waiting.length, freedMB: Math.round(freedBytes / 1e6), heldMB: Math.round(heldBytes / 1e6), readBackMB: +(readBytes / 1e6).toFixed(1), readBackMs: Math.round(stats.readBackMs) }),
    /** Diagnosis: called with (attribute, bytes) for every read-back. */
    watch: (fn) => { onReadBack = fn; },
  };
}
