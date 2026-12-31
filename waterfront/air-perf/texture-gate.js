// Texture gate (air-perf 2, 2026-12-01): large images are decoded off the main thread and uploaded a few
// per frame, instead of many in one frame.
//
// While the player drives, held files keep arriving (deck surfaces at 1024 px, facade trims at 2048 px).
// A TextureLoader texture holds an <img>; three uploads it on its first draw with texImage2D, and the
// browser decodes the PNG/WebP right there, on the main thread: 30 to 130 ms per image at CPU x3, often
// several in one frame (frames of 1 to 2 s in the first 20 s of the ride along). Here, once installed:
//   - `texture.needsUpdate = true` on a 2D texture whose image is a large <img> or ImageBitmap does not
//     mark it for upload at once. The texture waits in a queue (as if its file were still loading: three
//     draws it with its empty texture until then).
//   - each frame, waiting <img>s are decoded to ImageBitmaps with createImageBitmap on the file's bytes (kept
//     by the load: load-time/index.js; else fetched again from the HTTP cache), on the browser's image
//     threads, asked-for ones first (see below). The texture's flipY, premultiplyAlpha and colour conversion
//     go into the bitmap, as WebGL would have applied them on upload (WebGL ignores them for an ImageBitmap). Textures that share one image and the same flags
//     share one new source (one upload).
//   - a decoded texture that a draw asks for (a standard map slot of a material being drawn) is uploaded
//     in the frame callback (renderer.initTexture), until the frame's budget is spent (frameBudgetMs, at
//     least one per frame). Until then the material draws with three's empty texture, as while its file
//     loads.
//   - an asked-for map whose decode has not come back in 1 s (a main thread too busy to take the answer)
//     uploads from its <img>, one per frame at most: never blank for long, never several in one frame.
//   - a decoded texture no draw has asked for in 3 s (far away, or held in a shader's own uniform) is
//     released without an upload, a few per frame: it uploads on its first draw, as before.
//
// Decoded pictures are not kept (2026-12-04). three keeps a texture's decoded picture for as long as the
// texture lives, beside the copy on the GPU: 16 MB for a 2048 px map. In Safari on a Mac the menu held
// 3.3 GB of them (5.9 GB for the page) once the start area had loaded. So, with `evict` on:
//   - the gate remembers the file bytes a picture was decoded from (a Blob: small, and the browser may
//     keep it on disk);
//   - EVICT_AFTER_MS after a texture's upload, when no texture of the same picture still waits for its
//     own upload, the picture is closed and three is told its pixels are on the GPU already
//     (source.dataReady = false: a later update of the same texture keeps what the GPU has);
//   - a texture that needs the pixels again (a copy with another wrap, filter or colour space, or the
//     same texture after it was disposed) waits as if its file were loading while the bytes are decoded
//     again, off the main thread, and is released a few seconds after its upload as before.
// Only pictures of EVICT_MIN_PIXELS or more, decoded from bytes by this page. ?texEvict=0 turns it off.
//
// Far pictures are small (2026-12-04). The menu uploaded the maps of the whole city wherever the player
// stood: 4.1 GB of textures in Safari (97 maps of 2048 px, 221 of 1024 px), most of them on things
// kilometres away, where a pixel of the screen covers a metre of wall. So, with `far` on (it needs `evict`):
//   - the gate reads the scene a few hundred objects a frame and keeps, for every picture it could decode
//     again, the distance from the camera to the nearest object that wears it (its bounding sphere; a
//     narrow lens counts as nearer);
//   - a picture whose nearest wearer is beyond FAR_M is decoded at a quarter of its size (a sixteenth of
//     the memory) and uploaded so, before its first upload when the distance is known by then, else in
//     place of the full copy;
//   - once a wearer is within NEAR_M the full picture is decoded again and takes its place, nearest
//     first, one a frame; the city counts those as still arriving (the start waits for them);
//   - a picture nothing in the scene wears (a shader's own uniform, a model not placed yet), an object
//     three does not cull by its bounds, and a skinned mesh are always near.
// ?texFar=0 turns it off; ?texFar=<metres> sets FAR_M (NEAR_M follows at 7/9).
// Small copies come with the start (2026-12-25, load-time/small-pictures.mjs): a texture whose file is a Blob with full()
// is worn at once, like a far picture that is small. full() gives the whole file later, and the texture takes it then: worn
// by an object near by or read by a shader's own uniform, one a frame, else once an object that wears it comes near.
// Large pictures go up in strips (2026-12-23, `strips`): a few rows a frame inside the budget, one picture at a
// time, while the texture still counts as waiting (strip-upload.mjs). ?texStrips=0 turns it off.
// Phones are capped (2026-12-23). iPhone Safari stops a page near 2 GB, and decoded pictures and the copies on the
// graphics chip both count there. With capPx (a phone or tablet at Low: device-profile.mjs):
//   - a picture file larger than capPx a side is decoded at capPx: a glTF map's createImageBitmap reads the size from
//     the file's first bytes and asks for the smaller copy, and an <img> texture's decode does the same. Maps that hold
//     no colour (normals, roughness) are decoded at dataPx: glTF ones are named by load-time/data-maps.mjs;
//   - pictures from PHONE_MIN_PIXELS are closed after their upload and have a small far copy (512 x 512 elsewhere);
//   - an object whose bounds nobody has asked for yet gets them here (elsewhere it counts as near);
//   - a slow decode is waited for (PHONE_WAIT_MS from its start): the way out, the <img> itself, is the full-size picture;
//   - few pictures are open at once while the city loads (the page is largest then): each is closed soon after its
//     upload (PHONE_EVICT_AFTER_MS), and a decode waits while the open ones and those being decoded weigh over
//     PHONE_OPEN_MB. A picture being decoded counts at its file's full size: the browser holds all of it until the small
//     copy is made, and the city's files are 1.6 GB at full size.
// A computer with a small graphics chip has a limit too (2026-12-31, issue 939): at Medium 2.5 GB of pictures lay on the chip, and Safari took the graphics
// away on a Mac with 7 GB (issue 909). There the room of a picture counts (byRoom, roomSize), and one that a shader reads as numbers, the distance to the shore,
// is whole (wholeNumbers): out of a smaller one it reads wrong places. The limit is about the size only (thrifty: false): with a phone's other thrift, few
// pictures open and few decodes at once, a third of the city came in too late.
// Elsewhere at Low a model's large picture (HALVE_FROM_PX and more a side) is opened once, at half its size (2026-12-29, issue 799). Before, it
// was opened at its full size, the half one was made from it, and neither was closed: a first visit held up to 899 MB of open
// pictures while the city loaded, and Safari's engine stopped the page. Now load-time/data-maps.mjs names a model's pictures
// (fcModel), a worker makes the half one from the file's bytes, and it is closed after its upload as every other picture. (One that
// was opened before the menu was playable is halved as before, and then closed.)
// On every computer: while more than MANY_OPEN_MB are open, one that an object wears is closed as soon as on a phone.
// A decode that comes back after its wait is closed: it is not used, and its pixels would wait for the garbage collector. (A small graphics chip of a computer uses it: comesLate)
// Any failure (no createImageBitmap, an SVG, a fetch error) releases the texture as it was. Off with
// ?quality=cinema, ?trailer=, ?texGate=0. window.__airPerf.info().textureGate has its counts.
import * as T from 'three';
import { phase, settleShare } from './ready.js';
import { isAnswered } from '../menu-starts/asked.mjs';
import { isMissed } from './look-around.js';
import { createStripUploader, uploadCostMs } from './strip-upload.mjs';

/** <img> textures from this many pixels are decoded off the main thread (smaller ones decode quickly). */
export const MIN_PIXELS = 256 * 256;
/** ImageBitmap textures (glTF maps, already decoded) from this many pixels wait for their turn to upload. */
export const MIN_BITMAP_PIXELS = 1024 * 1024;
/** Once the menu is playable (air-perf 4): every glTF map from this size waits for its turn. Before, the maps
 *  under 1024 px (most of the 600 that arrive in the first 20 s) were uploaded inside the draw that first
 *  used them, many in one frame: a fifth of the main thread while a district came in. */
export const MIN_BITMAP_PIXELS_PLAY = 128 * 128;
/** A new object is left out of the picture while its maps wait (it would be black), at most this long. */
export const MAX_SKIP_MS = 4000;
/** Upload time per frame while the game waits for the city (the menu before the city is complete, a race
 *  start's dark screen: air-perf/ready.js). */
