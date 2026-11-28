// Where the street furniture kit stands. Pure data and maths (no three.js), so a node spec can
// check it. Coordinates: metres, origin at the Ferry Building clock tower, +x east, +y up,
// +z south. Headings are compass bearings (radians clockwise from north); every kit model faces
// -z, so the renderer sets rotation.y = -heading.
import { CURB_HEIGHT } from '../curbs.mjs';

/** Hand-placed sites. `ground: 'grass'` stands on the drawn ground + 0.05 (as the run club does). */
export const SITES = [
  // Marina Green, Scott Street: the bench the run club meets at ("usually there's a bench there").
  // It replaces the box bench in marina-trail/run-club.js and faces the warm-up circle (east).
  { kind: 'bench-promenade', x: -4263, z: -1183, heading: Math.PI / 2, ground: 'grass', id: 'run-club-bench' },
  { kind: 'litter-bin', x: -4263.3, z: -1185.6, heading: 1.1, ground: 'grass', id: 'run-club-bin' },
  // Marina Blvd at Fillmore, south-west corner by the signal: a controller cabinet and a bin
  // on the wide corner sidewalk (it was empty).
  { kind: 'signal-cabinet', x: -3863.3, z: -1194.3, heading: -1.87, id: 'fillmore-corner-cabinet' },
  { kind: 'litter-bin', x: -3865.6, z: -1194.8, heading: 0.4, id: 'fillmore-corner-bin' },
];

/** Route stretches (x0, z0, x1, z1) where the pattern below fills the guided route's sidewalk
 *  strips. Start small and widen as each stretch is checked in the game: Marina Boulevard by the
 *  Green for now. */
export const ROUTE_ZONES = [[-4420, -1290, -3700, -1110]];

/** Sites taken from another module's plan: south-waterfront benches (plan.benches use the same
 *  compass heading as these models, front toward the bay). */
export const benchSites = (benches = []) => benches.map((b) => ({ kind: 'bench-promenade', x: b.x, z: b.z, y: b.y, heading: b.heading, id: 'south:' + b.id }));

/** The repeating pattern along the guided route's sidewalk strips: one slot every SPACING m per
 *  side, cycling through this list. null leaves the slot empty. */
export const SPACING = 23;
export const PATTERN = [
  'litter-bin', null, 'bench-city', 'bike-rack-u', null, 'planter-concrete', 'news-rack-row', null,
  'litter-bin', 'bike-rack-ring', 'bench-promenade', 'news-rack', 'utility-cabinet', 'litter-bin', null,
  'signal-cabinet', 'bench-city', null, 'bus-shelter', null,
];
/** Kinds that ship a second look (<kind>_b.glb + <kind>_b_lod1.glb): other wear, no spray tag. */
export const VARIANTS = { 'bench-promenade': ['', '_b'], 'bench-city': ['', '_b'], 'signal-cabinet': ['', '_b'], 'utility-cabinet': ['', '_b'] };
/** Props that may turn without looking wrong: 'half' = a half turn, 'any' = any angle (round). */
export const TURN = { 'bike-rack-u': 'half', 'bike-rack-ring': 'half', 'litter-bin': 'any', 'planter-concrete': 'any' };
/** A stable 0..1 number per site (from its position), for variant, shade, colour and turn. */
export const seedOf = (p) => { const h = Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453; return h - Math.floor(h); };
/** The model file name (without .glb) for a site of `kind`. */
export const modelFor = (kind, seed) => { const v = VARIANTS[kind]; return kind + (v ? v[Math.floor(seed * 977) % v.length] : ''); };
/** Footprint depth (m, across the strip) and the clearance the walkway keeps. */
export const DEPTH = {
  'litter-bin': 0.68, 'bench-city': 0.84, 'bench-promenade': 0.9, 'bike-rack-u': 0.16, 'bike-rack-ring': 0.2,
  'planter-concrete': 1.22, 'news-rack': 0.46, 'news-rack-row': 0.47, 'utility-cabinet': 0.5, 'signal-cabinet': 0.94, 'bus-shelter': 1.9,
};
const WALK_CLEAR = 1.2;     // keep this much of the strip free for walkers
const BACK_GAP = 0.12;      // gap between a prop and the back edge of the strip
const FOOT_GAP = 0.5;       // paving left in front of a bench that looks off the back of the walk

