// Street props a car can hit (impacts.ts): street trees and lamp posts where the renderer puts
// them (src/render/roads.ts streetTreeSpots / streetlightSpots, the same arithmetic on the same
// road graph and the same per-edge hashes, so every prop the player sees is here at its drawn
// spot), and fire hydrants at the gameplay refill points. Each has a stable id ("tree:<edge>:<k>",
// "lamp:<edge>:<i>", "hydrant:<refill id>"), so a knocked prop's state survives saves, replays and
// a fresh client. Built once per world (a WeakMap), queried by cell. Pure and deterministic.
//
// What a hit does depends on the prop (PROP_SPECS): a sapling cannot stop a car (it snaps), a
// young tree, a lamp post or a hydrant breaks when hit fast enough and is a wall below that, and
// a mature tree is always a wall. Props placed from real data join through `world.props` with the
// same specs: propsFromStreetDetail reads the World detail stream's street-trees.json (SF's street
// tree inventory, ids tree:<treeid>, sized by their height), street-furniture.json (signal poles,
// stop signs) and street-signs.json (corner blade posts, kerbside signs), keeping their ids. When
// real trees are given, they replace the road-graph trees (the renderer draws them instead).

import type { World } from "./world.ts";
import { numberGrid, squareOf, type NumberGrid } from "./number-grid.ts";

export type PropKind = "tree" | "lamp" | "hydrant" | "sign" | "signal" | "bin" | "fence" | "newsbox";

/** A tree's size class: "sapling" snaps, "young" breaks at speed, "mature" is solid. */
export type TreeSize = "sapling" | "young" | "mature";

export interface Prop {
  id: string;
  kind: PropKind;
  x: number;
  z: number;
  /** Collision radius, metres (the trunk, the pole, the hydrant's body). */
  r: number;
  /** Height, metres (how far it reaches when it falls). */
  height: number;
  /** Mass a car exchanges momentum with when it breaks it, kg. */
  mass: number;
  /** Closing speed at or above which a hit breaks it, m/s; below that it is a wall. Infinity: never breaks. */
  breakSpeed: number;
  /** A tree's size class (absent for other props). */
  size?: TreeSize;
}

/** A prop from external data (World detail): position, kind and stable id; the rest from PROP_SPECS. */
export interface PropPlacement {
  id: string;
  kind: PropKind;
  x: number;
  z: number;
  /** A tree's height, metres (its size class and trunk follow from it). */
  height?: number;
}

/** Per-kind physics (all values tune). Trees by size class. */
export const PROP_SPECS: Readonly<Record<Exclude<PropKind, "tree">, Pick<Prop, "r" | "height" | "mass" | "breakSpeed">>> = {
  lamp: { r: 0.12, height: 7.2, mass: 180, breakSpeed: 6 },
  hydrant: { r: 0.22, height: 0.8, mass: 120, breakSpeed: 4 },
  sign: { r: 0.06, height: 3, mass: 25, breakSpeed: 2 },
  signal: { r: 0.15, height: 5, mass: 220, breakSpeed: 7 },
  bin: { r: 0.35, height: 1.1, mass: 40, breakSpeed: 1.5 },
  fence: { r: 0.08, height: 1.2, mass: 20, breakSpeed: 1.5 },
  newsbox: { r: 0.3, height: 1.1, mass: 45, breakSpeed: 1.5 },
};

/** A real tree's size class from its height: saplings under 4 m snap, trees from 9 m never break. */
export function treeSizeOfHeight(h: number): TreeSize {
  return h < 4 ? "sapling" : h < 9 ? "young" : "mature";
}

/** A real street tree's prop (World detail): a height-sized trunk. */
export function realTreeProp(id: string, x: number, z: number, height: number): Prop {
  const size = treeSizeOfHeight(height);
  return { id, kind: "tree", x, z, r: size === "sapling" ? 0.08 : 0.1 + 0.02 * height, height, mass: size === "sapling" ? 15 : 260, breakSpeed: size === "sapling" ? 0 : size === "young" ? 7 : Infinity, size };
}

/** The World detail stream's files, as far as props are concerned (render-only today: public/tiles/sf/street-*.json). */
export interface StreetDetailFiles {
  trees?: { classes: readonly string[]; trees: ReadonlyArray<readonly [number, number, number, number, number]> } | null;
  furniture?: { signals?: ReadonlyArray<{ id: string; x: number; z: number }>; stopSigns?: ReadonlyArray<{ id: string; x: number; z: number }> } | null;
  signs?: { corners?: ReadonlyArray<{ id: string; x: number; z: number }>; curb?: ReadonlyArray<{ id: string; x: number; z: number }> } | null;
}

