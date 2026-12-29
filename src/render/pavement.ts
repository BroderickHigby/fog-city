// Shared pavement exclusion for park tint and grass. Read-only geometry, built once
// from the road graph and building footprints; no renderer or per-frame scene work.
import type { TileCollider } from "../sim/world.ts";
import { roadHalfWidth, sidewalkWidth } from "./roads.ts";
import type { RoadGraph } from "./types.ts";

type Point = readonly [number, number];
type Bounds = readonly [number, number, number, number];

export interface PavementMask {
  contains(x: number, z: number): boolean;
  intersectsTriangle(a: Point, b: Point, c: Point): boolean;
  addPolygon(points: ReadonlyArray<Point>): void;
}

const CELL_M = 100;
const MAX_BUCKETS = 4096;
const MAX_COORDINATE = 100000;
const EPSILON = 1e-7;
/** A cell's place in the index: one number, because a text for each question is slow. (A cell lies within 1,001 of the middle.) */
const key = (cx: number, cz: number): number => cx * 1048576 + cz;
const finite = (p: Point): boolean => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= MAX_COORDINATE && Math.abs(p[1]) <= MAX_COORDINATE;
const cellFrom = (least: number): number => Math.floor((least - EPSILON) / CELL_M);
const cellTo = (most: number): number => Math.floor((most + EPSILON) / CELL_M);

/** On which side of the line a to b is p? */
const cross = (ax: number, az: number, bx: number, bz: number, px: number, pz: number): number => (bx - ax) * (pz - az) - (bz - az) * (px - ax);

function onSegment(ax: number, az: number, bx: number, bz: number, px: number, pz: number): boolean {
  // (the box first: it answers for nearly every point, and the length is the slow part)
  return px >= Math.min(ax, bx) - EPSILON && px <= Math.max(ax, bx) + EPSILON &&
    pz >= Math.min(az, bz) - EPSILON && pz <= Math.max(az, bz) + EPSILON &&
    Math.abs(cross(ax, az, bx, bz, px, pz)) <= EPSILON * Math.max(1, Math.hypot(bx - ax, bz - az));
}

function segmentsIntersect(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const abC = cross(ax, az, bx, bz, cx, cz), abD = cross(ax, az, bx, bz, dx, dz), cdA = cross(cx, cz, dx, dz, ax, az), cdB = cross(cx, cz, dx, dz, bx, bz);
  if (((abC < 0 && abD > 0) || (abC > 0 && abD < 0)) && ((cdA < 0 && cdB > 0) || (cdA > 0 && cdB < 0))) return true;
  return onSegment(ax, az, bx, bz, cx, cz) || onSegment(ax, az, bx, bz, dx, dz) || onSegment(cx, cz, dx, dz, ax, az) || onSegment(cx, cz, dx, dz, bx, bz);
}

function inTriangle(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  if (onSegment(ax, az, bx, bz, px, pz) || onSegment(bx, bz, cx, cz, px, pz) || onSegment(cx, cz, ax, az, px, pz)) return true;
  if (Math.abs(cross(ax, az, bx, bz, cx, cz)) <= EPSILON) return false;
  const x = cross(ax, az, bx, bz, px, pz), y = cross(bx, bz, cx, cz, px, pz), z = cross(cx, cz, ax, az, px, pz);
  return (x > 0 && y > 0 && z > 0) || (x < 0 && y < 0 && z < 0);
}

const longer = (list: Float64Array, length: number): Float64Array => {
  if (list.length >= length) return list;
  const more = new Float64Array(Math.max(length, list.length * 2));
  more.set(list);
  return more;
};

/** All shapes stand in a few long lists of numbers: the city's streets are some 47,000 shapes, and as objects they take three times the memory. */
class IndexedPavement implements PavementMask {
  /** The corners of all shapes, one shape after the other: x, z. */
  private corners: Float64Array = new Float64Array(64);
  /** Where the corners of each shape begin; behind the last one, where the next shape will. */
  private readonly from: number[] = [0];
  /** The box round each shape: x0, z0, x1, z1. */
  private boxes: Float64Array = new Float64Array(32);
  /** The shapes in each cell. */
  private readonly buckets = new Map<number, number[]>();
  /** Shapes that are too large for the cells. */
  private readonly large: number[] = [];
  /** The question that met each shape last: a shape stands in several cells. */
  private met: Float64Array = new Float64Array(8);
  private question = 0;
  private readonly regions: readonly Bounds[] | undefined;

