// Junction paint from the pipeline's street-markings.json (pipeline/lib/street-markings.ts):
// an asphalt patch over each junction box, crosswalks laid square across each leg and stop
// bars across the controlled approaches. Pure: records in, MeshData out (tests/render).
//
// Layering over the glb road ribbons (ground + 0.15 m, polygon offset -1/-2): the patch sits
// at PATCH_LIFT_M with the same road material, so it hides every overlapping ribbon's dashes
// and kerb shading inside the box; paint sits PAINT_LIFT_M above the ground with a stronger
// polygon offset.

import { JunctionRow } from "./junction-rows.ts";
import { MeshBuilder, srgb, type MeshData, type RGB } from "./tile-geometry.ts";
import type { GroundFn } from "./types.ts";

/** The street-detail index each world may carry (pipeline/build-street-detail.ts). */
export const STREET_DETAIL_INDEX = "street-detail.json";
export const PATCH_LIFT_M = 0.2;
export const PAINT_LIFT_M = 0.23;
const GUTTER_M = 0.4;
const BAR_M = 0.6;
const PITCH_M = 1.2;
const LINE_M = 0.3;
const STOP_BAR_M = 0.45;
/** Longest triangle edge in the paint and the patch (terrain following). */
const STEP_M = 3;

/** The glb ribbon colours by road kind (pipeline/lib/mesh.ts ROAD_COLOR), linear. */
const ROAD_RGB: Record<string, RGB> = {
  arterial: srgb(0x3a3c3f),
  collector: srgb(0x3d3f42),
  residential: srgb(0x404244),
  alley: srgb(0x4b4b49),
  other: srgb(0x57554f),
};
const PAINT_RGB = srgb(0xdcdad2);

export type CrosswalkCode = "c" | "s" | "";

export interface MarkingLeg {
  edge: string;
  /** The leg line: the point t metres along the leg is node + (ox, oz) + t (ux, uz). */
  ux: number;
  uz: number;
  ox: number;
  oz: number;
  half: number;
  mouth: number;
  style: CrosswalkCode;
  from: number;
  to: number;
  stopAt: number;
  stopV0: number;
  stopV1: number;
  /** Individually located continental bars, metres across this leg. */
  barCentres?: number[];
}

export interface MarkingJunction {
  id: string;
  x: number;
  z: number;
  kind: string;
  /** Patch outline, world x/z pairs. */
  ring: number[];
  legs: MarkingLeg[];
  surfaceLifts?: { asphalt: number; paint: number };
}

/** A record of street-markings.json `junctions` that decodeJunction can read. */
export interface RawJunction { readonly id: string; readonly x: number; readonly z: number; readonly k?: unknown; readonly ring: readonly number[]; readonly legs: readonly unknown[]; readonly surfaceLifts?: { asphalt?: unknown; paint?: unknown } }

/** Can this record be decoded? */
export function isJunction(r: unknown): r is RawJunction {
  if (r instanceof JunctionRow) return true;
  const o = r as Partial<Record<keyof RawJunction, unknown>> | null | undefined;
  return Boolean(o) && typeof o!.id === "string" && typeof o!.x === "number" && typeof o!.z === "number" && Array.isArray(o!.ring) && Array.isArray(o!.legs);
}

type RawLeg = [string, number, number, number, number, number, number, CrosswalkCode, number, number, number, number, number, number[]?];

