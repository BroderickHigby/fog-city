// Wet-pavement road shader: an onBeforeCompile wrapper for the city's shared road materials
// (src/render/materials.ts road, roadUv, freewayUv). It keeps every existing patch in the chain
// (grain, cracks, the fcWet sheen, the scanned asphalt, the waterfront's paint removal) and adds:
//
//  1. Standing water and damp stains from src/render/road-water.ts, the same three-scale field,
//     water line and ramps as the full game's node road (node-materials.ts roadWater). Pools are
//     darker, nearly mirror-smooth and flat (the scanned normal fades out under water). The
//     existing fcWet sheen already darkens the film; the film's roughness takes road-water.ts
//     wetRoughness (the water fills the asphalt's texture), so a wet lane is satin, not matte.
//  2. Water's Fresnel: F0 0.02 (road-water.ts waterFresnel) and at most REFLECT_MAX at grazing,
//     where the surface is wet. Rough film keeps three's own grazing loss (DFG), so the street
//     does not turn into a mirror at low angles.
//  3. Local radiance: where the planar pass is valid, the indirect-specular radiance three reads
//     from the HDR environment (an open sky, with nothing standing in it) is replaced by the
//     mirrored city wherever the surface's GGX lobe fits inside the mirror's view: in pools, on the
//     wet film and on damp stains, so buildings block the sky in the street's reflection. Only a
//     lobe wider than the mirror (a rough, merely damp road) keeps the environment. The pass stores
//     display colour (the same compiled programs as the screen, see wet-pavement.js), so each tap is
//     decoded and taken back through three's ACES curve to scene radiance. The taps follow the
//     lobe of the reflected ray: LOBE * alpha along the plane of incidence and LOBE * alpha *
//     cos(view) across it, so at a grazing view lamps and lit windows stretch into vertical streaks
//     and stay sharp sideways. The scanned normal bends the image on the film. The material's own
//     BRDF then weights it. A road point on screen always lies inside the mirror image (its uv is
//     the screen uv mirrored in x), so the image needs no inset at its edges.
//
// Every addition sits behind a uniform branch: with fcWpState zero the road is the unpatched road.
import * as T from 'three';
import { puddleHashGLSL } from './puddles.mjs';
import {
  PUDDLE_SCALES, PUDDLE_MID_FADE, PUDDLE_FINE_FADE, WATER_LEVEL_DRY, WATER_LEVEL_WET, WATER_RISE_FROM,
  WATER_RISE_SPAN, DAMP_BELOW, POOL_EDGE, DAMP_WETNESS, POOL_WETNESS, FILM_WETNESS, DAMP_ALBEDO,
  POOL_ALBEDO, ROUGHNESS_WET, ROUGHNESS_POOL, ROUGHNESS_FILM_SHARE, ROUGHNESS_DAMP_SHARE, REFLECT_MAX, waterFresnel,
} from '../../src/render/road-water.ts';

/** Cache key suffix: bump when the GLSL changes. */
export const SHADER_KEY = 'wf:wet-pavement:v3';
/** Water's reflectance at normal incidence (road-water.ts waterFresnel at cos 1). */
export const WATER_F0 = waterFresnel(1);

/** Look parameters that are not in road-water.ts (the lobe, the bend and the fades of the mirror image). */
export const LOOK = Object.freeze({
  /**
   * Half width at half maximum of the reflected ray's GGX lobe per unit of alpha (roughness
   * squared), radians: the half vector's spread is 0.64 alpha there and the ray turns twice as far.
   */
  lobe: 2 * 0.64,
  /** Taps along the streak, in lobe half widths, and their weights (centre, then each side). */
  taps: Object.freeze([0.5, 1]),
  weights: Object.freeze([0.28, 0.22, 0.14]),
  /**
   * Vertical half width of the lobe in mirror uv over which the local image gives way to the
   * environment: a lobe this wide reaches past the mirror's view (half the image is 28 degrees).
   */
  fit: Object.freeze([0.2, 0.45]),
  /** Uv margin past the image edge over which the image fades (only the bend reaches past it). */
  outside: 0.04,
  /** Bend of the image by the scanned normal (view-space normal delta to uv). */
  bend: 0.22,
  /** The road's tilt from the mirror plane at which the local image fades out (cosines). */
  tilt: Object.freeze([Math.cos(3.5 * Math.PI / 180), Math.cos(1.5 * Math.PI / 180)]),
});

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The reflected lobe in the mirror image, as the road shader computes it (for the spec): `wide`
 * and `tall` half widths in uv, the mip level (it covers the lobe's width and the spacing of the
 * taps along it) and the share of the local image (`local`). `uvPerRadian` is the projection's
 * scale over two ([P00, P11] / 2), `size` the mirror image in pixels, `topMip` its last level.
 */
