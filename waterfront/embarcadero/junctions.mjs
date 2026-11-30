// The Embarcadero at Washington St and Broadway: one sourced correction of the DataSF street
// centrelines, shared by the road graph, the route, the junction paint (paint.mjs), the curbs
// (curbs.mjs) and the lane stripes (markings.js).
//
// The defect. DataSF "Streets - Active and Retired" (3psu-pn9h) draws The Embarcadero as two
// one-way carriageways with a median between them. At Washington St (n24572000) and Broadway
// (n24570000) all four carriageway edges end on one shared node in the median. Each carriageway
// therefore leaves its own lanes about 20 m before the junction, swings 11 to 15 m sideways to
// the node, and swings back after it. The route, the curbs, the lane stripes, the junction paint
// and the traffic all follow that swing.
//
// The check. USDA NAIP orthophoto (USGS USGSNAIPImagery ImageServer, 0.6 m), resampled along
// each carriageway. On both sides of both junctions the straight DataSF lines lie on the real
// carriageways: the northbound east kerb is within 0.5 m of the DataSF edge (14.7 m wide). The
// lanes, the stop bars and the crosswalks run straight through each junction. No lane swings
// into the median. Two real offsets exist and are kept:
//  - southbound at Washington St, the DataSF lines step 3.5 m west; the photo's crosswalks step
//    3.0 m west across the same junction.
//  - northbound at Broadway, the DataSF north line is 2.0 m east of the south line. The photo's
//    east kerb runs straight, so the drawn north block is about 2 m east of the real one. That
//    block is outside this correction; the join takes the 2 m across the junction.
//
// What changes, and nothing else:
//  - Six carriageway edges lose their median jog. Each carriageway is joined straight through
//    the junction, from its last DataSF vertex before the junction to its first after it.
//  - On that join, the edges meet at the point nearest the shared node (the node projected onto
//    its carriageway). The node keeps its id and its position. Every edge keeps its id, its
//    end-node ids, its width, lanes and direction. Washington St (c13403000) and Broadway
//    (c3142000) are not changed: they still end on the node, so turns join through it.
//  - No other vertex moves. c12553201 keeps every vertex the F line reference uses.
import { toLatLon } from '../../src/geo/project.ts';

export const EMBARCADERO_SOURCE = Object.freeze({
  lines: 'DataSF Streets - Active and Retired (3psu-pn9h), as shipped in public/tiles/sf/roads.json',
  check: 'USDA NAIP orthophoto, USGS USGSNAIPImagery ImageServer (0.6 m natural colour), fetched 2026-11-26',
  licence: 'DataSF: ODC PDDL 1.0. NAIP: US federal government work, public domain (17 U.S.C. 105). The photo is not shipped.',
  fetched: '2026-11-26',
});

