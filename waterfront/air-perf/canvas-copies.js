// Pictures that the page made itself, on a phone (air-perf 7, 2026-12-24): signs, facades and playing fields drawn on a
// canvas, and pictures written as numbers (DataTexture). They have no file, so texture-gate.js cannot decode them again
// at another size. After a race through the whole city they held 100 MB on the graphics chip: 46 MB of canvases more
// than 400 m away, and 37 MB of pictures on things that were not shown at all. So, after each reading of the scene:
//   - a canvas whose nearest wearer is beyond CANVAS_FAR_M goes to the chip at a quarter of its size a side, and within
//     CANVAS_NEAR_M at full size again, nearest first;
//   - a picture that nothing shown has worn for HIDDEN_MS leaves the chip. three sends it again at its next draw. (If one comes
//     all the same, a shader has it in a uniform of its own: then it stays.)
//   - the page's own canvas sleeps packed once the game has left it alone for STILL_MS (sleep-pictures.js), but not before
//     the chip has at least the small copy: the draw that needs it first finds that one there, and has nothing to open.
//     That goes for one that left the chip (once it is sure that no shader draws it all the same), and for one that no draw
//     has asked for yet: it goes whole within CANVAS_AHEAD_M.
// Code that draws on a canvas or reads texture.image knows nothing of it: what it finds is the canvas as it was. When the
// game draws on a canvas again, all of it goes up at full size (changed()).
// ?canvasFar=0 turns it off. window.__airPerf.info().textureGate.canvases has its counts.

import { isCanvas, show } from './sleep-pictures.js';

/** A canvas whose nearest wearer is farther than this goes small; nearer than CANVAS_NEAR_M it is full again. */
export const CANVAS_FAR_M = 400;
export const CANVAS_NEAR_M = 320;
/** One that the chip has never had whole goes whole within this: until then its small copy is as sharp as the screen. */
export const CANVAS_AHEAD_M = 150;
/** The sides of a small copy are divided by this, but not below CANVAS_MIN_PX. */
export const CANVAS_DIV = 4;
export const CANVAS_MIN_PX = 64;
/** Smaller pictures are left alone. */
export const CANVAS_MIN_PIXELS = 192 * 192;
/** How long nothing shown wears a picture before it leaves the chip. */
export const HIDDEN_MS = 20000;
/** How long no draw has asked for one that left before its small copy goes up. */
export const SURE_MS = 5000;
/** How long the game has not drawn on a canvas before it may go small. */
export const STILL_MS = 30000;
/** Canvases that change size after one reading of the scene, where none sleeps. (Else the time in a frame is the limit.) */
export const PER_READING = 2;

/** Whether the page can send this picture again: its canvas or its numbers are still there. */
const remade = ({ data, dataReady }) => dataReady !== false && data?.width > 0 && !(data.depth > 1) && (isCanvas(data) || ArrayBuffer.isView(data.data));
const smallSide = (side) => Math.max(Math.min(side, CANVAS_MIN_PX), Math.round(side / CANVAS_DIV));