/** Decode one record of street-markings.json `junctions`; null when it is malformed. */
export function decodeJunction(r: RawJunction): MarkingJunction;
export function decodeJunction(r: unknown): MarkingJunction | null;
export function decodeJunction(r: unknown): MarkingJunction | null {
  if (r instanceof JunctionRow) return r.decoded();
  if (!isJunction(r)) return null;
  const o = r, x = o.x, z = o.z;
  const ring = o.ring.map((v, i) => v + (i % 2 === 0 ? x : z));
  const legs = (o.legs as RawLeg[]).filter((l) => Array.isArray(l) && l.length >= 13).map((l) => ({
    edge: l[0], ux: l[1], uz: l[2], ox: l[3], oz: l[4], half: l[5], mouth: l[6], style: l[7], from: l[8], to: l[9], stopAt: l[10], stopV0: l[11], stopV1: l[12],
    ...(Array.isArray(l[13]) && l[13].length && l[13].every(Number.isFinite) ? {barCentres: l[13]} : {}),
  }));
  const lifts = o.surfaceLifts;
  const surfaceLifts = typeof lifts?.asphalt === "number" && Number.isFinite(lifts.asphalt) && typeof lifts.paint === "number" && Number.isFinite(lifts.paint)
    ? {asphalt: lifts.asphalt, paint: lifts.paint} : undefined;
  return { ...(surfaceLifts && {surfaceLifts}), id: o.id, x, z, kind: typeof o.k === "string" ? o.k : "residential", ring, legs };
}

/** Normal of the ground at (x, z) from central differences. */
function normalAt(ground: GroundFn, x: number, z: number): [number, number, number] {
  const gx = ground(x + 1, z) - ground(x - 1, z);
  const gz = ground(x, z + 1) - ground(x, z - 1);
  const l = Math.hypot(gx * 0.5, 1, gz * 0.5);
  return [(-gx * 0.5) / l, 1 / l, (-gz * 0.5) / l];
}

function vertex(mb: MeshBuilder, ground: GroundFn, x: number, z: number, lift: number, col: RGB, u = 0, w = 0): number {
  const n = normalAt(ground, x, z);
  return mb.v(x, ground(x, z) + lift, z, n[0], n[1], n[2], col, u, w);
}

/** The patch's outline, its edges split every STEP_M. Empty for a ring that encloses nothing. */
function patchOutline(j: MarkingJunction): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const n = j.ring.length / 2;
  if (n < 3) return pts;
  for (let i = 0; i < n; i++) {
    const ax = j.ring[i * 2]!, az = j.ring[i * 2 + 1]!;
    const bx = j.ring[((i + 1) % n) * 2]!, bz = j.ring[((i + 1) % n) * 2 + 1]!;
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP_M));
    for (let s = 0; s < k; s++) pts.push([ax + ((bx - ax) * s) / k, az + ((bz - az) * s) / k]);
  }
  return pts;
}

/** Where the patch has rings of vertices between the node (0) and its outline (1). */
const RINGS = [0.5, 1];
/** A ground that leaves the wide triangles by more than this gets rings every STEP_M, metres. */
const WARP_M = 0.03;
function patchRings(j: MarkingJunction, pts: ReadonlyArray<readonly [number, number]>, ground: GroundFn): readonly number[] {
  const c = ground(j.x, j.z);
  for (const [x, z] of pts) {
    const h = (f: number): number => ground(j.x + (x - j.x) * f, j.z + (z - j.z) * f), mid = h(0.5);
    if (Math.abs(h(0.25) - (c + mid) / 2) > WARP_M || Math.abs(h(0.75) - (mid + h(1)) / 2) > WARP_M) {
      const n = Math.max(4, Math.ceil(Math.max(...pts.map(([a, b]) => Math.hypot(a - j.x, b - j.z))) / STEP_M));
      return Array.from({ length: n }, (_, i) => (i + 1) / n);
    }
  }
  return RINGS;
}

/** The least height of paint above the patch's own triangles, metres. */
export const PAINT_OVER_PATCH_M = 0.018;

/**
 * Height of the patch as drawn: its triangles are metres wide, so on a warped junction they stand
 * above the ground that paint follows and hid parts of the stripes. -Infinity off the patch.
 */
