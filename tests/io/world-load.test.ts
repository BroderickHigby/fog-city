// The shared world loader (src/io/world-load.ts), the start of every boot: which files it asks
// for, the order the tiles come back in, and that a file the manifest names which cannot be
// read stops the load with its name (a client must never run a different world beside its
// peers). The data layers have their own files beside this one (parking-world, traffic-signals-
// world, landmark-world, tests/ui/world-loader). No network: a stand-in asset layer.
import { describe, expect, it } from "vitest";
import { encodeWorldColliders, type WorldColliders } from "../../pipeline/lib/world-colliders.ts";
import type { Assets } from "../../src/io/assets.ts";
import { assembleWorldFiles, buildLoadedWorld, loadStreetProps, loadWorldFiles, type WorldManifestLike } from "../../src/io/world-load.ts";
import type { RoadsFile } from "../../src/sim/roads.ts";
import { circleBlocked, groundHeight, type TileCollider } from "../../src/sim/world.ts";

const S = 51;
/** A flat 500 m tile at `height`, one 20 m block in its middle. */
function packTile(ix: number, iz: number, height: number): WorldColliders["tiles"][number] {
  const x = ix * 500 + 240, z = iz * 500 + 240;
  return {
    tileId: `t${ix}_${iz}`, ix, iz,
    ground: { x0: ix * 500, z0: iz * 500, cellSizeM: 10, nx: S, nz: S, heights: Array.from({ length: S * S }, () => height), water: Array.from({ length: S * S }, () => 0) },
    buildings: [{ id: `201006.000000${ix + 1}`, footprint: [[x, z], [x + 20, z], [x + 20, z + 20], [x, z + 20]], baseY: height, topY: height + 12 }],
  };
}
const tiles = [packTile(0, 0, 3), packTile(1, 0, 7)];
const pack = encodeWorldColliders({ origin: { lat: 37.7955, lon: -122.3937 }, tileSizeM: 500, tiles });
const jsonTile = (t: WorldColliders["tiles"][number]): TileCollider => ({ tileId: t.tileId, ground: t.ground, buildings: t.buildings });
const roads: RoadsFile = {
  version: 1,
  nodes: [{ id: "a", x: 100, z: 100 }, { id: "b", x: 400, z: 100 }],
  edges: [{ id: "ab", a: "a", b: "b", kind: "residential", lanes: 2, oneway: false, points: [[100, 100], [400, 100]] }],
};
const spawn = { x: 100, z: 100, heading: 0 };
const entries = tiles.map((t) => ({ id: t.tileId, collider: `${t.tileId}.collider.json` }));

/** Files by path under tiles/w/; `delay` holds a JSON answer back by that many microtask turns. */
function assetsOf(files: Record<string, unknown>, delay: Record<string, number> = {}): Assets & { asked: string[] } {
  const asked: string[] = [];
  const get = async (path: string): Promise<unknown> => {
    asked.push(path);
    for (let i = 0; i < (delay[path] ?? 0); i++) await Promise.resolve();
    if (!(path in files)) throw new Error(`HTTP 404 for ${path}`);
    return files[path];
  };
  return {
    asked, mode: "loose", defaultWorld: null, worlds: null, has: (path) => path in files,
    json: async <T>(path: string): Promise<T> => (await get(path)) as T,
    bytes: async (path) => (await get(path)) as Uint8Array,
  };
}

