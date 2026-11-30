// Lightweight surveyed-span detail shared by the GLB replacement and JSON tile renderer.
// The survey supplies the deck edges. Mapillary shows an open picket railing, rust-red
// girders, paired concrete columns and transverse seats. See south-waterfront/README.md.
// The railing's posts, top rail and mesh are painted steel blue (Wikimedia Commons, "Muni 1008
// at The Embarcadero and Stockton (2), March 2026"; asset-pass pier39-garage SOURCES.md).
import { ShapeUtils, Vector2 } from "three";
import type { BuildingCollider } from "../sim/world.ts";
import { PIER39_ACROSS, PIER39_BENTS, PIER39_BRIDGE_ID } from "../io/pier39-footbridge.ts";

type Point = readonly [number, number];
type V3 = [number, number, number];
type Face = (vertices: V3[], normal: V3, color: V3) => void;

// Linear vertex colours, 0..255 like the other city tile geometry.
const PAVING: V3 = [102, 88, 69], STEEL: V3 = [46, 21, 13], FLANGE: V3 = [59, 31, 22];
const RAIL: V3 = [16, 26, 44], POSTS: V3 = [10, 29, 67], CONCRETE: V3 = [75, 70, 61];
const interpolate = (a: Point, b: Point, t: number): Point => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];

export function drawPier39Bridge(piece: BuildingCollider, face: Face): void {
  function prism(ring: readonly Point[], low: number, high: number, color: V3, concave = false): void {
    const top: V3[] = ring.map(([x, z]) => [x, high, z]);
    const bottom: V3[] = ring.map(([x, z]) => [x, low, z]);
    const area = ring.reduce((sum, a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      return sum + a[0] * b[1] - b[0] * a[1];
    }, 0);
    const sign = Math.sign(area);
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length, a = ring[i]!, b = ring[j]!;
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      face([bottom[i]!, bottom[j]!, top[j]!, top[i]!], [sign * dz / len, 0, -sign * dx / len], color);
    }
    if (concave) {
      for (const tri of ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), [])) {
        face(tri.map(i => top[i]!), [0, 1, 0], color);
        face(tri.map(i => bottom[i]!), [0, -1, 0], color);
      }
    } else {
      face(top, [0, 1, 0], color);
      face(bottom, [0, -1, 0], color);
    }
  }
  function beam(a: Point, b: Point, width: number, low: number, high: number, color: V3): void {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    const wx = -dz * width / (2 * len), wz = dx * width / (2 * len);
    prism([[a[0]+wx,a[1]+wz], [b[0]+wx,b[1]+wz], [b[0]-wx,b[1]-wz], [a[0]-wx,a[1]-wz]], low, high, color);
  }
  if (piece.id !== PIER39_BRIDGE_ID) {
    // The cylindrical shafts show horizontal formwork joints in the curbside panorama.
    // Add only the exposed wall faces at the joints to avoid internal caps and coplanar faces.
    const ring = piece.footprint;
    const foot = piece.baseY - 1;
    const bays = Math.max(1, Math.ceil((piece.topY - foot) / .67));
    for (let side = 0; side < ring.length; side++) {
      const a = ring[side]!, b = ring[(side + 1) % ring.length]!;
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      const normal: V3 = [dz / length, 0, -dx / length];
      const strip = (low: number, high: number, shade: V3) =>
        face([[a[0],low,a[1]], [b[0],low,b[1]], [b[0],high,b[1]], [a[0],high,a[1]]],normal,shade);
      for (let row = 0; row < bays; row++) {
        const low = foot + (piece.topY-foot)*row/bays;
        const high = foot + (piece.topY-foot)*(row+1)/bays;
        const mix = .83 + .15*row/bays + .033*Math.cos(row*2.7+side*.55);
        strip(low, high-.014, CONCRETE.map(c=>Math.round(c*mix)) as V3);
        strip(high-.014, high, [52,49,43]);
      }
    }
    face(ring.map(([x,z])=>[x,piece.topY,z]),[0,1,0],CONCRETE);
    return;
  }
  const pts = piece.footprint, underside = piece.underY!, deck = piece.topY;
  prism(pts, deck - 0.25, deck, PAVING, true);
  // The sides meeting the garage and shops stay open for the through walk.
  for (const edge of [0, 1, 3, 4]) {
    const a = pts[edge]!, b = pts[edge + 1]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    beam(a, b, 0.145, underside + 0.065, deck - 0.22, STEEL);
    beam(a, b, 0.235, underside, underside + 0.07, FLANGE);
    beam(a, b, 0.235, deck - 0.30, deck - 0.24, FLANGE);
    beam(a, b, 0.085, deck + 1.07, deck + 1.15, POSTS);
    beam(a, b, 0.055, deck + 0.12, deck + 0.185, RAIL);
    const bays = Math.ceil(len / 2.2);
    for (let i = 0; i <= bays; i++) {
      const t = i / bays;
      beam(interpolate(a,b,t - 0.035/len), interpolate(a,b,t + 0.035/len), 0.074, deck, deck + 1.08, POSTS);
    }
    // Thin infill gets a double-sided face. Its subpixel edges don't need box end caps.
    const barsPerBay = Math.ceil(len / bays / 0.18);
    for (let i = 1; i < bays * barsPerBay; i++) {
      if (i % barsPerBay === 0) continue;
      const t = i / (bays * barsPerBay), l = interpolate(a,b,t - 0.018/len), r = interpolate(a,b,t + 0.018/len);
      const v: V3[] = [[l[0], deck + 0.17, l[1]], [r[0], deck + 0.17, r[1]], [r[0], deck + 1.08, r[1]], [l[0], deck + 1.08, l[1]]];
      face(v, [dz/len, 0, -dx/len], RAIL);
      face(v, [-dz/len, 0, dx/len], RAIL);
    }
  }
  for (const {x,z} of PIER39_BENTS) {
    const a: Point = [x - 1.83*PIER39_ACROSS[0], z - 1.83*PIER39_ACROSS[1]];
    const b: Point = [x + 1.83*PIER39_ACROSS[0], z + 1.83*PIER39_ACROSS[1]];
    beam(a,b,0.92,underside - 0.34,underside + 0.10,CONCRETE);
  }
  // Match the facing side at the same station, including the oblique shop join.
  for (const [outer, elbow, inner, end] of [[0,1,4,5], [2,1,4,3]] as const) {
    const start = pts[elbow]!, stop = pts[outer]!, oppositeStart = pts[inner]!, oppositeStop = pts[end]!;
    const dx = stop[0] - start[0], dz = stop[1] - start[1], len = Math.hypot(dx, dz);
    const along = (p: Point): number => ((p[0]-start[0])*dx + (p[1]-start[1])*dz)/len;
    const t0 = along(oppositeStart), t1 = along(oppositeStop), begin = Math.max(0,t0), finish = Math.min(len,t1);
    for (let s = begin; s < finish - 0.2; s += 3.1) {
      const next = Math.min(s + 3.1, finish);
      const a = interpolate(start,stop,s/len), b = interpolate(oppositeStart,oppositeStop,(s-t0)/(t1-t0));
      const a1 = interpolate(start,stop,next/len), b1 = interpolate(oppositeStart,oppositeStop,(next-t0)/(t1-t0));
      beam(a,b,0.12,underside + 0.03,deck - 0.25,STEEL);
      beam(a,b1,0.075,underside + 0.06,underside + 0.14,STEEL);
      beam(b,a1,0.075,underside + 0.06,underside + 0.14,STEEL);
    }
  }
}
