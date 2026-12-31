// A visit to the game's website with Quality on Auto draws at most this many pixels, and so does a start after the graphics
// stopped (`lighter`: load-time/quality.js). Bundled apps, trailer cameras and a player's explicit Quality choice keep their
// sizes. Until 2026-12-30 only a visit through the Play Online chooser had the cap (onlineStartMs > 0): an address with
// anything more in it, such as a friend's ?room= invite, which then stays in the address, drew 1.5 pixels per screen pixel,
// twice the cap on a 16-inch MacBook Pro (frame drops in a race, 2026-12-29).
export function browserFrame(webVisit, quality, device) {
  if (!webVisit || (quality.source !== 'auto' && !quality.lighter) || quality.cinema) return null;
  const small = n => n > 0 && n <= 4;
  const limited = quality.level === 'low' || small(device.hardwareConcurrency) || small(device.deviceMemory);
  const pixels = limited ? 1280 * 720 : quality.level === 'medium' ? 1920 * 1080 : 2560 * 1440;
  return { pixels, limited };
}

// The HUD and controls keep CSS pixels. Recompute on rotation and resize
// without undoing the frame-rate watch's decision to drop to 1x.
export function frameRatio(frame, width, height, deviceRatio, dropped) {
  return Math.min(deviceRatio, dropped || frame.limited ? 1 : 1.5, Math.sqrt(frame.pixels / (width * height)));
}

/** Is this page the game's website, as opposed to a bundled app or a trailer take (pure, for the spec)? */
export function websiteVisit(protocol, params, ua = '') {
  if (protocol !== 'https:' && protocol !== 'http:') return false;
  if (/AppleWebKit/.test(ua) && /iPhone|iPad|Macintosh/.test(ua) && !/Safari|Chrome|CriOS|FxiOS/.test(ua)) return false;
  return !params.has('trailer');
}