export const SETTLE_FRAME_MS = 40;
/** Upload time per frame once the menu is playable (at least one texture per frame), more when many wait. */
export const FRAME_MS = 5;
// (a frame that already took long, as while a district streams in, may also spend up to 30 % of its length,
// at most 60 ms: the asked-for maps then come in within a few frames instead of seconds)
/** A waiting map asked for by a draw within this distance holds a start (stats.wantedNear). */
export const WANT_NEAR_M = 600;
export const frameBudgetMs = (waitingCount, frameMs = 16) => Math.max(FRAME_MS + Math.min(8, waitingCount * 0.04), Math.min(60, 0.3 * frameMs));
/** In play (air-perf 4): a fixed, small budget. The rule above gave a slow frame more upload time, which kept it slow. */
export const PLAY_FRAME_MS = 4;
// (while the game waits for the city: up to half of the frame's length, so slow frames do not slow the uploads)
export const playBudgetMs = (settling, waitingCount = 0, frameMs = 16, scale = 1, stretch = 1) => (settling ? scale * Math.max(SETTLE_FRAME_MS, Math.min(150, 0.5 * frameMs)) : PLAY_FRAME_MS * stretch); // (stretch: slow frames, ready.js)
/** In play, a large picture's strips may take this share of a slow frame (at most STRIP_FRAME_MS): 4 ms of a 100 ms frame would keep it waiting for seconds. */
export const STRIP_SHARE = 0.15;
export const STRIP_FRAME_MS = 16;
export const stripBudgetMs = (budget, frameMs) => Math.max(budget, Math.min(STRIP_FRAME_MS, STRIP_SHARE * frameMs));
/** Decoded textures no draw asked for, released (not uploaded) per frame. */
export const LAZY_PER_FRAME = 4;
/** How long a decoded texture waits for a draw to ask for it before it is released anyway. */
export const LAZY_AFTER_MS = 3000;
/** How long an asked-for map waits for its decode before it uploads from its <img> (as before). */
export const WANT_WAIT_MS = 1000;
/** In play the wait is long: a decode on the main thread is a 40 to 120 ms frame (air-perf 4). */
export const PLAY_WANT_WAIT_MS = 6000;
/** The material slots a draw is checked for (three's standard maps). */
export const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap',
  'lightMap', 'specularMap', 'displacementMap', 'clearcoatNormalMap', 'clearcoatMap', 'clearcoatRoughnessMap',
  'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap', 'specularIntensityMap', 'specularColorMap',
  'iridescenceMap', 'iridescenceThicknessMap', 'anisotropyMap', 'matcap', 'gradientMap'];
/** Low (air-perf 3; Medium too until 2026-12-03, now only on ?texHalf=1): a map this many pixels on a side or more arrives at half its size (a quarter of
 *  the upload and of the GPU memory) once the menu is playable. A 2048 px facade trim took 33 to 120 ms to
 *  upload at CPU x3; some 30 of them arrive in the first 20 s of the ride along. Mipmaps make the two the
 *  same picture from a few metres away. The start's own maps (before the first frame) keep their size. */
export const HALVE_FROM_PX = 2048;
export const halvedSize = (w, h) => (Math.max(w, h) >= HALVE_FROM_PX ? [Math.max(1, w >> 1), Math.max(1, h >> 1)] : null);
/** Image decodes running at once (the rest wait in the gate's two lanes: asked-for maps first). */
export const DECODE_LANES = 24;
/** Decoded pictures from this size are closed once the GPU has them (smaller ones are not worth a second decode). */
export const EVICT_MIN_PIXELS = 512 * 512;
/** How long after its last upload a picture is kept (copies of the texture with other settings upload in that time). */
export const EVICT_AFTER_MS = 4000;
/** While the open pictures of EVICT_MIN_PIXELS or more weigh more than this, one that something wears is closed as soon as on a phone
 *  (PHONE_EVICT_AFTER_MS): a city that loads opens hundreds of them in a few long frames. */
export const MANY_OPEN_MB = 128;
/** A picture whose nearest wearer is beyond this is uploaded small; within NEAR_M it is full again. */
export const FAR_M = 900;
export const NEAR_M = 700;
/** A far picture's sides are divided by this (never under FAR_MIN_PX a side). */
export const FAR_DIV = 4;
export const FAR_MIN_PX = 128;
/** On a phone (capPx): pictures from this size are closed after their upload, and have a small far copy. */
export const PHONE_MIN_PIXELS = 192 * 192;
/** On a phone: how long a decode that has started is waited for (the time the page is awake) before its full-size <img> is used. */
export const PHONE_WAIT_MS = 60000;
/** How long the page waits for a picture that its worker makes. Then it makes the picture itself: a model would never come without it. */
export const WORKER_WAIT_MS = 20000;
/** On a phone: how long after its last upload a picture is kept (a copy with other settings that comes later decodes it again). */
export const PHONE_EVICT_AFTER_MS = 500;
/** A closed picture that will not open again (the browser has no memory for it) is tried so often, this long apart. Then its textures go on without it. */
const OPEN_TRIES = 3, OPEN_AGAIN_MS = 1000;
/** On a phone: what the open pictures and those being decoded may weigh together. This many decodes run whatever they
 *  weigh: a model is placed, and its pictures go to the graphics chip and close, only when all of them are decoded. */
export const PHONE_OPEN_MB = 64;
export const PHONE_BUSY_LANES = 2;
/** The size a far picture is uploaded at, or null when it is not worth a second copy. */
export const farSize = (w, h, minPixels = EVICT_MIN_PIXELS) => {
  if (!(w * h >= minPixels)) return null;
  const fw = Math.min(w, Math.max(FAR_MIN_PX, Math.round(w / FAR_DIV))), fh = Math.min(h, Math.max(FAR_MIN_PX, Math.round(h / FAR_DIV)));
  return fw * fh * 2 <= w * h ? [fw, fh] : null;
};
/** Objects read per frame for the distances, and the rest between two readings of the scene. */
export const SCAN_PER_FRAME = 500;
export const SCAN_EVERY_MS = 400;
/** While the city is built behind the photo (ready.js phase.built false), so many times the length of a reading go by before the next one,
 *  SCAN_EVERY_MS at most. Every frame read the whole scene there, and on a slow computer that takes time from the build (issue 919). */
const SCAN_REST = 24;
/** A decoded picture nothing in the scene wears yet waits this long for its model to be placed before it uploads at full size. */
export const PLACE_WAIT_MS = 1200;
/** Pictures changing size at once. */
export const MAX_MOVING = 8;
/** What three keys a GPU copy of a picture by: two textures with the same values share one upload. */
export const uploadKey = (t) => [t.wrapS, t.wrapT, t.wrapR, t.magFilter, t.minFilter, t.anisotropy, t.internalFormat, t.format, t.type, t.generateMipmaps, t.premultiplyAlpha, t.flipY, t.unpackAlignment, t.colorSpace].join();
/** A decode not done in this time gives up: the texture uploads its <img> as before. */
const DECODE_MS = 10000; // (air-perf 3: was 4 s; a decode now waits its turn in the gate's lanes)

/** A picture file's pixel size from its first bytes (PNG, GIF, WebP, JPEG), or null. */
export function imageSizeFromBytes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const u16be = (i) => (b[i] << 8) | b[i + 1], u16le = (i) => b[i] | (b[i + 1] << 8);
  const u32be = (i) => b[i] * 16777216 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
  const u24le = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const ok = (w, h) => (w > 0 && h > 0 ? [w, h] : null);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ok(u32be(16), u32be(20)); // PNG: IHDR
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return ok(u16le(6), u16le(8)); // GIF
  if (b.length >= 16 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]); // WebP
    if (kind === 'VP8 ' && b.length >= 30) return ok(u16le(26) & 0x3fff, u16le(28) & 0x3fff);
    if (kind === 'VP8L' && b.length >= 25) { const v = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0; return ok((v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1); }
    if (kind === 'VP8X' && b.length >= 30) return ok(u24le(24) + 1, u24le(27) + 1);
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) { // JPEG: the first frame header (SOF0 to SOF15, not DHT, JPG or DAC)
    let i = 2;
    while (i + 8 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd9 || m === 0xda) return null; // (end of image, or the scan before any frame header)
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ok(u16be(i + 7), u16be(i + 5));
      i += 2 + u16be(i + 2);
    }
  }
  return null;
}
/** Whether a picture file was kept without loss (a PNG, or such a WebP). One without colours is a map of numbers that a shader reads: the distance to the shore, the edge of a pier. */
export function keptWithoutLoss(b) {
  const word = (i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (b[0] === 0x89 && word(1).startsWith('PNG')) return true;
  if (word(8) !== 'WEBP') return false;
  for (let i = 12; i + 8 < b.length; i += 8 + ((b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16)) + 1 & ~1)) if (/^VP8[ L]/.test(word(i))) return word(i) === 'VP8L'; // (part after part)
  return false;
}
/** The size a picture is decoded at when its longer side is over capPx (no cap at 0), or null. */
export function cappedSize(w, h, capPx) {
  const side = Math.max(w, h);
  if (!(capPx > 0) || !(side > capPx)) return null;
  const k = capPx / side;
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}
/** On a computer's small graphics chip a picture may take this many times the room of capPx x capPx before it is opened smaller: a little less than its file saves nothing. */
const ROOM_SPARE = 1.6;
/** The size at which a picture that takes more room than px x px pixels is opened there, or null: its own. (By the longest side, signs and rows of trees would lose their sharpness) */
export function roomSize(w, h, px) {
  const times = px > 0 ? (w * h) / (px * px) : 0;
  return times > ROOM_SPARE ? [Math.ceil(w / Math.sqrt(times)), Math.ceil(h / Math.sqrt(times))] : null;
}
/** Bytes read for a picture file's size (a JPEG's frame header can follow its metadata). */
export const HEAD_BYTES = 65536;
/** The decode, or a rejection when it takes longer than ms. A decode that comes back later is not used: it is
 * closed (onLate is called), or its pixels would wait for the garbage collector. */
export function withinTime(decoded, ms, onLate = () => {}) {
  let used = false, late = false;
  const kept = decoded.then((bmp) => {
    if (late) { try { bmp?.close?.(); } catch { /* closed */ } onLate(bmp); return null; }
    used = true;
    return bmp;
  });
  return Promise.race([kept, new Promise((_, no) => setTimeout(() => { if (!used) { late = true; no(new Error('slow')); } }, ms))]);
}

