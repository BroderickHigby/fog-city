import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import { prepareGpuScene, setGpuMaterialsEnabled } from "../../src/render/node-materials.ts";
import {
  FOOT, LENS, SIGNAL_PARTS, SIGNAL_PROGRAM_KEY, THIN_PX, domeLensNormals, lensRadiance, patchSignalFragment, patchSignalVertex,
  signalPartMaterial, signalViewFor, thinWidening,
} from "../../src/render/signal-finish.ts";

const lib = THREE.ShaderLib.physical;
/** Run a material's hook on three's own physical shader, as WebGLRenderer would. */
function compiled(m: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> } {
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms), defines: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}
const kitLike = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map: new THREE.Texture(), normalMap: new THREE.Texture(), aoMap: new THREE.Texture(),
  roughnessMap: new THREE.Texture(), metalnessMap: new THREE.Texture(), name: "signal_kit" });

describe("signal finish: material table", () => {
  it("keeps the lens, foot and thin numbers in physical ranges", () => {
    expect(LENS.albedo).toBeGreaterThan(0); expect(LENS.albedo).toBeLessThanOrEqual(0.1);    // dark tinted glass over a reflector
    expect(LENS.roughness).toBeGreaterThanOrEqual(0.05); expect(LENS.roughness).toBeLessThanOrEqual(0.3);
    expect(LENS.gain).toBeGreaterThan(1);                                                       // HDR: the film curve gives a hot core
    expect(LENS.edge).toBeGreaterThan(0.3); expect(LENS.edge).toBeLessThan(1);
    expect(LENS.rim).toBeGreaterThan(0); expect(LENS.rim).toBeLessThan(1);
    expect(LENS.dome).toBeGreaterThan(0); expect(LENS.dome).toBeLessThan(Math.PI / 4);
    expect(FOOT.dark).toBeGreaterThan(0); expect(FOOT.dark).toBeLessThan(0.5);
    expect(FOOT.height).toBeGreaterThan(0.2); expect(FOOT.height).toBeLessThan(1);
    expect(THIN_PX).toBeGreaterThanOrEqual(1); expect(THIN_PX).toBeLessThanOrEqual(2);
    // only poles carry a foot; only the lens is glass; heads and lenses never widen
    expect(Object.entries(SIGNAL_PARTS).filter(([, p]) => p.foot > 0).map(([k]) => k)).toEqual(["pole"]);
    expect(Object.entries(SIGNAL_PARTS).filter(([, p]) => p.lens > 0).map(([k]) => k)).toEqual(["lens"]);
    for (const k of ["plain", "lens"] as const) expect(SIGNAL_PARTS[k].axis).toEqual([0, 0, 0]);
    expect(SIGNAL_PARTS.pole.axis[1]).toBe(0); expect(SIGNAL_PARTS.arm.axis[0]).toBe(0);   // never along the part's own axis
  });

  it("emits nothing from a dark lens and a brighter core than rim from a lit one", () => {
    const red: [number, number, number] = [1.0, 0.025, 0.012], dark = red.map((c) => c * 0.035) as [number, number, number];
    expect(lensRadiance(dark, 0)).toEqual([0, 0, 0]);
    const core = lensRadiance(red, 0), mid = lensRadiance(red, 0.5), rim = lensRadiance(red, 1);
    expect(core[0]).toBeCloseTo(LENS.gain);
    expect(core[0]).toBeGreaterThan(mid[0]); expect(mid[0]).toBeGreaterThan(rim[0]); expect(rim[0]).toBeGreaterThan(0);
    // the hue is kept: red stays red
    expect(core[1] / core[0]).toBeCloseTo(red[1] / red[0]);
    for (const v of [...lensRadiance([0, 0, 0], 0), ...lensRadiance(red, -1), ...lensRadiance(red, 9)]) expect(Number.isFinite(v)).toBe(true);
  });

  it("widens a thin pole only when it is under the wanted width, with coverage = real / drawn", () => {
    const p11 = 1 / Math.tan((55 * Math.PI) / 360), h = 1620;
    const near = thinWidening(0.06, 10, p11, h, THIN_PX);
    expect(near).toEqual({ radius: 0.06, cover: 1 });
    const far = thinWidening(0.06, 400, p11, h, THIN_PX);
    expect(far.radius).toBeGreaterThan(0.06); expect(far.cover).toBeLessThan(1); expect(far.cover).toBeGreaterThan(0);
    const pxWide = (2 * far.radius * p11 * h) / (2 * 400);
    expect(pxWide).toBeCloseTo(THIN_PX);
    expect(thinWidening(0.06, 400, p11, h, 0)).toEqual({ radius: 0.06, cover: 1 });   // no multisampling: untouched
    expect(thinWidening(0, 400, p11, h, THIN_PX)).toEqual({ radius: 0, cover: 1 });    // on the axis: no direction
    expect(thinWidening(0.06, -5, p11, 0, THIN_PX).cover).toBe(1);                      // behind the eye / no viewport: no NaN
  });
});

