// Elevated street crossings that the city footprint survey records as solid roof outline.
//
// DataSF Building Footprints (ynuv-fyni) draws a building as the LiDAR saw it from above, so
// Pier 39 and Embarcadero Center bridges appear as narrow strips of the building records that
// span public streets. The pipeline extrudes every footprint from the ground, which put a
// solid wall across Davis, Drumm and Front St. Other city datasets keep those streets open at
// grade on the same segments: the street centerlines (drivable, class 5), the Public Works
// sweeping schedule (both sides, five nights a week) and SFMTA signals at both ends.
//
// The collider pack has no underside field, so the correction is applied where every client
// already replaces solid footprints (replaceLandmarkWorld). Each strip is cut from its record
// along a chord between two of the record's own vertices; nothing is moved or invented in
// plan. The strip becomes a deck: the same roof, with an underside STREET_SPAN_DECK_M below it.
// The source has no soffit height; the deck depth is a model, and the clearance it leaves is
// checked against UNDER_CLEARANCE_M. The renderer cuts the baked mesh to the same pieces.
import { UNDER_CLEARANCE_M, pointInPolygon, type BuildingCollider, type TileCollider } from "../sim/world.ts";
import type { LandmarkWorldReplacement } from "./landmark-world.ts";

import { bridgeSupports, PIER39_BRIDGE_ID } from "./pier39-footbridge.ts";

type Point = readonly [number, number];

export interface StreetSpanCut {
  /** Short name; the deck's collider id is `<building>:span:<name>`. */
  name: string;
  road: string;
  /** Two vertices of the record's footprint; the strip lies on one side of their chord. */
  neck: readonly [Point, Point];
  /** A point of the street under the strip (the audit witness), which selects the strip side. */
  under: Point;
  /** A solid end cut first when separating a bridge between two buildings. */
  solid?: true;
  /** Absolute underside and roof; used when a bridge differs from the adjoining roofline. */
  elevations?: readonly [underY: number, topY: number];
}

export interface StreetSpanCorrection {
  building: string;
  /** Assessor parcel and year built from the tile meta, so a changed record fails loudly. */
  parcel: string;
  label: string;
  cuts: readonly StreetSpanCut[];
  /** The whole record is a bridge over the street: one deck, no podium. */
  whole?: { name: string; road: string; elevations: readonly [underY: number, topY: number] };
}

/** Depth of the modelled deck (structure and parapet) below the LiDAR roof, metres. */
export const STREET_SPAN_DECK_M = 3;
/** Change this when a cut changes; it is part of the world fingerprint. */
export const STREET_SPAN_VERSION = 4;
const VERTEX_TOLERANCE_M = 0.005;

