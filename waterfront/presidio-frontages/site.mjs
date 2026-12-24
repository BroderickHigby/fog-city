// The Presidio past the Marina Gate, west of Lyon St and Yacht Rd: the 1917 warehouse row on the
// south side of Mason St (Presidio Trust "Eleven-Eighty Old Mason Street"), the store at 1188
// (drawn as the fictional "Fast Pet"), the Crissy Field East Beach parking lot with its two real
// drives off Mason St, the Bay Trail along the north side of Mason St, the East Crissy Trail and a
// welcome sign. This file is the data and the physics; view.js draws it. No three.js here.
//
// Sources (all fetched 2026-11-26; the raw files and the checks are in the QA folder named in
// README.md):
//  - Building walls: DataSF Building Footprints (ynuv-fyni) as the game's collider pack carries
//    them, records 201006.0000173 (blocks 2 to 4) and 201006.0000910 (block 1). The game already
//    collides with these records. Every wall here lies on them (presidio-frontages.spec-node.mjs).
//  - Seven 1917 wood-frame warehouses, 1180 Old Mason St: Presidio Trust press release, 2021-04-15.
//    The N/S split of each block follows the footprint's internal seams and the USDA NAIP roofs.
//  - Store: presidio.gov/explore/attractions/pet-food-express ("1188 Old Mason St", "across from
//    Crissy Field East Beach") and its photograph of the entrance (stucco gable, red tile coping,
//    timber posts, deck, glazed infill). A map listing places the entrance at 37.8046833,
//    -122.449275: 4.5 m inside the west end of the east warehouse (block 4).
//  - Lot: NPS Public POIs ("EAST BEACH PARKING LOT"), NPS Public Roads (East Beach Rd loop
//    25957, 26326, 26630), and the USDA NAIP orthophoto (USGS ImageServer, 0.15 m) for the paved
//    outline and the stall rows. presidio.gov/explore/itineraries/a-day-at-crissy-field-east-beach:
//    "free Crissy Field parking at the lot next to Crissy Field East Beach".
//  - Paths: NPS Public Trails, Bay Trail 18640 and 20935, East Crissy Trail 16141.
//  - The drives: the DataSF edges c19784001 (east) and c19783001 (west) meet Mason St where NPS
//    East Beach Rd 25957 and 26630 do (within 2 m) and where NAIP shows the paved drives.
// The welcome sign is a design choice: no source places one here. All other art is original.
//
// Frame. Metres, the project frame (+x east, +z south). The warehouse row, the lot and the
// beach run 9.17 degrees off east, so the data is kept in an aligned frame (u along the row,
// eastward; v across it, southward): u = x cos t + z sin t, v = -x sin t + z cos t, with t the
// bearing of the DataSF north wall of 201006.0000173 (from (-4900.76, -1028.25) to (-4840.27,
// -1038.01)).
import { LOT_NORTH_V, oldMasonParking, westDrive } from '../presidio/old-mason-parking.mjs';
import { pointInPolygon, meshGroundHeight, circleBlockedBand } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { makeCar } from '../../src/sim/car.ts';
import { makePath } from '../../src/sim/roads.ts';
import { streetVehicles, vehicleCircles } from '../street-vehicles.mjs';
import { parkedPick } from '../sports-cars.mjs';
import { CURB_STEP, CURB_WIDTH, curbGround, curbSample, curbSegment, segmentHeight } from '../curbs.mjs';

const T = Math.atan2(-1038.01 + 1028.25, -4840.27 + 4900.76);
const C = Math.cos(T), S = Math.sin(T);
export const AXIS = Object.freeze({ radians: T, cos: C, sin: S });
/** Project frame (x, z) to the aligned frame [u, v]. */
export const toUV = (x, z) => [x * C + z * S, -x * S + z * C];
/** Aligned frame (u, v) to the project frame [x, z]. */
export const fromUV = (u, v) => [u * C - v * S, u * S + v * C];
/** Compass bearing (radians clockwise from north) of the aligned +u and +v directions. */
export const BEARING = Object.freeze({ east: Math.atan2(C, -S), south: Math.atan2(-S, -C) });
const r2 = (v) => Math.round(v * 100) / 100;
/** The four corners of an aligned rectangle, project frame, clockwise on the map. */
export const rectRing = ([u0, u1], [v0, v1]) => [fromUV(u0, v0), fromUV(u1, v0), fromUV(u1, v1), fromUV(u0, v1)].map(([x, z]) => [r2(x), r2(z)]);

export const SOURCES = Object.freeze({
  footprints: 'DataSF Building Footprints (ynuv-fyni), records 201006.0000173 and 201006.0000910, as in public/tiles/sf/world.colliders.bin',
  complex: 'Presidio Trust, "New Seven-Building Campus Leasing Opportunity at Presidio", 2021-04-15 (1180 Old Mason St, seven wood-frame warehouses, 1917)',
  store: 'https://presidio.gov/explore/attractions/pet-food-express (1188 Old Mason St); storefronts.json sf-8c2d1100ba94 (NAICS 459910, pet supplies) on 201006.0000173',
  lot: 'https://presidio.gov/explore/itineraries/a-day-at-crissy-field-east-beach; NPS Public POIs and Roads (mapservices.nps.gov NationalDatasets); USDA NAIP via USGS USGSNAIPImagery',
  trails: 'NPS Public Trails (mapservices.nps.gov NationalDatasets/NPS_Public_Trails): Bay Trail 18640 and 20935, East Crissy Trail 16141',
  licence: 'NPS, USGS and USDA data: US federal works, public domain. DataSF: PDDL. Presidio Trust pages: facts only; no text, image or mark is copied.',
  fetched: '2026-11-26',
});

/**
 * The registered-business storefront record on the store's wall (public/tiles/sf/storefronts.json,
 * NAICS 459910 pet and pet supplies retailers, on 201006.0000173 inside block 4). The frontage
 * paints the store's own sign, so the generic blank sign slot and icon blade go.
 */
export const REPLACED_STOREFRONTS = Object.freeze(['sf-8c2d1100ba94']);
/** storefronts.json without the records the frontage signs itself. Input unchanged. */
export function correctFrontageStorefronts(doc) {
  if (!doc?.storefronts) return doc;
  return { ...doc, storefronts: doc.storefronts.filter((r) => !REPLACED_STOREFRONTS.includes(r.id)) };
}

