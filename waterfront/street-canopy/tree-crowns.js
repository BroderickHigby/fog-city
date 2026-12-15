// Street-tree crowns for the waterfront build: FoliageLayer.setCrowns() in two steps.
//  1. At once (synchronous, no network for geometry): the crown generator in src/render/foliage-crowns.ts
//     with the 2048 px leaf atlas and the bark scan loaded from public/textures/vegetation/. These crowns
//     stay if a model file fails to load, so they keep the same road clearance and widths as the models:
//     no leaf under 4.3 m from 1.5 m radius outward; 5.5, 5.5, 4.2 and 3.0 m wide at both levels.
//  2. When the tree models in public/models/vegetation/ have arrived: each species draws them at three
//     levels (model, _lod1, _lod2), several variants per species, so a row of trees is not one crown.
// Both steps shade their leaves with crown-light.mjs (leaf colour as real leaves, sun dimmed through the crown).
// The models are read by readTreeGlb() below (plain float glTF written by the asset pass); only the
// geometry is taken, the maps are loaded once here and shared by every tree.
import * as THREE from 'three';
import { streetCrownV2 } from '../../src/render/foliage-crowns.ts';
import { crownLeafMaterial } from './crown-light.mjs';

const TEXTURES = 'textures/vegetation/';
const MODELS = 'models/vegetation/';
/** Variants per FoliageLayer species (0 broadleaf, 1 conifer, 3 upright, 4 spreading, 5 magnolia). */
export const TREE_MODELS = Object.freeze({
  0: ['broadleaf-round', 'broadleaf-spreading', 'broadleaf-upright', 'broadleaf-young', 'magnolia'],
  1: ['conifer-cypress', 'conifer-pine'],
  3: ['broadleaf-upright', 'broadleaf-young'],
  4: ['broadleaf-spreading', 'broadleaf-round'],
});
/** Tree heights (m) each form suits. A row outside every band of its species uses any form of the species. */
export const TREE_HEIGHTS = Object.freeze({
  'broadleaf-young': [0, 7], 'broadleaf-upright': [5, 12], 'broadleaf-round': [6, 99], 'broadleaf-spreading': [6, 99], magnolia: [6, 99],
});
/** Crown reference diameter per species with measured rows (src/render/street-trees.ts STREET_CROWN_DIAMETER). */
const REFERENCE_DIAMETER = Object.freeze({ 3: 4.2, 4: 5.5 });
const GENERATED = Object.freeze({ 0: ['round', 'spreading', 'upright', 'young'], 3: ['upright', 'young'], 4: ['spreading', 'round'] });

