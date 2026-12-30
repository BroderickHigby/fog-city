// Per-pass view culling (src/render/pass-cull.ts) and its users: the instance pool, foliage and
// static instanced meshes. Each culling rule has a test here: colour volume with the ground
// reflection, the sun's light volume for the shadow pass, shadow-first order with two counts,
// blended meshes keep their order, sub-pixel meshes, shadows that cannot reach the view, big meshes
// by their cells, index-addressed static instances, and the frame counter step. No browser.
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  CulledSet, DetailCull, INSTANCE_GLOW_PX, INSTANCE_PX, PassCullRegistry, cellReads, cellsMeet, cellsShadeView, classifySphere, colorInside, cullInstances,
  cullStaticInstances, meshCells, passCullFor, screenPx, shadowInside, shadowPx, type PassViews,
} from "../../src/render/pass-cull.ts";
import { InstancePool } from "../../src/render/instance-pool.ts";
import { FoliageLayer } from "../../src/render/foliage.ts";
import { fcUniforms } from "../../src/render/materials.ts";

/** A camera at the origin, 1.6 m up, looking north (-z), and a sun to the south-east casting toward the north-west. */
function scene(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; sun: THREE.DirectionalLight } {
  const s = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.15, 2000);
  camera.position.set(0, 1.6, 0); camera.lookAt(0, 1.6, -10); camera.updateMatrixWorld();
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 540, far: 945 });
  sun.shadow.camera.updateProjectionMatrix();
  const dir = new THREE.Vector3(0.5, 0.7, 0.5).normalize();
  sun.position.copy(dir).multiplyScalar(800); sun.target.position.set(0, 0, 0);
  s.add(camera, sun, sun.target);
  s.updateMatrixWorld(true);
  return { scene: s, camera, sun };
}
const run = (s: THREE.Scene, camera: THREE.Camera, registry = new PassCullRegistry()): PassViews =>
  registry.run({ shadowMap: { enabled: true }, domElement: { height: 660 } }, s, camera);
const at = (x: number, y: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, y, z);

describe("pass views", () => {
  it("classifies spheres against a frustum: out, partly, wholly", () => {
    const { scene: s, camera } = scene();
    const v = run(s, camera);
    expect(classifySphere(v.color.planes, 0, 1.6, -50, 1)).toBe(2);
    expect(classifySphere(v.color.planes, 0, 1.6, 50, 1)).toBe(0);
    expect(classifySphere(v.color.planes, 0, 1.6, 0.5, 1)).toBe(1);
  });

  it("keeps what is above the view while the road is wet enough to reflect it, and culls it on a dry road", () => {
    const { scene: s, camera } = scene();
    camera.lookAt(0, -8, -10); camera.updateMatrixWorld(); // looking down at the road
    const wet = fcUniforms.fcWet.value;
    try {
      // A lamp head 7 m up, 6 m ahead: above the view's top plane.
      fcUniforms.fcWet.value = 0.06; // clear and night
      expect(colorInside(run(s, camera), 0, 7, -6, 0.4)).toBe(0);
      fcUniforms.fcWet.value = 0.72; // wet dusk: the road mirror may show it
      expect(colorInside(run(s, camera), 0, 7, -6, 0.4)).toBeGreaterThan(0);
      // Behind the camera stays culled either way.
      expect(colorInside(run(s, camera), 0, 7, 30, 0.4)).toBe(0);
    } finally { fcUniforms.fcWet.value = wet; }
  });

  it("tests the shadow pass against the sun's light box, not the camera", () => {
    const { scene: s, camera } = scene();
    const v = run(s, camera);
    expect(v.shadowMode).toBe("sun");
    // Behind the camera, near: out of view but in the light box, so it still shades.
    expect(colorInside(v, 0, 2, 20, 1)).toBe(0);
    expect(shadowInside(v, 0, 2, 20, 1)).toBeGreaterThan(0);
    // Far ahead: in view, outside the 104 m light box.
    expect(colorInside(v, 0, 2, -400, 1)).toBeGreaterThan(0);
    expect(shadowInside(v, 0, 2, -400, 1)).toBe(0);
  });

  it("falls back to the colour set for the shadow pass when another light casts shadows, and to none without shadows", () => {
    const { scene: s, camera } = scene();
    const lamp = new THREE.PointLight(); lamp.castShadow = true; s.add(lamp);
    const v = run(s, camera);
    expect(v.shadowMode).toBe("same");
    expect(shadowInside(v, 0, 2, 20, 1)).toBe(0);
    const off = new PassCullRegistry().run({ shadowMap: { enabled: false } }, s, camera);
    expect(off.shadowMode).toBe("none");
  });

  it("switched off, every test passes", () => {
    const { scene: s, camera } = scene();
    const registry = new PassCullRegistry();
    registry.disabled = true;
    const v = run(s, camera, registry);
    expect(colorInside(v, 0, 2, 900, 1)).toBe(2);
    expect(shadowInside(v, 0, 2, 900, 1)).toBe(2);
  });
});

