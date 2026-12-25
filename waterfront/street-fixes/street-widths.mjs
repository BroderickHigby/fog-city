// Streets whose carriageway is wider in the road graph than in the city: Bay Street and Marine Drive at its
// bend, where it met the walls beside it, and the Great Highway, whose two halves overlapped (great-highway.mjs),
// and the streets on two levels (two-level.mjs).
//
// BAY STREET, Kearny St to Van Ness Ave. The fault. The road graph gives this street 18 m of carriageway (a class default: 4 lanes). The
// surveyed footprints stand 19.6 to 21 m apart, and the graph's centre line runs about 1.5 m south
// of the middle, so between Midway St and Polk St the south kerb line went through the fronts of 20
// buildings (up to 1.5 m inside) and no sidewalk was left there.
//
// The check. The 2010 building footprints of the game itself, measured every 5 m across the street:
// street-widths.spec-node.mjs. Room from the graph's centre line to the walls,
// median per block: 8.0 to 9.5 m south, 10.6 to 12.4 m north. No photo or street-width table was used.
//
// The correction, and nothing else:
//  - c2772000 to c2784000 keep their ids, nodes, direction and four lanes. Their width goes from
//    18 m to 15 m (3.75 m a lane).
//  - The nodes from Midway St to Polk St, and the cross streets' ends on them, move 1.5 m north. The
//    north kerb line stays where it was; the south kerb line moves 3 m north. The first and the last
//    block turn by half a degree to reach the unmoved nodes at Kearny St and Van Ness Ave.
//
// MARINE DRIVE, Mason St to Long Ave (c15184000). The fault: at the bend beside the two Coast Guard
// station buildings the 11 m carriageway ran 0.5 m over their corners. The correction: 9.8 m wide,
// still two lanes, on the same line.
//
// For all: the baked road ribbons in the tiles follow (street-width-ribbons.js, called by city.js for
// each tile). Junction paint, signals and corner posts: street-widths.json (street-widths-make.mjs).
import detail from './street-widths.json' with { type: 'json' };
import { HIGHWAY_FIXES } from './great-highway.mjs';
import { TWO_LEVEL_FIXES } from './two-level.mjs';

export const BAY_STREET = Object.freeze({
  widthM: 15, was: 18, shift: 1.5,
  /** Width changes on all of these; west to Van Ness Ave. */
  edges: Object.freeze([2772, 2773, 2774, 2775, 2776, 2777, 2778, 2779, 2780, 2781, 2782, 2783, 2784].map((n) => `c${n}000`)),
  /** These nodes move: Midway, Stockton, Powell, Mason, Taylor, Jones, Columbus, Leavenworth, Hyde, Larkin, North View, Polk. */
  nodes: Object.freeze(['n25407000', 'n25410000', 'n25461000', 'n25473000', 'n25524000', 'n25535000', 'n25533000', 'n25536000', 'n25577000', 'n25583000', 'n30059000', 'n26701000']),
  /** The unmoved ends: Kearny St and Van Ness Ave. */
  ends: Object.freeze(['n25384000', 'n26705000']),
});

/**
 * Bay Street's two crests that a race car meets at 45 m/s, at Leavenworth St and past Van Ness Ave, as
 * [from, to, sigma] of the course grade (city-surfaces/course-grade.mjs), metres of the race route.
 * The corrected line lies 1.5 m further north on the 10 m ground lattice, where the same crests come out
 * sharper: a car flew 0.57 s, before 0.35 s. Smoothed over 8 m, not 5, it flies 0.3 s
 * (race/courses.spec-node.mjs). The first one is the foot of the hill before Leavenworth St: a hard bump on the Russian Hill course.
 */
export const NARROWED_CRESTS = Object.freeze([Object.freeze([3190, 3235, 12]), Object.freeze([3235, 3310, 8]), Object.freeze([3780, 3850, 8])]);

const r2 = (v) => Math.round(v * 100) / 100;

/** The two ends of each corrected edge in roads.json, as this correction was checked against them. */
export const BAY_BEFORE = Object.freeze({
  c2772000: [[-1184.29, -1212.91], [-1390.49, -1180.05]],
  c2773000: [[-1390.49, -1180.05], [-1463.01, -1168.5]],
  c2774000: [[-1463.01, -1168.5], [-1607.39, -1145.99]],
  c2775000: [[-1607.39, -1145.99], [-1753.07, -1123.08]],
  c2776000: [[-1753.07, -1123.08], [-1897.28, -1100.73]],
  c2777000: [[-1897.28, -1100.73], [-2042.27, -1077.95]],
  c2778000: [[-2042.27, -1077.95], [-2072.09, -1073.26]],
  c2779000: [[-2072.09, -1073.26], [-2186.98, -1054.32]],
  c2780000: [[-2186.98, -1054.32], [-2332.08, -1031.16]],
  c2781000: [[-2332.08, -1031.16], [-2476.28, -1006.14]],
  c2782000: [[-2476.28, -1006.14], [-2539.78, -995.96]],
  c2783000: [[-2539.78, -995.96], [-2621.67, -982.83]],
  c2784000: [[-2621.67, -982.83], [-2766.42, -959.62]],
});

/** Unit vector to the right of travel (north on this westbound line). */
function right([ax, az], [bx, bz]) {
  const l = Math.hypot(bx - ax, bz - az);
  return [-(bz - az) / l, (bx - ax) / l];
}

