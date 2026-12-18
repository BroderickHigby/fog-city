import { afterEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import { addPalms, buildPalms, palmTier, palmTierKey, setPalmModels, PALM_TIER_M, type PalmModel, type PalmModelSet } from "../../src/render/street-trees.ts";
import { LocalInstances } from "../../src/render/instance-pool.ts";
import { addLeafShading, PALM_LEAF_U_MAX } from "../../src/render/palm-models.ts";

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
    expect(f.indexOf("fcLeaf * fcBack")).toBeGreaterThan(f.indexOf("#include <lights_fragment_end>"));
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