describe("culled sets", () => {
  const geometry = new THREE.BoxGeometry(), opaque = new THREE.MeshStandardMaterial(), glass = new THREE.MeshStandardMaterial({ transparent: true });
  const fill = (set: CulledSet, points: Array<[number, number, number]>): void => {
    points.forEach(([x, y, z], i) => { set.setMatrix(0, i, at(x, y, z)); set.setSphere(i, x, y, z, 0.9); });
    set.count = points.length; set.changed();
  };
  // 0: in view and in the light box; 1: in view, far; 2: behind, in the light box; 3: behind, far.
  const points: Array<[number, number, number]> = [[0, 1, -10], [0, 1, -400], [0, 1, 20], [0, 1, 600]];

  it("writes the light-box instances first, then the rest in view, with a count for each pass", () => {
    const { scene: s, camera } = scene();
    const mesh = new THREE.InstancedMesh(geometry, opaque, 8);
    mesh.castShadow = true;
    const set = new CulledSet([mesh], 8);
    fill(set, points);
    set.flush(run(s, camera));
    const xz = (i: number): number => mesh.instanceMatrix.array[i * 16 + 14]!;
    expect(set.shadowCount).toBe(2);
    expect(set.colorCount).toBe(3);
    expect([xz(0), xz(1), xz(2)]).toEqual([-10, 20, -400]);
    // The shadow pass draws the first part, every other pass all of it.
    mesh.onBeforeShadow(null as never, s, camera, camera, geometry, opaque, null as never);
    expect(mesh.count).toBe(2);
    mesh.onBeforeRender(null as never, s, camera, geometry, opaque, null as never);
    expect(mesh.count).toBe(3);
    // Without views everything is drawn in its own order.
    set.flush(null);
    expect(mesh.count).toBe(4);
    expect([xz(0), xz(1), xz(2), xz(3)]).toEqual([-10, -400, 20, 600]);
  });

  it("keeps a blended mesh's instances in their own order, the same list in both passes", () => {
    const { scene: s, camera } = scene();
    const mesh = new THREE.InstancedMesh(geometry, glass, 8);
    mesh.castShadow = true;
    const set = new CulledSet([mesh], 8);
    fill(set, points);
    set.flush(run(s, camera));
    expect(set.colorCount).toBe(3);
    expect(set.shadowCount).toBe(3);
    expect([0, 1, 2].map((i) => mesh.instanceMatrix.array[i * 16 + 14])).toEqual([-10, -400, 20]);
  });

  it("uploads only from the first place that changed", () => {
    const { scene: s, camera } = scene();
    const mesh = new THREE.InstancedMesh(geometry, opaque, 8);
    const set = new CulledSet([mesh], 8);
    fill(set, points);
    const v = run(s, camera);
    set.flush(v);
    mesh.instanceMatrix.clearUpdateRanges();
    const version = mesh.instanceMatrix.version;
    set.flush(v);
    expect(mesh.instanceMatrix.version).toBe(version);
  });
});

