// Palm models from GLB files (public/models/vegetation/palm-<species>-<variant>[_lod1|_lod2].glb):
// two species (Canary Island date palm "feather", Mexican fan palm "fan") x three crown variants x
// three distance tiers. Render-only, browser-only: the pipeline and the Node tests keep the
// procedural palms in street-trees.ts, which stay the road-clearance envelope.
//
// Each file holds one palm at a reference height, put together from the parts the game instances:
//   node `crown`       crown mesh, local origin = the crown joint (top of the trunk)
//   node `trunk_base`  the root flare and first `baseHeight` metres; local y 0 = ground
//   node `trunk_seg`   one stackable trunk segment, local y 0..segHeight, shaft radius 0.20 m
//   (`trunk_seg.001` ... are more copies of the same mesh, for viewing the file on its own)
// and scene extras `fcPalm` { segHeight, baseHeight, taper, shaftRadius, crownMaxY, crownSpan, ... }.
// Every part is one primitive with one material, so each pools as one instanced kind.

import type * as THREE from "three";
import { TREES_NEAR_M } from "./street-detail.ts";
import { expectPalmModels, setPalmModels, PALM_TIER_M, type PalmModel, type PalmModelSet, type PalmSpecies } from "./street-trees.ts";

export const PALM_VARIANTS = ["a", "b", "c"] as const;
const SUFFIX = ["", "_lod1", "_lod2"] as const;

interface Extras { segHeight: number; baseHeight: number; taper: number; crownMaxY: number; crownSpan: number; segYawSteps?: number; }

function meshOf(scene: THREE.Object3D, name: string): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  scene.traverse((o) => { if (!found && (o as THREE.Mesh).isMesh && (o.name === name || o.parent?.name === name)) found = o as THREE.Mesh; });
  return found;
}

/**
 * Atlas columns from this u onward hold the solid parts of a crown (pineapple, fruit and flower stalks, rachis,
 * petioles, leaf bases, boots, thatch); the leaf blades are left of it. Same layout in both species and in the
 * near and mid tiers (palm-feather-leaf.json, palm-fan-leaf.json: x >= 1792 of 2048).
 */
export const PALM_LEAF_U_MAX = 1792 / 2048;

/** The leaf's light and color: see addLeafShading. */
const PALM_LOOK = {
  /** Factor on the leaf picture: the blades, and the old fronds that hang below the crown. The far card is a dark picture of the crown. */
  blade: [3.6, 2.2, 3.6], old: [4.8, 2.6, 3.8], far: [8.4, 4.7, 9.5],
  /** The darkest a blade's painted shade may get, light through it, light round its edge, and sky light in the crown. */
  floor: 0.55, through: 1, wrap: 0.5, sky: 2.6,
};

/**
 * Shading for the alpha-tested crown material:
 * 1. Coverage. Thin leaflets average away in the mip chain, and alpha-to-coverage then draws them half clear,
 *    so a crown seen from the street turns into pale fuzz. Alpha is lifted by the mip level in use, so a frond
 *    keeps its outline with distance.
 * 2. Sky sheen. The default dielectric reflection (F0 0.04) of the sky on a rough leaf is as bright as the leaf
 *    itself and turns the crown milky grey-green. Leaf blades keep a quarter of it.
 * 3. Light. The painted shade of the inner fronds, the crown's own shadow and the shade side together made a crown in
 *    full sun nearly black (26 31 24 on screen; a photograph of the same row has 86 81 63). So the painted shade has a
 *    floor, a blade passes light (yellow-green) and takes some round its edge, and sky light reaches into the crown.
 * 4. Color. Olive on top, and brown-gold on the old fronds, which hang lower than the model has them.
 * Edits 2 to 4 apply to the leaf blades only (u < leafUMax): the pineapple and the stalks share this material
 * and must not glow. Pass leafUMax 1 for a far card, which is a picture of the whole crown.
 */
