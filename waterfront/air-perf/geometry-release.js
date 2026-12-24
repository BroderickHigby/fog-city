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
// Normals and vertex colors take 4 bytes a corner in place of 12 (thin-lists.js), on the GPU and in the page:
//   - an upload of such a list sends its rows, and three's pointer to that buffer names their format. The shaders
//     read the same three numbers, so three and the game know nothing of it.
//   - THIN_AFTER_MS after a shape got such a list, and still waits for its first draw, the page keeps the rows only.
//     `attribute.array` is the same kind of getter then: who reads it gets the numbers, rounded as thin-lists.js says.
// ?geomFree=0 turns it off, ?geomFree=1 turns it on for a computer, ?geomThin=0 leaves out the 4-byte rows.
// window.__airPerf.info().geometry has its counts.
import * as T from 'three';
import { THIN, packRows, unpackRows } from './thin-lists.js';

/** Arrays under this size are kept: they are many and weigh little. */
export const FREE_MIN_BYTES = 4096;
/** How long after its last upload an array is kept (code that builds from a shape it just drew runs in that time). */
export const FREE_AFTER_MS = 5000;
/** Arrays let go per beat, and the time between two beats. */
export const FREE_PER_BEAT = 400;
export const BEAT_MS = 500;
/** How long a shape's new normals and colors stay as they are (it is still being built, joined or tinted), and how long one beat may pack. */
export const THIN_AFTER_MS = 3000;
export const THIN_MS_PER_BEAT = 6;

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
  classes = [T.BufferAttribute, T.InterleavedBuffer], registry = null, thin = true, thinAfterMs = THIN_AFTER_MS, Geometry = T.BufferGeometry } = {}) {
  const stats = { on: true, freed: 0, freedMB: 0, held: 0, heldMB: 0, readBack: 0, readBackMB: 0, readBackMs: 0, reused: 0, waiting: 0, lingering: 0,
    thinSent: 0, thinSentMB: 0, thinKept: 0, thinKeptMB: 0, thinRead: 0, thinMs: 0, thinSendMs: 0 }; // (thinSentMB, thinKeptMB: what the rows saved on the GPU and save in the page now)
  const records = new WeakMap(); // attribute (or InterleavedBuffer) -> its record
  const owners = new WeakMap(); // GL buffer -> the record of the attribute it holds
  const roles = new WeakMap(); // a list of floats -> 'normal' or 'color'
  const rowBuffers = new WeakMap(); // GL buffer that holds rows -> 'normal' or 'color'
  const kept = new WeakMap(); // attribute that waits for its first draw -> its rows (not in its record: the registry holds that)
  const collected = registry ?? new FinalizationRegistry((rec) => gone(rec));
  let waiting = []; // uploaded, not yet let go
  let fresh = []; // normals and colors that may wait long for a first draw: { ref, role, at }, oldest first
  let made = null; // the buffer three has just created
  let asked = null; // the attribute whose rows were read last
  let freedBytes = 0, readBytes = 0, heldBytes = 0, sentBytes = 0, keptBytes = 0;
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
    if (!rec.buffer) { stats.thinKept--; keptBytes -= rec.bytes * 2 / 3; return; }
    heldBytes -= rec.bytes; stats.held--;
    settle(rec);
  }
  function gone(rec) { if (rec.free) unfree(rec); }

  // (this context's own upload: three has the buffer bound. Another renderer, as the garage's, has its own context)
  const bound = (buffer) => gl.getParameter(gl.ARRAY_BUFFER_BINDING) === buffer || gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING) === buffer;
  /** three has uploaded this attribute, for the first time or again. */
  function uploaded(attribute) {
    const buffer = made, unread = asked === attribute;
    made = asked = null;
    if (!mayFree(attribute, minBytes)) return;
    let rec = records.get(attribute);
    if (rec && !rec.dropped) { if (!bound(rec.buffer)) return; }
    else {
      if (!buffer || !bound(buffer)) return;
      records.set(attribute, (rec = { buffer, role: rowBuffers.get(buffer) ?? null, keep: rec?.keep ?? false, free: false, dropped: false, lingers: false, at: 0, version: 0, queued: false }));
      owners.set(buffer, rec);
    }
    rec.at = now(); rec.version = attribute.version;
    // (the page had only the rows, and three asked for the numbers to upload them: they go again at once)
    if (unread) { rec.keep = false; free(attribute, rec); return; }
    if (rec.keep || rec.queued) return;
    rec.queued = true;
    waiting.push(attribute);
  }

  /** From here on `attribute.array` is a getter, and the page lets the array go. */
  function letGo(attribute, rec) {
    const array = attribute.array;
    rec.Type = array.constructor; rec.length = array.length; rec.byteOffset = array.byteOffset; rec.bytes = array.byteLength;
    rec.memory = new WeakRef(array.buffer); // (the memory, not this view of it: another view may still write to it)
    rec.free = true;
    collected.register(attribute, rec);
    Object.defineProperty(attribute, 'array', { configurable: true, enumerable: true, get: readArray, set: writeArray });
  }
  function free(attribute, rec) {
    letGo(attribute, rec);
    freedBytes += rec.bytes; heldBytes += rec.bytes; stats.freed++; stats.held++;
  }
  /** The array, unless it is behind the getter (a freed one is not asked for). */
  const held = (attribute) => Object.getOwnPropertyDescriptor(attribute, 'array')?.value;
  function plain(attribute, value) {
    kept.delete(attribute);
    Object.defineProperty(attribute, 'array', { value, configurable: true, enumerable: true, writable: true });
  }
  function readArray() {
    const rec = records.get(this);
    const memory = rec.memory.deref(), rows = kept.get(this);
    let array;
    if (memory) { array = new rec.Type(memory, rec.byteOffset, rec.length); stats.reused++; }
    else if (rows) { const t = now(); array = unpackRows(rec.role, rows, rec.length); stats.thinRead++; stats.thinSendMs += now() - t; }
    else {
      const t = now(), sent = rec.role ? new Uint32Array(rec.length / 3) : new rec.Type(rec.length);
      gl.bindBuffer(gl.COPY_READ_BUFFER, rec.buffer);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, sent);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
      array = rec.role ? unpackRows(rec.role, sent, rec.length) : sent;
      stats.readBack++; readBytes += rec.bytes; stats.readBackMs += now() - t;
      onReadBack?.(this, rec.bytes);
    }
    if (rec.role) roles.set(array, rec.role);
    if (rows) asked = this;
    plain(this, array);
    unfree(rec);
    return array;
  }
  function writeArray(value) { plain(this, value); unfree(records.get(this)); }

  for (const { prototype } of classes) {
    const before = prototype.onUploadCallback;
    prototype.onUploadCallback = function () { before?.call(this); uploaded(this); };
  }

  if (thin) {
    const bufferData = gl.bufferData.bind(gl), bufferSubData = gl.bufferSubData.bind(gl), pointer = gl.vertexAttribPointer.bind(gl);
    /** The role of the list that the bound buffer holds as rows. */
    const boundRole = () => rowBuffers.get(gl.getParameter(gl.ARRAY_BUFFER_BINDING));
    // three's first upload of a list: createBuffer, bindBuffer, bufferData.
    gl.bufferData = (target, data, usage, ...part) => {
      const role = target === gl.ARRAY_BUFFER && usage === T.StaticDrawUsage && !part.length && roles.get(data);
      const t = now(), rows = role && made && bound(made) ? packRows(role, data) : null;
      if (!rows) return bufferData(target, data, usage, ...part);
      rowBuffers.set(made, role);
      stats.thinSent++; sentBytes += data.byteLength - rows.byteLength; stats.thinSendMs += now() - t;
      return bufferData(target, rows, usage);
    };
    // A list that changed goes up whole: three hands over all of it, and which part of it changed.
    gl.bufferSubData = (target, offset, data, ...part) => {
      const role = target === gl.ARRAY_BUFFER && data instanceof Float32Array && boundRole();
      return role ? bufferSubData(target, 0, packRows(role, data, true)) : bufferSubData(target, offset, data, ...part);
    };
    gl.vertexAttribPointer = (index, size, type, normalized, stride, offset) => {
      const role = size === 3 && type === gl.FLOAT && boundRole();
      return role ? pointer(index, 4, THIN[role], true, 4, 0) : pointer(index, size, type, normalized, stride, offset);
    };
    const { prototype } = Geometry, setAttribute = prototype.setAttribute;
    prototype.setAttribute = function (name, attribute) {
      note(this, name, attribute);
      return setAttribute.call(this, name, attribute);
    };
  }
  /** A shape gets a list: normals and colors that stay as they are take the short form. */
  function note(geometry, name, attribute) {
    const array = attribute && held(attribute);
    if (!(array instanceof Float32Array)) return;
    if (name === 'position') roles.delete(array); // (a ball whose corners are its normals: places keep their floats)
    if (!Object.hasOwn(THIN, name) || attribute.itemSize !== 3 || attribute.normalized || roles.has(array) || !mayFree(attribute, minBytes)) return;
    const { position } = geometry.attributes;
    if (position && held(position) === array) return;
    roles.set(array, name);
    fresh.push({ ref: new WeakRef(attribute), role: name, at: now() });
  }
  /** The page keeps the rows of a list that has waited long enough. */
  function shorten({ ref, role }) {
    const attribute = ref.deref(), array = attribute && !records.has(attribute) && held(attribute);
    if (!array || roles.get(array) !== role || !mayFree(attribute, minBytes)) return;
    const rows = packRows(role, array);
    if (!rows) return;
    const rec = { buffer: null, role, keep: false, free: false, dropped: true, lingers: false, at: 0, version: 0, queued: false };
    records.set(attribute, rec);
    letGo(attribute, rec);
    kept.set(attribute, rows);
    stats.thinKept++; keptBytes += rec.bytes * 2 / 3;
  }
  function shortenSome(time) {
    if (!fresh.length || time - fresh[0].at < thinAfterMs) return;
    const start = now();
    let n = 0;
    while (n < fresh.length && time - fresh[n].at >= thinAfterMs && now() - start < THIN_MS_PER_BEAT) shorten(fresh[n++]);
    fresh = fresh.slice(n);
    stats.thinMs += now() - start;
  }

  function beat(time = now()) {
    asked = null;
    shortenSome(time);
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
    info: () => ({ ...stats, waiting: waiting.length, freedMB: Math.round(freedBytes / 1e6), heldMB: Math.round(heldBytes / 1e6), readBackMB: +(readBytes / 1e6).toFixed(1), readBackMs: Math.round(stats.readBackMs),
      fresh: fresh.length, thinSentMB: Math.round(sentBytes / 1e6), thinKeptMB: Math.round(keptBytes / 1e6), thinMs: Math.round(stats.thinMs), thinSendMs: Math.round(stats.thinSendMs) }),
    /** Diagnosis: called with (attribute, bytes) for every read-back. */
    watch: (fn) => { onReadBack = fn; },
  };
}
