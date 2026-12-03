// Oracle Park (assets/blender/models/oracle_park.py): the landmark model adds the statue, signs, banners,
// the bottle's label, flags, kayaks and palm lights to the code-built ballpark (waterfront/ballpark/).
// Valid glTF, packed, textures 2,048 px or smaller, glowing only through light_* materials the renderer
// knows, placed at home plate on the ballpark's records, and a far tier of the whole park under 3,000 triangles.
import { validateBytes } from "gltf-validator";
import { describe, expect, it } from "vitest";
import placements from "../../content/landmarks.json" with { type: "json" };
import { toLocal } from "../../src/geo/project.ts";
import { lightBaseName, LIGHT_NIGHT_INTENSITY } from "../../src/render/lights.ts";
import { readJson } from "../helpers.ts";
import { allPositions, box, loadModel, triangleCount } from "./glb.ts";

const entry = placements.landmarks.find((l) => l.id === "oracle-park")!;
const site = readJson<{ home: [number, number]; y0: number; groundHome: number; footprint: [number, number][]; plinth: { x: number; z: number } }>(
  "assets/blender/data/oracle-park-site.json",
);

describe("oracle-park landmark", () => {
  it("stands at home plate with model axes on world axes, on the ballpark's three records", () => {
    expect(entry.model).toBe("models/oracle-park.glb");
    expect(entry.headingDeg).toBe(0);
    const o = toLocal(entry.lat, entry.lon);
    expect(Math.hypot(o.x - site.home[0], o.z - site.home[1])).toBeLessThan(0.05);
    expect([...(entry.replacesBuildingIds ?? [])].sort()).toEqual(["201006.0000003", "201006.0000003-tower", "201006.0168987"]);
  });

  it("is valid packed glTF, 8,000 to 150,000 triangles, textures 2048 px or smaller", async () => {
    const m = await loadModel("oracle-park.glb");
    const report = await validateBytes(m.bytes, { maxIssues: 50 });
    expect(report.issues.numErrors, JSON.stringify(report.issues.messages.filter((x) => x.severity === 0).slice(0, 3))).toBe(0);
    const tris = triangleCount(m.doc);
    expect(tris).toBeGreaterThanOrEqual(8_000);
    expect(tris).toBeLessThanOrEqual(150_000);
    expect(m.bytes.length).toBeLessThan(1_500_000);
    const used = (m.json as { extensionsUsed?: string[] }).extensionsUsed ?? [];
    expect(used).toContain("EXT_meshopt_compression");
    expect(used).toContain("KHR_mesh_quantization");
    for (const t of m.doc.getRoot().listTextures()) {
      const size = t.getSize();
      expect(size, t.getName()).not.toBeNull();
      expect(Math.max(...size!), t.getName()).toBeLessThanOrEqual(2048);
    }
  });

  it("gives the field level and the far tier in its root extras, and spans the plaza, the roof sign and the cove", async () => {
    const m = await loadModel("oracle-park.glb");
    const root = (m.json.nodes ?? []).find((n) => n.extras?.oraclePark);
    expect(root?.extras?.far).toBe("models/oracle-park_far.glb");
    expect(root?.extras?.fieldY as number).toBeCloseTo(site.y0 - site.groundHome, 2);
    const b = box(allPositions(m.doc));
    // the statue (west), the kayaks (south, on the water below the ground at home plate), the scoreboard flags (east)
    expect(b.min[0]).toBeLessThan(site.plinth.x - site.home[0] + 1);
    expect(b.max[0]).toBeGreaterThan(150);
    expect(b.max[2]).toBeGreaterThan(95);
    expect(b.min[1]).toBeLessThan(-3);
    expect(b.max[1]).toBeGreaterThan(38);
    expect(b.max[1]).toBeLessThan(52);
  });

  it("glows only through light materials the renderer has a night level for", async () => {
    for (const file of ["oracle-park.glb", "oracle-park_far.glb"]) {
      const m = await loadModel(file);
      for (const mat of m.json.materials ?? []) {
        const e = mat.emissiveFactor ?? [0, 0, 0];
        const name = mat.name ?? "";
        expect(e.some((v) => v > 0), name).toBe(name.startsWith("light_"));
        if (name.startsWith("light_")) expect(LIGHT_NIGHT_INTENSITY[lightBaseName(name)], name).toBeGreaterThan(0);
        if (mat.alphaMode) expect(mat.alphaMode, name).toBe("MASK");
      }
    }
  });

  it("shows the palm lights at night only", async () => {
    const m = await loadModel("oracle-park.glb");
    const strings = (m.json.nodes ?? []).find((n) => n.name === "light_bridge_lamp");
    expect(strings?.extras?.nightLight).toBe(true);
  });

  it("has a far tier of the whole park under 3,000 triangles", async () => {
    const far = await loadModel("oracle-park_far.glb");
    const report = await validateBytes(far.bytes, { maxIssues: 50 });
    expect(report.issues.numErrors).toBe(0);
    expect(triangleCount(far.doc)).toBeLessThan(3_000);
    expect(triangleCount(far.doc)).toBeGreaterThan(600);
    const b = box(allPositions(far.doc));
    // it covers the record's outline and reaches the light towers
    for (const [x, z] of site.footprint) {
      expect(x - site.home[0]).toBeGreaterThan(b.min[0] - 1.5);
      expect(x - site.home[0]).toBeLessThan(b.max[0] + 1.5);
      expect(z - site.home[1]).toBeGreaterThan(b.min[2] - 1.5);
      expect(z - site.home[1]).toBeLessThan(b.max[2] + 1.5);
    }
    expect(b.max[1]).toBeGreaterThan(50);
  });
});
