// Detailed harbor craft from GLB (waterfront/assets/harbor/): a 10 m sloop and an 11 m flybridge
// cruiser, each in two levels of detail, plus a 4.2 m rigid inflatable. Each GLB is in the same
// frame and reference size as the code-built boats in models.js (metres, waterline y = 0, bow
// toward -z, REF length and beam), so the harbor's instance matrices and shader motion apply as is.
//
//   import { loadHarborCraft } from './harbor/craft.js';
//   const craft = await loadHarborCraft();              // before createHarbor
//   const harbor = createHarbor(scene, { world, ground, roads, craft });
//
// Each boat is one geometry (position, normal, uv, color = 1, aPart) and one shared atlas:
// baseColor (sRGB) and ORM (R ambient occlusion, G roughness, B metalness), both on uv 0.
// aPart comes from the glTF material name: harbor-hull 1 (hull colour), harbor-canvas 2 (canvas
// colour), harbor-flybridge* 3 (hidden on boats without a flybridge), harbor-flybridge-canvas 4
// (canvas colour and hidden without a flybridge), anything else 0.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FILES = {
  sail: { lod0: 'harbor_sloop_33.glb', lod1: 'harbor_sloop_33_lod1.glb' },
  motor: { lod0: 'harbor_cruiser_36.glb', lod1: 'harbor_cruiser_36_lod1.glb' },
  tender: { lod0: 'harbor_rib_14.glb', lod1: 'harbor_rib_14_lod1.glb' },
};
const KEEP = new Set(['position', 'normal', 'uv', 'color', 'aPart']);

/** aPart for a glTF material name. */
export function craftPart(name = '') {
  if (name.startsWith('harbor-flybridge-canvas')) return 4;
  if (name.startsWith('harbor-flybridge')) return 3;
  if (name.startsWith('harbor-canvas')) return 2;
  if (name.startsWith('harbor-hull')) return 1;
  return 0;
}

/** One GLB as { geometry, maps: { map, orm } }. */
export async function loadCraft(url, loader = new GLTFLoader()) {
  const gltf = await loader.loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  let maps = null;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const n = g.attributes.position.count;
    g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    g.setAttribute('aPart', new T.Float32BufferAttribute(new Float32Array(n).fill(craftPart(o.material?.name)), 1));
    for (const k of Object.keys(g.attributes)) if (!KEEP.has(k)) g.deleteAttribute(k);
    parts.push(g.index ? g : g.setIndex([...Array(n).keys()]));
    if (!maps && o.material?.map) maps = { map: o.material.map, orm: o.material.aoMap || o.material.roughnessMap || null };
  });
  const geometry = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, maps };
}

/** All craft: { sail: {lod0, lod1}, motor: {lod0, lod1}, tender: {lod0, lod1} }. */
export async function loadHarborCraft(base = new URL('../assets/harbor/', import.meta.url).href, loader = new GLTFLoader()) {
  const out = {};
  await Promise.all(Object.entries(FILES).flatMap(([kind, lods]) => Object.entries(lods).map(async ([lod, file]) => {
    (out[kind] ??= {})[lod] = await loadCraft(base + file, loader);
  })));
  return out;
}
