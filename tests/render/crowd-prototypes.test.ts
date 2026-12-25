// One parsed copy of each crowd body file for the whole page (src/render/crowd-prototypes.ts): the
// sidewalk crowd and the park people must not fetch and parse the same 2 MB file twice.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { CROWD_FILES } from "../../src/render/crowd-humans.ts";
import { crowdPrototype } from "../../src/render/crowd-prototypes.ts";
import { PlayerBodies } from "../../src/render/player-body.ts";

const FILE = CROWD_FILES[0]!;
const read = vi.fn(async () => new Uint8Array());
const gltf = (): GLTF => ({ scene: new THREE.Group(), animations: [] }) as unknown as GLTF;

beforeEach(() => {
  vi.stubGlobal("self", globalThis);
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_url, loaded) => {
    const texture = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1) as unknown as THREE.Texture<HTMLImageElement>;
    queueMicrotask(() => loaded?.(texture));
    return texture;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("crowd prototypes", () => {
  it("parses a file once for everybody, also while it is still being parsed", async () => {
    const load = vi.fn(async () => gltf());
    const [a, b] = await Promise.all([crowdPrototype("a.glb", read, load), crowdPrototype("a.glb", read, load)]);
    const c = await crowdPrototype("a.glb", read, load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(b.gltf.scene).toBe(a.gltf.scene);
    expect(c.gltf.scene).toBe(a.gltf.scene);
    expect([a.release(), a.release(), b.release(), c.release()]).toEqual([false, false, false, true]);
    (await crowdPrototype("a.glb", read, load)).release();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("forgets a failed load, so the file can be tried again", async () => {
    const load = vi.fn(async () => gltf()).mockRejectedValueOnce(new Error("offline"));
    await expect(crowdPrototype("b.glb", read, load)).rejects.toThrow("offline");
    (await crowdPrototype("b.glb", read, load)).release();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("a download that hangs for one crowd does not hold up another", async () => {
    void crowdPrototype("c.glb", () => new Promise(() => {}), async () => gltf());
    expect((await crowdPrototype("c.glb", read, async () => gltf())).release()).toBe(true);
  });

  it("the sidewalk crowd wears the copy park people already loaded, and leaves it alive for them", async () => {
    const asked: string[] = [];
    const bytes = async (path: string): Promise<Uint8Array> => {
      asked.push(path);
      return new Uint8Array(readFileSync(new URL(`../../public/${path}`, import.meta.url)));
    };
    const first = await PlayerBodies.load(bytes, false, FILE, { compactCrowd: true });
    const second = await PlayerBodies.load(bytes, false, FILE, { compactCrowd: true });
    const park = await crowdPrototype(FILE, read, async () => { throw new Error("parsed twice"); });
    expect(asked.filter(path => path === FILE)).toHaveLength(1);
    const freed = vi.fn();
    park.gltf.scene.traverse(object => { if ((object as THREE.Mesh).isMesh) (object as THREE.Mesh).geometry.addEventListener("dispose", freed); });
    first.dispose(); second.dispose();
    expect(freed).not.toHaveBeenCalled();
    expect(park.release()).toBe(true);
  });

  it("park people ask for the shared copy by the same name", () => {
    const source = readFileSync(new URL("../../waterfront/park-life/near-bodies.js", import.meta.url), "utf8");
    expect(source).toContain("crowdPrototype(url,");
  });
});
