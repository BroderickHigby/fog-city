import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { addPalms, buildPalms, currentPalmModels, palmModelsAreDue, palmTier, palmTierKey, setPalmModels, PALM_TIER_M, type PalmModel, type PalmModelSet } from "../../src/render/street-trees.ts";
import { LocalInstances } from "../../src/render/instance-pool.ts";
import { addLeafShading, loadPalmModels, palmFiles, palmNearTierReady, palmTiersSeen, PALM_LEAF_U_MAX } from "../../src/render/palm-models.ts";

/** A stand-in for the GLB palms: a crown box from y -1.8 to 2.4, 7 m across; 1 m flare; 1.5 m segments. */
function fakeSet(): PalmModelSet {
  const crown = new THREE.BoxGeometry(7, 4.2, 7).translate(0, 0.3, 0);
  crown.computeBoundingBox();
  const base = new THREE.CylinderGeometry(0.2, 0.3, 1, 8).translate(0, 0.5, 0);
  const seg = new THREE.CylinderGeometry(0.2, 0.2, 1.5, 8).translate(0, 0.75, 0);
  const tier = (t: number): PalmModel => ({
    crown, crownMat: new THREE.MeshStandardMaterial({ name: `crown${t}` }), base, seg,
    trunkMat: new THREE.MeshStandardMaterial({ name: `trunk${t}` }), segHeight: 1.5, baseHeight: 1, taper: 0.98,
    crownMaxY: 2.4, crownSpan: 7, segYawSteps: 0,
  });
  const variants = () => [0, 1, 2].map(() => [0, 1, 2].map(tier));
  return { feather: variants(), fan: variants() };
}

const classes = ["broadleaf", "conifer", "palm", "fan-palm"];

describe("GLB palms in the pooled instancing", () => {
  afterEach(() => setPalmModels(null));

  it("stays procedural without models or without a viewpoint", () => {
    const g = buildPalms([[1, 0, 0, 2, 9]], classes, () => 0)!;
    expect(g.getObjectByName("palm crowns")).toBeTruthy();
    setPalmModels(fakeSet());
    const h = buildPalms([[1, 0, 0, 2, 9]], classes, () => 0)!;
    expect(h.getObjectByName("palm crowns")).toBeTruthy();
    expect(palmTierKey([[1, 0, 0, 2, 9]], classes, { x: 0, z: 0 })).toBe("0");
  });

  it("stacks segments to the crown and puts the crown top at the record height", () => {
    setPalmModels(fakeSet());
    const h = 12, group = new THREE.Group();
    const blocks = addPalms([[7, 10, 20, 2, h]], classes, () => 3, new LocalInstances(group), { x: 10, z: 20 });
    const mesh = (part: string) => group.children.find(o => o.name.startsWith(part)) as THREE.InstancedMesh;
    expect(blocks.length).toBe(3);
    const crown = mesh("palm crown feather"), seg = mesh("palm trunk feather"), base = mesh("palm trunk base feather");
    expect(crown.name.endsWith(" 0")).toBe(true);           // tier 0 at the viewpoint
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    crown.getMatrixAt(0, m); m.decompose(p, q, s);
    const k = Math.min(h / 6, 0.75 + Math.min(0.7, h / 20));
    expect(s.y).toBeCloseTo(k, 5);
    // crown top = joint + k * box.max.y = ground + h (to within the lean's cosine)
    const joint = p.y - 3;
    expect(joint + k * 2.4).toBeGreaterThan(h - 0.02);
    expect(joint + k * 2.4).toBeLessThan(h + 0.001);
    // segments: whole number, stretched to meet the joint
    const shaft = h - k * 2.4, n = Math.max(1, Math.round((shaft - 1) / 1.5));
    expect(seg.count).toBe(n);
    seg.getMatrixAt(n - 1, m); m.decompose(p, q, s);
    const top = new THREE.Vector3(0, 1.5 * s.y, 0).applyQuaternion(q).add(p);
    crown.getMatrixAt(0, m);
    expect(top.distanceTo(new THREE.Vector3().setFromMatrixPosition(m))).toBeLessThan(1e-4);
    expect(base.count).toBe(1);
  });

  it("picks the tier by distance and keeps the palm count across tiers", () => {
    setPalmModels(fakeSet());
    expect(palmTier(0, 0, { x: PALM_TIER_M[0] - 1, z: 0 })).toBe(0);
    expect(palmTier(0, 0, { x: PALM_TIER_M[1] - 1, z: 0 })).toBe(1);
    expect(palmTier(0, 0, { x: PALM_TIER_M[1] + 1, z: 0 })).toBe(2);
    const trees: [number, number, number, number, number][] = [[1, 0, 0, 2, 9], [2, 5, 0, 3, 16], [3, 400, 0, 2, 10]];
    const group = new THREE.Group();
    addPalms(trees, classes, () => 0, new LocalInstances(group), { x: 0, z: 0 });
    const bases = group.children.filter(o => o.name.startsWith("palm trunk base")) as THREE.InstancedMesh[];
    expect(bases.reduce((n, m) => n + m.count, 0)).toBe(3);
    expect(palmTierKey(trees, classes, { x: 0, z: 0 })).toBe("002");
  });
});

