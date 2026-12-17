// The race's own effects as the web game makes them (waterfront/race/fx.js createRaceFx), made in
// Node as race/index.js makes them, in a scene of their own, on a stand-in page whose canvases only
// keep the pixels the game puts into them (the smoke's billows, tyre-smoke-view.js shapesTexture, and
// the rubber's band, skid-marks-view.js markTexture, are painted texel by texel with putImageData).
// Nothing draws: export-scene.mjs takes from it the flames' cones and their light on the road as the
// game builds them, and the two pictures' alpha; the drive core runs the rest (core/race-fx.mjs).
import * as T from 'three';
import { createRaceFx, FX } from '../../waterfront/race/fx.js';
import { SMOKE_VIEW, shapesTexture } from '../../waterfront/race/tyre-smoke-view.js';
import { TYRE_SMOKE } from '../../waterfront/race/tyre-smoke.mjs';
import { markTexture } from '../../waterfront/drift-visuals/skid-marks-view.js';
import { SKID } from '../../waterfront/drift-visuals/skid-marks.mjs';

export const RACE_FX_SOURCE = 'waterfront/race/fx.js';

/** A canvas that keeps what putImageData puts (and draws nothing else). */
export function keepingCanvas() {
  const canvas = { width: 0, height: 0, style: {}, kept: null, addEventListener() {}, removeEventListener() {} };
  const ctx = new Proxy({
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img) => { canvas.kept = img; },
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  canvas.getContext = () => ctx;
  return canvas;
}

/** `build()` on a page of keeping canvases; the page is gone again after. */
export function onPage(build) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { createElement: () => keepingCanvas(), createElementNS: () => keepingCanvas() };
  try { return build(); } finally { if (had) Object.defineProperty(globalThis, 'document', had); else delete globalThis.document; }
}

/** A picture's alpha, one byte a texel, top row first (as the canvas holds it). */
export function alphaOf(texture) {
  const img = texture?.image?.kept;
  if (!img) throw new Error('the game painted no picture');
  const out = new Uint8Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = img.data[i * 4 + 3];
  if (img.data.some((v, i) => i % 4 !== 3 && v !== 255)) throw new Error('the game\'s picture is not white');
  return { width: img.width, height: img.height, alpha: out };
}

/**
 * The game's effects in a scene of their own: the player's flames (flameGroup: two cones and a halo
 * a side, the light on the road) and the pictures the smoke and the rubber are drawn with.
 */
export function gameRaceFx() {
  const scene = new T.Scene();
  const fx = onPage(() => createRaceFx(scene, null, null, {}));
  const flame = fx.flames.player;
  const cones = flame.children.filter((c) => c.isMesh && !c.userData.spill), halos = flame.children.filter((c) => c.isSprite), spill = flame.children.find((c) => c.userData.spill);
  if (cones.length !== 4 || halos.length !== 2 || !spill || flame.children.length !== 7) throw new Error('the game\'s flames are not four cones, two halos and a light on the road');
  const shapes = onPage(() => alphaOf(shapesTexture())), mark = onPage(() => alphaOf(markTexture()));
  return { fx, flame, cones, halos, spill, shapes, mark };
}

export { FX, SMOKE_VIEW, TYRE_SMOKE, SKID };