/** The DataSF records this correction replaces, exactly as roads.json has them. */
export const DATASF_BEFORE = Object.freeze({
  c12553201: { a: 'n24550000', b: 'n24572000', points: [[105.75, 192.15], [102.79, 175.83], [37.72, 99.51], [-76.11, -54], [-128.33, -126], [-150.19, -131.29]] },
  c12554201: { a: 'n24572000', b: 'n24570000', points: [[-150.19, -131.29], [-146.26, -150.43], [-239.88, -278.95], [-332.39, -410.56], [-349.66, -414.5]] },
  c12555202: { a: 'n24570000', b: 'n34014000', points: [[-349.66, -414.5], [-345.55, -432.75], [-462, -597.04], [-478.27, -598.97]] },
  c12555102: { a: 'n34014000', b: 'n24570000', points: [[-478.27, -598.97], [-481.78, -582.66], [-367.16, -418.15], [-349.66, -414.5]] },
  c12554101: { a: 'n24570000', b: 'n24572000', points: [[-349.66, -414.5], [-352.07, -396.12], [-262.82, -270.98], [-206.12, -188.78], [-163.79, -131.65], [-150.19, -131.29]] },
  c12553103: { a: 'n24572000', b: 'n54151000', points: [[-150.19, -131.29], [-154.91, -113.83], [-105.46, -37.14], [-80.6, 14.95], [-62.29, 45.84], [-44.45, 70.28], [-15, 98.22], [13.35, 120.41], [38.42, 140.98]] },
  // The five median jogs north of Broadway (MEDIAN_JOGS below). c12555202 and c12555102 are
  // listed once above: Broadway moves one end of each, Green St the other.
  c12556202: { a: 'n34014000', b: 'n24819000', points: [[-478.27, -598.97], [-475.6, -616.08], [-707.59, -940.43], [-728.69, -951.46]] },
  c12557201: { a: 'n24819000', b: 'n34013000', points: [[-728.69, -951.46], [-744.01, -987.53], [-835.54, -1070.49], [-857.48, -1074.95]] },
  c12559201: { a: 'n34013000', b: 'n24881000', points: [[-857.48, -1074.95], [-864.24, -1095.62], [-954.22, -1177.67], [-1038.42, -1231.16], [-1053.28, -1240.19]] },
  c12560201: { a: 'n24881000', b: 'n25474000', points: [[-1053.28, -1240.19], [-1061.48, -1252.72], [-1128.41, -1288.57], [-1182.78, -1319.09], [-1198.15, -1318.53]] },
  c12561201: { a: 'n25474000', b: 'n25475000', points: [[-1198.15, -1318.53], [-1215.31, -1332.58], [-1335.85, -1401.89], [-1352.01, -1399.7]] },
  c12556102: { a: 'n24819000', b: 'n34014000', points: [[-728.69, -951.46], [-724.59, -927.22], [-495.37, -600.61], [-478.27, -598.97]] },
  c12557101: { a: 'n34013000', b: 'n24819000', points: [[-857.48, -1074.95], [-852.23, -1051.93], [-749.65, -958.44], [-728.69, -951.46]] },
  c12559101: { a: 'n24881000', b: 'n34013000', points: [[-1053.28, -1240.19], [-1061.44, -1221.7], [-993.26, -1177.78], [-878.91, -1078.26], [-857.48, -1074.95]] },
  c12560101: { a: 'n25474000', b: 'n24881000', points: [[-1198.15, -1318.53], [-1190.41, -1304.2], [-1131.1, -1266.77], [-1081.02, -1234.99], [-1053.28, -1240.19]] },
  c12561101: { a: 'n25475000', b: 'n25474000', points: [[-1352.01, -1399.7], [-1336.43, -1393.81], [-1219.68, -1324.13], [-1198.15, -1318.53]] },
});

/**
 * The two shared-node junctions. For each carriageway: the edge that arrives (`into`, its last
 * point is the node) and the edge that leaves (`out`, its first point is the node).
 */
export const JUNCTIONS = Object.freeze({
  n24572000: Object.freeze({
    name: 'Washington St', node: Object.freeze([-150.19, -131.29]), cross: 'c13403000',
    nb: Object.freeze({ into: 'c12553201', out: 'c12554201' }),
    sb: Object.freeze({ into: 'c12554101', out: 'c12553103' }),
  }),
  n24570000: Object.freeze({
    name: 'Broadway', node: Object.freeze([-349.66, -414.5]), cross: 'c3142000',
    nb: Object.freeze({ into: 'c12554201', out: 'c12555202' }),
    sb: Object.freeze({ into: 'c12555102', out: 'c12554101' }),
  }),
});

/**
 * The same DataSF defect at the five median nodes the race course passes north of Broadway
 * (drive notes 2026-11-29: "the Green Street median kerb"). Each carriageway leaves its lanes
 * about 15 m before the node, swings into the median node and back: the route turns 48, 92 and
 * 44 degrees inside 33 m at Green St, and the route kerb then stands 2.5 m into the right lane
 * where the lane paint runs straight on. The northbound DataSF straights on both sides of Green St,
 * Lombard St and Chestnut St are collinear within 0.3 degrees (the real carriageway runs straight
 * through; the median and the F line tracks between the carriageways run straight past each
 * cross street). Same join as Washington St and Broadway. Their junction paint, signal poles and
 * corner posts are the pipeline's own builders' output on the joined roads (median-jogs.mjs);
 * there is no photo measurement for these five.
 */
