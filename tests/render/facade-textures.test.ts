import { readFileSync } from "node:fs";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FACADE_KIT_LAYER_COUNT, loadFacadeTextures, validateFacadeKit } from "../../src/render/facade-textures.ts";
import { createSharedMaterials } from "../../src/render/materials.ts";

const FOLDER = new URL("../../public/", import.meta.url);
const read = (path: string) => new Uint8Array(readFileSync(new URL(path, FOLDER)));
/** A WebP file's size from its header: plain lossy ("VP8 ") or extended ("VP8X"). */
function sizeOf(bytes: Uint8Array): [number, number] {
  const kind = new TextDecoder().decode(bytes.subarray(12, 16)), at = (i: number) => bytes[i]! | bytes[i + 1]! << 8;
  if (kind === "VP8 ") return [at(26) & 0x3fff, at(28) & 0x3fff];
  if (kind === "VP8X") return [(at(24) | bytes[26]! << 16) + 1, (at(27) | bytes[29]! << 16) + 1];
  throw new Error(`no size in a ${kind} file`);
}

/**
 * The page's decoder, with a phone's rule (waterfront/air-perf/texture-gate.js): a file over `cap` px a side comes out
 * smaller, unless the caller asks for a size.
 */
function fakeDecoder(cap: number) {
  const asked: Array<ImageBitmapOptions | undefined> = [];
  vi.stubGlobal("createImageBitmap", async (blob: Blob, options?: ImageBitmapOptions) => {
    asked.push(options);
    const [w, h] = sizeOf(new Uint8Array(await blob.arrayBuffer()));
    const k = options?.resizeWidth ? options.resizeWidth / w : cap > 0 ? Math.min(1, cap / Math.max(w, h)) : 1;
    return { width: Math.round(w * k), height: Math.round(h * k), close() {} };
  });
  vi.stubGlobal("OffscreenCanvas", class {
    getContext() {
      return { drawImage() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
    }
  });
  return asked;
}

const kitTextures = (building: THREE.MeshStandardMaterial) => {
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, defines: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  building.onBeforeCompile(shader as never, null as never);
  const at = (name: string) => (shader.uniforms[name]!.value as THREE.Texture).image as { width: number; height: number; depth: number };
  return { walls: [at("fcKitAlbedo"), at("fcKitDetail")], rooms: [at("fcRoomDay"), at("fcRoomNight")], mostPx: ["fcRoomDay", "fcRoomNight"].map((name) => (shader.uniforms[name]!.value as THREE.Texture).userData.mostPx as number | undefined) };
};

afterEach(() => vi.unstubAllGlobals());

describe("facade kit", () => {
  const manifest = validateFacadeKit(JSON.parse(new TextDecoder().decode(read("textures/facades/facade-kit.json"))));

  it("ships strips of six square layers in both sizes", () => {
    for (const strips of [manifest, manifest.low!]) {
      for (const file of [strips.albedo, strips.detail]) {
        expect(sizeOf(read(`textures/facades/${file}`)), file).toEqual([strips.layerPx, strips.layerPx * FACADE_KIT_LAYER_COUNT]);
      }
    }
  });

  it("refuses a small set that is not complete", () => {
    expect(() => validateFacadeKit({ ...manifest, low: { ...manifest.low!, detail: undefined } })).toThrow("manifest");
    expect(() => validateFacadeKit({ ...manifest, low: { ...manifest.low!, layerPx: 32 } })).toThrow("layer size");
  });

  it("a phone gets whole small layers although it decodes large pictures smaller", async () => {
    fakeDecoder(512);
    const materials = createSharedMaterials();
    const asked: string[] = [];
    const kit = loadFacadeTextures(materials, async (path) => { asked.push(path); return read(path); }, { tier: "low" });
    expect(await kit.ready).toEqual({ loaded: true, error: null, disposed: false });
    const { walls, rooms, mostPx } = kitTextures(materials.building);
    for (const { width, height, depth } of walls) expect([width, height, depth]).toEqual([256, 256, FACADE_KIT_LAYER_COUNT]);
    for (const { width, height } of rooms) expect([width, height]).toEqual([256, 256]);
    expect(mostPx, "the texture gate opens a room sheet again later: at this size, not at a phone's 512").toEqual([256, 256]);
    expect(asked).not.toContain(`textures/facades/${manifest.albedo}`);
    kit.dispose();
  });

  // (waterfront/load-time/small-pictures.mjs: a copy is a Blob that can ask for its file)
  it("a phone's walls begin with small copies and wear their own files as soon as they come, without a new program", async () => {
    fakeDecoder(512);
    const materials = createSharedMaterials(), whole: string[] = [];
    let come = () => {};
    const line = new Promise<void>((resolve) => { come = resolve; });
    const kit = loadFacadeTextures(materials, async (path) => {
      const copy = new Blob([read(path)]) as Blob & { full?: () => Promise<Blob> };
      if (path.endsWith("-low.webp")) copy.full = async () => { whole.push(path.split("/").pop()!); await line; return new Blob([read(path)]); };
      return copy;
    }, { tier: "low" });
    expect((await kit.ready).loaded).toBe(true);
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, defines: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    materials.building.onBeforeCompile(shader as never, null as never);
    const worn = () => ["fcKitAlbedo", "fcKitDetail"].map((name) => shader.uniforms[name]!.value as THREE.DataArrayTexture), copies = worn(), programs = materials.building.version;
    const gone: THREE.Texture[] = [];
    for (const copy of copies) copy.addEventListener("dispose", () => gone.push(copy));
    expect(whole).toEqual([manifest.low!.albedo, manifest.low!.detail]);
    expect(worn(), "not before they are here").toEqual(copies);
    come();
    await vi.waitFor(() => expect(gone).toEqual(copies));
    for (const texture of worn()) expect([copies.includes(texture), texture.image.width, texture.image.depth]).toEqual([false, 256, FACADE_KIT_LAYER_COUNT]);
    expect(materials.building.version).toBe(programs);
    kit.dispose();
  });

  it("loads nothing and changes no material when the walls stay painted", async () => {
    const decoded = fakeDecoder(512), materials = createSharedMaterials(), bytes = vi.fn(async (path: string) => read(path));
    const original = materials.building.onBeforeCompile, key = materials.building.customProgramCacheKey();
    const kit = loadFacadeTextures(materials, bytes, { tier: "none" });
    expect(kit.state).toBe("ready");
    expect(await kit.ready).toEqual({ loaded: false, error: null, disposed: false });
    expect([bytes.mock.calls.length, decoded.length, kit.loaded]).toEqual([0, 0, false]);
    expect(materials.building.onBeforeCompile).toBe(original);
    expect(materials.building.customProgramCacheKey()).toBe(key);
    kit.dispose();
  });

  it("a computer keeps the full layers", async () => {
    const options = fakeDecoder(0);
    const materials = createSharedMaterials();
    const kit = loadFacadeTextures(materials, async (path) => read(path));
    expect((await kit.ready).loaded).toBe(true);
    for (const { width, depth } of kitTextures(materials.building).walls) expect([width, depth]).toEqual([1024, FACADE_KIT_LAYER_COUNT]);
    expect(options.map((o) => o?.resizeWidth ?? 0).filter(Boolean), "both strips by their own size, nothing smaller").toEqual([1024, 1024]);
    kit.dispose();
  });

  it("the walls keep all their layers where the page opens large pictures smaller, a strip of 1024 x 6144 as 171 x 1024 (issue 939)", async () => {
    for (const cap of [1024, 512]) {
      fakeDecoder(cap);
      const materials = createSharedMaterials(), kit = loadFacadeTextures(materials, async (path) => read(path));
      expect(await kit.ready, `at most ${cap} px`).toEqual({ loaded: true, error: null, disposed: false });
      await vi.waitFor(() => { for (const { width, depth } of kitTextures(materials.building).walls) expect([width, depth]).toEqual([1024, FACADE_KIT_LAYER_COUNT]); });
      kit.dispose();
    }
  });

  it("a computer starts with the small layers, and takes the full ones a layer at a time", async () => {
    fakeDecoder(0);
    const materials = createSharedMaterials(), asked: string[] = [], sent: string[] = [];
    let next = () => {};
    const kit = loadFacadeTextures(materials, async (path) => { asked.push(path.split("/").pop()!); return read(path); }, {
      sendLayer: (texture) => { const image = texture.image as { data: Uint8Array | null; width: number }; sent.push(`${image.width} ${[...(texture as THREE.DataArrayTexture).layerUpdates]} ${image.data?.length}`); return new Promise<void>((done) => { next = done; }); },
    });
    expect((await kit.ready).loaded).toBe(true);
    expect(asked).toContain(manifest.low!.albedo);
    // Both materials were compiled with the small strips: their uniforms take the full ones without a new program.
    const [wall, flat] = [materials.building, materials.buildingFlat].map((material) => {
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, defines: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      material.onBeforeCompile(shader as never, null as never);
      return () => ["fcKitAlbedo", "fcKitDetail"].map((name) => ((shader.uniforms[name]!.value as THREE.Texture).image as { width: number }).width);
    }) as [() => number[], () => number[]];
    const programs = materials.building.version, small = kitTextures(materials.building).walls;
    expect([wall(), flat()]).toEqual([[256, 256], [256, 256]]);
    const turn = async () => { next(); await new Promise((done) => setTimeout(done, 0)); };
    await vi.waitFor(() => expect(sent.length).toBe(1));
    for (let i = 0; i < FACADE_KIT_LAYER_COUNT - 1; i++) { expect(wall(), "not before its last layer").toEqual([256, 256]); await turn(); }
    await turn();
    await vi.waitFor(() => expect([wall(), flat()]).toEqual([[1024, 256], [1024, 256]]));
    await vi.waitFor(() => expect(sent.length).toBe(FACADE_KIT_LAYER_COUNT + 1));
    for (let i = 0; i < FACADE_KIT_LAYER_COUNT; i++) await turn();
    await vi.waitFor(() => expect([wall(), flat()]).toEqual([[1024, 1024], [1024, 1024]]));
    expect(sent.slice(0, 3)).toEqual(["1024 0 25165824", "1024 0,1 25165824", "1024 0,1,2 25165824"]); // (three empties the list with each upload)
    expect(materials.building.version).toBe(programs);
    expect(small.length).toBe(2);
    expect(kitTextures(materials.building).walls.every(({ depth }) => depth === FACADE_KIT_LAYER_COUNT)).toBe(true);
    kit.dispose();
  });

  it("the walls keep the small layers when the full ones do not come", async () => {
    fakeDecoder(0);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const materials = createSharedMaterials();
    const kit = loadFacadeTextures(materials, async (path) => { if (path.endsWith(manifest.albedo)) throw new Error("offline"); return read(path); }, { sendLayer: async () => {} });
    expect((await kit.ready).loaded).toBe(true);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(kitTextures(materials.building).walls.map(({ width }) => width)).toEqual([256, 256]);
    warn.mockRestore();
    kit.dispose();
  });
});
