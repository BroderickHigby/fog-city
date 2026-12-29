// Bike-share stations (models/bike-share/) on the sidewalk: a pure, deterministic function of the
// sidewalk strips and the station list (models/bike-share/stations.json).
//
// Strips are the curbs.mjs records the street furniture plan reads ({a, b, width, edge, side?},
// a and b with x, z, nx, nz, s, y, outerY). Each station snaps to the nearest strip within snapM.
// The plate (depthM deep) lies on the stone kerbGapM in from the kerb face, its long axis along
// the kerb. The dock posts stand at the back and the bikes' rear wheels point at the roadway, as
// real stations stand: station +Z (street side) faces -normal, so yaw = yawFacing(nx, nz).
// Run ends are the gaps the curb builder cut (crosswalk mouths, junction patches, driveways), so
// the whole footprint stays endClearM inside one run; a run too short for it skips the station.
// Strips narrower than minWidthM are skipped, and so are medians: a run whose back edge meets
// another strip's back edge within medianM, facing it (the Embarcadero streetcar median). Two stations never overlap on one run (the lower id
// keeps its spot). A sloped kerb tilts the station about its short axis (`tilt`, radians).
import { sidewalkRuns, runPoint, yawFacing, FURNITURE_RULES } from './street-furniture-plan.mjs';

export const BIKE_SHARE_RULES = Object.freeze({
  snapM: 22,
  depthM: 2.1,
  kerbGapM: 0.12,
  endClearM: 2,
  minWidthM: 2.3,
  gapM: 1.5,
  medianM: 16,
});

/** The longest piece of curb (a sidewalk strip) is a little shorter than this. */
const PIECE_M = 4.5;

/** Station GLB per size (file stem; add .glb or _lod1.glb) and plate length (bike-share.json lengthM). */
export const STATION_FILES = Object.freeze({ 8: 'bike-station-08', 12: 'bike-station-12', 19: 'bike-station-19' });
export const STATION_LENGTH_M = Object.freeze({ 8: 7.52, 12: 10.72, 19: 16.32 });

/** The station file for a dock count: up to 10 docks the 8, up to 15 the 12, more the 19. */
export const stationSize = (docks) => (docks <= 10 ? 8 : docks <= 15 ? 12 : 19);

/**
 * Points along the curb that a planned row stands by, a meter apart. The plan knows whether the row has room when the squares of all of
 * them are drawn: the row needs endClearM of curb past its docks, a piece of curb belongs to the square that its middle lies in, and on a
 * sidewalk that is laid again the pieces begin elsewhere. So this goes on for one piece more.
 */
export function curbOf({ x, z, yaw, len }, rules = BIKE_SHARE_RULES) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw), front = rules.kerbGapM + rules.depthM / 2, end = len / 2 + rules.endClearM + PIECE_M, steps = Math.ceil(2 * end);
  return Array.from({ length: steps + 1 }, (_, n) => {
    const along = 2 * end * n / steps - end;
    return { x: x + sin * front + cos * along, z: z + cos * front - sin * along };
  });
}

export function planBikeStations(segments, stations, { rules = BIKE_SHARE_RULES, lengths = STATION_LENGTH_M, near = null } = {}) {
  const runs = sidewalkRuns(segments, FURNITURE_RULES).filter((run) => run.width >= rules.minWidthM);
  const placed = [], skipped = { noKerb: 0, shortRun: 0, overlap: 0, median: 0 };
  const backOf = (seg) => ({ x: (seg.a.x + seg.b.x) / 2 + seg.a.nx * seg.width, z: (seg.a.z + seg.b.z) / 2 + seg.a.nz * seg.width, nx: seg.a.nx, nz: seg.a.nz });
  const backs = segments.map((seg) => ({ seg, ...backOf(seg) }));
  const medians = new Map();
  const isMedian = (run) => {
    if (!medians.has(run)) medians.set(run, run.parts.some(({ seg }) => {
      const p = backOf(seg);
      return backs.some((o) => o.seg.edge !== seg.edge || o.seg.side !== seg.side ? o.nx * p.nx + o.nz * p.nz < -0.5
        && (o.x - p.x) * p.nx + (o.z - p.z) * p.nz > -0.5 && (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < rules.medianM ** 2 : false);
    }));
    return medians.get(run);
  };
  const list = [...stations].sort((p, q) => (String(p.id) < String(q.id) ? -1 : String(p.id) > String(q.id) ? 1 : 0));
  for (const st of list) {
    if (near && !near(st)) continue;
    const size = stationSize(st.capacity ?? st.size ?? 12), len = lengths[size];
    let best = null;
    for (const run of runs) for (const part of run.parts) {
      const { a, b } = part.seg, ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
      if (!l2) continue;
      const t = Math.min(1, Math.max(0, ((st.x - a.x) * ex + (st.z - a.z) * ez) / l2));
      const d2 = (st.x - a.x - ex * t) ** 2 + (st.z - a.z - ez * t) ** 2;
      if (!best || d2 < best.d2) best = { run, d2, s: a.s + (b.s - a.s) * t };
    }
    if (!best || best.d2 > rules.snapM ** 2) { skipped.noKerb++; continue; }
    if (isMedian(best.run)) { skipped.median++; continue; }
    const { run } = best, lo = run.s0 + rules.endClearM + len / 2, hi = run.s1 - rules.endClearM - len / 2;
    if (lo > hi) { skipped.shortRun++; continue; }
    const s = Math.min(hi, Math.max(lo, best.s));
    if (placed.some((o) => o.run === run && Math.abs(o.s - s) < (o.len + len) / 2 + rules.gapM)) { skipped.overlap++; continue; }
    const across = rules.kerbGapM + rules.depthM / 2;
    const p = runPoint(run, s, across), e0 = runPoint(run, s - len / 2, across), e1 = runPoint(run, s + len / 2, across);
    const yaw = yawFacing(p.nx, p.nz);
    // Local +X in the world is (cos yaw, -sin yaw); tilt raises the +X end when the kerb climbs that way.
    const sign = Math.sign((e1.x - e0.x) * Math.cos(yaw) - (e1.z - e0.z) * Math.sin(yaw)) || 1;
    const tilt = sign * Math.atan2(e1.y - e0.y, len);
    placed.push({ id: String(st.id), file: STATION_FILES[size], size, len, x: p.x, y: (e0.y + e1.y) / 2, z: p.z, yaw, tilt, run, s, edge: run.edge });
  }
  return { stations: placed.map(({ run, ...rest }) => rest), skipped };
}
