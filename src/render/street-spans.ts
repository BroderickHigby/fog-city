// Draw a street-span replacement (src/io/street-spans.ts) from the record's own baked look.
// The baked prism of the source record stays in the shipped glb; at load its index range is
// collapsed and the same pieces the sim collides with are drawn instead: the podium down to
// the record's lowest ground, each deck from its underside to the roof, with an underside face.
// Colours, facade codes and wall u come from the baked range, so unchanged facades keep their
// exact window layout. Visible geometry and collision therefore come from one set of rings.
import * as THREE from "three";
import type { BuildingCollider } from "../sim/world.ts";
import type { LandmarkWorldReplacement } from "../io/landmark-world.ts";
import { isPier39BridgePart } from "../io/pier39-footbridge.ts";
import { drawPier39Bridge } from "./pier39-footbridge.ts";

type Ring = ReadonlyArray<readonly [number, number]>;
type Bytes = [number, number, number, number];

interface Look {
  footY: number;
  topY: number;
  bottom: Bytes;
  top: Bytes;
  wall: Bytes;
  roof: Bytes;
  roofFacade: Bytes;
}

const bytes = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): Bytes => {
  const k = (v: number): number => (a.normalized ? Math.round(v * 255) : Math.round(v));
  return [k(a.getX(i)), k(a.getY(i)), k(a.getZ(i)), a.itemSize > 3 ? k(a.getW(i)) : 255];
};

/** The source record's wall and roof appearance, read from its baked triangles. */
function sampleLook(geo: THREE.BufferGeometry, matrix: THREE.Matrix4, first: number, count: number): Look | null {
  const index = geo.getIndex(), pos = geo.getAttribute("position"), color = geo.getAttribute("color"), facade = geo.getAttribute("_facade");
  if (!index || !pos || !color || !facade) return null;
  const v = new THREE.Vector3();
  let footY = Infinity, topY = -Infinity, bottom: Bytes | null = null, top: Bytes | null = null, wall: Bytes | null = null, roof: Bytes | null = null, roofFacade: Bytes | null = null;
  for (let at = first; at < first + count && at < index.count; at++) {
    const i = index.getX(at);
    v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    if (facade.getW(i) >= 0.5) {
      roof ??= bytes(color, i);
      roofFacade ??= bytes(facade, i);
      continue;
    }
    wall ??= bytes(facade, i);
    if (v.y < footY) { footY = v.y; bottom = bytes(color, i); }
    if (v.y > topY) { topY = v.y; top = bytes(color, i); }
  }
  if (!bottom || !top || !wall || !roof || !roofFacade || !(topY > footY)) return null;
  return { footY, topY, bottom, top, wall, roof, roofFacade };
}

const key = (p: readonly [number, number]): string => `${p[0]},${p[1]}`;

function area2(ring: Ring): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s;
}

class Builder {
  readonly p: number[] = [];
  readonly c: number[] = [];
  readonly uv: number[] = [];
  readonly f: number[] = [];
  readonly idx: number[] = [];
  readonly ranges: Array<[string, number, number]> = [];

  v(x: number, y: number, z: number, col: Bytes, u: number, w: number, f: Bytes): number {
    this.p.push(x, y, z);
    this.c.push(...col);
    this.uv.push(u, w);
    this.f.push(...f);
    return this.p.length / 3 - 1;
  }

