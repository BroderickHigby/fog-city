// Lap siding's paint on Medium and up (brick-tint round 3, 2026-12-15).
// The facade kit's lap-siding layer (family 3 homes and shops, seed > 0.55: src/render/facade-textures.ts
// fcKitLayerFor) is the one matte wall in the kit with a satin roughness: 0.50 to 0.63 on the board faces, mean 0.556,
// where limestone, brick, stucco and precast are 0.81 to 0.90 and the building material itself, which the wall takes
// where the kit fades out (0.22 to 0.45 m a pixel), is 0.82. A satin wall seen along a street mirrors what lies down
// the street at a low angle. Under the street photo (main, and Low) that was dark buildings; under the sky light
// (Medium and up, look/sky-light.js) it is the open low and middle sky, bright and blue. On Jefferson St's shaded
// salmon front (facades-windows--jefferson-street, 09:30) that sheen was up to a quarter of the wall's light and
// turned the paint mauve, upper floors most (look/sky-fill.spec-node.mjs, the siding tests). So where the sky light is
// the map, the siding takes the building's own paint roughness on average (0.556 -> 0.82) and keeps 40 % of its
// board-to-butt variation. Every other kit layer, the glass, the frames and Low are left as they were.
//
// It runs inside facade-depth.js's wrap of the shared building materials (no new wrap, key, uniform or program):
//   shader.fragmentShader = patchSidingFinish(out) ?? out;
// The gate is WF_SKY_FILL, which look/sky-fill.js defines where its hemisphere patch is live (Medium and up, a
// material with the cube-UV environment map). Cost: one mix and a compare, on kit walls only.

/** The siding's layer in public/textures/facades/facade-kit.json (layers[4], "siding-lap"). */
export const SIDING_LAYER = 4;
/** Share of the way from the kit's roughness to 1 (0.556 -> 0.822: the building material's 0.82). */
export const SIDING_MATTE = 0.6;
/** The building shader's line (src/render/materials.ts, facade kit) where the kit's roughness is read. */
export const SIDING_ANCHOR = '    fcKitRough = kitDetail.z;';

export const SIDING_GLSL = /* glsl */ `
#ifdef WF_SKY_FILL
    // (city-facades/siding-finish.js) lap siding takes the building's paint roughness where the map is the open sky
    fcKitRough = mix( fcKitRough, 1.0, ${SIDING_MATTE.toFixed(2)} * float( fcKitIx == ${SIDING_LAYER} ) );
#endif`;

/** The roughness a kit layer's texel `r` ends with (CPU mirror of SIDING_GLSL; `skyFill`: WF_SKY_FILL defined). */
export function kitRoughness(r, layer, skyFill = true) {
  return skyFill && layer === SIDING_LAYER ? r + (1 - r) * SIDING_MATTE : r;
}

/** The building fragment with the siding's paint (a new string), or null when the anchor is missing or it is in. */
export function patchSidingFinish(src) {
  if (typeof src !== 'string' || src.includes(SIDING_GLSL) || src.split(SIDING_ANCHOR).length !== 2) return null;
  return src.replace(SIDING_ANCHOR, `${SIDING_ANCHOR}${SIDING_GLSL}`);
}
