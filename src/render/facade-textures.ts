// Optional facade kit for the generic city buildings: tileable wall sets (one texture-array
// layer per parcel family) and a window-interior atlas with a night sheet. The procedural
// building shader stays authoritative; the kit only switches on its FC_FACADE_KIT branches.
// A missing or invalid file leaves the buildings exactly as they were.
// The low tier (a phone) reads small wall strips, 256 px a layer (scripts/assets/facade-kit-low.py), and room sheets of
// 256 px: 5 MB on the graphics chip in place of 78 MB. At 8 m a pixel of a phone's picture covers about one of a wall.
// A computer may wear the small strips first and the full ones when they come (`sendLayer`), so a start waits for 0.1 MB.
import * as THREE from "three";
import type { SharedMaterials } from "./materials.ts";
import { isGpuMaterialsEnabled } from "./node-materials.ts";

export const FACADE_TEXTURE_ROOT = "textures/facades/";
export const FACADE_KIT_MANIFEST = "facade-kit.json";
/** Shader layer order: 0 stone, 1 deco, 2 brick, 3 stucco, 4 lap siding, 5 curtain-wall piers. */
export const FACADE_KIT_LAYER_COUNT = 6;
/** Low tier: the room sheets' size. The window atlas covers the rooms near the camera; these show farther away. */
const LOW_ROOMS_PX = 256;
const MAX_BYTES = 12_000_000;

export interface FacadeKitManifest {
  version: 1;
  layerPx: number;
  albedo: string;
  detail: string;
  /** The same two strips at a smaller size, for the low tier. */
  low?: { layerPx: number; albedo: string; detail: string };
  layers: Array<{ name: string; sizeM: number; meanLinear: [number, number, number] }>;
  rooms: { day: string; night: string; grid: number; nightMeanLinear: [number, number, number] };
}
/** A Blob is a small copy of a picture: it is worn as it is, and changed for the whole one later (waterfront/load-time/small-pictures.mjs). */
type BytesProvider = (path: string) => Promise<Uint8Array | Blob>;
/** albedo and detail are the uniforms themselves: every wall wears a finer strip as soon as it is in there. */
type Kit = { albedo: { value: THREE.DataArrayTexture }; detail: { value: THREE.DataArrayTexture }; day: THREE.Texture; night: THREE.Texture; manifest: FacadeKitManifest };
/** Puts one layer of a wall strip on the graphics chip, and ends when the next one may come. */
type SendLayer = (texture: THREE.Texture) => Promise<unknown>;

export interface FacadeTextures {
  /** Resolves even if the kit is unavailable. Never rejects a scene's startup. */
  readonly ready: Promise<{ loaded: boolean; error: string | null; disposed: boolean }>;
  readonly loaded: boolean;
  readonly state: "loading" | "ready" | "disposed";
  dispose(): void;
}

const PARS = /* glsl */ `
#define FC_FACADE_KIT
#define FC_ROOM_INSET 0.02
uniform highp sampler2DArray fcKitAlbedo;
uniform highp sampler2DArray fcKitDetail;
uniform vec4 fcKitLayer[ ${FACADE_KIT_LAYER_COUNT} ];
uniform sampler2D fcRoomDay;
uniform sampler2D fcRoomNight;
uniform float fcRoomGrid;
uniform vec3 fcRoomNightMean;
// Lap siding is for houses: a wall with more than three rows of windows is stucco.
int fcKitLayerFor( float family, float seed, float rows ) {
  if ( family < 0.5 ) return 0;
  if ( family < 1.5 ) return 1;
  if ( family < 2.5 ) return 2;
  if ( family < 3.5 ) return seed > 0.55 && rows < 3.9 ? 4 : 3;
  return 5;
}
`;

export function validateFacadeKit(m: unknown): FacadeKitManifest {
  const k = m as FacadeKitManifest;
  const vec3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(x => typeof x === "number" && x > 0);
  if (!k || k.version !== 1) throw new Error("Facade kit manifest is invalid");
  for (const strips of k.low === undefined ? [k] : [k, k.low]) {
    if (!strips || typeof strips.albedo !== "string" || typeof strips.detail !== "string") throw new Error("Facade kit manifest is invalid");
    if (!Number.isInteger(strips.layerPx) || strips.layerPx < 64 || strips.layerPx > 2048) throw new Error("Facade kit layer size is invalid");
  }
  if (!Array.isArray(k.layers) || k.layers.length !== FACADE_KIT_LAYER_COUNT) throw new Error(`Facade kit needs ${FACADE_KIT_LAYER_COUNT} layers`);
  for (const l of k.layers) if (!(l.sizeM > 0.2 && l.sizeM < 20) || !vec3(l.meanLinear)) throw new Error("Facade kit layer is invalid");
  const r = k.rooms;
  if (!r || typeof r.day !== "string" || typeof r.night !== "string" || !Number.isInteger(r.grid) || r.grid < 1 || r.grid > 16 || !vec3(r.nightMeanLinear))
    throw new Error("Facade kit rooms are invalid");
  return k;
}