/** Calls late() once the page has been awake for ms, and returns the function that ends the wait. A phone stops a page's
 * timers and its decodes together while another app is open: time goes by in steps, and a step slept through counts once. */
export function afterAwake(ms, late, stepMs = 5000) {
  let left = ms, timer;
  const step = () => { timer = setTimeout(() => { left -= stepMs; if (left > 0) step(); else late(); }, Math.min(left, stepMs)); };
  step();
  return () => clearTimeout(timer);
}

/** The createImageBitmap options that give the pixels WebGL would upload for this texture. */
export function bitmapOptions(texture, sameColor = true) {
  return {
    imageOrientation: texture.flipY ? 'flipY' : 'from-image',
    premultiplyAlpha: texture.premultiplyAlpha ? 'premultiply' : 'none',
    colorSpaceConversion: sameColor ? 'none' : 'default',
  };
}

/** True for a plain 2D texture with a large decoded-on-upload image (the gate's kind). */
export function gated(texture, minBitmapPixels = MIN_BITMAP_PIXELS) {
  if (!texture || texture.isRenderTargetTexture || texture.isVideoTexture || texture.isCanvasTexture || texture.isCubeTexture ||
    texture.isDataTexture || texture.isCompressedTexture || texture.isDepthTexture || texture.isFramebufferTexture ||
    texture.isData3DTexture || texture.isDataArrayTexture || texture.isExternalTexture) return false;
  const img = texture.image;
  if (!img) return false;
  const isImg = typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement;
  const isBitmap = typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap;
  if (!isImg && !isBitmap) return false;
  if (isImg && (!img.complete || !img.naturalWidth)) return false;
  if (isImg && img.__fcBlob?.full) return true; // (a small copy: its full picture comes later)
  return (img.width || img.naturalWidth) * (img.height || img.naturalHeight) >= (isImg ? MIN_PIXELS : minBitmapPixels);
}

/**
 * The image file's bytes again, from the HTTP cache (the <img> just loaded it). XMLHttpRequest, not fetch:
 * the load-time gate (load-time/index.js) holds fetches of large files until their turn, and this file has
 * already had its turn.
 */
function cachedBlob(url) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'blob';
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(x.response) : reject(new Error(String(x.status))));
    x.onerror = () => reject(new Error('network'));
    x.send();
  });
}

// The gate is installed once per page. Surface scans replace an already visible
// material, so hiding the first draw is not an option. Keep that material intact
// until its colour, normal and roughness maps can all be sampled on the same draw.
const surfaceSets = new Set(), surfaceMaps = new WeakSet();
export function waitForSurfaceMaps(maps) {
  if (!T.Texture.prototype.__fcTextureGate || maps.every(t => t.version > 0)) return true;
  for (const map of maps) surfaceMaps.add(map);
  return new Promise(resolve => surfaceSets.add({ maps, resolve }));
}

