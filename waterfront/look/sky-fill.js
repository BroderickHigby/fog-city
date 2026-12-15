// Sky fill counted once (env-balance 2026-12-15): on Medium and up the environment map is the sky light painted from
// this very sky (look/sky-light.js), so a PBR surface already takes the sky's diffuse light from it. three's
// hemisphere light then adds the sky a second time. This takes a share of the hemisphere's sky term out of exactly
// those materials, and leaves everything else as it was:
//  - the hemisphere's ground term (the warm bounce from the street) stays in full;
//  - materials without a cube-UV environment map (Lambert, the far hills, custom shaders) keep the whole hemisphere,
//    their only sky;
//  - the light object itself is not changed, so the code that reads it as the sky's brightness (the facade windows'
//    reflection gain, tyre smoke, spray, the occlusion pass's sun share) reads what it always read.
// What is kept of the sky term then stands for the light the sunlit city sends back, which the map's thin skyline lacks
// (brick-tint 2026-12-15). A wall faces that city across the street, so on a wall the kept light takes the city's
// colour, the hemisphere's ground bounce (the preset's warm light off sunlit pavement and fronts), at the kept light's
// own luminance; a roof faces the sky and keeps the sky's colour (the share eases with the normal: 1 - n.up^2). Before,
// the kept light was sky blue, and the map's diffuse sky is blue as well (it is the film curve's inverse of the sky's
// screen colours, which near the curve's shoulder turns a pale horizon into deep blue light), so a shaded wall had
// nothing warm but the ground term: red brick and salmon paint in shade turned lilac. No light is added or removed.
//
//   const fill = installSkyFill();               // once, in createLook, before any program compiles (not on Low)
//   setSkyFill(fill, cut, envIntensity);         // every frame: the weather's skyCut (look/settings.js)
//
// The share per weather is `skyCut` in look/settings.js (SKY_WEATHER); look/sky-fill.spec-node.mjs holds the light
// budget behind it. Cost: one vec4 uniform in the standard and physical materials, about a dozen ALU in their hemisphere
// light; no new program or variant (three's lights_pars_begin chunk changes once for every program alike). The chunk's
// WF_SKY_FILL line is source text, not a material define: it marks the materials whose map is the open sky (the lap
// siding's paint keys on it, city-facades/siding-finish.js).
// With the uniform at zero (a material compiled without it) three's hemisphere light is unchanged.
import * as T from 'three';

// three r186's hemisphere line (lights_pars_begin) and what takes its place
const ANCHOR = 'vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );';
const PATCHED = 'vec3 irradiance = mix( hemiLight.groundColor, wfSkyKept( hemiLight.skyColor, hemiLight.groundColor, dotNL ), hemiDiffuseWeight );';
const OPEN = 'vec3 getHemisphereLightIrradiance(';

// wfSkyFill.x: share of the hemisphere's sky taken out (0..1); .y: 1 / the environment intensity at which all of it
// goes (a material with a fainter map of its own loses less); .z: share of the kept light a wall takes in the city's
// colour (0..1; a material with a fainter map of its own, whose kept light is more its sky, less). envMapIntensity is
// declared before lights_pars_begin in three's physical fragment shader (envmap_common_pars_fragment). The ground
// colour's luminance is guarded (no division by ~0; a black ground leaves the sky's colour).
export const SKY_FILL_GLSL = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
	// (look/sky-fill.js) the environment map is this sky: its diffuse light already holds the sky's share
	uniform vec4 wfSkyFill;
	// (and tells the building shader the map is the open sky: city-facades/siding-finish.js)
	#define WF_SKY_FILL
	float wfSkyMap() { return clamp( envMapIntensity * wfSkyFill.y, 0.0, 1.0 ); }
	float wfSkyKeep() { return 1.0 - clamp( wfSkyFill.x, 0.0, 1.0 ) * wfSkyMap(); }
	// what is kept stands for the sunlit city: a wall takes its colour (the ground bounce's) at the kept light's luminance
	vec3 wfSkyKept( vec3 sky, vec3 ground, float up ) {
		float g = dot( ground, vec3( 0.2126, 0.7152, 0.0722 ) );
		float city = clamp( wfSkyFill.z, 0.0, 1.0 ) * wfSkyMap() * max( 1.0 - up * up, 0.0 ) * step( 1e-4, g );
		vec3 tint = ground * ( dot( sky, vec3( 0.2126, 0.7152, 0.0722 ) ) / max( g, 1e-4 ) );
		return mix( sky, tint, city ) * wfSkyKeep();
	}
#else
	float wfSkyKeep() { return 1.0; }
	vec3 wfSkyKept( vec3 sky, vec3 ground, float up ) { return sky; }
#endif
	`;

/** Share of the kept sky light that a wall takes in the city's colour, wherever a cut is set (clear and dusk). */
export const CITY_SHARE = 1;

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
 * all of it once a material's map is at least half the scene's `envIntensity`; where a cut is set, `city` of what is
 * kept takes the city's colour on a wall (the kept light stands for the city only where the sky is counted once).
 * A null uniform: nothing to do.
 */
export function setSkyFill(uniform, cut, envIntensity, city = CITY_SHARE) {
  if (!uniform) return;
  const c = Math.min(1, Math.max(0, Number(cut) || 0));
  const e = Number(envIntensity);
  uniform.value[0] = c;
  uniform.value[1] = c > 0 && e > 1e-4 ? 2 / e : 0;
  uniform.value[2] = uniform.value[1] > 0 ? Math.min(1, Math.max(0, Number(city) || 0)) : 0;
}
