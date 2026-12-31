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
// Shapes that wait long for their first draw sleep packed (2026-12-29, issue 600): they are the whole city, and a drive
// sees little of it. REST_MS after a shape got its last list, all its lists that were never drawn are packed without loss
// (sleep-lists.js: a quarter of their size), and `attribute.array` is that kind of getter once more:
//   - three asks for the numbers when it draws the shape. They go to the chip and leave the page at once. In the built game
//     it asks fcForChip() first (../load-time/three-thrift.mjs): one memory serves every list on its way to the chip, and
//     the 4-byte rows go up as they are.
//   - code that reads them gets them back, and the list is as if it had never slept. When nobody has changed it after
//     FREE_AFTER_MS, it goes back to sleep as it was packed. A list does that, and a shape is packed, NAPS times at most.
//   - sleep(ms) does the packing, a piece at a time: governor.js gives it a share of each frame.
// Code that walks over all shapes by and by, as the detail pass does (src/render/pass-cull.ts, the cells of large meshes), says
// what it still has to read: waitFor(). Such a list stays in the page until it was read, HOLD_MS at most: to ask the chip for it
// makes the page wait for all drawing before. where() says which shapes to take first.
// ?geomFree=0 turns it all off, ?geomFree=1 turns it on for a computer, ?geomThin=0 leaves out the 4-byte rows, ?geomSleep=0
// the packing; ?geomSleep=check keeps every list beside its packed numbers and compares the two when it wakes: info().wokenWrong
// counts what the packer got wrong, info().changedLate the lists that somebody has written to after they lay down.
// window.__airPerf.info().geometry has its counts.
import * as T from 'three';
import { THIN, packRows, unpackRows } from './thin-lists.js';
import { workFor } from './sleep-lists.js';