/** DataSF records whose baked city mesh the frontages replace (hide them; keep their colliders). */
export const REPLACED_BUILDINGS = Object.freeze(['201006.0000173', '201006.0000910', '201006.0006616']);

/**
 * The seven warehouses and their links, aligned rectangles [u0, u1] x [v0, v1] read from the
 * footprint vertices (v -1795.5 is the shared north wall line, v -1774.6 the internal seam,
 * v -1754.5 the south wall line). ridge/eave: absolute heights; topY of the footprint record
 * is the ridge. Gable roofs run along u.
 */
export const WAREHOUSES = Object.freeze([
  { id: 'block1-north', number: '1185', record: '201006.0000910', u: [-4880.5, -4818.9], v: [-1795.3, -1774.4], roof: 'slate', ridge: 10.42 },
  { id: 'block1-south', number: '1184', record: '201006.0000910', u: [-4880.5, -4818.9], v: [-1774.0, -1754.3], roof: 'red', ridge: 10.42 },
  { id: 'block2-north', number: '1186', record: '201006.0000173', u: [-4811.7, -4750.3], v: [-1795.2, -1774.6], roof: 'slate', ridge: 11.23 },
  { id: 'block2-south', number: '1183', record: '201006.0000173', u: [-4811.7, -4750.3], v: [-1774.6, -1754.4], roof: 'slate', ridge: 11.23 },
  { id: 'block3-north', number: '1187', record: '201006.0000173', u: [-4743.2, -4681.7], v: [-1795.4, -1774.6], roof: 'slate', ridge: 11.23 },
  { id: 'block3-south', number: '1182', record: '201006.0000173', u: [-4743.0, -4681.5], v: [-1774.6, -1754.8], roof: 'slate', ridge: 11.23 },
  // 1188: the store. Its south-east corner is cut on the footprint (u -4616.7, v -1777.6).
  { id: 'block4-1188', record: '201006.0000173', u: [-4674.4, -4613.0], v: [-1795.8, -1774.6], roof: 'slate', ridge: 11.23, number: '1188', chamfer: [-4616.7, -1777.6] },
]).map((w) => Object.freeze({ ...w, eave: w.ridge - (w.number === '1184' ? 3.7 : 2.9) }));

// The 2022 Crissy Field Center campus forms three sides of a courtyard. Roof outlines
// for the new wings measured in USDA NAIP orthophotography, reduced by their eave
// overhang. Building 603 follows DataSF footprint 201006.0006616. Heights,
// openings and roof form are interpreted from EHDD's built-project photographs.
// https://ehdd.com/project/presidio-tunnel-tops/
// https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer
export const CRISSY_CAMPUS = Object.freeze([
  { id: 'historic-center', u: [-5239.09, -5206.97], v: [-1793.50, -1778.25], eave: 7.55, ridge: 10.35, across: false },
  { id: 'field-station', u: [-5258.15, -5244.05], v: [-1779.45, -1752.40], eave: 4.05, ridge: 6.80, across: true },
  { id: 'learning-labs', u: [-5217.30, -5205.35], v: [-1772.55, -1752.60], eave: 4.05, ridge: 6.45, across: true },
]);

/** Low flat-roofed links on the same footprint records. */
export const LINKS = Object.freeze([
  // The glazed entry between block 3 and 1188, facing Mason St across a deck (the store photo).
  { id: 'store-entry', record: '201006.0000173', u: [-4681.7, -4674.4], v: [-1788.5, -1774.7], top: 4.3, glazed: true },
  { id: 'block2-3-link', record: '201006.0000173', u: [-4750.3, -4743.2], v: [-1765.9, -1762.4], top: 3.4 },
  { id: '1188-annex', record: '201006.0000173', u: [-4652.8, -4645.4], v: [-1774.6, -1768.6], top: 3.6 },
]);

/** The store: a fictional name on the real storefront at 1188 (no real name or mark is used). */
export const STORE = Object.freeze({
  name: 'FAST PET',
  tagline: 'FEED  ·  SUPPLIES  ·  SELF-SERVE DOG WASH',
  number: '1188',
  building: 'block4-1188',
  listing: Object.freeze({ lat: 37.8046833, lon: -122.449275 }),
  // The deck in the notch between block 3 and 1188, open to Mason St (outside the footprint).
  deck: Object.freeze({ u: [-4681.7, -4674.4], v: [-1795.4, -1788.5], top: 0.45 }),
  // The painted wall sign on the north (Mason St) wall of 1188, near its west end; heights above the wall base.
  sign: Object.freeze({ u: [-4672.2, -4651.2], y: [3.05, 4.95] }),
  // A second painted sign on the west gable over the deck, read from Mason St west of the notch.
  gableSign: Object.freeze({ v: [-1795.0, -1789.2], y: [4.05, 5.15] }),
});

/** Paved lot areas (aligned rectangles): the beach strip and the two blocks south of it. */
export const LOT = Object.freeze({
  strip: Object.freeze({ u: [-4930.0, -4618.0], v: [-1962.0, -1943.5] }),
  central: Object.freeze({ u: [-4818.5, -4750.0], v: [-1943.5, -1907.0] }),
  west: Object.freeze({ u: [-4925.0, -4884.0], v: [-1943.5, -1904.5] }),
  // The planted island under the large tree in the west block (NAIP): grass, not paved.
  island: Object.freeze({ u: [-4917.5, -4901.0], v: [-1928.0, -1907.0] }),
  // Stall rows along the strip (v bands) and the stall pitch along u.
  rows: Object.freeze({ north: [-1962.0, -1956.5], south: [-1949.0, -1943.5] }),
  aisle: Object.freeze([-1956.5, -1949.0]),
  pitch: 2.75,
  // Gaps in the south row where a drive or lane enters the strip (u spans).
  openings: Object.freeze([[-4930.5, -4919.0], [-4820.0, -4810.5], [-4752.0, -4740.5], [-4684.0, -4672.5]]),
  // The beach-side curb along the strip's north edge: [v, width, height].
  beachCurb: Object.freeze([-1962.0, 0.3, 0.15]),
});

/**
 * The two drives from Mason St to the lot: the DataSF edge that joins Mason St, its Mason St
 * node and the NAIP centreline of the real drive (u). Both are already drawn as road ribbons
 * by the shipped tiles; the route curb leaves a gap at each.
 */
