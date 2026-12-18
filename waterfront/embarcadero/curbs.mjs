// Route curbs at the two corrected junctions. makeCurbs (../curbs.mjs) draws a 2.35 m stone
// strip on both sides of every route edge, stops 8 m short of each edge end, and leaves a gap
// where another street's ribbon lies beside it. At these junctions that gives two faults:
//  - the median side: no street lies beside it, so the strip would run on through the junction
//    box, across both crosswalks and every left-turn path. Each route strip whose stone lies
//    inside a corrected junction patch (street-detail.mjs REPLACED_JUNCTIONS) is dropped.
//  - the kerb side: the corrected edges meet in the middle of the box, so the 8 m stops leave a
//    16 m gap in the east kerb where no street meets it (the waterfront promenade runs on). With
//    `world` given, the east kerb is filled across that gap with makeCurbs' own strips.
// The same filtered records drive the drawn stone and the tyre contact.
import { pointInPolygon } from '../../src/sim/world.ts';
import { makePath } from '../../src/sim/roads.ts';
import { CURB_STEP, binHeight, curbCellKey, curbGround, curbSample, curbSegment, insertCurbCell } from '../curbs.mjs';
import { embarcaderoCorrection } from './junctions.mjs';
import { REPLACED_JUNCTIONS, MEDIAN_JOG_DETAIL } from './street-detail.mjs';

/** makeCurbs: strips stop this far short of each edge end. */
const END_M = 8;

/** The corrected junction patches as world polygons [[x, z], ...], with their bounds. */
export function junctionPatches(records = [...Object.values(REPLACED_JUNCTIONS), ...Object.values(MEDIAN_JOG_DETAIL.junctions)]) {
  return records.map((j) => {
    const ring = [];
    for (let i = 0; i < j.ring.length; i += 2) ring.push([j.x + j.ring[i], j.z + j.ring[i + 1]]);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    return { id: j.id, ring, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
  });
}

export const inPatch = (patches, x, z) => patches.some((p) => x >= p.box[0] && x <= p.box[2] && z >= p.box[1] && z <= p.box[3] && pointInPolygon(x, z, p.ring));

/** Sample points on a strip's stone, kept 0.25 m inside its faces and ends. */
function stonePoints(seg) {
  const out = [];
  for (const f of [0.1, 0.5, 0.9]) {
    const x = seg.a.x + (seg.b.x - seg.a.x) * f, z = seg.a.z + (seg.b.z - seg.a.z) * f;
    const nx = seg.a.nx + (seg.b.nx - seg.a.nx) * f, nz = seg.a.nz + (seg.b.nz - seg.a.nz) * f;
    for (const w of [0.25, seg.width / 2, seg.width - 0.25]) out.push([x + nx * w, z + nz * w]);
  }
  return out;
}

/**
 * The east-kerb strips across the 16 m makeCurbs leaves around each corrected northbound
 * meeting point: makeCurbs' own sampling (curbSample, curbSegment) on the two edges joined.
 */
export function kerbFill(roads, world) {
  const height = curbGround(world), out = [];
  for (const j of Object.values(embarcaderoCorrection().junctions)) {
    const into = roads.edges.find((e) => e.id === j.nb.into), next = roads.edges.find((e) => e.id === j.nb.out);
    if (!into || !next) continue;
    const pts = [...into.points, ...next.points.slice(1)], path = makePath(pts.map((p) => p[0]), pts.map((p) => p[1]));
    const meet = makePath(into.points.map((p) => p[0]), into.points.map((p) => p[1])).len;
    const s0 = meet - END_M, s1 = meet + END_M, n = Math.ceil((s1 - s0) / CURB_STEP);
    for (let k = 0; k < n; k++) {
      const a = curbSample(path, s0 + ((s1 - s0) * k) / n, 1, into.widthM / 2, height), b = curbSample(path, s0 + ((s1 - s0) * (k + 1)) / n, 1, into.widthM / 2, height);
      const seg = curbSegment(a, b);
      if (seg) out.push(Object.assign(seg, { seam: k % 6 === 0, embarcadero: j.nb.into }));
    }
  }
  return out;
}

/**
 * makeCurbs output corrected at the two junctions: the same {segments, contact} contract, a
 * new contact grid, the input untouched. Strips elsewhere are the same objects in the same
 * order. Pass `{roads, world}` (the corrected roads and the sim world) to fill the east kerb.
 */
export function trimJunctionCurbs(routeCurbs, { roads = null, world = null, patches = junctionPatches() } = {}) {
  const segments = [], grid = new Map();
  let removed = 0;
  const fill = roads && world ? kerbFill(roads, world) : [];
  for (const seg of [...routeCurbs.segments, ...fill]) {
    if (stonePoints(seg).some(([x, z]) => inPatch(patches, x, z))) { if (!seg.embarcadero) removed++; continue; }
    segments.push(seg);
    const { a, b } = seg;
    const reach=seg.width+.12;
    insertCurbCell(grid, [Math.min(a.x, b.x) - reach, Math.min(a.z, b.z) - reach, Math.max(a.x, b.x) + reach, Math.max(a.z, b.z) + reach], seg);
  }
  return { ...routeCurbs, segments, contact: (x, z) => binHeight(grid.get(curbCellKey(x, z)), x, z), embarcadero: { removed, filled: segments.filter((s) => s.embarcadero).length } };
}
