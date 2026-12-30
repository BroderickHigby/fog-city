// The street corners of street-markings.json (`junctions`) as columns of small whole numbers.
//
// The city has 7,439 of them with 27,836 legs: as objects 12 MB of the page, for a table that is read once by most of its
// readers. Here a row is a light object that knows its number, and it makes its `ring` and its `legs` when somebody asks,
// each time anew and with exactly the numbers of the file. The pipeline writes hundredths of a metre and ten-thousandths of a
// direction, some corrections of the game write millimetres; a row that fits into neither, or that has something more to say,
// stays the plain object it was.
//
// Do not spread a row (`{ ...row }` has no ring and no legs), and ask for `ring` once before a loop.

import type { CrosswalkCode, MarkingJunction, MarkingLeg } from "./street-markings.ts";

type Leg = [edge: string, ux: number, uz: number, ox: number, oz: number, half: number, mouth: number, style: CrosswalkCode, from: number, to: number, stopAt: number, stopV0: number, stopV1: number];

/** Of a leg's 13 entries: the direction has four places behind the point, the rest is metres with two. */
const LEG_NUMBERS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12] as const, N = LEG_NUMBERS.length;
const FINE = 10000;
/** Parts of a metre that a table counts in: hundredths, else thousandths. */
const UNITS = [100, 1000];
const STYLES: readonly CrosswalkCode[] = ["", "c", "s"];

interface Columns {
  /** One metre in `points` and `numbers`. */
  readonly unit: number;
  readonly ids: string[];
  readonly kinds: string[];
  /** x and z of each row. */
  readonly at: Float64Array;
  /** The number of each row's kind in `kinds`. */
  readonly kind: Uint16Array;
  /** Row n's ring stands in `points` from ring[n] to ring[n + 1], its legs are leg[n] to leg[n + 1]. */
  readonly ring: Uint32Array;
  readonly points: Int16Array;
  readonly leg: Uint32Array;
  /** The street of each leg: its number in `streets`. */
  readonly street: Uint16Array | Uint32Array;
  readonly style: Uint8Array;
  readonly numbers: Int16Array;
  readonly streets: string[];
}

export class JunctionRow {
  readonly table: Columns;
  readonly n: number;
  constructor(table: Columns, n: number) { this.table = table; this.n = n; }
  get id(): string { return this.table.ids[this.n]!; }
  get x(): number { return this.table.at[this.n * 2]!; }
  get z(): number { return this.table.at[this.n * 2 + 1]!; }
  get k(): string { return this.table.kinds[this.table.kind[this.n]!]!; }
  /** Outline of the asphalt, metres from (x, z): x and z by turns. */
  get ring(): number[] { return this.ringInto([]); }
  /** The outline in a list that the caller has already. */
  ringInto(out: number[]): number[] {
    const { ring, points, unit } = this.table, from = ring[this.n]!, n = ring[this.n + 1]! - from;
    out.length = n;
    for (let i = 0; i < n; i++) out[i] = points[from + i]! / unit;
    return out;
  }
  get legCount(): number { return this.table.leg[this.n + 1]! - this.table.leg[this.n]!; }
  /** The id of the street of leg `i`. */
  legStreet(i: number): string { return this.table.streets[this.table.street[this.table.leg[this.n]! + i]!]!; }
  get legs(): Leg[] {
    const { leg, street, style, numbers, streets, unit } = this.table, from = leg[this.n]!, out = new Array<Leg>(leg[this.n + 1]! - from);
    for (let i = 0; i < out.length; i++) {
      const at = (from + i) * N, m = (k: number): number => numbers[at + k]! / unit;
      out[i] = [streets[street[from + i]!]!, numbers[at]! / FINE, numbers[at + 1]! / FINE, m(2), m(3), m(4), m(5), STYLES[style[from + i]!]!, m(6), m(7), m(8), m(9), m(10)];
    }
    return out;
  }
  /** The same as decodeJunction makes from the plain row. */
  decoded(): MarkingJunction {
    const { ring, points, leg, street, style, numbers, streets, unit } = this.table, x = this.x, z = this.z;
    const from = ring[this.n]!, outline = new Array<number>(ring[this.n + 1]! - from);
    for (let i = 0; i < outline.length; i++) outline[i] = points[from + i]! / unit + (i % 2 === 0 ? x : z);
    const first = leg[this.n]!, legs = new Array<MarkingLeg>(leg[this.n + 1]! - first);
    for (let i = 0; i < legs.length; i++) {
      const at = (first + i) * N, m = (k: number): number => numbers[at + k]! / unit;
      legs[i] = { edge: streets[street[first + i]!]!, ux: numbers[at]! / FINE, uz: numbers[at + 1]! / FINE, ox: m(2), oz: m(3), half: m(4), mouth: m(5),
        style: STYLES[style[first + i]!]!, from: m(6), to: m(7), stopAt: m(8), stopV0: m(9), stopV1: m(10) };
    }
    return { id: this.id, x, z, kind: this.k, ring: outline, legs };
  }
  toJSON(): object { return { id: this.id, x: this.x, z: this.z, k: this.k, ring: this.ring, legs: this.legs }; }
}