export function patchHeight(j: MarkingJunction, ground: GroundFn): (x: number, z: number) => number {
  type P = readonly [x: number, y: number, z: number];
  const lift = j.surfaceLifts?.asphalt ?? PATCH_LIFT_M;
  const at = (x: number, z: number): P => [x, ground(x, z) + lift, z];
  const pts = patchOutline(j), c = at(j.x, j.z);
  const rings = patchRings(j, pts, ground).map((f) => pts.map(([x, z]) => at(j.x + (x - j.x) * f, j.z + (z - j.z) * f)));
  const tris: Array<readonly [P, P, P]> = [];
  for (let i = 0; i < pts.length; i++) {
    const i1 = (i + 1) % pts.length;
    tris.push([c, rings[0]![i]!, rings[0]![i1]!]);
    for (let k = 1; k < rings.length; k++) {
      const mid = rings[k - 1]!, out = rings[k]!;
      tris.push([mid[i]!, out[i]!, out[i1]!], [mid[i]!, out[i1]!, mid[i1]!]);
    }
  }
  // One row per triangle: its box (a little wider than the test below), then what the test needs. A point is asked for
  // often while the player drives, and most triangles of the patch are nowhere near it.
  const T = 14, flat = new Float64Array(tris.length * T);
  let n = 0;
  for (const [p, q, r] of tris) {
    const det = (q[2] - r[2]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[2] - r[2]);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.min(p[0], q[0], r[0]), x1 = Math.max(p[0], q[0], r[0]), z0 = Math.min(p[2], q[2], r[2]), z1 = Math.max(p[2], q[2], r[2]);
    const slack = 1e-5 * (x1 - x0 + z1 - z0) + 1e-6;
    flat.set([x0 - slack, x1 + slack, z0 - slack, z1 + slack, q[2] - r[2], r[0] - q[0], r[2] - p[2], p[0] - r[0], r[0], r[2], det, p[1], q[1], r[1]], n * T);
    n++;
  }
  const end = n * T;
  return (x, z) => {
    let best = -Infinity;
    for (let i = 0; i < end; i += T) {
      if (x < flat[i]! || x > flat[i + 1]! || z < flat[i + 2]! || z > flat[i + 3]!) continue;
      const dx = x - flat[i + 8]!, dz = z - flat[i + 9]!, det = flat[i + 10]!;
      const u = (flat[i + 4]! * dx + flat[i + 5]! * dz) / det, v = (flat[i + 6]! * dx + flat[i + 7]! * dz) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      best = Math.max(best, u * flat[i + 11]! + v * flat[i + 12]! + (1 - u - v) * flat[i + 13]!);
    }
    return best;
  };
}

/**
 * The patch: a fan from the node to the ring, with an inner ring at half radius (more where the ground is warped) and the outer
 * edges split every STEP_M so the surface follows the terrain like the ribbons do.
 */
export function addPatch(mb: MeshBuilder, j: MarkingJunction, ground: GroundFn): void {
  const col = ROAD_RGB[j.kind] ?? ROAD_RGB.residential!;
  const pts = patchOutline(j);
  if (!pts.length) return;
  const lift = j.surfaceLifts?.asphalt ?? PATCH_LIFT_M;
  const c = vertex(mb, ground, j.x, j.z, lift, col);
  const rings = patchRings(j, pts, ground).map((f) => pts.map(([x, z]) => vertex(mb, ground, j.x + (x - j.x) * f, j.z + (z - j.z) * f, lift, col)));
  for (let i = 0; i < pts.length; i++) {
    const i1 = (i + 1) % pts.length;
    mb.triFacing(c, rings[0]![i]!, rings[0]![i1]!, 0, 1, 0);
    for (let k = 1; k < rings.length; k++) {
      const mid = rings[k - 1]!, out = rings[k]!;
      mb.triFacing(mid[i]!, out[i]!, out[i1]!, 0, 1, 0);
      mb.triFacing(mid[i]!, out[i1]!, mid[i1]!, 0, 1, 0);
    }
  }
}

/**
 * A painted rectangle on leg `l`: t (along the leg, from the node) by v (across it). The grid is
 * split at both mid lines so uv = metres to the nearest side and to the nearest end stays linear
 * in every cell; the worn-paint shader erodes the edges from it (waterfront/city-surfaces/road-paint.js).
 */
