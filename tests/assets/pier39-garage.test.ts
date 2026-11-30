// The Pier 39 parking garage (assets/blender/models/pier39_garage.py): valid glTF in budget, placed
// on the garage piece that src/io/street-spans.ts cuts from the combined Pier 39 record, the third
// level at the pedestrian bridge's walking surface, glowing only through light_* materials, a far
// tier under 3,000 triangles, and a stall list for the parked cars inside the plan.
import { validateBytes } from "gltf-validator";
import { describe, expect, it } from "vitest";
import placements from "../../content/landmarks.json" with { type: "json" };
import { toLocal } from "../../src/geo/project.ts";
import { splitStreetSpans } from "../../src/io/street-spans.ts";
import { lightBaseName, LIGHT_NIGHT_INTENSITY } from "../../src/render/lights.ts";
import type { TileCollider } from "../../src/sim/world.ts";
import { readJson } from "../helpers.ts";
import { allPositions, box, loadModel, triangleCount } from "./glb.ts";
import { parkedPlacements } from "../../waterfront/pier39-garage/parked.mjs";

const PIECE = "201006.0000037:span:garage";
const entry = placements.landmarks.find((l) => l.id === "pier39-garage")!;
const tile = readJson<TileCollider>("public/tiles/sf/t-4_-3.collider.json");
const pieces = splitStreetSpans([tile], "sf").tiles[0]!.buildings;
const garage = pieces.find((b) => b.id === PIECE)!;
const bridge = pieces.find((b) => b.id === "201006.0000037:span:pier39")!;
const h = (entry.headingDeg * Math.PI) / 180;
const origin = toLocal(entry.lat, entry.lon);
// world -> model (the renderer turns the model by -heading about +y)
const toModel = (x: number, z: number): [number, number] => {
  const dx = x - origin.x, dz = z - origin.z;
  return [dx * Math.cos(h) + dz * Math.sin(h), -dx * Math.sin(h) + dz * Math.cos(h)];
};
const insideRing = (x: number, z: number, ring: ReadonlyArray<readonly [number, number]>): boolean => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!, [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

describe("pier39-garage landmark", () => {
  it("replaces exactly the garage piece of the Pier 39 record, and the piece exists", () => {
    expect(entry.model).toBe("models/pier39-garage.glb");
    expect(entry.replacesBuildingIds).toEqual([PIECE]);
    expect(garage).toBeDefined();
    expect(tile.buildings.some((b) => b.id === `${PIECE}-tower` || b.id === "201006.0000037-tower")).toBe(false);
  });

  it("keeps the garage solid for walkers and cars: its collider is a full prism from the street to over the roof", () => {
    // The landmark replaces only the drawing (src/render/landmark-replacements.ts); the sim keeps the piece.
    expect(garage.underY).toBeUndefined();
    expect(garage.topY - garage.baseY).toBeGreaterThan(14);
    expect(bridge.underY).toBeGreaterThan(garage.baseY + 4);
  });

  it("is valid glTF within 30,000 to 120,000 triangles, textures 2048 px or smaller", async () => {
    const m = await loadModel("pier39-garage.glb");
    const report = await validateBytes(m.bytes, { maxIssues: 50 });
    expect(report.issues.numErrors, JSON.stringify(report.issues.messages.filter((x) => x.severity === 0).slice(0, 3))).toBe(0);
    const tris = triangleCount(m.doc);
    expect(tris).toBeGreaterThanOrEqual(30_000);
    expect(tris).toBeLessThanOrEqual(120_000);
    expect(m.bytes.length).toBeLessThan(6_000_000);
    for (const t of m.doc.getRoot().listTextures()) {
      const size = t.getSize();
      expect(size, t.getName()).not.toBeNull();
      expect(Math.max(...size!), t.getName()).toBeLessThanOrEqual(2048);
    }
  });

  it("covers the piece's outline when placed, stands on the street and reaches the surveyed roof", async () => {
    const { doc } = await loadModel("pier39-garage.glb");
    const b = box(allPositions(doc));
    for (const [x, z] of garage.footprint) {
      const [mx, mz] = toModel(x, z);
      expect(mx).toBeGreaterThan(b.min[0] - 1.5);
      expect(mx).toBeLessThan(b.max[0] + 1.5);
      expect(mz).toBeGreaterThan(b.min[2] - 1.5);
      expect(mz).toBeLessThan(b.max[2] + 1.5);
    }
    // The model's front (-z) faces The Embarcadero (north), its x axis runs along Beach Street.
    expect(Math.abs(((entry.headingDeg - 351 + 540) % 360) - 180)).toBeLessThan(3);
    expect(b.min[1]).toBeLessThan(0);
    // the decks' roof parapet and towers: LiDAR puts the roof 12 to 18 m over the street
    expect(b.max[1]).toBeGreaterThan(15.5);
    expect(b.max[1]).toBeLessThan(23);
  });

  it("puts level 3 at the pedestrian bridge's walking surface", async () => {
    const { json } = await loadModel("pier39-garage.glb");
    const root = (json.nodes ?? []).find((n) => n.name === "pier39_garage")!;
    const levels = root.extras!.levels as number[];
    expect(levels).toHaveLength(6);
    const ground = garage.baseY; // the record's lowest ground, within a few centimetres of the placement
    expect(Math.abs(ground + levels[2]! - bridge.topY)).toBeLessThan(0.15);
    for (let i = 1; i < levels.length; i++) expect(levels[i]! - levels[i - 1]!).toBeGreaterThan(2.6);
  });

  it("lists parked cars inside the plan, on the decks and the roof", async () => {
    const { json } = await loadModel("pier39-garage.glb");
    const root = (json.nodes ?? []).find((n) => n.name === "pier39_garage")!;
    const cars = parkedPlacements(root.extras);
    expect(cars.length).toBeGreaterThan(250);
    expect(cars.length).toBeLessThan(700);
    const ring = garage.footprint.map(([x, z]) => toModel(x, z));
    for (const c of cars) expect(insideRing(c.x, c.z, ring), `${c.x},${c.z}`).toBe(true);
    expect(new Set(cars.map((c) => c.y)).size).toBe(6);
    expect(cars.some((c) => c.roof)).toBe(true);
  });

  it("glows at night only through light_* materials the renderer knows, and never blends", async () => {
    for (const file of ["pier39-garage.glb", "pier39-garage_far.glb"]) {
      const { json } = await loadModel(file);
      for (const m of json.materials ?? []) {
        const lit = (m.emissiveFactor ?? [0, 0, 0]).some((v) => v > 0.01);
        expect(lit, m.name).toBe((m.name ?? "").startsWith("light_"));
        if (lit) expect(LIGHT_NIGHT_INTENSITY[lightBaseName(m.name!)], m.name).toBeGreaterThan(0);
        expect(m.alphaMode ?? "OPAQUE", m.name).not.toBe("BLEND");
      }
    }
    const names = (await loadModel("pier39-garage.glb")).json.materials!.map((m) => lightBaseName(m.name ?? ""));
    for (const l of ["light_office_glass", "light_tower_flood", "light_bridge_lamp"]) expect(names).toContain(l);
  });

  it("has a far tier under 3,000 triangles with the same outline", async () => {
    const far = await loadModel("pier39-garage_far.glb");
    const near = await loadModel("pier39-garage.glb");
    const report = await validateBytes(far.bytes, { maxIssues: 20 });
    expect(report.issues.numErrors).toBe(0);
    expect(triangleCount(far.doc)).toBeLessThan(3_000);
    const a = box(allPositions(far.doc)), b = box(allPositions(near.doc));
    for (const k of [0, 2]) {
      expect(Math.abs(a.min[k]! - b.min[k]!)).toBeLessThan(3);
      expect(Math.abs(a.max[k]! - b.max[k]!)).toBeLessThan(3);
    }
  });
});