export const DRIVES = Object.freeze([
  Object.freeze({ id: 'east', edge: 'c19784001', node: 'n51533000', naipU: -4746.0, nps: 25957 }),
  Object.freeze({ id: 'west', edge: 'c19783001', node: 'n51534000', naipU: -4815.5, nps: 26630 }),
]);

/**
 * The end of the drive at Crissy Field (route end, DataSF node n51523000, where Old Mason St
 * becomes Mason St). makeCurbs ends the route's curbs 8 m before the node and the side-street
 * strip of Mason St starts 4.5 m past it, so both sides show a 12.5 m gap with no street there.
 * NAIP shows: the north side is continuous walk (its crosswalk lands 10 to 13 m east of the
 * node, on existing curb); the south side has one real drive, into the lot that NPS Public POIs
 * 22682 marks "Parking". The drive (aligned u, half width, length) is read from the 0.12 m NAIP
 * crop in the QA folder.
 */
export const ROUTE_END = Object.freeze({
  node: 'n51523000',
  edges: Object.freeze(['c19583000', 'c15113000']),
  drive: Object.freeze({ u: -5419.8, half: 3.6, length: 22 }),
  // Fill reaches these du (from the node, along u) on each side; the side strip starts at -4.5.
  fillWest: -5.0,
  // NPS Public POIs 22682 "Parking", lon/lat exactly as the service returns it.
  lotPoint: Object.freeze([-122.45804287927272, 37.8034151277233]),
});

/** DataSF edges inside the lot and its drives: no raised sidewalks there (curbRoads). */
export const LOT_EDGES = Object.freeze([
  'c15114000', 'c15115000', 'c15116000',
  'c15117000', 'c15118000', 'c15119000', 'c15120000', 'c15121000',
  'c15123000', 'c15124000', 'c15125000', 'c15126000',
  'c19783001', 'c19783002', 'c19784001', 'c19784002',
]);
/** DataSF junctions inside the lot: no crosswalk paint, stop bars, stop signs or name posts. */
export const LOT_JUNCTIONS = Object.freeze([
  'n54194000', 'n54195000', 'n54196000', 'n54197000', 'n54198000', 'n54199000',
  'n54201000', 'n54202000', 'n54203000', 'n54204000', 'n54205000',
]);

/** NPS Public Trails vertices, lon/lat exactly as the service returns them. */
const NPS_BAY_TRAIL = Object.freeze([ // 18640 then 20935, west to east
  [-122.45256421458144, 37.804503962213516], [-122.4497252532008, 37.80487557345171],
  [-122.44915417312586, 37.804964499500784], [-122.44871312107168, 37.80506460654131],
  [-122.44869941406999, 37.80506771854258], [-122.44848463404355, 37.80511642656224],
]);
const NPS_EAST_CRISSY = Object.freeze([ // 16141, gate end first
  [-122.44869941406999, 37.80506771854258], [-122.45037996143164, 37.80602084849786],
  [-122.45043075044268, 37.80605052949659], [-122.45046006846385, 37.806194946506295],
]);
/** NPS Public POIs 21934 "EAST BEACH PARKING LOT". */
export const NPS_LOT_POINT = Object.freeze([-122.45072647848204, 37.80600920847158]);
const local = ([lon, lat]) => [r2((lon + 122.3937) * 88075.7734), r2(-(lat - 37.7955) * 110992.5853)];
/** East Crissy Trail (NPS 16141), project frame, gate end first. */
export const EAST_CRISSY_TRAIL = Object.freeze(NPS_EAST_CRISSY.map(local));
export const NPS_TRAIL_LINES = Object.freeze({ bayTrail: NPS_BAY_TRAIL.map(local), eastCrissy: EAST_CRISSY_TRAIL });

/** The Bay Trail band behind the Mason St north curb strip: offsets from the street centre (m). */
export const BAY_TRAIL = Object.freeze({ inner: 5.7 + 2.35, outer: 5.7 + 2.35 + 3.5, edges: Object.freeze(['c19524000', 'c19523000', 'c19522000', 'c19521000', 'c19520000']), westU: -4959.0, eastU: -4593.6 });

/** The welcome sign on the north verge just past Lyon St and Yacht Rd, facing westbound traffic. */
export const WELCOME = Object.freeze({ u: -4604.0, v: -1829.0, length: 4.8, depth: 0.7, face: Math.PI / 7 });

// ---------------------------------------------------------------------------
// Geometry helpers

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) { const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % ring.length]; a += x1 * z2 - x2 * z1; }
  return a / 2;
}

/** A polyline offset to one side by d (positive: left of travel in the x-z plane). */
function offsetLine(points, d) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    return [p[0] + (dz / l) * d, p[1] - (dx / l) * d];
  });
}
/** Points every `step` metres along a polyline (ends included). */
function resample(points, step) {
  const out = [points[0]];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az);
    let t = step - carry;
    while (t < l) { out.push([ax + ((bx - ax) * t) / l, az + ((bz - az) * t) / l]); t += step; }
    carry = l - (t - step);
  }
  const last = points.at(-1);
  if (Math.hypot(out.at(-1)[0] - last[0], out.at(-1)[1] - last[1]) > 0.2) out.push(last);
  return out;
}
/** A band polygon between two offsets of a centre line, as one ring. */
function band(centre, inner, outer) {
  return [...offsetLine(centre, inner), ...offsetLine(centre, outer).reverse()].map(([x, z]) => [r2(x), r2(z)]);
}

// ---------------------------------------------------------------------------
// The site

/** The Mason St centre from the Marina Gate west, gate first, from the (corrected) road graph. */
export function masonCentre(roads) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  let at = 'n27027000';
  const pts = [];
  for (const id of BAY_TRAIL.edges) {
    const e = byId.get(id);
    if (!e) throw new Error(`presidio-frontages: ${id} is missing from roads`);
    const reverse = e.b === at;
    if (!reverse && e.a !== at) throw new Error(`presidio-frontages: ${id} does not continue from ${at}`);
    const p = reverse ? e.points.slice().reverse() : e.points;
    for (const q of pts.length ? p.slice(1) : p) pts.push([q[0], q[1]]);
    at = reverse ? e.a : e.b;
  }
  return pts;
}

/** The Mason St centre clipped to aligned u in [u0, u1], resampled every `step` m, east to west. */
function masonBetween(roads, u0, u1, step = 2) {
  const all = resample(masonCentre(roads), 0.5);
  const kept = all.filter(([x, z]) => { const u = toUV(x, z)[0]; return u >= u0 && u <= u1; });
  return resample(kept, step);
}

