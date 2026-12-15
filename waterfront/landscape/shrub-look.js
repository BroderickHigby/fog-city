// How the shrub kit's leaf cards take the light (shrub-kit.js): the shared leaf look of the park and street
// trees (src/render/leaf-look.ts), bent crown normals, and a per-plant colour.
//
// What it fixes: each shrub is a heap of double-sided cards with random normals and the atlas's glossy
// roughness (0.62), so a hedge or a bed read as speckled grey-green paper in low sun, every card lit or
// dark on its own, and every plant the same green. Now:
//  - one volume per plant: each card's normal turns toward the plant's own rounded shape (a hedge only
//    across its section, so a row of 1 m modules shades as one hedge), lit on the sun side, in shade on
//    the other, with the darker core and underside the atlas already bakes into the vertex colour;
//  - light through the leaves when the sun is behind the plant and wrapped light on its shade side, and
//    only a fifth of the sky sheen, as on the trees;
//  - a per-plant colour: a hue that drifts over a few metres (one bed fed, watered and lit alike, the next
//    a little yellower or bluer) and a small brightness step per plant, read from the instance's own
//    position in the vertex shader (no attribute, no uniform, no new program).
// No new draws, textures or uniforms; one program per material as before (the cache key changes).
import { bendLeafNormals, leafLook } from '../../src/render/leaf-look.ts';

/** The leaf look for every shrub material (leaf atlas and impostors): denser than a tree crown, so less light through. */
export const SHRUB_LEAF_LOOK = Object.freeze({ through: 0.6, wrap: 0.45, specular: 0.22, volume: true });

/**
 * Crown bend per kind: `amount` of the rounded normal, extra `occlusion` of the core and `underside`
 * (the atlas's vertex colour already darkens the inside, so these stay small). `row`: bend across the
 * section only (a hedge is planted as a row of modules along its local x).
 */
export const SHRUB_BEND = Object.freeze({
  'shrub-evergreen': { amount: 0.7, occlusion: 0.12, underside: 0.12 },
  'shrub-flowering': { amount: 0.7, occlusion: 0.12, underside: 0.12 },
  'shrub-flax': { amount: 0.5, occlusion: 0.08, underside: 0.1 },
  'shrub-agave': { amount: 0.4, occlusion: 0.05, underside: 0.1 },
  'hedge-boxwood-1m': { amount: 0.6, occlusion: 0.08, underside: 0.12, row: true },
  'groundcover-ivy': { amount: 0.25, occlusion: 0, underside: 0 },
});

/** Hue drift scale (m) and the two ends of the per-plant colour (linear multipliers of the albedo). */
export const SHRUB_TINT = Object.freeze({ cell: 7, cool: [0.92, 1.0, 1.05], warm: [1.08, 1.02, 0.82], value: [0.9, 0.16] });

const f = (v) => v.toFixed(3);
const v3 = (a) => `vec3(${a.map(f).join(', ')})`;

/** Vertex GLSL: the hash (global scope) and the tint applied after <color_vertex>. */
export const SHRUB_TINT_PARS = /* glsl */ `
float shrubHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`;
export const SHRUB_TINT_GLSL = /* glsl */ `
#if defined( USE_INSTANCING ) && ( defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) )
{
  vec2 shrubP = instanceMatrix[3].xz;
  vec2 shrubC = shrubP / ${f(SHRUB_TINT.cell)}, shrubI = floor(shrubC), shrubF = fract(shrubC);
  shrubF = shrubF * shrubF * (3.0 - 2.0 * shrubF);
  float shrubN = mix(mix(shrubHash(shrubI), shrubHash(shrubI + vec2(1.0, 0.0)), shrubF.x),
    mix(shrubHash(shrubI + vec2(0.0, 1.0)), shrubHash(shrubI + vec2(1.0, 1.0)), shrubF.x), shrubF.y);
  float shrubV = shrubHash(floor(shrubP * 4.0) + 17.0);
  vColor.rgb *= mix(${v3(SHRUB_TINT.cool)}, ${v3(SHRUB_TINT.warm)}, shrubN) * (${f(SHRUB_TINT.value[0])} + ${f(SHRUB_TINT.value[1])} * shrubV);
}
#endif`;

const fract = (x) => x - Math.floor(x);
/** The GLSL hash in JS (for the specs). */
export function shrubHash(x, z) {
  let a = fract(x * 0.1031), b = fract(z * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
/** The per-plant multiplier at a plant's base (x, z), as the vertex shader makes it: [r, g, b]. */
export function shrubTint(x, z) {
  const cx = x / SHRUB_TINT.cell, cz = z / SHRUB_TINT.cell, ix = Math.floor(cx), iz = Math.floor(cz);
  const s = (t) => t * t * (3 - 2 * t), fx = s(cx - ix), fz = s(cz - iz), mix = (a, b, t) => a + (b - a) * t;
  const n = mix(mix(shrubHash(ix, iz), shrubHash(ix + 1, iz), fx), mix(shrubHash(ix, iz + 1), shrubHash(ix + 1, iz + 1), fx), fz);
  const v = SHRUB_TINT.value[0] + SHRUB_TINT.value[1] * shrubHash(Math.floor(x * 4) + 17, Math.floor(z * 4) + 17);
  return SHRUB_TINT.cool.map((c, k) => mix(c, SHRUB_TINT.warm[k], n) * v);
}

/** Give a shrub material its look once (it is shared by many files and meshes). Returns the material. */
export function dressShrubMaterial(material) {
  if (material.userData.shrubLook) return material;
  material.userData.shrubLook = true;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>' + SHRUB_TINT_PARS)
      .replace('#include <color_vertex>', '#include <color_vertex>' + SHRUB_TINT_GLSL);
  };
  material.customProgramCacheKey = () => 'shrub-tint-v1';
  return leafLook(material, SHRUB_LEAF_LOOK);
}

/** Bend one kind's geometry toward its plant shape (idempotent per geometry). */
export function bendShrub(geometry, kind) {
  const o = SHRUB_BEND[kind];
  if (!o || geometry.userData.fcLeafBent) return geometry;
  if (!o.row) return bendLeafNormals(geometry, o);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox, centre = box.getCenter(box.min.clone()), size = box.getSize(box.max.clone());
  centre.y += size.y * 0.04;
  // a hedge row: no bend along the row (radius far larger than a module), rounded across its section
  return bendLeafNormals(geometry, { ...o, centre, radii: size.multiplyScalar(0.5).setX(40) });
}