function checkBytes(bytes: Uint8Array | Blob): Blob {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type: "image/webp" });
  if (blob.size === 0 || blob.size > MAX_BYTES) throw new Error("Facade texture size is invalid");
  return blob;
}

/**
 * Layers are stacked top to bottom in one image, each already flipped so its first row is grade.
 * own: ask for the strip's own width by name. A phone decodes a picture over 512 px a side at a smaller size, unless a
 * size is asked for (waterfront/air-perf/texture-gate.js): the strip then has layers of 85 px, and the kit is left out.
 */
async function openStrip(bytes: Uint8Array | Blob, px: number, own = false) {
  const bitmap = await createImageBitmap(checkBytes(bytes), { premultiplyAlpha: "none", colorSpaceConversion: "none", ...(own ? { resizeWidth: px } : {}) });
  if (bitmap.width !== px || bitmap.height !== px * FACADE_KIT_LAYER_COUNT) {
    bitmap.close();
    throw new Error("Facade kit strip has the wrong size");
  }
  return {
    /** The pixels of `count` layers from the layer `first`. */
    pixels(first: number, count: number): Uint8Array {
      const context = new OffscreenCanvas(px, px * count).getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("No 2D context to decode the facade kit");
      context.drawImage(bitmap, 0, -px * first);
      return new Uint8Array(context.getImageData(0, 0, px, px * count).data.buffer);
    },
    close: () => bitmap.close(),
  };
}

function wallArray(data: Uint8Array, px: number, colour: boolean, anisotropy: number): THREE.DataArrayTexture {
  const texture = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, px, px, FACADE_KIT_LAYER_COUNT);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * The pixels are kept only until the GPU has them (some 25 MB a strip; nothing reads them again).
 * dataReady false: a later update of the texture (a new anisotropy) keeps the pixels the GPU has.
 */
function dropPixels(texture: THREE.DataArrayTexture): void {
  texture.source.dataReady = false;
  (texture.image as { data: Uint8Array | null }).data = null;
}

async function arrayTexture(bytes: Uint8Array | Blob, px: number, colour: boolean, anisotropy: number, own = false): Promise<THREE.DataArrayTexture> {
  const strip = await openStrip(bytes, px, own);
  try {
    const texture = wallArray(strip.pixels(0, FACADE_KIT_LAYER_COUNT), px, colour, anisotropy);
    texture.onUpdate = () => {
      texture.onUpdate = null as unknown as () => void;
      dropPixels(texture);
    };
    texture.needsUpdate = true;
    return texture;
  } finally {
    strip.close();
  }
}

/** The same, a layer at a time: a full strip in one piece is a long frame in the middle of a drive. */
async function arrayInLayers(bytes: Uint8Array | Blob, px: number, colour: boolean, anisotropy: number, send: SendLayer): Promise<THREE.DataArrayTexture> {
  const strip = await openStrip(bytes, px), layerBytes = px * px * 4;
  const data = new Uint8Array(layerBytes * FACADE_KIT_LAYER_COUNT), texture = wallArray(data, px, colour, anisotropy);
  try {
    for (let layer = 0; layer < FACADE_KIT_LAYER_COUNT; layer++) {
      data.set(strip.pixels(layer, 1), layer * layerBytes);
      texture.addLayerUpdate(layer);
      texture.needsUpdate = true;
      await send(texture);
    }
    dropPixels(texture);
    return texture;
  } catch (error) {
    texture.dispose();
    throw error;
  } finally {
    strip.close();
  }
}

async function atlasTexture(bytes: Uint8Array | Blob, anisotropy: number, px = 0): Promise<THREE.Texture> {
  const bitmap = await createImageBitmap(checkBytes(bytes), { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
    ...(px > 0 ? { resizeWidth: px, resizeQuality: "high" } : {}) });
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false; // the ImageBitmap was flipped once while decoding
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  if (px > 0) texture.userData.mostPx = px; // (this may be a small copy: the texture gate opens the whole file at this size too, waterfront/air-perf/texture-gate.js)
  texture.needsUpdate = true;
  return texture;
}