/** Every drawn and physical part, in the project frame. Pure; the same call gives the same site. */
export function presidioSite(roads) {
  const buildings = WAREHOUSES.map((w) => {
    let ring = rectRing(w.u, w.v);
    if (w.chamfer) {
      const [cu, cv] = w.chamfer;
      ring = [fromUV(w.u[0], w.v[0]), fromUV(w.u[1], w.v[0]), fromUV(w.u[1], cv), fromUV(cu, w.v[1]), fromUV(w.u[0], w.v[1])].map(([x, z]) => [r2(x), r2(z)]);
    }
    return { ...w, ring, roofRing: rectRing(w.u, w.v) };
  });
  const links = LINKS.map((l) => ({ ...l, ring: rectRing(l.u, l.v) }));
  const lot = {
    strip: rectRing(LOT.strip.u, LOT.strip.v),
    central: rectRing(LOT.central.u, LOT.central.v),
    west: rectRing(LOT.west.u, LOT.west.v),
    island: rectRing(LOT.island.u, LOT.island.v),
  };
  // Stalls: centre, bearing (nose toward the stall head), width along u, depth along v.
  const stalls = [];
  const { pitch } = LOT;
  for (const [row, [v0, v1]] of Object.entries(LOT.rows)) {
    for (let u = LOT.strip.u[0] + 1.0; u + pitch <= LOT.strip.u[1] - 1.0; u += pitch) {
      const uc = u + pitch / 2;
      if (row === 'south' && LOT.openings.some(([a, b]) => uc + pitch / 2 > a && uc - pitch / 2 < b)) continue;
      const [x, z] = fromUV(uc, (v0 + v1) / 2);
      stalls.push({ id: `${row}:${stalls.length}`, row, u: r2(uc), x: r2(x), z: r2(z), heading: row === 'north' ? BEARING.south + Math.PI : BEARING.south, width: pitch, depth: v1 - v0 });
    }
  }
  // Stripes: one line per stall boundary in each row (u0 .. u1 of each run).
  const stripes = [];
  for (const [row, [v0, v1]] of Object.entries(LOT.rows)) {
    const us = stalls.filter((s) => s.row === row).flatMap((s) => [r2(s.u - pitch / 2), r2(s.u + pitch / 2)]);
    for (const u of [...new Set(us)]) stripes.push([fromUV(u, v0), fromUV(u, v1)].map(([x, z]) => [r2(x), r2(z)]));
  }
  const curbLines = [];
  {
    const [v, width, height] = LOT.beachCurb;
    curbLines.push({ id: 'beach-curb', u: LOT.strip.u, v, a: fromUV(LOT.strip.u[0], v), b: fromUV(LOT.strip.u[1], v), width, height });
  }
  // The Bay Trail: the band behind the north curb strip of Mason St, gate to the trail's west end.
  const centre = masonBetween(roads, BAY_TRAIL.westU, BAY_TRAIL.eastU);
  // Travel runs west; the north side is to the right. offsetLine's positive side is the left.
  const trail = band(centre, -BAY_TRAIL.inner, -BAY_TRAIL.outer);
  const trailSides = { inner: offsetLine(centre, -BAY_TRAIL.inner), outer: offsetLine(centre, -BAY_TRAIL.outer) };
  const trailCentre = offsetLine(centre, -(BAY_TRAIL.inner + BAY_TRAIL.outer) / 2).map(([x, z]) => [r2(x), r2(z)]);
  // NPS Bay Trail 20935: from the trail's gate end to the west kerb of Yacht Rd, where the Marina
  // side's walks continue. It starts on the band's centre line so the two pieces join.
  const gateLink = [trailCentre[0], NPS_TRAIL_LINES.bayTrail.at(-1)];
  const gateLinkSides = { inner: offsetLine(resample(gateLink, 2), 1.75), outer: offsetLine(resample(gateLink, 2), -1.75) };
  // The East Crissy Trail, gate to the strip's south edge (2.5 m).
  const crissyEnd = EAST_CRISSY_TRAIL.findIndex(([x, z]) => toUV(x, z)[1] < LOT.strip.v[1]);
  let crissy = EAST_CRISSY_TRAIL.slice(0, crissyEnd < 0 ? undefined : crissyEnd);
  if (crissyEnd > 0) {
    const [ax, az] = EAST_CRISSY_TRAIL[crissyEnd - 1], [bx, bz] = EAST_CRISSY_TRAIL[crissyEnd];
    const va = toUV(ax, az)[1], vb = toUV(bx, bz)[1], t = (LOT.strip.v[1] + 0.3 - va) / (vb - va);
    crissy = [...crissy, [r2(ax + (bx - ax) * t), r2(az + (bz - az) * t)]];
  }
  const crissyBand = band(crissy, 1.25, -1.25);
  const crissySides = { inner: offsetLine(resample(crissy, 2), 1.25), outer: offsetLine(resample(crissy, 2), -1.25) };
  const deck = rectRing(STORE.deck.u, STORE.deck.v);
  const welcome = (() => {
    const [x, z] = fromUV(WELCOME.u, WELCOME.v);
    // The face looks east along +u, turned toward the street (+v) by WELCOME.face.
    const heading = BEARING.east + WELCOME.face;
    return { x: r2(x), z: r2(z), heading, length: WELCOME.length, depth: WELCOME.depth };
  })();
  return { terminusLot: oldMasonParking(fromUV), buildings, links, lot, stalls, stripes, curbLines, trail, trailSides, trailCentre, gateLink, gateLinkSides, crissy, crissyBand, crissySides, deck, welcome, drives: DRIVES };
}

// ---------------------------------------------------------------------------
// Surfaces, in the coastal surfaces.json format: [{ id, bounds, areas: [{ kind, ring }] }].
// driving-surface.mjs returns the first area that holds a point, so the paved areas come first
// and this list goes before the coastal sites.

/** The route-end drive surface without the curb data (the kerb is 5.7 m off the node). */
function routeEndDriveRing(roads) {
  const node = (roads.nodes ?? []).find((n) => n.id === ROUTE_END.node);
  const [, nv] = node ? toUV(node.x, node.z) : [0, -1805.1];
  const d = ROUTE_END.drive, kerbV = nv + 5.7;
  return rectRing([d.u - d.half, d.u + d.half], [kerbV - 0.2, kerbV + d.length]);
}

