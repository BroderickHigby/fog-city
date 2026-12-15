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
import { setPalmModels, type PalmModel, type PalmModelSet, type PalmSpecies } from "./street-trees.ts";

export const PALM_VARIANTS = ["a", "b", "c"] as const;
const SUFFIX = ["", "_lod1", "_lod2"] as const;

export function palmModelUrls(root: string): string[] {
  const out: string[] = [];
  for (const species of ["feather", "fan"] as const) for (const v of PALM_VARIANTS) for (const s of SUFFIX) out.push(`${root}models/vegetation/palm-${species}-${v}${s}.glb`);
  return out;
}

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

/**
 * Shading for the alpha-tested crown material, three edits in the fragment shader:
 * 1. Coverage. Thin leaflets average away in the mip chain, and alpha-to-coverage then draws them half clear,
 *    so a crown seen from the street turns into pale fuzz. Alpha is lifted by the mip level in use, so a frond
 *    keeps its outline with distance. Not where the look centres the coverage ramp on the cut-off
 *    (FC_COVERAGE_CENTRED, waterfront/look/coverage.js: Medium and High), which keeps the outline without it.
 * 2. Sky sheen. The default dielectric reflection (F0 0.04) of the sky on a rough leaf is as bright as the leaf
 *    itself and turns the crown milky grey-green. Leaf blades keep a quarter of it.
 * 3. Light through the leaf. A blade lit from behind glows yellow-green: albedo x light colour x
 *    max(dot(-N, L), 0) x 0.5, tinted (1.15, 1.25, 0.55), added to the direct diffuse light.
 * Edits 2 and 3 apply to the leaf blades only (u < leafUMax): the pineapple and the stalks share this material
 * and must not glow. Pass leafUMax 1 for a far card, which is a picture of the whole crown.
 */
export function addLeafShading(m: THREE.Material, leafUMax = PALM_LEAF_U_MAX): void {
  const prior = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    prior?.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <alphatest_fragment>", `
	float fcLeaf = 1.0;
#ifdef USE_MAP
	fcLeaf = step( vMapUv.x, ${leafUMax.toFixed(5)} );
#ifndef FC_COVERAGE_CENTRED
	{
		vec2 fcTexel = vMapUv * vec2( textureSize( map, 0 ) );
		float fcMip = clamp( 0.5 * log2( max( dot( dFdx( fcTexel ), dFdx( fcTexel ) ), dot( dFdy( fcTexel ), dFdy( fcTexel ) ) ) ), 0.0, 5.0 );
		diffuseColor.a = min( 1.0, diffuseColor.a * ( 1.0 + 0.35 * fcMip ) );
	}
#endif
#endif
#include <alphatest_fragment>`).replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
	reflectedLight.directSpecular *= mix( 1.0, 0.25, fcLeaf );
	reflectedLight.indirectSpecular *= mix( 1.0, 0.25, fcLeaf );
#if NUM_DIR_LIGHTS > 0
	for ( int fcI = 0; fcI < NUM_DIR_LIGHTS; fcI ++ ) {
		float fcBack = max( dot( - normal, directionalLights[ fcI ].direction ), 0.0 );
		reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[ fcI ].color * ( fcLeaf * fcBack * 0.5 * RECIPROCAL_PI ) * vec3( 1.15, 1.25, 0.55 );
	}
#endif`);
  };
  m.customProgramCacheKey = () => `fc-palm-leaf-shading-${leafUMax.toFixed(5)}`;
}

let nearTier: Promise<PalmModelSet | null> = Promise.resolve(null);
/** Resolves when the near tier (the heaviest files) has arrived and is in use; for tools and tests. */
export function palmNearTierReady(): Promise<PalmModelSet | null> { return nearTier; }

/**
 * Load the palm files with `load` (a GLTFLoader.loadAsync, or the asset layer's equivalent): the mid and far
 * tiers first (the promise resolves then), the near tier after them (see palmNearTierReady),
 * share one material per species, tier and name across them (every variant of a tier uses the same
 * atlas; a file's own copy is disposed), and hand
 * the set to street-trees.ts. Resolves to null, leaving the procedural palms, if any file fails.
 */
export async function loadPalmModels(load: (url: string) => Promise<{ scene: THREE.Object3D }>, root = "/"): Promise<PalmModelSet | null> {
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
      addLeafShading(leaf, leaf.name.endsWith("-far") ? 1 : PALM_LEAF_U_MAX);
      // Leaf cards are seen edge-on from the street; without this the atlas drops to a coarse mip along them.
      for (const tex of [leaf.map, leaf.normalMap]) if (tex) tex.anisotropy = 8;
    }
    materials.set(key, m);
    return m;
  };
  const SPECIES = ["feather", "fan"] as const satisfies readonly PalmSpecies[];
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
  try {
    // [tier][variant] per species. Startup waits only for the mid and far tiers (small files); the near tier
    // (the heavy 2048 px atlases) arrives afterwards and near palms draw the mid tier until then.
    const tiers: Record<PalmSpecies, PalmModel[][]> = { feather: [], fan: [] };
    for (const lod of [1, 2]) for (const species of SPECIES) tiers[species][lod] = await loadTier(species, lod);
    const build = (): PalmModelSet => {
      const of = (sp: PalmSpecies): PalmModel[][] => PALM_VARIANTS.map((_, i) => [(tiers[sp][0] ?? tiers[sp][1]!)[i]!, tiers[sp][1]![i]!, tiers[sp][2]![i]!]);
      return { feather: of("feather"), fan: of("fan") };
    };
    const set = build();
    setPalmModels(set);
    nearTier = (async () => {
      for (const species of SPECIES) tiers[species][0] = await loadTier(species, 0);
      const full = build();
      setPalmModels(full);
      return full;
    })().catch((err) => { console.warn("[fog-city] near palm tier not loaded; near palms keep the mid tier:", err); return set; });
    return set;
  } catch (err) {
    console.warn("[fog-city] palm models not loaded; keeping the procedural palms:", err);
    return null;
  }
}