  /** Triangle wound so its face normal agrees with (nx, ny, nz), as the pipeline's MeshData.tri. */
  tri(a: number, b: number, c: number, nx: number, ny: number, nz: number): void {
    const P = this.p;
    const ux = P[b * 3]! - P[a * 3]!, uy = P[b * 3 + 1]! - P[a * 3 + 1]!, uz = P[b * 3 + 2]! - P[a * 3 + 2]!;
    const vx = P[c * 3]! - P[a * 3]!, vy = P[c * 3 + 1]! - P[a * 3 + 1]!, vz = P[c * 3 + 2]! - P[a * 3 + 2]!;
    const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    if (dot < 0) this.idx.push(a, c, b);
    else this.idx.push(a, b, c);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(this.c), 4, true));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute("_facade", new THREE.BufferAttribute(new Uint8Array(this.f), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    g.userData.fcBuildings = this.ranges.slice();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const mix = (a: Bytes, b: Bytes, t: number): Bytes => [0, 1, 2, 3].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as Bytes;

/** The pieces of one replacement, drawn with the source's look. */
function drawPieces(out: Builder, source: BuildingCollider, pieces: readonly BuildingCollider[], look: Look): void {
  // Wall u along the source ring, so an edge the cut kept keeps its baked windows.
  const ring = source.footprint, n = ring.length, at = new Map<string, number>(), u: number[] = [0];
  for (let i = 0; i < n; i++) {
    at.set(key(ring[i]!), i);
    const a = ring[i]!, b = ring[(i + 1) % n]!;
    u.push(u[i]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const low = (b: BuildingCollider): number => b.underY ?? look.footY;
  const colourAt = (y: number): Bytes => mix(look.bottom, look.top, Math.max(0, Math.min(1, (y - look.footY) / (look.topY - look.footY))));
  // A chord shared by two pieces: draw only the part one piece leaves open below the other.
  const owner = new Map<string, BuildingCollider>();
  for (const piece of pieces) for (let i = 0; i < piece.footprint.length; i++) {
    owner.set(`${key(piece.footprint[i]!)}>${key(piece.footprint[(i + 1) % piece.footprint.length]!)}`, piece);
  }
  for (const piece of pieces) {
    const first = out.idx.length, pts = piece.footprint, m = pts.length, y1 = piece.topY, y0 = low(piece);
    const outward = area2(pts) < 0 ? 1 : -1;
    if (isPier39BridgePart(piece.id)) {
      drawPier39Bridge(piece, (vertices, normal, rgb) => {
        const indices = vertices.map(([x,y,z]) => out.v(x,y,z,[...rgb,255],x,z,[0,0,0,255]));
        for (let i = 2; i < indices.length; i++) out.tri(indices[0]!, indices[i - 1]!, indices[i]!, ...normal);
      });
      out.ranges.push([piece.id, first, out.idx.length - first]);
      continue;
    }
    for (let i = 0; i < m; i++) {
      const a = pts[i]!, b = pts[(i + 1) % m]!;
      const other = owner.get(`${key(b)}>${key(a)}`);
      const exposed: [number, number][] = other ? [[y0, Math.min(y1, low(other))], [Math.max(y0, other.topY), y1]] : [[y0, y1]];
      const ia = at.get(key(a)), ib = at.get(key(b));
      const kept = ia !== undefined && ib !== undefined && ib === (ia + 1) % n;
      const u0 = ia !== undefined ? u[ia]! : 0, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u1 = kept ? u[ia + 1]! : u0 + len;
      const r = (v: number): number => Math.round(v * 100) / 100;
      const nx = -(b[1] - a[1]) * outward, nz = (b[0] - a[0]) * outward;
      for (const [bottom, top] of exposed) {
        if (top <= bottom) continue;
        const i0 = out.v(a[0], bottom, a[1], colourAt(bottom), r(u0), r(bottom - source.baseY), look.wall);
        const i1 = out.v(b[0], bottom, b[1], colourAt(bottom), r(u1), r(bottom - source.baseY), look.wall);
        const i2 = out.v(b[0], top, b[1], colourAt(top), r(u1), r(top - source.baseY), look.wall);
        const i3 = out.v(a[0], top, a[1], colourAt(top), r(u0), r(top - source.baseY), look.wall);
        out.tri(i0, i1, i2, nx, 0, nz);
        out.tri(i0, i2, i3, nx, 0, nz);
      }
    }
    const tris = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []);
    const roof = pts.map(([x, z]) => out.v(x, y1, z, look.roof, x, z, look.roofFacade));
    for (const [a, b, c] of tris) out.tri(roof[a!]!, roof[b!]!, roof[c!]!, 0, 1, 0);
    if (piece.underY !== undefined) {
      const shade = mix(look.roof, [0, 0, 0, 255], 0.25);
      const under = pts.map(([x, z]) => out.v(x, y0, z, shade, x, z, look.roofFacade));
      for (const [a, b, c] of tris) out.tri(under[a!]!, under[b!]!, under[c!]!, 0, -1, 0);
    }
    if (out.idx.length > first) out.ranges.push([piece.id, first, out.idx.length - first]);
  }
}

/**
 * Collapse each street-span source's baked range in `geo` (and drop it from the hideable
 * ranges) and return the replacement pieces as one geometry in world coordinates, with
 * fcBuildings ranges under the pieces' ids; null when no source is in this geometry.
 */
export function cutStreetSpans(geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4, spans: readonly LandmarkWorldReplacement[]): THREE.BufferGeometry | null {
  const ranges = geo.userData.fcBuildings as Array<[string, number, number]> | undefined, index = geo.getIndex();
  if (!ranges || !index || spans.length === 0) return null;
  const out = new Builder(), cut = new Set<string>();
  for (const span of spans) {
    const source = span.sources[0];
    if (!source || span.sources.length !== 1) continue;
    const range = ranges.find(([id]) => id === source.id);
    if (!range) continue;
    const look = sampleLook(geo, matrixWorld, range[1], range[2]);
    if (!look) continue;
    drawPieces(out, source, span.colliders, look);
    const arr = index.array as Uint16Array | Uint32Array, first = range[1], end = Math.min(first + range[2], arr.length), v = arr[first] ?? 0;
    for (let i = first; i < end; i++) arr[i] = v;
    index.needsUpdate = true;
    cut.add(source.id);
  }
  if (cut.size === 0) return null;
  geo.userData.fcBuildings = ranges.filter(([id]) => !cut.has(id));
  return out.geometry();
}
