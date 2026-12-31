// The Golden Gate Park ground: a living mown lawn near the camera instead of the blurred aerial,
// the park's own paths drawn crisp from the baked mask (mask.webp, mask-codec.mjs), worn earth at
// path edges and under the trees, rough grass toward the groves, and the aerial (graded greener)
// as the far look, blended with distance so no seam shows.
//
// Inputs per fragment: the patch's aerial (`map`, 1 m a pixel, its alpha is the park footprint),
// the park overview (4 m a pixel, the low-frequency colour every ground piece shares, so the
// patches, the verges behind the walks and the road shoulders match), the mask (paths, litter,
// the areas that keep the aerial) and the game's turf grain. The colours are read from
// photographs of the park's lawns (SOURCES.md): a mown lawn in sun about sRGB (90, 125, 48).
import * as T from 'three';
import { LAWN_OLIVE_GLSL } from '../landscape/lawn-olive.mjs';
import { grassNoiseGLSL } from '../../src/render/grass-noise.ts';
import { lawnBlades, LAWN_BLADES_GLSL } from '../landscape/lawn-blades.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { MASK, DIST_SCALE, KEEP_BELOW, PHONE_MASK_PX, SHADE_BASE, SHADE_SPAN } from './mask-codec.mjs';

const turfDetail = new URL('../landscape/turf-detail.webp', import.meta.url).href;
const overviewUrl = new URL('../golden-gate-park/overview.webp', import.meta.url).href;
const maskUrl = new URL('./mask.webp', import.meta.url).href;
/** What the ground is drawn with and nothing stands in for (golden-gate-park/index.js tells the loader where). The far hills read the overview too
 *  (golden-gate-park/terrain-material.js), and the blades of grass the map (landscape/park-blades.js): both in the park only. */
export const GROUND_FILES = Object.freeze([maskUrl, overviewUrl]);

/** Distance (m) over which the aerial gives way to the drawn lawn: [all lawn, all aerial]. */
export const NEAR_LAWN = Object.freeze([170, 520]);

let shared = null;
/** The textures every park ground material reads (loaded once). */
export function groundTextures(renderer) {
  if (shared) return shared;
  const loader = new T.TextureLoader(), aniso = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
  // (lost: it cannot be had, and nobody waits for it: dressed.mjs)
  const load = (url) => { const texture = loader.load(url, undefined, undefined, () => { texture.userData.lost = true; }); return texture; };
  const mask = load(maskUrl);
  mask.flipY = false; mask.colorSpace = T.NoColorSpace; mask.anisotropy = aniso; mask.userData.mostPx = PHONE_MASK_PX;
  mask.minFilter = T.LinearMipmapLinearFilter; mask.magFilter = T.LinearFilter;
  const overview = load(overviewUrl);
  overview.colorSpace = T.SRGBColorSpace; overview.anisotropy = aniso;
  const turf = load(turfDetail);
  turf.wrapS = turf.wrapT = T.RepeatWrapping; turf.anisotropy = aniso;
  const asphalt = load(CITY_ASSET_ROOT + 'textures/surfaces/asphalt_albedo.webp');
  asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping; asphalt.colorSpace = T.SRGBColorSpace; asphalt.anisotropy = aniso;
  shared = { mask, overview, turf, asphalt };
  return shared;
}