export function addLeafShading(m: THREE.Material, leafUMax = PALM_LEAF_U_MAX, look: "feather" | "fan" = "fan"): void {
  const prior = m.onBeforeCompile, far = leafUMax === 1, feather = look === "feather";
  const v3 = (c: readonly number[]): string => `vec3( ${c.map((v) => v.toFixed(3)).join(", ")} )`, L = PALM_LOOK;
  m.onBeforeCompile = (shader, renderer) => {
    prior?.call(m, shader, renderer);
    if (feather) shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying float vFcOld;").replace("#include <begin_vertex>", `#include <begin_vertex>
	{
		float fcReach = length( position.xz );
		vFcOld = smoothstep( 0.5, - 0.7, position.y );
		${far ? "" : "transformed.y -= 0.09 * vFcOld * fcReach * fcReach;"}
	}`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>" + (feather ? "\nvarying float vFcOld;" : "")).replace("#include <color_fragment>", `
	float fcLeaf = 1.0;
#ifdef USE_MAP
	fcLeaf = step( vMapUv.x, ${leafUMax.toFixed(5)} );
#endif
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	diffuseColor.rgb *= mix( vColor.rgb, max( vColor.rgb, vec3( ${L.floor.toFixed(3)} ) ), fcLeaf );
#endif
	${feather ? `diffuseColor.rgb *= mix( vec3( 1.0 ), ${far ? v3(L.far) : `mix( ${v3(L.blade)}, ${v3(L.old)}, vFcOld )`}, fcLeaf );
	diffuseColor.rgb = min( diffuseColor.rgb, vec3( 0.55 ) );` : ""}`).replace("#include <alphatest_fragment>", `
#ifdef USE_MAP
	{
		vec2 fcTexel = vMapUv * vec2( textureSize( map, 0 ) );
		float fcMip = clamp( 0.5 * log2( max( dot( dFdx( fcTexel ), dFdx( fcTexel ) ), dot( dFdy( fcTexel ), dFdy( fcTexel ) ) ) ), 0.0, 5.0 );
		diffuseColor.a = min( 1.0, diffuseColor.a * ( 1.0 + 0.35 * fcMip ) );
	}
#endif
#include <alphatest_fragment>`).replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
	reflectedLight.directSpecular *= mix( 1.0, 0.25, fcLeaf );
	reflectedLight.indirectSpecular *= mix( 1.0, 0.25, fcLeaf );
#if NUM_DIR_LIGHTS > 0
	for ( int fcI = 0; fcI < NUM_DIR_LIGHTS; fcI ++ ) {
		float fcNL = dot( normal, directionalLights[ fcI ].direction ), fcThrough = max( - fcNL, 0.0 );
		float fcWrap = max( pow2( 0.5 * fcNL + 0.5 ) - max( fcNL, 0.0 ), 0.0 );
		reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[ fcI ].color * fcLeaf * RECIPROCAL_PI * ( ${L.wrap.toFixed(3)} * fcWrap + ${L.through.toFixed(3)} * fcThrough * vec3( 1.15, 1.25, 0.55 ) );
	}
#endif
#if NUM_HEMI_LIGHTS > 0
	reflectedLight.indirectDiffuse += ${(0.3 * L.sky).toFixed(3)} * RECIPROCAL_PI * hemisphereLights[ 0 ].skyColor * diffuseColor.rgb * fcLeaf;
#endif`);
  };
  m.customProgramCacheKey = () => `fc-palm-leaf-shading-v2-${look}-${leafUMax.toFixed(5)}`;
}

const SPECIES = ["feather", "fan"] as const satisfies readonly PalmSpecies[];
/** Metres from where the game begins to the nearest palm of each species. */
export type NearestPalms = Record<PalmSpecies, number>;
/** Metres that the player drives until the next files are here: a palm that is so much farther away than a tier's limit gets that tier with the first files. */
const DRIVE_M = 100;
/** The tiers of a species that the first picture draws: none where a street places no palm of it yet. (Near palms draw the mid tier until the near one is here.) */
export const palmTiersSeen = (metres: number): number[] => (metres > TREES_NEAR_M ? [] : metres > PALM_TIER_M[1] + DRIVE_M ? [2] : [1, 2]);

/** The files of one tier of a species, as paths under the asset root: its three models and the pictures that these name. */
export function palmFiles(species: PalmSpecies, tier: number): string[] {
  const own = `vegetation/palm-${species}-`, pictures = tier === 2 ? ["far_albedo", "bark_albedo_lod1"] : ["bark", "leaf"].flatMap((part) => ["albedo", "normal", "orm"].map((kind) => `${part}_${kind}${SUFFIX[tier]}`));
  return [...PALM_VARIANTS.map((v) => `models/${own}${v}${SUFFIX[tier]}.glb`), ...pictures.map((name) => `textures/${own}${name}.webp`)];
}

let nearTier: Promise<PalmModelSet | null> = Promise.resolve(null);
/** Resolves when all files (the near tier has the heaviest) have arrived and are in use; for tools and tests. */
export function palmNearTierReady(): Promise<PalmModelSet | null> { return nearTier; }

/**
 * Load the palm files with `load` (a GLTFLoader.loadAsync, or the asset layer's equivalent): first the tiers that the
 * first picture draws (`nearest`; not known: the mid and far tiers of both species), and the promise resolves with them;
 * then the other mid and far tiers and the near tiers (see palmNearTierReady). They
 * share one material per species, tier and name (every variant of a tier uses the same
 * atlas; a file's own copy is disposed), and street-trees.ts gets
 * the set. Resolves to null, leaving the procedural palms, if one of the first files fails.
 */
