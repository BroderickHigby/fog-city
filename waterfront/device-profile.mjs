// Phone and tablet profile. iOS Safari stops a tab that uses too much memory, and GPU textures
// share that memory on iPhone and iPad. On these devices the game starts at the low quality
// setting, uploads textures at no more than PHONE_TEXTURE_LIMIT pixels on a side and draws the
// middle car meshes up close.
// ?quality=high on a phone keeps the full setting; ?quality=low works everywhere.

export const PHONE_TEXTURE_LIMIT = 1024;

/**
 * @param {{userAgent?: string, platform?: string, maxTouchPoints?: number}} nav navigator (or a test stand-in)
 * @param {{coarse?: boolean, shortSide?: number}} screenInfo coarse pointer, and the screen's short side in CSS px
 */
export function isHandheld(nav = {}, screenInfo = {}) {
  const ua = nav.userAgent ?? '';
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  // iPadOS Safari reports a Mac user agent; only the touch points tell it apart.
  if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return true;
  return Boolean(screenInfo.coarse) && (screenInfo.shortSide ?? Infinity) < 600;
}

/** The quality setting and texture limit for these URL parameters on this device. */
export function deviceProfile(params, nav, screenInfo) {
  const handheld = isHandheld(nav, screenInfo);
  const asked = params.get('quality');
  // lite: smaller textures and no near-car meshes (family-models.js). ?quality=high turns it off.
  const lite = handheld && asked !== 'high';
  return {
    handheld,
    lite,
    low: asked === 'low' || lite,
    textureLimit: lite ? PHONE_TEXTURE_LIMIT : null,
    reason: asked === 'low' || asked === 'high' ? 'asked for ?quality=' + asked : handheld ? 'phone or tablet' : 'desktop',
  };
}

/** The profile for the page the game runs in. */
export function browserProfile() {
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  const nav = globalThis.navigator ?? {};
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const shortSide = globalThis.screen ? Math.min(screen.width, screen.height) : Infinity;
  return deviceProfile(params, nav, { coarse, shortSide });
}

/** Lower the renderer's texture limit. three.js then scales larger images down when it uploads them. */
export function capTextureSize(renderer, limit) {
  if (!limit) return;
  const caps = renderer.capabilities;
  caps.maxTextureSize = Math.min(caps.maxTextureSize, limit);
}