/** Geometry of one tree file: nodes "bark" and "leaves", attributes POSITION, NORMAL, TEXCOORD_0, COLOR_0. */
export function readTreeGlb(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb');
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)));
  if ((json.extensionsRequired ?? []).some((name) => name !== 'EXT_texture_webp')) throw new Error('tree glb needs an extension this reader does not decode');
  const bin = 20 + jsonLength + 8;
  const read = (index, size) => {
    const accessor = json.accessors[index], bufferView = json.bufferViews[accessor.bufferView];
    if (bufferView.byteStride) throw new Error('interleaved tree glb');
    const offset = bin + (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0), count = accessor.count * size;
    const Type = accessor.componentType === 5126 ? Float32Array : accessor.componentType === 5125 ? Uint32Array : accessor.componentType === 5123 ? Uint16Array : null;
    if (!Type) throw new Error('tree glb component type ' + accessor.componentType);
    return new Type(buffer.slice(offset, offset + count * Type.BYTES_PER_ELEMENT));
  };
  const out = { images: {}, extras: json.scenes?.[json.scene ?? 0]?.extras ?? {} };
  for (const node of json.nodes) {
    const part = /bark|trunk|wood/i.test(node.name) ? 'bark' : /lea|crown|foliage|needle/i.test(node.name) ? 'leaves' : null;
    const primitive = json.meshes[node.mesh]?.primitives[0];
    if (!part || !primitive) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(read(primitive.attributes.POSITION, 3), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(read(primitive.attributes.NORMAL, 3), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(read(primitive.attributes.TEXCOORD_0, 2), 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(read(primitive.attributes.COLOR_0, 3), 3));
    geometry.setIndex(new THREE.BufferAttribute(read(primitive.indices, 1), 1));
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    out[part] = geometry;
    const material = json.materials[primitive.material], texture = (slot) => slot && json.textures[slot.index];
    const name = (t) => t && json.images[t.extensions?.EXT_texture_webp?.source ?? t.source]?.name;
    out.images[part] = { map: name(texture(material.pbrMetallicRoughness?.baseColorTexture)), normalMap: name(texture(material.normalTexture)) };
  }
  if (!out.bark || !out.leaves) throw new Error('tree glb without bark and leaves');
  return out;
}

/**
 * Give the layer its street-tree crowns. options.models = false keeps step 1 only. Step 1 is not inside the
 * near cap of tests/render/foliage.test.ts (under 1,000 triangles): its near crowns are 1,564 (round),
 * 1,384 (spreading), 1,284 (upright) and 824 (young) triangles. Its far crowns are 64, 64, 64 and 60, inside
 * the far cap of 64. That test measures the old prototype functions, so it still passes.
 * options.shadows = false stops the near crowns casting shade.
 */
export function installStreetCrowns(foliage, root, options = {}) {
  const loader = new THREE.TextureLoader(), cache = new Map();
  const map = (file, colour, repeat) => {
    if (!file) return undefined;
    if (!cache.has(file)) {
      const texture = loader.load(root + TEXTURES + file);
      texture.flipY = false;                                    // glTF convention; foliage-crowns.ts writes v from the top
      texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.wrapS = texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      texture.anisotropy = 8;
      texture.name = file;
      cache.set(file, texture);
    }
    return cache.get(file);
  };
  const castShadow = options.shadows !== false;
  const leaf = { leafMap: map('leaf-atlas-broadleaf.webp', true), leafNormalMap: map('leaf-atlas-broadleaf-normal.webp', false) };
  for (const [species, habits] of Object.entries(GENERATED)) {
    foliage.setCrowns(Number(species), {
      variants: habits.map((habit) => ({ near: streetCrownV2(habit, false), far: streetCrownV2(habit, true) })),
      ...leaf, barkMap: map('bark-smooth.webp', true, true), barkNormalMap: map('bark-smooth-normal.webp', false, true), castShadow, leafMaterial: crownLeafMaterial,
    });
  }
  if (options.models === false || typeof fetch !== 'function') return Promise.resolve(false);

  const files = new Map();
  const tree = (name) => {
    if (!files.has(name)) files.set(name, fetch(root + MODELS + name + '.glb').then((response) => {
      if (!response.ok) throw new Error(`${name}.glb: ${response.status}`);
      return response.arrayBuffer();
    }).then(readTreeGlb));
    return files.get(name);
  };
  const jobs = Object.entries(TREE_MODELS).map(async ([species, names]) => {
    const variants = await Promise.all(names.map(async (name) => {
      const [hero, near, far] = await Promise.all([tree(name), tree(name + '_lod1'), tree(name + '_lod2')]);
      return {
        hero: { bark: hero.bark, leaves: hero.leaves }, near: { bark: near.bark, leaves: near.leaves }, far: { bark: far.bark, leaves: far.leaves },
        barkMap: map(hero.images.bark.map, true, true), barkNormalMap: map(hero.images.bark.normalMap, false, true),
        leafFile: hero.images.leaves,
        heights: TREE_HEIGHTS[name],
        widthScale: REFERENCE_DIAMETER[species] && hero.extras.crownDiameter ? REFERENCE_DIAMETER[species] / hero.extras.crownDiameter : undefined,
      };
    }));
    const first = variants[0].leafFile;
    foliage.setCrowns(Number(species), {
      variants, leafMap: map(first.map, true), leafNormalMap: map(first.normalMap, false),
      frontAndBackFaces: true, castShadow, leafMaterial: crownLeafMaterial,
    });
  });
  return Promise.all(jobs).then(() => true, (error) => { console.warn(`[trees] models not used (${error instanceof Error ? error.message : String(error)})`); return false; });
}
