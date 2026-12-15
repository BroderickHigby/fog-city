// The far city stands in the far land's air (art/landforms.js), so the skyline and the shores behind
// it pale with distance as one photograph does.
//
// Before: the far hulls took only the scene fog, which is tuned for streets a few hundred metres deep
// and grows with the square of the distance (three's FogExp2). On a clear afternoon the skyline at 3 to
// 5 km kept nearly its full contrast against hazy hills; on a morning it went milkier than the Marin
// headlands twice as far away (the scene fog took 86 % of a hull 6 km off, the hills behind it 54 %).
// The hills, the Golden Gate Bridge (marine-drive/render.js) and the water already share one air model:
//   - aerial perspective: past 1400 m of clear air, light is lost and replaced by the colour of the air
//     toward the horizon in that direction (the sky's horizon blend plus the broad forward-scatter glow
//     on the sun's side), Beer-Lambert over half the land's visibility, thicker in the low sea haze
//     (exp(-height / haze height)), so tower tops stand above it;
//   - the scene fog at the land's share of its density (uLandAir.w), and the land's low sea haze
//     (look/air.js lowHaze).
// Here the far city gets the same, from the same uniforms (art/air.js LAND_AIR), with one difference:
// the first KNEE_M of view depth keep the full scene fog. The near tiles reach about 1.4 km from the
// camera (500 m tiles within 700 m), so a far hull and a near building at the same distance get the
// same fog and the hand-over shows no seam; only the air beyond counts at the land's share.
// Cost: Medium and High only (the full atmosphere's far land must exist when the far material compiles;
// Low's light sky has none, and its program is the one it had). In that one far program: six uniforms,
// about 40 ALU operations and two exp a pixel, no texture read, no draw, no render target.
import * as T from 'three';
import { LAND_AIR } from '../art/air.js';

/** View depth (m) up to which the far city keeps the scene fog exactly as the near tiles have it. */
export const KNEE_M = 1500;
/** The far land's clear first air (art/landforms.js): aerial perspective starts here. */
export const CLEAR_M = 1400;

// ------------------------------------------------------------------ the land's air in plain numbers (specs)
/** Aerial perspective share (0..1) at `dist` metres for a point `height` metres up. land: [visibility, haze height, low boost, fog share]. */
export function airAmount(dist, height, land) {
  const [visibility, hazeHeight, lowBoost] = land;
  const low = Math.exp(-Math.max(height, 0) / Math.max(hazeHeight, 1));
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const base = 1 - Math.exp(-Math.max(dist - CLEAR_M, 0) / Math.max(0.5 * visibility, 1));
  return Math.min(1, Math.max(0, base * (1 + lowBoost * low * ss(1200, 9000, dist))));
}
/** The share of the scene fog's depth the far city counts at radial distance `dist` (1 inside the knee). */
export function fogDepthScale(dist, share) {
  const s = Math.min(1, Math.max(0, share));
  return 1 - (1 - s) * Math.max(1 - KNEE_M / Math.max(dist, 1), 0);
}
/** The land's low sea haze toward the fog colour (look/air.js scales it with lowHaze). */
export function lowHaze(dist, height, land, scale = 1) {
  const low = Math.exp(-Math.max(height, 0) / Math.max(land[1], 1));
  const t = Math.min(1, Math.max(0, (dist - 1500) / 24500));
  return low * t * t * (3 - 2 * t) * 0.7 * scale;
}
/** Total haze (0..1) of a far hull: the air, then the scene fog (exp2 of the scaled depth), then the low haze (the larger of it and the fog). */
export function farHaze(dist, height, land, fogDensity, lowScale = 1) {
  const ap = airAmount(dist, height, land);
  const fd = fogDensity * dist * fogDepthScale(dist, land[3]);
  const fog = Math.max(1 - Math.exp(-fd * fd), lowHaze(dist, height, land, lowScale));
  return 1 - (1 - ap) * (1 - fog);
}
/** The far land's own haze at the same distance (art/landforms.js), for comparison. */
export function landHaze(dist, height, land, fogDensity, lowScale = 1) {
  const ap = airAmount(dist, height, land);
  const fd = fogDensity * land[3] * dist;
  const fog = Math.max(1 - Math.exp(-fd * fd), lowHaze(dist, height, land, lowScale));
  return 1 - (1 - ap) * (1 - fog);
}
/** What the far hulls had before: the scene fog alone. */
export function sceneHaze(dist, fogDensity) {
  const fd = fogDensity * dist;
  return 1 - Math.exp(-fd * fd);
}