export async function loadPalmModels(load: (url: string) => Promise<{ scene: THREE.Object3D }>, root = "/", nearest: NearestPalms = { feather: 0, fan: 0 }): Promise<PalmModelSet | null> {
  expectPalmModels();
  const materials = new Map<string, THREE.Material>();
  const geometries = new Map<string, THREE.BufferGeometry>();
  // Every file of a species and tier carries the same atlases under the same material names.
  const shared = (m: THREE.Material, key: string): THREE.Material => {
    const prior = materials.get(key);
    if (prior) {
      if (prior !== m) {
        // Free this file's own copy of the atlas before it reaches the GPU.
        for (const value of Object.values(m)) {
          const tex = value as THREE.Texture | null;
          if (tex && tex.isTexture) { (tex.image as { close?: () => void } | null)?.close?.(); tex.dispose(); }
        }
        m.dispose();
      }
      return prior;
    }
    // Alpha-tested leaf cards: alpha-to-coverage softens the cut edge where MSAA is on, as the
    // procedural crowns did. Opaque trunk materials are left as loaded.
    const leaf = m as THREE.MeshStandardMaterial;
    if (leaf.alphaTest > 0) {
      leaf.alphaToCoverage = true;
      addLeafShading(leaf, leaf.name.endsWith("-far") ? 1 : PALM_LEAF_U_MAX, key.startsWith("feather") ? "feather" : "fan");
      // Leaf cards are seen edge-on from the street; without this the atlas drops to a coarse mip along them.
      for (const tex of [leaf.map, leaf.normalMap]) if (tex) tex.anisotropy = 8;
    }
    materials.set(key, m);
    return m;
  };
  // One tier of one species: its three variants load together (they share one texture set; the files
  // name the same sibling WebP files, so the browser fetches each texture once).
  const loadTier = async (species: PalmSpecies, lod: number): Promise<PalmModel[]> => {
    const files = await Promise.all(PALM_VARIANTS.map((v) => load(`${root}models/vegetation/palm-${species}-${v}${SUFFIX[lod]}.glb`)));
    return files.map((gltf, i) => {
      const file = `palm-${species}-${PALM_VARIANTS[i]}${SUFFIX[lod]}.glb`;
      const extras = (gltf.scene.userData.fcPalm ?? (gltf as { userData?: { fcPalm?: Extras } }).userData?.fcPalm) as Extras | undefined;
      const crown = meshOf(gltf.scene, "crown"), base = meshOf(gltf.scene, "trunk_base"), seg = meshOf(gltf.scene, "trunk_seg");
      if (!crown || !base || !seg || !extras) throw new Error(`${file}: missing crown, trunk parts or fcPalm extras`);
      // The trunk of a species and tier is the same mesh in every variant: pool it once.
      const trunkKey = `${species}:${lod}`;
      const baseGeo = geometries.get(trunkKey + ":base") ?? base.geometry;
      const segGeo = geometries.get(trunkKey + ":seg") ?? seg.geometry;
      geometries.set(trunkKey + ":base", baseGeo); geometries.set(trunkKey + ":seg", segGeo);
      crown.geometry.computeBoundingBox(); crown.geometry.computeBoundingSphere();
      baseGeo.computeBoundingSphere(); segGeo.computeBoundingSphere();
      return {
        crown: crown.geometry, crownMat: shared(crown.material as THREE.Material, `${trunkKey}:${(crown.material as THREE.Material).name}`),
        base: baseGeo, seg: segGeo, trunkMat: shared(base.material as THREE.Material, `${trunkKey}:${(base.material as THREE.Material).name}`),
        segHeight: extras.segHeight, baseHeight: extras.baseHeight, taper: extras.taper,
        crownMaxY: extras.crownMaxY, crownSpan: extras.crownSpan, segYawSteps: extras.segYawSteps ?? 0,
      };
    });
  };
  // [tier][variant] per species. A tier that is not here yet is drawn as the next one that is.
  const tiers: Record<PalmSpecies, PalmModel[][]> = { feather: [], fan: [] }, failed = new Set<PalmSpecies>();
  const bring = async (wanted: readonly (readonly [PalmSpecies, number])[]): Promise<PalmModelSet> => {
    await Promise.all(wanted.map(async ([species, tier]) => { tiers[species][tier] = await loadTier(species, tier); }));
    const set: PalmModelSet = {};
    for (const species of SPECIES) {
      const [near, mid, far] = tiers[species];
      if (failed.has(species)) set[species] = null;
      else if (mid ?? far) set[species] = PALM_VARIANTS.map((_, i) => [(near ?? mid ?? far)![i]!, (mid ?? far)![i]!, (far ?? mid)![i]!]);
    }
    setPalmModels(set);
    return set;
  };
  const order = SPECIES.slice().sort((a, b) => nearest[a] - nearest[b]);
  const seen = order.flatMap((species) => palmTiersSeen(nearest[species]).map((tier) => [species, tier] as const));
  let set: PalmModelSet;
  try {
    set = await bring(seen);
  } catch (err) {
    console.warn("[fog-city] palm models not loaded; keeping the procedural palms:", err);
    setPalmModels(null);
    return null;
  }
  nearTier = (async () => {
    // (the others' far and mid tiers, then the near tiers with their 2048 px atlases)
    for (const species of order) {
      const others = [1, 2].filter((tier) => !tiers[species][tier]).map((tier) => [species, tier] as const);
      if (others.length) set = await bring(others).catch((err) => {
        console.warn("[fog-city] palm models not loaded; these palms are procedural:", species, err);
        if (!tiers[species][1] && !tiers[species][2]) failed.add(species);
        return bring([]);
      });
    }
    for (const species of order) if (!failed.has(species)) set = await bring([[species, 0]]);
    return set;
  })().catch((err) => { console.warn("[fog-city] near palm tier not loaded; near palms keep the mid tier:", err); return set; });
  return set;
}
