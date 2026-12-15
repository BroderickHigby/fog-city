// Sky fill counted once (env-balance 2026-12-15): on Medium and up the environment map is the sky light painted from
// this very sky (look/sky-light.js), so a PBR surface already takes the sky's diffuse light from it. three's
// hemisphere light then adds the sky a second time. This takes a share of the hemisphere's sky term out of exactly
// those materials, and leaves everything else as it was:
//  - the hemisphere's ground term (the warm bounce from the street) stays in full;
//  - materials without a cube-UV environment map (Lambert, the far hills, custom shaders) keep the whole hemisphere,
//    their only sky;
//  - the light object itself is not changed, so the code that reads it as the sky's brightness (the facade windows'
//    reflection gain, tyre smoke, spray, the occlusion pass's sun share) reads what it always read.
//
//   const fill = installSkyFill();               // once, in createLook, before any program compiles (not on Low)
//   setSkyFill(fill, cut, envIntensity);         // every frame: the weather's skyCut (look/settings.js)
//
// The share per weather is `skyCut` in look/settings.js (SKY_WEATHER); look/sky-fill.spec-node.mjs holds the light
// budget behind it. Cost: one vec4 uniform in the standard and physical materials, one multiply in their hemisphere
// light; no new program, define or variant (three's lights_pars_begin chunk changes once for every program alike).
// With the uniform at zero (a material compiled without it) three's hemisphere light is unchanged.
import * as T from 'three';

// three r186's hemisphere line (lights_pars_begin) and what takes its place
const ANCHOR = 'vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );';
const PATCHED = 'vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor * wfSkyKeep(), hemiDiffuseWeight );';
const OPEN = 'vec3 getHemisphereLightIrradiance(';

// wfSkyFill.x: share of the hemisphere's sky taken out (0..1); .y: 1 / the environment intensity at which all of it
// goes (a material with a fainter map of its own loses less). envMapIntensity is declared before lights_pars_begin
// in three's physical fragment shader (envmap_common_pars_fragment).
export const SKY_FILL_GLSL = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
	// (look/sky-fill.js) the environment map is this sky: its diffuse light already holds the sky's share
	uniform vec4 wfSkyFill;
	float wfSkyKeep() { return 1.0 - clamp( wfSkyFill.x, 0.0, 1.0 ) * clamp( envMapIntensity * wfSkyFill.y, 0.0, 1.0 ); }
#else
	float wfSkyKeep() { return 1.0; }
#endif
	`;

/** The one uniform every standard material shares (a typed array: three's uniform cloning keeps it shared). */
export const SKY_FILL_UNIFORM = { value: new Float32Array(4) };

/** three's lights_pars_begin with the sky share (a new string), or null when the anchor is missing. */
export function patchSkyFillChunk(chunk) {
  if (typeof chunk !== 'string' || chunk.includes('wfSkyKeep')) return null;
  const at = chunk.indexOf(OPEN);
  if (at < 0 || chunk.split(ANCHOR).length !== 2 || chunk.indexOf(ANCHOR) < at) return null;
  return chunk.slice(0, at) + SKY_FILL_GLSL.trimStart() + chunk.slice(at).replace(ANCHOR, PATCHED);
}

/**
 * Patch three's hemisphere light (once) and hand the uniform to the standard and physical materials. Call before any
 * program compiles. Returns the uniform, or null when three's chunk is not the one this was written for (the
 * hemisphere is then left as three has it).
 */
export function installSkyFill({ chunks = T.ShaderChunk, shaderLib = T.ShaderLib, uniform = SKY_FILL_UNIFORM } = {}) {
  if (!chunks.lights_pars_begin?.includes('wfSkyKeep')) {
    const next = patchSkyFillChunk(chunks.lights_pars_begin);
    if (!next) { console.warn('[look] lights_pars_begin: hemisphere anchor not found; the sky fill is left as three has it'); return null; }
    chunks.lights_pars_begin = next;
  }
  for (const id of ['standard', 'physical']) if (shaderLib?.[id]?.uniforms) shaderLib[id].uniforms.wfSkyFill = uniform;
  return uniform;
}

/**
 * Set the share for this frame: `cut` of the hemisphere's sky goes from the materials with the environment map,
 * all of it once a material's map is at least half the scene's `envIntensity`. A null uniform: nothing to do.
 */
export function setSkyFill(uniform, cut, envIntensity) {
  if (!uniform) return;
  const c = Math.min(1, Math.max(0, Number(cut) || 0));
  const e = Number(envIntensity);
  uniform.value[0] = c;
  uniform.value[1] = c > 0 && e > 1e-4 ? 2 / e : 0;
}