export const MEDIAN_JOGS = Object.freeze({
  n34014000: Object.freeze({
    name: 'Green St', node: Object.freeze([-478.27, -598.97]), cross: Object.freeze(['c6438001']),
    nb: Object.freeze({ into: 'c12555202', out: 'c12556202' }),
    sb: Object.freeze({ into: 'c12556102', out: 'c12555102' }),
  }),
  n24819000: Object.freeze({
    name: 'Lombard St and Battery St', node: Object.freeze([-728.69, -951.46]), cross: Object.freeze(['c2769000', 'c8431000']),
    nb: Object.freeze({ into: 'c12556202', out: 'c12557201' }),
    sb: Object.freeze({ into: 'c12557101', out: 'c12556102' }),
  }),
  n34013000: Object.freeze({
    name: 'Chestnut St and Sansome St', node: Object.freeze([-857.48, -1074.95]), cross: Object.freeze(['c3950000', 'c11561000']),
    nb: Object.freeze({ into: 'c12557201', out: 'c12559201' }),
    sb: Object.freeze({ into: 'c12559101', out: 'c12557101' }),
  }),
  n24881000: Object.freeze({
    name: 'Bay St', node: Object.freeze([-1053.28, -1240.19]), cross: Object.freeze(['c2771000']),
    nb: Object.freeze({ into: 'c12559201', out: 'c12560201' }),
    sb: Object.freeze({ into: 'c12560101', out: 'c12559101' }),
  }),
  n25474000: Object.freeze({
    name: 'North Point St and Kearny St', node: Object.freeze([-1198.15, -1318.53]), cross: Object.freeze(['c9686000', 'c7776000']),
    nb: Object.freeze({ into: 'c12560201', out: 'c12561201' }),
    sb: Object.freeze({ into: 'c12561101', out: 'c12560101' }),
  }),
});
/** Every corrected junction: the two photo-checked ones and the five median jogs. */
export const ALL_JUNCTIONS = Object.freeze({ ...JUNCTIONS, ...MEDIAN_JOGS });

export const CORRECTED_EDGES = Object.freeze(Object.keys(DATASF_BEFORE));

const cm = (v) => Math.round(v * 100) / 100;
const unit = (dx, dz) => { const l = Math.hypot(dx, dz); return [dx / l, dz / l]; };

/**
 * One carriageway through one junction: the straight join from its last DataSF vertex before
 * the junction (`from`) to its first after it (`to`), and the meeting point `at` on the join
 * nearest the node. `inDir` and `outDir` are the DataSF directions of the straights it joins.
 */
function carriageway(node, into, out) {
  const before = into.points, after = out.points;
  const from = before.at(-2), to = after[1];
  const inDir = unit(from[0] - before.at(-3)[0], from[1] - before.at(-3)[1]);
  const outDir = unit(after[2][0] - to[0], after[2][1] - to[1]);
  const [ux, uz] = unit(to[0] - from[0], to[1] - from[1]), length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const t = Math.max(0, Math.min(length, (node[0] - from[0]) * ux + (node[1] - from[1]) * uz));
  const at = [cm(from[0] + ux * t), cm(from[1] + uz * t)];
  return { from, to, at, inDir, outDir, dir: [ux, uz], length, fromAt: t };
}

/**
 * The corrected geometry: per junction and carriageway the join and its meeting point, and the
 * new points of every corrected edge in its DataSF direction.
 */
/** A median jog's join bends more than this at either end (degrees): it is drawn as a curve. */
export const CURVE_DEG = 5;
const bend = (a, b) => Math.abs(Math.asin(Math.max(-1, Math.min(1, a[0] * b[1] - a[1] * b[0])))) * 180 / Math.PI;
/**
 * A join whose DataSF straights do not line up (the carriageway really steps sideways at Lombard St,
 * Bay St and North Point St): a cubic curve from the last DataSF vertex before the junction along
 * its straight to the first after it along that one (tangent at both ends), sampled at quarters;
 * the half-way point is where the two edges meet. Returns { at, before: [quarter], after: [three quarters] }.
 */
