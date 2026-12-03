// San Francisco City Hall (assets/blender/models/city_hall.py): valid glTF within the hero budget,
// placed on its city record (201006.0000041) and covering it, the dome to 93.7 m, glowing only
// through light_* materials the renderer knows, textures 2,048 px or smaller, and a far tier under
// 3,000 triangles. The near file is welded, quantised and meshopt-packed under 3 MB, its roof is
// slate (not verdigris), and it gives the plaza layer its two groves.
import { validateBytes } from "gltf-validator";
import { describe, expect, it } from "vitest";
import placements from "../../content/landmarks.json" with { type: "json" };
import { toLocal } from "../../src/geo/project.ts";
import { lightBaseName, LIGHT_NIGHT_INTENSITY } from "../../src/render/lights.ts";
import type { TileCollider } from "../../src/sim/world.ts";
import { readJson } from "../helpers.ts";
import { allPositions, box, loadModel, triangleCount } from "./glb.ts";

const RECORD = "201006.0000041";
const entry = placements.landmarks.find((l) => l.id === "city-hall")!;
const tile = readJson<TileCollider>("public/tiles/sf/t-5_3.collider.json");
const record = tile.buildings.find((b) => b.id === RECORD)!;
const h = (entry.headingDeg * Math.PI) / 180;
const origin = toLocal(entry.lat, entry.lon);
const toModel = (x: number, z: number): [number, number] => {
  const dx = x - origin.x, dz = z - origin.z;
  return [dx * Math.cos(h) + dz * Math.sin(h), -dx * Math.sin(h) + dz * Math.cos(h)];
};

describe("city-hall landmark", () => {
  it("replaces its city record and the tower drawn over it", () => {
    expect(entry.model).toBe("models/city-hall.glb");
    expect([...(entry.replacesBuildingIds ?? [])].sort()).toEqual([RECORD, `${RECORD}-tower`]);
    expect(record).toBeDefined();
  });

  it("is valid glTF within 30,000 to 150,000 triangles, textures 2048 px or smaller", async () => {
    const m = await loadModel("city-hall.glb");
    const report = await validateBytes(m.bytes, { maxIssues: 50 });
    expect(report.issues.numErrors, JSON.stringify(report.issues.messages.filter((x) => x.severity === 0).slice(0, 3))).toBe(0);
    const tris = triangleCount(m.doc);
    expect(tris).toBeGreaterThanOrEqual(30_000);
    expect(tris).toBeLessThanOrEqual(150_000);
    expect(m.bytes.length).toBeLessThan(3_000_000);
    const used = (m.json as { extensionsUsed?: string[] }).extensionsUsed ?? [];
    expect(used).toContain("EXT_meshopt_compression");
    expect(used).toContain("KHR_mesh_quantization");
    for (const t of m.doc.getRoot().listTextures()) {
      const size = t.getSize();
      expect(size, t.getName()).not.toBeNull();
      expect(Math.max(...size!), t.getName()).toBeLessThanOrEqual(2048);
    }
  });

  it("covers the record's outline, stands on the ground and reaches the spire height", async () => {
    const { doc } = await loadModel("city-hall.glb");
    const b = box(allPositions(doc));
    for (const [x, z] of record.footprint) {
      const [mx, mz] = toModel(x, z);
      expect(mx).toBeGreaterThan(b.min[0] - 1.5);
      expect(mx).toBeLessThan(b.max[0] + 1.5);
      expect(mz).toBeGreaterThan(b.min[2] - 1.5);
      expect(mz).toBeLessThan(b.max[2] + 1.5);
    }
    expect(b.min[1]).toBeLessThan(0);
    expect(b.max[1]).toBeGreaterThan(92);
    expect(b.max[1]).toBeLessThan(96);
  });

  it("glows only through light materials the renderer has a night level for", async () => {
    const m = await loadModel("city-hall.glb");
    for (const mat of m.json.materials ?? []) {
      const e = mat.emissiveFactor ?? [0, 0, 0];
      const name = mat.name ?? "";
      expect(e.some((v) => v > 0), name).toBe(name.startsWith("light_"));
      if (name.startsWith("light_")) expect(LIGHT_NIGHT_INTENSITY[lightBaseName(name)], name).toBeGreaterThan(0);
      if (mat.alphaMode) expect(mat.alphaMode, name).toBe("MASK");
    }
  });

  it("roofs in dark slate and gives the plaza its two groves", async () => {
    const m = await loadModel("city-hall.glb");
    const names = (m.json.materials ?? []).map((x) => x.name ?? "");
    expect(names).toContain("city_hall_slate_roof");
    expect(names.some((n) => /copper/.test(n))).toBe(false);
    const root = (m.json.nodes ?? []).find((n) => n.extras?.plaza);
    const plaza = root?.extras?.plaza as { trees: number[][] } | undefined;
    expect(plaza?.trees.length).toBeGreaterThanOrEqual(100);
    expect(plaza!.trees.filter(([x]) => x! < 0).length * 2).toBe(plaza!.trees.length);
  });

  it("has a far tier under 3,000 triangles with the same height", async () => {
    const far = await loadModel("city-hall_far.glb");
    const report = await validateBytes(far.bytes, { maxIssues: 50 });
    expect(report.issues.numErrors).toBe(0);
    expect(triangleCount(far.doc)).toBeLessThan(3_000);
    expect(box(allPositions(far.doc)).max[1]).toBeGreaterThan(92);
  });
});