interface AnyRow { readonly ring?: readonly number[]; readonly legs?: readonly unknown[] }
/** The outline of a row for a look at its numbers: `scratch`, filled, for a packed row, else the row's own list. */
export function ringOf(row: AnyRow | JunctionRow, scratch: number[]): readonly number[] {
  return row instanceof JunctionRow ? row.ringInto(scratch) : row.ring ?? [];
}
/** Calls `visit` with the id of the street of each leg, in their order. */
export function eachLegStreet(row: AnyRow | JunctionRow, visit: (street: string) => void): void {
  if (row instanceof JunctionRow) for (let i = 0, n = row.legCount; i < n; i++) visit(row.legStreet(i));
  else for (const leg of row.legs ?? []) visit((leg as Leg)[0]);
}

/** Is v a whole number of 1/k that 16 bits hold? (Not -0, which would come back as 0.) */
const fits = (v: unknown, k: number): boolean => typeof v === "number" && Math.abs(v * k) < 32767 && Object.is(Math.round(v * k) / k + 0, v);
const KEYS = "id,k,legs,ring,x,z";

interface PlainRow { id: string; x: number; z: number; k: string; ring: number[]; legs: Leg[] }
/** Can columns with this unit hold all that this row says? */
function packable(r: unknown, unit: number): r is PlainRow {
  const o = r as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || o instanceof JunctionRow || Object.keys(o).sort().join() !== KEYS) return false;
  return typeof o.id === "string" && typeof o.k === "string" && Number.isFinite(o.x) && Number.isFinite(o.z)
    && Array.isArray(o.ring) && o.ring.every((v) => fits(v, unit))
    && Array.isArray(o.legs) && o.legs.every((l) => Array.isArray(l) && l.length === 13 && typeof l[0] === "string" && STYLES.includes(l[7]) && LEG_NUMBERS.every((i) => fits(l[i], i < 3 ? FINE : unit)));
}

/** Rows between two pauses: the city's other corners come while one drives, and all at once they took a tenth of a second. */
const ROWS_A_STEP = 1000;

/** One table with all these rows. `number`: the streets that have a number already, by their ids; new ones are added. */
function* columns(own: readonly PlainRow[], unit: number, number: Map<string, number>): Generator<void, Columns, void> {
  const kindOf = new Map<string, number>(), legs = own.reduce((n, r) => n + r.legs.length, 0);
  for (const r of own) {
    for (const [id] of r.legs) if (!number.has(id)) number.set(id, number.size);
    if (!kindOf.has(r.k)) kindOf.set(r.k, kindOf.size);
  }
  yield;
  const table: Columns = {
    unit, ids: own.map((r) => r.id), kinds: [...kindOf.keys()], at: new Float64Array(own.length * 2), kind: new Uint16Array(own.length),
    ring: new Uint32Array(own.length + 1), points: new Int16Array(own.reduce((n, r) => n + r.ring.length, 0)),
    leg: new Uint32Array(own.length + 1), street: number.size > 65536 ? new Uint32Array(legs) : new Uint16Array(legs),
    style: new Uint8Array(legs), numbers: new Int16Array(legs * N), streets: legs ? [...number.keys()] : [],
  };
  let p = 0, l = 0;
  const write = (r: PlainRow, n: number): void => {
    table.at[n * 2] = r.x; table.at[n * 2 + 1] = r.z; table.kind[n] = kindOf.get(r.k)!;
    for (const v of r.ring) table.points[p++] = Math.round(v * unit);
    for (const leg of r.legs) {
      table.street[l] = number.get(leg[0])!; table.style[l] = STYLES.indexOf(leg[7]);
      for (let i = 0; i < N; i++) table.numbers[l * N + i] = Math.round((leg[LEG_NUMBERS[i]!] as number) * (i < 2 ? FINE : unit));
      l++;
    }
    table.ring[n + 1] = p; table.leg[n + 1] = l;
  };
  for (let n = 0; n < own.length; n++) {
    if (n % ROWS_A_STEP === 0) yield;
    write(own[n]!, n);
  }
  return table;
}

/**
 * The same rows in the same order, packed. `streets`: the streets of the city; the rows then share their ids with them
 * instead of keeping their own copies. Rows that are packed already stay as they are.
 */
export function packJunctions(rows: readonly unknown[], streets: ReadonlyArray<{ readonly id: string }> = []): unknown[] {
  const steps = packJunctionsSteps(rows, streets);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}
/** The same in small steps. */
export function* packJunctionsSteps(rows: readonly unknown[], streets: ReadonlyArray<{ readonly id: string }> = []): Generator<void, unknown[], void> {
  const out = [...rows], number = new Map<string, number>();
  for (const s of streets) if (!number.has(s.id)) number.set(s.id, number.size);
  for (const unit of UNITS) {
    const places: number[] = [], own: PlainRow[] = [];
    const look = (from: number): void => {
      for (let i = from, to = Math.min(out.length, from + ROWS_A_STEP); i < to; i++) {
        const r = out[i];
        if (packable(r, unit)) { places.push(i); own.push(r); }
      }
    };
    for (let from = 0; from < out.length; from += ROWS_A_STEP) { yield; look(from); }
    if (!own.length) continue;
    const table = yield* columns(own, unit, number);
    places.forEach((i, n) => { out[i] = new JunctionRow(table, n); });
  }
  return out;
}
