// Optional, shared 1K material scans. Geometry, its colours and all existing procedural
// shaders remain authoritative; a failed scan simply leaves that material untouched.
import * as THREE from "three";
import type { SharedMaterials } from "./materials.ts";
import { isGpuMaterialsEnabled } from "./node-materials.ts";

export type SurfaceName = "asphalt" | "concrete";
export const SURFACE_TEXTURE_ROOT = "textures/surfaces/";
/** A scan's side in pixels. low: a phone, 4 MB on the graphics chip in place of 34 MB. */
const SCAN_PX = { high: { albedo: 1024, data: 1024 }, low: { albedo: 512, data: 256 } } as const;
export const SURFACE_TEXTURE_FILES = ["asphalt_albedo.webp", "asphalt_normal.webp", "asphalt_orm.webp",
  "concrete_albedo.webp", "concrete_normal.webp", "concrete_orm.webp"] as const;

const SCANS = {
  asphalt: { sizeM: 3, mean: [0.11198, 0.11036, 0.09824], strength: 0.55 },
  concrete: { sizeM: 1.8, mean: [0.21601, 0.17802, 0.13617], strength: 0.65 },
} as const;
type SurfaceMaterials = Pick<SharedMaterials, "ground" | "road" | "roadUv" | "freewayUv">;
/** A Blob is a small copy of the picture: it is worn as it is, and changed for the whole one later (waterfront/load-time/small-pictures.mjs). */
type BytesProvider = (path: string) => Promise<Uint8Array | Blob>;
/** normal and orm are missing when the caller asked for the colour alone. */
type Scan = { albedo: THREE.Texture; normal?: THREE.Texture; orm?: THREE.Texture };

export interface SurfaceTextureResult {
  loaded: readonly SurfaceName[];
  failed: readonly SurfaceName[];
  disposed: boolean;
}
export interface SurfaceTextures {
  /** Resolves even if optional files are unavailable. Never rejects a scene's startup. */
  readonly ready: Promise<SurfaceTextureResult>;
  readonly loaded: readonly SurfaceName[];
  readonly state: "loading" | "ready" | "disposed";
  /** Safe during loading; pending images are released without changing materials. */
  dispose(): void;
}

const PARS = /* glsl */ `
#define FC_HAS_SURFACE_SCAN
uniform sampler2D fcSurfaceAlbedo;
uniform vec3 fcSurfaceMean;
uniform float fcSurfaceRepeatM;
`;
const RELIEF_PARS = /* glsl */ `
uniform sampler2D fcSurfaceNormal;
uniform sampler2D fcSurfaceOrm;
uniform float fcSurfaceNormalStrength;
`;

