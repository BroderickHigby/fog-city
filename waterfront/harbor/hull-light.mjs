// How the moored hulls meet the light: each surface's own response (gloss gelcoat, glass, metal,
// canvas) and the sunlight the water throws back onto the hulls near the waterline.
//
// The water bounce. Calm water is a mirror whose reflectance follows Fresnel at the sun's
// elevation: about 2 % with the sun high, 20 % at 17 degrees (morning), 80 % at 2.4 degrees (dusk).
// Hull sides that face the sun's image in the water receive that light from below. Ripples focus
// it into moving bright lines (caustics). For a point h metres above the water the light comes from
// water h / tan(elevation) metres away toward the sun; in a crowded harbor other boats and floats
// block it beyond about BOUNCE.clutter metres, so the lit band is low at dusk and tall in the morning.
// One pure function here (waterBounce, causticLines) is mirrored by the fragment code below
// (HULL_LIGHT_FRAGMENT), so tests can check its energy and bounds without a GPU.
//
// Cost: a few dozen ALU operations per boat fragment on Medium and High, no texture, no extra draw,
// no render target, no new program (it lives in the harbor-boat program). Low leaves it out.

import { PERIOD } from './motion.mjs';

/** Strength (share of the reflected sun that reaches a facing hull) and clutter distance (m). */
export const BOUNCE = Object.freeze({ strength: 0.5, clutter: 14, minReach: 0.25 });
/** The caustic lines' phase rates: whole cycles per PERIOD (lines, warp, lines, warp). */
export const RIPPLE_CYCLES = Object.freeze([211, 97, 173, 83]);
/** Caustic lines fade to their mean between these distances (m), before they could alias. */
export const RIPPLE_FADE = Object.freeze([15, 40]);
/** The mean of the two line families, (1 - |sin|)^3 each (measured over phase; the spec checks it). */
export const RIPPLE_MEAN = 0.331;

/** Schlick Fresnel of water (F0 0.02) for light arriving at `sinElevation` above the horizon. */
export function waterFresnel(sinElevation) {
  const c = Math.min(1, Math.max(0, sinElevation));
  return 0.02 + 0.98 * Math.pow(1 - c, 5);
}

/** e-folding height (m) of the bounce band on a hull: tan(elevation) x clutter distance. */
export function bounceReach(sinElevation, clutter = BOUNCE.clutter) {
  const s = Math.min(1, Math.max(0, sinElevation)), c = Math.sqrt(Math.max(1 - s * s, 0));
  return Math.max(BOUNCE.minReach, (clutter * s) / Math.max(c, 0.05));
}

/**
 * Share of the sun's light that the water throws onto a hull point `lift` metres above the water,
 * before the surface's facing and the caustic lines: Fresnel x strength x height falloff.
 */
export function waterBounce(sinElevation, lift, { strength = BOUNCE.strength, clutter = BOUNCE.clutter } = {}) {
  if (!(sinElevation >= 0)) return 0;
  return strength * waterFresnel(sinElevation) * Math.exp(-Math.max(lift, 0) / bounceReach(sinElevation, clutter));
}

/**
 * The four phases (radians, wrapped on the CPU so the GPU never takes the sine of a large number)
 * for the shader's uHarborRipple at clock t seconds. Writes into `out` (anything with x, y, z, w,
 * e.g. a Vector4) when given, else returns [x, y, z, w].
 */
export function ripplePhases(t, out = null) {
  const tt = ((t % PERIOD) + PERIOD) % PERIOD, wrap = (k) => ((2 * Math.PI * k * tt) / PERIOD) % (2 * Math.PI);
  const [a, b, c, d] = RIPPLE_CYCLES;
  if (!out) return [wrap(a), wrap(b), wrap(c), wrap(d)];
  out.x = wrap(a); out.y = wrap(b); out.z = wrap(c); out.w = wrap(d);
  return out;
}

/**
 * The caustic lines at a point on a hull: x, z metres from the boat's centre, y metres above the
 * water, phases from ripplePhases(). Mean 1 over space and time; 0 between lines, about 6 on them.
 */
export function causticLines(x, y, z, [p0, p1, p2, p3]) {
  const s1 = x * 0.8 + z * 0.6, s2 = z * 0.8 - x * 0.6;
  const u = s1 + 0.45 * s2, v = s2 - 0.45 * s1;
  const f1 = 5.3 * y + 1.5 * u + 0.95 * Math.sin(2.2 * u - 1.4 * y + p1) + p0;
  const f2 = 6.1 * y - 1.8 * v + 0.85 * Math.sin(1.9 * v + 2.3 * y - p3) - p2;
  const a = 1 - Math.abs(Math.sin(f1)), b = 1 - Math.abs(Math.sin(f2));
  return (a * a * a + b * b * b) / RIPPLE_MEAN;
}

