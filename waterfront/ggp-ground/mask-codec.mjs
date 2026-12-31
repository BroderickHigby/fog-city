// The park ground mask (mask.png, made by make-mask.mjs): one RGB pixel a metre over the park's
// aerial frame (x -10320 to -5220, z 2300 to 3500, row 0 at the north edge). Shared by the bake,
// the shader (ground-material.js) and the specs. Pure.
//  R: signed distance to the nearest paved path edge (negative on the path)
//  G: signed distance to the nearest unpaved path edge (dirt, decomposed granite, bridle path)
//  B: 0 where the aerial stays as it is (water, sand, play areas, parking, flower beds, courts);
//     otherwise 55 + 200 x the litter and wear under tree crowns (0 to 1)
export const MASK = Object.freeze({ x0: -10320, z0: 2300, x1: -5220, z1: 3500, perMetre: 1 });
export const MASK_W = (MASK.x1 - MASK.x0) * MASK.perMetre, MASK_H = (MASK.z1 - MASK.z0) * MASK.perMetre;
/** The longer side at which a phone opens this map (../air-perf/texture-gate.js). At 256 pixels, as its other maps, one pixel is 20 m wide and no path
 *  is left. At 1.7 m a pixel nine tenths of the paved paths are there, for 12 MB of graphics memory near the park. */
export const PHONE_MASK_PX = 3072;
/** Distance encoding: 128 + DIST_SCALE x metres, so about +-5.3 m at 4 cm a step. */
export const DIST_SCALE = 24;
export const KEEP_BELOW = 27, SHADE_BASE = 55, SHADE_SPAN = 200;
export const encodeDistance = (d) => Math.max(0, Math.min(255, Math.round(128 + d * DIST_SCALE)));
export const decodeDistance = (v) => (v - 128) / DIST_SCALE;
export const encodeShade = (keep, shade) => (keep ? 0 : Math.round(SHADE_BASE + SHADE_SPAN * Math.max(0, Math.min(1, shade))));
/** Pixel (column, row) of a point. */
export const maskPixel = (x, z) => [(x - MASK.x0) * MASK.perMetre - 0.5, (z - MASK.z0) * MASK.perMetre - 0.5];