export const STREET_SPANS: readonly StreetSpanCorrection[] = [
  {
    building: "201006.0000037",
    parcel: "0015001",
    label: "Pier 39 garage, pedestrian bridge and shops",
    cuts: [
      { name: "garage", road: "The Embarcadero", neck: [[-1519.8, -1406.3], [-1524.44, -1401.77]], under: [-1580, -1390], solid: true },
      { name: "pier39", road: "The Embarcadero", neck: [[-1475.02, -1477.82], [-1475.04, -1456.45]], under: [-1483, -1421], elevations: [9.5, 10.4] },
    ],
  },
  {
    building: "201006.0000158",
    parcel: "0231023",
    label: "Embarcadero Center podium between Front and Davis (1974, 35 storeys)",
    cuts: [
      { name: "davis", road: "Davis St", neck: [[-381.77, 72.87], [-380.35, 81.87]], under: [-367.77, 74.96] },
      { name: "front", road: "Front St", neck: [[-460.77, 87.17], [-460.38, 77.81]], under: [-471.84, 87.54] },
    ],
  },
  {
    building: "201006.0000189",
    parcel: "0232016",
    label: "Embarcadero Center podium between Davis and Drumm (1976, 30 storeys)",
    cuts: [
      { name: "davis", road: "Davis St", neck: [[-354.68, 85.51], [-350.31, 81.77]], under: [-366.02, 85.8] },
      { name: "drumm", road: "Drumm St", neck: [[-281.14, 48.86], [-279.42, 57.05]], under: [-262.77, 50.02] },
    ],
  },
  // The survey has no height for these five decks: each leaves about 5 m over its street.
  {
    building: "201006.0000792",
    parcel: "0230028",
    label: "Office block east of Battery Street (1970), with its bridge over the street",
    cuts: [{ name: "battery", road: "Battery St", neck: [[-565.63, 95], [-564.19, 96.26]], under: [-576, 100], elevations: [9.1, 12.6] }],
  },
  {
    building: "201006.0000664",
    parcel: "0208024",
    label: "Hotel on Kearny Street (1970), with its footbridge to Portsmouth Square",
    cuts: [{ name: "kearny", road: "Kearny St", neck: [[-971.79, 40.65], [-970.43, 48.05]], under: [-988, 47], elevations: [17.4, 19.6] }],
  },
  {
    building: "201006.0000802",
    parcel: "3734091",
    label: "Yerba Buena Gardens halls, with the bridge over Howard Street",
    cuts: [
      { name: "north", road: "Howard St", neck: [[-743.31, 1290.65], [-747.49, 1294.86]], under: [-748, 1286], solid: true },
      { name: "howard", road: "Howard St", neck: [[-711.05, 1331.7], [-715.79, 1334.34]], under: [-729, 1312], elevations: [19.2, 22] },
    ],
  },
  {
    building: "201006.0021341",
    parcel: "",
    label: "Footbridge over upper Market Street and its round ramp",
    cuts: [{ name: "market", road: "Market St", neck: [[-4160.08, 4336.56], [-4163.09, 4341.87]], under: [-4176, 4347.5], elevations: [140.4, 142.2] }],
  },
  {
    building: "201006.0006661",
    parcel: "0701005",
    label: "Shops on the bridge over Webster Street (1967)",
    cuts: [],
    whole: { name: "webster", road: "Webster St", elevations: [46.8, 51.82] },
  },
];

export function signedArea(ring: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

function vertexIndex(ring: readonly Point[], p: Point, what: string): number {
  const found = ring.flatMap((q, i) => (Math.abs(q[0] - p[0]) <= VERTEX_TOLERANCE_M && Math.abs(q[1] - p[1]) <= VERTEX_TOLERANCE_M ? [i] : []));
  if (found.length !== 1) throw new Error(`street span ${what}: expected one footprint vertex at ${p.join(",")}, found ${found.length}`);
  return found[0]!;
}

function properlyCrosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/**
 * Split a simple ring along the chord between two of its vertices. Returns [strip, rest]: the
 * strip is the side containing `under`. Throws unless the chord is an interior diagonal, so
 * both pieces are simple rings in the source's winding with areas that add up to the source.
 */
export function splitAtChord(ring: readonly Point[], neck: readonly [Point, Point], under: Point, what: string): [Array<[number, number]>, Array<[number, number]>] {
  const i = vertexIndex(ring, neck[0], what), j = vertexIndex(ring, neck[1], what), n = ring.length;
  if (i === j || (i + 1) % n === j || (j + 1) % n === i) throw new Error(`street span ${what}: the chord is a footprint edge, not a diagonal`);
  const a = ring[i]!, b = ring[j]!;
  if (!pointInPolygon((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ring)) throw new Error(`street span ${what}: the chord leaves the footprint`);
  for (let k = 0; k < n; k++) {
    if (properlyCrosses(a, b, ring[k]!, ring[(k + 1) % n]!)) throw new Error(`street span ${what}: the chord crosses a footprint edge`);
  }
  const arc = (from: number, to: number): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let k = from; ; k = (k + 1) % n) {
      out.push([ring[k]![0], ring[k]![1]]);
      if (k === to) return out;
    }
  };
  const one = arc(i, j), two = arc(j, i);
  const inOne = pointInPolygon(under[0], under[1], one), inTwo = pointInPolygon(under[0], under[1], two);
  if (inOne === inTwo) throw new Error(`street span ${what}: the street point is not on exactly one side of the chord`);
  return inOne ? [one, two] : [two, one];
}

