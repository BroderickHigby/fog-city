// Street-detail cells share draws (src/render/street-detail.ts, instance-pool.ts): however many
// cells stream in and out, the layer keeps one InstancedMesh per kind, because every new
// InstancedMesh is a new shader build in the node renderer. Blades share the atlas pages'
// materials. No browser.
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createSharedMaterials } from "../../src/render/materials.ts";
import { FRAME_WORK_MAX_MS, frameWorkBudgetMs } from "../../src/render/frame-budget.ts";
import { STREET_DETAIL_BUDGET_MS, StreetDetailLayer, type StreetDetailOptions } from "../../src/render/street-detail.ts";
import { BladeAtlas, MAX_PAGES, PAGE_ROWS, SignCell } from "../../src/render/street-signs.ts";
import { expectPalmModels, setPalmModels, type PalmModel } from "../../src/render/street-trees.ts";

/** Six cells in a row along x (200 m cells), each with signals, stop signs, signs, shops and a palm. */
function docs(): Record<string, unknown> {
  const xs = [0, 1, 2, 3, 4, 5].map(k => 100 + 200 * k);
  return {
    "w/street-detail.json": { layers: { furniture: "f.json", signs: "s.json", storefronts: "shop.json", trees: "t.json" } },
    "w/f.json": {
      signals: xs.map((x, k) => ({ id: `sig:n${k}:e`, node: `n${k}`, x, z: 100, heading: 0, group: 0, arm: k % 2 ? 6 : 0, ped: Math.PI })),
      stopSigns: xs.map((x, k) => ({ id: `stop:${k}`, node: `m${k}`, x: x + 20, z: 100, heading: 1, allWay: k % 2 === 0 })),
    },
    "w/s.json": {
      corners: xs.map((x, k) => ({ id: `c${k}`, x: x + 30, z: 100, blades: [{ name: `STREET ${k} ST`, heading: 0 }, { name: "MARKET ST", heading: 1.5 }], oneWay: [0] })),
      curb: xs.map((x, k) => ({ id: `curb${k}`, x: x + 40, z: 100, heading: 0, kind: k % 2 ? "tow" : "cleaning" })),
    },
    "w/shop.json": { storefronts: xs.map((x, k) => ({ id: `shop${k}`, x: x + 50, z: 100, heading: 0, category: k % 2 ? "bar" : "barber" })) },
    "w/t.json": { classes: ["broadleaf", "conifer", "palm"], trees: xs.map((x, k) => [k, x + 60, 100, 2, 9]) },
  };
}

function layer(extra: Partial<StreetDetailOptions> = {}): StreetDetailLayer {
  const files = docs();
  return new StreetDetailLayer({ base: "w/", json: async <T>(path: string) => { if (!(path in files)) throw new Error(`absent ${path}`); return files[path] as T; }, ground: () => 2, materials: createSharedMaterials(), ...extra });
}
function settle(l: StreetDetailLayer, x: number, tick = 0): void { for (let i = 0; i < 200; i++) { l.update(x, 100, tick, 0); if (i > 1 && l.settled()) return; } throw new Error("street detail did not settle"); }
function instanced(root: THREE.Object3D): Set<THREE.InstancedMesh> {
  const out = new Set<THREE.InstancedMesh>();
  root.traverse(o => { if ((o as THREE.InstancedMesh).isInstancedMesh) out.add(o as THREE.InstancedMesh); });
  return out;
}