export function reflectedLobe({ roughness, cosView, uvPerRadian, size, topMip = 12 }) {
  const lobe = LOOK.lobe * roughness * roughness;
  const cos = Math.min(1, Math.max(0, cosView));
  const wide = lobe * cos * uvPerRadian[0], tall = lobe * uvPerRadian[1];
  const span = Math.max(2 * wide * size[0], LOOK.taps[0] * tall * size[1], 1);
  return { wide, tall, lod: Math.min(topMip, Math.max(0, Math.log2(span))), local: 1 - smooth(LOOK.fit[0], LOOK.fit[1], tall) };
}

/** The pieces of the stock MeshStandardMaterial fragment shader this patch anchors to. */
export const ANCHORS = Object.freeze({
  pars: '#include <common>',
  masks: '#include <emissivemap_fragment>',
  material: '#include <lights_fragment_begin>',
  radiance: '#include <lights_fragment_maps>',
});

const f = (x) => { const s = Number(x).toPrecision(7); return /[.e]/.test(s) ? s : `${s}.0`; };
const mat3 = (m) => `mat3( ${m.elements.map(f).join(', ')} )`;
// three's ACES matrices (tonemapping_pars_fragment), column-major, and their inverses.
const ACES_IN = new T.Matrix3().set(0.59719, 0.35458, 0.04823, 0.07600, 0.90834, 0.01566, 0.02840, 0.13383, 0.83777);
const ACES_OUT = new T.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602);

const octave = (i, fade) => {
  const s = PUDDLE_SCALES[i];
  const n = `fcWpNoise( vec2( p.x * ${f(s.freq[0])} + ${f(s.offset[0])}, p.y * ${f(s.freq[1])} + ${f(s.offset[1])} ) )`;
  return `${fade ? `mix( 0.5, ${n}, 1.0 - smoothstep( ${f(fade[0])}, ${f(fade[1])}, pixel ) )` : n} * ${f(s.weight)}`;
};

export const PARS = /* glsl */ `
uniform sampler2D fcWpMap;
uniform mat4 fcWpMatrix;
uniform vec4 fcWpPlane;   // world plane: xyz unit normal, w offset (height above = dot(n, p) + w)
uniform vec4 fcWpFade;    // x..y height off the plane, z..w distance from the camera: image fades out
uniform vec4 fcWpState;   // x water masks on, y local image weight, z top mip, w tone-mapping exposure
uniform vec4 fcWpSize;    // xy mirror image size (pixels), zw mirror uv per radian across and along (projection scale / 2)
uniform float fcWpWet;    // wetness the water masks read (the city's fcWet times wetnessScale)
${puddleHashGLSL}
float fcWpNoise( vec2 p ) {
  vec2 i = floor( p ), u = fract( p );
  u = u * u * ( 3.0 - 2.0 * u );
  return mix( mix( fcWpHash( i ), fcWpHash( i + vec2( 1.0, 0.0 ) ), u.x ),
              mix( fcWpHash( i + vec2( 0.0, 1.0 ) ), fcWpHash( i + 1.0 ), u.x ), u.y );
}
// road-water.ts puddleField: standing water collects in the field's highest values.
float fcWpField( vec2 p, float pixel ) {
  return ${octave(0, null)}
    + ${octave(1, PUDDLE_MID_FADE)}
    + ${octave(2, PUDDLE_FINE_FADE)};
}
// road-water.ts wetMasks: x damp stains, y standing water, z the film.
vec3 fcWpMasks( float field, float wetness, float aa ) {
  float level = mix( ${f(WATER_LEVEL_DRY)}, ${f(WATER_LEVEL_WET)}, clamp( ( wetness - ${f(WATER_RISE_FROM)} ) / ${f(WATER_RISE_SPAN)}, 0.0, 1.0 ) );
  float damp = smoothstep( level - ${f(DAMP_BELOW[0])} - aa, level - ${f(DAMP_BELOW[1])} + aa, field ) * smoothstep( ${f(DAMP_WETNESS[0])}, ${f(DAMP_WETNESS[1])}, wetness );
  float pool = smoothstep( level - aa * 0.5, level + ${f(POOL_EDGE)} + aa, field ) * smoothstep( ${f(POOL_WETNESS[0])}, ${f(POOL_WETNESS[1])}, wetness );
  return vec3( damp, pool, smoothstep( ${f(FILM_WETNESS[0])}, ${f(FILM_WETNESS[1])}, wetness ) );
}
// Display colour (sRGB-encoded, as the screen stores it) back to the scene radiance three's ACES
// Filmic maps to it at this exposure (art/tonemap.js acesFilmicInverse, on the GPU).
vec3 fcWpRadiance( vec4 texel, float exposure ) {
  vec3 y = clamp( ${mat3(ACES_OUT.clone().invert())} * sRGBTransferEOTF( texel ).rgb, 0.0, 0.985 );
  vec3 a = 1.0 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, c = - ( 0.000090537 + 0.238081 * y );
  vec3 v = max( ( - b + sqrt( max( b * b - 4.0 * a * c, 0.0 ) ) ) / ( 2.0 * a ), 0.0 );
  return max( ${mat3(ACES_IN.clone().invert())} * v, 0.0 ) * ( 0.6 / exposure );
}
`;

