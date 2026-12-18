// Real street trees (pipeline/lib/street-trees.ts, src/render/street-trees.ts): species
// classes, heights from trunk diameter, and the committed sf output (the Embarcadero's palms,
// Chestnut St's street trees). No network.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Box3, InstancedMesh, Matrix4, Vector3 } from "three";
import { buildTrees, treeClass, treeHeight } from "../../pipeline/lib/street-trees.ts";
import { buildPalms, foliagePlacements, type TreeRecord } from "../../src/render/street-trees.ts";
import { toLatLon } from "../../src/geo/project.ts";
import { ROOT } from "../helpers.ts";

describe("tree classes and sizes", () => {
  it("sorts species into broadleaf, conifer and palm, and skips empty sites", () => {
    expect(treeClass("Platanus x hispanica :: Sycamore, London Plane")).toBe("broadleaf");
    expect(treeClass("Phoenix canariensis :: Canary Island Date Palm")).toBe("palm");
    expect(treeClass("Washingtonia robusta :: Mexican Fan Palm")).toBe("palm");
    expect(treeClass("Cupressus macrocarpa :: Monterey Cypress")).toBe("conifer");
    expect(treeClass("Planting site (cut) :: Planting Site (cut)")).toBeNull();
    expect(treeClass(":: To Be Determine")).toBeNull();
  });

  it("grows with trunk diameter, within each class's range", () => {
    expect(treeHeight("broadleaf", 4)).toBeLessThan(treeHeight("broadleaf", 20));
    expect(treeHeight("broadleaf", 200)).toBe(6.5);
    expect(treeHeight("conifer", 100)).toBeLessThanOrEqual(30);
    expect(treeHeight("palm", null)).toBe(8);
  });

  it("places rows in local metres, by tree id, once each", () => {
    const p = toLatLon(100, -50);
    const rows = [
      { treeid: "7", species: "Olea europaea :: Olive Tree", mapdbh: "10", latitude: String(p.lat), longitude: String(p.lon) },
      { treeid: "3", species: "Phoenix canariensis :: Canary Island Date Palm", latitude: String(p.lat), longitude: String(p.lon) },
      { treeid: "7", species: "Olea europaea :: Olive Tree", latitude: String(p.lat), longitude: String(p.lon) },
      { treeid: "9", species: "Planting site (cut) :: Planting Site (cut)", latitude: String(p.lat), longitude: String(p.lon) },
    ];
    const r = buildTrees(rows, () => true);
    expect(r.trees.map((t) => [t[0], t[3]])).toEqual([[3, 2], [7, 0]]);
    expect(r.trees[1]![1]).toBeCloseTo(100, 0);
    expect(r.trees[1]![2]).toBeCloseTo(-50, 0);
    expect(r.skipped).toBe(2);
  });
});

describe("sf street trees", () => {
  const doc = JSON.parse(readFileSync(join(ROOT, "public/tiles/sf/street-trees.json"), "utf8")) as { classes: string[]; trees: TreeRecord[] };
  const near = (x: number, z: number, r: number): TreeRecord[] => doc.trees.filter((t) => Math.hypot(t[1] - x, t[2] - z) < r);

  it("retains a citywide inventory with roadside trees after road-clearance curation", () => {
    expect(doc.trees.length).toBeGreaterThan(40000);
    expect(doc.classes).toEqual(["broadleaf", "conifer", "palm"]);
    expect(near(0, 0, 400).filter((t) => t[3] === 2).length).toBeGreaterThan(10);
    expect(near(-3750, -590, 150).length).toBeGreaterThan(5);
    expect(doc.trees.some(t => t[0] === 135582), "Drumm Street's former road-centre tree").toBe(false);
  });

  it("hands broadleaf and conifer trees to the foliage layer and draws the palms", () => {
    const sample = near(0, 0, 400);
    const placed = foliagePlacements(sample, doc.classes, () => 3);
    expect(placed.length).toBe(sample.filter((t) => t[3] !== 2).length);
    for (const p of placed) {
      expect(p.y).toBe(3);
      expect(p.scale).toBeGreaterThan(0.3);
    }
    const palms = buildPalms(sample, doc.classes, () => 3)!;
    expect(palms.children).toHaveLength(2);
  });

  it("fits the Rincon date palms to their aerial crowns and surveyed trunk diameters", () => {
    for (const [id, height, width, inches] of [[194375, 18.4, 6.8, 27], [194373, 19.5, 7.8, 29]] as const) {
      const dbh = inches * 0.0254;
      const palms = buildPalms([[id, 0, 0, 2, height, width, dbh]], doc.classes, () => 3)!;
      const crown = palms.getObjectByName("palm crowns") as InstancedMesh;
      const matrix = new Matrix4(), bounds = new Box3(), point = new Vector3();
      crown.getMatrixAt(0, matrix);
      const vertices = crown.geometry.getAttribute("position");
      for (let i = 0; i < vertices.count; i++) {
        bounds.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(matrix));
      }
      const size = bounds.getSize(point);
      expect(Math.abs(Math.max(size.x, size.z) - width)).toBeLessThan(0.45);
      expect(Math.abs(bounds.max.y - 3 - height)).toBeLessThan(0.5);
      expect(size.y).toBeGreaterThan(4);
      const trunk = palms.getObjectByName("palm trunks") as InstancedMesh;
      trunk.getMatrixAt(0, matrix);
      const positions = trunk.geometry.getAttribute("position");
      let radius = 0;
      for (let i = 0; i < positions.count; i++) {
        if (Math.abs(positions.getY(i) - 0.06) > 0.0001) continue;
        point.fromBufferAttribute(positions, i);
        radius = Math.max(radius, Math.hypot(point.x, point.z));
      }
      expect(2 * radius * point.setFromMatrixScale(matrix).x).toBeCloseTo(dbh, 3);
    }
  });

  it("keeps unmeasured date palms and plaza fan palms in distinct instanced crowns", () => {
    const classes = [...doc.classes, "fan-palm"];
    const palms = buildPalms([[1, 0, 0, 2, 8], [2, 1, 0, 3, 12]], classes, () => 0)!;
    const dates = palms.getObjectByName("palm crowns") as InstancedMesh;
    const fans = palms.getObjectByName("fan palm crowns") as InstancedMesh;
    expect(dates.geometry).not.toBe(fans.geometry);
    expect([dates.count, fans.count]).toEqual([1, 1]);
    expect((palms.getObjectByName("palm trunks") as InstancedMesh).count).toBe(2);
    expect(buildPalms([], classes, () => 0)).toBeNull();
  });
});
