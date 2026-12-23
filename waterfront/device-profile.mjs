// Phones and tablets. iOS Safari stops a tab that uses too much memory, and GPU textures share that
// memory on iPhone and iPad. With no ?quality= flag and no saved menu choice, these devices start at Low
// (load-time/quality.js: no shadows, pixel ratio 1, half-size large maps, light sky), draw the middle car
// meshes up close (family-models.js) and build the start queue's far districts only when the camera comes
// near, also on the menu (air-perf/start-queue.js, main.js), and keep every picture at HANDHELD_TEXTURE_PX a
// side or less (air-perf/texture-gate.js decodes them so; main.js caps uploads). A Quality choice in the menu still wins.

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

/** The largest picture side on a phone or tablet at Low. iPhone Safari stops a page near 2 GB (iPhone 17 Pro,
 * iOS 26), and decoded pictures count there. Larger pictures are decoded at this size (air-perf/texture-gate.js),
 * and three scales down any other upload over it (main.js). ?texMax=<px> (256 to 4096) sets it for measurements. */
export const HANDHELD_TEXTURE_PX = 1024;
export function handheldTexturePx(params = new URLSearchParams()) {
  const v = Number(params.get('texMax'));
  return v >= 256 && v <= 4096 ? v : HANDHELD_TEXTURE_PX;
}