const FIELD = Object.freeze({ u: [-4930.0, -4598.0], v: [-1943.5, -1818.6] });

export function presidioSurfaces(roads) {
  const site = presidioSite(roads);
  const sites = [
    { id: 'presidio-east-beach-lot', areas: [
      { kind: 'meadow', ring: site.lot.island },
      { kind: 'pavement', ring: site.lot.strip },
      { kind: 'pavement', ring: site.lot.central },
      { kind: 'pavement', ring: site.lot.west },
      { kind: 'pavement', ring: site.trail },
      { kind: 'pavement', ring: band(site.gateLink, 1.75, -1.75) },
      { kind: 'pavement', ring: site.crissyBand },
      { kind: 'pavement', ring: site.deck },
    ] },
    { id: 'old-mason-parking', areas: [
      ...site.terminusLot.planters.map(ring=>({kind:'meadow',ring})),
      {kind:'pavement',ring:site.terminusLot.boundary},
      {kind:'pavement',ring:rectRing([westDrive.u-westDrive.half,westDrive.u+westDrive.half], [westDrive.kerbV-.3, LOT_NORTH_V])},
    ] },
    { id: 'presidio-route-end-drive', areas: [{ kind: 'pavement', ring: routeEndDriveRing(roads) }] },
    // The grass field between Mason St and the lot. Drawn as grass; it drives as grass.
    { id: 'presidio-east-beach-field', areas: [{ kind: 'meadow', ring: rectRing(FIELD.u, FIELD.v) }] },
  ];
  for (const s of sites) {
    const xs = s.areas.flatMap((a) => a.ring.map((p) => p[0])), zs = s.areas.flatMap((a) => a.ring.map((p) => p[1]));
    s.bounds = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)].map(r2);
    for (const a of s.areas) if (ringArea(a.ring) < 0) a.ring.reverse();
  }
  return sites.map(({ id, bounds, areas }) => ({ id, bounds, areas }));
}

// ---------------------------------------------------------------------------
// Physics

const CELL = 8;
const cellKey = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
function gridInsert(grid, box, item) {
  for (let cx = Math.floor(box[0] / CELL); cx <= Math.floor(box[2] / CELL); cx++)
    for (let cz = Math.floor(box[1] / CELL); cz <= Math.floor(box[3] / CELL); cz++) {
      const k = cx + ',' + cz;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(item);
    }
}

/**
 * The real curb cut at each drive. makeCurbs leaves a 16 m gap in the north curb strip of Mason
 * St at each drive (the DataSF ribbon, its margins and the junction trim). A drive is 7.8 m
 * wide. This refills the strip from each gap end to `flare` m short of the drive, with curb
 * segments made by curbs.mjs from the same street, and ramps each new slab end down to the
 * road over that `flare` (a flared driveway cut; the crosswalk across the mouth is kept).
 * routeCurbs: the guided route's curbs (makeCurbs output, after any trim).
 */
export function curbCuts(routeCurbs, roads, world, flare = 1.4) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  const nodes = new Map((roads.nodes ?? []).map((n) => [n.id, n]));
  const height = curbGround(world);
  return DRIVES.map((d) => {
    const e = byId.get(d.edge);
    if (!e) throw new Error(`presidio-frontages: drive edge ${d.edge} is missing`);
    const n = nodes.get(d.node);
    const node = n ? [n.x, n.z] : e.a === d.node ? e.points[0] : e.points.at(-1);
    const [nu, nv] = toUV(node[0], node[1]);
    const half = e.widthM / 2;
    // The slab ends of the existing route curb on the north side (outward normal toward -v).
    const ends = [];
    for (const seg of routeCurbs.segments) for (const p of [seg.a, seg.b]) {
      if (toUV(p.nx, p.nz)[1] > -0.5) continue;
      const [pu, pv] = toUV(p.x, p.z);
      if (Math.abs(pv - nv) < 9 && Math.abs(pu - nu) < 16) ends.push({ p, du: pu - nu });
    }
    const west = ends.filter((q) => q.du < -1).sort((a, b) => b.du - a.du)[0];
    const east = ends.filter((q) => q.du > 1).sort((a, b) => a.du - b.du)[0];
    if (!west || !east) return { ...d, node: [r2(node[0]), r2(node[1])], gap: null, fill: [], flares: [] };
    // New slabs on the Mason St edges either side of the node, from each gap end to the flare.
    const fill = [];
    const cutAt = half + flare;
    for (const id of BAY_TRAIL.edges) {
      const m = byId.get(id);
      if (!(m.a === d.node || m.b === d.node)) continue;
      const path = makePath(m.points.map((q) => q[0]), m.points.map((q) => q[1]));
      // The side whose normal points north (-v).
      const probe = (side) => toUV(curbSample(path, path.len / 2, side, m.widthM / 2, height).nx, curbSample(path, path.len / 2, side, m.widthM / 2, height).nz)[1];
      const side = probe(1) < 0 ? 1 : -1;
      const uAt = (s) => toUV(...(() => { const q = curbSample(path, s, side, m.widthM / 2, height); return [q.x, q.z]; })())[0] - nu;
      // Arc length where the kerb point reaches a given du (the edge runs nearly along u).
      const sAt = (du) => {
        let lo = 0, hi = path.len;
        const rising = uAt(hi) > uAt(lo);
        for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((uAt(mid) < du) === rising) lo = mid; else hi = mid; }
        return (lo + hi) / 2;
      };
      for (const [from, to] of [[west.du, -cutAt], [cutAt, east.du]]) {
        const lo = Math.max(from, Math.min(uAt(0), uAt(path.len))), hi = Math.min(to, Math.max(uAt(0), uAt(path.len)));
        if (hi - lo < 0.3) continue;
        const s0 = sAt(lo), s1 = sAt(hi), n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / CURB_STEP));
        for (let k = 0; k < n; k++) {
          const a = curbSample(path, s0 + ((s1 - s0) * k) / n, side, m.widthM / 2, height), b = curbSample(path, s0 + ((s1 - s0) * (k + 1)) / n, side, m.widthM / 2, height);
          const seg = curbSegment(a, b);
          if (seg) fill.push(seg);
        }
      }
    }
    // Each new slab end nearest the drive ramps down to the road over `flare` m, into the drive.
    const flares = [];
    for (const sign of [-1, 1]) {
      const pts = fill.flatMap((g) => [g.a, g.b]).filter((p) => Math.sign(toUV(p.x, p.z)[0] - nu) === sign);
      if (!pts.length) continue;
      const p = pts.sort((a, b) => Math.abs(toUV(a.x, a.z)[0] - nu) - Math.abs(toUV(b.x, b.z)[0] - nu))[0];
      flares.push({ a: [p.x, p.z], n: [p.nx, p.nz], width: CURB_WIDTH, dir: [-C * sign, -S * sign], length: flare, base: p.y, outerBase: p.outerY });
    }
    return {
      ...d,
      node: [r2(node[0]), r2(node[1])],
      drive: { u: r2(nu), half },
      gap: { west: { x: r2(west.p.x), z: r2(west.p.z), du: r2(west.du) }, east: { x: r2(east.p.x), z: r2(east.p.z), du: r2(east.du) }, width: r2(east.du - west.du) },
      fill,
      flares,
    };
  });
}