describe("street detail shared draws", () => {
  it("puts signs, signals and trees on the sidewalk, and the paint on the ground", async () => {
    const asked: number[] = [], trees: number[][] = [];
    const l = layer({
      standing: (x) => { asked.push(x); return 2.385; },
      foliage: { setPlacements: (_key, list) => { trees.push(list.map(t => t.y)); }, removePlacements() {} },
    });
    await l.load();
    // Before its cell is built a tree stands on the ground: far off, nothing is worked out for it.
    l.update(-900, 100, 0, 0);
    expect(asked).toEqual([]);
    settle(l, 100);
    expect(asked.length).toBeGreaterThan(0);
    const heights = (name: RegExp): Set<string> => {
      const out = new Set<string>(), m = new THREE.Matrix4();
      for (const mesh of instanced(l.group)) if (name.test(mesh.name)) for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); out.add(m.elements[13]!.toFixed(3)); }
      return out;
    };
    expect([...heights(/^sign posts/)]).toEqual(["2.385"]);
    expect(trees.length).toBeGreaterThan(0);
    l.dispose();
  });

  it("suppresses only the modeled Ferry Building arcades and south-facing passage", async () => {
    const record = { heading: 4.0792, category: "cafe", buildingId: "201006.0000058" };
    const modeled = [
      { ...record, id: "sf-02b32d07912d", x: -1.71, z: 14.21, heading: 4.102 },
      { ...record, id: "sf-057030e91f3b", x: 1.93, z: 19.41, heading: 4.102 },
      { ...record, id: "sf-0e02fc281fcb", x: -6.51, z: 8, heading: 4.1312 },
      { ...record, id: "sf-22f98cb1e37f", x: 5.57, z: 24.61, heading: 4.102 },
      { ...record, id: "sf-2f7009a292e0", x: -12.63, z: .32, heading: 4.0766 },
      { ...record, id: "sf-41961977fe12", x: 9.21, z: 29.81, heading: 4.102 },
      { ...record, id: "sf-368a0fa62050", x: 15.02, z: 29.85, heading: 2.5058 },
      { ...record, id: "along-the-return", x: 12.28, z: 31.59, heading: 2.51 },
      { ...record, id: "sf-7e97e3fb6623", x: 25.9, z: 37.69 },
      { ...record, id: "sf-85d8662cde6c", x: 29, z: 41.9 },
      { ...record, id: "new-tenant-on-arcade", x: 31.5, z: 45 },
      // The remaining seven southern registrations project into the new glass bays.
      { ...record, id: "sf-bd487ba97a0f", x: 38.28, z: 54.55 },
      { ...record, id: "sf-c6d34b657cc1", x: 41.37, z: 58.76 },
      { ...record, id: "sf-d1f4cfa35000", x: 44.47, z: 62.98 },
      { ...record, id: "sf-d823dcb5e6ef", x: 47.56, z: 67.19 },
      { ...record, id: "sf-dc7df8527917", x: 50.66, z: 71.41 },
      { ...record, id: "sf-e493f6288a75", x: 53.75, z: 75.62 },
      { ...record, id: "sf-f99ee919aedc", x: 56.84, z: 79.84, category: "restaurant" },
      { ...record, id: "north-passage", x: -9.97, z: -11.33 },
      { ...record, id: "north-passage-second-tenant", x: -13.05, z: -15.54 },
      { ...record, id: "north-arched-entry", x: -16.14, z: -19.76 },
      { ...record, id: "sf-9230e0c6bfd9", x: -19.23, z: -23.97 },
      { ...record, id: "sf-a3aa712630ba", x: -22.31, z: -28.18 },
      { ...record, id: "sf-b3acafd9204d", x: -25.4, z: -32.4 },
      { ...record, id: "sf-c02fd32987bf", x: -28.49, z: -36.61 },
      { ...record, id: "sf-cf31051e27c6", x: -31.58, z: -40.82 },
      { ...record, id: "sf-d35849eb12dd", x: -34.66, z: -45.04 },
      { ...record, id: "sf-db4518e6d1a7", x: -37.75, z: -49.25 },
      { ...record, id: "sf-e0736508b85a", x: -40.84, z: -53.46 },
      { ...record, id: "sf-e7fbb95ac199", x: -43.93, z: -57.68 },
      { ...record, id: "sf-fe1271e53859", x: -47.01, z: -61.89 },
      { ...record, id: "neighboring-registration-on-pair", x: -34.66, z: -45.04 },
    ];
    const neighbors = [
      { ...record, id: "beyond-north-corner", x: -55.49, z: -73.75 },
      { ...record, id: "across-the-promenade", x: -40.1, z: -45.4 },
      { ...record, id: "different-elevation-heading", x: -12.63, z: .32, heading: 2.51 },
      { ...record, id: "unrelated-building-at-pavilion", buildingId: "other", x: -1.71, z: 14.21 },
      { ...record, id: "beyond-the-west-corner", x: 10.07, z: 33.11, heading: 2.51 },
      { ...record, id: "behind-the-return", x: 16.01, z: 31.12, heading: 2.51 },
      { ...record, id: "sf-e0736508b85a", x: -40.84, z: -53.46, heading: 2.51 },
      { ...record, id: "sf-e0736508b85a", x: -40.84, z: -53.46, buildingId: "other" },
      { ...record, id: "sf-d35849eb12dd", x: -34.66, z: -45.04, heading: 2.51 },
      { ...record, id: "sf-db4518e6d1a7", x: -37.75, z: -49.25, buildingId: "other" },
      { ...record, id: "seventh-bay-other-wall", x: -31.58, z: -40.82, heading: 2.51 },
      { ...record, id: "seventh-bay-other-building", x: -31.58, z: -40.82, buildingId: "other" },
      { ...record, id: "beyond-south-corner", x: 62.79, z: 87.48 },
      { ...record, id: "south-bay-other-wall", x: 38.28, z: 54.55, heading: 2.51 },
      { ...record, id: "south-bay-other-building", x: 56.84, z: 79.84, buildingId: "other" },
      { ...record, id: "pavilion-return", x: 15.02, z: 29.85 },
      { ...record, id: "different-building", buildingId: "other", x: -22.31, z: -28.18 },
      { ...record, id: "north-pavilion-return", x: -12, z: -6.95 },
    ];
    for (const [shops, expected] of [[modeled, 0], [neighbors, neighbors.length]] as const) {
      const files: Record<string, unknown> = {
        "w/street-detail.json": { layers: { storefronts: "shops.json" } },
        "w/shops.json": { storefronts: shops },
      };
      const detail = new StreetDetailLayer({ base: "w/", json: async <T>(key: string) => files[key] as T,
        ground: () => 2, materials: createSharedMaterials() });
      await detail.load();
      settle(detail, 28);
      expect(detail.info().storefronts).toBe(expected);
      detail.dispose();
    }
  });

  it("keeps one InstancedMesh per kind while cells stream in and out", async () => {
    const l = layer();
    await l.load();
    settle(l, 100);
    const first = instanced(l.group), cells = l.info().cellsBuilt;
    expect(cells).toBeGreaterThanOrEqual(3);
    expect(first.size).toBeLessThanOrEqual(l.poolInfo().meshes);
    // Each kind holds every built cell's instances: one signal pole or mast per cell.
    const signals = [...first].filter(m => m.name === "signal poles" || m.name === "signal mast poles").reduce((n, m) => n + m.count, 0);
    expect(signals).toBe(l.info().signals);
    settle(l, 1100);
    settle(l, 100);
    const again = instanced(l.group);
    expect(l.info().cellsBuilt).toBeGreaterThanOrEqual(cells);
    // The same mesh objects: no new InstancedMesh, so no new shader build.
    for (const mesh of again) expect(first.has(mesh)).toBe(true);
    expect(l.poolInfo().grown).toBe(0);
    l.dispose();
  });

  it("builds a cell whose edge is exactly the reach away, as the scan over every cell did", async () => {
    // One signal and one palm in cell (0, 0), x 0..200. From x = 650 the cell is 450 m away
    // (NEAR_M) and from x = 1500 it is 1300 m (the trees' reach): both are in reach.
    const files: Record<string, unknown> = {
      "w/street-detail.json": { layers: { furniture: "f.json", trees: "t.json" } },
      "w/f.json": { signals: [{ id: "sig:n0:e", node: "n0", x: 100, z: 100, heading: 0, group: 0, arm: 0, ped: Math.PI }], stopSigns: [] },
      "w/t.json": { classes: ["palm"], trees: [[1, 100, 100, 0, 9]] },
    };
    const l = new StreetDetailLayer({ base: "w/", json: async <T>(path: string) => files[path] as T, ground: () => 2, materials: createSharedMaterials() });
    await l.load();
    settle(l, 650);
    expect(l.info()).toMatchObject({ cellsBuilt: 1, signals: 1, palms: 1 });
    settle(l, 1500);
    expect(l.info()).toMatchObject({ cellsBuilt: 0, palms: 1 });
    l.dispose();
  });

  it("draws the crossings of the cells near the viewer from their records, which stay as they came", async () => {
    const crossing = (id: string, x: number) => ({ id, x, z: 100, k: "residential", ring: [-9, -9, 9, -9, 9, 9, -9, 9], legs: [["c1", 0, -1, 0, 0, 5.5, 9.1, "c", 6.1, 9.1, 0, 0, 0]] });
    const records = [crossing("n1", 100), { id: "n3", x: 100, z: 100, k: "residential", legs: [] }, crossing("n2", 2100)], before = structuredClone(records);
    const files: Record<string, unknown> = { "w/street-detail.json": { layers: { markings: "m.json" } }, "w/m.json": { junctions: records } };
    const l = new StreetDetailLayer({ base: "w/", json: async <T>(path: string) => files[path] as T, ground: () => 2, materials: createSharedMaterials() });
    await l.load();
    expect(l.info()).toMatchObject({ junctions: 2, patches: 0 }); // (one record has no outline)
    for (const x of [100, 2100, 100]) {
      settle(l, x);
      expect(l.info()).toMatchObject({ cellsBuilt: 1, patches: 1, crosswalks: 1 });
      const patch = l.group.children.find(o => o.name.startsWith("junctions ")) as THREE.Mesh, box = new THREE.Box3().setFromObject(patch);
      expect([box.min.x, box.max.x, box.min.z, box.max.z]).toEqual([x - 9, x + 9, 91, 109]);
    }
    expect(records).toEqual(before);
    l.dispose();
  });

  it("keeps the palms that stand there until their better version is drawn, and never a palm that was knocked down", async () => {
    const files = docs(), waits: { roots: THREE.Object3D[]; leave: () => void }[] = [];
    const l = new StreetDetailLayer({ base: "w/", json: async <T>(path: string) => files[path] as T, ground: () => 2, materials: createSharedMaterials(),
      whenDrawn: (roots, leave) => { waits.push({ roots, leave }); } });
    const palms = (name: string): number => [...instanced(l.group)].reduce((n, m) => n + (m.name.startsWith(name) ? m.count : 0), 0);
    const part = new THREE.BoxGeometry(1, 1.5, 1), mat = (): THREE.Material => new THREE.MeshStandardMaterial();
    const model = (): PalmModel => ({ crown: part, crownMat: mat(), base: part, seg: part, trunkMat: mat(), segHeight: 1.5, baseHeight: 1, taper: .98, crownMaxY: 2.4, crownSpan: 7, segYawSteps: 0 });
    const set = [0, 1, 2].map(() => [0, 1, 2].map(model));
    await l.load();
    settle(l, 500);
    const plain = palms("palm crowns");
    expect(plain).toBe(6);
    expect(waits).toHaveLength(0);
    try {
      setPalmModels({ feather: set, fan: set });
      l.update(500, 100, 0, 0);
      expect(waits).toHaveLength(6);
      expect(waits.every(w => w.roots.length > 0 && w.roots.every(o => o.name.startsWith("palm ") && o.parent !== null))).toBe(true);
      expect([palms("palm crowns"), palms("palm crown f")]).toEqual([6, 6]);
      expect(l.topple({ id: "tree:0", x: 160, z: 100 }, 1, 0)).toBe(true);
      settle(l, 500);
      expect([palms("palm crowns"), palms("palm crown f")]).toEqual([5, 6]); // (the sixth lies on the ground)
      for (const w of waits) w.leave();
      l.update(500, 100, 0, 0);
      expect([palms("palm crowns"), palms("palm crown f")]).toEqual([0, 6]);
    } finally { setPalmModels(null); l.dispose(); }
  });

  it("places no palm while the palm files are on their way, then the palms of the files, and the plain ones when a file fails", async () => {
    const part = new THREE.BoxGeometry(1, 1.5, 1), mat = (): THREE.Material => new THREE.MeshStandardMaterial();
    const model = (): PalmModel => ({ crown: part, crownMat: mat(), base: part, seg: part, trunkMat: mat(), segHeight: 1.5, baseHeight: 1, taper: .98, crownMaxY: 2.4, crownSpan: 7, segYawSteps: 0 });
    const set = [0, 1, 2].map(() => [0, 1, 2].map(model));
    for (const [arrives, crowns] of [[{ feather: set, fan: set }, [0, 6]], [null, [6, 0]]] as const) {
      expectPalmModels();
      const l = layer({ whenDrawn: (_roots, leave) => leave() });
      const palms = (name: string): number => [...instanced(l.group)].reduce((n, m) => n + (m.name.startsWith(name) ? m.count : 0), 0);
      try {
        await l.load();
        settle(l, 500);
        expect(palms("palm ")).toBe(0);
        expect(l.info().palms).toBe(6); // they are due, so the street knows them
        expect(l.settled()).toBe(true);
        setPalmModels(arrives);
        expect(l.settled()).toBe(false); // (the photo waits until they stand)
        settle(l, 500);
        expect(l.settled()).toBe(true);
        expect([palms("palm crowns"), palms("palm crown f")]).toEqual(crowns);
        expect(l.info().palms).toBe(6);
      } finally { setPalmModels(null); l.dispose(); }
    }
  });

  it("builds a cell a part per step under a spent budget, and a drop mid-build frees what was made", async () => {
    const l = layer();
    await l.load();
    const parts = (): number => l.poolInfo().instances;
    // Zero budget: each update makes one part of the nearest cell (furniture, signs, shops).
    l.update(100, 100, 0, 0);
    const afterOne = parts();
    expect(afterOne).toBeGreaterThan(0);
    expect(l.info()).toMatchObject({ cellsBuilt: 1, signals: 1, signPosts: 0, storefronts: 0 });
    l.update(100, 100, 0, 0);
    expect(l.info()).toMatchObject({ cellsBuilt: 1, signPosts: 1, storefronts: 0 });
    // The camera leaves before the cell is finished: the cell and its parts are dropped, and
    // the half-built cell makes no more parts.
    l.update(5000, 100, 0, 0);
    expect(l.info()).toMatchObject({ cellsBuilt: 0, signals: 0, signPosts: 0, storefronts: 0 });
    for (let i = 0; i < 10; i++) l.update(5000, 100, 0, 0);
    expect(l.poolInfo().instances).toBe(0);
    expect(l.settled()).toBe(true);
    l.dispose();
  });

  it("gives the grass what is left of the one frame budget", async () => {
    const l = layer();
    await l.load();
    const budgets: number[] = [];
    const update = l.grass.update.bind(l.grass);
    l.grass.update = (x: number, z: number, budgetMs?: number): void => { budgets.push(budgetMs ?? Infinity); update(x, z, budgetMs); };
    for (let i = 0; i < 20; i++) l.update(100, 100, 0, 4);
    expect(budgets).toHaveLength(20);
    expect(budgets.every(b => b >= 0 && b <= 4)).toBe(true);
    l.update(100, 100, 0, 0);
    expect(budgets.at(-1)).toBe(0);
    l.dispose();
  });

  it("frees its own atlas pages with the layer, and draws blank blades once every row is taken", async () => {
    const l = layer();
    await l.load();
    settle(l, 100);
    const materials = new Set<THREE.Material>();
    l.group.traverse(o => { if (o.name === "street-name blades") materials.add((o as THREE.Mesh).material as THREE.Material); });
    const disposed = vi.fn();
    for (const m of materials) m.addEventListener("dispose", disposed);
    l.dispose();
    expect(disposed).toHaveBeenCalledTimes(materials.size);

    const atlas = new BladeAtlas(null);
    for (let i = 0; i < PAGE_ROWS * MAX_PAGES; i++) atlas.acquire(`TAKEN ${i}`);
    const cell = new SignCell([{ id: "c", x: 0, z: 0, blades: [{ name: "NEW ST", heading: 0 }], oneWay: [] }], [], () => 0, undefined, atlas);
    const blades: THREE.Mesh[] = [];
    cell.group.traverse(o => { if (o.name === "street-name blades") blades.push(o as THREE.Mesh); });
    expect(cell.blades).toBe(1);
    expect(blades.map(b => b.material)).toEqual([atlas.blank()]);
    cell.dispose(); atlas.dispose();
  });

  it("lights pooled signal lenses from the sim tick", async () => {
    const l = layer();
    await l.load();
    settle(l, 100, 0);
    const lenses = [...instanced(l.group)].find(m => m.name === "signal lenses")!;
    const c = new THREE.Color();
    let lit = 0;
    for (let i = 0; i < lenses.count; i++) { lenses.getColorAt(i, c); if (c.r + c.g + c.b > .5) lit++; }
    // Each head shows one aspect and each ped head one of walk/hand.
    expect(lit).toBeGreaterThan(0);
    l.dispose();
  });

  it("draws every cell's blades with the shared atlas pages' materials", async () => {
    const l = layer();
    await l.load();
    settle(l, 1100);
    const materials = new Set<THREE.Material>();
    l.group.traverse(o => { if (o.name === "street-name blades") materials.add((o as THREE.Mesh).material as THREE.Material); });
    expect(materials.size).toBeGreaterThan(0);
    expect(materials.size).toBeLessThanOrEqual(2);
    expect(l.info().blades).toBe(2 * l.info().signPosts);
    l.dispose();
  });
});