function quad(mb: MeshBuilder, j: MarkingJunction, l: MarkingLeg, t0: number, t1: number, v0: number, v1: number, ground: GroundFn, patch: (x: number, z: number) => number, col: RGB): void {
  const nt = 2 * Math.max(1, Math.ceil((t1 - t0) / (2 * STEP_M)));
  const nv = 2 * Math.max(1, Math.ceil((v1 - v0) / (2 * STEP_M)));
  const rx = -l.uz, rz = l.ux;
  const base: number[] = [];
  for (let a = 0; a <= nt; a++) {
    const t = t0 + ((t1 - t0) * a) / nt;
    for (let b = 0; b <= nv; b++) {
      const v = v0 + ((v1 - v0) * b) / nv;
      const x = j.x + l.ox + l.ux * t + rx * v, z = j.z + l.oz + l.uz * t + rz * v;
      const lift = Math.max(j.surfaceLifts?.paint ?? PAINT_LIFT_M, patch(x, z) + PAINT_OVER_PATCH_M - ground(x, z));
      base.push(vertex(mb, ground, x, z, lift, col,
        Math.min(v - v0, v1 - v), Math.min(t - t0, t1 - t)));
    }
  }
  for (let a = 0; a < nt; a++) {
    for (let b = 0; b < nv; b++) {
      const p = base[a * (nv + 1) + b]!, q = base[a * (nv + 1) + b + 1]!;
      const r = base[(a + 1) * (nv + 1) + b]!, s = base[(a + 1) * (nv + 1) + b + 1]!;
      mb.triFacing(p, r, q, 0, 1, 0);
      mb.triFacing(q, r, s, 0, 1, 0);
    }
  }
}

/** Bar centres of a continental crosswalk across a carriageway of half-width `half`. */
export function continentalBars(half: number): number[] {
  const span = 2 * (half - GUTTER_M);
  const count = Math.max(1, Math.floor((span - BAR_M) / PITCH_M) + 1);
  const used = (count - 1) * PITCH_M;
  return Array.from({ length: count }, (_, k) => -used / 2 + k * PITCH_M);
}

/** Crosswalks and stop bars for one junction. Returns how many of each it painted. */
export function addPaint(mb: MeshBuilder, j: MarkingJunction, ground: GroundFn): { crosswalks: number; stopBars: number } {
  let crosswalks = 0, stopBars = 0;
  const patch = patchHeight(j, ground);
  for (const l of j.legs) {
    // A little wear: each crosswalk's paint is a shade off the next.
    const wear = 0.9 + 0.1 * (((l.edge.length * 7 + j.id.length * 13) % 10) / 10);
    const col: RGB = [PAINT_RGB[0] * wear, PAINT_RGB[1] * wear, PAINT_RGB[2] * wear];
    const inner = l.half - GUTTER_M;
    if (l.style === "c" && l.to > l.from) {
      for (const c of l.barCentres ?? continentalBars(l.half)) quad(mb, j, l, l.from, l.to, c - BAR_M / 2, c + BAR_M / 2, ground, patch, col);
      crosswalks++;
    } else if (l.style === "s" && l.to > l.from) {
      quad(mb, j, l, l.from, l.from + LINE_M, -inner, inner, ground, patch, col);
      quad(mb, j, l, l.to - LINE_M, l.to, -inner, inner, ground, patch, col);
      crosswalks++;
    }
    if (l.stopAt > 0 && l.stopV1 > l.stopV0) {
      quad(mb, j, l, l.stopAt, l.stopAt + STOP_BAR_M, l.stopV0, l.stopV1, ground, patch, col);
      stopBars++;
    }
  }
  return { crosswalks, stopBars };
}

/** Patch and paint meshes for a set of junctions. */
export function buildMarkingMeshes(junctions: readonly MarkingJunction[], ground: GroundFn): { patch: MeshData; paint: MeshData; crosswalks: number; stopBars: number } {
  const patch = new MeshBuilder();
  const paint = new MeshBuilder({ uv: true });
  let crosswalks = 0, stopBars = 0;
  for (const j of junctions) {
    addPatch(patch, j, ground);
    const n = addPaint(paint, j, ground);
    crosswalks += n.crosswalks;
    stopBars += n.stopBars;
  }
  return { patch: patch.build(), paint: paint.build(), crosswalks, stopBars };
}
