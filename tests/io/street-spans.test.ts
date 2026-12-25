// The Embarcadero Center podium bridges over Davis, Drumm and Front St (src/io/street-spans.ts):
// the audit witnesses stay drivable at grade and the decks stay solid where they are drawn.
import { describe, expect, it } from "vitest";
import { loadWorldFiles } from "../helpers.ts";
import { STREET_SPANS, STREET_SPAN_DECK_M, splitAtChord, splitRecord, signedArea } from "../../src/io/street-spans.ts";
import { replaceLandmarkWorld } from "../../src/io/landmark-world.ts";
import { worldFingerprint } from "../../src/net/world-id.ts";
import { decodeColliderPack } from "../../src/sim/pack.ts";
import { UNDER_CLEARANCE_M, blocksBand, buildWorld, circleBlocked, groundHeight, nearbyBuildings, pointInPolygon, type BuildingCollider, type TileCollider } from "../../src/sim/world.ts";
import type { RoadsFile } from "../../src/sim/roads.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../helpers.ts";

const files = loadWorldFiles("sf");
const world = buildWorld(files.tiles, files.roads as RoadsFile);
const byId = new Map(files.tiles.flatMap((t) => t.buildings.map((b) => [b.id, b] as const)));
const raw = decodeColliderPack(new Uint8Array(readFileSync(join(ROOT, "public/tiles/sf", files.manifest.worldColliders!)))).tiles;
const rawById = new Map(raw.flatMap((t) => t.buildings.map((b) => [b.id, b] as const)));

/** The audit's predicate (scripts/qa/waterfront-road-seams.mjs): footprints blocking a cab's band at a grounded sample. */
function blockers(x: number, z: number): string[] {
  const y = groundHeight(world, x, z);
  return nearbyBuildings(world, x, z, 0.1).filter((b) => pointInPolygon(x, z, b.footprint) && blocksBand(b, y + 0.15, y + 1.65)).map((b) => b.id);
}
function samples(edgeId: string, lanes = true): Array<{ x: number; z: number }> {
  const edge = world.roads!.edges.find((e) => e.id === edgeId)!;
  const out: Array<{ x: number; z: number }> = [];
  const paths = lanes ? [edge.center, ...edge.lanePaths.flat()] : [edge.center];
  for (const p of paths) for (let i = 1; i < p.xs.length; i++) {
    const ax = p.xs[i - 1]!, az = p.zs[i - 1]!, dx = p.xs[i]! - ax, dz = p.zs[i]! - az, n = Math.max(1, Math.ceil(Math.hypot(dx, dz)));
    for (let j = 0; j <= n; j++) out.push({ x: ax + (dx * j) / n, z: az + (dz * j) / n });
  }
  return out;
}

describe("street spans: the cut itself", () => {
  // A podium with a 4 m strip that bridges a street to x = 30.
  const ring: Array<[number, number]> = [[0, 0], [0, 10], [10, 10], [10, 6], [30, 6], [30, 2], [10, 2], [10, 0]];
  it("splits along the chord into a strip and the rest, keeping winding, vertices and area", () => {
    const [strip, rest] = splitAtChord(ring, [[10, 6], [10, 2]], [20, 4], "test");
    expect(strip).toEqual([[10, 6], [30, 6], [30, 2], [10, 2]]);
    expect(rest).toEqual([[10, 2], [10, 0], [0, 0], [0, 10], [10, 10], [10, 6]]);
    expect(Math.sign(signedArea(strip))).toBe(Math.sign(signedArea(ring)));
    expect(signedArea(strip) + signedArea(rest)).toBeCloseTo(signedArea(ring), 9);
  });
  it("refuses a chord that is an edge, leaves the footprint, misses a vertex, or a street point on neither side", () => {
    expect(() => splitAtChord(ring, [[10, 6], [30, 6]], [20, 4], "edge")).toThrow("not a diagonal");
    expect(() => splitAtChord(ring, [[30, 6], [10, 0]], [20, 4], "outside")).toThrow(/leaves the footprint|crosses/);
    expect(() => splitAtChord(ring, [[10, 6.5], [10, 2]], [20, 4], "moved")).toThrow("expected one footprint vertex");
    expect(() => splitAtChord(ring, [[10, 6], [10, 2]], [50, 4], "away")).toThrow("not on exactly one side");
  });
  it("fails loudly when the record's parcel changed, and never leaves less than the pass-under clearance", () => {
    const b: BuildingCollider & { meta?: Record<string, unknown> } = { id: "x", footprint: ring, baseY: 0, topY: 11, meta: { parcel: "9999999" } };
    const correction = { building: "x", parcel: "0000001", label: "test", cuts: [{ name: "s", road: "S", neck: [[10, 6], [10, 2]] as const, under: [20, 4] as const }] };
    expect(() => splitRecord(b, correction)).toThrow("the footprint record changed");
    expect(() => splitRecord({ ...b, meta: undefined, topY: STREET_SPAN_DECK_M + UNDER_CLEARANCE_M - 0.1 }, correction)).toThrow("clearance");
    const [podium, deck] = splitRecord({ ...b, meta: { parcel: "0000001", tower: "x-tower" } }, correction) as Array<BuildingCollider & { meta?: Record<string, unknown> }>;
    expect(podium!.id).toBe("x");
    expect(podium!.meta?.tower).toBe("x-tower");
    expect(deck).toMatchObject({ id: "x:span:s", baseY: 0, topY: 11, underY: 11 - STREET_SPAN_DECK_M });
    expect(deck!.meta?.tower).toBeUndefined();
  });
  it("touches no other world and returns the same tiles when none of the records is present", () => {
    const tile: TileCollider = { tileId: "t", ground: null, buildings: [{ id: "201006.0000158", footprint: ring, baseY: 0, topY: 11 }] };
    expect(replaceLandmarkWorld([tile], "dev").tiles[0]).toBe(tile);
    const empty: TileCollider = { tileId: "t", ground: null, buildings: [] };
    expect(replaceLandmarkWorld([empty], "sf").tiles[0]).toBe(empty);
  });
});