/** GLSL shared by the ground, the walk overlay and the far terrain: noise, the mask, the colours. */
export const GROUND_GLSL = /* glsl */ `
uniform sampler2D ggMask, ggOverview, ggTurf, ggAsphalt;
uniform vec4 ggFrame;
${grassNoiseGLSL('gg')}
float ggFbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * ggNoise(p); p = p * 2.07 + 13.7; a *= 0.5; } return s; }
vec2 ggUV(vec2 xz){ return (xz - ggFrame.xy) / ggFrame.zw; }
// x: paved path distance (m), y: unpaved path distance, z: litter under trees (0..1), w: 1 to keep the aerial
vec4 ggReadMask(vec2 xz){
  vec3 m = texture2D(ggMask, ggUV(xz)).rgb * 255.0;
  return vec4((m.r - 128.0) / ${DIST_SCALE.toFixed(1)}, (m.g - 128.0) / ${DIST_SCALE.toFixed(1)},
    clamp((m.b - ${SHADE_BASE.toFixed(1)}) / ${SHADE_SPAN.toFixed(1)}, 0.0, 1.0), 1.0 - smoothstep(${(KEEP_BELOW - 9).toFixed(1)}, ${(KEEP_BELOW + 9).toFixed(1)}, m.b));
}
float ggLum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// Vegetated ground in an aerial colour: green, yellow or brown, or deep shade; grey (paving, roofs) is not.
float ggVegetation(vec3 a){
  float hi = max(a.r, max(a.g, a.b)), lo = min(a.r, min(a.g, a.b));
  float chroma = (hi - lo) / max(hi, 1e-3);
  float warm = smoothstep(-0.004, 0.02, a.g - a.b) * smoothstep(0.08, 0.2, chroma);
  return max(warm, 1.0 - smoothstep(0.018, 0.04, ggLum(a)));
}
// The aerial, graded toward the park's summer lawn green where it is grass (the far look).
vec3 ggGrade(vec3 a){
  float veg = ggVegetation(a), l = ggLum(a);
  float grass = veg * smoothstep(0.035, 0.09, l);
  vec3 lawn = vec3(0.158, 0.19, 0.062);
  vec3 toward = lawn * clamp(l / ggLum(lawn), 0.55, 1.5);
  vec3 c = mix(a, toward, 0.82 * grass);
  // the dark crowns and the woodland shade: a little more green, a little less grey
  float wood = veg * (1.0 - smoothstep(0.03, 0.08, l));
  return mix(c, c * vec3(0.78, 1.1, 0.72), wood * 0.7);
}
`;

/**
 * The near lawn colour (linear) at xz. low: the overview aerial there; m: ggReadMask; fine: 1 where
 * the ground is close enough for grain (0 far). Returns rgb and, in .a, the share that is path.
 */
