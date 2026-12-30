// Street-tree crowns for the waterfront build: FoliageLayer.setCrowns() in two steps.
//  1. At once (synchronous, no network for geometry): the crown generator in src/render/foliage-crowns.ts
//     with the 2048 px leaf atlas and the bark scan loaded from public/textures/vegetation/. These crowns
//     stay if a model file fails to load, so they keep the same road clearance and widths as the models:
//     no leaf under 4.3 m from 1.5 m radius outward; 5.5, 5.5, 4.2 and 3.0 m wide at both levels.
//  2. When the tree models in public/models/vegetation/ have arrived: each species draws them at three
//     levels (model, _lod1, _lod2), several variants per species, so a row of trees is not one crown.
//     The two light levels come first, the full models (three quarters of the bytes) join them.
//  3. options.cards: pictures of the full models (landscape/tree-cards.js), one per model file, made before by
//     bake-pictures.mjs and about 0.5 MB in all. They stand for every tree from the first frame, so step 1 shows only
//     if the pictures or the models fail. When a model has arrived it fades in outward from the eye, and beyond
//     110 m the picture stays (src/render/tree-fade.ts). false (phones): no pictures, the lightest model far away.
// The models are read by readTreeGlb() below (plain float glTF written by the asset pass); only the
// geometry is taken, the maps are loaded once here and shared by every tree.
import * as THREE from 'three';
import { streetCrownV2 } from '../../src/render/foliage-crowns.ts';
import { FOLIAGE_HERO_M, FOLIAGE_LEVEL_HOLD_M, createFoliagePrototype } from '../../src/render/foliage.ts';
import { usedAt } from '../load-time/used-at.mjs';
import { treeCardFromFiles, usesCard } from '../landscape/tree-cards.js';
import PICTURES from './pictures.json' with { type: 'json' };

const TEXTURES = 'textures/vegetation/';
const MODELS = 'models/vegetation/';
/** Variants per FoliageLayer species (0 broadleaf, 1 conifer, 3 upright, 4 spreading, 5 magnolia). */
export const TREE_MODELS = Object.freeze({
  0: ['broadleaf-round', 'broadleaf-spreading', 'broadleaf-upright', 'broadleaf-young', 'magnolia'],
  1: ['conifer-cypress', 'conifer-pine'],
  3: ['broadleaf-upright', 'broadleaf-young'],
  4: ['broadleaf-spreading', 'broadleaf-round'],
});
/** The pictures that the trees of a class wear, in color; the relief of each is in <name>-normal.webp. */
const WORN = Object.freeze({
  broadleaf: ['leaf-atlas-broadleaf', 'bark-smooth', 'bark-plane', 'bark-furrow', 'bark-lenticel'],
  conifer: ['leaf-atlas-conifer', 'bark-fibrous', 'bark-plated'],
});
/** Tree heights (m) each form suits. A row outside every band of its species uses any form of the species. */
export const TREE_HEIGHTS = Object.freeze({
  'broadleaf-young': [0, 7], 'broadleaf-upright': [5, 12], 'broadleaf-round': [6, 99], 'broadleaf-spreading': [6, 99], magnolia: [6, 99],
});
/** Crown reference diameter per species with measured rows (src/render/street-trees.ts STREET_CROWN_DIAMETER). */
const REFERENCE_DIAMETER = Object.freeze({ 3: 4.2, 4: 5.5 });
const GENERATED = Object.freeze({ 0: ['round', 'spreading', 'upright', 'young'], 3: ['upright', 'young'], 4: ['spreading', 'round'] });

/** Trees whose near model forks lower on a trunk half as thick: in the fade both show, so the near level keeps the full model's wood. */
const OWN_WOOD = new Set(['magnolia']);
/** Leaf color (a factor, linear): the leaf atlases are about half as light as street trees in photographs, and too green. */
const LEAF_COLOR = Object.freeze({ broadleaf: [1.75, 1.45, 1.6], magnolia: [2.4, 2.2, 2.3], conifer: [1.35, 1.25, 1.3] });
const leafColor = (name) => LEAF_COLOR[name.split('-')[0]];

/** The generated crown that stands in for a model that did not load. */
const STAND_IN = Object.freeze({ 'broadleaf-round': 'round', 'broadleaf-spreading': 'spreading', 'broadleaf-upright': 'upright', 'broadleaf-young': 'young', magnolia: 'round' });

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

/** Metres from a place to the nearest tree of each class of a street-trees.json table. */
export function nearestTrees({ classes, trees }, { x, z }) {
  const out = Object.fromEntries(classes.map((name) => [name, Infinity]));
  for (const [, tx, tz, kind] of trees) out[classes[kind]] = Math.min(out[classes[kind]], Math.hypot(tx - x, tz - z));
  return out;
}