describe("instance pool per pass", () => {
  it("culls each instance per pass and keeps the counts per pass", () => {
    const { scene: s, camera } = scene();
    const pool = new InstancePool();
    const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
    // One cell block spanning in-view and out-of-view instances, like a 200 m street-detail cell.
    const block = pool.add(geometry, material, [at(0, 1, -10), at(0, 1, -400), at(0, 1, 20), at(0, 1, 600)], { name: "signal heads", castShadow: true })!;
    const v = run(s, camera);
    pool.flush(v);
    const mesh = block.mesh;
    expect(Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.array[i * 16 + 14])).toEqual([-10, 20, -400]);
    mesh.onBeforeShadow(null as never, s, camera, camera, geometry, material, null as never);
    expect(mesh.count).toBe(2);
    mesh.onBeforeRender(null as never, s, camera, geometry, material, null as never);
    expect(mesh.count).toBe(3);
    expect(pool.info().drawn).toBe(3);
    // Back to block culling (no pass views): the whole block is drawn again in its own order.
    pool.flush(null);
    expect(mesh.count).toBe(4);
    pool.dispose();
  });

  it("keeps a blended kind in its own order", () => {
    const { scene: s, camera } = scene();
    const pool = new InstancePool();
    const block = pool.add(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ transparent: true }), [at(0, 1, -400), at(0, 1, 20), at(0, 1, -10)], { name: "neons", castShadow: true })!;
    pool.flush(run(s, camera));
    expect([0, 1, 2].map((i) => block.mesh.instanceMatrix.array[i * 16 + 14])).toEqual([-400, 20, -10]);
    pool.dispose();
  });
});

describe("foliage per tree", () => {
  it("draws only the trees in view or in the light box once a pass-cull registry is attached", () => {
    const { scene: s, camera } = scene();
    const foliage = new FoliageLayer("near");
    const registry = new PassCullRegistry();
    foliage.usePassCull(registry);
    const tint = new THREE.Color(1, 1, 1);
    // Two trees ahead (one near, one far), two behind (one near, one far).
    const spots: Array<[number, number]> = [[0, -30], [0, -600], [0, 25], [0, 650]];
    foliage.setPlacements("cell", spots.map(([x, z]) => ({ x, y: 0, z, heading: 0, scale: 1, species: 0 as const, tint })));
    foliage.update(0, 0);
    run(s, camera, registry);
    const drawn = foliage.group.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).count > 0)
      .reduce((n, o) => n + (o as THREE.InstancedMesh).count, 0);
    // Each tree is a bark and a leaves mesh: 3 trees (2 ahead in view, 1 behind in the light box) x 2.
    expect(drawn).toBe(6);
    foliage.dispose();
  });
});