/** pictures: createPictureSleep(), or null: the page keeps every canvas as it is. */
export function createCanvasCopies(renderer, { makeCanvas = () => document.createElement('canvas'), pictures = null } = {}) {
  const stats = { small: 0, away: 0, savedMB: 0, shrunk: 0, grown: 0, left: 0, redrawn: 0, asleep: 0, asleepMB: 0, packedMB: 0 };
  const states = new WeakMap(); // TextureSource -> { textures, version, drawnAt, small, whole, away, leftAt, keep, hiddenAt }
  let seen = new Map(); // TextureSource -> { d, textures } from the reading under way
  let paper = null; // the canvas that small copies are drawn on

  const onChip = (texture) => renderer.properties.has(texture) && renderer.properties.get(texture).__webglTexture !== undefined;
  /** What is asked for its size only: a picture that sleeps does not wake for it. */
  const sizeOf = (source) => pictures?.asleep(source) ?? source.data;
  const megabytes = (source) => { const { width, height } = sizeOf(source); return width * height * 4 * 4 / 3 / 1e6; }; // (with its smaller copies for the distance)

  /** three deletes the chip's copy with the last texture that uses it, and sends the picture again at the next draw.
   *  Whether the copy is gone: a clone that no reading has seen yet may still hold it. Then the next reading tries again. */
  function leave(own) {
    const copies = new Set(own.textures.filter(onChip).map((t) => renderer.properties.get(t).__webglTexture)), before = renderer.info.memory.textures;
    for (const t of own.textures) t.dispose();
    return before - renderer.info.memory.textures >= copies.size;
  }
  /** The chip gets this picture in place of what it has now. (three reads it inside the call, and keeps nothing of it) */
  function send(source, own, picture) {
    const there = own.textures.filter(onChip);
    if (!leave(own)) return false;
    show(source, picture, () => { for (const t of there.length ? there : own.textures) renderer.initTexture(t); });
    return true;
  }
  /** The small copy, in place of the whole one or for a picture that the chip does not have. */
  function shrink(source, own, whole, up) {
    if (own.small || source.version !== own.version || own.textures.some(onChip) !== up) return; // (drawn, or drawn on, since it was asked for)
    paper ??= makeCanvas();
    paper.width = smallSide(whole.width); paper.height = smallSide(whole.height); // (this clears it too)
    const pen = paper.getContext('2d');
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(whole, 0, 0, paper.width, paper.height);
    if (send(source, own, paper)) { own.small = true; stats.shrunk++; }
  }
  function grow(source, own, whole) {
    if ((own.small || !own.textures.some(onChip)) && send(source, own, whole)) { own.small = false; own.whole = true; stats.grown++; }
  }

  return {
    /** An object of the scene wears this picture, `d` metres away; Infinity when the object is not shown. */
    saw(texture, d) {
      const { source } = texture, e = seen.get(source);
      if (e) { if (d < e.d) e.d = d; e.textures.add(texture); return; }
      if (!pictures?.asleep(source) && (texture.isRenderTargetTexture || texture.isVideoTexture || texture.mipmaps?.length || !remade(source) || source.data.width * source.data.height < CANVAS_MIN_PIXELS)) return;
      seen.set(source, { d, textures: new Set([texture]) });
    },
    /** The whole scene has been read. */
    read(now) {
      const near = [], far = [], ahead = [], open = [], still = [];
      for (const [source, { d, textures }] of seen) {
        let own = states.get(source);
        if (!own) states.set(source, (own = { textures: [], version: NaN, drawnAt: now, small: false, whole: false, away: false, leftAt: 0, keep: false, hiddenAt: null }));
        // (a clone whose wearer has left the scene can still be on the chip: its copy changes with the others)
        own.textures = [...textures, ...own.textures.filter((t) => !textures.has(t) && onChip(t))];
        if (own.version !== source.version) { own.version = source.version; own.drawnAt = now; }
        const shown = d < Infinity;
        let up = own.textures.some(onChip);
        if (!up) own.small = false; else if (!own.small) own.whole = true; // (somebody else may have let the small one go)
        if (shown) { own.hiddenAt = null; own.away = own.keep = false; } else own.hiddenAt ??= now;
        if (own.away && up && !own.small) { own.away = false; own.keep = true; } // (nothing shown wears it, and still a draw asked for it: a shader's own uniform)
        if (!shown && !own.away && !own.keep && now - own.hiddenAt >= HIDDEN_MS) {
          if (own.small || !up) own.away = true;
          else if (pictures?.asleep(source)) open.push({ source }); // (a draw may still ask for it: it is opened before it goes)
          else if (leave(own)) { up = false; own.away = true; own.leftAt = now; stats.left++; }
        }
        if (up && own.small && shown && d < (own.whole ? CANVAS_NEAR_M : CANVAS_AHEAD_M)) near.push([d, source, own]);
        if (now - own.drawnAt < STILL_MS || source.version === 0) continue; // (version 0: the game has not said yet that it is finished)
        const sleeps = Boolean(pictures?.asleep(source));
        if (!sleeps && !isCanvas(source.data)) continue;
        if (up) {
          if (!own.small && shown && d > CANVAS_FAR_M) far.push([source, own]);
          if (!sleeps) still.push(source);
        } else if (pictures && !own.away && d < CANVAS_AHEAD_M) near.push([d, source, own]);
        else if (pictures && (own.away ? now - own.leftAt >= SURE_MS : shown)) ahead.push([source, own]);
      }
      near.sort((a, b) => a[0] - b[0]);
      const wanted = [
        ...near.map(([, source, own]) => ({ source, use: (whole) => grow(source, own, whole) })),
        ...far.map(([source, own]) => ({ source, use: (whole) => shrink(source, own, whole, true) })),
        ...ahead.map(([source, own]) => ({ source, use: (whole) => shrink(source, own, whole, false) })),
        ...open,
      ];
      if (pictures) { pictures.order(wanted); pictures.offer(still, STILL_MS, now); } else for (const { source, use } of wanted.slice(0, PER_READING)) use(source.data);
      let saved = 0, sleeping = 0, packed = 0;
      stats.small = stats.away = stats.asleep = 0;
      for (const source of seen.keys()) {
        const own = states.get(source), night = pictures?.asleep(source);
        if (night) { stats.asleep++; sleeping += night.width * night.height * 4; packed += night.bytes; }
        if (own.away) stats.away++;
        if (own.small) stats.small++;
        if (own.whole && (own.small || own.away)) saved += megabytes(source) * (own.small ? 1 - 1 / CANVAS_DIV ** 2 : 1); // (against what the chip had of it)
      }
      stats.savedMB = Math.round(saved); stats.asleepMB = +(sleeping / 1e6).toFixed(1); stats.packedMB = +(packed / 1e6).toFixed(1);
      seen = new Map();
    },
    /** The game has drawn on this picture. A small copy has no room for the new one, so it goes: the next draw sends the whole canvas. */
    changed(texture) {
      const own = texture.source && states.get(texture.source);
      if (own?.small && leave(own)) { own.small = false; stats.redrawn++; }
    },
    /** Whether this picture sleeps: who asks it for its data wakes it. */
    sleeps: (source) => Boolean(pictures?.asleep(source)),
    info: () => ({ ...stats, ...pictures?.info() }),
  };
}
