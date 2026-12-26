import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { FarLayer, type FarCell } from "../../src/render/far-layer.ts";
import { selectFarCells, softwareFarBudget } from "../../src/render/far-selection.ts";
import type { Manifest } from "../../src/render/types.ts";

const cells: FarCell[] = [
  { id: "east", glb: "east.glb", bbox: [1000, -50, 1100, 50] },
  { id: "home", glb: "home.glb", bbox: [-50, -50, 50, 50] },
  { id: "west", glb: "west.glb", bbox: [-1100, -50, -1000, 50] },
];
const manifest = { version: 1, tileSizeM: 500, tiles: [], far: cells } as unknown as Manifest;
function model(): GLTF {
  const scene = new THREE.Group();
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0.2, 0, 0.2, 0.8, 0, 0.2, 0.2, 1, 0.8], 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial()));
  return { scene } as unknown as GLTF;
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe("software far-city budget", () => {
  it("opts down only recognized software devices and preserves normal GPU quality", () => {
    for (const name of ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))", "llvmpipe (LLVM 15.0)", "Microsoft Basic Render Driver"]) {
      const budget = softwareFarBudget(name)!;
      expect(budget, name).toBeDefined();
      // A real bound: a finite view radius, cells kept a little past it (no load/drop flicker at the edge), a finite cell count.
      expect(budget.radius).toBeGreaterThan(0); expect(Number.isFinite(budget.retainRadius)).toBe(true);
      expect(budget.retainRadius).toBeGreaterThan(budget.radius);
      expect(Number.isInteger(budget.maxCells) && budget.maxCells > 0).toBe(true);
    }
    for (const name of ["ANGLE (NVIDIA GeForce RTX 4060)", "Apple M3", "AMD Radeon", "Intel Iris Xe", "WebKit WebGL", ""]) expect(softwareFarBudget(name)).toBeUndefined();
    expect(selectFarCells(cells, 0, 0).map(c => c.id)).toEqual(["home", "east", "west"]);
    expect(selectFarCells(cells, 1050, 0, 200).map(c => c.id)).toEqual(["east"]);
  });

  it("travels between regions, releases the old geometry and keeps the current queue bounded", async () => {
    const requested: string[] = [], released: string[] = [];
    const layer = new FarLayer({ manifest, base: "/", budget: { radius: 200, retainRadius: 300, maxCells: 1 }, load: async url => {
      requested.push(url);
      const gltf = model();
      (gltf.scene.children[0] as THREE.Mesh).geometry.addEventListener("dispose", () => released.push(url));
      return gltf;
    } });
    layer.start(); await flush();
    expect(requested).toEqual(["/home.glb"]);
    expect(layer.info()).toMatchObject({ loaded: 1, triangles: 1, radius: 200, queued: 0, loading: 0 });
    layer.update(1050, 0); await flush();
    expect(requested).toEqual(["/home.glb", "/east.glb"]);
    expect(released).toContain("/home.glb");
    expect(layer.group.children.map(child => child.name)).toEqual(["far:east"]);
    expect(layer.info()).toMatchObject({ loaded: 1, triangles: 1 });
    expect(layer.settled()).toBe(true);
    layer.dispose(); expect(released).toContain("/east.glb");
  });

  it("keeps the full skyline without the software budget", async () => {
    const requested: string[] = [];
    const layer = new FarLayer({ manifest, base: "/", maxConcurrent: 1, load: async url => { requested.push(url); return model(); } });
    layer.start(); await flush();
    expect(requested).toEqual(["/home.glb", "/east.glb", "/west.glb"]);
    layer.update(100000, 0);
    expect(layer.info()).toMatchObject({ loaded: 3, triangles: 3, radius: null });
    layer.dispose();
  });

  it("loads the region of a place chosen on the map too, and lets it go when it is called off", async () => {
    const requested: string[] = [];
    const layer = new FarLayer({ manifest, base: "/", budget: { radius: 200, retainRadius: 300, maxCells: 1 }, load: async url => { requested.push(url); return model(); } });
    layer.start(); await flush();
    layer.expect({ x: 1050, z: 0, radius: 200 }); layer.update(0, 0); await flush();
    expect(requested).toEqual(["/home.glb", "/east.glb"]);
    expect(layer.settledWithin(0, 0, 200)).toBe(true);
    layer.update(1050, 0); layer.expect(null); // (the jump there: nothing to load)
    expect(layer.settledWithin(1050, 0, 200)).toBe(true);
    layer.update(1050, 0); await flush();
    expect(requested).toHaveLength(2);
    expect(layer.group.children.map(child => child.name)).toEqual(["far:east"]);
    layer.expect({ x: -1050, z: 0, radius: 200 }); layer.update(1050, 0); await flush();
    layer.expect(null); layer.update(1050, 0);
    expect(layer.group.children.map(child => child.name)).toEqual(["far:east"]);
    layer.dispose();
  });

  it("asks for three times as many cells at once while a place is chosen on the map (issue 492)", () => {
    const requested: string[] = [];
    const layer = new FarLayer({ manifest, base: "/", maxConcurrent: 1, budget: { radius: 200, retainRadius: 300, maxCells: 1 }, load: url => { requested.push(url); return new Promise(() => {}); } });
    layer.start();
    expect(requested).toEqual(["/home.glb"]);
    layer.expect({ x: 1050, z: 0, radius: 200 }); layer.update(0, 0);
    expect(requested).toEqual(["/home.glb", "/east.glb"]);
    layer.dispose();
  });

  it("discards an obsolete in-flight region when the camera moves", async () => {
    let resolveHome!: (gltf: GLTF) => void;
    const layer = new FarLayer({ manifest, base: "/", maxConcurrent: 1, budget: { radius: 200, retainRadius: 300, maxCells: 1 }, load: url => url === "/home.glb" ? new Promise(resolve => { resolveHome = resolve; }) : Promise.resolve(model()) });
    layer.start(); layer.update(1050, 0);
    resolveHome(model()); await flush();
    expect(layer.group.children.map(child => child.name)).toEqual(["far:east"]);
    expect(layer.info().loaded).toBe(1);
    layer.dispose();
  });
  it("says when the cells near the viewer are in, before the whole skyline is", async () => {
    let resolveWest!: (gltf: GLTF) => void;
    const layer = new FarLayer({ manifest, base: "/", load: url => url === "/west.glb" ? new Promise(resolve => { resolveWest = resolve; }) : Promise.resolve(model()) });
    expect(layer.settledWithin(0, 0, 500)).toBe(false); // (not started)
    layer.start(); await flush();
    expect(layer.settled()).toBe(false);
    expect(layer.settledWithin(0, 0, 500)).toBe(true);
    expect(layer.settledWithin(0, 0, 1000)).toBe(false);
    resolveWest(model()); await flush();
    expect(layer.settledWithin(0, 0, 1000)).toBe(true);
    layer.dispose();
  });

  it("takes hulls out of cells that are already built", async () => {
    const layer = new FarLayer({ manifest, base: "/", load: async () => model() });
    layer.start(); await flush();
    expect(layer.info().triangles).toBe(3);
    let seen = 0;
    layer.refilter((geo) => { seen++; return seen === 1 ? geo.clone().setIndex([]) : null; });
    expect(seen).toBe(3);
    expect(layer.info().triangles).toBe(2);
    layer.dispose();
  });
});