export const LAWN_GLSL = /* glsl */ `
${LAWN_BLADES_GLSL}${LAWN_OLIVE_GLSL}vec4 ggLawn(vec2 xz, vec3 low, vec4 m, float fine, vec3 aer){
  float n1 = ggFbm(xz * 0.045), n2 = ggFbm(xz * 0.21 + 3.1), n3 = ggNoise(xz * 1.3 + 7.0);
  float grain = texture2D(ggTurf, xz * 0.87).b, coarse = texture2D(ggTurf, mat2(.8,.6,-.6,.8) * xz * 0.093).b;
  // Sunlit lawn, darker clover and moss patches.
  vec3 mownA = vec3(0.046, 0.143, 0.03), mownB = vec3(0.086, 0.194, 0.035);
  vec3 lawn = mix(mownA, mownB, smoothstep(0.3, 0.75, n1));
  lawn = mix(lawn, vec3(0.062, 0.15, 0.03), 0.35 * smoothstep(0.62, 0.8, n2));
  // rough grass: toward the groves, in the far corners of the lawns, never right by a path
  float pathNear = min(m.x, m.y);
  float rough = smoothstep(0.55, 0.78, n1 + 0.35 * m.z) * smoothstep(3.0, 6.0, pathNear);
  rough = max(rough, smoothstep(0.08, 0.3, m.z) * (1.0 - smoothstep(0.55, 0.9, m.z)) * 0.45 * smoothstep(0.3, 0.7, n2));
  vec3 tall = mix(vec3(0.11, 0.17, 0.04), vec3(0.17, 0.19, 0.06), smoothstep(0.35, 0.8, n2));
  lawn = mix(lawn, tall, rough);
  // the aerial's own patterns, softly: drier, yellower ground where the photograph is pale and warm
  float dry = smoothstep(0.12, 0.26, ggLum(low)) * smoothstep(0.0, 0.05, low.r - low.g * 0.82);
  lawn = mix(lawn, vec3(0.215, 0.235, 0.073), 0.33 * dry);
  lawn *= 0.84 + 0.26 * smoothstep(0.02, 0.16, ggLum(low));
  lawn *= 0.86 + 0.28 * ggFbm(xz * 0.017 + 5.0);
  // summer patches: straw-coloured dry grass and browner bare spots in the open lawn, clumps at 1 to 3 m
  float patchy = smoothstep(0.5, 0.78, ggFbm(xz * 0.075 + 9.0));
  lawn = mix(lawn, mix(vec3(0.21, 0.2, 0.07), vec3(0.17, 0.13, 0.06), smoothstep(0.55, 0.8, n3)), 0.42 * patchy * (1.0 - rough * 0.5));
  float clump = ggFbm(xz * 0.6 + 1.7);
  lawn *= 0.9 + 0.2 * clump;
  // worn earth: along the path edges, round the trunks, thin grass and litter under the crowns
  float tufts = smoothstep(0.3, 0.7, ggNoise(xz * 3.1 + 2.0));
  float wearPaved = (1.0 - smoothstep(0.0, 0.18 + 0.4 * n3, m.x)) * step(0.0, m.x);
  float wearSoft = 1.0 - smoothstep(0.0, 0.5 + 0.7 * n3, m.y);
  float wear = max(wearPaved * 0.7, wearSoft * 0.8) * mix(1.0, tufts, 0.75 * fine);
  vec3 earth = mix(vec3(0.13, 0.092, 0.052), vec3(0.205, 0.15, 0.085), n3);
  lawn = mix(lawn, mix(earth, lawn, 0.35 * smoothstep(0.35, 0.65, n2)), wear * smoothstep(0.25, 0.6, n3 + 0.3 * wear));
  float under = smoothstep(0.15, 0.95, m.z);
  vec3 litter = mix(vec3(0.088, 0.058, 0.03), vec3(0.15, 0.1, 0.05), n3);
  vec3 ivy = vec3(0.03, 0.062, 0.017);
  vec3 floor0 = mix(litter, ivy, 0.55 * smoothstep(0.45, 0.7, n2) * (1.0 - smoothstep(0.85, 1.0, m.z)));
  lawn = mix(lawn, floor0, under * smoothstep(0.2, 0.55, n2 * 0.6 + under * 0.7));
  // the grain of the turf close up (the Panhandle's way), then blades and clumps: speckled blades
  // with straw tips at a few centimetres, tufts at 20 cm, fading out with the pixel footprint
  lawn *= 1.0 + fine * ((grain - 0.5) * mix(0.88, 1.1, rough) + (coarse - 0.5) * 0.34);
  // (the footprint across the view, the shorter axis, as anisotropic filtering does: grass keeps its grain at a low angle)
  float foot = min(length(dFdx(xz)), length(dFdy(xz))) * 1.6;
  float bladeFine = 1.0 - smoothstep(0.004, 0.03, foot), tuftFine = 1.0 - smoothstep(0.02, 0.22, foot), patchFine = 1.0 - smoothstep(0.08, 0.6, foot);
  float b1 = lawnBlades(xz) + 0.5, tuft = ggNoise(xz * 5.3 + 4.0);
  lawn *= 1.0 + (b1 - 0.5) * mix(1.15, 1.4, rough) + tuftFine * (tuft - 0.5) * 0.32 + patchFine * (ggNoise(xz * 1.9 + 8.0) - 0.5) * 0.2;
  lawn = mix(lawn, lawn * vec3(1.3, 1.12, 0.7), bladeFine * smoothstep(0.6, 0.85, b1) * mix(0.3, 0.6, rough));
  // San Francisco's lawns are olive, not green: 130 136 80 in sun on JFK Drive, 128 123 79 where they are dry
  lawn = lawnOlive(lawn, 0.6 * patchy);
  // paths: weathered asphalt, then decomposed granite and dirt, crisp edges at any distance
  // a ragged path edge: grass creeping over the asphalt, crumbs of granite into the grass
  m.x += (ggNoise(xz * 3.7) - 0.5) * 0.12 * tuftFine + (b1 - 0.5) * 0.05 * bladeFine;
  m.y += (ggNoise(xz * 2.9 + 5.0) - 0.5) * 0.2 * tuftFine;
  float aaP = fwidth(m.x) * 0.8 + 0.01, aaS = fwidth(m.y) * 0.8 + 0.01;
  float onPaved = 1.0 - smoothstep(-aaP, aaP, m.x), onSoft = (1.0 - smoothstep(-aaS, aaS, m.y)) * (1.0 - onPaved);
  vec3 asph = texture2D(ggAsphalt, xz / 3.0).rgb;
  vec3 paved = mix(vec3(0.165, 0.16, 0.148), mix(vec3(0.168), asph * 1.5, 0.55), fine) * (0.9 + 0.2 * n2);
  paved = mix(paved, paved * vec3(0.78, 0.8, 0.74), (1.0 - smoothstep(-0.28, -0.02, m.x)) * 0.0 + smoothstep(-0.25, 0.0, m.x) * 0.55);
  // concrete walks and pale paving read lighter than asphalt in the aerial: take the photograph's tone
  // where it is grey (the formal walks of the Conservatory valley, the Concourse), asphalt elsewhere
  float grey = 1.0 - ggVegetation(aer), tone = clamp(ggLum(aer) / 0.15, 0.85, 2.2);
  paved *= mix(1.0, tone, 0.75 * grey * (1.0 - smoothstep(-0.6, -0.2, m.x)));
  paved = mix(paved, earth * 1.1, smoothstep(-0.12, 0.0, m.x) * 0.5 * n3);
  paved = mix(paved, paved * 0.72, under * 0.45);
  vec3 granite = mix(vec3(0.36, 0.27, 0.16), vec3(0.3, 0.21, 0.12), n2) * (1.0 + fine * (ggNoise(xz * 23.0) - 0.5) * 0.35);
  granite = mix(granite, granite * 0.8, smoothstep(-0.4, 0.0, m.y));
  vec3 c = mix(mix(lawn, granite, onSoft), paved, onPaved);
  return vec4(c, max(onPaved, onSoft));
}
`;

