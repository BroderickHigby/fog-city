// Phones and tablets. iOS Safari stops a tab that uses too much memory, and GPU textures share that
// memory on iPhone and iPad. With no ?quality= flag and no saved menu choice, these devices start at Low
// (load-time/quality.js: no shadows, pixel ratio 1, half-size large maps, light sky), draw the middle car
// meshes up close (family-models.js) and build the start queue's far districts only when the camera comes
// near, also on the menu (air-perf/start-queue.js, main.js). A Quality choice in the menu still wins.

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
