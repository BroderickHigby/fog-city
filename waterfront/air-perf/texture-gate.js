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
// Any failure (no createImageBitmap, an SVG, a fetch error) releases the texture as it was. Off with
// ?quality=cinema, ?trailer=, ?texGate=0. window.__airPerf.info().textureGate has its counts.
import * as T from 'three';
import { phase } from './ready.js';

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
export const frameBudgetMs = (waitingCount, frameMs = 16) => Math.max(FRAME_MS + Math.min(8, waitingCount * 0.04), Math.min(60, 0.3 * frameMs));
/** In play (air-perf 4): a fixed, small budget. The rule above gave a slow frame more upload time, which kept it slow. */
export const PLAY_FRAME_MS = 4;
// (while the game waits for the city: up to half of the frame's length, so slow frames do not slow the uploads)
export const playBudgetMs = (settling, waitingCount = 0, frameMs = 16, scale = 1, stretch = 1) => (settling ? scale * Math.max(SETTLE_FRAME_MS, Math.min(150, 0.5 * frameMs)) : PLAY_FRAME_MS * stretch); // (stretch: slow frames, ready.js)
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
/** What three keys a GPU copy of a picture by: two textures with the same values share one upload. */
export const uploadKey = (t) => [t.wrapS, t.wrapT, t.wrapR, t.magFilter, t.minFilter, t.anisotropy, t.internalFormat, t.format, t.type, t.generateMipmaps, t.premultiplyAlpha, t.flipY, t.unpackAlignment, t.colorSpace].join();
/** A decode not done in this time gives up: the texture uploads its <img> as before. */
const DECODE_MS = 10000; // (air-perf 3: was 4 s; a decode now waits its turn in the gate's lanes)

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

