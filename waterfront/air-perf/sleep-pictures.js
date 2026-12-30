// Pictures that the page has painted itself, packed without any loss while nobody needs them (issue 600).
//
// Signs, shop windows, name boards and playing fields are painted on canvases. Once the graphics chip has such a picture
// nobody reads its canvas again, and still the page kept all of them: 107 MB after 45 seconds of a ride on a tablet. Most of
// them are areas of one color with letters on them, and packed they take a tenth of that.
//   - A picture that the game has left alone for a while (canvas-copies.js says which) is read, a large one in strips, and goes
//     through the packer of sleep-lists.js: some 5 ms for each MB on a slow computer, a few of them in a frame.
//   - From then on `source.data` is a getter. Whoever reads it, three.js for an upload or the game to draw on it again, gets
//     a canvas with the same pixels, and the picture is awake, as if nothing had been.
//   - The old canvas goes when the page clears its memory. While somebody in the game still holds it, or the pen that draws
//     on it, a reader gets that very canvas, with all that was drawn on it since.
//   - A picture that goes to the chip once more, at another size, is opened for this one use, a strip in a frame, and sleeps on:
//     order(). So no draw has to open one, as long as the chip keeps at least a small copy of what sleeps (canvas-copies.js).
// (A canvas keeps a color multiplied by its opacity. What is read from it and written to it again is the same color: the way
// there and back is off by less than half a step.)
// ?canvasSleep=0 turns it off; ?canvasSleep=check compares each picture that comes back with what was put away.
import { WORTH, workFor } from './sleep-lists.js';

/** How much of a picture is read at a time: most signs in one go, as each reading waits for the graphics process. */
export const STRIP_BYTES = 1 << 21;

export const isCanvas = (data) => (typeof HTMLCanvasElement !== 'undefined' && data instanceof HTMLCanvasElement) || (typeof OffscreenCanvas !== 'undefined' && data instanceof OffscreenCanvas);

/** Gives a source another picture for as long as use() runs, whether its own one sleeps or not. */
export function show(source, picture, use) {
  const before = Object.getOwnPropertyDescriptor(source, 'data');
  Object.defineProperty(source, 'data', { value: picture, configurable: true, enumerable: true, writable: true });
  try { return use(); } finally { Object.defineProperty(source, 'data', before); }
}