describe("signal finish: one program for every part", () => {
  it("patches three's own physical shader at every anchor", () => {
    const v = patchSignalVertex(lib.vertexShader), f = patchSignalFragment(lib.fragmentShader, THREE.ShaderChunk.aomap_fragment);
    expect(v).toBeTruthy(); expect(f).toBeTruthy();
    expect(v!.indexOf("vFcSignal = vec4")).toBeGreaterThan(v!.indexOf("#include <begin_vertex>"));
    expect(v!.indexOf("vFcSignal = vec4")).toBeLessThan(v!.indexOf("#include <project_vertex>"));
    expect(f).not.toContain("#include <aomap_fragment>");
    expect(f).toContain("mix( texture2D( aoMap, vAoMapUv ).r, 1.0, fcSignalLens )");
    expect(f!.indexOf("diffuseColor.a = vFcSignal.x")).toBeGreaterThan(f!.indexOf("#include <color_fragment>"));
    expect(f!.indexOf("totalEmissiveRadiance +=")).toBeGreaterThan(f!.indexOf("#include <emissivemap_fragment>"));
    // NaN guards: hue divides by a floored peak, the radial push by a length above 1e-4
    expect(f).toContain("max( fcPeak, 1e-3 )"); expect(v).toContain("fcR > 1e-4"); expect(v).toContain("max( fcSignalView.x, 1.0 )");
    expect(patchSignalFragment(lib.fragmentShader, "no ao read here")).toBeNull();
    expect(patchSignalVertex("void main() {}")).toBeNull();
  });

  it("gives every part the same source and program key, and its own numbers", () => {
    const base = kitLike();
    const parts = (Object.keys(SIGNAL_PARTS) as (keyof typeof SIGNAL_PARTS)[]).map((k) => [k, signalPartMaterial(base, k)] as const);
    const sources = new Set<string>();
    for (const [k, m] of parts) {
      expect(m.customProgramCacheKey()).toBe(SIGNAL_PROGRAM_KEY);
      expect(m.alphaToCoverage).toBe(true); expect(m.transparent).toBe(false);
      expect(m.map).toBe(base.map); expect(m.aoMap).toBe(base.aoMap);          // the kit's textures, not copies
      expect(m.emissive.getHex()).toBe(0);                                      // pass-cull keeps its 0.5 px rule
      expect(m.userData.fcGpuStandIn).toBe(base);                               // WebGPU draws the kit's own material
      const s = compiled(m);
      sources.add(s.vertexShader + "\n----\n" + s.fragmentShader);
      expect((s.uniforms.fcSignalPart!.value as THREE.Vector4).toArray()).toEqual([...SIGNAL_PARTS[k].axis, SIGNAL_PARTS[k].foot]);
      expect(s.uniforms.fcSignalLens!.value).toBe(SIGNAL_PARTS[k].lens);
    }
    expect(sources.size).toBe(1);
    expect(new Set(parts.map(([, m]) => m.onBeforeCompile)).size).toBe(1);
    // one view uniform object for all parts (one update a draw serves them all)
    expect(compiled(parts[0]![1]).uniforms.fcSignalView).toBe(compiled(parts[3]![1]).uniforms.fcSignalView);
    expect(base.alphaToCoverage).toBe(false); expect(base.customProgramCacheKey()).not.toBe(SIGNAL_PROGRAM_KEY);   // the kit's own material is untouched
  });

  it("widens thin parts only on multisampled targets", () => {
    const fake = (target: { samples: number } | null, antialias: boolean) => ({
      getCurrentViewport: (v: THREE.Vector4) => v.set(0, 0, 1920, 1080),
      getRenderTarget: () => target,
      getContext: () => ({ getContextAttributes: () => ({ antialias }) }),
    }) as unknown as THREE.WebGLRenderer;
    expect(signalViewFor(fake({ samples: 4 }, false)).toArray()).toEqual([1080, THIN_PX]);
    expect(signalViewFor(fake({ samples: 2 }, false)).y).toBe(THIN_PX);
    expect(signalViewFor(fake({ samples: 0 }, true)).y).toBe(0);
    expect(signalViewFor(fake(null, false)).y).toBe(0);
    expect(signalViewFor(fake(null, true)).y).toBe(THIN_PX);
  });

  it("domes the lens: square centre, rims tilted outward by LENS.dome, unit normals", () => {
    const g = domeLensNormals(new THREE.CircleGeometry(.15, 16).rotateY(Math.PI));
    const nor = g.getAttribute("normal"), pos = g.getAttribute("position"), n = new THREE.Vector3();
    expect(n.fromBufferAttribute(nor, 0).toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, -1]);
    for (let i = 1; i < nor.count; i++) {
      n.fromBufferAttribute(nor, i);
      expect(n.length()).toBeCloseTo(1);
      expect(Math.acos(-n.z)).toBeCloseTo(LENS.dome);
      expect(n.x * pos.getX(i) + n.y * pos.getY(i)).toBeGreaterThan(0);        // outward
    }
  });
});