// ------------------------------------------------------------------ uniforms
/**
 * The far city's air uniforms, read live from the far land's (so a weather change, or a new
 * atmosphere, is followed without a copy each frame). `source` returns LAND_AIR.uniforms or null.
 */
export function farAirUniforms(source = () => LAND_AIR.uniforms) {
  const zero = new T.Vector3(), a = new T.Vector4(16000, 140, 1, 1), b = new T.Vector4();
  const v3 = (key) => ({ get value() { return source()?.[key]?.value ?? zero; } });
  return {
    fcFarAirA: { get value() { const u = source(); return u?.uLandAir?.value ? a.copy(u.uLandAir.value) : a.set(16000, 140, 1, 1); } },
    fcFarAirB: {
      get value() {
        const u = source();
        const on = u?.uLandAir?.value && u?.uHorizon?.value ? 1 : 0;
        const look = u?.uLookTown?.value;
        return b.set(u?.uSkyShape?.value?.x ?? 2, u?.uGlow?.value?.x ?? 0, look ? look.y : 1, on);
      },
    },
    fcFarAirHorizon: v3('uHorizon'),
    fcFarAirHorizonSun: v3('uHorizonSun'),
    fcFarAirSun: v3('uSunDir'),
    fcFarAirTint: v3('uSunTint'),
  };
}
/** Whether the far land's air is there to follow (decided when the far material compiles). */
export function landAirPresent(source = () => LAND_AIR.uniforms) {
  const u = source();
  return Boolean(u?.uLandAir?.value && u?.uHorizon?.value);
}

// ------------------------------------------------------------------ shader text
export const AIR_ANCHORS = Object.freeze({
  common: '#include <common>',
  tonemap: '#include <tonemapping_fragment>',
  fog: '#include <fog_fragment>',
});

const f1 = (v) => Number(v).toFixed(1);
const AIR_PARS = /* glsl */ `
uniform vec4 fcFarAirA;          // the far land's air (uLandAir): visibility m, haze height m, low haze boost, share of the scene fog
uniform vec4 fcFarAirB;          // sky warm power, wide sun glow, low sea haze scale (look/air.js), 1 while the far land is there
uniform vec3 fcFarAirHorizon;    // linear horizon radiance away from the sun, and under it (the sky's)
uniform vec3 fcFarAirHorizonSun;
uniform vec3 fcFarAirSun;        // toward the sun
uniform vec3 fcFarAirTint;       // the sun's glow colour
// The colour of the air toward the horizon in direction d (art/sky.js fcAir, as the far land mixes it).
vec3 fcFarAirColour( vec3 d, float dist ) {
  float hl = length( d.xz ), sl = length( fcFarAirSun.xz );
  vec2 h = hl > 1e-4 ? d.xz / hl : vec2( 0.0, -1.0 );
  vec2 s = sl > 1e-4 ? fcFarAirSun.xz / sl : vec2( 0.0, -1.0 );
  float side = 0.5 + 0.5 * clamp( dot( h, s ), -1.0, 1.0 );
  vec3 c = mix( fcFarAirHorizon, fcFarAirHorizonSun, pow( max( side, 1e-5 ), max( fcFarAirB.x, 0.05 ) ) );
  float mu = max( dot( normalize( vec3( d.x, 0.0, d.z ) + vec3( 0.0, 1e-4, 0.0 ) ), fcFarAirSun ), 0.0 );
  c += fcFarAirTint * ( fcFarAirB.y * 0.5 * mu * mu * mu );
  return mix( fcFarAirHorizon, c, smoothstep( 1500.0, 30000.0, dist ) );
}
`;