describe("detail culling", () => {
  it("leaves out a mesh smaller than a pixel for one render and puts it back", () => {
    const { scene: s, camera } = scene();
    const tiny = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial());
    tiny.position.set(0, 1.6, -900);
    const near = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial());
    near.position.set(0, 1.6, -20);
    s.add(tiny, near); s.updateMatrixWorld(true);
    for (const m of [tiny, near]) m.geometry.computeBoundingSphere();
    const detail = new DetailCull();
    detail.run(s, run(s, camera), 660);
    expect(tiny.visible).toBe(false);
    expect(near.visible).toBe(true);
    detail.restore();
    expect(tiny.visible).toBe(true);
  });

  it("drops the shadow of a caster whose shadow cannot reach the view, and keeps one that can", () => {
    const { scene: s, camera } = scene();
    const box = (x: number, z: number): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), new THREE.MeshStandardMaterial());
      m.position.set(x, 1.5, z); m.castShadow = true; m.geometry.computeBoundingSphere(); s.add(m); return m;
    };
    // The sun is to the south-east (+x, +z) and casts toward the north-west (-x, -z).
    const ahead = box(0, -20); // in view
    const beside = box(12, -10); // just right of the view: its shadow runs left, across the view
    const away = box(-30, 10); // left and behind: its shadow runs further left and back, out of view
    s.updateMatrixWorld(true);
    const detail = new DetailCull();
    detail.run(s, run(s, camera), 660);
    expect(ahead.castShadow).toBe(true);
    expect(beside.castShadow).toBe(true);
    expect(away.castShadow).toBe(false);
    detail.restore();
    expect(away.castShadow).toBe(true);
  });

  it("tests a big mesh by the cells its triangles cover, not by its one sphere", () => {
    const { scene: s, camera } = scene();
    // A long thin ribbon from far left to far right, 300 m behind the camera: its sphere covers the view, no cell does.
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(3000, 4, 600, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial());
    ribbon.position.set(0, 0, 300);
    s.add(ribbon); s.updateMatrixWorld(true); ribbon.geometry.computeBoundingSphere();
    const cells = meshCells(ribbon)!;
    expect(cells.count).toBeGreaterThan(40);
    const v = run(s, camera);
    expect(classifySphere(v.color.planes, 0, 0, 300, ribbon.geometry.boundingSphere!.radius)).toBeGreaterThan(0);
    expect(cellsMeet(cells, v.color.planes, 0.5)).toBe(false);
    expect(cellsShadeView(cells, v.shadow!, v.sunDir, v.color.planes)).toBe(false);
    const detail = new DetailCull();
    detail.run(s, v, 660);
    expect(ribbon.visible).toBe(false);
    detail.restore();
    // A long triangle with no vertex in view still marks the cells it crosses.
    const long = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-500, 0, -100, 500, 0, -100, 500, 0, -104], 3)), new THREE.MeshStandardMaterial());
    s.add(long); s.updateMatrixWorld(true);
    expect(cellsMeet(meshCells(long)!, v.color.planes, 0.5)).toBe(true);
  });

  it("does not test a mesh with a new shape by the cells of its old one", () => {
    const { scene: s, camera } = scene();
    // The lawns around the player: one mesh, made anew when they have moved on, every time from version 0.
    const lawn = (z: number): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(200, 200, 40, 40).rotateX(-Math.PI / 2).translate(0, 0, z);
      g.computeBoundingSphere();
      return g;
    };
    const mesh = new THREE.Mesh(lawn(600), new THREE.MeshStandardMaterial());
    s.add(mesh); s.updateMatrixWorld(true);
    const detail = new DetailCull();
    const seen = (): boolean => { detail.run(s, run(s, camera), 660); const now = mesh.visible; detail.restore(); return now; };
    meshCells(mesh);
    expect(seen()).toBe(false); // behind the camera
    const behind = mesh.geometry;
    mesh.geometry = lawn(-150);
    expect((mesh.geometry.getAttribute("position") as THREE.BufferAttribute).version).toBe((behind.getAttribute("position") as THREE.BufferAttribute).version);
    expect(seen()).toBe(true); // ahead of it, before its own cells are made
    meshCells(mesh);
    expect(seen()).toBe(true);
    // The same points with other triangles: only the far half first, then the whole again.
    const field = lawn(-60), all = field.getIndex()!, half = field.clone().setIndex(Array.from(all.array).slice(0, 1200));
    half.boundingSphere = field.boundingSphere;
    const later = new THREE.Mesh(half, mesh.material);
    s.add(later); s.updateMatrixWorld(true);
    const few = meshCells(later)!.count;
    later.geometry = half.clone().setIndex(all);
    expect(meshCells(later)!.count).toBeGreaterThan(few);
  });

  describe("reads the numbers of large meshes", () => {
    const names = ["chip only", "packed", "in the page", "goes soon"];
    /** One mesh of each kind, in the scene in this order, a clock that lets every run make the cells of one mesh, and who was read. */
    const field = (): { detail: DetailCull; meshes: THREE.Mesh[]; read: string[]; next: () => void } => {
      const { scene: s, camera } = scene(), read: string[] = [];
      const meshes = names.map((name, i) => {
        let g: THREE.BufferGeometry = new THREE.PlaneGeometry(200, 200, 40, 40).rotateX(-Math.PI / 2);
        if (name === "in the page") {
          const data = new THREE.InterleavedBuffer(g.getAttribute("position").array as Float32Array, 3), { index } = g;
          g = new THREE.BufferGeometry().setAttribute("position", new THREE.InterleavedBufferAttribute(data, 3, 0)).setIndex(index);
        }
        const position = g.getAttribute("position"), { getX } = position;
        position.getX = function (at: number): number { if (!read.includes(name)) read.push(name); return getX.call(this, at); };
        g.computeBoundingSphere(); read.length = 0;
        const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial());
        mesh.position.set(0, 0, -300 * i); s.add(mesh);
        return mesh;
      });
      s.updateMatrixWorld(true);
      const detail = new DetailCull(), registry = new PassCullRegistry();
      return { detail, meshes, read, next: () => { detail.run(s, run(s, camera, registry), 660); detail.restore(); } };
    };
    const listsOf = (mesh: THREE.Mesh): object[] => {
      const position = mesh.geometry.getAttribute("position");
      return [(position as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (position as THREE.InterleavedBufferAttribute).data : position, mesh.geometry.getIndex()!];
    };
    const wanted = (meshes: THREE.Mesh[]): string[] => names.filter((_, i) => {
      const [a, b] = listsOf(meshes[i]!).map((list) => cellReads.wanted.has(list));
      expect(a).toBe(b);
      return a;
    });
    const withClock = (body: () => void): void => {
      let t = 0;
      const clock = vi.spyOn(performance, "now").mockImplementation(() => (t += 1));
      try { body(); } finally { clock.mockRestore(); cellReads.where = null; }
    };

    it("first of those that leave the page soon, last of those that only the graphics chip has, and says which it still needs", () => withClock(() => {
      const { detail, meshes, read, next } = field(), places = new Map(meshes.map((m, i) => [m.geometry, 3 - i]));
      cellReads.where = (geometry) => places.get(geometry)!;
      expect(wanted(meshes)).toEqual([]);
      const before = performance.now();
      next();
      // (who lets a list go asks whether its shape has been looked at since it came)
      expect(cellReads.listedAt).toBeGreaterThan(before);
      expect(read).toEqual(["goes soon"]);
      expect(wanted(meshes)).toEqual(["chip only", "packed", "in the page"]);
      // (its place counts when its turn comes: this one has been read by somebody meanwhile)
      places.set(meshes[0]!.geometry, 1); places.set(meshes[2]!.geometry, 2);
      next();
      expect(read).toEqual(["goes soon", "chip only"]);
      expect(wanted(meshes)).toEqual(["packed", "in the page"]);
      next(); next();
      expect(read).toEqual(["goes soon", "chip only", "packed", "in the page"]);
      expect(wanted(meshes)).toEqual([]);
      expect(cellReads.listedAt).toBeLessThan(before + 9); // (one look at the scene serves many renders)
      expect(detail.stats.cellMeshes).toBe(4);
    }));

    it("in the order of the scene, and marks nothing, where nobody asks", () => withClock(() => {
      const { detail, meshes, read, next } = field();
      next();
      expect(read).toEqual(["chip only"]);
      expect(wanted(meshes)).toEqual([]);
      next(); next(); next();
      expect(read).toEqual(names);
      expect(detail.stats.cellMeshes).toBe(4);
    }));
  });
});

