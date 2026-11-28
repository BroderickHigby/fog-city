// Mason St west of the Presidio Marina Gate: one sourced correction of the DataSF street
// centrelines, shared by the road graph, the drawn pavement (pavement.js) and the drive.
//
// The defect. DataSF "Streets - Active and Retired" (3psu-pn9h, active rows) draws Mason St
// edges c19523000 and c19524000 up to 18.1 m south of the street, through the solid
// warehouse footprint 201006.0000173 (DataSF Building Footprints ynuv-fyni, LiDAR). The
// footprint is right: it matches the roofs in the USDA NAIP orthophoto served by USGS. The
// one-way Lundeen St link c19781000 starts at the same misplaced junction and crosses the same
// warehouse diagonally. West of node n51533000 the DataSF Mason St line is within 2 m of the
// street, through to Crissy Field (n51523000).
//
// The source. National Park Service "NPS Roads 08/2024", as republished in the USGS National
// Map Transportation service (layer 32, Local Roads), feature 37569732. A work of the US
// federal government: public domain (17 U.S.C. 105). Checked against the NAIP orthophoto
// (USGSNAIPImagery, 0.6 m): the line runs on the painted centre line, an 11.4 m ribbon on it
// covers both travel lanes, and its south kerb is 4.2 m from the warehouse wall.
//
// What changes, and nothing else:
//  - c19523000 and c19524000 follow the NPS line. Their end nodes keep their ids. The gate
//    (n27027000) and n51533000 keep their DataSF positions (1.3 m and 0.1 m from the NPS line).
//  - n51532000 moves 18.1 m north, onto the corrected line (the nearest point to its old place).
//  - c19781000 is withheld from the drivable graph. No public-domain source shows a drivable
//    link from Mason St to Lundeen St at the warehouse: the NPS Lundeen St ends in the lot
//    south of the warehouse (x -4901), the Census TIGER line runs through a planting strip, and
//    NAIP shows kerb and shrubs there. The rest of Lundeen St (c19782000) is unchanged.
//  - The warehouse is not moved. No road is invented.
import { toLocal } from '../../src/geo/project.ts';

export const MASON_SOURCE = Object.freeze({
  dataset: 'NPS Roads 08/2024 (National Park Service)',
  via: 'USGS The National Map, Transportation, layer 32 Local Roads',
  service: 'https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/32',
  objectId: 37569732,
  featureId: '{1B9394C0-C33B-4C5C-9DF8-F098600E54E7}',
  permanentId: '55dd9c0f-671f-4a0b-a52a-8c430076b675',
  check: 'USDA NAIP orthophoto, USGS USGSNAIPImagery ImageServer (0.6 m natural colour)',
  licence: 'US federal government work, public domain (17 U.S.C. 105)',
  fetched: '2026-11-26',
});

/** The NPS Mason St vertices east of East Beach Rd, lon/lat (WGS84) as the service returns them. */
const NPS_MASON = Object.freeze([
  [-122.44847382668443, 37.80497933990368],
  [-122.44875617795805, 37.804934485867214],
  [-122.44917931050799, 37.80487076705459],
  [-122.44960252929623, 37.804810384778676],
]);

/** The DataSF records this correction replaces, exactly as roads.json has them. */
export const DATASF_BEFORE = Object.freeze({
  c19523000: { a: 'n51533000', b: 'n51532000', points: [[-4971.32, -1025.57], [-4957.51, -1027.75], [-4854.87, -1027.69]] },
  c19524000: { a: 'n51532000', b: 'n27027000', points: [[-4854.87, -1027.69], [-4810.8, -1053.74]] },
  c19781000: { a: 'n51532000', b: 'n51536000', points: [[-4854.87, -1027.69], [-4986.95, -966.28], [-5030.96, -959.65]] },
});
const NODES_BEFORE = Object.freeze({
  n27027000: [-4810.8, -1053.74],
  n51532000: [-4854.87, -1027.69],
  n51533000: [-4971.32, -1025.57],
});

/** The ride's new last stop: Mason St at Crissy Field, where DataSF renames it Old Mason St. */
export const CRISSY_STOP = Object.freeze(['n51523000', 'Crissy Field']);
/** The edges from the Marina Gate to Crissy Field, gate first; each was checked against the NPS line. */
export const CRISSY_LEG = Object.freeze(['c19524000', 'c19523000', 'c19522000', 'c19521000', 'c19520000', 'c19519000', 'c19583000']);
/** The DataSF link withheld from the drivable graph (see the header). */
export const WITHHELD_EDGES = Object.freeze(['c19781000']);