/**
 * Curb segments (curbs.mjs form) on one side of Mason St, between two offsets du from a node
 * along u, built on whichever of `edgeIds` covers each part. side: 'north' or 'south'.
 */
function fillSide(roads, world, edgeIds, nodeId, nu, side, from, to) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  const height = curbGround(world), out = [];
  for (const id of edgeIds) {
    const m = byId.get(id);
    if (!m || !(m.a === nodeId || m.b === nodeId)) continue;
    const path = makePath(m.points.map((q) => q[0]), m.points.map((q) => q[1]));
    const half = m.widthM / 2;
    const nv = (sd) => { const q = curbSample(path, path.len / 2, sd, half, height); return toUV(q.nx, q.nz)[1]; };
    const sd = (side === 'north') === (nv(1) < 0) ? 1 : -1;
    const uAt = (sx) => { const q = curbSample(path, sx, sd, half, height); return toUV(q.x, q.z)[0] - nu; };
    const rising = uAt(path.len) > uAt(0);
    const sAt = (du) => { let lo = 0, hi = path.len; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((uAt(mid) < du) === rising) lo = mid; else hi = mid; } return (lo + hi) / 2; };
    const lo = Math.max(Math.min(from, to), Math.min(uAt(0), uAt(path.len))), hi = Math.min(Math.max(from, to), Math.max(uAt(0), uAt(path.len)));
    if (hi - lo < 0.3) continue;
    const s0 = sAt(lo), s1 = sAt(hi), n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / CURB_STEP));
    for (let k = 0; k < n; k++) {
      const seg = curbSegment(curbSample(path, s0 + ((s1 - s0) * k) / n, sd, half, height), curbSample(path, s0 + ((s1 - s0) * (k + 1)) / n, sd, half, height));
      if (seg) out.push(seg);
    }
  }
  return out;
}

/** The flare at the fill end nearest `towardDu` (a slab end ramping into the drive). */
function flareAt(fill, nu, towardDu, flare) {
  const pts = fill.flatMap((g) => [g.a, g.b]);
  if (!pts.length) return null;
  const p = pts.sort((a, b) => Math.abs(toUV(a.x, a.z)[0] - nu - towardDu) - Math.abs(toUV(b.x, b.z)[0] - nu - towardDu))[0];
  const dir = Math.sign(towardDu - (toUV(p.x, p.z)[0] - nu));
  return { a: [p.x, p.z], n: [p.nx, p.nz], width: CURB_WIDTH, dir: [C * dir, S * dir], length: flare, base: p.y, outerBase: p.outerY };
}

/**
 * The route end at Crissy Field: the north walk refilled whole; on the south side, the walk
 * refilled up to the real drive with a flared cut into it. The route curbs end at the last slab
 * found in routeCurbs; the side-street strip is cut at the drive by curbRoads.
 */
export function routeEndCut(routeCurbs, roads, world, flare = 1.4) {
  const node = (roads.nodes ?? []).find((n) => n.id === ROUTE_END.node);
  if (!node) return null;
  const [nu, nv] = toUV(node.x, node.z);
  const ends = { north: -Infinity, south: -Infinity };
  // The route's last slab each side: the nearest slab point east of the node.
  for (const side of ['north', 'south']) {
    let best = Infinity;
    for (const seg of routeCurbs.segments) for (const p of [seg.a, seg.b]) {
      const [pu, pv] = toUV(p.x, p.z), on = side === 'north' ? pv < nv : pv > nv;
      if (on && Math.abs(pv - nv) < 9 && pu - nu > 0.5 && pu - nu < best) best = pu - nu;
    }
    ends[side] = best;
  }
  if (!Number.isFinite(ends.north) || !Number.isFinite(ends.south)) return null;
  const d = ROUTE_END.drive, du = d.u - nu;
  const north = fillSide(roads, world, ROUTE_END.edges, ROUTE_END.node, nu, 'north', ROUTE_END.fillWest, ends.north);
  const south = fillSide(roads, world, ROUTE_END.edges, ROUTE_END.node, nu, 'south', du + d.half + flare, ends.south);
  const f = flareAt(south, nu, du + d.half, flare);
  // The drive's surface south of the kerb: an aligned rectangle (drawn and registered as paved).
  const kerbV = nv + 5.7;
  return {
    id: 'route-end', node: [r2(node.x), r2(node.z)], gaps: { north: [ROUTE_END.fillWest, r2(ends.north)], south: [r2(du + d.half + flare), r2(ends.south)] },
    drive: { u: d.u, half: d.half }, fill: [...north, ...south], flares: f ? [f] : [],
    surface: rectRing([d.u - d.half, d.u + d.half], [kerbV - 0.2, kerbV + d.length]),
    stub: [fromUV(d.u, kerbV - 0.3), fromUV(d.u, kerbV + d.length)].map(([x, z]) => [r2(x), r2(z)]),
  };
}

/**
 * The site's physical layer: build once after makeCurbs.
 *  - contact(x, z): height above the road of the site's raised parts (the beach curb, the curb
 *    cut flares that ramp each slab end to the road, and the store deck), 0 elsewhere. Combine
 *    it with the route curbs wherever curbs.contact feeds a tyre.
 *  - paved(x, z), surfaceKind(x, z): 'pavement' | 'meadow' | null (outside the site).
 *  - obstacles: fixed circles {x, z, r} (sign plinth, deck edge, lot bollards); nearby(car).
 *  - parkedCars(world): a few cars in the stalls, in parked.mjs's vehicle form.
 *  - curbRoads(roads): roads for createCurbView: the lot's streets get no raised sidewalks.
 */
