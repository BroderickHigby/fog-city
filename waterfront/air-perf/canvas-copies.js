// Pictures that the page made itself, on a phone (air-perf 7, 2026-12-24): signs, facades and playing fields drawn on a
// canvas, and pictures written as numbers (DataTexture). They have no file, so texture-gate.js cannot decode them again
// at another size. After a race through the whole city they held 100 MB on the graphics chip: 46 MB of canvases more
// than 400 m away, and 37 MB of pictures on things that were not shown at all. So, after each reading of the scene:
//   - a canvas whose nearest wearer is beyond CANVAS_FAR_M goes to the chip at a quarter of its size a side, and within
//     CANVAS_NEAR_M at full size again, nearest first;
//   - a picture that nothing shown has worn for HIDDEN_MS leaves the chip. three sends it again at its next draw.
// Only the copy on the chip changes. The page keeps the canvas and the numbers, so code that draws on a canvas or reads
// texture.image knows nothing of it. When the game draws on a canvas again, all of it goes up at full size (changed()).
// ?canvasFar=0 turns it off. window.__airPerf.info().textureGate.canvases has its counts.

/** A canvas whose nearest wearer is farther than this goes small; nearer than CANVAS_NEAR_M it is full again. */
export const CANVAS_FAR_M = 400;
export const CANVAS_NEAR_M = 320;
/** The sides of a small copy are divided by this, but not below CANVAS_MIN_PX. */
export const CANVAS_DIV = 4;
export const CANVAS_MIN_PX = 64;
/** Smaller pictures are left alone. */
export const CANVAS_MIN_PIXELS = 192 * 192;
/** How long nothing shown wears a picture before it leaves the chip. */
export const HIDDEN_MS = 20000;
/** How long the game has not drawn on a canvas before it may go small. */
export const STILL_MS = 30000;
/** Canvases that change size after one reading of the scene. */
export const PER_READING = 2;

const isCanvas = (data) => (typeof HTMLCanvasElement !== 'undefined' && data instanceof HTMLCanvasElement) || (typeof OffscreenCanvas !== 'undefined' && data instanceof OffscreenCanvas);
/** Whether the page can send this picture again: its canvas or its numbers are still there. */
const remade = ({ data, dataReady }) => dataReady !== false && data?.width > 0 && !(data.depth > 1) && (isCanvas(data) || ArrayBuffer.isView(data.data));
const smallSide = (side) => Math.max(Math.min(side, CANVAS_MIN_PX), Math.round(side / CANVAS_DIV));

export function createCanvasCopies(renderer, { makeCanvas = () => document.createElement('canvas') } = {}) {
  const stats = { small: 0, away: 0, savedMB: 0, shrunk: 0, grown: 0, left: 0, redrawn: 0 };
  const states = new WeakMap(); // TextureSource -> { textures, version, drawnAt, small, away, keep, hiddenAt }
  let seen = new Map(); // TextureSource -> { d, textures } from the reading under way
  let paper = null; // the canvas that small copies are drawn on

  const onChip = (texture) => renderer.properties.has(texture) && renderer.properties.get(texture).__webglTexture !== undefined;
  const megabytes = ({ data }) => data.width * data.height * 4 * 4 / 3 / 1e6; // (with its smaller copies for the distance)
  /** three deletes the chip's copy with the last texture that uses it, and sends the picture again at the next draw. */
  const leave = (own) => { for (const t of own.textures) t.dispose(); own.small = false; };

  function shrink(source, own) {
    const whole = source.data;
    paper ??= makeCanvas();
    paper.width = smallSide(whole.width); paper.height = smallSide(whole.height); // (this clears it too)
    const pen = paper.getContext('2d');
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(whole, 0, 0, paper.width, paper.height);
    const used = own.textures.filter(onChip);
    leave(own);
    source.data = paper; // (three reads it inside the call, and keeps nothing of it)
    try { for (const t of used) renderer.initTexture(t); } finally { source.data = whole; }
    own.small = true;
  }

  return {
    /** An object of the scene wears this picture, `d` metres away; Infinity when the object is not shown. */
    saw(texture, d) {
      const { source } = texture, e = seen.get(source);
      if (e) { if (d < e.d) e.d = d; e.textures.add(texture); return; }
      if (texture.isRenderTargetTexture || texture.isVideoTexture || texture.mipmaps?.length || !remade(source) || source.data.width * source.data.height < CANVAS_MIN_PIXELS) return;
      seen.set(source, { d, textures: new Set([texture]) });
    },
    /** The whole scene has been read. */
    read(now) {
      const near = [], far = [];
      for (const [source, { d, textures }] of seen) {
        let own = states.get(source);
        if (!own) states.set(source, (own = { textures: [], version: NaN, drawnAt: now, small: false, away: false, keep: false, hiddenAt: null }));
        own.textures = [...textures];
        const version = own.textures.reduce((sum, t) => sum + t.version, 0), up = own.textures.some(onChip);
        if (own.version !== version) { own.version = version; own.drawnAt = now; }
        if (d < Infinity) { own.hiddenAt = null; own.away = false; } else own.hiddenAt ??= now;
        if (own.away && up) { own.away = false; own.keep = true; } // (nothing shown wears it, and still a draw asked for it: a shader's own uniform)
        if (up && own.hiddenAt !== null && !own.keep && now - own.hiddenAt >= HIDDEN_MS) { leave(own); own.away = true; stats.left++; }
        else if (up && own.small && d < CANVAS_NEAR_M) near.push([d, own]);
        else if (up && !own.small && d > CANVAS_FAR_M && d < Infinity && isCanvas(source.data) && now - own.drawnAt >= STILL_MS) far.push([source, own]);
      }
      near.sort((a, b) => a[0] - b[0]);
      for (const [, own] of near.slice(0, PER_READING)) { leave(own); stats.grown++; }
      for (const [source, own] of far.slice(0, PER_READING)) { shrink(source, own); stats.shrunk++; }
      let saved = 0;
      stats.small = stats.away = 0;
      for (const source of seen.keys()) {
        const own = states.get(source);
        if (own.away) { stats.away++; saved += megabytes(source); } else if (own.small) { stats.small++; saved += megabytes(source) * (1 - 1 / CANVAS_DIV ** 2); }
      }
      stats.savedMB = Math.round(saved);
      seen = new Map();
    },
    /** The game has drawn on this picture. A small copy has no room for the new one, so it goes: the next draw sends the whole canvas. */
    changed(texture) {
      const own = texture.source && states.get(texture.source);
      if (own?.small) { leave(own); stats.redrawn++; }
    },
    info: () => ({ ...stats }),
  };
}