export const MASKS = /* glsl */ `
  float fcWpDamp = 0.0, fcWpPool = 0.0, fcWpFilm = 0.0;
  if ( fcWpState.x > 0.0 ) {
    vec2 fcWpP = vFcWorld.xz;
    float fcWpPixel = max( length( dFdx( fcWpP ) ), length( dFdy( fcWpP ) ) );
    float fcWpF = fcWpField( fcWpP, fcWpPixel );
    vec3 fcWpM = fcWpMasks( fcWpF, fcWpWet, max( fwidth( fcWpF ), 0.0001 ) );
    // Water stands on asphalt only (the same vertex-colour test as the node road's asphaltMask).
    float fcWpTop = max( vColor.r, max( vColor.g, vColor.b ) );
    float fcWpChroma = ( fcWpTop - min( vColor.r, min( vColor.g, vColor.b ) ) ) / max( fcWpTop, 0.001 );
    float fcWpAsphalt = ( 1.0 - smoothstep( 0.12, 0.19, fcWpTop ) ) * ( 1.0 - smoothstep( 0.25, 0.5, fcWpChroma ) );
    fcWpDamp = fcWpM.x * fcWpAsphalt * fcWpState.x;
    fcWpPool = fcWpM.y * fcWpAsphalt * fcWpState.x;
    fcWpFilm = fcWpM.z * fcWpState.x;
    diffuseColor.rgb *= mix( mix( 1.0, ${f(DAMP_ALBEDO)}, fcWpDamp ), ${f(POOL_ALBEDO)}, fcWpPool );
    // road-water.ts wetRoughness: the film and damp stains go satin, standing water nearly a mirror.
    roughnessFactor = mix( mix( roughnessFactor, ${f(ROUGHNESS_WET)}, max( fcWpFilm * ${f(ROUGHNESS_FILM_SHARE)}, fcWpDamp * ${f(ROUGHNESS_DAMP_SHARE)} ) ), ${f(ROUGHNESS_POOL)}, fcWpPool );
    normal = normalize( mix( normal, nonPerturbedNormal, fcWpPool ) );
  }
`;

export const MATERIAL = /* glsl */ `
  if ( fcWpState.x > 0.0 ) {
    float fcWpWater = max( fcWpPool, fcWpFilm );
    material.specularColor = mix( material.specularColor, vec3( ${f(WATER_F0)} ), fcWpWater );
    material.specularColorBlended = mix( material.specularColorBlended, vec3( ${f(WATER_F0)} ), fcWpWater );
    material.specularF90 = mix( material.specularF90, ${f(REFLECT_MAX)}, fcWpWater );
  }
`;

const tap = (offset) => `fcWpRadiance( textureLod( fcWpMap, fcWpUv${offset}, fcWpLod ), fcWpState.w )`;