/** node id → [x, z] after the correction: each moved node steps north by `shift`, square to the street. */
export const BAY_NODES = Object.freeze(Object.fromEntries(BAY_STREET.nodes.map((id, i) => {
  // Node i ends edge i (c2772000 ends at Midway) and starts edge i + 1.
  const into = BAY_BEFORE[BAY_STREET.edges[i]], from = BAY_BEFORE[BAY_STREET.edges[i + 1]];
  const p = into[1], a = right(...into), b = right(...from), l = Math.hypot(a[0] + b[0], a[1] + b[1]);
  return [id, Object.freeze([r2(p[0] + (a[0] + b[0]) / l * BAY_STREET.shift), r2(p[1] + (a[1] + b[1]) / l * BAY_STREET.shift)])];
})));

/** The two ends of each corrected edge after the correction. */
export const BAY_AFTER = Object.freeze(Object.fromEntries(BAY_STREET.edges.map((id, i) => [id, Object.freeze([
  i ? BAY_NODES[BAY_STREET.nodes[i - 1]] : BAY_BEFORE[id][0],
  i < BAY_STREET.nodes.length ? BAY_NODES[BAY_STREET.nodes[i]] : BAY_BEFORE[id][1],
])])));

export const MARINE_BEND = Object.freeze({
  edge: 'c15184000', was: 11, widthM: 9.8, nodes: Object.freeze(['n51484000']),
  points: Object.freeze([[-6850.36, -1444.21], [-6826.17, -1438.62], [-6805.31, -1423.83], [-6796.8, -1397.52], [-6790.96, -1371.82], [-6775.74, -1341.68], [-6762.03, -1320.11], [-6738.99, -1296.09], [-6709.99, -1272.2], [-6686.33, -1250.19], [-6669.02, -1211.93]]),
});

/** Every corrected edge: its line and width in roads.json, and after the correction (`lanesTo`: its lanes too, where they change). */
export const WIDTH_FIXES = Object.freeze([
  ...BAY_STREET.edges.map((id) => Object.freeze({ id, lanes: 4, was: BAY_STREET.was, before: BAY_BEFORE[id], widthM: BAY_STREET.widthM, after: BAY_AFTER[id] })),
  Object.freeze({ id: MARINE_BEND.edge, lanes: 2, was: MARINE_BEND.was, before: MARINE_BEND.points, widthM: MARINE_BEND.widthM, after: MARINE_BEND.points }),
  ...HIGHWAY_FIXES,
  ...TWO_LEVEL_FIXES,
]);

const same = (p, q) => p.length === q.length && p.every((v, i) => Math.abs(v[0] - q[i][0]) <= 0.01 && Math.abs(v[1] - q[i][1]) <= 0.01);

/**
 * roads.json with the correction applied: a new object, the input unchanged. A world without these
 * edges and an already corrected file come back as they are; a record that differs from WIDTH_FIXES
 * throws, so a refreshed street file fails loudly. A file marked `surveyWidths: true` keeps the survey's
 * widths: the small phone race corrects Bay Street itself, to go with its packed street (scripts/assets/phone-route.mjs).
 */
export function correctStreetWidths(roads) {
  if (roads?.surveyWidths) return roads;
  const byId = new Map(roads?.edges?.map((e) => [e.id, e])), found = WIDTH_FIXES.filter((f) => byId.has(f.id));
  if (!found.length || found.every((f) => byId.get(f.id).widthM === f.widthM && same(byId.get(f.id).points, f.after))) return roads;
  for (const f of WIDTH_FIXES) {
    const e = byId.get(f.id);
    if (!e || e.widthM !== f.was || e.lanes !== f.lanes || !same(e.points, f.before)) throw new Error(`street-fixes: ${f.id} in roads.json is not the record the width correction was checked against`);
  }
  const fixes = new Map(WIDTH_FIXES.map((f) => [f.id, f])), end = (id, p) => (BAY_NODES[id] ? [...BAY_NODES[id]] : p);
  return {
    ...roads,
    nodes: roads.nodes.map((n) => (BAY_NODES[n.id] ? { ...n, x: BAY_NODES[n.id][0], z: BAY_NODES[n.id][1] } : n)),
    edges: roads.edges.map((e) => {
      const f = fixes.get(e.id);
      if (f) return { ...e, points: f.after.map((p) => [...p]), widthM: f.widthM, lanes: f.lanesTo ?? f.lanes };
      return BAY_NODES[e.a] || BAY_NODES[e.b] ? { ...e, points: [end(e.a, e.points[0]), ...e.points.slice(1, -1), end(e.b, e.points.at(-1))] } : e;
    }),
  };
}

/** A corrected record, with the fields that street-fits.mjs fitted on top of it: those were worked out from the corrected streets. */
const overFit = (corrected, r) => (r.fitted ? { ...corrected, ...Object.fromEntries(r.fitted.map((k) => [k, r[k]])), fitted: r.fitted } : corrected);

/**
 * Corrected copies of the street-detail documents ({markings, furniture, signs}, each optional).
 * Inputs are not changed; a document without these junctions, or marked `surveyWidths: true`, is returned as it is.
 */
export function correctStreetWidthDetail(source = {}) {
  const out = { ...source }, { junctions, signals, corners } = detail;
  const swap = (list, by) => list.map((r) => (by.has(r.id) ? overFit(by.get(r.id), r) : r)), index = (list) => new Map(list.map((r) => [r.id, r]));
  const js = index(junctions), ss = index(signals), cs = index(corners);
  if (!source.markings?.surveyWidths && source.markings?.junctions?.some((r) => js.has(r.id))) out.markings = { ...source.markings, junctions: swap(source.markings.junctions, js) };
  if (!source.furniture?.surveyWidths && source.furniture?.signals?.some((r) => ss.has(r.id))) out.furniture = { ...source.furniture, signals: swap(source.furniture.signals, ss) };
  if (!source.signs?.surveyWidths && source.signs?.corners?.some((r) => cs.has(r.id))) out.signs = { ...source.signs, corners: swap(source.signs.corners, cs) };
  return out;
}