const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** Vertex declarations (after #include <common>, with aPart and aMotion already declared). */
export const HULL_LIGHT_VERTEX_PARS = /* glsl */ `
attribute vec2 aSurface;
uniform float uHarborWaterY;
varying vec2 vHarborSurface;
varying vec3 vHarborWater;
`;

/**
 * Vertex code after #include <begin_vertex> (harborSetup() has run): the surface's roughness and
 * metalness, and a little per-boat spread in the hull paint's gloss (new and chalky gelcoat).
 */
export const HULL_LIGHT_VERTEX_SURFACE = /* glsl */ `
vHarborSurface = aSurface;
if (aPart > 0.5 && aPart < 1.5) vHarborSurface.x += 0.16 * fract(aMotion.x * 2.718);
`;

/** Vertex code after #include <project_vertex>: the point relative to the boat and the water. */
export const HULL_LIGHT_VERTEX_WORLD = /* glsl */ `
{
  vec4 harborAt = vec4(transformed, 1.0);
  vec4 harborCentre = vec4(0.0, 0.0, 0.0, 1.0);
  #ifdef USE_INSTANCING
  harborAt = instanceMatrix * harborAt;
  harborCentre = instanceMatrix * harborCentre;
  #endif
  harborAt = modelMatrix * harborAt;
  harborCentre = modelMatrix * harborCentre;
  vHarborWater = vec3(harborAt.x - harborCentre.x, harborAt.y - uHarborWaterY, harborAt.z - harborCentre.z);
}
`;

/** Fragment declarations (after #include <common>). With `bounce`, also the water-bounce inputs. */
export function hullLightFragmentPars(bounce) {
  return /* glsl */ `
varying vec2 vHarborSurface;
varying vec3 vHarborWater;
${bounce ? `uniform vec4 uHarborRipple;
uniform vec2 uHarborBounce;
float harborCaustic(vec3 w) {
  float s1 = w.x * 0.8 + w.z * 0.6, s2 = w.z * 0.8 - w.x * 0.6;
  float u = s1 + 0.45 * s2, v = s2 - 0.45 * s1;
  float f1 = 5.3 * w.y + 1.5 * u + 0.95 * sin(2.2 * u - 1.4 * w.y + uHarborRipple.y) + uHarborRipple.x;
  float f2 = 6.1 * w.y - 1.8 * v + 0.85 * sin(1.9 * v + 2.3 * w.y - uHarborRipple.w) - uHarborRipple.z;
  float a = 1.0 - abs(sin(f1)), b = 1.0 - abs(sin(f2));
  return (a * a * a + b * b * b) * ${f(1 / RIPPLE_MEAN)};
}` : ''}
`;
}

/**
 * After #include <roughnessmap_fragment> / <metalnessmap_fragment>: the per-vertex surface. Gloss
 * gives way with distance (as the water's own sun streak does), so small far hulls do not sparkle.
 */
export const HULL_LIGHT_ROUGHNESS = /* glsl */ `
roughnessFactor = max(vHarborSurface.x, 0.45 * smoothstep(40.0, 220.0, length(vViewPosition)));
`;
export const HULL_LIGHT_METALNESS = /* glsl */ `
metalnessFactor = vHarborSurface.y;
`;

/**
 * After #include <lights_fragment_begin>: the sunlight the water reflects onto the hull. Uses the
 * last directional light (the sun; the moon at night) and its shadow at this point, since a boat
 * that shades this hull also shades the water in front of it.
 */
export const HULL_LIGHT_BOUNCE = /* glsl */ `
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
{
  vec3 hbUp = normalize( viewMatrix[ 1 ].xyz );
  vec3 hbSunDir = directionalLights[ NUM_DIR_LIGHTS - 1 ].direction;
  vec3 hbSun = directionalLights[ NUM_DIR_LIGHTS - 1 ].color;
  float hbSin = dot( hbSunDir, hbUp );
  float hbCos = sqrt( max( 1.0 - hbSin * hbSin, 0.0 ) );
  vec3 hbImage = hbSunDir - 2.0 * hbSin * hbUp;
  float hbFacing = saturate( dot( geometryNormal, hbImage ) );
  float hbFresnel = 0.02 + 0.98 * pow( 1.0 - saturate( hbSin ), 5.0 );
  float hbReach = max( ${f(BOUNCE.minReach)}, uHarborBounce.y * saturate( hbSin ) / max( hbCos, 0.05 ) );
  float hbFall = exp( - max( vHarborWater.y, 0.0 ) / hbReach );
  float hbLit = dot( directLight.color, vec3( 1.0 ) ) / max( dot( hbSun, vec3( 1.0 ) ), 1e-4 );
  float hbRipple = 1.0;
  float hbDist = length( vViewPosition );
  if ( hbDist < ${f(RIPPLE_FADE[1])} ) hbRipple = mix( 0.5 + 0.5 * harborCaustic( vHarborWater ), 1.0, smoothstep( ${f(RIPPLE_FADE[0])}, ${f(RIPPLE_FADE[1])}, hbDist ) );
  float hbAmount = uHarborBounce.x * hbFresnel * hbFacing * hbFall * mix( 0.15, 1.0, saturate( hbLit ) ) * step( 0.0, hbSin );
  reflectedLight.directDiffuse += hbSun * ( hbAmount * hbRipple ) * BRDF_Lambert( material.diffuseContribution );
}
#endif
`;