/** Calls `add` for every tree, signal pole, stop sign and sign post of World detail, in the order of the files. A tree has its number, everything else its id. */
function* eachDetail(files: StreetDetailFiles, add: (name: string | number, kind: PropKind, x: number, z: number, height?: number) => void): Generator<void, void, void> {
  let n = 0;
  for (const t of files.trees?.trees ?? []) {
    add(t[0], "tree", t[1], t[2], t[4]);
    if (++n % STEP_PROPS === 0) yield;
  }
  for (const [places, kind] of [[files.furniture?.signals, "signal"], [files.furniture?.stopSigns, "sign"], [files.signs?.corners, "sign"], [files.signs?.curb, "sign"]] as const) {
    for (const p of places ?? []) {
      add(p.id, kind, p.x, p.z);
      if (++n % STEP_PROPS === 0) yield;
    }
  }
}

/** World detail's trees, signal poles, stop signs and sign posts as props, with their own ids (set them as `world.props`). */
export function propsFromStreetDetail(files: StreetDetailFiles): PropPlacement[] {
  const out: PropPlacement[] = [];
  whole(eachDetail(files, (name, kind, x, z, height) => out.push(kind === "tree" ? { id: idOf(name), kind, x, z, height: height! } : { id: idOf(name), kind, x, z })));
  return out;
}

/** The same props for a whole city: packed and in order, so that the index takes them as they are. In steps, for a page whose game runs meanwhile. */
export function* packedPropsSteps(files: StreetDetailFiles): Generator<void, PropRows, void> {
  const found = new Found();
  yield* eachDetail(files, (name, kind, x, z, height) => found.place(name, kind, x, z, height));
  return yield* found.inOrder();
}

/** A street tree's size class from its 0..1 variation (the renderer draws it at scale 0.75 + 0.55 v). */
export function treeSize(v: number): TreeSize {
  return v < 0.25 ? "sapling" : v < 0.7 ? "young" : "mature";
}

/** A street tree's prop: trunk radius and height grow with its scale; saplings snap at any speed, young trees at 7 m/s. */
export function treeProp(id: string, x: number, z: number, v: number): Prop {
  const s = 0.75 + v * 0.55;
  const size = treeSize(v);
  return {
    id,
    kind: "tree",
    x,
    z,
    r: size === "sapling" ? 0.08 : 0.12 + 0.12 * s,
    height: 7 * s,
    mass: size === "sapling" ? 15 : 260,
    breakSpeed: size === "sapling" ? 0 : size === "young" ? 7 : Infinity,
    size,
  };
}

// ---------------------------------------------------------------- the renderer's placement, in sim form

/** FNV-1a over a string (src/render/hash.ts hashString). */
function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Murmur3 finaliser (src/render/hash.ts mix32). */
function mix32(h: number, v: number): number {
  let x = (h ^ Math.imul(v | 0, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/** src/render/hash.ts rand01. */
function rand01(seed: string, n = 0): number {
  return (mix32(hashString(seed), n + 1) >>> 0) / 4294967296;
}

const LANE_M = 3.3;

interface RawEdge {
  id: string;
  a: string;
  b: string;
  kind: string;
  lanes: number;
  widthM: number;
  points: ReadonlyArray<readonly [number, number]>;
}

function roadHalfWidth(e: RawEdge): number {
  if (e.widthM > 0) return e.widthM / 2;
  const lanes = Math.max(1, e.lanes | 0);
  const parking = e.kind === "residential" || e.kind === "collector" || e.kind === "arterial" ? 2 * 2.4 : 0;
  return (lanes * LANE_M + parking) / 2;
}

function sidewalkWidth(kind: string): number {
  return kind === "freeway" || kind === "ramp" ? 0 : kind === "alley" ? 0.8 : kind === "arterial" ? 4 : 3;
}

function polylineLength(pts: RawEdge["points"]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i]![0] - pts[i - 1]![0];
    const dz = pts[i]![1] - pts[i - 1]![1];
    L += Math.sqrt(dx * dx + dz * dz);
  }
  return L;
}

function pointAt(pts: RawEdge["points"], s: number): { x: number; z: number; dx: number; dz: number } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
    if (len <= 1e-9) continue;
    if (acc + len >= s || i === pts.length - 1) {
      const t = Math.max(0, Math.min(1, (s - acc) / len));
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / len, dz: (b[1] - a[1]) / len };
    }
    acc += len;
  }
  const p = pts[0] ?? [0, 0];
  return { x: p[0], z: p[1], dx: 0, dz: -1 };
}

