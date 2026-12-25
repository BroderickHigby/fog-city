import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSharedMaterials } from "../../src/render/materials.ts";
import { loadSurfaceTextures, type SurfaceTextures } from "../../src/render/surface-textures.ts";

const active: SurfaceTextures[] = [];
afterEach(() => {
  active.splice(0).forEach(controller => controller.dispose());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function images(): Array<{ width: number; height: number; close: ReturnType<typeof vi.fn> }> {
  const result: Array<{ width: number; height: number; close: ReturnType<typeof vi.fn> }> = [];
  vi.stubGlobal("createImageBitmap", vi.fn(async () => {
    const image = { width: 1024, height: 1024, close: vi.fn() };
    result.push(image);
    return image;
  }));
  return result;
}
function compile(material: THREE.MeshStandardMaterial): THREE.WebGLProgramParametersWithUniforms {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe("optional surface scans", () => {
  it("keeps the original shaders and releases scans if upload preparation fails", async () => {
    const bitmaps = images(), materials = createSharedMaterials();
    const original = materials.road.onBeforeCompile;
    const onAsphaltAlbedo = vi.fn();
    const controller = loadSurfaceTextures(materials, async () => new Uint8Array([1]), {
      waitForMaps: async () => { throw new Error("upload unavailable"); }, onAsphaltAlbedo,
    });
    active.push(controller);
    expect(await controller.ready).toEqual({ loaded: [], failed: ["asphalt", "concrete"], disposed: false });
    expect(materials.road.onBeforeCompile).toBe(original);
    expect(onAsphaltAlbedo).not.toHaveBeenCalled();
    for (const image of bitmaps) expect(image.close).toHaveBeenCalledOnce();
  });

  it("reads packed-compatible bytes, preserves shaders, and shares correct map formats", async () => {
    const bitmaps = images(), materials = createSharedMaterials();
    const bytes = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const previous = materials.roadUv.onBeforeCompile;
    const previousKey = materials.roadUv.customProgramCacheKey();
    const controller = loadSurfaceTextures(materials, bytes, { anisotropy: 32 });
    active.push(controller);
    expect(await controller.ready).toEqual({ loaded: ["asphalt", "concrete"], failed: [], disposed: false });
    expect(controller.state).toBe("ready");
    expect(bytes.mock.calls.length).toBe(6);
    expect((bytes.mock.calls as unknown as string[][]).map(call => call[0])).toContain("textures/surfaces/asphalt_albedo.webp");
    const road = compile(materials.roadUv), concrete = compile(materials.ground);
    expect(road.fragmentShader).toContain("float dash =");
    expect(road.fragmentShader).toContain("float crack =");
    expect(road.fragmentShader).toContain("vFcWorld.xz / fcSurfaceRepeatM");
    expect(road.fragmentShader.indexOf("float fcSurfaceWeight")).toBeGreaterThan(road.fragmentShader.indexOf("float dash ="));
    expect(road.uniforms.fcSurfaceRepeatM!.value).toBe(3);
    expect(concrete.uniforms.fcSurfaceRepeatM!.value).toBe(1.8);
    expect(road.uniforms.fcSurfaceAlbedo!.value).toBe(compile(materials.road).uniforms.fcSurfaceAlbedo!.value);
    const albedo = road.uniforms.fcSurfaceAlbedo!.value as THREE.Texture;
    const normal = road.uniforms.fcSurfaceNormal!.value as THREE.Texture;
    expect(albedo.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(normal.colorSpace).toBe(THREE.NoColorSpace);
    expect(normal.flipY).toBe(false);
    expect(normal.wrapS).toBe(THREE.RepeatWrapping);
    expect(normal.anisotropy).toBe(8);
    expect(materials.road.map).toBeNull();
    expect(materials.road.normalMap).toBeNull();
    controller.dispose();
    controller.dispose();
    expect(materials.roadUv.onBeforeCompile).toBe(previous);
    expect(materials.roadUv.customProgramCacheKey()).toBe(previousKey);
    expect(bitmaps.every(image => image.close.mock.calls.length === 1)).toBe(true);
  });

  it("leaves a failed set procedural while releasing its partial images", async () => {
    const bitmaps = images(), materials = createSharedMaterials();
    const previous = materials.ground.onBeforeCompile;
    const controller = loadSurfaceTextures(materials, async path => {
      if (path.endsWith("concrete_normal.webp")) throw new Error("missing optional map");
      return new Uint8Array([1]);
    });
    active.push(controller);
    expect(await controller.ready).toEqual({ loaded: ["asphalt"], failed: ["concrete"], disposed: false });
    expect(materials.ground.onBeforeCompile).toBe(previous);
    expect(bitmaps.filter(image => image.close.mock.calls.length === 1)).toHaveLength(2);
  });

  it("does not change materials or retain decoded images after disposal during loading", async () => {
    const bitmaps = images(), materials = createSharedMaterials();
    const before = materials.road.onBeforeCompile;
    let resolve!: (value: Uint8Array) => void;
    const bytes = new Promise<Uint8Array>(done => { resolve = done; });
    const controller = loadSurfaceTextures(materials, () => bytes);
    active.push(controller);
    controller.dispose();
    resolve(new Uint8Array([1]));
    expect(await controller.ready).toEqual({ loaded: [], failed: [], disposed: true });
    expect(controller.state).toBe("disposed");
    expect(materials.road.onBeforeCompile).toBe(before);
    expect(bitmaps).toHaveLength(6);
    expect(bitmaps.every(image => image.close.mock.calls.length === 1)).toBe(true);
  });

  it("asks for a phone's sizes by name, so the phone's own picture rule leaves them alone", async () => {
    // (the rule: a picture over 512 px a side is decoded smaller unless the caller names a size)
    const decode = vi.fn(async (_blob: Blob, options?: ImageBitmapOptions) => {
      const side = options?.resizeWidth ?? 300;
      return { width: side, height: side, close: vi.fn() };
    });
    vi.stubGlobal("createImageBitmap", decode);
    const materials = createSharedMaterials();
    const controller = loadSurfaceTextures(materials, async () => new Uint8Array([1]), { tier: "low" });
    active.push(controller);
    expect(await controller.ready).toEqual({ loaded: ["asphalt", "concrete"], failed: [], disposed: false });
    expect(decode.mock.calls.map(call => call[1]?.resizeWidth).sort()).toEqual([256, 256, 256, 256, 512, 512]);
    const road = compile(materials.road);
    expect((road.uniforms.fcSurfaceAlbedo!.value as THREE.Texture<ImageBitmap>).image.width).toBe(512);
    expect((road.uniforms.fcSurfaceNormal!.value as THREE.Texture<ImageBitmap>).image.width).toBe(256);
  });

  it("reads the colour picture alone when asked, and keeps the material's own relief and roughness", async () => {
    images();
    const materials = createSharedMaterials(), bytes = vi.fn(async (_path: string) => new Uint8Array([1]));
    const plain = compile(materials.road), before = materials.road.customProgramCacheKey();
    const controller = loadSurfaceTextures(materials, bytes, { maps: "albedo" });
    active.push(controller);
    expect(await controller.ready).toEqual({ loaded: ["asphalt", "concrete"], failed: [], disposed: false });
    expect(bytes.mock.calls.map(call => call[0]).sort()).toEqual(["asphalt", "concrete"].map(kind => `textures/surfaces/${kind}_albedo.webp`));
    const road = compile(materials.road), all = createSharedMaterials(), full = loadSurfaceTextures(all, bytes);
    active.push(full);
    await full.ready;
    expect(road.fragmentShader).toContain("diffuseColor.rgb *= mix( vec3( 1.0 ), fcSurfaceRelative");
    expect(road.fragmentShader).not.toMatch(/fcSurfaceNormal|fcSurfaceOrm|fcSurfaceData|fcSurfaceAo/);
    expect(Object.keys(road.uniforms).filter(key => key.startsWith("fcSurface") && !(key in plain.uniforms)).sort())
      .toEqual(["fcSurfaceAlbedo", "fcSurfaceMean", "fcSurfaceRepeatM"]);
    // Two programs, so two keys: a material with all three pictures must not take the shorter one from three's cache.
    expect(new Set([before, materials.road.customProgramCacheKey(), all.road.customProgramCacheKey()]).size).toBe(3);
  });

  it("loads nothing and changes no material when the caller wants plain streets", async () => {
    const bitmaps = images(), materials = createSharedMaterials(), bytes = vi.fn(async () => new Uint8Array([1]));
    const original = materials.road.onBeforeCompile, key = materials.road.customProgramCacheKey();
    const controller = loadSurfaceTextures(materials, bytes, { maps: "none" });
    active.push(controller);
    expect(controller.state).toBe("ready");
    expect(await controller.ready).toEqual({ loaded: [], failed: [], disposed: false });
    expect([bytes.mock.calls.length, bitmaps.length]).toEqual([0, 0]);
    expect(materials.road.onBeforeCompile).toBe(original);
    expect(materials.road.customProgramCacheKey()).toBe(key);
  });

  it("rejects oversized decoded scans and keeps the fallback", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 4096, height: 4096, close })));
    const materials = createSharedMaterials();
    const previous = materials.road.onBeforeCompile;
    const controller = loadSurfaceTextures(materials, async () => new Uint8Array([1]));
    active.push(controller);
    expect(await controller.ready).toEqual({ loaded: [], failed: ["asphalt", "concrete"], disposed: false });
    expect(materials.road.onBeforeCompile).toBe(previous);
    expect(close).toHaveBeenCalledTimes(6);
  });

  it("wears a small copy as it is, whatever its size, and still refuses a file of the wrong size", async () => {
    const decoded: Blob[] = [], copy = new Blob([new Uint8Array([1])]), materials = createSharedMaterials();
    vi.stubGlobal("createImageBitmap", vi.fn(async (blob: Blob) => { decoded.push(blob); return { width: 512, height: 512, close: vi.fn() }; }));
    const controller = loadSurfaceTextures(materials, async (path) => (path.includes("asphalt") ? copy : new Uint8Array([1])));
    active.push(controller);
    expect(await controller.ready).toEqual({ loaded: ["asphalt"], failed: ["concrete"], disposed: false });
    expect(decoded.filter((blob) => blob === copy).length, "the texture gate knows the copy by its Blob").toBe(3);
  });
});