describe("the palm files", () => {
  afterEach(() => { setPalmModels(null); vi.restoreAllMocks(); });
  /** A palm file as the loader gives it, with the tier in the name of its crown's material. */
  const file = (url: string): { scene: THREE.Object3D } => {
    const scene = new THREE.Group();
    for (const name of ["crown", "trunk_base", "trunk_seg"]) scene.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1.5, 1), new THREE.MeshStandardMaterial({ name: `${name} ${/_lod./.exec(url)?.[0] ?? "near"}` })), { name }));
    scene.userData.fcPalm = { segHeight: 1.5, baseHeight: 1, taper: .98, crownMaxY: 2.4, crownSpan: 7 };
    return { scene };
  };
  /** A loader whose files come when the test says so. */
  const line = () => {
    const asked = new Map<string, { come: () => void; fail: () => void }>();
    const load = (url: string): Promise<{ scene: THREE.Object3D }> => new Promise((go, no) => { asked.set(url, { come: () => go(file(url)), fail: () => no(new Error("404 " + url)) }); });
    /** Everything that was asked for comes, or fails; -> the kinds of file that these were. */
    const all = async (how: "come" | "fail" = "come"): Promise<string[]> => {
      const kinds = new Set<string>();
      for (const [url, its] of asked) { kinds.add(url.replace(/^.*palm-|\.glb$/g, "").replace(/-[abc]/, " ").trim()); its[how](); }
      asked.clear();
      for (let i = 0; i < 20; i++) await Promise.resolve();
      return [...kinds].sort();
    };
    return { load, all };
  };
  const drawn = (trees: [number, number, number, number, number][]): string[] => {
    const group = new THREE.Group();
    addPalms(trees, classes, () => 0, new LocalInstances(group), { x: 0, z: 0 });
    return group.children.filter((o) => /crown/.test(o.name)).map((o) => ((o as THREE.InstancedMesh).material as THREE.Material).name.replace("crown ", "") + " " + o.name.replace(/^palm crown |-[abc] .$/g, "")).sort();
  };
  const near: [number, number, number, number, number] = [1, 100, 0, 2, 12], fan: [number, number, number, number, number] = [2, 120, 0, 3, 12];

  it("names every picture of its models", () => {
    const root = new URL("../../public/", import.meta.url);
    for (const species of ["feather", "fan"] as const) for (const tier of [0, 1, 2]) {
      const files = palmFiles(species, tier), models = files.filter((name) => name.endsWith(".glb")), pictures = new Set<string>();
      expect(models).toHaveLength(3);
      for (const name of models) {
        const bytes = readFileSync(new URL(name, root)), json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()) as { images: { uri: string }[] };
        for (const { uri } of json.images) pictures.add(posix.normalize(posix.join(posix.dirname(name), uri)));
      }
      expect(files.filter((name) => !models.includes(name)).sort()).toEqual([...pictures].sort());
    }
  });

  it("says which tiers the first picture draws", () => {
    expect([50, 260, 300, 400, 1300, 1301, Infinity].map(palmTiersSeen)).toEqual([[1, 2], [1, 2], [1, 2], [2], [2], [], []]);
  });

  it("loads first what the start shows, and then the rest; a kind on its way has no palm in the street", async () => {
    const { load, all } = line();
    let set: PalmModelSet | null | undefined;
    void loadPalmModels(load, "/", { feather: 50, fan: 1700 }).then((its) => { set = its; });
    expect(palmModelsAreDue()).toBe(true);
    expect(await all()).toEqual(["feather _lod1", "feather _lod2"]);
    expect([palmModelsAreDue(), Object.keys(set!)]).toEqual([false, ["feather"]]);
    expect(drawn([near, fan])).toEqual(["_lod1 feather"]);
    expect(await all()).toEqual(["fan _lod1", "fan _lod2"]);
    expect(drawn([near, fan])).toEqual(["_lod1 fan", "_lod1 feather"]);
    const closer: typeof near = [1, 20, 0, 2, 12];
    expect(drawn([closer])).toEqual(["_lod1 feather"]); // (until its near tier is here)
    expect(await all()).toEqual(["feather"]);
    expect(drawn([closer])).toEqual(["near feather"]);
    expect(await all()).toEqual(["fan"]);
    expect(await palmNearTierReady()).toBe(currentPalmModels());
  });

  it("draws a far palm from the far files alone, and a nearer one from them until the others are here", async () => {
    const { load, all } = line();
    void loadPalmModels(load, "/", { feather: 549, fan: Infinity });
    expect(await all()).toEqual(["feather _lod2"]);
    expect(drawn([near])).toEqual(["_lod2 feather"]);
    expect(await all()).toEqual(["feather _lod1"]);
    expect(drawn([near])).toEqual(["_lod1 feather"]);
  });

  it("gives the plain palms where files fail: all when the start's do, else that kind alone", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { load, all } = line();
    let set: PalmModelSet | null | undefined;
    void loadPalmModels(load, "/", { feather: 50, fan: 60 }).then((its) => { set = its; });
    await all("fail");
    expect([set, palmModelsAreDue(), currentPalmModels()]).toEqual([null, false, null]);
    const second = line();
    void loadPalmModels(second.load, "/", { feather: 50, fan: 1700 });
    await second.all();
    expect(await second.all("fail")).toEqual(["fan _lod1", "fan _lod2"]);
    expect(currentPalmModels()!.fan).toBe(null);
    expect(drawn([near, fan])).toHaveLength(2);
    expect(drawn([near])).toEqual(["_lod1 feather"]);
    expect(await second.all()).toEqual(["feather"]); // (its near tier comes all the same)
  });
});

