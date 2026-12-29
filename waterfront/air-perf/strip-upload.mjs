// Large pictures go to the GPU in strips (2026-12-23).
//
// The texture gate uploads at least one picture a frame, whole. One 2048 px picture holds the main thread for
// 27 ms on an M5 Max and 35 to 64 ms on a processor four times slower: a dropped frame each, some 20 to 50 of
// them in the first seconds of a drive. The cost is in the browser's GPU process, which converts the pixels
// (sRGB ones three times slower than plain ones on Metal). The page's own call returns in 0.3 ms until the buffer
// between the two is full, then it waits for all of it: 24 ms in one strip of eight sent in one frame, none with
// eight frames of one strip (strip bench on an M5 Max). So here the picture goes up a few rows a frame, and the
// gate counts what the GPU process will spend (uploadCostMs), not only its own time.
//
// three uploads a picture in one call, so the rows go in beside it:
//   - a carrier texture (same picture, same settings) makes three create the GPU texture without pixels
//     (source.dataReady = false);
//   - step() fills it, STRIP_PIXELS at a time, over as many frames as the budget takes;
//   - give() then hands the picture to the real texture. three finds the GPU texture by its picture and settings,
//     sends no pixels and makes the mipmaps. Until then the real texture is not marked for upload, so no draw
//     can show a picture that is half there.
import * as T from 'three';

/** Pictures under this many pixels go up in one call. */
export const STRIP_MIN_PIXELS = 1024 * 1024;
/** Pixels in one strip: 128 rows of a 2048 px picture. */
export const STRIP_PIXELS = 2048 * 128;
/** What the GPU process spends on an upload, by the picture's size (ms, measured on Chrome with Metal). */
export const SRGB_MS_PER_MPX = 7;
export const PLAIN_MS_PER_MPX = 3;
export const uploadCostMs = (pixels, srgb) => pixels / 1e6 * (srgb ? SRGB_MS_PER_MPX : PLAIN_MS_PER_MPX);
/** What three keys a GPU texture by (WebGLTextures getTextureCacheKey), and what picks its format. */
const KEYED = ['wrapS', 'wrapT', 'wrapR', 'magFilter', 'minFilter', 'anisotropy', 'internalFormat', 'format', 'type', 'generateMipmaps', 'premultiplyAlpha', 'flipY', 'unpackAlignment', 'colorSpace', 'normalized'];

/** A strip uploader for this renderer, or null when it cannot take strips (a test's stand-in renderer).
 *  `mark(texture)` marks a texture for upload past the gate. */
export function createStripUploader(renderer, mark) {
  const { state, properties } = renderer ?? {}, gl = renderer?.getContext?.();
  if (!gl || !properties?.get || !state?.bindTexture || !state.texSubImage2D || !state.pixelStorei) return null;
  const maxSize = renderer.capabilities?.maxTextureSize ?? 4096;
  const withoutPixels = (source, upload) => {
    source.dataReady = false;
    try { upload(); } finally { source.dataReady = true; }
  };
  return {
    /** True for a plain, large, decoded picture. */
    fits(texture, source = texture.source) {
      const image = source.data;
      return typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap && image.width * image.height >= STRIP_MIN_PIXELS &&
        Math.max(image.width, image.height) <= maxSize && source.dataReady !== false && texture.mipmaps.length === 0 &&
        texture.format === T.RGBAFormat && texture.type === T.UnsignedByteType;
    },
    /** Starts one picture with one texture's settings. */
    begin(texture, source = texture.source) {
      const carrier = new T.Texture();
      carrier.source = source;
      for (const key of KEYED) carrier[key] = texture[key];
      mark(carrier);
      withoutPixels(source, () => renderer.initTexture(carrier));
      const image = source.data;
      return { carrier, source, image, width: image.width, height: image.height, y: 0 };
    },
    /** The next strip: its number of pixels. The picture is complete once job.y is its height. */
    step(job) {
      const { carrier, image, width, height } = job;
      const rows = Math.min(height - job.y, Math.max(1, Math.floor(STRIP_PIXELS / width)));
      state.bindTexture(gl.TEXTURE_2D, properties.get(carrier).__webglTexture);
      state.pixelStorei(gl.UNPACK_SKIP_ROWS, job.y);
      state.texSubImage2D(gl.TEXTURE_2D, 0, 0, job.y, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, image);
      state.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      state.unbindTexture();
      gl.flush(); // (the GPU process starts on it now, not when the buffer is full)
      job.y += rows;
      return rows * width;
    },
    /** False once the picture was closed or replaced under the job (its model was disposed). */
    alive: (job) => job.source.data === job.image && job.image.width > 0,
    /** A texture whose picture and settings the GPU has already takes it; `release` marks it for upload. */
    give(texture, release) {
      withoutPixels(texture.source, () => { release(texture); renderer.initTexture(texture); });
    },
    /** The carrier leaves; the GPU texture stays while a real texture wears it. */
    end(job) { job.carrier.dispose(); },
  };
}
