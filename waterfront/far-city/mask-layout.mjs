// The far city mask's layout, shared by the bake (bake-mask.mjs) and the shader (shader.js).
// The square covers every far cell of the world (manifest.far: x -11000 to 3500, z -4500 to 10500).
export const MASK = Object.freeze({
  /** Texels on each side. */
  size: 2048,
  /** North-west corner and side of the square, metres. */
  x0: -11000,
  z0: -4500,
  spanM: 15000,
  /** Distances are stored to this far each way, metres. */
  rangeM: 31.75,
  /** Metres of roof height for one step of the blue channel. */
  heightStep: 1.6,
  file: 'textures/far-city/city-mask.webp',
});

/** A signed distance in metres as a byte: 128 at the line, 4 steps a metre. */
export function encodeDistance(d) {
  return Math.max(0, Math.min(255, Math.round(128 + d * 4)));
}
/** The byte back to metres. */
export function decodeDistance(byte) {
  return (byte - 128) / 4;
}
