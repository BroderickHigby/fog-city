// The Golden Gate set: finishing the Golden Gate Bridge and Sutro Tower landmarks when they load.
//
// - Far tier: both GLBs carry a cheap `far_*` node beside their near nodes. A THREE.LOD inside the
//   model swaps the near nodes for it past the distance the GLB names (extras `farTierM`):
//   3,200 m for the bridge, 1,600 m for the tower. Beacons, roadway lamps and base records stay.
// - Bridge concrete: the anchorage housings and Art Deco pylons get board-formed concrete (1.22 m
//   lifts), mottling and rain streaks, warm in colour, in the shader (no texture, no UVs needed).
// - Sutro Tower: the planting of Mount Sutro, the tower's hill and Twin Peaks (sutro-forest.json,
//   baked by make-sutro-forest.mjs; grown by planting.js): blue gum, cypress and pine, yard trees
//   and coyote brush, in 250 m cells of three tiers. It stands in the world by itself, because some
//   starts need it before the tower (hill-forest.mjs). The ground under them is ground.js, hooked
//   into city/ground-cover.js.
//
// city.js calls finishGoldenGateSet(model, forest) once per landmark model, after correctMarineDriveLandmark.
import * as THREE from 'three';
import { createPlanting } from './planting.js';
import { createHillForest } from './hill-forest.mjs';

const NEAR_NODES = {
  'landmark:golden-gate-bridge': ['towers', 'deck', 'cables', 'anchorages', 'roadway_standards'],
  'landmark:sutro-tower': ['tower'],
};
const stats = { far: {}, concrete: 0, forest: null };

/** Swap the near nodes of `model` for its far_* node past the GLB's farTierM. */
export function addFarTier(model, nearNames) {
  let holder = null;
  model.traverse((o) => { if (!holder && o.userData?.farTierM && o.children.some((c) => c.name.startsWith('far_'))) holder = o; });
  if (!holder) return null;
  const near = new THREE.Group(), far = new THREE.Group();
  near.name = 'near tier'; far.name = 'far tier';
  for (const child of [...holder.children]) {
    if (child.name.startsWith('far_')) far.add(child);
    else if (nearNames.includes(child.name)) near.add(child);
  }
  const lod = new THREE.LOD();
  lod.name = 'golden-gate-set tiers';
  lod.addLevel(near, 0);
  lod.addLevel(far, holder.userData.farTierM, 0.05);
  holder.add(lod);
  return { distance: holder.userData.farTierM, near: near.children.length, far: far.children.length };
}

const CONCRETE = new THREE.Color('#c4baa7');
/** Board-formed concrete on the bridge's anchorages and pylons. */
export function finishBridgeConcrete(material) {
  if (!material?.isMeshStandardMaterial || material.userData.ggConcrete) return false;
  material.color.copy(CONCRETE);
  material.roughness = 0.88;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.vertexShader = 'varying vec3 vCcPos;\nvarying vec3 vCcNrm;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vCcPos = position;\n vCcNrm = objectNormal;');
    shader.fragmentShader = `varying vec3 vCcPos;
varying vec3 vCcNrm;
float ccHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float ccNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ccHash(i), ccHash(i + vec3(1,0,0)), f.x), mix(ccHash(i + vec3(0,1,0)), ccHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(ccHash(i + vec3(0,0,1)), ccHash(i + vec3(1,0,1)), f.x), mix(ccHash(i + vec3(0,1,1)), ccHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 n = normalize(vCcNrm), p = vCcPos;
        float side = 1.0 - abs(n.y);
        // board-form lifts every 1.22 m and the tie-hole rows between them, gone before they shimmer
        float fw = max(fwidth(p.y), 1e-3), keep = clamp(1.0 - fw / .35, 0.0, 1.0);
        float lift = 1.0 - smoothstep(.015, .05 + fw, abs(fract(p.y / 1.22) - .5) - .47);
        float mott = ccNoise(p * .21) * .6 + ccNoise(p * .9) * .4;
        float across = abs(n.x) > abs(n.z) ? p.z : p.x;
        float streak = smoothstep(.55, .85, ccNoise(vec3(across * .9, p.y * .015, 3.1))) * side;
        float k = .9 + (mott - .5) * .22 - .1 * lift * keep * side - .16 * streak;
        // salt and damp at the foot, a paler weathered top
        k *= mix(.8, 1.0, smoothstep(2.0, 18.0, p.y));
        diffuseColor.rgb *= k * mix(vec3(1.0), vec3(1.03, 1.0, .95), mott);
      }`);
  };
  material.customProgramCacheKey = () => (key ? key() : '') + '-gg-concrete-v1';
  material.userData.ggConcrete = true;
  material.needsUpdate = true;
  return true;
}

/** The planting of Mount Sutro, the tower's hill and Twin Peaks (planting.js): cells of merged trees in three tiers. */
export function createSutroForest(data) {
  const group = createPlanting(data);
  stats.forest = group.userData.stats;
  return group;
}
/** That forest in the world (`parent`: a group in the world's own frame). It comes with its tower, or before it at a start among its trees: hill-forest.mjs. */
export const hillForest = (parent) => createHillForest({ parent, plant: createSutroForest });
// The bridge's air dressing (gg-air, with the Presidio canopy) loads with the bridge, not with the start's script (load-time
// T2, 2026-12-14): it arrives after the first frame at the usual starts, as a far landmark.
const loadAir = () => import('../gg-air/index.js');

/** Finish a landmark model as it loads. `forest`: what stands round Sutro Tower (hillForest). Returns what it changed, or null for other landmarks. */
export function finishGoldenGateSet(model, forest = null) {
  const names = NEAR_NODES[model?.name];
  if (!names) return null;
  const out = { far: addFarTier(model, names), concrete: 0, forest: false, ready: Promise.resolve() };
  if (model.name === 'landmark:golden-gate-bridge') {
    // gg-air: roadway lanes and traffic, the Presidio bluff canopy (out.air once loaded; out.ready resolves then)
    out.ready = loadAir().then(({ finishBridgeAir }) => { out.air = finishBridgeAir(model); })
      .catch((error) => console.warn('[golden-gate-set] bridge air', error));
    model.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (/^concrete/.test(m?.name ?? '') && finishBridgeConcrete(m)) out.concrete++;
    });
  }
  // (the forest stands in the world by itself, once, whoever asks for it first)
  if (model.name === 'landmark:sutro-tower' && forest) out.ready = forest.bring().then(() => { out.forest = true; });
  stats.far[model.name] = out.far;
  stats.concrete += out.concrete;
  return out;
}

export function goldenGateSetStats() { return JSON.parse(JSON.stringify(stats)); }