const cm = (v) => Math.round(v * 100) / 100;
const local = ([lon, lat]) => { const p = toLocal(lat, lon); return [cm(p.x), cm(p.z)]; };

function nearestOnLine(line, x, z) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const p = [ax + t * dx, az + t * dz], d = Math.hypot(p[0] - x, p[1] - z);
    if (!best || d < best.d) best = { d, i, p };
  }
  return best;
}

/**
 * The corrected Mason St from the Marina Gate to n51533000 (gate first), its split at the
 * moved junction, and both edges' new points in their DataSF direction.
 */
export function masonCorrection() {
  const nps = NPS_MASON.map(local);
  const line = [NODES_BEFORE.n27027000, ...nps, NODES_BEFORE.n51533000];
  const j = nearestOnLine(line, ...NODES_BEFORE.n51532000);
  const junction = [cm(j.p[0]), cm(j.p[1])];
  const east = [...line.slice(0, j.i), junction];        // gate .. junction
  const west = [junction, ...line.slice(j.i)];           // junction .. n51533000
  return {
    line,
    junction,
    nodes: { n51532000: junction },
    // DataSF directions: c19524000 runs n51532000 -> n27027000, c19523000 n51533000 -> n51532000.
    points: { c19524000: east.slice().reverse(), c19523000: west.slice().reverse() },
  };
}

const same = (p, q) => p.length === q.length && p.every((v, i) => Math.abs(v[0] - q[i][0]) <= 0.01 && Math.abs(v[1] - q[i][1]) <= 0.01);

/**
 * roads.json with the correction applied: a new object; the input is not changed. A world
 * without these records is returned as it is. A record that differs from DATASF_BEFORE throws,
 * so a refreshed street file fails loudly instead of being corrected twice.
 */
export function correctPresidioRoads(roads) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  const ids = Object.keys(DATASF_BEFORE);
  if (!ids.some((id) => byId.has(id))) return roads;
  for (const id of ids) {
    const e = byId.get(id), want = DATASF_BEFORE[id];
    if (!e || e.a !== want.a || e.b !== want.b || !same(e.points, want.points)) {
      throw new Error(`presidio: ${id} in roads.json is not the record this correction was checked against`);
    }
  }
  const fix = masonCorrection();
  const edges = [];
  for (const e of roads.edges) {
    if (WITHHELD_EDGES.includes(e.id)) continue;
    edges.push(fix.points[e.id] ? { ...e, points: fix.points[e.id].map((p) => [...p]) } : e);
  }
  const nodes = roads.nodes?.map((n) => (fix.nodes[n.id] ? { ...n, x: fix.nodes[n.id][0], z: fix.nodes[n.id][1] } : n));
  return { ...roads, edges, ...(nodes ? { nodes } : {}) };
}

/**
 * Append the Crissy Field leg to a route itinerary (route.mjs buildItinerary output) built on
 * corrected roads. Equivalent to adding CRISSY_STOP to route.mjs stops; kept for callers that
 * cannot change the stop list.
 */
export function extendItinerary(itinerary, roads) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  const edges = [...itinerary.edges];
  const last = itinerary.districts.at(-1);
  if (last?.name !== 'Presidio · Marina Gate') throw new Error('presidio: the itinerary does not end at the Marina Gate');
  let at = 'n27027000';
  // The running length exactly as route.mjs sums it, so district metres match the stop list.
  let length = last.s;
  for (const id of CRISSY_LEG) {
    const e = byId.get(id);
    if (!e) throw new Error(`presidio: ${id} is missing from roads`);
    const reverse = e.b === at;
    if (!reverse && e.a !== at) throw new Error(`presidio: ${id} does not continue from ${at}`);
    const points = reverse ? e.points.slice().reverse() : e.points;
    edges.push({ id: e.id, name: e.name, points, width: e.widthM, lanes: e.lanes, oneway: e.oneway });
    for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    at = reverse ? e.a : e.b;
  }
  if (at !== CRISSY_STOP[0]) throw new Error(`presidio: the leg ends at ${at}, not ${CRISSY_STOP[0]}`);
  return { ...itinerary, edges, districts: [...itinerary.districts, { s: length, name: CRISSY_STOP[1] }] };
}
