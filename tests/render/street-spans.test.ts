// The renderer draws the Embarcadero Center street decks exactly as the sim collides with them:
// the shipped t-1_0.glb is loaded with the game's loader, cut, and probed with the same rays a
// cab and a camera would see (src/render/street-spans.ts, src/io/street-spans.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ROOT, loadWorldFiles } from "../helpers.ts";
import { loadGlbWithThree } from "../pipeline/util.ts";
import { STREET_SPANS } from "../../src/io/street-spans.ts";
import { cutStreetSpans } from "../../src/render/street-spans.ts";
import { MeshBuilder, addBuilding } from "../../src/render/tile-geometry.ts";
import { buildWorld, groundHeight, type BuildingCollider } from "../../src/sim/world.ts";
import type { RoadsFile } from "../../src/sim/roads.ts";

const files = loadWorldFiles("sf");
const world = buildWorld(files.tiles, files.roads as RoadsFile);
const spans = files.landmarkReplacements!.filter((l) => l.kind === "street-span");
const pieces = new Map(spans.flatMap((s) => s.colliders.map((c) => [c.id, c] as const)));
const AREA = { minX: -500, maxX: -230, minZ: 0, maxZ: 140 };

type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
async function bakedBuildings(tile = "t-1_0"): Promise<{ mesh: THREE.Mesh; geo: THREE.BufferGeometry }> {
  const group = await loadGlbWithThree(new Uint8Array(readFileSync(join(ROOT, `public/tiles/sf/${tile}.glb`))));
  group.updateMatrixWorld(true);
  const mesh = group.getObjectByName("buildings") as THREE.Mesh;
  // As the streamer does: the pipeline's node extras become the hideable ranges.
  mesh.geometry.userData.fcBuildings ??= (mesh.userData as { buildings?: unknown }).buildings;
  return { mesh, geo: mesh.geometry };
}
function triangles(geo: THREE.BufferGeometry, matrix: THREE.Matrix4, area = AREA): Tri[] {
  const pos = geo.getAttribute("position"), index = geo.getIndex()!, out: Tri[] = [];
  for (let i = 0; i + 2 < index.count; i += 3) {
    const t = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index.getX(i + k)).applyMatrix4(matrix)) as Tri;
    if (t.every((v) => v.x < area.minX || v.x > area.maxX || v.z < area.minZ || v.z > area.maxZ)) continue;
    if (t[0].equals(t[1]) && t[1].equals(t[2])) continue;
    out.push(t);
  }
  return out;
}
/** Möller–Trumbore against the segment a→b; returns the hit points. */
function hits(tris: readonly Tri[], a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] {
  const d = b.clone().sub(a), out: THREE.Vector3[] = [];
  for (const [p, q, r] of tris) {
    const e1 = q.clone().sub(p), e2 = r.clone().sub(p), h = d.clone().cross(e2), det = e1.dot(h);
    if (Math.abs(det) < 1e-10) continue;
    const s = a.clone().sub(p), u = s.dot(h) / det;
    if (u < 0 || u > 1) continue;
    const qv = s.clone().cross(e1), v = d.dot(qv) / det;
    if (v < 0 || u + v > 1) continue;
    const t = e2.dot(qv) / det;
    if (t >= 0 && t <= 1) out.push(a.clone().addScaledVector(d, t));
  }
  return out;
}
/** A cab's drive along an edge's centre line, 1 m above the ground, in 1 m steps. */
function drive(tris: readonly Tri[], edgeId: string): THREE.Vector3[] {
  const c = world.roads!.edges.find((e) => e.id === edgeId)!.center, out: THREE.Vector3[] = [];
  for (let i = 1; i < c.xs.length; i++) {
    const ax = c.xs[i - 1]!, az = c.zs[i - 1]!, dx = c.xs[i]! - ax, dz = c.zs[i]! - az, n = Math.ceil(Math.hypot(dx, dz));
    for (let j = 0; j < n; j++) {
      const x0 = ax + (dx * j) / n, z0 = az + (dz * j) / n, x1 = ax + (dx * (j + 1)) / n, z1 = az + (dz * (j + 1)) / n;
      out.push(...hits(tris, new THREE.Vector3(x0, groundHeight(world, x0, z0) + 1, z0), new THREE.Vector3(x1, groundHeight(world, x1, z1) + 1, z1)));
    }
  }
  return out;
}