function colour(kind: SurfaceName): string {
  return /* glsl */ `
  // A metre-based, continuous projection works on tile geometry without TEXCOORD_0 and
  // avoids mistaking a ribbon's normalized kerb-to-kerb U coordinate for real metres.
  vec2 fcSurfaceUv = vFcWorld.xz / fcSurfaceRepeatM;
  vec2 fcSurfaceGx = dFdx( fcSurfaceUv ), fcSurfaceGy = dFdy( fcSurfaceUv );
  float fcSurfaceFlip = 1.0;
  ${kind === "concrete" ? `{
    // Each 1.5 x 2.0 m running-bond slab (the joints in materials.ts) reads its own patch of the
    // scan, half of them turned 180 degrees, so the 1.8 m tile never repeats slab to slab.
    // Gradients come from the continuous coordinate, so the jump at a joint picks no wrong mip.
    vec2 fcSlab = vFcWorld.xz / vec2( 1.5, 2.0 );
    fcSlab.x += mod( floor( fcSlab.y ), 2.0 ) * 0.5;
    vec2 fcSlabId = floor( fcSlab );
    vec2 fcSlabOff = fract( sin( vec2( dot( fcSlabId, vec2( 127.1, 311.7 ) ), dot( fcSlabId, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );
    fcSurfaceFlip = fcSlabOff.x > 0.5 ? -1.0 : 1.0;
    fcSurfaceUv = fcSurfaceUv * fcSurfaceFlip + fcSlabOff * 7.0;
    fcSurfaceGx *= fcSurfaceFlip;
    fcSurfaceGy *= fcSurfaceFlip;
  }` : ""}
  float fcSurfaceMax = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
  float fcSurfaceMin = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
  float fcSurfaceChroma = ( fcSurfaceMax - fcSurfaceMin ) / max( fcSurfaceMax, 0.001 );
  vec3 fcSurfaceCross = cross( dFdx( vFcWorld ), dFdy( vFcWorld ) );
  float fcSurfaceUp = abs( fcSurfaceCross.y ) / max( length( fcSurfaceCross ), 0.00001 );
  float fcSurfaceWeight = smoothstep( 0.65, 0.95, fcSurfaceUp )
    * smoothstep( -0.2, 0.45, vFcWorld.y )
    ${kind === "asphalt" ? `* ( 1.0 - smoothstep( 0.12, 0.20, fcSurfaceMax ) )
    * ( 1.0 - smoothstep( 0.23, 0.42, fcSurfaceChroma ) );` : `* ( 1.0 - smoothstep( 0.27, 0.46, fcSurfaceChroma ) )
    * smoothstep( 0.10, 0.22, fcSurfaceMax );`}
  // Albedo's sRGB texture format already decodes into scene-linear RGB on sampling.
  // Dividing by the measured scan mean preserves SF's vertex palette and distant LODs.
  vec3 fcSurfaceRelative = clamp( textureGrad( fcSurfaceAlbedo, fcSurfaceUv, fcSurfaceGx, fcSurfaceGy ).rgb / fcSurfaceMean,
    vec3( 0.25 ), vec3( 2.0 ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), fcSurfaceRelative, fcSurfaceWeight * 0.85 );
  `;
}

const DATA = /* glsl */ `vec3 fcSurfaceData = textureGrad( fcSurfaceOrm, fcSurfaceUv, fcSurfaceGx, fcSurfaceGy ).rgb;`;

const NORMAL = /* glsl */ `
  // Project the world-X axis onto the surface in view space. The bitangent faces
  // world +Z, including X/Z's mirrored handedness on an upward-facing ground plane.
  vec3 fcSurfaceX = mat3( viewMatrix ) * vec3( 1.0, 0.0, 0.0 );
  vec3 fcSurfaceT = fcSurfaceX - normal * dot( normal, fcSurfaceX );
  fcSurfaceT /= max( length( fcSurfaceT ), 0.00001 );
  vec3 fcSurfaceB = cross( normal, fcSurfaceT );
  fcSurfaceB /= max( length( fcSurfaceB ), 0.00001 );
  fcSurfaceB *= dot( fcSurfaceB, mat3( viewMatrix ) * vec3( 0.0, 0.0, 1.0 ) ) < 0.0 ? -1.0 : 1.0;
  vec3 fcSurfaceN = textureGrad( fcSurfaceNormal, fcSurfaceUv, fcSurfaceGx, fcSurfaceGy ).xyz * 2.0 - 1.0;
  fcSurfaceN.xy *= fcSurfaceNormalStrength * fcSurfaceWeight * fcSurfaceFlip;
  normal = normalize( fcSurfaceT * fcSurfaceN.x + fcSurfaceB * fcSurfaceN.y
    + normal * max( fcSurfaceN.z, 0.2 ) );
`;

function install(material: THREE.MeshStandardMaterial, kind: SurfaceName, scan: Scan): () => void {
  const before = material.onBeforeCompile;
  const cache = material.customProgramCacheKey;
  const spec = SCANS[kind];
  const { albedo, normal, orm } = scan, relief = Boolean(normal && orm);
  const compile: THREE.Material["onBeforeCompile"] = function (this: THREE.MeshStandardMaterial, shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, {
      fcSurfaceAlbedo: { value: albedo }, fcSurfaceMean: { value: new THREE.Vector3(...spec.mean) },
      fcSurfaceRepeatM: { value: spec.sizeM },
    });
    // This point is after the original road paint, kerbs, and procedural colour code.
    // Stock map/normalMap stay unset: several canonical surfaces do not have UV attributes.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${PARS}${relief ? RELIEF_PARS : ""}`)
      .replace("#include <roughnessmap_fragment>", `${colour(kind)}${relief ? DATA : ""}\n#include <roughnessmap_fragment>`);
    if (!relief) return;
    Object.assign(shader.uniforms, {
      fcSurfaceNormal: { value: normal }, fcSurfaceOrm: { value: orm }, fcSurfaceNormalStrength: { value: spec.strength },
    });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <metalnessmap_fragment>", `
  roughnessFactor = mix( roughnessFactor, clamp( fcSurfaceData.g, 0.54, 0.98 ), fcSurfaceWeight );
  #include <metalnessmap_fragment>
  metalnessFactor = mix( metalnessFactor, min( fcSurfaceData.b, 0.05 ), fcSurfaceWeight );`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${NORMAL}`)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
  float fcSurfaceAo = mix( 1.0, fcSurfaceData.r, fcSurfaceWeight * 0.4 );
  reflectedLight.indirectDiffuse *= fcSurfaceAo;
  reflectedLight.indirectSpecular *= fcSurfaceAo;`);
  };
  const key = () => `${cache.call(material)}|fc:surface:${kind}:${relief ? "v2" : "albedo"}`;
  material.onBeforeCompile = compile;
  material.customProgramCacheKey = key;
  material.needsUpdate = true;
  return () => {
    if (material.onBeforeCompile !== compile) return;
    material.onBeforeCompile = before;
    if (material.customProgramCacheKey === key) material.customProgramCacheKey = cache;
    material.needsUpdate = true;
  };
}

function release(texture: THREE.Texture): void {
  texture.dispose();
  const image = texture.image as { close?: () => void } | undefined;
  image?.close?.();
}

/**
 * own: ask for the size by name. A phone decodes a picture over 512 px a side at a smaller size, unless a size is asked
 * for (waterfront/air-perf/texture-gate.js): the check below then refused every scan, and the streets stayed plain.
 */
async function imageTexture(bytes: Uint8Array | Blob, colour: boolean, anisotropy: number, px: number, own: boolean): Promise<THREE.Texture> {
  const small = bytes instanceof Blob, blob = small ? bytes : new Blob([bytes as BlobPart], { type: "image/webp" });
  if (blob.size === 0 || blob.size > 4_000_000) throw new Error("Surface scan size is invalid");
  let texture: THREE.Texture;
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
      ...(own ? { resizeWidth: px, resizeQuality: "high" } : {}) });
    texture = new THREE.Texture(bitmap);
    texture.flipY = false; // ImageBitmap was flipped exactly once while decoding.
  } else {
    const url = URL.createObjectURL(blob);
    try { texture = await new THREE.TextureLoader().loadAsync(url); }
    finally { URL.revokeObjectURL(url); }
  }
  const image = texture.image as { width: number; height: number };
  if (image.height !== image.width || (image.width !== px && !small)) {
    release(texture);
    throw new Error(`Surface scan must be ${px} by ${px} pixels`);
  }
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** Start optional scans using Assets.bytes (loose or packed); owns textures, never geometry. */
export function loadSurfaceTextures(
  materials: SurfaceMaterials,
  bytesProvider: BytesProvider,
  options: {
    anisotropy?: number;
    tier?: "high" | "low";
    /** albedo: the colour picture alone, one read for each pixel in place of three. none: plain streets, nothing loads. */
    maps?: "all" | "albedo" | "none";
    onAsphaltAlbedo?: (texture: THREE.Texture) => void;
    /** A renderer that defers uploads can hold the scan back until every channel is drawable. */
    waitForMaps?: (textures: readonly THREE.Texture[]) => boolean | Promise<boolean>;
  } = {},
): SurfaceTextures {
  // The node path evaluates filtered, metre-scaled asphalt and concrete directly.
  // Its shaders do not consume the legacy onBeforeCompile scan uniforms; avoid
  // downloading and decoding six unused 1K textures in that renderer.
  if (isGpuMaterialsEnabled() || options.maps === "none") {
    let disposed = false;
    return {
      ready: Promise.resolve({ loaded: [], failed: [], disposed: false }),
      loaded: [],
      get state() { return disposed ? "disposed" : "ready"; },
      dispose() { disposed = true; },
    };
  }
  let state: SurfaceTextures["state"] = "loading";
  const loaded: SurfaceName[] = [], failed: SurfaceName[] = [];
  const owned: THREE.Texture[] = [];
  const restore: Array<() => void> = [];
  const anisotropy = Math.max(1, Math.min(8, Math.floor(options.anisotropy ?? 4)));
  const tier = options.tier ?? "high", low = tier === "low";
  const channels = options.maps === "albedo" ? ["albedo"] as const : ["albedo", "normal", "orm"] as const;
  const ready = Promise.all((["asphalt", "concrete"] as const).map(async kind => {
    const outcomes = await Promise.allSettled(channels.map(async channel => {
      const path = `${SURFACE_TEXTURE_ROOT}${kind}_${channel}.webp`;
      return imageTexture(await bytesProvider(path), channel === "albedo", anisotropy, SCAN_PX[tier][channel === "albedo" ? "albedo" : "data"], low);
    }));
    const textures = outcomes.flatMap(outcome => outcome.status === "fulfilled" ? [outcome.value] : []);
    let drawable = textures.length === outcomes.length;
    if (drawable && state !== "disposed" && options.waitForMaps) {
      try { drawable = await options.waitForMaps(textures); }
      catch { drawable = false; }
    }
    if (state === "disposed" || !drawable) {
      textures.forEach(release);
      if (state !== "disposed") failed.push(kind);
      return;
    }
    const scan: Scan = { albedo: textures[0]!, normal: textures[1], orm: textures[2] };
    owned.push(...textures);
    const targets = kind === "asphalt" ? [materials.road, materials.roadUv, materials.freewayUv] : [materials.ground];
    for (const material of targets) restore.push(install(material, kind, scan));
    if (kind === "asphalt") options.onAsphaltAlbedo?.(scan.albedo);
    loaded.push(kind);
  })).then((): SurfaceTextureResult => {
    if (state !== "disposed") state = "ready";
    return { loaded: [...loaded].sort(), failed: [...failed].sort(), disposed: state === "disposed" };
  });
  return {
    ready,
    get loaded() { return [...loaded].sort(); },
    get state() { return state; },
    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      restore.splice(0).reverse().forEach(undo => undo());
      owned.splice(0).forEach(release);
    },
  };
}
