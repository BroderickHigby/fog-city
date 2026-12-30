// The lawns of the street table (street-grass.json) as numbers. The city has 2,848 of them with 73,000 corners. As lists
// of [x, z] pairs they took 4 MB for each reader, and there are two: the grass that is drawn (grass.ts) and the ground
// under the tires (waterfront/landscape/driving-surface.mjs). Both ask for the few lawns near the player, so the corners
// stay numbers here and a lawn becomes lists only when it is built.
type P = [number, number];
type Box = [number, number, number, number];
/** A lawn as lists: the outer ring first, then its holes; the box is the outer ring's. */
export interface Lawn { id: string; rings: P[][]; bbox: Box }

export class Lawns {
  readonly count: number;
  private readonly ids: readonly string[];
  /** Least x, least z, greatest x, greatest z of each outer ring. */
  private readonly boxes: Float64Array;
  /** The rings of lawn n are ringOf[n] to ringOf[n + 1]. */
  private readonly ringOf: Uint32Array;
  /** The corners of ring r are corner[r] to corner[r + 1], two numbers each in `at`. */
  private readonly corner: Uint32Array;
  private readonly at: Float64Array;

  constructor(ids: readonly string[], boxes: Float64Array, ringOf: Uint32Array, corner: Uint32Array, at: Float64Array) {
    this.count = ids.length;
    this.ids = ids; this.boxes = boxes; this.ringOf = ringOf; this.corner = corner; this.at = at;
  }
  id(n: number): string { return this.ids[n]!; }
  box(n: number): Box { const b = this.boxes, k = n * 4; return [b[k]!, b[k + 1]!, b[k + 2]!, b[k + 3]!]; }
  /** Distance from (x, z) to the box of lawn n; 0 inside it. */
  distance(n: number, x: number, z: number): number {
    const b = this.boxes, k = n * 4;
    return Math.hypot(Math.max(b[k]! - x, 0, x - b[k + 2]!), Math.max(b[k + 1]! - z, 0, z - b[k + 3]!));
  }
  /** Lawn n as lists, made for the caller. */
  lawn(n: number): Lawn {
    const rings: P[][] = [];
    for (let r = this.ringOf[n]!; r < this.ringOf[n + 1]!; r++) {
      const ring: P[] = [];
      for (let i = this.corner[r]!; i < this.corner[r + 1]!; i++) ring.push([this.at[2 * i]!, this.at[2 * i + 1]!]);
      rings.push(ring);
    }
    return { id: this.ids[n]!, rings, bbox: this.box(n) };
  }
  /** Is (x, z) on lawn n: inside its outer ring and in none of its holes? */
  holds(n: number, x: number, z: number): boolean {
    const b = this.boxes, k = n * 4;
    if (x < b[k]! || z < b[k + 1]! || x > b[k + 2]! || z > b[k + 3]!) return false;
    const first = this.ringOf[n]!;
    if (!this.inRing(first, x, z)) return false;
    for (let r = first + 1; r < this.ringOf[n + 1]!; r++) if (this.inRing(r, x, z)) return false;
    return true;
  }
  /** pointInPolygon() of src/sim/world.ts, step for step. */
  private inRing(r: number, x: number, z: number): boolean {
    const { at } = this, end = this.corner[r + 1]!;
    let inside = false;
    for (let i = this.corner[r]!, j = end - 1; i < end; j = i++) {
      const xi = at[2 * i]!, zi = at[2 * i + 1]!, xj = at[2 * j]!, zj = at[2 * j + 1]!;
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }
}

const NONE = new Lawns([], new Float64Array(0), new Uint32Array(1), new Uint32Array(1), new Float64Array(0));

/** Decode only finite, bounded, literal lawn polygons. Rings keep the producer's holes. */
function decode(raw: readonly unknown[]): Lawns {
  // (room for every number of every row; what a bad row wrote is written over by the next one)
  let most = 0, mostRings = 0;
  for (const row of raw) {
    const rings = (row as { rings?: unknown })?.rings;
    if (!Array.isArray(rings)) continue;
    mostRings += rings.length;
    for (const ring of rings) if (Array.isArray(ring)) most += ring.length;
  }
  const ids: string[] = [], boxes = new Float64Array(raw.length * 4), ringOf = new Uint32Array(raw.length + 1);
  const corner = new Uint32Array(mostRings + 1), at = new Float64Array(most);
  let rings = 0, corners = 0;
  for (const row of raw) {
    const r = row as { id?: unknown; kind?: unknown; rings?: unknown };
    if (typeof r?.id !== "string" || r.kind !== "lawn" || !Array.isArray(r.rings) || !r.rings.length) continue;
    let ring = rings, end = corners;
    for (const list of r.rings) {
      const next = readRing(list, at, end);
      if (next < 0) break;
      corner[++ring] = end = next;
    }
    if (ring - rings !== r.rings.length) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = corners; i < corner[rings + 1]!; i++) {
      const x = at[2 * i]!, z = at[2 * i + 1]!;
      if (x < x0) x0 = x;
      if (z < z0) z0 = z;
      if (x > x1) x1 = x;
      if (z > z1) z1 = z;
    }
    // Pipeline pieces are 100 m cells; reject unexpectedly huge/corrupt input before work.
    if (x1 - x0 > 200 || z1 - z0 > 200) continue;
    boxes.set([x0, z0, x1, z1], ids.length * 4);
    ids.push(r.id);
    ringOf[ids.length] = rings = ring;
    corners = end;
  }
  return new Lawns(ids, boxes.slice(0, ids.length * 4), ringOf.slice(0, ids.length + 1), corner.slice(0, rings + 1), at.slice(0, corners * 2));
}

/** Write a ring's corners from corner `from` on; the corner after its last one, or -1 for a ring that is none. */
function readRing(list: unknown, at: Float64Array, from: number): number {
  if (!Array.isArray(list) || list.length < 6 || list.length % 2 || list.length > 20000) return -1;
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) >= 100000) return -1;
    at[2 * from + i] = v;
  }
  let n = list.length / 2;
  if (n > 3 && list[0] === list[2 * n - 2] && list[1] === list[2 * n - 1]) n--;
  // (twice the ring's area)
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = 2 * (from + i), b = 2 * (from + (i + 1) % n);
    sum = sum + at[a]! * at[b + 1]! - at[b]! * at[a + 1]!;
  }
  return Math.abs(sum) < .01 ? -1 : from + n;
}

const kept = new WeakMap<object, { rows: readonly unknown[]; lawns: Lawns }>();
/**
 * The lawns of a street table, made once for all its readers. The table of the start area becomes the whole city's in
 * place (waterfront/load-time/start-area.mjs `adopt`): the rows are other ones then, and the lawns are read again.
 */
export function lawnList(doc: unknown): Lawns {
  const raw = (doc as { grass?: unknown } | null)?.grass;
  if (!Array.isArray(raw)) return NONE;
  const last = kept.get(raw);
  if (last && last.rows.length === raw.length && last.rows.every((row, i) => row === raw[i])) return last.lawns;
  const lawns = decode(raw);
  kept.set(raw, { rows: raw.slice(), lawns });
  return lawns;
}
