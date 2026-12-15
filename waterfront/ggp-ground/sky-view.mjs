// Golden Gate Park ground: how much of the sky a pixel of park ground sees under the tree crowns
// (ground-material.js and walk-material.js read it). Pure: constants, GLSL strings and the JS mirror.
/**
 * Sky light under the crowns (parks-ground, 2026-12-15). The ground under a tree sees little of the sky:
 * its crown hides most of it, so the light from the sky and the bounce off the open ground (the
 * hemisphere and environment terms) falls there, while the sun still reaches it wherever the shadow map
 * says. Before, a grove floor in shade was lit by the whole sky and read as flat as the open lawn.
 * The mask's crown channel (m.z: 0.62 under a single crown, near 1 at a trunk and in a dense grove)
 * scales it: indirect light x (1 - CANOPY_SKY x crown), fading out with the drawn lawn far away, where the
 * aerial already shows the crowns. Two multiplies a pixel, no texture, uniform or draw.
 */
export const CANOPY_SKY = 0.6;
/** Fragment GLSL: the share of the sky a park ground pixel sees (set in map_fragment, read in the light). */
export const SKY_VIEW_PARS = `float ggSkyView = 1.0;`;
export const SKY_VIEW_LIGHT = /* glsl */ `
  // sky light under the crowns (ground-material.js CANOPY_SKY)
  reflectedLight.indirectDiffuse *= ggSkyView;
  reflectedLight.indirectSpecular *= ggSkyView;
#include <aomap_fragment>`;
/** The sky view for a crown share and the drawn-lawn share (JS mirror, for the specs). */
export const skyView = (crown, near = 1) => 1 - CANOPY_SKY * Math.min(1, Math.max(0, crown)) * Math.min(1, Math.max(0, near));