export function createPictureSleep({ makeCanvas = () => document.createElement('canvas'), now = () => performance.now() } = {}) {
  const stats = { slept: 0, notWorth: 0, woken: 0, lent: 0, wrong: 0, sleepMs: 0, sleepStepMs: 0, wakeMs: 0, wakeFrameMs: 0 };
  const asleep = new WeakMap(); // TextureSource -> { width, height, strips, bytes, canvas, pen, before }: the canvas and its pen are weak references
  const nights = new WeakMap(); // TextureSource -> { n, at }: how often it was woken, and when the last time. n Infinity: it stays awake
  let packer = null, checking = false, onWake = null;
  let queue = [], job = null, wanted = [], opening = null, desk = null, wokeMs = 0;

  /** The canvas behind a source, unless it sleeps. */
  const canvasOf = (source) => { const data = Object.getOwnPropertyDescriptor(source, 'data')?.value; return isCanvas(data) ? data : null; };
  /** The canvas that was put away, if somebody in the game still holds it. (In Safari's engine a pen does not keep the canvas object that we know, only what is behind it.) */
  const held = ({ canvas, pen }) => canvas.deref() ?? pen.deref()?.canvas;
  /** Paints one packed strip on a canvas, from the row y on. Returns the row after it. */
  function lay(strip, { width }, canvas, y) {
    const image = new ImageData(packer.openOnce(strip), width);
    canvas.getContext('2d').putImageData(image, 0, y);
    return y + image.height;
  }
  /** Paints all that is packed on a canvas, at once: somebody reads it now. */
  function paint(own, canvas) {
    const t = now();
    canvas.width = own.width; canvas.height = own.height;
    let y = 0;
    for (const strip of own.strips) y = lay(strip, own, canvas, y);
    const ms = now() - t; stats.wakeMs += ms; wokeMs += ms;
    compare(own, canvas);
    return canvas;
  }
  const compare = (own, canvas) => { if (own.before && !isAsBefore(own, canvas.getContext('2d'))) stats.wrong++; };
  function isAsBefore({ width, before }, pen) {
    let y = 0;
    for (const strip of before) {
      const rows = strip.length / 4 / width, got = pen.getImageData(0, y, width, rows).data;
      for (let i = 0; i < strip.length; i++) if (got[i] !== strip[i]) return false;
      y += rows;
    }
    return true;
  }
  function awake(source, data) {
    asleep.delete(source);
    Object.defineProperty(source, 'data', { value: data, configurable: true, enumerable: true, writable: true });
  }
  const behind = {
    configurable: true, enumerable: true,
    get() {
      const own = asleep.get(this);
      let canvas = held(own);
      if (!canvas || own.before) { const painted = paint(own, makeCanvas()); canvas ??= painted; }
      awake(this, canvas);
      nights.set(this, { n: (nights.get(this)?.n ?? 0) + 1, at: now() });
      stats.woken++;
      onWake?.(this, own.width * own.height * 4);
      return canvas;
    },
    set(data) { awake(this, data); },
  };

  /** The next picture that may sleep, or null. */
  function nextJob() {
    while (queue.length) {
      const source = queue.pop(), canvas = canvasOf(source), pen = canvas?.getContext('2d');
      if (pen) return { source, canvas, pen, version: source.version, width: canvas.width, height: canvas.height, rows: Math.max(1, Math.floor(STRIP_BYTES / 4 / canvas.width)), y: 0, work: null, strips: [], bytes: 0, before: checking ? [] : null };
      if (canvas) nights.set(source, { n: Infinity, at: 0 }); // (it draws in 3D, or shows a picture of somebody else: it has no pen)
    }
    return null;
  }
  /** One step for the picture in work: a strip is read, a piece of it is packed, or it lies down. False when it is over with this picture. */
  function goOn() {
    const { source, canvas, pen, width, height } = job;
    // (drawn on, or replaced, meanwhile: it stays as it is)
    if (canvasOf(source) !== canvas || source.version !== job.version || canvas.width !== width || canvas.height !== height) return false;
    if (job.work) {
      if (!packer.step(job.work)) return true;
      const strip = packer.finish(job.work, { worth: Infinity });
      job.strips.push(strip); job.bytes += strip.bytes; job.work = null;
      return true;
    }
    if (job.y < height) {
      const rows = Math.min(job.rows, height - job.y), { data } = pen.getImageData(0, job.y, width, rows);
      job.work = packer.begin(data, 4); job.y += rows;
      job.before?.push(data);
      return true;
    }
    if (job.bytes > width * height * 4 * WORTH) { stats.notWorth++; nights.set(source, { n: Infinity, at: 0 }); return false; }
    asleep.set(source, { width, height, strips: job.strips, bytes: job.bytes, canvas: new WeakRef(canvas), pen: new WeakRef(pen), before: job.before });
    Object.defineProperty(source, 'data', behind);
    stats.slept++;
    return false;
  }
  /** The desk's memory goes at once. */
  const clearDesk = () => { if (desk) desk.width = desk.height = 1; };
  /** One step for a picture that somebody has ordered: a strip of it is opened on the desk, or it is used. */
  function openOn() {
    const order = opening ?? { ...wanted.shift(), own: null, i: 0, y: 0 }, own = asleep.get(order.source), canvas = own ? held(own) : canvasOf(order.source);
    opening = null; // (after an error nobody goes on with half a picture)
    if (canvas || !own) { // (awake, or the game still holds it: nothing to open)
      if (order.own) clearDesk();
      if (own && !order.use) awake(order.source, canvas); else if (canvas) order.use?.(canvas);
      return;
    }
    if (order.own !== own) { desk ??= makeCanvas(); desk.width = own.width; desk.height = own.height; order.own = own; order.i = order.y = 0; }
    if (order.i < own.strips.length) { order.y = lay(own.strips[order.i++], own, desk, order.y); opening = order; return; }
    stats.lent++;
    compare(own, desk);
    if (!order.use) { awake(order.source, desk); desk = null; return; }
    try { order.use(desk); } finally { clearDesk(); }
  }
  function step() {
    if (opening || wanted.length) { openOn(); return true; }
    if (!(job ??= nextJob())) return false;
    let more = false;
    // (a canvas with a picture of another site on it: nobody may read it)
    try { more = goOn(); } catch { nights.set(job.source, { n: Infinity, at: 0 }); }
    if (!more) job = null;
    return true;
  }

  return {
    /** The packer (sleep-lists.js) comes after the page's own code. */
    sleepWith(it, { check = false } = {}) { packer = it; checking = check; },
    /** The canvases that the game has left alone for `stillMs`, after each reading of the scene. One that was woken rests longer each time. */
    offer(sources, stillMs, time = now()) {
      if (packer) queue = sources.filter((source) => { const night = nights.get(source); return !night || time - night.at >= stillMs * 2 ** night.n; });
    },
    /** What the chip wants next, the most urgent first: [{ source, use }]. use(canvas) gets the picture for this one call; one that sleeps
     *  is opened for it a strip at a time, and sleeps on. Without a use it is awake from then on: somebody may ask for it soon. A new
     *  list takes the place of the old one: a picture that is half open and stands in it goes on where it was. */
    order(list) {
      const goesOn = opening && list.find(({ source }) => source === opening.source);
      if (goesOn) opening.use = goesOn.use; else if (opening) { opening = null; clearDesk(); }
      wanted = list.filter((it) => it !== goesOn);
    },
    /** Whether a picture is there to open or to pack now. */
    sleepy: () => Boolean(packer && (opening || wanted.length || job || queue.length)),
    /** Once a frame: opens what is ordered, then packs pictures, for about `ms`. Returns what it took (ms). */
    sleep(ms) {
      if (wokeMs > stats.wakeFrameMs) stats.wakeFrameMs = wokeMs;
      wokeMs = 0;
      if (!packer || !(ms > 0)) return 0;
      const { took, longest } = workFor(ms, step, now);
      stats.sleepMs += took;
      if (longest > stats.sleepStepMs) stats.sleepStepMs = longest;
      return took;
    },
    /** { width, height, bytes } of a picture that sleeps, else undefined. Asking does not wake it. */
    asleep: (source) => asleep.get(source),
    info: () => ({ ...stats, sleepMs: Math.round(stats.sleepMs), sleepStepMs: +stats.sleepStepMs.toFixed(1), wakeMs: Math.round(stats.wakeMs), wakeFrameMs: +stats.wakeFrameMs.toFixed(1) }),
    /** Diagnosis: called with (source, bytes) for every picture that a reader wakes. */
    watch(woke) { onWake = woke; },
  };
}