/** src/render/roads.ts nodeClearance. */
function nodeClearance(edges: readonly RawEdge[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of edges) {
    const w = roadHalfWidth(e) + sidewalkWidth(e.kind);
    out.set(e.a, Math.max(out.get(e.a) ?? 0, w));
    out.set(e.b, Math.max(out.get(e.b) ?? 0, w));
  }
  return out;
}

/** Lamp posts: src/render/roads.ts streetlightSpots (spacing 34 m). */
export function lampProps(edges: readonly RawEdge[], clearance: ReadonlyMap<string, number>, spacing = 34): Prop[] {
  const out: Prop[] = [];
  for (const e of edges) {
    if (e.kind === "freeway" || e.kind === "ramp" || e.kind === "alley") continue;
    const L = polylineLength(e.points);
    const s0 = (clearance.get(e.a) ?? 0) + 3;
    const s1 = L - (clearance.get(e.b) ?? 0) - 3;
    if (s1 <= s0) continue;
    const off = roadHalfWidth(e) + 0.7;
    const n = Math.max(1, Math.floor((s1 - s0) / spacing) + 1);
    const step = n > 1 ? (s1 - s0) / (n - 1) : 0;
    for (let i = 0; i < n; i++) {
      const s = n > 1 ? s0 + i * step : (s0 + s1) / 2;
      const p = pointAt(e.points, s);
      const side = (i + (rand01(e.id) < 0.5 ? 0 : 1)) % 2 === 0 ? 1 : -1;
      out.push({ id: `lamp:${e.id}:${i}`, kind: "lamp", x: p.x - p.dz * side * off, z: p.z + p.dx * side * off, ...PROP_SPECS.lamp });
    }
  }
  return out;
}