describe("street spans in the renderer", () => {
  it("a cab driving Davis, Drumm and Front St hit the baked strips before the cut and hits nothing after", async () => {
    const before = await bakedBuildings();
    const solid = triangles(before.geo, before.mesh.matrixWorld);
    const after = await bakedBuildings();
    const extra = cutStreetSpans(after.geo, after.mesh.matrixWorld, spans)!;
    expect(extra).not.toBeNull();
    const drawn = [...triangles(after.geo, after.mesh.matrixWorld), ...triangles(extra, new THREE.Matrix4())];
    for (const edge of ["c4607000", "c4971000", "c5871000"]) {
      expect(drive(solid, edge).length, `${edge} before`).toBeGreaterThan(0);
      expect(drive(drawn, edge), `${edge} after`).toEqual([]);
    }
  });

  it("draws an open crossing below the Pier 39 pedestrian bridge in both directions", async () => {
    const area = { minX: -1530, maxX: -1450, minZ: -1455, maxZ: -1395 };
    const { mesh, geo } = await bakedBuildings("t-4_-3");
    const before = triangles(geo, mesh.matrixWorld, area);
    const extra = cutStreetSpans(geo, mesh.matrixWorld, spans)!;
    const after = [...triangles(geo, mesh.matrixWorld, area), ...triangles(extra, new THREE.Matrix4(), area)];
    for (const id of ["c12562101", "c12562201"]) {
      expect(drive(before, id).length).toBeGreaterThan(0);
      expect(drive(after, id)).toEqual([]);
    }
    const heights = hits(after, new THREE.Vector3(-1483, 4, -1421), new THREE.Vector3(-1483, 15, -1421))
      .map(p => Math.round(p.y * 10) / 10).sort((a, b) => a - b);
    // This ray hits the median cap, then the slab. There is open sky above the walking surface.
    expect(heights[0]).toBeCloseTo(9.2);
    expect(heights.at(-1)).toBeCloseTo(10.4);
    // At waist height most side-on rays pass through the pickets, with a minority hitting steel.
    const crossings = Array.from({ length: 42 }, (_, i) => {
      const z = -1426 + i * 0.071;
      return hits(after, new THREE.Vector3(-1490, 11.06, z), new THREE.Vector3(-1482, 11.06, z)).length;
    });
    const blocked = crossings.filter(n => n > 0).length;
    expect(blocked).toBeGreaterThan(0);
    expect(blocked).toBeLessThan(crossings.length / 2);
    // The simulation-only JSON fallback must draw the same open bridge as a GLB tile.
    const mb = new MeshBuilder({ uv: true, facade: true });
    const bridge = pieces.get("201006.0000037:span:pier39")!;
    expect(addBuilding(mb, bridge)).toBe(true);
    const data = mb.build(), range = extra.userData.fcBuildings.find(([id]: [string]) => id === bridge.id);
    expect(data.indices.length).toBe(range[2]);
    expect(Math.max(...Array.from(data.positions.filter((_, i) => i % 3 === 1)))).toBeCloseTo(11.55, 4);
  });

  it("over each witness the drawn deck has its underside and roof where the collider has them", async () => {
    const { mesh, geo } = await bakedBuildings();
    const here = new Set((geo.userData.fcBuildings as Array<[string]>).map(([id]) => id));
    const extra = cutStreetSpans(geo, mesh.matrixWorld, spans)!;
    const drawn = [...triangles(geo, mesh.matrixWorld), ...triangles(extra, new THREE.Matrix4())];
    for (const correction of STREET_SPANS.filter(c => c.parcel !== "0015001" && here.has(c.building))) for (const cut of correction.cuts) {
      const deck = pieces.get(`${correction.building}:span:${cut.name}`)!, [x, z] = cut.under, ground = groundHeight(world, x, z);
      const ys = new Set(hits(drawn, new THREE.Vector3(x, ground + 0.15, z), new THREE.Vector3(x, deck.topY + 1, z)).map((p) => Math.round(p.y * 10) / 10));
      expect([...ys].sort((a, b) => a - b), `${correction.building} ${cut.name}`).toEqual([Math.round(deck.underY! * 10) / 10, Math.round(deck.topY * 10) / 10]);
      // The podium is closed under the deck: walking from the street into it meets a wall.
      const [a, b] = cut.neck, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const inside = new THREE.Vector3(mx + (mx - x) * 0.1, ground + 1, mz + (mz - z) * 0.1);
      expect(hits(drawn, new THREE.Vector3(x, ground + 1, z), inside).length, `${cut.name} closing wall`).toBeGreaterThan(0);
    }
  });

  it("collapses only the source ranges and draws each piece between its collider's underside (or the baked foot) and roof", async () => {
    const { mesh, geo } = await bakedBuildings();
    const ranges = (geo.userData.fcBuildings as Array<[string, number, number]>).slice();
    const index = geo.getIndex()!, untouched = Array.from(index.array);
    const extra = cutStreetSpans(geo, mesh.matrixWorld, spans)!;
    const sources = new Set(spans.map((s) => s.sources[0]!.id));
    for (const [id, first, count] of ranges) {
      const now = Array.from(index.array.slice(first, first + count)), was = untouched.slice(first, first + count);
      if (sources.has(id)) expect(new Set(now).size, id).toBe(1);
      else expect(now, id).toEqual(was);
    }
    expect((geo.userData.fcBuildings as Array<[string]>).map(([id]) => id).filter((id) => sources.has(id))).toEqual([]);
    const out = extra.userData.fcBuildings as Array<[string, number, number]>;
    expect(out.map(([id]) => id)).toEqual(spans.filter(s => ranges.some(([id]) => id === s.sources[0]!.id)).flatMap(s => s.colliders.map(c => c.id)));
    const pos = extra.getAttribute("position"), xIndex = extra.getIndex()!;
    for (const [id, first, count] of out) {
      const piece = pieces.get(id)! as BuildingCollider & { meta?: { footY?: number } };
      let lo = Infinity, hi = -Infinity;
      for (let i = first; i < first + count; i++) { const y = pos.getY(xIndex.getX(i)); lo = Math.min(lo, y); hi = Math.max(hi, y); }
      expect(hi, id).toBeCloseTo(piece.topY, 5);
      if (piece.underY !== undefined) expect(lo, id).toBeCloseTo(piece.underY, 5);
      else expect(lo, id).toBeLessThan(piece.baseY);
    }
  });

  it("keeps the source's baked colours and facade codes", async () => {
    const { mesh, geo } = await bakedBuildings();
    const ranges = (geo.userData.fcBuildings as Array<[string, number, number]>).slice();
    const look = (g: THREE.BufferGeometry, first: number, count: number): Set<string> => {
      const f = g.getAttribute("_facade"), c = g.getAttribute("color"), ix = g.getIndex()!, out = new Set<string>();
      for (let i = first; i < first + count; i++) { const v = ix.getX(i); out.add([f.getX(v), f.getY(v), f.getZ(v), f.getW(v)].map((n) => Math.round(n * 255)).join(",") + "|" + [c.getX(v), c.getY(v), c.getZ(v)].map((n) => Math.round(n * 255)).join(",")); }
      return out;
    };
    const baked = new Map(ranges.map(([id, first, count]) => [id, look(geo, first, count)]));
    const extra = cutStreetSpans(geo, mesh.matrixWorld, spans)!;
    for (const [id, first, count] of extra.userData.fcBuildings as Array<[string, number, number]>) {
      const source = baked.get(id.split(":")[0]!)!, drawn = look(extra, first, count);
      const facades = (s: Set<string>) => new Set([...s].map((k) => k.split("|")[0]));
      expect(facades(drawn), id).toEqual(facades(source));
      // Roof and wall-foot colours are the baked ones (walls between them are interpolated).
      const colours = (s: Set<string>) => new Set([...s].map((k) => k.split("|")[1]));
      const same = [...colours(drawn)].filter((c) => colours(source).has(c));
      expect(same.length, id).toBeGreaterThanOrEqual(id.includes(":span:") ? 1 : 3);
    }
  });

  it("leaves a geometry without any listed record untouched", () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    geo.setIndex([0, 1, 2]);
    geo.userData.fcBuildings = [["other", 0, 3]];
    expect(cutStreetSpans(geo, new THREE.Matrix4(), spans)).toBeNull();
    expect(geo.userData.fcBuildings).toEqual([["other", 0, 3]]);
    expect(Array.from(geo.getIndex()!.array)).toEqual([0, 1, 2]);
  });

  it("the collider fallback build draws a deck from its underside, with a downward face", () => {
    const mb = new MeshBuilder({ uv: true, facade: true });
    expect(addBuilding(mb, { id: "deck", footprint: [[0, 0], [10, 0], [10, 4], [0, 4]], baseY: 0, topY: 11, underY: 8 })).toBe(true);
    const data = mb.build();
    let lo = Infinity, down = 0;
    for (let i = 0; i < data.positions.length / 3; i++) lo = Math.min(lo, data.positions[i * 3 + 1]!);
    for (let i = 0; i < data.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(data.positions, data.indices[i + k]! * 3));
      const n = b!.clone().sub(a!).cross(c!.clone().sub(a!));
      if (n.y < -1e-6 && Math.abs(a!.y - 8) < 1e-6) down++;
    }
    expect(lo).toBe(8);
    expect(down).toBeGreaterThan(0);
  });
});