  constructor(regions?: readonly Bounds[]) {
    this.regions = regions?.filter(b => b.every(Number.isFinite) && b[0] <= b[2] && b[1] <= b[3])
      .map(b => [b[0], b[1], b[2], b[3]] as const);
  }

  addPolygon(input: ReadonlyArray<Point>): void {
    if (input.length < 3 || input.length > 20000 || !input.every(finite)) return;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of input) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    // Park tint only needs nearby pavement. Reject whole-city roads/buildings before
    // copying their vertices or allocating buckets; late junctions obey the same limit.
    if (this.regions && !this.regions.some(r => r[0] <= x1 + EPSILON && r[2] + EPSILON >= x0 && r[1] <= z1 + EPSILON && r[3] + EPSILON >= z0)) return;
    const i = this.from.length - 1, start = this.from[i]!;
    const corners = this.corners = longer(this.corners, start + input.length * 2);
    let end = start;
    for (const [x, z] of input) if (end === start || corners[end - 2] !== x || corners[end - 1] !== z) { corners[end++] = x; corners[end++] = z; }
    if (end - start > 2 && corners[start] === corners[end - 2] && corners[start + 1] === corners[end - 1]) end -= 2;
    if (end - start < 6) return;
    let twiceArea = 0;
    for (let n = start; n < end; n += 2) { const m = n + 2 < end ? n + 2 : start; twiceArea += corners[n]! * corners[m + 1]! - corners[m]! * corners[n + 1]!; }
    if (Math.abs(twiceArea) <= EPSILON) return;
    this.from.push(end);
    this.boxes = longer(this.boxes, i * 4 + 4);
    this.boxes[i * 4] = x0; this.boxes[i * 4 + 1] = z0; this.boxes[i * 4 + 2] = x1; this.boxes[i * 4 + 3] = z1;
    this.met = longer(this.met, i + 1);
    const cx0 = cellFrom(x0), cz0 = cellFrom(z0), cx1 = cellTo(x1), cz1 = cellTo(z1);
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > MAX_BUCKETS) { this.large.push(i); return; }
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
      const k = key(cx, cz), list = this.buckets.get(k);
      if (list) list.push(i); else this.buckets.set(k, [i]);
    }
  }

  /** Is the point in shape `i` or on its edge? */
  private inside(i: number, x: number, z: number): boolean {
    const { corners, boxes } = this, k = i * 4;
    // (nothing outside of its box, with the rounding of onSegment, can be in or on it)
    if (!(x >= boxes[k]! - EPSILON && x <= boxes[k + 2]! + EPSILON && z >= boxes[k + 1]! - EPSILON && z <= boxes[k + 3]! + EPSILON)) return false;
    const end = this.from[i + 1]!;
    let inside = false, ax = corners[end - 2]!, az = corners[end - 1]!;
    for (let n = this.from[i]!; n < end; n += 2) {
      const bx = corners[n]!, bz = corners[n + 1]!;
      if (onSegment(ax, az, bx, bz, x, z)) return true;
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
      ax = bx; az = bz;
    }
    return inside;
  }

  contains(x: number, z: number): boolean {
    if (!finite([x, z])) return false;
    // Point queries dominate park-vertex tinting; avoid constructing a candidate Set
    // and arrays for every vertex. Polygon buckets already include their boundaries.
    const list = this.buckets.get(key(Math.floor(x / CELL_M), Math.floor(z / CELL_M)));
    if (list) for (const i of list) if (this.inside(i, x, z)) return true;
    for (const i of this.large) if (this.inside(i, x, z)) return true;
    return false;
  }

  intersectsTriangle(a: Point, b: Point, c: Point): boolean {
    if (!finite(a) || !finite(b) || !finite(c)) return false;
    const x0 = Math.min(a[0], b[0], c[0]), z0 = Math.min(a[1], b[1], c[1]), x1 = Math.max(a[0], b[0], c[0]), z1 = Math.max(a[1], b[1], c[1]);
    const cx0 = cellFrom(x0), cz0 = cellFrom(z0), cx1 = cellTo(x1), cz1 = cellTo(z1);
    const { boxes, met } = this, question = ++this.question;
    const meets = (i: number): boolean => {
      if (met[i] === question) return false;
      met[i] = question;
      const k = i * 4;
      return x0 <= boxes[k + 2]! + EPSILON && x1 + EPSILON >= boxes[k]! && z0 <= boxes[k + 3]! + EPSILON && z1 + EPSILON >= boxes[k + 1]! && this.touches(i, a, b, c, x0, z0, x1, z1);
    };
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > MAX_BUCKETS) {
      for (let i = 0; i + 1 < this.from.length; i++) if (meets(i)) return true;
      return false;
    }
    for (const i of this.large) if (meets(i)) return true;
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
      const list = this.buckets.get(key(cx, cz));
      if (list) for (const i of list) if (meets(i)) return true;
    }
    return false;
  }

  /** Does a triangle touch shape `i`? The last four numbers are the triangle's box. */
  private touches(i: number, [ax, az]: Point, [bx, bz]: Point, [cx, cz]: Point, x0: number, z0: number, x1: number, z1: number): boolean {
    if (this.inside(i, ax, az) || this.inside(i, bx, bz) || this.inside(i, cx, cz)) return true;
    const { corners } = this, start = this.from[i]!, end = this.from[i + 1]!;
    for (let n = start; n < end; n += 2) {
      const x = corners[n]!, z = corners[n + 1]!;
      if (x >= x0 - EPSILON && x <= x1 + EPSILON && z >= z0 - EPSILON && z <= z1 + EPSILON && inTriangle(x, z, ax, az, bx, bz, cx, cz)) return true;
    }
    for (let n = start; n < end; n += 2) {
      const m = n + 2 < end ? n + 2 : start, px = corners[n]!, pz = corners[n + 1]!, qx = corners[m]!, qz = corners[m + 1]!;
      if (segmentsIntersect(ax, az, bx, bz, px, pz, qx, qz) || segmentsIntersect(bx, bz, cx, cz, px, pz, qx, qz) || segmentsIntersect(cx, cz, ax, az, px, pz, qx, qz)) return true;
    }
    return false;
  }
}

