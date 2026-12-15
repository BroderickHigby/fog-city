// How asphalt answers a vehicle's head beams. Pure: no three.js, no DOM.
//
// The road ribbons ship without normals, so the road is shaded per triangle (flatShading). The
// triangles follow the terrain: by the Ferry Building they tilt about 1 degree from one to the
// next (median 1.0, 90 % under 1.8). A head lamp sits 0.7 m over the road, so its light meets
// the road 20 m ahead at 2 degrees. With the plain cosine law a 1 degree tilt between two
// triangles changed the light on them by half: every triangle showed as its own hard-edged
// patch, and a triangle that tilted a little away from the lamp went black.
//
// Real asphalt is not a flat sheet at that angle: its aggregate has faces that look at the
// lamp, and a head lamp's lens sends more light far than near. So the light a lamp gives the
// road here is
//   gain * sqrt( max(x, 0)^2 + floor^2 ) * smoothstep( dark, lit, x ),   x = cos(normal, to lamp)
// which is close to the cosine law where the light falls steeply (the road at the bumper) and
// flat where it grazes, and fades out over a crest in place of a cut.
//
// Head beams only. The other spot lights fall steeply on the road and keep three's shading: the
// rear brake-light spill (3.4 m, decay 2), the trailer's fill light (16 m, decay 2) and the dark
// stand-ins of air-perf/light-balance.js (1 m, decay 2). (Owner's check in Mac WKWebView at High,
// 2026-12-14: with every spot light on the beam answer the brake-light spill behind the taxi
// darkened, mean luma 34.73 to 27.73 at dusk; with head beams only it is 34.73 again.)
// road-light.js writes the same formula into the road shaders from these numbers.

/** floor: the answer at grazing light; gain: keeps the road at the bumper as bright as before. */
export const BEAM = Object.freeze({ floor: 0.25, gain: 0.6, dark: -0.16, lit: -0.03 });

/**
 * What makes a spot light a head beam: a long reach and a slow falloff (vehicle.js: 90 m, decay 0.9).
 * Every other spot light in the game reaches 16 m or less with decay 2.
 */
export const HEAD_BEAM = Object.freeze({ minDistance: 30, maxDecay: 1.5 });
/** Whether a spot light of this reach (m) and decay takes the beam answer (the shader's own test). */
export function isHeadBeam({ distance, decay }) {
  return distance > HEAD_BEAM.minDistance && decay < HEAD_BEAM.maxDecay;
}

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The share of a lamp's light the road takes at cosine x between its normal and the way to the lamp. */
export function beamResponse(x, { floor, gain, dark, lit } = BEAM) {
  return gain * Math.hypot(Math.max(x, 0), floor) * smoothstep(dark, lit, x);
}

const f = (n) => { const s = String(n); return /[.e]/.test(s) ? s : `${s}.0`; };

/** GLSL for the same answer: `float fcBeamResponse( float x )`. */
export const BEAM_GLSL = /* glsl */ `
float fcBeamResponse( float x ) {
  float up = max( x, 0.0 );
  return ${f(BEAM.gain)} * sqrt( up * up + ${f(BEAM.floor * BEAM.floor)} ) * smoothstep( ${f(BEAM.dark)}, ${f(BEAM.lit)}, x );
}`;

/**
 * The road shader's lamp patch. three lights a fragment with RE_Direct for every light; here the
 * head beams (HEAD_BEAM) take the beam answer and every other light (the sun, the moon, the other
 * spot lights) keeps three's own. No light and no program is added.
 * `pars` goes after `#include <lights_physical_pars_fragment>`.
 */
export const BEAM_PARS = /* glsl */ `
#if NUM_SPOT_LIGHTS > 0
${BEAM_GLSL}
bool fcBeamLamp = false;
void fcBeamSpotInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
  getSpotLightInfo( spotLight, geometryPosition, light );
  fcBeamLamp = spotLight.distance > ${f(HEAD_BEAM.minDistance)} && spotLight.decay < ${f(HEAD_BEAM.maxDecay)};
}
void fcBeamDirect( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  if ( ! fcBeamLamp ) {
    RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    return;
  }
  fcBeamLamp = false;
  // A head beam's light on asphalt is diffuse. Its mirror glint on a wet road points away from
  // the lamp's own car, and on a faceted road it showed as one bright triangle.
  reflectedLight.directDiffuse += fcBeamResponse( dot( geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseContribution );
}
#define getSpotLightInfo fcBeamSpotInfo
#undef RE_Direct
#define RE_Direct fcBeamDirect
#endif`;

export const BEAM_ANCHOR = '#include <lights_physical_pars_fragment>';

/** Add the lamp patch to a MeshStandardMaterial fragment shader. Returns null when the anchor is missing. */
export function patchBeam(fragmentShader) {
  if (!fragmentShader.includes(BEAM_ANCHOR)) return null;
  return fragmentShader.replace(BEAM_ANCHOR, `${BEAM_ANCHOR}\n${BEAM_PARS}`);
}

/**
 * For a surface drawn on the asphalt (wear decals, lane paint): the same answer to a lamp as the
 * road under it, so a patch or a stripe does not stand out dark inside a head beam.
 * Call at the end of the material's onBeforeCompile and add BEAM_KEY to its program cache key.
 */
export function softBeam(shader) {
  shader.fragmentShader = patchBeam(shader.fragmentShader) ?? shader.fragmentShader;
}
export const BEAM_KEY = '|beam-headlamps-v2';