/** Arrays under this size are kept: they are many and weigh little. */
export const FREE_MIN_BYTES = 4096;
/** How long after its last upload an array is kept (code that builds from a shape it just drew runs in that time). */
export const FREE_AFTER_MS = 5000;
/** Arrays let go per beat, and the time between two beats. */
export const FREE_PER_BEAT = 400;
export const BEAT_MS = 500;
/** How long a shape's new normals and colors stay as they are (it is still being built, joined or tinted), and how long one beat may pack. */
export const THIN_AFTER_MS = 3000;
export const THIN_MS_PER_BEAT = 2;
/** The same while nobody sees the city yet. */
export const THIN_MS_UNSEEN = 6;
/** How long after its last new list a shape that nobody draws goes to sleep, and how often it may when the game reads it in between. */
export const REST_MS = 10000;
export const NAPS = 3;
/** How long one beat may look whether lists that were only read can go back to sleep. */
export const DOZE_MS_PER_BEAT = 1;
/** How much longer a list stays in the page for code that said it will read it. */
export const HOLD_MS = 30000;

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
  classes = [T.BufferAttribute, T.InterleavedBuffer], registry = null, thin = true, thinAfterMs = THIN_AFTER_MS, Geometry = T.BufferGeometry, restMs = REST_MS, readMs = afterMs, holdMs = HOLD_MS, packer = null } = {}) {
  const stats = { on: true, freed: 0, freedMB: 0, held: 0, heldMB: 0, readBack: 0, readBackMB: 0, readBackMs: 0, reused: 0, waiting: 0, lingering: 0,
    thinSent: 0, thinSentMB: 0, thinKept: 0, thinKeptMB: 0, thinRead: 0, thinMs: 0, thinSendMs: 0, // (thinSentMB, thinKeptMB: what the rows saved on the GPU and save in the page now)
    asleep: 0, asleepMB: 0, asleepPackedMB: 0, slept: 0, dozed: 0, notWorth: 0, sleepMs: 0, sleepStepMs: 0, woken: 0, wokenMB: 0, wokenByReads: 0, wokenWrong: 0, changedLate: 0, wakeMs: 0, wakeFrameMs: 0, mostMs: 0 }; // (sleepStepMs, wakeFrameMs: the longest step, and the most in one frame; mostMs: packing, waking and a beat together, the most in one frame that somebody sees)
  const records = new WeakMap(); // attribute (or InterleavedBuffer) -> its record
  const owners = new WeakMap(); // GL buffer -> the record of the attribute it holds
  const roles = new WeakMap(); // a list of floats -> 'normal' or 'color'
  const rowBuffers = new WeakMap(); // GL buffer that holds rows -> 'normal' or 'color'
  const kept = new WeakMap(); // attribute that waits for its first draw -> its rows (not in its record: the registry holds that)
  const collected = registry ?? new FinalizationRegistry((rec) => gone(rec));
  const asleep = new WeakMap(); // attribute that sleeps -> its packed numbers, or its packed rows
  const entries = new WeakMap(); // shape -> { ref, at, naps, queued }: when it got its last list
  const shapeOf = new WeakMap(); // attribute that sleeps or slept -> the entry of its shape
  let resting = []; // the entries of shapes that may sleep later
  let ripe = [], next = 0, job = null; // the lists to pack now, the first one that nobody has begun, and the one in work
  let patient = [], isWanted = null; // lists that would be packed now, but somebody has said that he still reads them (isWanted: whether he does)
  let dozing = []; // lists that the game read while they slept: { ref, packed, at }, oldest first
  let asleepBytes = 0, packedBytes = 0, wokenBytes = 0, wokeMs = 0, frameMs = 0, checking = false, onWake = null; // (frameMs: what this frame has spent here so far)
  let wasSeen = false; // somebody saw the frame that ends now
  const originals = new WeakMap(); // ?geomSleep=check: attribute that waits in its short or packed form -> the list itself
  let waiting = []; // uploaded, not yet let go
  let fresh = []; // normals and colors that may wait long for a first draw: { ref, role, at }, oldest first
  let made = null; // the buffer three has just created
  let asked = null, askedSlept = false; // the attribute whose rows, or packed numbers, were read last
  let going = null; // { attribute, list, rows }: what three has asked for to send it to the chip (rows: those of its short form)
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
    rec.free = false; rec.memory = null;
    if (rec.packed) { stats.asleep--; asleepBytes -= rec.packed.raw; packedBytes -= rec.packed.bytes; rec.packed = null; return; }
    if (!rec.buffer) { stats.thinKept--; keptBytes -= rec.bytes * 2 / 3; return; }
    rec.keep = true; // (it came back from the chip, which makes the page wait: once is enough)
    heldBytes -= rec.bytes; stats.held--;
    settle(rec);
  }
  function gone(rec) { if (rec.free) unfree(rec); }

  // (this context's own upload: three has the buffer bound. Another renderer, as the garage's, has its own context)
  const bound = (buffer) => gl.getParameter(gl.ARRAY_BUFFER_BINDING) === buffer || gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING) === buffer;
  /** three has uploaded this attribute, for the first time or again. */
  function uploaded(attribute) {
    const buffer = made, unread = asked === attribute, sent = going?.attribute === attribute;
    made = asked = going = null;
    if (sent) { if (buffer && bound(buffer)) arrived(attribute, buffer); return; }
    if (!mayFree(attribute, minBytes)) return;
    let rec = records.get(attribute);
    if (rec && !rec.dropped) { if (!bound(rec.buffer)) return; }
    else {
      if (!buffer || !bound(buffer)) return;
      records.set(attribute, (rec = { buffer, role: rowBuffers.get(buffer) ?? null, keep: rec?.keep ?? false, free: false, dropped: false, lingers: false, at: 0, version: 0, queued: false }));
      owners.set(buffer, rec);
    }
    rec.at = now(); rec.version = attribute.version;
    // (the page had only the rows, or the list slept, and three asked for the numbers to upload them: they go again at once)
    if (unread) { if (askedSlept) stats.wokenByReads--; rec.keep = false; free(attribute, rec); return; }
    if (rec.keep || rec.queued) return;
    rec.queued = true;
    waiting.push(attribute);
  }

  /** What waited in the page in a short or packed form is on the chip now, and nothing of it is left here. */
  function arrived(attribute, buffer) {
    const old = records.get(attribute), { role, Type, length, byteOffset, bytes, memory } = old;
    unfree(old); kept.delete(attribute); asleep.delete(attribute); originals.delete(attribute);
    const rec = { buffer, role, keep: false, free: true, dropped: false, lingers: false, at: now(), version: attribute.version, queued: false, Type, length, byteOffset, bytes, memory };
    records.set(attribute, rec); owners.set(buffer, rec);
    collected.register(attribute, rec);
    freedBytes += bytes; heldBytes += bytes; stats.freed++; stats.held++;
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
    kept.delete(attribute); asleep.delete(attribute); originals.delete(attribute);
    Object.defineProperty(attribute, 'array', { value, configurable: true, enumerable: true, writable: true });
  }
  function readArray() {
    const rec = records.get(this), packed = asleep.get(this);
    const memory = originals.has(this) ? null : rec.memory.deref(), rows = kept.get(this);
    let array;
    if (memory) { array = new rec.Type(memory, rec.byteOffset, rec.length); stats.reused++; }
    else if (packed) {
      const t = now();
      let list = packer.open(packed);
      if (checking) list = compared(this, rec, packed, list);
      array = rec.role ? unpackRows(rec.role, list, rec.length) : list;
      woke(now() - t);
    }
    else if (rows) { const t = now(); array = unpackRows(rec.role, checking ? compared(this, rec, null, rows) : rows, rec.length); stats.thinRead++; stats.thinSendMs += now() - t; }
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
    if (rows || packed) { asked = this; askedSlept = Boolean(packed); }
    awake(this, rec, array);
    if (packed) {
      stats.woken++; stats.wokenByReads++; wokenBytes += rec.bytes; // (uploaded() takes a draw off again)
      queue(shapeOf.get(this)); // (read by the game: it may sleep once more)
      if (!rec.role && (packed.naps = (packed.naps ?? 0) + 1) <= NAPS) dozing.push({ ref: new WeakRef(this), packed, at: now() });
      onWake?.(this, rec.bytes);
    }
    return array;
  }
  function writeArray(value) { awake(this, records.get(this), value); }
  function woke(ms) { stats.wakeMs += ms; wokeMs += ms; frameMs += ms; }
  /** ?geomSleep=check: `list` came out of the packed or the short form. Whether it is what went in, and what the list itself still has: somebody who holds it may have written to it. */
  function compared(attribute, rec, packed, list) {
    if (packed && !packer.same(packed, list)) stats.wokenWrong++;
    const own = originals.get(attribute);
    if (!own) return list;
    const right = rec.role ? packRows(rec.role, own, true) : own, bytes = (it) => new Uint8Array(it.buffer, it.byteOffset, it.byteLength), a = bytes(right), b = bytes(list);
    if (a.every((byte, k) => byte === b[k])) return list;
    stats.changedLate++;
    return right;
  }
  /** What three sends to the chip for a list that waits in its short or packed form; undefined: its `array`, as always. */
  function forChip(context) {
    if (context !== gl) return undefined;
    const packed = asleep.get(this), rows = kept.get(this);
    if (!packed && !rows) return undefined;
    const rec = records.get(this);
    if (!originals.has(this) && rec.memory.deref()) return undefined; // (somebody holds the numbers themselves, and may have changed them)
    let list = rows;
    if (packed) {
      const t = now();
      list = packer.openOnce(packed);
      if (checking) list = compared(this, rec, packed, list);
      woke(now() - t);
      stats.woken++; wokenBytes += rec.bytes;
      onWake?.(this, rec.bytes);
    } else if (checking) list = compared(this, rec, null, rows);
    // (three asks a list for its kind and its size only, and gl.bufferData below sends the rows)
    going = rec.role ? { attribute: this, list: Object.create(Float32Array.prototype, { byteLength: { value: rec.bytes }, length: { value: rec.length } }), rows: list, role: rec.role } : { attribute: this, list, rows: null, role: null };
    return going.list;
  }
  /** The page has this array now. A list that was never on the chip has no history: what comes next is what would have come. */
  function awake(attribute, rec, array) {
    plain(attribute, array);
    unfree(rec);
    if (!rec.buffer) records.delete(attribute);
  }

  for (const { prototype } of classes) {
    const before = prototype.onUploadCallback;
    prototype.onUploadCallback = function () { before?.call(this); uploaded(this); };
    prototype.fcForChip = forChip;
  }

  if (thin) {
    const bufferData = gl.bufferData.bind(gl), bufferSubData = gl.bufferSubData.bind(gl), pointer = gl.vertexAttribPointer.bind(gl);
    /** The role of the list that the bound buffer holds as rows. */
    const boundRole = () => rowBuffers.get(gl.getParameter(gl.ARRAY_BUFFER_BINDING));
    // three's first upload of a list: createBuffer, bindBuffer, bufferData.
    gl.bufferData = (target, data, usage, ...part) => {
      if (going?.rows && going.list === data) {
        rowBuffers.set(made, going.role);
        stats.thinSent++; sentBytes += data.byteLength - going.rows.byteLength;
        return bufferData(target, going.rows, usage);
      }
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
  }
  if (thin || restMs !== null) {
    const { prototype } = Geometry, { setAttribute, setIndex } = prototype;
    prototype.setAttribute = function (name, attribute) {
      if (thin) note(this, name, attribute);
      if (restMs !== null) rests(this, attribute);
      return setAttribute.call(this, name, attribute);
    };
    if (restMs !== null) prototype.setIndex = function (index) {
      const shape = setIndex.call(this, index);
      rests(this, this.index);
      return shape;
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
  function shorten(attribute, role) {
    const array = attribute && !records.has(attribute) && held(attribute);
    if (!array || roles.get(array) !== role || !mayFree(attribute, minBytes)) return;
    const rows = packRows(role, array);
    if (!rows) return;
    const rec = { buffer: null, role, keep: false, free: false, dropped: true, lingers: false, at: 0, version: 0, queued: false };
    records.set(attribute, rec);
    letGo(attribute, rec);
    kept.set(attribute, rows);
    if (checking) originals.set(attribute, array);
    stats.thinKept++; keptBytes += rec.bytes * 2 / 3;
  }
  function shortenSome(time, most) {
    if (!fresh.length || time - fresh[0].at < thinAfterMs) return;
    const start = now();
    let n = 0;
    while (n < fresh.length && time - fresh[n].at >= thinAfterMs && now() - start < most) { const { ref, role } = fresh[n++]; shorten(ref.deref(), role); }
    fresh = fresh.slice(n);
    stats.thinMs += now() - start;
  }

  /** Whether a list that came at `at`, and would go `after` ms later, still waits for somebody who has to read it. */
  const waits = (list, at, after, time) => isWanted !== null && time - at < after + holdMs && isWanted(list, at);
  /** The list behind an attribute: corners of several kinds can share one. */
  const listOf = (attribute) => (attribute?.isInterleavedBufferAttribute ? attribute.data : attribute);
  /** A shape got a list: its time to rest begins, or begins again. */
  function rests(geometry, attribute) {
    const list = listOf(attribute);
    if (!list || !held(list) || !mayFree(list, minBytes)) return;
    let entry = entries.get(geometry);
    if (!entry) entries.set(geometry, (entry = { ref: new WeakRef(geometry), at: 0, naps: 0, queued: false }));
    queue(entry);
  }
  function queue(entry) {
    entry.at = now();
    if (entry.queued) return;
    entry.queued = true;
    resting.push(entry);
  }
  /** Shapes that have rested long enough: their lists are packed next. */
  function ripen(time) {
    if (!packer) return;
    const mature = (it) => (waits(it.attribute, it.at, restMs, time) ? patient : ripe).push(it);
    if (patient.length) { const before = patient; patient = []; before.forEach(mature); }
    if (!resting.length) return;
    const later = [];
    for (const entry of resting) {
      if (time - entry.at < restMs) { later.push(entry); continue; }
      entry.queued = false;
      const geometry = entry.ref.deref(), { at } = entry;
      if (!geometry || ++entry.naps > NAPS) continue;
      for (const list of new Set(Object.values(geometry.attributes).map(listOf))) mature({ attribute: list, item: list.stride ?? list.itemSize, entry, at });
      if (geometry.index) mature({ attribute: geometry.index, item: 3, entry, at });
    }
    resting = later;
  }
  /** The next list that still waits for its first draw, or null. */
  function nextJob() {
    while (next < ripe.length) {
      const { attribute, item, entry } = ripe[next];
      ripe[next++] = null;
      if (asleep.has(attribute)) continue;
      if (!kept.has(attribute)) {
        const list = !records.has(attribute) && held(attribute);
        if (!list || !mayFree(attribute, minBytes)) continue;
        if (roles.has(list)) shorten(attribute, roles.get(list)); // (normals and colors sleep in their short form)
      }
      const rows = kept.get(attribute), list = rows ?? held(attribute), work = packer.begin(list, rows ? 1 : item);
      if (work) return { attribute, entry, rows, list, work, packed: false };
    }
    ripe = []; next = 0;
    return null;
  }
  /** One step for the list in work: a piece, or the end. False when it is over with this list. */
  function goOn({ attribute, entry, rows, list, work }) {
    // (drawn, read, or given other numbers meanwhile: it stays as it is)
    if (rows ? kept.get(attribute) !== rows : records.has(attribute) || held(attribute) !== list) return false;
    if (!job.packed) { job.packed = packer.step(work); return true; }
    const packed = packer.finish(work);
    if (!packed) { stats.notWorth++; return false; }
    shapeOf.set(attribute, entry);
    lieDown(attribute, list, rows, packed);
    stats.slept++;
    return false;
  }
  /** From here on the page has the packed numbers of this list only. */
  function lieDown(attribute, list, rows, packed) {
    if (rows) kept.delete(attribute);
    else {
      const rec = { buffer: null, role: null, keep: false, free: false, dropped: true, lingers: false, at: 0, version: 0, queued: false };
      records.set(attribute, rec);
      letGo(attribute, rec);
    }
    records.get(attribute).packed = { raw: list.byteLength, bytes: packed.bytes }; // (numbers only: the registry holds the record)
    if (checking && !rows) originals.set(attribute, list); // (one in its short form: shorten() has kept it)
    asleep.set(attribute, packed);
    stats.asleep++; asleepBytes += list.byteLength; packedBytes += packed.bytes;
  }
  /** Lists that the game only read lie down again: what was packed is still there, and their numbers are counted again first. */
  function doze(time) {
    const start = now();
    let n = 0;
    for (; n < dozing.length && time - dozing[n].at >= readMs && now() - start < DOZE_MS_PER_BEAT; n++) {
      const { ref, packed } = dozing[n], attribute = ref.deref(), list = attribute && !records.has(attribute) && held(attribute);
      if (!list || list.constructor !== packed.Type || !mayFree(attribute, minBytes) || !packer.same(packed, list)) continue;
      lieDown(attribute, list, null, packed);
      stats.dozed++;
    }
    if (n) dozing = dozing.slice(n);
  }
  /** Once per frame: packs lists for about `ms`. Returns what it took (ms). `seen`: somebody sees the city, so this frame counts for info().mostMs. */
  function sleep(ms, seen = true) {
    if (wokeMs > stats.wakeFrameMs) stats.wakeFrameMs = wokeMs;
    if (wasSeen && frameMs > stats.mostMs) stats.mostMs = frameMs;
    wokeMs = frameMs = 0; wasSeen = seen;
    if (!packer || !(ms > 0)) return 0;
    const { took, longest } = workFor(ms, () => {
      if (!(job ??= nextJob())) return false;
      if (!goOn(job)) job = null;
      return true;
    }, now);
    stats.sleepMs += took; frameMs += took;
    if (longest > stats.sleepStepMs) stats.sleepStepMs = longest;
    return took;
  }

  /** Every half second. `seen`: somebody sees the city, and the beat is short. */
  function beat(time = now(), seen = true) {
    asked = going = null;
    const start = now();
    shortenSome(time, seen ? THIN_MS_PER_BEAT : THIN_MS_UNSEEN);
    doze(time);
    ripen(time);
    frameMs += now() - start;
    if (gl.isContextLost?.()) return;
    const later = [];
    let n = 0;
    for (const attribute of waiting) {
      const rec = records.get(attribute);
      if (!rec.dropped && (n >= FREE_PER_BEAT || time - rec.at < afterMs || waits(attribute, rec.at, afterMs, time))) { later.push(attribute); continue; }
      rec.queued = false;
      // (deleted, or marked for another upload: three reads the array for that, and the upload queues it again)
      if (rec.dropped || rec.keep || attribute.version !== rec.version || !mayFree(attribute, minBytes)) continue;
      free(attribute, rec);
      n++;
    }
    waiting = later;
  }

  /** 0: in the page and on the chip, it leaves the page soon; 1: in the page; 2: packed; 3: on the chip only. */
  function placeOf(list) {
    const rec = list && records.get(list);
    if (!rec) return 1;
    if (rec.free) return rec.buffer ? 3 : 2;
    return rec.queued ? 0 : 1;
  }

  return {
    beat,
    /** With the graphics context gone, whether shapes went with it. */
    lost: () => stats.held > 0,
    sleep,
    /** `wanted(list, at)`: whether somebody still has to read a list (an attribute, or the buffer that several share) that came at `at` (now()). It waits for him. */
    waitFor(wanted) { isWanted = wanted; },
    /** Where the places and the triangles of a shape are, for him who has to read both: the number of placeOf(), 1 only when both are safe. */
    where(geometry) {
      const a = placeOf(listOf(geometry.attributes.position)), b = placeOf(geometry.index), far = Math.max(a, b);
      return far > 1 ? far : Math.min(a, b);
    },
    /** Whether a list is there to pack now. */
    sleepy: () => Boolean(packer && (job || next < ripe.length)),
    /** The packer (sleep-lists.js) comes after the page's own code. `check`: each list is compared when it wakes. */
    sleepWith(it, { check = false } = {}) { packer = it; checking = check; },
    /** Diagnosis: the record of a list that sleeps, or null. Asking does not wake it. */
    asleep: (attribute) => (asleep.has(attribute) ? records.get(attribute) : null),
    info: () => ({ ...stats, waiting: waiting.length, freedMB: Math.round(freedBytes / 1e6), heldMB: Math.round(heldBytes / 1e6), readBackMB: +(readBytes / 1e6).toFixed(1), readBackMs: Math.round(stats.readBackMs),
      fresh: fresh.length, thinSentMB: Math.round(sentBytes / 1e6), thinKeptMB: Math.round(keptBytes / 1e6), thinMs: Math.round(stats.thinMs), thinSendMs: Math.round(stats.thinSendMs),
      resting: resting.length, asleepMB: +(asleepBytes / 1e6).toFixed(3), asleepPackedMB: +(packedBytes / 1e6).toFixed(3), wokenMB: +(wokenBytes / 1e6).toFixed(1), sleepMs: Math.round(stats.sleepMs), wakeMs: Math.round(stats.wakeMs),
      sleepStepMs: +stats.sleepStepMs.toFixed(1), wakeFrameMs: +stats.wakeFrameMs.toFixed(1), mostMs: +stats.mostMs.toFixed(1) }),
    /** Diagnosis: called with (attribute, bytes) for every read-back, and for every list that wakes. */
    watch: (fn, woke = null) => { onReadBack = fn; onWake = woke; },
  };
}