export function createPresidioSite({ world, roads, routeCurbs }) {
  const site = presidioSite(roads);
  const cuts = routeCurbs ? curbCuts(routeCurbs, roads, world) : [];
  const end = routeCurbs ? routeEndCut(routeCurbs, roads, world) : null;
  if (end) cuts.push(end);
  const surfaces = presidioSurfaces(roads);
  const grid = new Map();
  const items = [];
  // Beach curb: an aligned strip `width` wide on the lot side (+v) of its line, `height` high.
  for (const c of site.curbLines) {
    const item = { kind: 'strip', u: c.u, v: c.v, width: c.width, height: c.height };
    items.push(item);
    const xs = [c.a[0], c.b[0]], zs = [c.a[1], c.b[1]];
    gridInsert(grid, [Math.min(...xs) - 1, Math.min(...zs) - 1, Math.max(...xs) + 1, Math.max(...zs) + 1], item);
  }
  // Flares: from each slab end into the gap, the height falls from the curb top to 0.
  for (const cut of cuts) {
    for (const f of cut.flares ?? []) {
      const [ax, az] = f.a, [nx, nz] = f.n;
      const item = { kind: 'flare', ax, az, nx, nz, width: f.width, dx: f.dir[0], dz: f.dir[1], length: f.length, height: 0.16 };
      items.push(item);
      gridInsert(grid, [ax - 4, az - 4, ax + 4, az + 4], item);
    }
  }
  // The refilled slabs either side of each cut: the same strip shape as the route curbs.
  const curbFill = cuts.flatMap((c) => c.fill);
  for (const seg of curbFill) {
    const item = { kind: 'segment', seg };
    items.push(item);
    gridInsert(grid, [Math.min(seg.a.x, seg.b.x) - CURB_WIDTH, Math.min(seg.a.z, seg.b.z) - CURB_WIDTH, Math.max(seg.a.x, seg.b.x) + CURB_WIDTH, Math.max(seg.a.z, seg.b.z) + CURB_WIDTH], item);
  }
  for(const ring of site.terminusLot.planters) {
    const xs=ring.map(p=>p[0]), zs=ring.map(p=>p[1]);
    gridInsert(grid,[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)],{kind:'planter',ring});
  }
  // The store deck: flat top with a 0.24 m bevel at its open (north) edge.
  {
    const item = { kind: 'deck', u: STORE.deck.u, v: STORE.deck.v, height: STORE.deck.top };
    items.push(item);
    const xs = site.deck.map((p) => p[0]), zs = site.deck.map((p) => p[1]);
    gridInsert(grid, [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], item);
  }
  function itemHeight(it, x, z) {
    if(it.kind==='planter')return pointInPolygon(x,z,it.ring) ? .14 : 0;
    if (it.kind === 'strip') {
      const [u, v] = toUV(x, z), across = v - it.v;
      if (u < it.u[0] - 0.05 || u > it.u[1] + 0.05 || across < -0.12 || across > it.width + 0.12) return 0;
      return it.height * Math.max(0, Math.min(1, (across + 0.12) / 0.24, (it.width + 0.12 - across) / 0.24));
    }
    if (it.kind === 'flare') {
      const px = x - it.ax, pz = z - it.az;
      const across = px * it.nx + pz * it.nz;
      if (across < -0.1 || across > it.width + 0.1) return 0;
      const along = px * it.dx + pz * it.dz;
      if (along < -0.05 || along > it.length) return 0;
      return it.height * Math.max(0, 1 - along / it.length);
    }
    if (it.kind === 'segment') return segmentHeight(it.seg, x, z);
    if (it.kind === 'deck') {
      const [u, v] = toUV(x, z);
      if (u < it.u[0] || u > it.u[1] || v > it.v[1] || v < it.v[0] - 0.24) return 0;
      return it.height * Math.max(0, Math.min(1, (v - it.v[0] + 0.24) / 0.24));
    }
    return 0;
  }
  function contact(x, z) {
    const bin = grid.get(cellKey(x, z));
    if (!bin) return 0;
    let best = 0;
    for (const it of bin) best = Math.max(best, itemHeight(it, x, z));
    return best;
  }
  const areas = surfaces.flatMap((s) => s.areas);
  const box = surfaces.reduce((b, s) => [Math.min(b[0], s.bounds[0]), Math.min(b[1], s.bounds[1]), Math.max(b[2], s.bounds[2]), Math.max(b[3], s.bounds[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  function surfaceKind(x, z) {
    if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return null;
    for (const a of areas) if (pointInPolygon(x, z, a.ring)) return a.kind;
    return null;
  }
  const paved = (x, z) => surfaceKind(x, z) === 'pavement';
  // Fixed obstacles: the welcome sign plinth, the deck's open edge, bollards at the strip ends.
  const obstacles = [];
  {
    const w = site.welcome, ex = Math.sin(w.heading + Math.PI / 2), ez = -Math.cos(w.heading + Math.PI / 2);
    for (const t of [-1.65, -0.55, 0.55, 1.65]) obstacles.push({ id: 'welcome', x: r2(w.x + ex * t), z: r2(w.z + ez * t), r: 0.45 });
    for (let u = STORE.deck.u[0] + 0.3; u <= STORE.deck.u[1] - 0.3 + 1e-6; u += 0.6) {
      const [x, z] = fromUV(u, STORE.deck.v[0] + 0.2);
      obstacles.push({ id: 'deck', x: r2(x), z: r2(z), r: 0.32 });
    }
    for (const u of [LOT.strip.u[0] + 0.4, LOT.strip.u[1] - 0.4]) for (const v of [LOT.strip.v[0] + 1.5, LOT.strip.v[0] + 4.5, LOT.strip.v[1] - 4.5, LOT.strip.v[1] - 1.5]) {
      const [x, z] = fromUV(u, v);
      obstacles.push({ id: 'bollard', x: r2(x), z: r2(z), r: 0.14 });
    }
  }
  // The original building has a DataSF collider. Add the classroom walls built in
  // 2022 to the existing obstacle broad phase using the same corners as the roofs.
  const campusBins = new Map();
  for (const building of CRISSY_CAMPUS.filter(b => b.across)) {
    const ring = rectRing(building.u, building.v);
    for (let side = 0; side < ring.length; side++) {
      const a = ring[side], b = ring[(side + 1) % ring.length];
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.82);
      for (let i = 0; i < steps; i++) {
        const x = a[0] + (b[0] - a[0]) * i / steps, z = a[1] + (b[1] - a[1]) * i / steps;
        const key = cellKey(x, z);
        if (!campusBins.has(key)) campusBins.set(key, []);
        campusBins.get(key).push({ x, z, r: .42, person: false });
      }
    }
  }
  function nearby(car, reach = 12) {
    const out = [];
    for (const o of obstacles) if (Math.abs(o.x - car.x) < reach && Math.abs(o.z - car.z) < reach) out.push({ x: o.x, z: o.z, r: o.r, person: false });
    for (let ix = Math.floor((car.x - reach) / CELL); ix <= Math.floor((car.x + reach) / CELL); ix++) {
      for (let iz = Math.floor((car.z - reach) / CELL); iz <= Math.floor((car.z + reach) / CELL); iz++) {
        for (const o of campusBins.get(ix + ',' + iz) ?? []) {
          if (Math.abs(o.x - car.x) < reach && Math.abs(o.z - car.z) < reach) out.push(o);
        }
      }
    }
    return out;
  }
  /** Parked cars for createParked's list: same record shape, deterministic. */
  function pickCars(rows, w, count, focusU) {
    const chosen = [];
    // Busiest near the two drives and the NPS lot point; every k-th stall from a fixed seed.
    const scored = rows.map((s, i) => ({ s, k: ((Math.imul(i + 17, 2654435761) >>> 0) % 997) / 997 + Math.min(Math.abs(s.u-focusU), 120) / 200 }));
    scored.sort((a, b) => a.k - b.k);
    for (const { s } of scored) {
      if (chosen.length >= count) break;
      if (chosen.some((c) => Math.abs(c.s.u - s.u) < LOT.pitch * 1.5 && c.s.row === s.row)) continue;
      const seed = Math.imul(chosen.length + 3, 2246822519) >>> 0;
      const model = parkedPick(streetVehicles, seed, seed >>> 9);
      // Half the cars nose in, half back in.
      const heading = (seed >>> 7) % 2 ? s.heading : s.heading + Math.PI;
      const y = w ? meshGroundHeight(w, s.x, s.z) : 0;
      const state = makeCar(s.x, s.z, heading, y);
      const v = { id: `parked:presidio-lot:${s.id}`, model, mass: model.mass, home: state, state, seed: seed ^ 0x5bd1e995, awake: false };
      if (w) {
        const blocked = vehicleCircles(v).some((c) => circleBlockedBand(w, c.x, c.z, c.r + 0.12, y + 0.3, y + 1.5)
          || propsNear(w, c.x, c.z, c.r + 0.6).some((o) => Math.hypot(o.x - c.x, o.z - c.z) < c.r + o.r + 0.1));
        if (blocked) continue;
      }
      chosen.push({ s, v });
    }
    return chosen.map((c) => c.v);
  }
  const parkedCars = (w=world,count=14) => pickCars(site.stalls,w,count,-4772.8);
  const terminusParkedCars = (w=world,count=24) => pickCars(site.terminusLot.stalls,w,count,-5472);
  return {
    site, cuts, curbFill, surfaces, contact, surfaceKind, paved, obstacles, nearby, parkedCars, terminusParkedCars,
    replacedBuildings: REPLACED_BUILDINGS,
    curbRoads: (r = roads) => curbRoads(r),
    info: () => ({ stalls: site.stalls.length, obstacles: obstacles.length, cuts: cuts.map((c) => ({ id: c.id, gap: c.gap?.width ?? c.gaps, fill: c.fill.length, flares: c.flares.length })) }),
  };
}

/** roads.json for the curb layer only: the lot's streets become kind 'alley' (no sidewalk strip). */
export function curbRoads(roads) {
  const lot = new Set(LOT_EDGES);
  const edges = roads.edges.map((e) => (lot.has(e.id) ? { ...e, kind: 'alley' } : e));
  // The route-end drive has no DataSF edge: a stub (kind 'alley', so it gets no strip itself)
  // whose pavement cuts the Mason St side strip where the real drive is. Curb layer only.
  const node = (roads.nodes ?? []).find((n) => n.id === ROUTE_END.node);
  if (node) {
    const [, nv] = toUV(node.x, node.z), d = ROUTE_END.drive, kerbV = nv + 5.7;
    const points = [fromUV(d.u, kerbV - 0.3), fromUV(d.u, kerbV + d.length)].map(([x, z]) => [r2(x), r2(z)]);
    const westPoints = [fromUV(westDrive.u, westDrive.kerbV - 0.3), fromUV(westDrive.u, LOT_NORTH_V + 3)].map(([x,z]) => [r2(x),r2(z)]);
    edges.push({ id: 'presidio-frontages:old-mason-west-drive', a:'presidio-frontages:west-drive-a', b:'presidio-frontages:west-drive-b', kind:'alley', lanes:2, oneway:false, widthM:2 * westDrive.half, name:'Old Mason lot west drive', points:westPoints });
    edges.push({ id: 'presidio-frontages:route-end-drive', a: 'presidio-frontages:route-end-a', b: 'presidio-frontages:route-end-b', kind: 'alley', lanes: 2, oneway: false, widthM: 2 * d.half, name: 'Crissy Field lot drive', points });
  }
  return { ...roads, edges };
}

/**
 * Street detail without the city-street paint inside the lot: the lot's junction records (patch,
 * crosswalks, stop bars) go, and so do their stop signs and street-name posts. Inputs are not
 * changed. Chain it in world.mjs prepareStreetDetail.
 */
export function correctEastBeachStreetDetail({ markings, furniture, signs } = {}) {
  const lot = new Set(LOT_JUNCTIONS);
  const out = { markings, furniture, signs };
  // The junction patch, crosswalks and stop bars go with the record: the lot is one surface.
  if (markings?.junctions) out.markings = { ...markings, junctions: markings.junctions.filter((j) => !lot.has(j.id)) };
  if (furniture?.stopSigns) out.furniture = { ...furniture, stopSigns: furniture.stopSigns.filter((s) => !lot.has(s.node)) };
  if (signs?.corners) out.signs = { ...signs, corners: signs.corners.filter((c) => !lot.has(c.node)) };
  return out;
}