describe("static instances", () => {
  it("culls placed-once instances and keeps reads and writes by instance index", () => {
    const { scene: s, camera } = scene();
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 4);
    mesh.castShadow = true;
    [-10, -400, 20, 600].forEach((z, i) => mesh.setMatrixAt(i, at(0, 1, z)));
    s.add(mesh);
    const registry = new PassCullRegistry();
    expect(cullStaticInstances(mesh, registry)).toBe(true);
    run(s, camera, registry);
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(3, m);
    expect(m.elements[14]).toBe(600);
    // The owner still sees its 4 instances; the colour pass draws 3 (2 in view, 1 behind in the light box).
    expect(mesh.count).toBe(4);
    const drawn = (): number => { mesh.onBeforeRender(null as never, s, camera, mesh.geometry, mesh.material as THREE.Material, null as never); const n = mesh.count; mesh.onAfterRender(null as never, s, camera, mesh.geometry, mesh.material as THREE.Material, null as never); return n; };
    expect(drawn()).toBe(3);
    expect(mesh.count).toBe(4);
    // A later write by index (a toppled lamp) is drawn from the next render.
    mesh.setMatrixAt(1, at(0, 1, -50));
    run(s, camera, registry);
    mesh.getMatrixAt(1, m);
    expect(m.elements[14]).toBe(-50);
    expect(Array.from({ length: drawn() }, (_, i) => mesh.instanceMatrix.array[i * 16 + 14])).toContain(-50);
    // The owner shrinks its list: only its first two instances are candidates from the next render.
    mesh.count = 2;
    run(s, camera, registry);
    expect(mesh.count).toBe(2);
    expect(drawn()).toBe(2);
    // A mesh with per-instance geometry attributes is left alone.
    const boats = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
    boats.geometry.setAttribute("aHull", new THREE.InstancedBufferAttribute(new Float32Array(6), 3));
    expect(cullStaticInstances(boats, registry)).toBe(false);
  });
});