export function createPavementMask(roads: RoadGraph | null | undefined, colliders?: ReadonlyMap<string, TileCollider>, regions?: readonly Bounds[]): PavementMask {
  const mask = new IndexedPavement(regions);
  const junctions = new Map<string, { count: number; halfWidth: number }>();
  for (const edge of roads?.edges ?? []) {
    const width = roadHalfWidth(edge) + sidewalkWidth(edge) + .25;
    if (!Number.isFinite(width) || width <= 0 || width > 1000) continue;
    if (edge.points.length < 2 || edge.points.length > 20000 || !edge.points.every(finite)) continue;
    if (!edge.points.some((p, i) => i > 0 && Math.hypot(p[0] - edge.points[i - 1]![0], p[1] - edge.points[i - 1]![1]) >= .01)) continue;
    for (const id of [edge.a, edge.b]) {
      const junction = junctions.get(id);
      if (junction) { junction.count++; junction.halfWidth = Math.max(junction.halfWidth, width); }
      else junctions.set(id, { count: 1, halfWidth: width });
    }
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1]!, b = edge.points[i]!;
      if (!finite(a) || !finite(b)) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      if (length < .01) continue;
      const tx = dx / length, tz = dz / length, nx = -tz * width, nz = tx * width;
      const ax = a[0] - tx * width, az = a[1] - tz * width, bx = b[0] + tx * width, bz = b[1] + tz * width;
      mask.addPolygon([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]);
    }
  }
  for (const node of roads?.nodes ?? []) {
    const junction = junctions.get(node.id);
    if (!junction || junction.count < 2 || !finite([node.x, node.z])) continue;
    const r = junction.halfWidth * 2;
    mask.addPolygon([[node.x - r, node.z - r], [node.x + r, node.z - r], [node.x + r, node.z + r], [node.x - r, node.z + r]]);
  }
  for (const tile of colliders?.values() ?? []) for (const building of tile.buildings) mask.addPolygon(building.footprint);
  return mask;
}