describe("street-name atlas", () => {
  it("draws a name once, shares its row, and reuses the oldest free row first", () => {
    const atlas = new BladeAtlas(null);
    const a = atlas.acquire("A ST")!, again = atlas.acquire("A ST")!;
    expect(again).toBe(a);
    expect(atlas.drawn).toBe(1);
    const names = Array.from({ length: PAGE_ROWS * MAX_PAGES - 1 }, (_, i) => `N${i}`);
    const slots = names.map(n => atlas.acquire(n)!);
    expect(atlas.pageCount).toBe(MAX_PAGES);
    expect(atlas.acquire("FULL")).toBeNull();
    atlas.release(slots[5]!); atlas.release(slots[2]!);
    const reused = atlas.acquire("NEW ST")!;
    expect([reused.page, reused.row]).toEqual([slots[5]!.page, slots[5]!.row]);
    // "A ST" was acquired twice: one release leaves it held, so it is not reused.
    atlas.release(a);
    expect(atlas.acquire("B ST")).toMatchObject({ page: slots[2]!.page, row: slots[2]!.row });
    expect(atlas.material(0)).toBe(atlas.material(0));
  });
});

describe("street detail frame budget", () => {
  it("is the fixed budget at playable frame rates and a tenth of a slow frame, capped", () => {
    const budget = (s: number): number => frameWorkBudgetMs(s, STREET_DETAIL_BUDGET_MS);
    expect(budget(1 / 60)).toBe(STREET_DETAIL_BUDGET_MS);
    expect(budget(1 / 25)).toBe(STREET_DETAIL_BUDGET_MS);
    expect(budget(0.5)).toBe(50);
    expect(budget(1)).toBe(FRAME_WORK_MAX_MS);
    // A tab left hidden for a minute, or the first frame (0), never asks for more than the cap or less than the base.
    expect(budget(60)).toBe(FRAME_WORK_MAX_MS);
    expect(budget(0)).toBe(STREET_DETAIL_BUDGET_MS);
    expect(budget(Number.NaN)).toBe(STREET_DETAIL_BUDGET_MS);
  });
});