/** Junction rules. The curb builder cuts the strips at crosswalk mouths, junction patches and side
 *  streets, so a run of strips that touch end to end is one block face and its two ends are corners. */
export const END_CLEAR = 6;   // m kept clear from each run end: crosswalk landing, curb ramp, corner
export const MIN_RUN = 18;    // a shorter run is a junction stub or an island: nothing stands on it
/** Half length along the strip (m). The whole footprint keeps END_CLEAR, not only its centre. */
export const HALF_LEN = {
  'litter-bin': 0.35, 'bench-city': 0.95, 'bench-promenade': 1.25, 'bike-rack-u': 0.45, 'bike-rack-ring': 0.25,
  'planter-concrete': 0.61, 'news-rack': 0.25, 'news-rack-row': 1.0, 'utility-cabinet': 0.56, 'signal-cabinet': 0.5, 'bus-shelter': 2.2,
};
/** Benches from the pattern stand only on a walk at least this wide, at its back edge, with their
 *  back to the road (the rule of street-furniture-plan.mjs: benchMinWidthM, "back to the road"). */
export const BENCH_MIN_WIDTH = 4;
/** Kinds that waterfront/street-furniture-layer.js (x-furniture-layer.patch) also plans. When that
 *  layer is adopted it places them on every sidewalk and draws these same GLBs (furniture.json);
 *  this kit then leaves them out of its route pattern: createStreetFurniture(..., { leave: LAYER_KINDS }). */
export const LAYER_KINDS = ['litter-bin', 'bench-city', 'bench-promenade', 'news-rack', 'bike-rack-u'];

/** Crossing landings. A marked crosswalk meets the walk at a curb ramp where people wait. The strip
 *  is not always cut there (a band set back from the corner, a mid-block crossing), so the landings
 *  are kept clear on their own: every footprint keeps CROSS_CLEAR from the edge of the band. */
export const CROSS_CLEAR = 3;
/** Landing circles {x, z, r}, one at each end of every marked band, from decoded street-markings
 *  junctions (decodeJunction in src/render/street-markings.ts). The band runs from leg t = from to
 *  t = to; the landing is 1 m outside the carriageway half width. */
export function crossingLandings(junctions = []) {
  const out = [];
  for (const j of junctions ?? []) {
    for (const l of j?.legs ?? []) {
      if (!l.style || !(l.to > l.from)) continue;
      const t = (l.from + l.to) / 2, r = (l.to - l.from) / 2 + CROSS_CLEAR;
      for (const side of [-1, 1]) {
        const d = side * (l.half + 1);
        out.push({ x: j.x + l.ox + l.ux * t - l.uz * d, z: j.z + l.oz + l.uz * t + l.ux * d, r });
      }
    }
  }
  return out;
}
/** True when a footprint of `kind` centred at (x, z) reaches into a landing circle. */
export const onLanding = (crossings, kind, x, z) => (crossings ?? []).some((c) => Math.hypot(x - c.x, z - c.z) < c.r + (HALF_LEN[kind] ?? 0.5));

/** Strips joined into runs: consecutive strips of one street side that touch end to end. */
export function curbRuns(segments) {
  const runs = [];
  let cur = null, at = 0;
  for (const seg of segments ?? []) {
    const prev = cur?.segs[cur.segs.length - 1];
    const joined = prev && prev.edge === seg.edge && Math.hypot(seg.a.x - prev.b.x, seg.a.z - prev.b.z) < 0.5
      && prev.b.nx * seg.a.nx + prev.b.nz * seg.a.nz > 0.5;
    if (!joined) runs.push(cur = { segs: [], start: at, len: 0 });
    cur.segs.push(seg);
    cur.len += seg.len;
    at += seg.len;
  }
  return runs;
}