/**
 * A MeshStandardMaterial for park ground: `map` (a patch's aerial, its alpha the park footprint) or
 * none (verges and shoulders read only the overview). Bounds and textures are shared.
 */
export function createParkGroundMaterial(renderer, { map = null, alphaTest = 0.18, polygonOffsetFactor = -1, name = 'ggp-ground' } = {}) {
  const tex = groundTextures(renderer);
  const mat = new T.MeshStandardMaterial({ map, roughness: 1, alphaTest: map ? alphaTest : 0, polygonOffset: true, polygonOffsetFactor, polygonOffsetUnits: -1 });
  mat.name = name;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      ggMask: { value: tex.mask }, ggOverview: { value: tex.overview }, ggTurf: { value: tex.turf }, ggAsphalt: { value: tex.asphalt },
      ggFrame: { value: new T.Vector4(MASK.x0, MASK.z0, MASK.x1 - MASK.x0, MASK.z1 - MASK.z0) },
      lawnBladesMap: lawnBlades(renderer),
      ggNear: { value: new T.Vector2(...NEAR_LAWN) },
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 ggXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nggXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 ggXZ; uniform vec2 ggNear; float ggPathShare;
      ${GROUND_GLSL}
      ${LAWN_GLSL}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        // grass clumps catch the sun: a small slope from a tuft height field, fading with distance
        float f = 1.0 - smoothstep(0.015, 0.2, max(length(dFdx(ggXZ)), length(dFdy(ggXZ))));
        if (f > 0.0) {
          vec2 p = ggXZ * 5.3 + 4.0; float e = 0.07;
          float h0 = ggNoise(p), hx = ggNoise(p + vec2(e, 0.0)), hz = ggNoise(p + vec2(0.0, e));
          vec2 g = vec2(hx - h0, hz - h0) / e * 0.09 * f * (1.0 - ggPathShare);
          normal = normalize(normal + (viewMatrix * vec4(-g.x, 0.0, -g.y, 0.0)).xyz);
        }
      }`).replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec4 m = ggReadMask(ggXZ);
        vec3 low = texture2D(ggOverview, vec2(ggUV(ggXZ).x, 1.0 - ggUV(ggXZ).y)).rgb;
        ${map ? 'vec3 aerial = diffuseColor.rgb;' : 'vec3 aerial = low;'}
        float dist = length(vViewPosition);
        float near = 1.0 - smoothstep(ggNear.x, ggNear.y, dist);
        float fine = 1.0 - smoothstep(0.02, 0.6, max(length(dFdx(ggXZ)), length(dFdy(ggXZ))));
        // the drawn lawn everywhere in the park but the mapped hard and wet areas (water, courts, play areas, beds)
        float veg = 1.0 - m.w;
        vec4 lawn = ggLawn(ggXZ, low, m, fine, aerial);
        ggPathShare = lawn.a;
        vec3 far = ggGrade(aerial);
        far = mix(far, lawn.rgb, lawn.a * (1.0 - m.w));
        vec3 drawn = mix(far, lawn.rgb, max(veg, lawn.a * (1.0 - m.w)));
        diffuseColor.rgb = mix(far, drawn, near);
      }`);
  };
  mat.customProgramCacheKey = () => 'ggp-ground-v5' + (map ? '-map' : '-nomap');
  return mat;
}