function curvedJoin(c) {
  const k = 0.4 * c.length, P0 = c.from, P3 = c.to;
  const P1 = [P0[0] + c.inDir[0] * k, P0[1] + c.inDir[1] * k], P2 = [P3[0] - c.outDir[0] * k, P3[1] - c.outDir[1] * k];
  const B = (u) => { const v = 1 - u; return [0, 1].map((i) => cm(v * v * v * P0[i] + 3 * v * v * u * P1[i] + 3 * v * u * u * P2[i] + u * u * u * P3[i])); };
  return { at: B(.5), before: [B(.25)], after: [B(.75)] };
}

export function embarcaderoCorrection() {
  const junctions = {};
  const points = Object.fromEntries(CORRECTED_EDGES.map((id) => [id, DATASF_BEFORE[id].points.map((p) => [...p])]));
  for (const [id, j] of Object.entries(ALL_JUNCTIONS)) {
    const nb = carriageway(j.node, DATASF_BEFORE[j.nb.into], DATASF_BEFORE[j.nb.out]);
    const sb = carriageway(j.node, DATASF_BEFORE[j.sb.into], DATASF_BEFORE[j.sb.out]);
    // (the median jogs: a join that bends more than CURVE_DEG at an end is a curve, not two kinks)
    for (const c of id in MEDIAN_JOGS ? [nb, sb] : []) {
      if (Math.max(bend(c.inDir, c.dir), bend(c.dir, c.outDir)) <= CURVE_DEG) continue;
      c.curve = curvedJoin(c);
      c.at = c.curve.at;
    }
    // (the join's own length along the road: the straight, or the curve's quarters)
    for (const c of [nb, sb]) {
      const pts = c.curve ? [c.from, ...c.curve.before, c.at, ...c.curve.after, c.to] : [c.from, c.to];
      c.joinLength = pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
    }
    junctions[id] = { ...j, nb: { ...j.nb, ...nb }, sb: { ...j.sb, ...sb } };
    for (const side of [nb, sb].map((c, k) => [c, k ? j.sb : j.nb])) {
      const [c, ids] = side;
      const into = points[ids.into], out = points[ids.out];
      if (c.curve) {
        into.splice(into.length - 1, 1, ...c.curve.before.map((p) => [...p]), [...c.at]);
        out.splice(0, 1, [...c.at], ...c.curve.after.map((p) => [...p]));
      } else {
        into[into.length - 1] = [...c.at];
        out[0] = [...c.at];
      }
    }
  }
  return { junctions, points };
}

const same = (p, q) => p.length === q.length && p.every((v, i) => Math.abs(v[0] - q[i][0]) <= 0.01 && Math.abs(v[1] - q[i][1]) <= 0.01);

/**
 * roads.json with the correction applied: a new object; the input is not changed. A world
 * without these records (the dev city) is returned as it is. A record that differs from
 * DATASF_BEFORE throws, so a refreshed street file fails loudly instead of being corrected twice.
 */
export function correctEmbarcaderoRoads(roads) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  if (!CORRECTED_EDGES.some((id) => byId.has(id))) return roads;
  for (const id of CORRECTED_EDGES) {
    const e = byId.get(id), want = DATASF_BEFORE[id];
    if (!e || e.a !== want.a || e.b !== want.b || !same(e.points, want.points)) {
      throw new Error(`embarcadero: ${id} in roads.json is not the record this correction was checked against`);
    }
  }
  const fix = embarcaderoCorrection();
  return { ...roads, edges: roads.edges.map((e) => (fix.points[e.id] ? { ...e, points: fix.points[e.id].map((p) => [...p]) } : e)) };
}

/** A local point as WGS84 [lon, lat], for the README and a reviewer's GIS check. */
export const lonLat = ([x, z]) => { const p = toLatLon(x, z); return [Math.round(p.lon * 1e7) / 1e7, Math.round(p.lat * 1e7) / 1e7]; };
