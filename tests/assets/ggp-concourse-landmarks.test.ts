// The Golden Gate Park museum landmarks (assets/blender/models/de_young.py,
// academy_of_sciences.py, temple_of_music.py): valid glTF in budget, placed on the city records
// they replace, front toward the Music Concourse, glowing only through light_* materials.
import { validateBytes } from "gltf-validator";
import { describe, expect, it } from "vitest";
import placements from "../../content/landmarks.json" with { type: "json" };
import { toLocal } from "../../src/geo/project.ts";
import { lightBaseName, LIGHT_NIGHT_INTENSITY } from "../../src/render/lights.ts";
import { readJson } from "../helpers.ts";
import { allPositions, box, loadModel, triangleCount } from "./glb.ts";

interface Case { id: string; file: string; tile: string; record: string; budget: number; height: [number, number]; lights: string[] }
const CASES: Case[] = [
  { id: "de-young", file: "de-young.glb", tile: "t-14_5", record: "201006.0000063", budget: 60_000, height: [43, 46], lights: ["light_office_glass"] },
  { id: "california-academy-of-sciences", file: "academy-of-sciences.glb", tile: "t-13_5", record: "201006.0000017", budget: 150_000, height: [19, 23], lights: ["light_office_glass"] },
  { id: "spreckels-temple-of-music", file: "spreckels-temple-of-music.glb", tile: "t-14_5", record: "201006.0006337", budget: 80_000, height: [19, 21.5], lights: ["light_tower_flood"] },
];
const CONCOURSE = toLocal(37.7706596, -122.4674887); // the central lawn circle (waterfront/ggp-concourse/layout.json)

describe.each(CASES)("$id", (c) => {
  const entry = placements.landmarks.find((l) => l.id === c.id)!;
  const tile = readJson<{ buildings: Array<{ id: string; footprint: [number, number][]; baseY: number }> }>(`public/tiles/sf/${c.tile}.collider.json`);
  const rec = tile.buildings.find((b) => b.id === c.record)!;

  it("is listed after the Conservatory and replaces its record and the record's tower block", () => {
    const ids = placements.landmarks.map((l) => l.id);
    expect(ids.indexOf(c.id)).toBeGreaterThan(ids.indexOf("conservatory-of-flowers"));
    expect(entry.model).toBe(`models/${c.file}`);
    expect([...(entry.replacesBuildingIds ?? [])].sort()).toEqual([c.record, `${c.record}-tower`]);
    expect(tile.buildings.some((b) => b.id === `${c.record}-tower`)).toBe(true);
  });

  it("is valid glTF within its triangle budget and file size", async () => {
    const m = await loadModel(c.file);
    const report = await validateBytes(m.bytes, { maxIssues: 50 });
    expect(report.issues.numErrors, JSON.stringify(report.issues.messages.filter((x) => x.severity === 0).slice(0, 3))).toBe(0);
    const tris = triangleCount(m.doc);
    expect(tris).toBeGreaterThan(2_000);
    expect(tris).toBeLessThanOrEqual(c.budget);
    expect(m.bytes.length).toBeLessThan(c.id === "de-young" ? 8_000_000 : 6_000_000);
  });

  it("covers its record's plan when placed, and stands its full height", async () => {
    const { doc } = await loadModel(c.file);
    const b = box(allPositions(doc));
    expect(b.max[1]).toBeGreaterThan(c.height[0]);
    expect(b.max[1]).toBeLessThan(c.height[1]);
    const o = toLocal(entry.lat, entry.lon);
    const h = (entry.headingDeg * Math.PI) / 180;
    // world -> model (the renderer turns the model by -heading about +y)
    for (const [x, z] of rec.footprint) {
      const dx = x - o.x, dz = z - o.z;
      const mx = dx * Math.cos(h) + dz * Math.sin(h), mz = -dx * Math.sin(h) + dz * Math.cos(h);
      expect(mx).toBeGreaterThan(b.min[0] - 1.5);
      expect(mx).toBeLessThan(b.max[0] + 1.5);
      expect(mz).toBeGreaterThan(b.min[2] - 1.5);
      expect(mz).toBeLessThan(b.max[2] + 1.5);
    }
    // the front (-z) faces the Concourse
    const dx = CONCOURSE.x - o.x, dz = CONCOURSE.z - o.z;
    expect(-dx * Math.sin(h) + dz * Math.cos(h)).toBeLessThan(0);
  });

  it("glows at night only through light_* materials the renderer knows, and never blends", async () => {
    const { json } = await loadModel(c.file);
    const names = (json.materials ?? []).map((m) => m.name ?? "");
    for (const m of json.materials ?? []) {
      const lit = (m.emissiveFactor ?? [0, 0, 0]).some((v) => v > 0.01);
      expect(lit, m.name).toBe((m.name ?? "").startsWith("light_"));
      if (lit) expect(LIGHT_NIGHT_INTENSITY[lightBaseName(m.name!)], m.name).toBeGreaterThan(0);
      expect(m.alphaMode ?? "OPAQUE", m.name).not.toBe("BLEND");
    }
    for (const l of c.lights) expect(names.map(lightBaseName)).toContain(l);
  });
});
