import * as T from 'three';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { waitForSurfaceMaps } from '../air-perf/texture-gate.js';
import { BEAM_KEY, softBeam } from '../night-lights/beam-response.mjs';

// Worn road paint: lane stripes (markings.js), crosswalk bars and stop bars (fc:road-paint via
// city.js paintForCell) and the Third Street red transit lane (soma-streets/transit-lane.js).
//
// One 1.0 m paint-film tile is sampled at world XZ, so the wear keeps its size on every street.
// Its alpha is durability (rank-equalised 0..1): paint stays where alpha > wear. One tile
// therefore gives fresh lines, worn bars and nearly gone stripes from a per-material uniform plus
// a slow world noise. The mesh `uv` carries metres to the paint's own edges, which the shader
// erodes into a ragged edge. Until the textures arrive (and in node specs) the paint draws plain.
export const PAINT_FILM_M = 1.0;
export const BUS_LANE_M = 3.37;
const FILES = [
  ['film', 'road-paint_albedo.webp', T.SRGBColorSpace],
  ['normal', 'road-paint_normal.webp', T.NoColorSpace],
  ['orm', 'road-paint_orm.webp', T.NoColorSpace],
  ['busLane', 'bus-lane_albedo.webp', T.SRGBColorSpace],
];
let shared = null;

/**
 * Load the four paint maps into new uniforms ({value}). `ready.value` turns 1 only when all four have
 * loaded and can be sampled. The maps live in the shader's own uniforms, so no mesh slot asks the texture
 * gate (air-perf/texture-gate.js) for them: a loaded map can still be held there, not yet on the GPU, and a
 * held map samples black. `ready` used to turn 1 on load alone, and a cold start could draw crosswalks
 * black until the gate let the film through. A missing file or a lost picture leaves the paint plain.
 */
export function loadRoadPaintTextures() {
  const maps = { film: { value: null }, normal: { value: null }, orm: { value: null }, busLane: { value: null }, ready: { value: 0 } };
  if (typeof document === 'undefined') return maps;
  const loader = new T.TextureLoader();
  const loaded = [];
  for (const [key, file, colorSpace] of FILES) {
    loader.load(`${CITY_ASSET_ROOT}textures/surfaces/${file}`, async (texture) => {
      texture.colorSpace = colorSpace;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.anisotropy = 8;
      maps[key].value = texture;
      if (loaded.push(texture) < FILES.length) return;
      let drawable = false;
      try { drawable = await waitForSurfaceMaps(loaded); } catch { /* plain paint */ }
      if (drawable) maps.ready.value = 1;
      else console.warn('[road-paint] paint film not drawable; paint stays plain');
    }, undefined, () => console.warn(`[road-paint] ${file} did not load; paint stays plain`));
  }
  return maps;
}

/** The shared texture uniforms ({value}), loaded once. */
export function roadPaintTextures() {
  return shared ??= loadRoadPaintTextures();
}

const NOISE = `
float paintHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float paintNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(paintHash(i), paintHash(i + vec2(1, 0)), f.x), mix(paintHash(i + vec2(0, 1)), paintHash(i + vec2(1, 1)), f.x), f.y);
}`;

/**
 * Patch a paint material (lit MeshStandardMaterial with `uv` = metres to the paint edges).
 * centred: true when `uv` is (across, along) from the quad centre and a `paintHalf` attribute
 * holds the half sizes (markings.js stripes); false when `uv` already is the distance to the
 * nearest side and end (street-markings.ts quads, split at their mid lines).
 * wear: fraction of paint gone on average; spread: how much the world noise moves it.
 */
