// The blades of a mown lawn, painted on the ground: one small tiling picture of light and shade
// (lawn-blades.webp, drawn by make-lawn-blades.py) that the park grounds share. It fills the ground
// between the standing blades (blades.js), and it replaces noise that the shaders worked out per pixel.
// The picture's mean is 0.5 and its small copies are plain gray, so it fades out with distance by itself.
import * as T from 'three';

const BLADES_URL = new URL('./lawn-blades.webp', import.meta.url).href;
let uniform = null;
/** The shared sampler uniform. Until the picture loads it is one plain gray pixel, which changes nothing. */
export function lawnBlades(renderer) {
  if (uniform) return uniform;
  const gray = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); gray.needsUpdate = true;
  uniform = { value: gray };
  if (typeof document !== 'undefined') new T.TextureLoader().load(BLADES_URL, (t) => {
    t.name = 'lawn-blades'; t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.NoColorSpace;
    t.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
    uniform.value = t;
  }, undefined, (error) => console.warn('Lawn blades', error));
  return uniform;
}

/**
 * GLSL: lawnBlades(xz) is the light on the painted blades at a ground point in metres, with mean 0.
 * Three turned layers of 1.3, 2.3 and 7.7 m: blades at the feet, tufts and clumps farther off, no visible repeat.
 */
export const LAWN_BLADES_GLSL = /* glsl */ `
uniform sampler2D lawnBladesMap;
float lawnBlades(vec2 xz) {
  float close = texture2D(lawnBladesMap, xz * 0.78).r, mid = texture2D(lawnBladesMap, mat2(0.8, 0.6, -0.6, 0.8) * xz * 0.43 + 0.31).r;
  float wide = texture2D(lawnBladesMap, mat2(0.6, -0.8, 0.8, 0.6) * xz * 0.13 + 0.67).r;
  return (close - 0.5) * 0.8 + (mid - 0.5) * 0.55 + (wide - 0.5) * 0.45;
}
`;