/** Deterministic placements along curb segments ({a, b, len, width, edge} from curbs.mjs). Slots fall
 *  on whole multiples of SPACING of running length, so a re-stream gives the same layout.
 *  - Nothing stands on a run shorter than MIN_RUN, and every footprint keeps END_CLEAR from both run
 *    ends: a slot that falls too near an end slides inward along its run.
 *  - A kind that finds no room (a junction stub, a short run, a narrow strip) moves to the next empty
 *    pattern slot inside the zones, so the stretch keeps its mix.
 *  - No footprint reaches into a crossing landing (`crossings`, from crossingLandings()); such a slot
 *    is treated like a slot with no room.
 *  - `leave` lists kinds another layer places; their slots stay empty. */
export function placementsFromCurbs(segments, { spacing = SPACING, pattern = PATTERN, zones = null, leave = [], crossings = [] } = {}) {
  const out = [], carry = [];
  const inZone = (x, z) => !zones || zones.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  // The place, height and heading of a footprint `at` metres along `run`.
  const placeOn = (run, at, bench, depth) => {
    let j = 0, t0 = 0;
    while (j < run.segs.length - 1 && t0 + run.segs[j].len < at) t0 += run.segs[j++].len;
    const { a, b, len, width } = run.segs[j];
    const t = Math.min(1, Math.max(0, (at - t0) / len));
    const nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t;
    const across = width - (bench ? FOOT_GAP : BACK_GAP) - depth / 2;
    const x = a.x + (b.x - a.x) * t + nx * across, z = a.z + (b.z - a.z) * t + nz * across;
    const u = across / width;
    const y = (a.y + (a.outerY - a.y) * u) * (1 - t) + (b.y + (b.outerY - b.y) * u) * t + CURB_HEIGHT;
    // A bench turns its back to the road and looks off the back of the walk (+n); every other
    // prop looks back across the strip toward the road (-n).
    const heading = bench ? Math.atan2(nx, -nz) : Math.atan2(-nx, nz);
    return { x, z, y, heading };
  };
  let slot = 0;
  for (const run of curbRuns(segments)) {
    while ((slot + 1) * spacing <= run.start + run.len) {
      slot++;
      const d = slot * spacing - run.start;
      const own = pattern[slot % pattern.length];
      const wanted = own && !leave.includes(own) ? own : null;
      // where the slot falls on its run (before any slide), to test the zone
      let k = 0, s0 = 0;
      while (k < run.segs.length - 1 && s0 + run.segs[k].len < d) s0 += run.segs[k++].len;
      const raw = run.segs[k], rt = Math.min(1, (d - s0) / raw.len);
      if (!inZone(raw.a.x + (raw.b.x - raw.a.x) * rt, raw.a.z + (raw.b.z - raw.a.z) * rt)) continue;
      const fits = (kind) => {
        const need = END_CLEAR + (HALF_LEN[kind] ?? 0.5);
        if (run.len < MIN_RUN || run.len < 2 * need) return null;
        const bench = kind.startsWith('bench-'), depth = DEPTH[kind] ?? 0.6, width = raw.width;
        if (bench ? width < BENCH_MIN_WIDTH : width - depth - BACK_GAP < WALK_CLEAR * (kind === 'bus-shelter' ? 0.25 : 1)) return null;
        const spot = placeOn(run, Math.min(Math.max(d, need), run.len - need), bench, depth);
        return onLanding(crossings, kind, spot.x, spot.z) ? null : spot;
      };
      let kind = wanted, spot = kind ? fits(kind) : null;
      if (kind && !spot) { carry.push(kind); kind = null; }
      if (!kind) {
        const i = carry.findIndex((c) => fits(c));
        if (i < 0 || (own && wanted)) continue;
        [kind] = carry.splice(i, 1);
        spot = fits(kind);
      }
      out.push({ kind, x: spot.x, z: spot.z, y: spot.y, heading: spot.heading, id: `route:${slot}` });
    }
  }
  return out;
}