export function wearPaint(material, { centred = false, wear = 0.3, spread = 0.3, normal = 0.55, chain = null, key = '' } = {}) {
  const t = roadPaintTextures();
  const previous = chain ?? (() => {});
  const baseKey = key || material.customProgramCacheKey();
  material.defines = { ...(material.defines ?? {}), PAINT_FILM_M: PAINT_FILM_M.toFixed(3), ...(centred ? { PAINT_CENTRED: '' } : {}) };
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    Object.assign(shader.uniforms, {
      paintFilm: t.film, paintNormal: t.normal, paintOrm: t.orm, paintReady: t.ready,
      paintWear: { value: wear }, paintSpread: { value: spread }, paintNormalK: { value: normal },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vPaintWorld;
varying vec2 vPaintEdge;
#ifdef PAINT_CENTRED
attribute vec2 paintHalf;
varying vec2 vPaintHalf;
#endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vPaintWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
vPaintEdge = uv;
#ifdef PAINT_CENTRED
vPaintHalf = paintHalf;
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D paintFilm, paintNormal, paintOrm;
uniform float paintReady, paintWear, paintSpread, paintNormalK;
varying vec3 vPaintWorld;
varying vec2 vPaintEdge;
#ifdef PAINT_CENTRED
varying vec2 vPaintHalf;
#endif
${NOISE}`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
vec2 paintUv = vPaintWorld.xz / PAINT_FILM_M;
vec4 paintTex = texture2D(paintFilm, paintUv);
vec3 paintOrmTex = texture2D(paintOrm, paintUv).rgb;
// Slow world variation: a bar in a wheel path wears more than its neighbour.
float paintVar = .65 * paintNoise(vPaintWorld.xz / 2.3) + .35 * paintNoise(vPaintWorld.xz / 9.1 + 7.);
float paintWorn = clamp(paintWear + (paintVar - .5) * 2. * paintSpread, .02, .93);
#ifdef PAINT_CENTRED
vec2 paintEdgeM = vPaintHalf - abs(vPaintEdge);
#else
vec2 paintEdgeM = vPaintEdge;
#endif
float paintEdgeD = min(paintEdgeM.x, paintEdgeM.y);
float paintBite = .004 + (1. - paintTex.a) * .03;
float paintEaa = max(fwidth(paintEdgeD), 1e-4);
float paintAaa = max(fwidth(paintTex.a), .03);
float paintKeep = smoothstep(paintWorn - paintAaa, paintWorn + paintAaa, paintTex.a);
// Far away the mips average the durability; fade to the expected cover instead.
// Chips stay readable to about 15 m from a driver's eye; past that the cover fades to its mean.
float paintFar = smoothstep(.004, .03, length(fwidth(paintUv)));
paintKeep = mix(paintKeep, 1.05 - paintWorn, paintFar);
float paintCover = smoothstep(paintBite - paintEaa, paintBite + paintEaa, paintEdgeD) * paintKeep;
diffuseColor.a *= mix(1., paintCover, paintReady);
diffuseColor.rgb *= mix(vec3(1.), paintTex.rgb, paintReady);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, paintOrmTex.g, paintReady);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec3 paintN = texture2D(paintNormal, paintUv).xyz * 2. - 1.;
normal = normalize(normal + paintReady * paintNormalK * (mat3(viewMatrix) * vec3(paintN.x, 0., paintN.y)));`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= mix(1., paintOrmTex.r, paintReady);`);
    softBeam(shader); // paint takes a head beam as the asphalt under it does (night-lights/beam-response.mjs)
  };
  material.customProgramCacheKey = () => `${baseKey}|worn-paint-${centred ? 'stripe' : 'quad'}${BEAM_KEY}`;
  material.needsUpdate = true;
  return material;
}

const worn = new WeakMap();
/** A worn copy of a junction paint material (fc:road-paint or a site finish built on it). Cached. */
export function wornJunctionPaint(material) {
  if (!material || worn.has(material)) return worn.get(material) ?? material;
  const copy = material.clone();
  copy.name = material.name;
  copy.transparent = true;
  copy.depthWrite = false;
  wearPaint(copy, { wear: 0.26, spread: 0.24, chain: material.onBeforeCompile, key: material.customProgramCacheKey() });
  worn.set(material, copy);
  return copy;
}
