// Phones and tablets. iOS Safari stops a tab that uses too much memory, and GPU textures share that
// memory on iPhone and iPad. With no ?quality= flag and no saved menu choice, these devices start at Low
// (load-time/quality.js: no shadows, pixel ratio 1, half-size large maps, light sky), draw the middle car
// meshes up close (family-models.js) and build the start queue's far districts only when the camera comes
// near, also on the menu (air-perf/start-queue.js, main.js), keep every picture small (HANDHELD_TEXTURE_PX and the
// sides below it) and let shapes go once the graphics chip holds them (air-perf/geometry-release.js).
// A Quality choice in the menu still wins.

/**
 * @param {{userAgent?: string, maxTouchPoints?: number}} nav navigator (or a test stand-in)
 * @param {{coarse?: boolean, shortSide?: number}} screenInfo coarse pointer, and the screen's short side in CSS px
 */
export function isHandheld(nav = {}, screenInfo = {}) {
  const ua = nav.userAgent ?? '';
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  // iPadOS Safari reports a Mac user agent; only the touch points tell it apart.
  if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return true;
  return Boolean(screenInfo.coarse) && (screenInfo.shortSide ?? Infinity) < 600;
}

/** Whether the page runs on a phone or tablet (false in node). */
export function browserHandheld() {
  if (typeof window === 'undefined') return false;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const shortSide = globalThis.screen ? Math.min(screen.width, screen.height) : Infinity;
  return isHandheld(globalThis.navigator ?? {}, { coarse, shortSide });
}

/**
 * Pictures on a phone or tablet at Low. iPhone Safari stops a page near 2 GB (iPhone 17 Pro, iOS 26). Decoded pictures
 * count there, and so does the page's graphics memory: WebKit tells Metal which page each texture belongs to. At 1024 px
 * the settled city held 1.5 GB of textures. At Low the canvas is some 930 x 430 px: a wall that fills it needs no more
 * than 512. air-perf/texture-gate.js decodes the files at these sides; three scales down what comes another way (main.js).
 */
export const HANDHELD_TEXTURE_PX = 512;
/** Maps without colour (normals, roughness): load-time/data-maps.mjs names a model's. */
export const HANDHELD_DATA_PX = 256;
/** Pictures drawn from a canvas (signs, street names) keep their lettering. */
export const HANDHELD_CANVAS_PX = 1024;
/** Beyond this many metres a picture is a quarter of its size a side. */
export const HANDHELD_FAR_M = 120;
/** The side a walker's maps are read at (src/render/crowd-avatar-compact.ts). */
export const HANDHELD_CROWD_PX = 256;
/** ?texMax=<px> (256 to 4096) sets the picture side for measurements; maps without colour keep half of it. */
export function handheldTexturePx(params = new URLSearchParams()) {
  const v = Number(params.get('texMax'));
  return v >= 256 && v <= 4096 ? v : HANDHELD_TEXTURE_PX;
}
export function handheldDataPx(params = new URLSearchParams()) {
  return Math.max(HANDHELD_DATA_PX, handheldTexturePx(params) / 2);
}