// Before tone mapping, in the scene's linear light, where the far land mixes its air.
const AIR_MIX = /* glsl */ `
float fcFarLowHaze = 0.0, fcFarFogK = 1.0;
{
  vec3 fcRel = vFarWorld - cameraPosition;
  float fcDist = length( fcRel );
  float fcOn = fcFarAirB.w;
  float fcLow = exp( - max( vFarWorld.y, 0.0 ) / max( fcFarAirA.y, 1.0 ) );
  fcFarLowHaze = fcOn * fcLow * smoothstep( 1500.0, 26000.0, fcDist ) * 0.7 * fcFarAirB.z;
  fcFarFogK = 1.0 - fcOn * ( 1.0 - clamp( fcFarAirA.w, 0.0, 1.0 ) ) * max( 1.0 - ${f1(KNEE_M)} / max( fcDist, 1.0 ), 0.0 );
  float fcAp = fcOn * clamp( ( 1.0 - exp( - max( fcDist - ${f1(CLEAR_M)}, 0.0 ) / max( 0.5 * fcFarAirA.x, 1.0 ) ) )
    * ( 1.0 + fcFarAirA.z * fcLow * smoothstep( 1200.0, 9000.0, fcDist ) ), 0.0, 1.0 );
  if ( fcAp > 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, fcFarAirColour( fcRel / max( fcDist, 1e-3 ), fcDist ), fcAp );
}
`;

// The low sea haze, as the far land takes it: the larger of it and the scene fog.
const LOW_HAZE = /* glsl */ `
#ifdef USE_FOG
{
  #ifdef FOG_EXP2
    float fcFd = fogDensity * vFogDepth * fcFarFogK;
    float fcFog = 1.0 - exp( - fcFd * fcFd );
  #else
    float fcFog = smoothstep( fogNear, fogFar, vFogDepth * fcFarFogK );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, max( fcFarLowHaze - fcFog, 0.0 ) / max( 1.0 - fcFog, 1e-3 ) );
}
#endif
`;

/**
 * The scene fog at the far land's share past the knee. `chunk` is three's fog_fragment as it stands
 * when the far material compiles (a look may have patched it). Its view depth is scaled; a chunk that
 * no longer reads vFogDepth has its whole effect scaled instead (and no low haze: it has its own air).
 */
export function farFogChunk(chunk) {
  if (typeof chunk !== 'string' || !chunk) return null;
  if (/\bvFogDepth\b/.test(chunk)) return `${chunk.replace(/\bvFogDepth\b/g, '( vFogDepth * fcFarFogK )')}\n${LOW_HAZE}`;
  return `vec3 fcFarPreFog = gl_FragColor.rgb;\n${chunk}\ngl_FragColor.rgb = mix( fcFarPreFog, gl_FragColor.rgb, fcFarFogK );`;
}

/**
 * Air edit of the far fragment (after the far city's own edit). Pure: null unless every anchor is
 * there (and the far layer's world position varying, which the air reads).
 */
export function patchFarAirFragment(src, fogChunk = T.ShaderChunk.fog_fragment) {
  const a = AIR_ANCHORS;
  if (typeof src !== 'string' || !src.includes('varying vec3 vFarWorld;')) return null;
  for (const anchor of [a.common, a.tonemap, a.fog]) if (src.split(anchor).length !== 2) return null;
  const fog = farFogChunk(fogChunk);
  if (fog === null) return null;
  return src
    .replace(a.common, `${a.common}\n${AIR_PARS}`)
    .replace(a.tonemap, `${AIR_MIX}\n${a.tonemap}`)
    .replace(a.fog, fog);
}