describe("street spans in the real SF world", () => {
  it("the four Embarcadero Center crossings are drivable at grade on every centre and lane sample", () => {
    // Before: the solid records block exactly these samples (the audit's witnesses).
    const solid = buildWorld(raw);
    const before = (x: number, z: number): string[] => {
      const y = groundHeight(solid, x, z);
      return nearbyBuildings(solid, x, z, 0.1).filter((b) => pointInPolygon(x, z, b.footprint) && blocksBand(b, y + 0.15, y + 1.65)).map((b) => b.id);
    };
    for (const [edge, ids] of [["c4607000", ["201006.0000158", "201006.0000189"]], ["c4971000", ["201006.0000189"]], ["c5871000", ["201006.0000158"]]] as const) {
      const pts = samples(edge);
      expect(new Set(pts.flatMap((p) => before(p.x, p.z))), `${edge} before`).toEqual(new Set(ids));
      expect(pts.flatMap((p) => blockers(p.x, p.z)), `${edge} after`).toEqual([]);
      // A 1 m circle along the centre line is clear too (the agents' and road graph's test).
      expect(samples(edge, false).filter((p) => circleBlocked(world, p.x, p.z, 1)), `${edge} circles`).toEqual([]);
    }
  });

  it("keeps the Pier 39 garage and shops solid and opens both Embarcadero carriageways below the pedestrian bridge", () => {
    const id = "201006.0000037";
    const source = rawById.get(id)!;
    const pier = byId.get(id)!;
    const garage = byId.get(`${id}:span:garage`)!;
    const bridge = byId.get(`${id}:span:pier39`)!;
    expect([pier, garage, bridge].reduce((area, b) => area + signedArea(b.footprint), 0)).toBeCloseTo(signedArea(source.footprint), 6);
    expect(pier.underY).toBeUndefined();
    expect(garage.underY).toBeUndefined();
    expect(bridge.underY).toBe(9.5);
    expect(bridge.topY).toBe(10.4);
    const columns = [...byId.values()].filter(b => b.id.startsWith(bridge.id + ":column:"));
    expect(columns).toHaveLength(6);
    for (const post of columns) {
      const x = post.footprint.reduce((sum, p) => sum + p[0], 0) / post.footprint.length;
      const z = post.footprint.reduce((sum, p) => sum + p[1], 0) / post.footprint.length;
      expect(pointInPolygon(x, z, bridge.footprint), post.id).toBe(true);
      expect(blockers(x, z)).toContain(post.id);
    }
    for (const edge of ["c12562101", "c12562201"]) {
      const below = samples(edge).filter(({ x, z }) => pointInPolygon(x, z, bridge.footprint));
      expect(below.length).toBeGreaterThan(0);
      for (const { x, z } of below) {
        expect(bridge.underY! - groundHeight(world, x, z)).toBeGreaterThan(5);
        expect(circleBlocked(world, x, z, 1)).toBe(false);
      }
    }
  });

  it("each deck is the record's own strip, solid from its underside to the roof, high enough to pass under", () => {
    for (const correction of STREET_SPANS.filter(c => c.parcel !== "0015001" && !c.whole)) {
      const source = rawById.get(correction.building)!;
      const podium = byId.get(correction.building)!;
      const decks = correction.cuts.map((c) => byId.get(`${correction.building}:span:${c.name}`)!);
      // No footprint area is lost or added, and every vertex is one of the record's.
      const area = Math.abs(signedArea(podium.footprint)) + decks.reduce((s, d) => s + Math.abs(signedArea(d.footprint)), 0);
      expect(area).toBeCloseTo(Math.abs(signedArea(source.footprint)), 6);
      const vertices = new Set(source.footprint.map((p) => p.join(",")));
      for (const piece of [podium, ...decks]) for (const p of piece.footprint) expect(vertices.has(p.join(","))).toBe(true);
      expect(podium.underY).toBeUndefined();
      for (const [i, deck] of decks.entries()) {
        const { under, solid, elevations } = correction.cuts[i]!;
        if (solid) { expect(deck.underY).toBeUndefined(); expect(deck.topY).toBe(source.topY); continue; }
        const [x, z] = under, ground = groundHeight(world, x, z);
        expect(pointInPolygon(x, z, deck.footprint)).toBe(true);
        expect(pointInPolygon(x, z, podium.footprint)).toBe(false);
        expect(deck.topY).toBe(elevations?.[1] ?? source.topY);
        expect(deck.underY! - ground).toBeGreaterThanOrEqual(UNDER_CLEARANCE_M);
        // A cab passes under; anything at deck level hits it, as drawn.
        expect(blocksBand(deck, ground + 0.15, ground + 1.65)).toBe(false);
        expect(blocksBand(deck, deck.underY! + 0.2, deck.topY - 0.2)).toBe(true);
        expect(blocksBand(deck, ground + 0.15, deck.underY! + 0.2)).toBe(true);
      }
      // The podium stays solid at grade just inside each chord.
      for (const cut of correction.cuts.filter((c) => !c.solid)) {
        const [a, b] = cut.neck, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        const inward = [mx + (mx - cut.under[0]) * 0.1, mz + (mz - cut.under[1]) * 0.1] as const;
        expect(pointInPolygon(inward[0], inward[1], podium.footprint), `${correction.building} ${cut.name}`).toBe(true);
        expect(circleBlocked(world, inward[0], inward[1], 0.3)).toBe(true);
      }
    }
  });

  it("a record that is a bridge from end to end becomes one deck over its street", () => {
    const whole = STREET_SPANS.filter((c) => c.whole);
    expect(whole.length).toBeGreaterThan(0);
    for (const { building, whole: w } of whole) {
      const source = rawById.get(building)!, deck = byId.get(`${building}:span:${w!.name}`)!;
      expect(byId.has(building)).toBe(false);
      expect(deck.footprint).toEqual(source.footprint);
      expect([deck.underY, deck.topY]).toEqual([...w!.elevations]);
      for (const [x, z] of deck.footprint) expect(deck.underY! - groundHeight(world, x, z)).toBeGreaterThanOrEqual(UNDER_CLEARANCE_M);
    }
  });

  it("every client gets the same cut, and it is part of the world fingerprint", () => {
    const spans = files.landmarkReplacements!.filter((l) => l.kind === "street-span");
    expect(spans.map((l) => l.id).sort()).toEqual(["0000037", "0000158", "0000189", "0000664", "0000792", "0000802", "0006661", "0021341"].map((n) => `street-span:201006.${n}`));
    // The per-tile JSON path (fallback collider) produces the same pieces as the pack.
    const json = JSON.parse(readFileSync(join(ROOT, "public/tiles/sf/t-1_0.collider.json"), "utf8")) as TileCollider;
    const fromJson = replaceLandmarkWorld([json], "sf").tiles[0]!.buildings.filter((b) => b.id.startsWith("201006.0000158") || b.id.startsWith("201006.0000189"));
    const strip = (b: BuildingCollider) => ({ id: b.id, footprint: b.footprint, baseY: b.baseY, topY: b.topY, underY: b.underY });
    expect(fromJson.map(strip)).toEqual(files.tiles.flatMap((t) => t.buildings).filter((b) => b.id.startsWith("201006.0000158") || b.id.startsWith("201006.0000189")).map(strip));
    const changed = { ...files, landmarkReplacements: files.landmarkReplacements!.map((l) => l.kind !== "street-span" ? l : { ...l, colliders: l.colliders.map((c) => c.underY === undefined ? c : { ...c, underY: c.underY + 0.5 }) }) };
    expect(worldFingerprint(changed)).not.toBe(worldFingerprint(files));
  });
});