export function installTextureGate({ renderer = null, enabled = true, halve = false, evict = false } = {}) {
  const stats = { on: false, halve, evict, evicted: 0, evictedMB: 0, restored: 0, halved: 0, held: 0, decoded: 0, released: 0, failed: 0, shared: 0, waiting: 0, queued: 0, ready: 0, inflight: 0, frames: 0, uploadMs: 0, uploaded: 0, wanted: 0, decodeMs: 0, fromBlob: 0, refetched: 0, forced: 0, skippedDraws: 0, workerHalves: 0 };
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
  const pumpDecodes = () => {
    while (decoding < DECODE_LANES) {
      const job = lanes[0].shift() ?? lanes[1].shift();
      if (!job) return;
      decoding++;
      let p;
      try { p = nativeDecode(...job.args); } catch (error) { p = Promise.reject(error); }
      p.then(job.resolve, job.reject).finally(() => { decoding--; pumpDecodes(); });
    }
  };
  const origin = new WeakMap(); // ImageBitmap -> { blob, opts }: the bytes it was decoded from
  const isBitmap = (x) => typeof ImageBitmap !== 'undefined' && x instanceof ImageBitmap;
  const decode = (urgent, ...args) => new Promise((resolve, reject) => { lanes[urgent ? 0 : 1].push({ args, resolve, reject }); pumpDecodes(); })
    .then((bmp) => { if (evict && isBitmap(bmp) && typeof Blob !== 'undefined' && args[0] instanceof Blob) origin.set(bmp, { blob: args[0], opts: args[1] ? { ...args[1] } : undefined }); return bmp; });
  window.createImageBitmap = (...args) => decode(false, ...args);

  // --- decoded pictures are closed once the GPU has them (see the head of this file) ---
  const records = new WeakMap(); // TextureSource -> { origin, w, h, keys: uploads the GPU has, owed: Set(WeakRef(texture)) marked for an upload three has not done yet, at, gone, restoring }
  const kept = new Set(); // sources whose picture is still open, after an upload
  const hooked = new WeakSet(), refs = new WeakMap(); // (a texture that is collected before its upload does not hold its picture)
  const refOf = (texture) => { let r = refs.get(texture); if (!r) refs.set(texture, (r = new WeakRef(texture))); return r; };
  const recordFor = (source) => {
    let rec = records.get(source);
    if (!rec) {
      const o = isBitmap(source.data) ? origin.get(source.data) : null;
      if (!o || source.data.width * source.data.height < EVICT_MIN_PIXELS) return null;
      records.set(source, (rec = { origin: o, w: source.data.width, h: source.data.height, keys: new Set(), owed: new Set(), at: 0, gone: false, restoring: null }));
    }
    return rec;
  };
  /** Before a texture is marked for upload: its picture must stay until three has uploaded it. */
  const owe = (texture) => {
    if (!evict) return;
    const source = texture.source, rec = source && recordFor(source);
    if (!rec) return;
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
    for (const source of kept) {
      const rec = records.get(source);
      if (!rec || rec.gone || !isBitmap(source.data)) { kept.delete(source); continue; }
      if (rec.restoring || now - rec.at < EVICT_AFTER_MS) continue;
      for (const ref of rec.owed) { const t = ref.deref(); if (!t || t.source !== source) rec.owed.delete(ref); }
      if (rec.owed.size) continue;
      const bitmap = source.data;
      source.data = { width: rec.w, height: rec.h, close() {} }; // (three reads the size; the pixels are on the GPU)
      source.dataReady = false;
      rec.gone = true;
      kept.delete(source);
      try { bitmap.close(); } catch { /* already closed */ }
      stats.evicted++; stats.evictedMB = Math.round(stats.evictedMB + rec.w * rec.h * 4 / 1e6);
    }
  }
  /** A texture needs pixels the page no longer holds: decode the file's bytes again, then let it upload. */
  function restore(texture, rec) {
    waiting.add(texture);
    rec.owed.add(refOf(texture));
    const source = texture.source;
    rec.restoring ??= decode(true, rec.origin.blob, rec.origin.opts).then((bitmap) => {
      origin.set(bitmap, rec.origin);
      source.data = bitmap; source.dataReady = true;
      rec.gone = false; rec.at = performance.now(); stats.restored++;
    }, () => { /* the texture keeps what the GPU has */ }).then(() => { rec.restoring = null; });
    rec.restoring.then(() => { if (waiting.has(texture)) ready.push({ texture, pixels: rec.w * rec.h, at: performance.now() }); });
  }

  const release = (texture) => { waiting.delete(texture); stats.released++; owe(texture); plainSet.call(texture, true); };
  const sameColor = (texture) => {
    if (texture.colorSpace === T.NoColorSpace || texture.colorSpace === '') return true;
    try { return T.ColorManagement.getPrimaries(T.ColorManagement.workingColorSpace) === T.ColorManagement.getPrimaries(texture.colorSpace); } catch { return true; }
  };

  function bitmapSource(texture, urgent = false) {
    const img = texture.image;
    const opts = bitmapOptions(texture, sameColor(texture));
    const half = halve && playable ? halvedSize(img.naturalWidth, img.naturalHeight) : null;
    if (half) Object.assign(opts, { resizeWidth: half[0], resizeHeight: half[1], resizeQuality: 'medium' });
    const key = `${opts.imageOrientation}|${opts.premultiplyAlpha}|${opts.colorSpaceConversion}|${half ?? ''}`;
    let byFlags = sources.get(img);
    if (!byFlags) sources.set(img, (byFlags = new Map()));
    if (byFlags.has(key)) { stats.shared++; return byFlags.get(key); }
    const url = img.currentSrc || img.src;
    // the bytes the load kept (load-time/index.js), else the file again from the HTTP cache
    const blob = img.__fcBlob;
    delete img.__fcBlob;
    if (blob) stats.fromBlob++; else stats.refetched++;
    const bytes = blob ? Promise.resolve(blob) : url && !/^(data:image\/svg|blob:)|\.svg(\?|$)/i.test(url) ? cachedBlob(url) : null;
    const fromBytes = bytes && !(blob && /svg/i.test(blob.type))
      ? Promise.race([bytes.then((b) => decode(urgent, b, opts)), new Promise((_, no) => setTimeout(() => no(new Error('slow')), DECODE_MS))])
      : Promise.reject(new Error('no bytes'));
    const p = fromBytes.catch(() => null).then((bmp) => {
      if (!bmp) return null;
      const s = new T.TextureSource(bmp);
      if (half) stats.halved++;
      return s;
    });
    byFlags.set(key, p);
    return p;
  }

  // (air-perf 4) The half-size copy of a decoded glTF map is made in a worker. createImageBitmap of an
  // ImageBitmap with a resize does the resize in the calling thread: on the main thread it took 7 % of the
  // first seconds of a drive. Without a worker (or when it fails) the copy is made here as before.
  const HALF_OPTS = { resizeQuality: 'medium', imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  let halfWorker = null, halfSeq = 0;
  const halfJobs = new Map();
  try {
    const src = `onmessage = async (e) => { const { id, bmp, w, h, opts } = e.data; try { const out = await createImageBitmap(bmp, { ...opts, resizeWidth: w, resizeHeight: h }); postMessage({ id, out }, [out]); } catch (err) { postMessage({ id, out: null }); } };`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    halfWorker = new Worker(url);
    halfWorker.onmessage = (e) => { const job = halfJobs.get(e.data.id); halfJobs.delete(e.data.id); job?.(e.data.out); };
    halfWorker.onerror = () => { halfWorker = null; for (const job of halfJobs.values()) job(null); halfJobs.clear(); };
  } catch { halfWorker = null; }
  const halfHere = (img, half) => decode(true, img, { ...HALF_OPTS, resizeWidth: half[0], resizeHeight: half[1] });
  const halfInWorker = (img, half) => new Promise((resolve) => {
    const id = ++halfSeq;
    halfJobs.set(id, resolve);
    try { halfWorker.postMessage({ id, bmp: img, w: half[0], h: half[1], opts: HALF_OPTS }); } catch { halfJobs.delete(id); resolve(null); }
  }).then((out) => { if (out) { stats.workerHalves++; return out; } return halfHere(img, half); });
  const halves = new WeakMap(); // ImageBitmap -> Promise<TextureSource|null> (shared by the textures that share it)
  function halfBitmap(img, half) {
    if (!halves.has(img)) halves.set(img, (halfWorker ? halfInWorker(img, half) : halfHere(img, half))
      .then((bmp) => { stats.halved++; return new T.TextureSource(bmp); }, () => null));
    return halves.get(img);
  }
  function startDecodes() {
    if (!decodeQueue.length) return;
    // asked-for textures decode first; an ImageBitmap (a glTF map) needs no decode and goes straight on
    if (wanted.size && decodeQueue.length > 1) decodeQueue.sort((a, b) => (wanted.has(b) ? 1 : 0) - (wanted.has(a) ? 1 : 0));
    const keep = [];
    for (const texture of decodeQueue) {
      if (!waiting.has(texture)) continue;
      const img = texture.image;
      if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
        const half = halve && playable ? halvedSize(img.width, img.height) : null;
        if (!half) { ready.push({ texture, pixels: img.width * img.height, at: performance.now() }); continue; }
        // (a glTF map, already decoded: a half-size copy is made on the browser's image threads)
        inflight++;
        halfBitmap(img, half).then((source) => {
          inflight--;
          if (!waiting.has(texture)) return;
          if (source && texture.image === img) texture.source = source;
          ready.push({ texture, pixels: half[0] * half[1], at: performance.now() });
        });
        continue;
      }
      if (inflight >= (wanted.has(texture) || phase.settling ? MAX_INFLIGHT : MAX_BACKGROUND)) { keep.push(texture); continue; }
      inflight++;
      const pixels = img.naturalWidth * img.naturalHeight, t0 = performance.now();
      bitmapSource(texture, wanted.has(texture)).then((source) => {
        inflight--;
        stats.decodeMs += performance.now() - t0;
        if (!waiting.has(texture)) return;
        if (source && texture.image === img) { texture.source = source; stats.decoded++; } else if (!source) stats.failed++;
        ready.push({ texture, pixels, at: performance.now() });
      });
    }
    decodeQueue.length = 0;
    decodeQueue.push(...keep);
  }

  // Draws ask for their waiting maps (only while any wait).
  const wanted = new Set(), wantedAt = new WeakMap();
  if (renderer) {
    const direct = renderer.renderBufferDirect;
    // (air-perf 4) A material no draw has shown yet is left out while one of its maps waits: the object comes
    // in complete a few frames later, not black first. A material already on screen draws as before.
    const firstHeld = new WeakMap();
    renderer.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
      if (material) {
        if (waiting.size) {
          let held = false;
          for (let i = 0; i < SLOTS.length; i++) { const t = material[SLOTS[i]]; if (t && waiting.has(t)) { held = true; if (!wanted.has(t)) { wanted.add(t); wantedAt.set(t, performance.now()); } } }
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
    if (!playable) {
      while (ready.length) { const { texture } = ready.shift(); if (usable(texture)) release(texture); }
    } else {
      // asked-for maps: uploaded here, not in the middle of a draw
      const budget = playBudgetMs(phase.settling, wanted.size, interval, phase.scale ?? 1, phase.stretch ?? 1);
      let spent = false;
      for (let i = 0; i < ready.length && wanted.size; i++) {
        const { texture } = ready[i];
        if (!wanted.has(texture)) continue;
        ready.splice(i--, 1); wanted.delete(texture);
        if (!usable(texture)) continue;
        release(texture);
        if (renderer) try { renderer.initTexture(texture); } catch { /* drawn (and uploaded) as before */ }
        stats.uploaded++;
        if (performance.now() - t0 > budget) { spent = true; break; }
      }
      // An asked-for map whose decode has not come back in WANT_WAIT_MS (a main thread too busy to take the
      // answer): uploaded from its <img> as before, one per frame at most, so it never stays blank for long.
      if (!spent) for (const texture of wanted) {
        if (!waiting.has(texture) || t0 - (wantedAt.get(texture) ?? t0) < (phase.settling ? WANT_WAIT_MS : PLAY_WANT_WAIT_MS)) continue;
        const img = texture.image;
        if (!(typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement)) continue;
        wanted.delete(texture);
        const k = decodeQueue.indexOf(texture); if (k >= 0) decodeQueue.splice(k, 1);
        release(texture);
        if (renderer) try { renderer.initTexture(texture); } catch { /* drawn as before */ }
        stats.forced++;
        break;
      }
      // the rest, once no draw has asked for them for LAZY_AFTER_MS (far away, or held in a shader's own
      // uniform): released a few at a time, uploaded by their first draw as before
      // (air-perf 4: in play each one is uploaded here, within the frame's budget, so its first draw does not stop to upload it)
      // While the game waits for the city they do not wait 3 s: the wait ends when every map is in.
      const old = phase.settling ? Infinity : t0 - LAZY_AFTER_MS;
      for (let n = 0; ready.length && (phase.settling || n < LAZY_PER_FRAME * (phase.stretch ?? 1));) {
        if (spent || performance.now() - t0 > budget) break;
        const i = ready.findIndex((r) => r.at < old && !wanted.has(r.texture));
        if (i < 0) break;
        const [{ texture }] = ready.splice(i, 1);
        if (!usable(texture)) continue;
        release(texture); n++;
        if (renderer) { try { renderer.initTexture(texture); } catch { /* uploaded by its first draw */ } stats.uploaded++; }
      }
    }
    for (const t of wanted) if (!waiting.has(t)) wanted.delete(t);
    if (evict && kept.size) evictOld(t0);
    stats.waiting = waiting.size; stats.queued = decodeQueue.length; stats.ready = ready.length; stats.inflight = inflight; stats.frames++;
    stats.wanted = wanted.size; stats.uploadMs += performance.now() - t0;
    phase.spend?.(performance.now() - t0);
    lastFrameAt = t0;
  }

  Object.defineProperty(proto, 'needsUpdate', {
    configurable: true,
    get: desc.get,
    set(value) {
      if (value === true && stats.on) {
        const rec = evict && this.source ? records.get(this.source) : null;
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
  globalThis.__fcBlobImages = true;
  requestAnimationFrame(frame);
  return stats;
}