describe("owner meshes", () => {
  it("leaves out instances smaller than a pixel on screen, and keeps a lower threshold for a glowing material", () => {
    const { scene: s, camera } = scene();
    const make = (material: THREE.Material): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6), material, 3);
      // 1 m across at 20 m, 1,200 m and 2,500 m ahead: about 28, 0.47 and 0.23 px at 660 px and 60 degrees.
      [-20, -1200, -2500].forEach((z, i) => mesh.setMatrixAt(i, at(0, 1.6, z)));
      s.add(mesh);
      return mesh;
    };
    const plain = make(new THREE.MeshStandardMaterial()), glow = make(new THREE.MeshStandardMaterial({ emissive: 0xffffff }));
    const registry = new PassCullRegistry();
    cullInstances(plain, registry); cullInstances(glow, registry);
    const v = run(s, camera, registry);
    expect(screenPx(v, 0, 1.6, -1200, 0.5)).toBeLessThan(INSTANCE_PX);
    expect(screenPx(v, 0, 1.6, -1200, 0.5)).toBeGreaterThan(INSTANCE_GLOW_PX * 0.9 - 0.1);
    const drawn = (mesh: THREE.InstancedMesh): number => { mesh.onBeforeRender(null as never, s, camera, mesh.geometry, mesh.material as THREE.Material, null as never); const n = mesh.count; mesh.onAfterRender(null as never, s, camera, mesh.geometry, mesh.material as THREE.Material, null as never); return n; };
    expect(drawn(plain)).toBe(1);
    expect(drawn(glow)).toBe(screenPx(v, 0, 1.6, -1200, 0.5) >= INSTANCE_GLOW_PX ? 2 : 1);
    // Switched off, every instance is drawn.
    registry.disabled = true;
    run(s, camera, registry);
    expect(drawn(plain)).toBe(3);
  });

  it("sizes a shadow by the sun's elevation and by how near it can fall", () => {
    const { scene: s, camera } = scene();
    const v = run(s, camera);
    // A 0.2 m sphere 40 m ahead: 2.7 px itself; its shadow is wider (sun at 44 degrees) and can fall nearer.
    expect(shadowPx(v, 0, 1, -40, 0.1)).toBeGreaterThan(screenPx(v, 0, 1, -40, 0.1));
  });

  it("tests instances in world space under a moved parent", () => {
    const { scene: s, camera } = scene();
    const parent = new THREE.Group(); parent.position.set(0, 0, -1000); s.add(parent);
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial(), 2);
    mesh.setMatrixAt(0, at(0, 1.6, 980)); // world z = -20: in view
    mesh.setMatrixAt(1, at(0, 1.6, 1040)); // world z = +40: behind the camera
    parent.add(mesh); s.updateMatrixWorld(true);
    const registry = new PassCullRegistry();
    cullInstances(mesh, registry);
    run(s, camera, registry);
    mesh.onBeforeRender(null as never, s, camera, mesh.geometry, mesh.material as THREE.Material, null as never);
    expect(mesh.count).toBe(1);
    expect(mesh.instanceMatrix.array[14]).toBe(980);
    mesh.onAfterRender(null as never, s, camera, mesh.geometry, mesh.material as THREE.Material, null as never);
  });
});

describe("screen render hook", () => {
  it("runs at a screen render only, steps three's frame counter, and chains other hooks", () => {
    const { scene: s, camera } = scene();
    const calls: string[] = [];
    s.onBeforeRender = () => { calls.push("before"); };
    const registry = passCullFor(s, { detail: true });
    expect(passCullFor(s)).toBe(registry);
    let flushed = 0;
    registry.add({ flush: () => { flushed++; } });
    const renderer = { info: { render: { frame: 7 } }, shadowMap: { enabled: true }, domElement: { height: 660 }, getRenderTarget: () => null };
    const hook = s.onBeforeRender as unknown as (...args: unknown[]) => void;
    hook.call(s, renderer, s, camera, null);
    expect(flushed).toBe(1);
    expect(renderer.info.render.frame).toBe(8);
    expect(calls).toEqual(["before"]);
    // A render into a target (a reflection) neither flushes nor steps the counter.
    hook.call(s, renderer, s, camera, {});
    expect(flushed).toBe(1);
    expect(renderer.info.render.frame).toBe(8);
  });
});