export function installTextureGate({ renderer = null, enabled = true, halve = false, evict = false, far = false, farM = FAR_M, capPx = 0, dataPx = capPx, byRoom = false, wholeNumbers = false, thrifty = capPx > 0, strips = false,
  keepMs = thrifty ? PHONE_EVICT_AFTER_MS : EVICT_AFTER_MS, openMB = thrifty ? PHONE_OPEN_MB : Infinity } = {}) {
  const minPixels = thrifty ? PHONE_MIN_PIXELS : EVICT_MIN_PIXELS, fitted = byRoom ? roomSize : cappedSize; // (byRoom, wholeNumbers, thrifty: device-profile.mjs pictureSides)
  const stats = { on: false, stripped: 0, sharedUploads: 0, halve, evict, far: Boolean(far && evict), farM, capPx, dataPx, keepMs, capped: 0, lateClosed: 0, lateSmall: 0, open: 0, openMB: 0, decodingMB: 0, openPeakMB: 0, copies: 0, shrunk: 0, grown: 0, growing: 0, placed: 0, evicted: 0, evictedMB: 0, restored: 0, halved: 0, held: 0, decoded: 0, released: 0, failed: 0, shared: 0, waiting: 0, queued: 0, ready: 0, inflight: 0, frames: 0, uploadMs: 0, uploaded: 0, wanted: 0, decodeMs: 0, fromBlob: 0, refetched: 0, forced: 0, skippedDraws: 0, workerHalves: 0 };
  if (!enabled || typeof window === 'undefined' || typeof createImageBitmap !== 'function') return stats;
  const proto = T.Texture.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'needsUpdate');
  if (!desc?.set || proto.__fcTextureGate) return stats;
  proto.__fcTextureGate = true;
  const plainSet = desc.set;
  const waiting = new Set(); // textures waiting for a decode or their turn
  const ready = []; // { texture, pixels }
  const sources = new WeakMap(); // <img> -> Map(flagsKey -> Promise<TextureSource|null>)
  let inflight = 0;
  const MAX_INFLIGHT = 24, MAX_BACKGROUND = 6; // (a decode takes some 10 ms, but its answer waits for a free moment of the main thread)
  const decodeQueue = [];
  // (air-perf 3) Every image decode of the page passes one queue with two lanes. A glTF model's arrival asks
  // for dozens of decodes at once (some 600 in the first 20 s of the ride along), and the browser answered
  // them first come, first served: a map a draw was waiting for came back after 3 to 5 s at CPU x3, so the
  // gate gave up waiting and decoded its <img> on the main thread (frames of 120 ms). Here at most
  // DECODE_LANES decodes run at once, and the maps a draw asks for (and the half-size copies) go first.
  const nativeDecode = window.createImageBitmap.bind(window);
  const lanes = [[], []];
  let decoding = 0;
  // The weight of the pictures that are open, decoded and not closed or collected yet. And of those being decoded, at their
  // files' full size (a phone; elsewhere the gate does not read it).
  let openBytes = 0, largeBytes = 0, decodingBytes = 0; // (large: those that the gate can close)
  const weigh = () => {
    stats.openMB = Math.round(openBytes / 1e6); stats.decodingMB = Math.round(decodingBytes / 1e6);
    stats.openPeakMB = Math.max(stats.openPeakMB, Math.round((openBytes + decodingBytes) / 1e6));
  };
  const opened = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry((shut) => shut()) : null;
  const countOpen = (bmp) => {
    const bytes = bmp.width * bmp.height * 4, large = bmp.width * bmp.height >= minPixels ? bytes : 0, close = bmp.close;
    let open = true;
    const shut = () => { if (open) { open = false; openBytes -= bytes; largeBytes -= large; stats.open--; weigh(); pumpDecodes(); } };
    openBytes += bytes; largeBytes += large; stats.open++; weigh();
    bmp.close = function () { shut(); return close.call(this); };
    opened.register(bmp, shut);
  };
  const mayStart = (job) => decoding < PHONE_BUSY_LANES || (decoding < DECODE_LANES && openBytes + decodingBytes + job.full <= openMB * 1e6);
  const pumpDecodes = () => {
    for (;;) {
      const lane = lanes[0].length ? lanes[0] : lanes[1];
      if (!lane.length || !mayStart(lane[0])) return;
      const job = lane.shift();
      let busy = true, late = false;
      const free = () => { if (busy) { busy = false; decoding--; decodingBytes -= job.full; weigh(); pumpDecodes(); } };
      decoding++; decodingBytes += job.full; weigh();
      let p;
      try { p = forWorker(job.args) ? inWorker(...job.args).then((bmp) => bmp ?? nativeDecode(...job.args)) : nativeDecode(...job.args); } catch (error) { p = Promise.reject(error); }
      // (a phone: a decode that hangs gives its place back, and a caller with another way to the picture is told)
      const endWait = thrifty ? afterAwake(PHONE_WAIT_MS, () => { free(); if (job.otherWay) { late = true; job.reject(new Error('slow')); } }) : () => {};
      p.then((bmp) => { if (late) { stats.lateClosed++; bmp?.close?.(); } else job.resolve(bmp); }, job.reject).finally(() => { endWait(); free(); });
    }
  };
  // (frame test, 2026-12-03) With halve on, the bytes are kept too: the half-size copy of a glTF map is
  // then decoded from them in the worker (see halfInWorker).
  const origin = new WeakMap(); // ImageBitmap -> { blob, opts, full }: the bytes it was decoded from, and what the file's picture weighs at full size (0: not known)
  const isBitmap = (x) => typeof ImageBitmap !== 'undefined' && x instanceof ImageBitmap;
  // urgent: a draw waits for it. full: what the file's picture weighs at full size. otherWay: the caller can do without.
  const decode = ({ urgent = false, full = 0, otherWay = false }, ...args) => new Promise((resolve, reject) => { lanes[urgent ? 0 : 1].push({ args, full, otherWay, resolve, reject }); pumpDecodes(); })
    .then((bmp) => {
      if (opened && isBitmap(bmp)) countOpen(bmp);
      if ((evict || halve) && isBitmap(bmp) && typeof Blob !== 'undefined' && args[0] instanceof Blob) origin.set(bmp, { blob: args[0], opts: args[1] ? { ...args[1] } : undefined, full });
      return bmp;
    });
  // (capPx: a picture file over the cap is decoded at the cap, so its full size is never in the page's memory. So is a model's
  // large picture at Low, once the menu is playable: the start's own keep their size, and other pictures are halved while they are held)
  const capArgs = (args) => {
    const [source, opts] = args, halved = halve && (opts?.fcElsewhere || (opts?.fcModel && playable));
    if (!(capPx > 0 || halved) || args.length > 2 || typeof Blob === 'undefined' || !(source instanceof Blob) || opts?.resizeWidth || opts?.resizeHeight) return null;
    return source.slice(0, HEAD_BYTES).arrayBuffer().then((head) => {
      const bytes = new Uint8Array(head), size = imageSizeFromBytes(bytes), to = size && !(wholeNumbers && !opts?.fcModel && keptWithoutLoss(bytes)) && (fitted(size[0], size[1], opts?.fcData ? dataPx : capPx) ?? (halved ? halvedSize(size[0], size[1]) : null)); // (fcData: load-time/data-maps.mjs)
      const full = size ? size[0] * size[1] * 4 : 0;
      if (!to) return { full, args };
      if (opts?.fcModel && !(capPx > 0)) stats.halved++; else stats.capped++;
      return { full, args: [source, { ...(opts ?? {}), resizeWidth: to[0], resizeHeight: to[1], resizeQuality: 'medium' }] };
    }, () => ({ full: 0, args }));
  };
  // (fcUrgent in the options: a picture the player stands and waits for, the rider at the cab's door: occupants/index.js.
  // fcElsewhere: a renderer of its own draws it, the car in the garage: progress/turntable-car.mjs. No draw of the city would ask for it,
  // so it is not held back, the city's renderer does not get it, and whoever draws it closes it)
  const elsewhere = new WeakSet();
  window.createImageBitmap = (...args) => {
    const urgent = Boolean(args[1]?.fcUrgent), c = capArgs(args);
    const bitmap = c ? c.then((r) => decode({ urgent, full: r.full }, ...r.args)) : decode({ urgent }, ...args);
    return args[1]?.fcElsewhere ? bitmap.then((bmp) => { elsewhere.add(bmp); return bmp; }) : bitmap;
  };

  // --- decoded pictures are closed once the GPU has them (see the head of this file) ---
  const records = new WeakMap(); // TextureSource -> { origin, w, h, keys: uploads the GPU has, owed: Set(WeakRef(texture)) marked for an upload three has not done yet, at, gone, restoring }
  const kept = new Set(); // sources whose picture is still open, after an upload
  const hooked = new WeakSet(), refs = new WeakMap(); // (a texture that is collected before its upload does not hold its picture)
  const refOf = (texture) => { let r = refs.get(texture); if (!r) refs.set(texture, (r = new WeakRef(texture))); return r; };
  // (texture: a small copy whose decode failed goes up as its <img>, and still takes its full picture later)
  const recordFor = (source, texture = null) => {
    let rec = records.get(source);
    if (!rec) {
      const img = source.data, copy = texture && !isBitmap(img) ? img?.__fcBlob : null;
      const o = isBitmap(img) ? origin.get(img) : copy?.full ? { blob: copy, opts: bitmapOptions(texture, sameColor(texture)), full: 0 } : null;
      if (!o || (!o.blob.full && source.data.width * source.data.height < minPixels)) return null;
      records.set(source, (rec = { origin: o, base: o, small: false, w: source.data.width, h: source.data.height, keys: new Set(), owed: new Set(), at: 0, gone: false, restoring: null }));
    }
    return rec;
  };
  /** Before a texture is marked for upload: its picture must stay until three has uploaded it. */
  const owe = (texture) => {
    if (!evict) return;
    const source = texture.source, rec = source && recordFor(source, texture);
    if (!rec) return;
    if (rec.base.blob.full) awaitFull(texture, rec.base.blob);
    if (!rec.keys.has(uploadKey(texture))) rec.owed.add(refOf(texture));
    if (hooked.has(texture)) return;
    hooked.add(texture);
    const before = texture.onUpdate;
    texture.onUpdate = function (t) {
      if (typeof before === 'function') before.call(this, t);
      const r = records.get(t.source);
      if (!r) return;
      r.keys.add(uploadKey(t)); r.owed.delete(refOf(t)); r.at = performance.now();
      if (!r.gone) kept.add(t.source);
    };
    // (three may delete the GPU copy with the texture: its settings are then no longer known to be uploaded)
    texture.addEventListener('dispose', () => { const r = records.get(texture.source); if (r) { r.keys.delete(uploadKey(texture)); r.owed.delete(refOf(texture)); } });
  };
  function evictOld(now) {
    // (a picture that nothing wears yet keeps its time: the game may still read it, as a person's model in its queue)
    const many = largeBytes > MANY_OPEN_MB * 1e6, soon = Math.min(keepMs, PHONE_EVICT_AFTER_MS);
    for (const source of kept) {
      const rec = records.get(source);
      if (!rec || rec.gone || !isBitmap(source.data)) { kept.delete(source); continue; }
      if (rec.restoring || job?.source === source || now - rec.at < (many && (placed.has(source) || drawn.has(source)) ? soon : keepMs)) continue;
      for (const ref of rec.owed) { const t = ref.deref(); if (!t || t.source !== source) rec.owed.delete(ref); }
      if (rec.owed.size) continue;
      closePicture(source, rec);
      stats.evicted++; stats.evictedMB = Math.round(stats.evictedMB + rec.w * rec.h * 4 / 1e6);
    }
  }
  function closePicture(source, rec) {
    const bitmap = source.data;
    if (!isBitmap(bitmap)) return;
    source.data = { width: rec.w, height: rec.h, close() {} }; // (three reads the size; the pixels are on the GPU, or decoded again when asked for)
    source.dataReady = false;
    rec.gone = true;
    kept.delete(source);
    try { bitmap.close(); } catch { /* already closed */ }
  }
  /** A picture at its file's size once a texture has taken its half-size copy: when no other one waits for it, it is closed as after an
   *  upload. A texture that asks for it later gets the half too. */
  function letWholeGo(source, half) {
    const rec = evict ? again(source) : null;
    if (!rec || rec.gone || rec.keys.size) return;
    rec.half = half;
    if (owes(rec, source)) return; // (a texture that was let go behind the menu and has not been drawn yet sends it with its first draw)
    for (const t of waiting) if (t.source === source) return;
    closePicture(source, rec);
  }
  /** A texture needs pixels the page no longer holds: decode the file's bytes again, then let it upload. */
  function restore(texture, rec) {
    waiting.add(texture);
    rec.owed.add(refOf(texture));
    const source = texture.source;
    rec.restoring ??= decode({ urgent: true, full: rec.origin.full }, rec.origin.blob, rec.origin.opts).then((bitmap) => {
      origin.set(bitmap, rec.origin);
      source.data = bitmap; source.dataReady = true;
      rec.gone = false; rec.at = performance.now(); rec.failed = 0; stats.restored++;
    }, () => { rec.failed = (rec.failed ?? 0) + 1; return rec.failed < OPEN_TRIES ? new Promise((go) => { setTimeout(go, OPEN_AGAIN_MS); }) : null; }).then(() => { rec.restoring = null; });
    rec.restoring.then(() => {
      if (!waiting.has(texture)) return;
      // (nobody waits for it any longer. The chip has its picture if a texture with the same settings brought it; if not, what wears it stays black)
      if (rec.failed >= OPEN_TRIES) { release(texture); stats.failed++; console.warn('[texture gate] this picture could not be opened again: ' + (texture.name || rec.origin.blob?.type || 'no name')); }
      else ready.push({ texture, pixels: rec.w * rec.h, at: performance.now() });
    });
  }

  // --- far pictures are small (see the head of this file) ---
  const farOn = Boolean(far && evict), nearM = farM * NEAR_M / FAR_M;
  let placed = new Map(); // TextureSource -> { d, textures: Set } from the last full reading of the scene
  let scanList = null, scanI = 0, scanSeen = null, scanMaps = null, scanAt = -Infinity, scanFrom = 0, scanMs = 0, scans = 0, moving = 0, viewScale = 1;
  const scanEye = new T.Vector3(), doneEye = new T.Vector3(NaN, NaN, NaN), here = new T.Vector3();
  const eye = new T.Vector3(), centre = new T.Vector3(), one = new T.Sphere(), all = new T.Sphere(), m4 = new T.Matrix4();
  const instanced = new WeakMap(); // InstancedMesh -> { v, n, sphere } (its instances' bounds, in its own space)
  const drawn = new WeakMap(); // TextureSource -> distance of the nearest draw that asked for it
  const smalls = new WeakMap(); // TextureSource -> Promise<TextureSource|null>: its small copy, before any upload
  const swaps = []; // { from, to, textures, rec, small }: decoded, waiting for their frame
  const lookFrom = () => {
    const camera = phase.view?.camera;
    if (!camera) return false;
    eye.setFromMatrixPosition(camera.matrixWorld);
    // (a lens narrower than 60 degrees shows far things larger: they count as nearer)
    viewScale = camera.isPerspectiveCamera ? Math.min(1, Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1) / Math.tan(Math.PI / 6)) : 1;
    return true;
  };
  /** Metres from the camera to the object's bounds; 0 when its bounds cannot be trusted; NaN when it holds nothing yet. */
  function distanceOf(object) {
    const geometry = object.geometry;
    if (!geometry || object.isSkinnedMesh) return 0;
    let sphere = null;
    if (object.isInstancedMesh) {
      // (an empty instance set: pass-cull.ts and instance-pool.ts park its bounds at the origin with radius 0, which is
      // no place at all; it says nothing about how near its pictures will be worn)
      if (object.count === 0) return NaN;
      if (object.frustumCulled !== false && object.boundingSphere && !(object.boundingSphere.radius > 0)) return NaN;
      if (object.frustumCulled !== false && object.boundingSphere) sphere = object.boundingSphere;
      else {
        const v = object.instanceMatrix?.version ?? 0;
        let own = instanced.get(object);
        if (!own || own.v !== v || own.n !== object.count) {
          if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
          all.makeEmpty();
          for (let i = 0; i < object.count; i++) { object.getMatrixAt(i, m4); one.copy(geometry.boundingSphere).applyMatrix4(m4); all.union(one); }
          instanced.set(object, (own = { v, n: object.count, sphere: all.clone() }));
        }
        sphere = own.sphere;
      }
    } else {
      if (object.frustumCulled === false) return 0; // (drawn wherever it is: its bounds are not kept)
      if (geometry.boundingSphere === null && thrifty && geometry.attributes.position) geometry.computeBoundingSphere(); // (three would, on its first draw)
      sphere = geometry.boundingSphere;
    }
    if (!sphere || !(sphere.radius >= 0) || !Number.isFinite(sphere.radius)) return 0;
    centre.copy(sphere.center).applyMatrix4(object.matrixWorld);
    const d = centre.distanceTo(eye) - sphere.radius * object.matrixWorld.getMaxScaleOnAxis();
    return d > 0 ? d * viewScale : 0;
  }
  /** A material's pictures the gate can decode again. Read once per reading of the scene: many objects share a material. */
  const mapsOf = (m) => {
    let maps = scanMaps.get(m);
    if (!maps) {
      maps = [];
      for (let i = 0; i < SLOTS.length; i++) { const t = m[SLOTS[i]]; if (t && t.isTexture === true && t.source && again(t.source)) maps.push(t); }
      scanMaps.set(m, maps);
    }
    return maps;
  };
  const again = (source) => (records.has(source) ? records.get(source) : isBitmap(source?.data) && origin.has(source.data) ? recordFor(source) : null);
  /** The camera is far from where the last reading was made: the sizes that it needs are not known yet. */
  const jumped = () => { const camera = playable ? phase.view?.camera : null; return Boolean(camera) && !(here.setFromMatrixPosition(camera.matrixWorld).distanceTo(doneEye) <= (farM - nearM) / 2); };
  /** How long no new reading begins (ms). Behind the photo each frame reads once the near city stands, or when the player was put somewhere else. */
  const scanRest = () => (!phase.settling ? SCAN_EVERY_MS : phase.built === false && !jumped() ? Math.min(SCAN_EVERY_MS, SCAN_REST * scanMs) : 0);
  let rested = false; // (behind the photo a frame went by without a reading since the last one: the photo waits for one more, stats.wantedNear)
  /** A few hundred objects a frame; when the whole scene has been read, the pictures change size. */
  function scan(now) {
    const scene = phase.view?.scene;
    if (!scene) return;
    if (!scanList) {
      if (now - scanAt < scanRest()) {
        if (phase.settling) { rested = true; if (stats.growing > 0 && moving < MAX_MOVING) resizePlaced(); }
        return;
      }
      if (!lookFrom()) return;
      scanFrom = performance.now();
      scanList = []; scanEye.copy(eye);
      scene.traverse((o) => { if (o.material && o.geometry) scanList.push(o); });
      scanI = 0; scanSeen = new Map(); scanMaps = new Map();
    }
    const end = phase.settling ? scanList.length : Math.min(scanList.length, scanI + SCAN_PER_FRAME); // (while the game waits for the city: the whole scene at once, so no picture uploads before its distance is known)
    for (; scanI < end; scanI++) {
      const o = scanList[scanI], material = o.material;
      let d = -1;
      for (let k = 0, n = Array.isArray(material) ? material.length : 1; k < n; k++) {
        const m = Array.isArray(material) ? material[k] : material;
        if (!m) continue;
        for (const t of mapsOf(m)) {
          if (d < 0) { d = distanceOf(o); if (Number.isNaN(d) && thrifty) d = Infinity; } // (a phone: worn, by an instance set that is empty now: far away until it holds something)
          if (Number.isNaN(d)) break;
          const e = scanSeen.get(t.source);
          if (!e) scanSeen.set(t.source, { d, textures: new Set([t]) }); else { if (d < e.d) e.d = d; e.textures.add(t); }
        }
      }
    }
    if (scanI < scanList.length) return;
    placed = scanSeen; scanList = scanSeen = scanMaps = null; scanAt = now; scanMs = performance.now() - scanFrom; rested = false; scans++; stats.placed = placed.size; doneEye.copy(scanEye);
    resizePlaced();
  }
  // --- large pictures go up in strips (strip-upload.mjs) ---
  const strip = strips && renderer ? createStripUploader(renderer, (t) => plainSet.call(t, true)) : null;
  let job = null; // { source, parts: a texture of each setting, ups, done(keys), lost() }
  const startJob = (source, textures, done, lost) => {
    const parts = [...new Map(textures.map((t) => [uploadKey(t), t])).values()];
    job = { source, parts, ups: [strip.begin(parts[0], source)], keys: new Set([uploadKey(parts[0])]), done, lost };
  };
  // A frame's uploads are counted by the GPU process's work as well as by the time on this thread (strip-upload.mjs).
  let sentMs = 0;
  // (not while the photo stands in front and the game waits for the city: its screen is still, and the wait must be short. Behind the start menu each
  // ms counts for two: that process draws the menu too, and a question of the game waited there for 0.1 s behind a row of pictures)
  const charge = (texture, pixels) => { noteSent(); if (strip && !(phase.settling && isAnswered())) sentMs += uploadCostMs(pixels, texture.colorSpace === T.SRGBColorSpace) * (phase.settling ? 2 : 1); };
  // (so many pieces of pictures have gone to the graphics process: who asks that one something waits for them, ready-made.mjs)
  const noteSent = () => { phase.sends = (phase.sends ?? 0) + 1; };
  /** On a phone three makes every picture as small as main.js says, in any draw. This one says itself that it needs more: only init() may send it. */
  const staysLarge = (texture) => capPx > 0 && texture.userData.mostPx > renderer?.capabilities?.maxTextureSize;
  const init = (texture) => {
    noteSent();
    const its = renderer.capabilities, most = its?.maxTextureSize, large = staysLarge(texture);
    if (large) its.maxTextureSize = texture.userData.mostPx;
    try { renderer.initTexture(texture); } finally { if (large) its.maxTextureSize = most; }
  };
  const elapsed = (t0) => Math.max(performance.now() - t0, sentMs);
  /** Strips of the running picture until the time is up (one at least). */
  function workJob(t0, budget) {
    do {
      const { source, parts, ups, keys } = job, up = ups.at(-1);
      const alive = strip.alive(up);
      if (alive) charge(parts[ups.length - 1], strip.step(up));
      if (alive && up.y < up.height) continue;
      if (alive && ups.length < parts.length) {
        const next = parts[ups.length];
        ups.push(strip.begin(next, source)); keys.add(uploadKey(next));
        continue;
      }
      const { done, lost } = job;
      job = null;
      if (alive) { stats.stripped++; done(keys); } else lost();
      for (const u of ups) strip.end(u);
      return;
    } while (phase.settling || elapsed(t0) < budget);
  }
  /** Another texture with the same settings brought this picture to the graphics chip already. A mark for upload counts on the
   *  picture, not on its texture, so three would send it again for each of them: ten walls of one stone sent it ten times. */
  const shared = (texture) => { const rec = strip && records.get(texture.source); return Boolean(rec) && !rec.gone && rec.keys.has(uploadKey(texture)); };
  /** A texture's turn to upload. False when its picture goes up over the next frames. */
  function upload(texture) {
    const source = texture.source;
    if (shared(texture)) { strip.give(texture, release); stats.sharedUploads++; stats.uploaded++; return true; }
    if (strip?.fits(texture) && !phase.settling) {
      const pixels = source.data.width * source.data.height;
      startJob(source, [texture], (keys) => {
        wanted.delete(texture);
        if (!usable(texture)) return;
        if (texture.source === source && keys.has(uploadKey(texture))) strip.give(texture, release);
        else { release(texture); try { init(texture); } catch { /* uploaded by its next draw */ } }
        stats.uploaded++;
      }, () => { if (usable(texture)) ready.push({ texture, pixels, at: performance.now() }); });
      return false;
    }
    if (texture.image) charge(texture, texture.image.width * texture.image.height);
    release(texture);
    if (renderer) { try { init(texture); } catch { /* drawn (and uploaded) as before */ } stats.uploaded++; }
    return true;
  }
  const owes = (rec, source) => { for (const ref of rec.owed) { const t = ref.deref(); if (!t || t.source !== source) rec.owed.delete(ref); } return rec.owed.size > 0; };
  /** After a reading, and behind the photo between two: near small pictures grow (nearest first), far full ones shrink. */
  function resizePlaced() {
    const grow = [], shrink = [];
    for (const [source, e] of placed) {
      const rec = records.get(source);
      if (!rec || rec.moving || rec.restoring || rec.fixed) continue;
      if (rec.small) { if (e.d < nearM && rec.keys.size) grow.push([source, e, rec]); } // (a small copy still waiting for its first upload grows after it)
      else if (e.d > farM && e.d < Infinity && rec.keys.size && !rec.base.blob.full && farSize(rec.w, rec.h, minPixels) && !owes(rec, source)) shrink.push([source, e, rec]); // (at Infinity its set is empty for the moment: a hydrant's close model between two hydrants keeps its picture)
    }
    stats.growing = grow.length + swaps.filter((w) => !w.small).length;
    grow.sort((a, b) => a[1].d - b[1].d);
    for (const [source, e, rec] of grow) { if (moving >= MAX_MOVING) break; resize(source, rec, e.textures, false); }
    for (const [source, e, rec] of shrink) { if (moving >= MAX_MOVING) break; resize(source, rec, e.textures, true); }
  }
  const smallOpts = (rec) => { const [w, h] = farSize(rec.w, rec.h, minPixels); return { ...(rec.base.opts ?? {}), resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }; };
  /** The picture at its other size, as a new source with its own record. */
  const otherSize = (rec, small, urgent) => {
    const opts = small ? smallOpts(rec) : rec.base.opts;
    return decode({ urgent, full: rec.base.full }, rec.base.blob, opts).then((bitmap) => {
      const o = { ...rec.base, opts };
      origin.set(bitmap, o);
      const next = new T.TextureSource(bitmap);
      records.set(next, { origin: o, base: rec.base, small, w: bitmap.width, h: bitmap.height, keys: new Set(), owed: new Set(), at: 0, gone: false, restoring: null });
      return next;
    });
  };
  function resize(source, rec, textures, small) {
    rec.moving = true; moving++;
    otherSize(rec, small, !small).then((to) => { swaps.push({ from: source, to, textures: [...textures], rec, small }); },
      () => { rec.moving = false; rec.fixed = true; moving--; }); // (no second decode: it keeps the size it has)
  }
  /** One picture takes its other size: its textures leave the old GPU copy and upload the new one now. */
  function swap({ from, to, textures, rec, small }, sent = null) {
    for (const t of textures) {
      if (t.source !== from || waiting.has(t) || !(rec || (wentWhole.has(t) && !closedFor(t, to)))) continue; // (without a record it came late, comesLate: its wall can be gone by now, or the picture closed)
      t.dispose(); // (three deletes the old copy when its last texture has left)
      t.source = to;
      const mark = () => { owe(t); plainSet.call(t, true); };
      if (sent?.has(uploadKey(t))) { strip.give(t, mark); continue; }
      if (shared(t)) { strip.give(t, mark); stats.sharedUploads++; continue; }
      charge(t, to.data.width * to.data.height);
      mark();
      if (renderer) try { init(t); } catch { /* uploaded by its next draw */ }
    }
    if (small) stats.shrunk++; else stats.grown++;
    if (!rec) return; // (its large one is an <img>: there is nothing to close)
    rec.moving = false; moving--;
    if (!rec.keys.size && !owes(rec, from)) closePicture(from, rec); // (a texture that still wears it decodes it again when it next uploads)
  }
  // --- small copies that came with the start (see the head of this file) ---
  const copies = new Map(); // a small copy's Blob -> { textures: Set(WeakRef(texture)) that wear it, file: the whole file's Blob, once it is in, size: its pixels, where the size it is opened at depends on them }
  function awaitFull(texture, blob) {
    let copy = copies.get(blob);
    if (!copy) {
      copies.set(blob, (copy = { textures: new Set(), file: null, size: null }));
      blob.full().then(async (file) => {
        if (halve || capPx > 0) { const head = await headOf(file); copy.size = imageSizeFromBytes(head); copy.lossless = keptWithoutLoss(head); }
        copy.file = file;
      }).catch(() => {}); // (it does not come: the copy stays)
    }
    copy.textures.add(refOf(texture));
  }
  /** Copies whose whole file is in: from now on they are the far copies of their pictures. */
  function takeFull() {
    for (const [blob, copy] of copies) {
      if (!copy.textures.size) copies.delete(blob); // (all of them have it; one that comes later asks again)
      if (!copy.file) continue;
      const wearers = new Map(); // TextureSource -> [texture]
      for (const ref of copy.textures) {
        const texture = ref.deref(), source = texture?.source;
        if (records.get(source)?.base.blob !== blob) copy.textures.delete(ref);
        else if (wearers.has(source)) wearers.get(source).push(texture);
        else wearers.set(source, [texture]);
      }
      for (const [source, textures] of wearers) {
        if (moving >= MAX_MOVING) return;
        const rec = records.get(source);
        if (rec.moving || rec.restoring || !rec.keys.size || textures.some((t) => waiting.has(t))) continue; // (not on the graphics chip yet)
        const [w, h] = copy.size ?? [0, 0], to = openedSize(w, h, textures[0], halve, copy.file, copy.lossless);
        rec.base = { ...rec.base, blob: copy.file, opts: { ...rec.base.opts, ...(to && resizedTo(to)) }, full: w * h * 4 };
        rec.small = true;
        if (!(placed.get(source)?.d >= nearM)) resize(source, rec, textures, false); // (else resizePlaced does it when its wearer is near)
      }
    }
  }
  /** Before its first upload: true when the texture now waits for its small copy instead. */
  function shrinkFirst(texture, at) {
    const source = texture.source, rec = again(source);
    if (!rec || rec.small || rec.base.blob.full || rec.gone || rec.fixed || rec.keys.size || !farSize(rec.w, rec.h, minPixels)) return false;
    const at0 = placed.get(source), d = Math.min(at0?.d ?? Infinity, drawn.get(source) ?? Infinity);
    if (!(d > farM) || (d === Infinity && !at0)) return false; // (worn by nothing in the scene: a shader's own uniform keeps its size)
    let p = smalls.get(source);
    if (!p) smalls.set(source, (p = otherSize(rec, true, wanted.has(texture)).then((to) => { stats.shrunk++; return to; }, () => { rec.fixed = true; return null; })));
    p.then((to) => {
      if (!waiting.has(texture)) return;
      if (to && texture.source === source) texture.source = to;
      ready.push({ texture, pixels: (to ? to.data.width * to.data.height : rec.w * rec.h), at, sized: true });
      if (to && !rec.keys.size && !owes(rec, source)) closePicture(source, rec);
    });
    return true;
  }
  /** A decoded picture nothing in the scene wears yet: its model may be placed in a moment. */
  // (at least two readings of the scene since it was decoded, and PLACE_WAIT_MS: a slow machine reads the scene less often)
  const unplaced = (r, now) => {
    if (!farOn || r.sized || !(now - r.at < PLACE_WAIT_MS || scans - (r.scans ??= scans) < 2) || placed.has(r.texture.source)) return false;
    const rec = again(r.texture.source);
    return Boolean(rec) && !rec.small && !rec.base.blob.full;
  };

  const release = (texture) => { waiting.delete(texture); stats.released++; owe(texture); plainSet.call(texture, true); };
  /** A waiting texture's turn: false when it must first wait for other pixels (a small copy, or a picture closed meanwhile). */
  const turn = (r) => {
    const texture = r.texture, rec = records.get(texture.source);
    if (rec?.gone && !rec.keys.has(uploadKey(texture))) { restore(texture, rec); return false; }
    if (farOn && !r.sized && playable && shrinkFirst(texture, r.at)) return false;
    return true;
  };
  const sameColor = (texture) => {
    if (texture.colorSpace === T.NoColorSpace || texture.colorSpace === '') return true;
    try { return T.ColorManagement.getPrimaries(T.ColorManagement.workingColorSpace) === T.ColorManagement.getPrimaries(texture.colorSpace); } catch { return true; }
  };

  /** The size at which this texture's file of w x h pixels is opened, or null: its own. (A very large one at half its size at Low; on a phone none over capPx,
   *  and one without colors at dataPx. One that needs more there, a map of thin lines, or less, says so itself: userData.mostPx. On a computer's small graphics chip only
   *  a file that is named for bumps or roughness has dataPx (fcRelief: load-time/data-maps.mjs), and one read as numbers is whole: it was kept without loss, or it says so: fcNumbers) */
  const openedSize = (w, h, texture, low, file = texture.image?.__fcBlob, lossless = false) => {
    if (wholeNumbers && (texture.userData.fcNumbers || (lossless && texture.colorSpace !== T.SRGBColorSpace))) return null;
    if ((capPx > 0 || low) && texture.userData.mostPx) return cappedSize(w, h, texture.userData.mostPx);
    const half = low ? halvedSize(w, h) : null;
    return fitted(half?.[0] ?? w, half?.[1] ?? h, (byRoom ? file?.fcRelief : texture.colorSpace !== T.SRGBColorSpace) ? dataPx : capPx) ?? half;
  };
  const resizedTo = ([w, h]) => ({ resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
  const headOf = async (file) => new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());

  function bitmapSource(texture, urgent = false) {
    const img = texture.image;
    const opts = bitmapOptions(texture, sameColor(texture)), size = openedSize(img.naturalWidth, img.naturalHeight, texture, halve && playable);
    const cap = capPx > 0 ? size : null, half = cap ? null : size;
    if (size) Object.assign(opts, resizedTo(size));
    const key = `${opts.imageOrientation}|${opts.premultiplyAlpha}|${opts.colorSpaceConversion}|${size ?? ''}`;
    let byFlags = sources.get(img);
    if (!byFlags) sources.set(img, (byFlags = new Map()));
    if (byFlags.has(key)) { stats.shared++; return byFlags.get(key); }
    const url = img.currentSrc || img.src;
    // the bytes the load kept (load-time/index.js), else the file again from the HTTP cache
    const blob = img.__fcBlob; // (it stays on the <img>: another texture may want the same picture with other flags)
    if (blob) stats.fromBlob++; else stats.refetched++;
    const bytes = blob ? Promise.resolve(blob) : url && !/^(data:image\/svg|blob:)|\.svg(\?|$)/i.test(url) ? cachedBlob(url) : null;
    const decoded = bytes && !(blob && /svg/i.test(blob.type)) ? bytes.then(async (b) => {
      // (as openedSize says it. The small copy of the start, always kept with loss, does not tell what its file is, and the file takes over how it was opened: it stays as it came)
      const whole = cap && wholeNumbers && texture.colorSpace !== T.SRGBColorSpace && (b.full || keptWithoutLoss(await headOf(b)));
      return decode({ urgent, full: img.naturalWidth * img.naturalHeight * 4, otherWay: thrifty }, b, whole ? bitmapOptions(texture, sameColor(texture)) : opts);
    }) : Promise.reject(new Error('no bytes'));
    const asSource = (bmp) => {
      if (!bmp) return null;
      const s = new T.TextureSource(bmp);
      if (half) stats.halved++;
      if (cap) stats.capped++;
      return s;
    };
    if (cap && !thrifty) {
      const ever = decoded.then(asSource, () => null), p = withinTime(ever, DECODE_MS).catch(() => null);
      ever.then((source) => { if (source) byFlags.set(key, ever); });
      byFlags.set(key, p); whenever.set(p, ever);
      return p;
    }
    const fromBytes = thrifty ? decoded : withinTime(decoded, DECODE_MS, () => { stats.lateClosed++; });
    const p = fromBytes.catch(() => null).then(asSource);
    byFlags.set(key, p);
    return p;
  }
  /** A decode can come back after its time, or after a draw has waited long enough: then the whole picture goes up from its <img>, so that nothing
   *  stays blank. On a small graphics chip of a computer the small one still takes its place, as soon as it is there. */
  const whenever = new WeakMap(); // what bitmapSource gave -> its source, however late
  const wentWhole = new WeakSet(); // textures that went up from their <img> meanwhile
  /** True where a smaller one will still take its place. */
  const goesWhole = (texture) => {
    if (!(capPx > 0) || thrifty || !openedSize(texture.image?.naturalWidth, texture.image?.naturalHeight, texture, halve && playable)) return false;
    const end = () => { wentWhole.delete(texture); texture.removeEventListener('dispose', end); };
    wentWhole.add(texture); texture.addEventListener('dispose', end);
    return true;
  };
  /** Closed after another texture's upload, and that one's settings were others: this texture has nothing to send, it would turn black. It stays whole. */
  const closedFor = (texture, source) => { const rec = records.get(source); return Boolean(rec?.gone) && !rec.keys.has(uploadKey(texture)); };
  /** The picture of a texture that waits. (One that went up whole and is marked again leaves that room first: three keeps a room's size) */
  const takes = (texture, source) => { if (wentWhole.has(texture)) { if (closedFor(texture, source)) return; texture.dispose(); } texture.source = source; };
  function comesLate(texture, img, source) {
    if (!source || texture.image !== img) return;
    if (waiting.has(texture)) { takes(texture, source); return; } // (still on its way up)
    if (!wentWhole.has(texture) || (source.data.width === img.naturalWidth && source.data.height === img.naturalHeight)) return; // (nothing wears it any longer, or it is a map of numbers and no smaller)
    const from = texture.source, same = swaps.find((w) => w.from === from && w.to === source);
    if (same) { same.textures.push(texture); return; }
    stats.lateSmall++; swaps.push({ from, to: source, textures: [texture], rec: null, small: true }); // (not one of MAX_MOVING: it is decoded already)
  }

  // (air-perf 4) A model's picture that takes another size than its file's is made in a worker. createImageBitmap
  // does the resize in the calling thread: on the main thread it took 7 % of the first seconds of a drive. Without a
  // worker (or when it fails) the picture is made here.
  // (frame test, 2026-12-03) The worker gets the file's bytes (a Blob: no copy). Posting an ImageBitmap copies its pixels on
  // the main thread (a structured clone, and a read back from the GPU for an accelerated bitmap): 100 to 125 ms per
  // 2048 px map at CPU x1; only a bitmap without known bytes is posted.
  const HALF_OPTS = { imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  let halfWorker = null, halfSeq = 0;
  const halfJobs = new Map();
  /** It broke or does not answer: the page makes these pictures from now on, those that wait for it first. */
  const noWorker = () => { halfWorker = null; for (const end of [...halfJobs.values()]) end(null); };
  try {
    const src = `onmessage = async (e) => { const { id, source, opts } = e.data; try { const out = await createImageBitmap(source, opts); postMessage({ id, out }, [out]); } catch (err) { postMessage({ id, out: null }); } };`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    halfWorker = new Worker(url);
    halfWorker.onmessage = (e) => { const job = halfJobs.get(e.data.id); if (job) job(e.data.out); else e.data.out?.close?.(); };
    halfWorker.onerror = () => noWorker();
  } catch { halfWorker = null; }
  /** The picture, made by the worker. Null: there is no worker, it could not, or it has not answered in WORKER_WAIT_MS (then it is not asked again). */
  const inWorker = (source, opts) => new Promise((resolve) => {
    if (!halfWorker) return resolve(null);
    const id = ++halfSeq;
    const end = (out) => { endWait(); halfJobs.delete(id); if (out) stats.workerHalves++; resolve(out); };
    const endWait = afterAwake(WORKER_WAIT_MS, () => { stats.workerLate = (stats.workerLate ?? 0) + 1; noWorker(); });
    halfJobs.set(id, end);
    try { halfWorker.postMessage({ id, source, opts }); } catch { end(null); }
  });
  /** A decode for the worker: a model's picture at another size than its file's. */
  const forWorker = ([source, opts]) => halfWorker !== null && source instanceof Blob && Boolean(opts?.fcModel && opts.resizeWidth);
  /** The half-size copy of a picture that is open at its full size. Made from the file's bytes it is closed after its upload, and it is
   *  small when it is far away, as every picture whose bytes are known. */
  const halfOf = (img, half) => {
    const bytes = origin.get(img), source = bytes ? bytes.blob : img, opts = { ...(bytes ? bytes.opts : HALF_OPTS), resizeWidth: half[0], resizeHeight: half[1], resizeQuality: 'medium' };
    return inWorker(source, opts).then((out) => {
      if (!out) return decode({ urgent: true, full: bytes?.full ?? 0 }, source, opts);
      if (opened) countOpen(out);
      if (bytes) origin.set(out, { blob: source, opts, full: bytes.full });
      return out;
    });
  };
  const halves = new WeakMap(); // ImageBitmap -> Promise<TextureSource|null> (shared by the textures that share it)
  function halfBitmap(img, half) {
    if (!halves.has(img)) halves.set(img, halfOf(img, half)
      .then((bmp) => { stats.halved++; return new T.TextureSource(bmp); }, () => null));
    return halves.get(img);
  }
  function startDecodes() {
    if (!decodeQueue.length) return;
    // asked-for textures decode first; an ImageBitmap (a glTF map) needs no decode and goes straight on
    if (wanted.size && decodeQueue.length > 1) decodeQueue.sort((a, b) => (wanted.has(b) ? 1 : 0) - (wanted.has(a) ? 1 : 0));
    const keep = [];
    for (const texture of decodeQueue) {
      if (!waiting.has(texture) && !wentWhole.has(texture)) continue;
      const img = texture.image;
      if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
        // (a glTF map, already decoded at its file's size: a half-size copy is made on the browser's image threads)
        const half = halve && playable && !origin.get(img)?.opts?.resizeWidth ? halvedSize(img.width, img.height) : null;
        if (!half) { ready.push({ texture, pixels: img.width * img.height, at: performance.now() }); continue; }
        inflight++;
        halfBitmap(img, half).then((source) => {
          inflight--;
          if (!waiting.has(texture)) return;
          if (source && texture.image === img) { const whole = texture.source; texture.source = source; letWholeGo(whole, source); }
          ready.push({ texture, pixels: half[0] * half[1], at: performance.now() });
        });
        continue;
      }
      if (inflight >= (wanted.has(texture) || phase.settling ? MAX_INFLIGHT : MAX_BACKGROUND)) { keep.push(texture); continue; }
      inflight++;
      const pixels = img.naturalWidth * img.naturalHeight, t0 = performance.now();
      const soon = bitmapSource(texture, wanted.has(texture));
      soon.then((source) => {
        inflight--;
        stats.decodeMs += performance.now() - t0;
        if (waiting.has(texture)) {
          if (source && texture.image === img) { takes(texture, source); stats.decoded++; } else if (!source) { stats.failed++; goesWhole(texture); }
          ready.push({ texture, pixels, at: performance.now() });
          if (source) return;
        }
        if (source) comesLate(texture, img, source); else whenever.get(soon)?.then((late) => { comesLate(texture, img, late); });
      });
    }
    decodeQueue.length = 0;
    decodeQueue.push(...keep);
  }

  // Draws ask for their waiting maps (only while any wait).
  const wanted = new Set(), wantedAt = new WeakMap();
  const missed = new WeakSet(); // (of those: somebody would see that it is missing. Only a start asks: stats.wantedNear)
  if (renderer) {
    const direct = renderer.renderBufferDirect;
    // (air-perf 4) A material no draw has shown yet is left out while one of its maps waits: the object comes
    // in complete a few frames later, not black first. A material already on screen draws as before.
    const firstHeld = new WeakMap();
    renderer.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
      if (material) {
        if (waiting.size) {
          let held = false;
          for (let i = 0; i < SLOTS.length; i++) {
            const t = material[SLOTS[i]];
            if (!t || !waiting.has(t)) continue;
            held = true;
            if (phase.settling && sc !== null && !missed.has(t) && cam === phase.view?.camera && isMissed(object, cam)) missed.add(t);
            if (!wanted.has(t)) {
              wanted.add(t); wantedAt.set(t, performance.now());
              if (t.source && sc !== null && lookFrom()) { const d = distanceOf(object); if (!Number.isNaN(d) && !(drawn.get(t.source) <= d)) drawn.set(t.source, d); }
            }
          }
          if (held && playable && material.__fcShown !== true && sc !== null && sc.isScene) {
            const now = performance.now();
            let first = firstHeld.get(material);
            if (first === undefined) firstHeld.set(material, (first = now));
            if (now - first < MAX_SKIP_MS) {
              stats.skippedDraws++;
              renderer.__fcShaderGateNote?.(cam, sc, material, object); // (its shader program is compiled meanwhile: shader-gate.js)
              return;
            }
          }
        }
        if (sc !== null && material.__fcShown !== true) material.__fcShown = true;
      }
      return direct.call(this, cam, sc, geometry, material, object, group);
    };
  }
  const usable = (texture) => {
    if (!waiting.has(texture)) return false;
    // (a model disposed while its maps waited: player-body.ts closes their ImageBitmaps)
    if (!texture.image || texture.image.width === 0) { waiting.delete(texture); return false; }
    return true;
  };
  // Before the menu is playable, decoded textures are released at once (the start draws nothing yet).
  let playable = false, lastFrameAt = performance.now();
  function frame() {
    requestAnimationFrame(frame);
    startDecodes();
    if (!playable) playable = document.body?.classList.contains('city-ready') ?? false;
    const t0 = performance.now();
    const interval = t0 - lastFrameAt;
    // (behind the start menu a question to the graphics process waits for a gap between the pictures: ready-made.mjs hold)
    const rests = t0 < phase.sendsAgainAt && !isAnswered();
    if (!playable) {
      while (ready.length) {
        const { texture } = ready.shift();
        if (!usable(texture)) continue;
        release(texture);
        if (staysLarge(texture)) try { init(texture); } catch { /* uploaded by its next draw */ }
      }
    } else {
      // asked-for maps: uploaded here, not in the middle of a draw
      // (in play: as far as the frame has time left for pictures, ready.js createPurse; none: they wait for one of the next frames)
      const own = playBudgetMs(phase.settling, wanted.size, interval, settleShare(), phase.stretch ?? 1);
      const wide = stripBudgetMs(own, interval);
      const strips = phase.settling || !(job || ready.length) ? wide : phase.room('pictures', wide);
      const none = rests || !(strips > 0), budget = Math.min(own, strips), stripBudget = strips;
      sentMs = 0;
      if (job && !none) workJob(t0, stripBudget);
      let spent = none || job !== null || elapsed(t0) > budget;
      for (let i = 0; !spent && i < ready.length && wanted.size; i++) {
        const { texture } = ready[i];
        if (!wanted.has(texture)) continue;
        const r = ready[i];
        ready.splice(i--, 1);
        if (!usable(texture)) { wanted.delete(texture); continue; }
        if (!turn(r)) continue; // (still asked for: it comes back to this list with its other pixels)
        wanted.delete(texture);
        if (!upload(texture)) workJob(t0, stripBudget);
        spent = job !== null || elapsed(t0) > budget;
      }
      // An asked-for map whose decode has not come back in WANT_WAIT_MS (a main thread too busy to take the
      // answer): uploaded from its <img> as before, one per frame at most, so it never stays blank for long.
      // (never on a phone: the <img> is the full-size picture, and a decode that hangs ends by itself: PHONE_WAIT_MS)
      if (!spent && !thrifty) for (const texture of wanted) {
        if (!waiting.has(texture) || t0 - (wantedAt.get(texture) ?? t0) < (phase.settling ? WANT_WAIT_MS : PLAY_WANT_WAIT_MS)) continue;
        const img = texture.image;
        if (!(typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement)) continue;
        wanted.delete(texture);
        const k = decodeQueue.indexOf(texture); if (k >= 0) decodeQueue.splice(k, 1);
        release(texture);
        if (goesWhole(texture) && k >= 0) decodeQueue.push(texture); // (its decode had not even begun: from the end of the line the small one still comes)
        if (renderer) try { init(texture); } catch { /* drawn as before */ }
        stats.forced++;
        break;
      }
      // the rest, once no draw has asked for them for LAZY_AFTER_MS (far away, or held in a shader's own
      // uniform): released a few at a time, uploaded by their first draw as before
      // (air-perf 4: in play each one is uploaded here, within the frame's budget, so its first draw does not stop to upload it)
      // While the game waits for the city they do not wait 3 s: the wait ends when every map is in.
      const old = phase.settling ? Infinity : t0 - LAZY_AFTER_MS;
      for (let n = 0; ready.length && (phase.settling || n < LAZY_PER_FRAME * (phase.stretch ?? 1));) {
        if (spent || elapsed(t0) > budget) break;
        // Surface scans have no slots on the mesh until the entire set is ready.
        // Spend spare budget on them without competing with visible cars and buildings.
        const i = ready.findIndex(r => !wanted.has(r.texture) &&
          (surfaceMaps.has(r.texture) || (r.at < old && !unplaced(r, t0))));
        if (i < 0) break;
        const [r] = ready.splice(i, 1), texture = r.texture;
        if (!usable(texture)) continue;
        if (!turn(r)) continue;
        n++;
        if (!upload(texture)) { workJob(t0, stripBudget); spent = job !== null; }
      }
    }
    for (const batch of surfaceSets) {
      if (batch.maps.some(t => waiting.has(t))) continue;
      surfaceSets.delete(batch);
      for (const map of batch.maps) surfaceMaps.delete(map);
      // A closed image can leave the queue without ever being released.
      batch.resolve(batch.maps.every(t => t.version > 0));
    }
    for (const t of wanted) if (!waiting.has(t)) wanted.delete(t);
    if (evict && kept.size) evictOld(t0);
    if (farOn && playable) {
      // (one picture a frame takes its other size; while the game waits for the city, as many as the budget allows)
      for (let n = 0; !rests && swaps.length && (n < 1 || (phase.settling && elapsed(t0) < SETTLE_FRAME_MS * (phase.share ?? 1))); n++) {
        const large = (w) => strip !== null && !phase.settling && w.textures.length > 0 && strip.fits(w.textures[0], w.to);
        let k = swaps.findIndex((w) => !w.small && !(job && large(w)));
        if (k < 0) k = swaps.findIndex((w) => !(job && large(w)));
        if (k < 0) break; // (another large picture is on its way up)
        const [w] = swaps.splice(k, 1);
        if (!large(w)) { swap(w); continue; }
        startJob(w.to, w.textures, (keys) => swap(w, keys), () => swap(w));
        job.resize = true; // (its strips start next frame)
      }
      scan(t0);
      if (copies.size) takeFull();
    }
    // (after the camera jumps, the sizes it needs are not known until the scene has been read from there)
    stats.stale = farOn && jumped() ? 1 : 0;
    stats.waiting = waiting.size + (farOn ? stats.growing + stats.stale + (job?.resize ? 1 : 0) : 0); stats.queued = decodeQueue.length; stats.copies = copies.size; stats.ready = ready.length; stats.inflight = inflight; stats.frames++;
    // (maps that a draw waits for and somebody would miss: a start waits for these, not for the far and the hidden ones)
    let near = 0;
    for (const t of wanted) if (missed.has(t) && !((drawn.get(t.source) ?? 0) > WANT_NEAR_M)) near++;
    stats.wantedNear = near + (rested ? 1 : 0);
    stats.wanted = wanted.size; stats.uploadMs += performance.now() - t0;
    phase.spend?.(performance.now() - t0);
    lastFrameAt = t0;
  }

  Object.defineProperty(proto, 'needsUpdate', {
    configurable: true,
    get: desc.get,
    set(value) {
      if (value === true && stats.on && !elsewhere.has(this.image)) {
        let rec = evict && this.source ? records.get(this.source) : null;
        // (not one that the graphics chip has at its full size with these settings: its room there has that size)
        if (rec?.gone && rec.half && !rec.keys.has(uploadKey(this))) { this.source = rec.half; rec = records.get(rec.half); }
        if (rec && (rec.gone || rec.restoring)) {
          if (waiting.has(this)) return;
          // (the GPU has this picture with these settings: nothing to upload; else the bytes are decoded again)
          if (rec.gone && !rec.restoring && rec.keys.has(uploadKey(this))) { plainSet.call(this, true); return; }
          restore(this, rec);
          return;
        }
        if (gated(this, playable ? MIN_BITMAP_PIXELS_PLAY : MIN_BITMAP_PIXELS)) {
          if (!waiting.has(this)) { waiting.add(this); decodeQueue.push(this); stats.held++; }
          return;
        }
        if (this.image?.__fcBlob) delete this.image.__fcBlob; // (a small image: its bytes are not needed)
        owe(this);
      }
      plainSet.call(this, value);
    },
  });
  stats.on = true;
  // (for picture checks: every picture now worn at its small size, with the nearest wearer the gate knows of)
  globalThis.__fcTexSmall = () => {
    const out = [];
    for (const [source, e] of placed) { const rec = records.get(source); if (rec?.small) out.push({ name: [...e.textures][0]?.name ?? '', d: Math.round(e.d), w: rec.w, h: rec.h }); }
    return out.sort((a, b) => a.d - b.d);
  };
  globalThis.__fcBlobImages = true;
  globalThis.__fcFullLater = farOn; // (small copies may come first: load-time/index.js)
  requestAnimationFrame(frame);
  return stats;
}
