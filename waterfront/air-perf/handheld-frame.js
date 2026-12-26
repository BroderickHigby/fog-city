// The canvas of a phone or tablet at Low that nobody asked for: up to two pixels for one of the page's
// (device-profile.mjs has the rule), and the frame-rate watch may lower it (air-perf/governor.js). The objects in the
// picture stay those of one for one: a finer canvas would keep more small objects and nearer models in the frame, and
// on a phone the processor that sends them is the limit, not the pixels.
import { lookPixels } from '../../src/render/pass-cull.ts';
import { handheldRatio } from '../device-profile.mjs';

/** most: the ratio the frame-rate watch has lowered the picture to, or undefined. */
export function sizeHandheld(renderer, width, height, most, deviceRatio = globalThis.devicePixelRatio) {
  const ratio = handheldRatio(width, height, deviceRatio, most);
  renderer.setDrawingBufferSize(width, height, ratio); // (CSS sizes the canvas on the page)
  lookPixels.perPixel = ratio;
  return ratio;
}
