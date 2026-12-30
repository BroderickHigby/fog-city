// Only the public Play Online chooser sets onlineStartMs. Bundled apps, direct
// starts, trailer cameras and a player's explicit Quality choice keep their sizes.
export function browserFrame(onlineStartMs, quality, device) {
  if (!(onlineStartMs > 0) || quality.source !== 'auto' || quality.cinema) return null;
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