export const RADIANCE = /* glsl */ `
#if defined( RE_IndirectSpecular )
  if ( fcWpState.y > 0.0 ) {
    vec4 fcWpClip = fcWpMatrix * vec4( vFcWorld, 1.0 );
    vec2 fcWpAt = fcWpClip.xy / max( fcWpClip.w, 0.001 );
    vec2 fcWpUv = fcWpAt + ( geometryNormal.xy - nonPerturbedNormal.xy ) * ${f(LOOK.bend)};
    // The reflected ray's GGX lobe (half width at half maximum, radians): LOBE * alpha along the
    // plane of incidence (the image's vertical), times cos(view) across it, so a grazing view
    // streaks vertically and stays sharp sideways. The mip covers the lobe's width and the spacing
    // of the taps along it, so the streak has no gaps.
    float fcWpCos = clamp( dot( nonPerturbedNormal, geometryViewDir ), 0.0, 1.0 );
    float fcWpLobe = ${f(LOOK.lobe)} * material.roughness * material.roughness;
    float fcWpTall = fcWpLobe * fcWpSize.w;
    float fcWpLod = clamp( log2( max( max( 2.0 * fcWpLobe * fcWpCos * fcWpSize.z * fcWpSize.x, ${f(LOOK.taps[0])} * fcWpTall * fcWpSize.y ), 1.0 ) ), 0.0, fcWpState.z );
    vec2 fcWpNear = vec2( 0.0, fcWpTall * ${f(LOOK.taps[0])} ), fcWpFar = vec2( 0.0, fcWpTall * ${f(LOOK.taps[1])} );
    vec3 fcWpLocal = ${tap('')} * ${f(LOOK.weights[0])}
      + ( ${tap(' + fcWpNear')} + ${tap(' - fcWpNear')} ) * ${f(LOOK.weights[1])}
      + ( ${tap(' + fcWpFar')} + ${tap(' - fcWpFar')} ) * ${f(LOOK.weights[2])};
    // A road point on the plane maps inside the image; only the bend reaches past its edge.
    vec2 fcWpIn = smoothstep( vec2( ${f(-LOOK.outside)} ), vec2( 0.0 ), fcWpAt ) * smoothstep( vec2( ${f(-LOOK.outside)} ), vec2( 0.0 ), 1.0 - fcWpAt );
    float fcWpHeight = abs( dot( fcWpPlane.xyz, vFcWorld ) + fcWpPlane.w );
    float fcWpTilt = abs( dot( nonPerturbedNormal, normalize( ( viewMatrix * vec4( fcWpPlane.xyz, 0.0 ) ).xyz ) ) );
    float fcWpCover = fcWpState.y * fcWpIn.x * fcWpIn.y * step( 0.0, fcWpClip.w )
      * ( 1.0 - smoothstep( fcWpFade.x, fcWpFade.y, fcWpHeight ) )
      * ( 1.0 - smoothstep( fcWpFade.z, fcWpFade.w, length( vFcWorld - cameraPosition ) ) )
      * smoothstep( ${f(LOOK.tilt[0])}, ${f(LOOK.tilt[1])}, fcWpTilt )
      * ( 1.0 - smoothstep( ${f(LOOK.fit[0])}, ${f(LOOK.fit[1])}, fcWpTall ) );
    radiance = mix( radiance, fcWpLocal, fcWpCover );
  }
#endif
`;

/** Insert the patch into a fragment shader that already went through the city's chain. Throws if an anchor is missing. */
export function patchFragment(source) {
  let out = source;
  const once = (anchor, replace) => {
    const at = out.indexOf(anchor);
    if (at < 0 || out.indexOf(anchor, at + anchor.length) >= 0) throw new Error(`wet-pavement: anchor ${anchor} not found exactly once`);
    out = out.slice(0, at) + replace + out.slice(at + anchor.length);
  };
  if (!/varying vec3 vFcWorld;/.test(out) || !/uniform float fcWet;/.test(out)) throw new Error('wet-pavement: not a city road shader (vFcWorld/fcWet missing)');
  once(ANCHORS.pars, `${ANCHORS.pars}\n${PARS}`);
  once(ANCHORS.masks, `${MASKS}\n${ANCHORS.masks}`);
  once(ANCHORS.material, `${MATERIAL}\n${ANCHORS.material}`);
  once(ANCHORS.radiance, `${ANCHORS.radiance}\n${RADIANCE}`);
  return out;
}

/**
 * Wrap `material`'s onBeforeCompile with the patch and the shared `uniforms` (values are mutated
 * by the caller each frame, never replaced). Returns {restore(), compiled(), failed()}: restore
 * puts the previous hooks back if nothing wrapped them since (else returns false and the caller
 * zeroes the uniforms, which leaves the road unchanged).
 */
export function installRoadPatch(material, uniforms) {
  const before = material.onBeforeCompile;
  const cache = material.customProgramCacheKey;
  let compiled = 0, failed = null;
  const compile = function (shader, renderer) {
    before.call(this, shader, renderer);
    try {
      const next = patchFragment(shader.fragmentShader);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = next;
      compiled++;
    } catch (err) {
      failed = err instanceof Error ? err.message : String(err);
      console.warn(`[wet-pavement] ${material.name}: ${failed}; road left unpatched`);
    }
  };
  const key = function () { return `${cache.call(this)}|${SHADER_KEY}`; };
  material.onBeforeCompile = compile;
  material.customProgramCacheKey = key;
  material.needsUpdate = true;
  return {
    compiled: () => compiled,
    failed: () => failed,
    restore() {
      if (material.onBeforeCompile !== compile) return false;
      material.onBeforeCompile = before;
      if (material.customProgramCacheKey === key) material.customProgramCacheKey = cache;
      material.needsUpdate = true;
      return true;
    },
  };
}