/** Street trees: src/render/roads.ts streetTreeSpots (spacing 15 m, density 0.6). */
export function treeProps(edges: readonly RawEdge[], clearance: ReadonlyMap<string, number>, spacing = 15, density = 0.6): Prop[] {
  const out: Prop[] = [];
  for (const e of edges) {
    if (e.kind !== "residential" && e.kind !== "collector") continue;
    const sw = sidewalkWidth(e.kind);
    if (sw < 2) continue;
    const L = polylineLength(e.points);
    const s0 = (clearance.get(e.a) ?? 0) + 6;
    const s1 = L - (clearance.get(e.b) ?? 0) - 6;
    if (s1 <= s0) continue;
    const off = roadHalfWidth(e) + sw * 0.55;
    let k = 0;
    for (let s = s0 + spacing * 0.5; s <= s1; s += spacing) {
      for (const side of [1, -1]) {
        k++;
        if (rand01(e.id, 1000 + k) > density) continue;
        const p = pointAt(e.points, s + (rand01(e.id, 2000 + k) - 0.5) * 3);
        out.push(treeProp(`tree:${e.id}:${k}`, p.x - p.dz * side * off, p.z + p.dx * side * off, rand01(e.id, 4000 + k)));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- the index

/** What a prop is without its id and its place. The city's 118,000 props are of some 300 sorts: one for each height of a tree, a few for signs and poles. */
type PropSort = Readonly<Omit<Prop, "id" | "x" | "z">>;

/**
 * Props as columns, in the order of their ids (which of two with one id comes first is the order in which they were given).
 * As objects, once as placements and once as props, with a Map over the ids and one over the squares, the city's held 31 MB.
 */
export interface PropRows {
  /** A tree of the inventory stands here as its number ("tree:<number>"), everything else with its whole id. */
  readonly names: ReadonlyArray<string | number>;
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  /** Which of `sorts` each one is. */
  readonly sort: Uint16Array | Uint32Array;
  readonly sorts: readonly PropSort[];
}

const idOf = (name: string | number): string => (typeof name === "number" ? `tree:${name}` : name);

const isRows = (props: readonly PropPlacement[] | PropRows): props is PropRows => !Array.isArray(props);

/** Props read, put in order or packed between two pauses. */
const STEP_PROPS = 4000;

function whole<T>(steps: Generator<void, T, void>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Collects props, and packs them in the order of their ids. */
class Found {
  private readonly names: Array<string | number> = [];
  private readonly xs: number[] = [];
  private readonly zs: number[] = [];
  private readonly sort: number[] = [];
  private readonly sorts: PropSort[] = [];
  /** The place in `sorts` of a real tree by its height, and of every other prop from data by its kind. */
  private readonly known = new Map<number | PropKind, number>();

  /** A prop from data: the rest of it from its kind, a tree's from its height. */
  place(name: string | number, kind: PropKind, x: number, z: number, height?: number | null): void {
    const tall = height ?? 6, key = kind === "tree" ? tall : kind;
    let sort = this.known.get(key);
    if (sort === undefined) {
      this.known.set(key, (sort = this.sorts.length));
      this.sorts.push(kind === "tree" ? realTreeProp("", 0, 0, tall) : { kind, ...PROP_SPECS[kind] });
    }
    this.row(name, x, z, sort);
  }

  /** A prop that is made already. */
  prop(prop: Prop): void {
    this.sorts.push(prop);
    this.row(prop.id, prop.x, prop.z, this.sorts.length - 1);
  }

  /** Props that are packed already. */
  rows(of: PropRows): void {
    const first = this.sorts.length;
    for (const sort of of.sorts) this.sorts.push(sort);
    for (let n = 0; n < of.names.length; n++) this.row(of.names[n]!, of.xs[n]!, of.zs[n]!, first + of.sort[n]!);
  }

  private row(name: string | number, x: number, z: number, sort: number): void {
    this.names.push(name);
    this.xs.push(x);
    this.zs.push(z);
    this.sort.push(sort);
  }

  *inOrder(): Generator<void, PropRows, void> {
    const { sorts } = this, count = this.names.length, ids = this.names.map(idOf), order = this.names.map((_, n) => n);
    yield;
    order.sort((a, b) => (ids[a]! < ids[b]! ? -1 : ids[a]! > ids[b]! ? 1 : 0));
    yield;
    const names: Array<string | number> = new Array(count), xs = new Float64Array(count), zs = new Float64Array(count);
    const sort = sorts.length > 65536 ? new Uint32Array(count) : new Uint16Array(count);
    for (let i = 0; i < count; i++) {
      if (i && i % (STEP_PROPS * 4) === 0) yield;
      const n = order[i]!;
      names[i] = this.names[n]!;
      xs[i] = this.xs[n]!;
      zs[i] = this.zs[n]!;
      sort[i] = this.sort[n]!;
    }
    return { names, xs, zs, sort, sorts };
  }
}

/** Side of a square of the index, metres. */
export const PROP_CELL_M = 40;
/** Props that stay made after somebody asked for them. A drive through the whole city would end with all of them. */
const KEEP_MADE = 8192;

/** Every prop of a world, by its place on the street and by its id. A prop becomes an object when somebody asks for it. */
export class PropIndex {
  rows: PropRows;
  grid: NumberGrid;
  #made = new Map<number, Prop>();
  #byId = new Map<string, Prop>();

  constructor(rows: PropRows) {
    const { names, xs, zs } = rows;
    this.rows = rows;
    // (of two props with one id the first counts, the other one stands in no square)
    this.grid = numberGrid(names.length, PROP_CELL_M, (n, out) => {
      if (n && idOf(names[n]!) === idOf(names[n - 1]!)) return;
      out[0] = out[2] = xs[n]!;
      out[1] = out[3] = zs[n]!;
    });
  }

  /** Every prop, in a fixed order (by id). They are all made for this: for tests and tools. */
  get list(): readonly Prop[] {
    return this.rows.names.map((_, n) => this.#make(n));
  }

  get byId(): { get(id: string): Prop | undefined; has(id: string): boolean } {
    return { get: (id) => this.#of(id), has: (id) => this.#of(id) !== undefined };
  }

  /** The props whose centres are within `r` of (x, z), in id order. */
  near(x: number, z: number, r: number): Prop[] {
    const { grid } = this, { xs, zs } = this.rows, out: number[] = [];
    const i1 = Math.floor((x + r) / PROP_CELL_M), j1 = Math.floor((z + r) / PROP_CELL_M);
    for (let i = Math.floor((x - r) / PROP_CELL_M); i <= i1; i++) {
      for (let j = Math.floor((z - r) / PROP_CELL_M); j <= j1; j++) {
        const s = squareOf(grid, i, j);
        for (let k = grid.starts[s]!; k < grid.starts[s + 1]!; k++) {
          const n = grid.items[k]!, dx = xs[n]! - x, dz = zs[n]! - z;
          if (dx * dx + dz * dz <= r * r) out.push(n);
        }
      }
    }
    if (out.length > 1) out.sort((a, b) => a - b);
    return out.map((n) => this.#at(n));
  }

  /** Takes over the props of another index: whoever holds this one then sees them (the whole city after its start area). */
  become(other: PropIndex): void {
    this.rows = other.rows;
    this.grid = other.grid;
    this.#made.clear();
    this.#byId.clear();
  }

  #at(n: number): Prop {
    let prop = this.#made.get(n);
    if (!prop) {
      if (this.#made.size >= KEEP_MADE) {
        this.#made.clear();
        this.#byId.clear();
      }
      this.#made.set(n, (prop = this.#make(n)));
      this.#byId.set(prop.id, prop);
    }
    return prop;
  }

  #make(n: number): Prop {
    const { names, xs, zs, sort, sorts } = this.rows, s = sorts[sort[n]!]!;
    const prop: Prop = { id: idOf(names[n]!), kind: s.kind, x: xs[n]!, z: zs[n]!, r: s.r, height: s.height, mass: s.mass, breakSpeed: s.breakSpeed };
    if (s.size) prop.size = s.size;
    return prop;
  }

  #of(id: string): Prop | undefined {
    const made = this.#byId.get(id);
    if (made) return made;
    const { names } = this.rows;
    let from = 0, to = names.length;
    while (from < to) {
      const mid = (from + to) >> 1;
      if (idOf(names[mid]!) < id) from = mid + 1;
      else to = mid;
    }
    return from < names.length && idOf(names[from]!) === id ? this.#at(from) : undefined;
  }
}

const indexes = new WeakMap<World, PropIndex>();

/** The road edges as the renderer reads roads.json: ids, node ids, kind, widths and the centreline. */
function rawEdges(world: World): RawEdge[] {
  const g = world.roads;
  if (!g) return [];
  return g.edges.map((e) => ({
    id: e.id,
    a: g.nodes[e.a]!.id,
    b: g.nodes[e.b]!.id,
    kind: e.kind,
    lanes: e.lanes,
    widthM: e.widthM,
    points: e.center.xs.map((x, i) => [x, e.center.zs[i]!] as const),
  }));
}

const EMPTY = new PropIndex({ names: [], xs: new Float64Array(0), zs: new Float64Array(0), sort: new Uint16Array(0), sorts: [] });

/**
 * The same world with no street props at all (a flag on a shallow copy): for tests whose subject
 * is something else on a clear sidewalk (the dodge), written before props existed.
 */
export function withoutStreetProps(world: World): World {
  return Object.assign(Object.create(Object.getPrototypeOf(world) as object) as World, world, { streetProps: false });
}

/** Every prop in the world (built on first use). */
export function propIndex(world: World): PropIndex {
  return indexes.get(world) ?? whole(propIndexSteps(world));
}

/** propIndex in steps, for a page that indexes the citywide props while the game runs. */
export function* propIndexSteps(world: World): Generator<void, PropIndex, void> {
  if ((world as World & { streetProps?: boolean }).streetProps === false) return EMPTY;
  const known = indexes.get(world);
  if (known) return known;
  const edges = rawEdges(world);
  const extra = (world as World & { props?: readonly PropPlacement[] | PropRows }).props ?? [];
  const hydrants = (world.gameplay?.refills ?? []).filter((r) => r.kind === "hydrant");
  let rows: PropRows;
  if (isRows(extra) && !edges.length && !hydrants.length) rows = extra; // (packed and in order, and nothing else joins them)
  else {
    const found = new Found(), clearance = nodeClearance(edges);
    const realTrees = isRows(extra) ? extra.sorts.some((s) => s.kind === "tree") : extra.some((p) => p.kind === "tree");
    for (const p of realTrees ? [] : treeProps(edges, clearance)) found.prop(p);
    for (const p of lampProps(edges, clearance)) found.place(p.id, "lamp", p.x, p.z);
    for (const r of hydrants) found.place(`hydrant:${r.id}`, "hydrant", r.x, r.z);
    if (isRows(extra)) found.rows(extra);
    else {
      let n = 0;
      for (const p of extra) {
        found.place(p.id, p.kind, p.x, p.z, p.height);
        if (++n % STEP_PROPS === 0) yield;
      }
    }
    yield;
    rows = yield* found.inOrder();
  }
  yield;
  const index = new PropIndex(rows);
  indexes.set(world, index);
  return index;
}

/** Props within `r` of (x, z) (their centres), in id order. */
export function propsNear(world: World, x: number, z: number, r: number): Prop[] {
  return propIndex(world).near(x, z, r);
}