/**
 * Give the layer its street-tree crowns. options.models = false keeps step 1 only. Step 1 is not inside the
 * near cap of tests/render/foliage.test.ts (under 1,000 triangles): its near crowns are 1,564 (round),
 * 1,384 (spreading), 1,284 (upright) and 824 (young) triangles. Its far crowns are 64, 64, 64 and 60, inside
 * the far cap of 64. That test measures the old prototype functions, so it still passes.
 * options.shadows = false stops the near crowns casting shade.
 * options.nearest: metres to the nearest tree of each class, { broadleaf, conifer }, or a promise of them (nearestTrees).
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
  const bark = () => ({ barkMap: map('bark-smooth.webp', true, true), barkNormalMap: map('bark-smooth-normal.webp', false, true) });
  const pictures = options.cards !== false && options.models !== false && typeof fetch === 'function';
  /** Step 1 for one species with pictures: the forms of the models, so a tree keeps its form when its model arrives. */
  const generated = (species, names, waiting) => foliage.setCrowns(Number(species), {
    variants: names.map((name) => ({ heights: TREE_HEIGHTS[name], ...Object.fromEntries(['near', 'far'].map((level) => [level,
      STAND_IN[name] ? streetCrownV2(STAND_IN[name], level === 'far') : createFoliagePrototype(1, level === 'far')])) })),
    ...(species === '1' ? {} : leaf), ...bark(), castShadow, waiting,
  });
  if (pictures) {
    for (const [species, names] of Object.entries(TREE_MODELS)) {
      generated(species, names, true);
      foliage.setCards(Number(species), names.map((name) => {
        const { box, crownDiameter } = PICTURES[name], picture = (kind) => map(`tree-pictures/${name}-${kind}.webp`, false);
        // (a material for each species: the radii of its fade are its own)
        const card = treeCardFromFiles(box, picture('color'), picture('normal'), { name: 'street ' + name, tone: 1, look: { through: 1, wrap: 0.5, sky: name.startsWith('conifer') ? 3.4 : 3 } });
        card.material.color.setRGB(...leafColor(name), 'srgb-linear');
        return { geometry: card.geometry, material: card.material, height: box.high, ready: card.ready, uses: usesCard,
          widthScale: REFERENCE_DIAMETER[species] && crownDiameter ? REFERENCE_DIAMETER[species] / crownDiameter : undefined };
      }), { soft: true });
    }
  } else for (const [species, habits] of Object.entries(GENERATED)) {
    foliage.setCrowns(Number(species), {
      variants: habits.map((habit) => ({ near: streetCrownV2(habit, false), far: streetCrownV2(habit, true) })),
      ...leaf, ...bark(), castShadow,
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
  // Where the nearest tree of a kind stands says when its files are needed (load-time/used-at.mjs).
  const ownWood = (name) => pictures && OWN_WOOD.has(name);
  const places = Promise.resolve(options.nearest).catch(() => null).then((metres) => {
    if (metres) for (const name of new Set(Object.values(TREE_MODELS).flat())) {
      const at = metres[name.startsWith('conifer') ? 'conifer' : 'broadleaf'] ?? Infinity, file = MODELS + name;
      usedAt([file + '_lod1.glb', file + '_lod2.glb'], at);
      usedAt([file + '.glb'], at, ownWood(name) ? {} : { reach: FOLIAGE_HERO_M + 2 * FOLIAGE_LEVEL_HOLD_M, light: true });
    }
    // A phone has no pictures of whole trees: its trees stand bare until these are in, so they come with the near street. (The photo waits
    // for the small copies of them, load-time/small-pictures.mjs, and for these only where the copies did not come.) The relief follows.
    if (metres && !pictures) for (const [kind, names] of Object.entries(WORN)) {
      usedAt(names.map((name) => `${TEXTURES}${name}.webp`), metres[kind] ?? Infinity);
      usedAt(names.map((name) => `${TEXTURES}${name}-normal.webp`), metres[kind] ?? Infinity, { light: true });
    }
  });
  const jobs = Object.entries(TREE_MODELS).map(async ([species, names]) => {
    await places;
    // The full models are the largest files and only the nearest trees show them: they are asked for with the others and
    // added when they are in.
    const full = Promise.all(names.map(tree));
    full.catch(() => {}); // (told below)
    const variants = await Promise.all(names.map(async (name) => {
      const [near, far, own] = await Promise.all([tree(name + '_lod1'), tree(name + '_lod2'), ownWood(name) ? tree(name) : null]);
      return {
        near: { bark: (own ?? near).bark, leaves: near.leaves }, far: { bark: far.bark, leaves: far.leaves },
        barkMap: map(near.images.bark.map, true, true), barkNormalMap: map(near.images.bark.normalMap, false, true),
        leafFile: near.images.leaves,
        heights: TREE_HEIGHTS[name], leafColor: leafColor(name),
        widthScale: REFERENCE_DIAMETER[species] && near.extras.crownDiameter ? REFERENCE_DIAMETER[species] / near.extras.crownDiameter : undefined,
      };
    }));
    const first = variants[0].leafFile;
    foliage.setCrowns(Number(species), {
      variants, leafMap: map(first.map, true), leafNormalMap: map(first.normalMap, false),
      frontAndBackFaces: true, castShadow, heroesLater: true,
    });
    // (without them the near models stay)
    await full.then((heroes) => foliage.addHeroes(Number(species), heroes.map(({ bark, leaves }) => ({ bark, leaves }))),
      (error) => console.warn(`[trees] full models not used (${error instanceof Error ? error.message : String(error)})`));
  }).map((job, i) => job.catch((error) => {
    // Without its models a species keeps the generated crowns, near and far.
    if (pictures) generated(...Object.entries(TREE_MODELS)[i], false);
    throw error;
  }));
  return Promise.all(jobs).then(() => true, (error) => { console.warn(`[trees] models not used (${error instanceof Error ? error.message : String(error)})`); return false; });
}