describe("street detail reload", () => {
  it("reads the citywide records after the start-area ones and keeps the unchanged built cells", async () => {
    const full = docs();
    const start = structuredClone(full) as Record<string, Record<string, unknown[]>>;
    // The start-area tables (waterfront/load-time/start-area.mjs): only the first three cells' records.
    for (const [file, key] of [["w/f.json", "signals"], ["w/f.json", "stopSigns"], ["w/s.json", "corners"], ["w/s.json", "curb"]] as const)
      start[file]![key] = start[file]![key]!.filter(r => (r as { x: number }).x < 600);
    start["w/t.json"]!.trees = start["w/t.json"]!.trees!.filter(t => (t as number[])[1]! < 600);
    let files: Record<string, unknown> = start;
    const json = async <T>(path: string) => files[path] as T;
    const l = new StreetDetailLayer({ base: "w/", json, ground: () => 2, materials: createSharedMaterials() });
    await l.load();
    settle(l, 100);
    const kept = [...l.group.children];
    files = full;
    await l.reload();
    settle(l, 100);
    for (const o of kept) expect(l.group.children).toContain(o); // built near cells stayed
    settle(l, 1100);
    const fresh = layer();
    await fresh.load();
    settle(fresh, 100);
    settle(fresh, 1100);
    expect(l.info()).toEqual(fresh.info());
  });

  it("is settled only when nothing near is missing (the loading picture waits for it), and stays so while it reads again", async () => {
    const files = docs(), signs = structuredClone(files["w/s.json"]) as { corners: { x: number }[] };
    let arrive: Array<() => void> = [];
    const json = <T>(path: string) => new Promise<T>(done => arrive.push(() => done(files[path] as T)));
    /** Every file asked for arrives, one after the other. */
    const all = async (work: Promise<void>) => { let over = false; void work.then(() => { over = true; }); while (!over) { arrive.splice(0).forEach(go => go()); await Promise.resolve(); } };
    const l = new StreetDetailLayer({ base: "w/", json, ground: () => 2, materials: createSharedMaterials() });
    const loading = l.load();
    l.update(100, 100);
    expect(l.settled()).toBe(false); // the records are still on the way
    await all(loading);
    expect(l.settled()).toBe(false); // they are here, but no cell of them is looked for yet
    settle(l, 100);
    const posts = l.info().signPosts;
    // The citywide tables: one post more in the first cell.
    signs.corners.push({ ...signs.corners[0]!, x: 135 });
    files["w/s.json"] = signs;
    const again = l.reload();
    l.update(100, 100);
    expect(l.settled()).toBe(true); // what stood still stands
    await all(again);
    expect(l.settled()).toBe(false); // the changed cell is taken down
    settle(l, 100);
    expect(l.info().signPosts).toBe(posts + 1);
  });
});