const cm = (v: number): number => Math.round(v * 100) / 100;

/** The pieces that replace one record: the retained solid (same id), then each cut. */
export function splitRecord(source: BuildingCollider & { meta?: Record<string, unknown> }, correction: StreetSpanCorrection): BuildingCollider[] {
  const meta = source.meta;
  if (meta && meta.parcel !== undefined && meta.parcel !== correction.parcel) {
    throw new Error(`street span ${source.id}: parcel ${String(meta.parcel)} is not ${correction.parcel}; the footprint record changed`);
  }
  const underY = cm(source.topY - STREET_SPAN_DECK_M);
  if (correction.cuts.some((cut) => !cut.solid && !cut.elevations) && underY - source.baseY < UNDER_CLEARANCE_M) throw new Error(`street span ${source.id}: a ${STREET_SPAN_DECK_M} m deck leaves less than ${UNDER_CLEARANCE_M} m clearance`);
  let rest: Array<[number, number]> = source.footprint.map(([x, z]) => [x, z]);
  // A deck keeps the record's look (use, year, storeys) but is not its tower's podium.
  const deckMeta = meta ? Object.fromEntries(Object.entries(meta).filter(([k]) => k !== "tower")) : undefined;
  if (correction.whole) {
    const { name, elevations: [bottom, roof] } = correction.whole;
    if (bottom - source.baseY < UNDER_CLEARANCE_M || roof <= bottom) throw new Error(`street span ${source.id}:${name}: invalid deck clearance or roof height`);
    return [{ id: `${source.id}:span:${name}`, footprint: rest, baseY: source.baseY, topY: roof, underY: bottom, ...(deckMeta ? { meta: deckMeta } : {}) } as BuildingCollider];
  }
  const pieces: BuildingCollider[] = [];
  for (const cut of correction.cuts) {
    const [strip, remaining] = splitAtChord(rest, cut.neck, cut.under, `${source.id}:${cut.name}`);
    rest = remaining;
    const [bottom, roof] = cut.elevations ?? [underY, source.topY];
    if (!cut.solid && (bottom - source.baseY < UNDER_CLEARANCE_M || roof <= bottom)) {
      throw new Error(`street span ${source.id}:${cut.name}: invalid deck clearance or roof height`);
    }
    pieces.push({
      id: `${source.id}:span:${cut.name}`, footprint: strip, baseY: source.baseY,
      topY: cut.solid ? source.topY : roof,
      ...(!cut.solid ? { underY: bottom } : {}),
      ...(deckMeta ? { meta: deckMeta } : {}),
    } as BuildingCollider);
  }
  const deck = pieces.find(piece => piece.id === PIER39_BRIDGE_ID);
  return [{ ...source, footprint: rest }, ...pieces, ...(deck ? bridgeSupports(deck) : [])];
}

/**
 * Replace each listed record, wherever its tile is, by its podium and decks. A world without
 * any listed record is returned unchanged (same tile objects); other worlds are never touched.
 */
export function splitStreetSpans(tiles: TileCollider[], world: string | undefined): { tiles: TileCollider[]; replacements: LandmarkWorldReplacement[] } {
  if (world !== "sf") return { tiles, replacements: [] };
  const wanted = new Map(STREET_SPANS.map((c) => [c.building, c]));
  const replacements: LandmarkWorldReplacement[] = [];
  const out = tiles.map((tile) => {
    if (!tile.buildings.some((b) => wanted.has(b.id))) return tile;
    return {
      ...tile,
      buildings: tile.buildings.flatMap((b) => {
        const correction = wanted.get(b.id);
        if (!correction) return [b];
        const pieces = splitRecord(b, correction);
        replacements.push({ id: `street-span:${b.id}`, version: STREET_SPAN_VERSION, kind: "street-span", sources: [b], colliders: pieces });
        return pieces;
      }),
    };
  });
  return replacements.length ? { tiles: out, replacements } : { tiles, replacements };
}