describe("loading a world's files", () => {
  it("reads the tiles in manifest order whatever order their files arrive in, and asks for nothing the manifest does not name", async () => {
    const manifest: WorldManifestLike = { spawn, tiles: entries, roads: "roads.json" };
    const assets = assetsOf({
      "tiles/w/manifest.json": manifest, "tiles/w/roads.json": roads,
      "tiles/w/t0_0.collider.json": jsonTile(tiles[0]!), "tiles/w/t1_0.collider.json": jsonTile(tiles[1]!),
    }, { "tiles/w/t0_0.collider.json": 6 });
    const files = await loadWorldFiles(assets, "w");
    expect(files.colliders).toBe("json");
    expect(files.tiles.map((t) => t.tileId)).toEqual(["t0_0", "t1_0"]);
    expect(files.roads).toBe(roads);
    expect(files.boundary).toBeNull();
    expect(files.streetProps).toBeNull();
    // street-detail.json is optional (the dev worlds have none), so it is asked for and may be missing.
    expect([...assets.asked].sort()).toEqual([
      "tiles/w/manifest.json", "tiles/w/roads.json", "tiles/w/street-detail.json", "tiles/w/t0_0.collider.json", "tiles/w/t1_0.collider.json",
    ]);
  });

  it("boots from the collider pack alone when the manifest names one, into the same world as the per-tile JSON", async () => {
    const manifest: WorldManifestLike = { spawn, tiles: entries, worldColliders: "world.colliders.bin", roads: "roads.json" };
    const assets = assetsOf({ "tiles/w/manifest.json": manifest, "tiles/w/roads.json": roads, "tiles/w/world.colliders.bin": pack });
    const files = await loadWorldFiles(assets, "w");
    expect(files.colliders).toBe("pack");
    expect(assets.asked.filter((p) => p.endsWith(".collider.json"))).toEqual([]);
    const packed = buildLoadedWorld(files);
    const loose = buildLoadedWorld(assembleWorldFiles({ ...manifest, worldColliders: undefined }, { json: tiles.map(jsonTile) }, roads, null));
    for (const world of [packed, loose]) {
      expect(groundHeight(world, 100, 100)).toBe(3);
      expect(groundHeight(world, 700, 100)).toBe(7);
      expect(circleBlocked(world, 250, 250, 1)).toBe(true); // the first tile's block
      expect(circleBlocked(world, 750, 250, 1)).toBe(true); // the second tile's
      expect(circleBlocked(world, 100, 100, 1)).toBe(false); // the spawn, on the road
      expect(world.roads?.edges.map((e) => e.id)).toEqual(["ab"]);
    }
  });

  it("refuses a collider pack that does not hold exactly the manifest's tiles, in order", () => {
    const m = (ids: string[]): WorldManifestLike => ({ spawn, worldColliders: "world.colliders.bin", tiles: ids.map((id) => ({ id, collider: `${id}.collider.json` })) });
    expect(assembleWorldFiles(m(["t0_0", "t1_0"]), { pack }, null, null).tiles).toHaveLength(2);
    expect(() => assembleWorldFiles(m(["t0_0"]), { pack }, null, null)).toThrow("collider pack world.colliders.bin: its 2 tiles are not the manifest's 1");
    expect(() => assembleWorldFiles(m(["t0_0", "t1_0", "t2_0"]), { pack }, null, null)).toThrow("its 2 tiles are not the manifest's 3");
    expect(() => assembleWorldFiles(m(["t1_0", "t0_0"]), { pack }, null, null)).toThrow("are not the manifest's 2");
    expect(() => assembleWorldFiles(m(["t0_0", "t9_9"]), { pack }, null, null)).toThrow("are not the manifest's 2");
  });

  it.each([
    ["collider pack", { worldColliders: "world.colliders.bin" }, "collider pack world.colliders.bin: HTTP 404"],
    ["road graph", { roads: "roads.json" }, "road graph roads.json: HTTP 404"],
    ["boundary", { layers: { boundary: "boundary.json" } }, "boundary boundary.json: HTTP 404"],
    ["sidewalk layer", { layers: { sidewalks: "sidewalks.json" } }, "sidewalk layer sidewalks.json: HTTP 404"],
    ["transit layer", { layers: { transit: "muni.json" } }, "transit layer muni.json: HTTP 404"],
  ] as const)("stops the boot, naming the file, when the manifest's %s cannot be read", async (_what, extra, message) => {
    const manifest: WorldManifestLike = { spawn, tiles: [], ...extra };
    await expect(loadWorldFiles(assetsOf({ "tiles/w/manifest.json": manifest }), "w")).rejects.toThrow(message);
  });

  it("stops the boot when the manifest or one tile's collider is missing, rather than starting with a hole in the city", async () => {
    await expect(loadWorldFiles(assetsOf({}), "w")).rejects.toThrow("tiles/w/manifest.json");
    const manifest: WorldManifestLike = { spawn, tiles: entries };
    const assets = assetsOf({ "tiles/w/manifest.json": manifest, "tiles/w/t0_0.collider.json": jsonTile(tiles[0]!) });
    await expect(loadWorldFiles(assets, "w")).rejects.toThrow("tiles/w/t1_0.collider.json");
  });
});

describe("street props a car can hit (street-detail.json)", () => {
  const trees = { classes: ["plane"], trees: [[7, 10, 20, 0, 6.5]] as [number, number, number, number, number][] };
  const furniture = { signals: [{ id: "signal:1", x: 30, z: 40 }], stopSigns: [{ id: "stop:1", x: 50, z: 60 }] };
  const signs = { corners: [{ id: "corner:1", x: 70, z: 80 }], curb: [{ id: "curb:1", x: 90, z: 95 }] };
  const index = { layers: { trees: "street-trees.json", furniture: "street-furniture.json", signs: "street-signs.json" } };

  it("gives every tree, signal and sign its own id and place, and reaches the built world", async () => {
    const assets = assetsOf({
      "tiles/w/manifest.json": { spawn, tiles: [] } satisfies WorldManifestLike, "tiles/w/street-detail.json": index,
      "tiles/w/street-trees.json": trees, "tiles/w/street-furniture.json": furniture, "tiles/w/street-signs.json": signs,
    });
    const files = await loadWorldFiles(assets, "w");
    expect(files.streetProps).toEqual([
      { id: "tree:7", kind: "tree", x: 10, z: 20, height: 6.5 },
      { id: "signal:1", kind: "signal", x: 30, z: 40 },
      { id: "stop:1", kind: "sign", x: 50, z: 60 },
      { id: "corner:1", kind: "sign", x: 70, z: 80 },
      { id: "curb:1", kind: "sign", x: 90, z: 95 },
    ]);
    expect((buildLoadedWorld(files) as { props?: unknown }).props).toBe(files.streetProps);
  });

  it("is absent without an index, takes only the layers the index names, and fails on a named layer that is missing", async () => {
    expect(await loadStreetProps(assetsOf({}), "tiles/w/")).toBeNull();
    expect(await loadStreetProps(assetsOf({ "tiles/w/street-detail.json": {} }), "tiles/w/")).toBeNull();
    const some = assetsOf({ "tiles/w/street-detail.json": { layers: { furniture: "street-furniture.json" } }, "tiles/w/street-furniture.json": furniture });
    expect((await loadStreetProps(some, "tiles/w/"))!.map((p) => p.id)).toEqual(["signal:1", "stop:1"]);
    expect(some.asked).toEqual(["tiles/w/street-detail.json", "tiles/w/street-furniture.json"]);
    const broken = assetsOf({ "tiles/w/street-detail.json": index, "tiles/w/street-trees.json": trees, "tiles/w/street-furniture.json": furniture });
    await expect(loadStreetProps(broken, "tiles/w/")).rejects.toThrow("street-detail layer street-signs.json: HTTP 404");
  });
});