function install(material: THREE.MeshStandardMaterial, kit: Kit): () => void {
  const before = material.onBeforeCompile;
  const cache = material.customProgramCacheKey;
  // (named apart from `manifest.layers.<name>`, which tests/io/assets.test.ts reserves for world data layers)
  const kitLayers = kit.manifest.layers;
  const layers = kitLayers.map(l => new THREE.Vector4(l.meanLinear[0], l.meanLinear[1], l.meanLinear[2], l.sizeM));
  const compile: THREE.Material["onBeforeCompile"] = function (this: THREE.MeshStandardMaterial, shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, {
      fcKitAlbedo: kit.albedo, fcKitDetail: kit.detail, fcKitLayer: { value: layers },
      fcRoomDay: { value: kit.day }, fcRoomNight: { value: kit.night }, fcRoomGrid: { value: kit.manifest.rooms.grid },
      fcRoomNightMean: { value: new THREE.Vector3(...kit.manifest.rooms.nightMeanLinear) },
    });
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${PARS}`);
  };
  const key = () => `${cache.call(material)}|fc:facade-kit:v2`;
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
  (texture.image as { close?: () => void } | undefined)?.close?.();
}

/**
 * Start the optional kit through Assets.bytes; owns its textures, never the materials' code. Tier "none" leaves the painted
 * walls and loads nothing. sendLayer: `ready` comes with the small strips, and the full ones follow, a layer at a time. At Low
 * the small strips stay; one that came as a copy (BytesProvider) is changed for its own file.
 */
export function loadFacadeTextures(
  materials: Pick<SharedMaterials, "building" | "buildingFlat">,
  bytesProvider: BytesProvider,
  options: { anisotropy?: number; tier?: "high" | "low" | "none"; sendLayer?: SendLayer | null } = {},
): FacadeTextures {
  let state: FacadeTextures["state"] = "loading";
  let loaded = false;
  const owned: THREE.Texture[] = [];
  const restore: Array<() => void> = [];
  const off = isGpuMaterialsEnabled() ? "node materials" : null;
  if (off || options.tier === "none") {
    state = "ready";
    return { ready: Promise.resolve({ loaded: false, error: off, disposed: false }), loaded: false, get state() { return state; }, dispose() { state = "disposed"; } };
  }
  const anisotropy = Math.max(1, Math.min(8, Math.floor(options.anisotropy ?? 4)));
  // A function, so TypeScript does not narrow `state` across the awaits below.
  const disposed = (): boolean => state === "disposed";
  const file = (name: string) => bytesProvider(FACADE_TEXTURE_ROOT + name);
  /** Every wall wears this strip from now on. */
  const wear = (uniform: Kit["albedo"], texture: THREE.DataArrayTexture): void => {
    const before = uniform.value;
    uniform.value = texture;
    owned.splice(owned.indexOf(before), 1, texture);
    release(before);
  };
  /** The full strips, one after the other: only one is open at a time. */
  const grow = async (kit: Kit, send: SendLayer): Promise<void> => {
    const { layerPx, albedo, detail } = kit.manifest;
    for (const [uniform, name, colour] of [[kit.albedo, albedo, true], [kit.detail, detail, false]] as const) {
      wear(uniform, await arrayInLayers(await file(name), layerPx, colour, anisotropy, async (texture) => {
        await send(texture);
        if (disposed()) throw new Error("the kit is gone");
      }));
    }
  };
  /** Low tier: a strip that began as a small copy gives way to its own file, of the same size. */
  const whole = async (uniform: Kit["albedo"], copy: Uint8Array | Blob, px: number, colour: boolean): Promise<void> => {
    const { full } = copy as { full?: () => Promise<Blob> };
    if (!full) return;
    const texture = await arrayTexture(await full(), px, colour, anisotropy, true);
    if (disposed()) release(texture); else wear(uniform, texture);
  };
  const ready = (async () => {
    try {
      const text = await checkBytes(await file(FACADE_KIT_MANIFEST)).text();
      const manifest = validateFacadeKit(JSON.parse(text));
      const low = options.tier === "low" && manifest.low !== undefined;
      const send = !low && manifest.low ? options.sendLayer : null;
      const strips = low || send ? manifest.low! : manifest;
      const walls = [file(strips.albedo), file(strips.detail)] as const;
      const results = await Promise.allSettled([
        walls[0].then(b => arrayTexture(b, strips.layerPx, true, anisotropy, low)),
        walls[1].then(b => arrayTexture(b, strips.layerPx, false, anisotropy, low)),
        file(manifest.rooms.day).then(b => atlasTexture(b, anisotropy, low ? LOW_ROOMS_PX : 0)),
        file(manifest.rooms.night).then(b => atlasTexture(b, anisotropy, low ? LOW_ROOMS_PX : 0)),
      ]);
      const textures = results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
      const failure = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failure || disposed()) {
        textures.forEach(release);
        if (!disposed()) state = "ready";
        return { loaded: false, error: failure ? String(failure.reason) : null, disposed: disposed() };
      }
      const kit: Kit = { albedo: { value: textures[0] as THREE.DataArrayTexture }, detail: { value: textures[1] as THREE.DataArrayTexture }, day: textures[2]!, night: textures[3]!, manifest };
      owned.push(...textures);
      for (const material of [materials.building, materials.buildingFlat]) restore.push(install(material, kit));
      loaded = true;
      state = "ready";
      const finer = send ? grow(kit, send) : low ? Promise.all([whole(kit.albedo, await walls[0], strips.layerPx, true), whole(kit.detail, await walls[1], strips.layerPx, false)]) : null;
      void finer?.catch(error => { if (!disposed()) console.warn("[city] the walls keep their small pictures", error); });
      return { loaded: true, error: null, disposed: false };
    } catch (error) {
      if (!disposed()) state = "ready";
      return { loaded: false, error: String(error), disposed: disposed() };
    }
  })();
  return {
    ready,
    get loaded() { return loaded; },
    get state() { return state; },
    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      loaded = false;
      restore.splice(0).reverse().forEach(undo => undo());
      owned.splice(0).forEach(release);
    },
  };
}