describe("palm leaf shading", () => {
  it("edits both anchors of the standard fragment shader and keeps the leaf terms off the solid atlas columns", () => {
    const leaf = new THREE.MeshStandardMaterial({ alphaTest: 0.4 });
    addLeafShading(leaf);
    const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    leaf.onBeforeCompile(shader as never, null as never);
    const f = shader.fragmentShader;
    // Coverage lift runs before the alpha test; sheen cut and back light run after the lights.
    expect(f.indexOf("fcMip")).toBeGreaterThan(-1);
    expect(f.indexOf("fcMip")).toBeLessThan(f.indexOf("#include <alphatest_fragment>"));
    expect(f.indexOf("fcThrough")).toBeGreaterThan(f.indexOf("#include <lights_fragment_end>"));
    expect(f).toContain("reflectedLight.indirectSpecular *= mix( 1.0, 0.25, fcLeaf )");
    // Pineapple, stalks, rachis, boots and thatch sit at x >= 1792 of 2048 in both leaf atlases.
    expect(PALM_LEAF_U_MAX).toBe(0.875);
    expect(f).toContain("step( vMapUv.x, 0.87500 )");
    // A far card is a picture of the whole crown: all of it is leaf, and it needs its own program.
    const far = new THREE.MeshStandardMaterial({ alphaTest: 0.4 });
    addLeafShading(far, 1);
    expect(far.customProgramCacheKey()).not.toBe(leaf.customProgramCacheKey());
  });
});