describe("signal finish: WebGPU path", () => {
  afterEach(() => setGpuMaterialsEnabled(false));
  it("draws each part's stand-in there (the hook is WebGL only)", () => {
    setGpuMaterialsEnabled(true);
    const base = kitLike(), basic = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const lens = signalPartMaterial(base, "lens"); lens.userData.fcGpuStandIn = basic;
    const pole = signalPartMaterial(base, "pole");
    const root = new THREE.Group(), geo = new THREE.CircleGeometry(.15, 16);
    const a = new THREE.Mesh(geo, lens), b = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 3), pole);
    root.add(a, b);
    prepareGpuScene(root);
    const la = a.material as THREE.Material & { isNodeMaterial?: boolean; isMeshBasicMaterial?: boolean };
    const pb = b.material as THREE.MeshStandardMaterial & { isNodeMaterial?: boolean };
    expect(la.isNodeMaterial).toBe(true); expect(la.isMeshBasicMaterial).toBe(true); expect(la.toneMapped).toBe(false);
    expect(pb.isNodeMaterial).toBe(true); expect(pb.alphaToCoverage).toBe(false); expect(pb.map).toBe(base.map);
  });
});

describe("signal finish: the kit's signals", () => {
  it("draws poles, arms, heads, backplates and lenses as parts of one program, frames in white", async () => {
    const { FurnitureCell, useSignalKit } = await import("../../src/render/street-furniture.ts");
    // The kit's node names and frames (public/models/street/signal-kit.glb) on one textured atlas material.
    const atlas = kitLike(), root = new THREE.Group();
    const node = (name: string, geometry: THREE.BufferGeometry) => { const m = new THREE.Mesh(geometry, atlas); m.name = name; root.add(m); };
    node("pole", new THREE.CylinderGeometry(.06, .09, 3.45).translate(0, 1.725, 0));
    node("arm_pole", new THREE.CylinderGeometry(.125, .14, 5.9).translate(0, 2.95, 0));
    node("arm", new THREE.BoxGeometry(1, .2, .2).translate(.5, 0, 0));
    node("head", new THREE.BoxGeometry(.36, 1.15, .5));
    node("backplate", new THREE.BoxGeometry(.68, 1.5, .004));
    expect(useSignalKit(root)).toBe(true);
    const cell = new FurnitureCell([{ id: "sig:n:a", node: "n", x: 0, z: 0, heading: 0, group: 0, arm: 6, ped: 0 }], [], () => 0);
    try {
      const byName = (n: string) => cell.group.getObjectByName(n) as THREE.InstancedMesh;
      const parts = ["signal mast poles", "signal mast arms", "signal heads", "signal backplates", "signal lenses"].map(byName);
      for (const mesh of parts) {
        const m = mesh.material as THREE.MeshStandardMaterial;
        expect(m.customProgramCacheKey(), mesh.name).toBe(SIGNAL_PROGRAM_KEY);
        expect(mesh.instanceColor, mesh.name).toBeTruthy();
      }
      const keys = new Set(parts.map((mesh) => (mesh.material as THREE.Material).userData.fcSignalPart));
      expect(keys).toEqual(new Set([SIGNAL_PARTS.pole, SIGNAL_PARTS.arm, SIGNAL_PARTS.plain, SIGNAL_PARTS.lens]));
      const c = new THREE.Color();
      for (const mesh of parts.slice(0, 4)) for (let i = 0; i < mesh.count; i++) { mesh.getColorAt(i, c); expect(c.getHex(), mesh.name).toBe(0xffffff); }
      expect(((byName("signal lenses").material as THREE.Material).userData.fcGpuStandIn as THREE.MeshBasicMaterial).isMeshBasicMaterial).toBe(true);
      // the pedestrian head keeps its own procedural housing
      expect((byName("pedestrian heads").material as THREE.Material).customProgramCacheKey()).not.toBe(SIGNAL_PROGRAM_KEY);
    } finally { cell.dispose(); }
  });
});
