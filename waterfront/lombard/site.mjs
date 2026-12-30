// Lombard Street, the crooked block (Hyde St to Leavenworth St): the plan of the site. Pure geometry, no three.js.
//
// Frame (u, v): metres along the street axis from the Hyde St node to the Leavenworth St node (u, downhill, east)
// and across it (v, positive to the north). The street runs 9 degrees north of east; the hill falls about 27 %.
// The DataSF centre line has the eight bends at the right stations but swings 15 m, into the house fronts; the
// road here swings 10.1 m between the two stairways, with 5 m centre-line bends and a 5.2 m brick roadway, as the
// aerial photograph shows (SOURCES.md). The Montclair Terrace node stays on the centre line.

export const HYDE = Object.freeze([-2282.39, -720.88]);
export const LEAVENWORTH = Object.freeze([-2137.27, -743.8]);
export const LENGTH = Math.hypot(LEAVENWORTH[0] - HYDE[0], LEAVENWORTH[1] - HYDE[1]);
const UX = (LEAVENWORTH[0] - HYDE[0]) / LENGTH, UZ = (LEAVENWORTH[1] - HYDE[1]) / LENGTH;
/** Unit vectors in the world (x, z): along the street (downhill) and to the north side. */
export const ALONG = Object.freeze([UX, UZ]);
export const NORTH = Object.freeze([UZ, -UX]);
export const toUV = (x, z) => [(x - HYDE[0]) * UX + (z - HYDE[1]) * UZ, (x - HYDE[0]) * NORTH[0] + (z - HYDE[1]) * NORTH[1]];
export const fromUV = (u, v) => [HYDE[0] + u * UX + v * NORTH[0], HYDE[1] + u * UZ + v * NORTH[1]];
/** Compass heading (radians clockwise from north) of a direction (du, dv) in the street frame. */
export const headingOf = (du, dv) => { const dx = du * UX + dv * NORTH[0], dz = du * UZ + dv * NORTH[1]; return Math.atan2(dx, -dz); };

/** The road graph edges of the block (roads.json) and the node between them (Montclair Terrace). */
export const EDGE_WEST = 'c8449000', EDGE_EAST = 'c8448000', MONTCLAIR_EDGE = 'c9264000';
export const MONTCLAIR_NODE = Object.freeze(toUV(-2228.61, -734.61));

/** Every drawn surface sits this far over the terrain lattice: the plane the game's tyres run on (curbs.mjs CURB_BASE_LIFT). */
export const ROAD_LIFT = 0.225;
/** The brick roadway. */
export const ROAD_HALF = 2.6;
export const BEND_RADIUS = 5;
/** Kerb lines of the cross streets, and the house lines that close the block. */
export const HYDE_KERB_U = 5.7, LEAVENWORTH_KERB_U = LENGTH - 5.5;
export const BLOCK_U0 = 8.2, BLOCK_U1 = 135.4;
/** The two stairways (v ranges), next to the house lines. */
export const STAIR_NORTH = Object.freeze([10.15, 11.75]);
export const STAIR_SOUTH = Object.freeze([-7.35, -5.75]);
export const KERB_WIDTH = 0.2;
const NORTH_APEX_V = STAIR_NORTH[0] - 0.3 - ROAD_HALF, SOUTH_APEX_V = STAIR_SOUTH[1] + 0.3 + ROAD_HALF;

/** The eight bends: station of the apex and side (+1 north, -1 south). Stations from the DataSF centre line. */
const APEX = [[23.8, 1], [36.9, -1], [51.2, 1], [64.7, -1], [82.1, 1], [94.8, -1], [111.7, 1], [123.5, -1]];

/** Turn circles: [u, v, radius, turn] with turn +1 counter-clockwise (to the north) and -1 clockwise. */
function circles(n2) {
  const list = [[7, 9, 9, 1]];
  APEX.forEach(([u, side], i) => list.push([i === 2 ? n2 : u, side > 0 ? NORTH_APEX_V - BEND_RADIUS : SOUTH_APEX_V + BEND_RADIUS, BEND_RADIUS, -side]));
  list.push([139.5, -9, 9, -1]);
  return list;
}

/** The centre line through the turn circles: [{u, v, du, dv, s, k}] (unit tangent, arc length, curvature). */
function trace(n2, step = 0.4) {
  const cs = circles(n2), pts = [];
  const push = (u, v, du, dv, k) => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(u - last.u, v - last.v) < 1e-6) return;
    pts.push({ u, v, du, dv, k, s: last ? last.s + Math.hypot(u - last.u, v - last.v) : 0 });
  };
  const line = (a, b) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(d / 1.2)), du = (b[0] - a[0]) / d, dv = (b[1] - a[1]) / d;
    for (let i = 0; i <= n; i++) push(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, du, dv, 0);
  };
  // tangent directions between consecutive circles (and the straight ends, heading east)
  const dirs = [0];
  for (let i = 0; i + 1 < cs.length; i++) {
    const [au, av, ar, at] = cs[i], [bu, bv, br, bt] = cs[i + 1];
    const du = bu - au, dv = bv - av, D = Math.hypot(du, dv), k = bt * br - at * ar;
    dirs.push(Math.atan2(dv, du) - Math.asin(k / D));
  }
  dirs.push(0);
  // the point of a circle where the path has heading th: c - s * left(t), left(t) = (-sin, cos)
  const on = ([cu, cv, r, turn], th) => [cu + turn * r * Math.sin(th), cv - turn * r * Math.cos(th)];
  let at = [0, 0];
  cs.forEach((c, i) => {
    const a0 = dirs[i], a1 = dirs[i + 1], p0 = on(c, a0);
    line(at, p0);
    let sweep = a1 - a0;
    while (sweep * c[3] < -1e-9) sweep += c[3] * Math.PI * 2;
    const n = Math.max(2, Math.ceil(Math.abs(sweep) * c[2] / step));
    for (let j = 1; j <= n; j++) { const th = a0 + sweep * j / n, p = on(c, th); push(p[0], p[1], Math.cos(th), Math.sin(th), c[3] / c[2]); }
    at = on(c, a1);
  });
  line(at, [LENGTH, 0]);
  return pts;
}

/** Signed distance (to the north) of a point from a traced line, at the nearest sample. */
function offsetFrom(pts, u, v) {
  let best = Infinity, out = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], du = b.u - a.u, dv = b.v - a.v, l2 = du * du + dv * dv;
    const t = Math.max(0, Math.min(1, ((u - a.u) * du + (v - a.v) * dv) / l2));
    const pu = a.u + du * t, pv = a.v + dv * t, d = Math.hypot(u - pu, v - pv);
    if (d < best) { best = d; out = (-(u - pu) * dv + (v - pv) * du) / Math.sqrt(l2); }
  }
  return out;
}

// The third bend's station is set so that the centre line passes through the Montclair Terrace node.
function solveN2() {
  let lo = 49.5, hi = 53.5;
  const f = (x) => offsetFrom(trace(x, 0.2), MONTCLAIR_NODE[0], MONTCLAIR_NODE[1]);
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}
const N2 = solveN2();

/** The centre line, Hyde node to Leavenworth node: [{u, v, du, dv, s, k}], about 0.4 m apart on the bends. */
export const CENTRE = Object.freeze(trace(N2).map(Object.freeze));
export const ROAD_LENGTH = CENTRE[CENTRE.length - 1].s;
/** The apexes of the bends as built: [{u, v, side}]. */
export const BENDS = Object.freeze(circles(N2).slice(1, -1).map(([u, v, r, turn]) => Object.freeze({ u, v: v - turn * r, side: -turn })));

/** Half width of the roadway at arc length s: it flares into the Hyde and Leavenworth mouths. */
export function halfWidthAt(s) {
  const flare = (d, reach, extra) => { const t = Math.max(0, 1 - d / reach); return extra * t * t * (3 - 2 * t); };
  return ROAD_HALF + flare(Math.max(0, s - HYDE_KERB_U), 9, 1.9) + flare(Math.max(0, ROAD_LENGTH - (LENGTH - LEAVENWORTH_KERB_U) - s), 7, 0.4);
}

/** The centre line at arc length s (linear between samples): {u, v, du, dv, k}. */
export function centreAt(s) {
  const pts = CENTRE;
  let lo = 0, hi = pts.length - 1;
  s = Math.max(0, Math.min(ROAD_LENGTH, s));
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid].s <= s) lo = mid; else hi = mid; }
  const a = pts[lo], b = pts[hi], t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  let du = a.du + (b.du - a.du) * t, dv = a.dv + (b.dv - a.dv) * t; const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
  return { u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t, du, dv, k: t < 0.5 ? a.k : b.k, s };
}

/** A line beside the centre line: `side` +1 north (left of travel), `extra` metres outside the roadway edge. */
export function edgeLine(side, extra = 0, s0 = 0, s1 = ROAD_LENGTH) {
  const out = [];
  for (const p of CENTRE) {
    if (p.s < s0 - 1e-6 || p.s > s1 + 1e-6) continue;
    const d = side * (halfWidthAt(p.s) + extra);
    out.push({ u: p.u - p.dv * d, v: p.v + p.du * d, s: p.s, du: p.du, dv: p.dv });
  }
  return out;
}

/** The roadway edges as functions of u (both edges run downhill without doubling back): tables at 0.25 m. */
const TABLE_STEP = 0.25, TABLE_N = Math.ceil(LENGTH / TABLE_STEP) + 1;
function edgeTable(side) {
  const line = edgeLine(side), table = new Float64Array(TABLE_N).fill(NaN);
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1];
    if (b.u <= a.u) continue;
    for (let k = Math.ceil(a.u / TABLE_STEP); k * TABLE_STEP <= b.u; k++) if (k >= 0 && k < TABLE_N) table[k] = a.v + (b.v - a.v) * (k * TABLE_STEP - a.u) / (b.u - a.u);
  }
  for (let k = 0; k < TABLE_N; k++) if (Number.isNaN(table[k])) table[k] = k ? table[k - 1] : line[0].v;
  return table;
}
const NORTH_EDGE = edgeTable(1), SOUTH_EDGE = edgeTable(-1);
const lookup = (table, u) => { const f = Math.max(0, Math.min(TABLE_N - 1.001, u / TABLE_STEP)), i = Math.floor(f); return table[i] + (table[i + 1] - table[i]) * (f - i); };
/** v of the roadway's north edge and south edge at station u. */
export const northEdge = (u) => lookup(NORTH_EDGE, u);
export const southEdge = (u) => lookup(SOUTH_EDGE, u);

/** Is (u, v) on the brick roadway (between its edges, inside the block)? */
export function onRoad(u, v) { return u >= 0 && u <= LENGTH && v <= northEdge(u) && v >= southEdge(u); }

/**
 * Montclair Terrace joins on the north side just below the third bend: an asphalt mouth from the roadway edge
 * (u 53.4 to 62.6) to the gap between the houses (u 59.8 to 67.8 at v = MONTCLAIR.v). Its west side is line A,
 * its east side line B.
 */
export const MONTCLAIR = Object.freeze({ road: [53.4, 62.6], gap: [59.8, 67.8], v: 13.2 });
const lineV = (u, u0, u1) => { const v0 = northEdge(u0); return v0 + (MONTCLAIR.v - v0) * (u - u0) / (u1 - u0); };
/** v of the mouth's west side (A) and east side (B) at station u. */
export const montclairA = (u) => lineV(u, MONTCLAIR.road[0], MONTCLAIR.gap[0]);
export const montclairB = (u) => lineV(u, MONTCLAIR.road[1], MONTCLAIR.gap[1]);
/** The [v0, v1] of the mouth at station u, or null. */
export function montclairSpan(u) {
  const m = MONTCLAIR;
  if (u <= m.road[0] || u >= m.gap[1]) return null;
  const v0 = u <= m.road[1] ? northEdge(u) : montclairB(u), v1 = u < m.gap[0] ? montclairA(u) : m.v;
  return v1 - v0 > 0.02 ? [v0, v1] : null;
}
export function inMontclair(u, v) { const s = montclairSpan(u); return !!s && v > s[0] && v < s[1]; }
/** The stations where the mouth crosses the north stairway. */
export const MONTCLAIR_STAIR_GAP = Object.freeze([55.2, 67.5]);

/**
 * The planted strips: north of the roadway up to the north stairway, and south of it down to the south
 * stairway. bedSpan(side, u) gives the [v0, v1] of the planted ground at station u (null where there is none:
 * outside the block, and across the Montclair mouth).
 */
export function bedSpan(side, u) {
  if (u < BLOCK_U0 || u > BLOCK_U1) return null;
  if (side > 0) {
    let v0 = northEdge(u) + KERB_WIDTH, v1 = STAIR_NORTH[0] - 0.12;
    const m = MONTCLAIR;
    if (u > m.road[0] && u < m.gap[1]) {
      if (u < m.gap[0]) v0 = Math.max(v0, montclairA(u) + KERB_WIDTH);
      else if (u <= m.road[1]) return null;
      else v1 = Math.min(v1, montclairB(u) - KERB_WIDTH);
    }
    return v1 - v0 < 0.05 ? null : [v0, v1];
  }
  const v1 = southEdge(u) - KERB_WIDTH, v0 = STAIR_SOUTH[1] + 0.12;
  return v1 - v0 < 0.05 ? null : [v0, v1];
}

/**
 * How far the planted ground stands over the hill plane at (u, v) on a side: level with the kerb top (0.15 m)
 * along the edge above it, rising to a retaining wall (up to 0.85 m) along the roadway edge below it, as the
 * beds on the real street are flatter than the hill.
 */
export function bedLift(side, u, v) {
  const edge = side > 0 ? northEdge : southEdge, inBed = (uu) => (side > 0 ? v > edge(uu) : v < edge(uu));
  let up = u, down = u;
  while (up > BLOCK_U0 && inBed(up - 0.5)) up -= 0.5;
  while (down < BLOCK_U1 && inBed(down + 0.5)) down += 0.5;
  const span = down - up;
  if (span < 1.5) return 0.15;
  const wall = Math.max(0.15, Math.min(0.85, 0.045 * span));
  const openTop = up <= BLOCK_U0 + 0.5, openBottom = down >= BLOCK_U1 - 0.5;
  if (openBottom) return 0.15;
  const t = Math.max(0, Math.min(1, (u - up) / span));
  let lift = 0.15 + (wall - 0.15) * t * t;
  if (side > 0) {
    // level with the kerb beside the Montclair mouth
    const d = u < MONTCLAIR.gap[0] ? MONTCLAIR.road[0] - u + Math.max(0, v - northEdge(MONTCLAIR.road[0])) * 1.4 : u - MONTCLAIR.gap[1] + Math.max(0, MONTCLAIR.v - v) * 0.4;
    const k = Math.max(0, Math.min(1, d / 3)); lift = 0.15 + (lift - 0.15) * k * k * (3 - 2 * k);
  }
  return lift;
}

/**
 * Posts across the brick walks at the two ends, beside the roadway mouths: a person walks between them to the
 * stairs, a car stays on the street. From the roadway edge along the cross street's kerb to past the stairs,
 * then back to the house corner, never more than POST_GAP apart. [[u, v], ...]
 */
export const BOLLARD_R = 0.12;
const POST_GAP = 1.55;
export const BOLLARDS = Object.freeze([
  [HYDE_KERB_U + 0.45, BLOCK_U0 + 0.1, STAIR_NORTH[1] + 0.55, STAIR_SOUTH[0] - 0.4],
  [LEAVENWORTH_KERB_U - 0.45, BLOCK_U1, STAIR_NORTH[1] + 0.55, STAIR_SOUTH[0] - 0.4],
].flatMap(([u, back, north, south]) => [[northEdge(u) + 0.25, north], [southEdge(u) - 0.25, south]].flatMap(([v0, v1]) => {
  const n = Math.ceil(Math.abs(v1 - v0) / POST_GAP), m = Math.ceil(Math.abs(back - u) / POST_GAP), out = [];
  for (let i = 0; i <= n; i++) out.push([u, v0 + (v1 - v0) * i / n]);
  for (let i = 1; i < m; i++) out.push([u + (back - u) * i / m, v1]);
  return out;
})).map(Object.freeze));
/** The brick walls that close the gardens: beside the Leavenworth end, and between two houses near Hyde. */
export const END_WALLS = Object.freeze([
  [[BLOCK_U1 + 0.1, STAIR_NORTH[1] + 0.3], [BLOCK_U1 + 0.1, 27.6]],
  [[BLOCK_U1 + 0.1, STAIR_SOUTH[0] - 0.3], [BLOCK_U1 + 0.1, -10.6]],
  [[29.9, 21.6], [39.7, 21.6]],
]);
/** The house side of the stairways: garden wall or house front, solid all the way but for Montclair Terrace. */
const STAIR_WALLS = [
  [[BLOCK_U0, STAIR_NORTH[1] + 0.15], [MONTCLAIR_STAIR_GAP[0] + 1.6, STAIR_NORTH[1] + 0.15]],
  [[MONTCLAIR_STAIR_GAP[1] - 0.9, STAIR_NORTH[1] + 0.15], [BLOCK_U1, STAIR_NORTH[1] + 0.15]],
  [[BLOCK_U0, STAIR_SOUTH[0] - 0.15], [BLOCK_U1, STAIR_SOUTH[0] - 0.15]],
];

/** The city footprints the houses of the block replace (north side, then south side, each from Hyde down). */
export const HOUSE_IDS = Object.freeze({
  north: ['201006.0009299', '201006.0016872', '201006.0038369', '201006.0032105', '201006.0017533', '201006.0093585', '201006.0020805', '201006.0031502'],
  south: ['201006.0067998', '201006.0046886', '201006.0021655', '201006.0157808', '201006.0150617', '201006.0020610', '201006.0033339', '201006.0080952', '201006.0015325', '201006.0042184', '201006.0078342'],
});

/**
 * The road graph with the block's two edges on the roadway drawn here. Their width (4.9 m) is under the 5 m
 * that the fare dispatch, the ride-along driver and the side-street kerb strips ask for: the bends are driven
 * by hand, and the block has its own kerbs.
 */
export function correctLombardRoads(roads) {
  if (!roads?.edges?.some((e) => e.id === EDGE_WEST)) return roads;
  const r2 = (n) => Math.round(n * 100) / 100;
  // the centre line splits at the Montclair node
  let split = 0, best = Infinity;
  CENTRE.forEach((p, i) => { const d = Math.hypot(p.u - MONTCLAIR_NODE[0], p.v - MONTCLAIR_NODE[1]); if (d < best) { best = d; split = i; } });
  const world = (p) => fromUV(p.u, p.v).map(r2);
  const thin = (list) => list.filter((p, i) => i === 0 || i === list.length - 1 || p.k !== 0 || i % 2 === 0);
  const west = thin(CENTRE.slice(0, split)).map(world), east = thin(CENTRE.slice(split + 1)).map(world);
  const edges = roads.edges.map((e) => {
    if (e.id === EDGE_WEST) return { ...e, widthM: 4.9, points: [e.points[0], ...west.slice(1), e.points[e.points.length - 1]] };
    if (e.id === EDGE_EAST) return { ...e, widthM: 4.9, points: [e.points[0], ...east.slice(0, -1), e.points[e.points.length - 1]] };
    return e;
  });
  return { ...roads, edges };
}

/** The [x0, z0, x1, z1, ...] part of an outline round (cx, cz) where keep(u, v) is over 0 (keep: linear). */
function clipRing(ring, cx, cz, keep) {
  const pts = [], out = [];
  for (let i = 0; i + 1 < ring.length; i += 2) pts.push([ring[i], ring[i + 1], keep(...toUV(cx + ring[i], cz + ring[i + 1]))]);
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length], t = p[2] / (p[2] - q[2]);
    if (p[2] >= 0) out.push(p[0], p[1]);
    if (p[2] >= 0 !== q[2] >= 0) out.push(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t);
  });
  return out.map((n) => Math.round(n * 100) / 100);
}

/**
 * Street paint: the city's record has a zebra crossing and an asphalt patch where each of the block's two edges
 * meets a junction, along the surveyed line: on the bricks, the beds and the stairs. The crossings of the block
 * go, and the patches end at the cross streets' kerbs. The crossings of Hyde and Leavenworth themselves stay.
 */
export function correctLombardMarkings(markings) {
  const patches = {
    n25565000: (u) => HYDE_KERB_U - u, n25530000: (u) => u - LEAVENWORTH_KERB_U, n25568000: (u, v) => v - MONTCLAIR.v,
  };
  if (!markings?.junctions?.some((j) => patches[j.id])) return markings;
  const bare = (l) => [...l.slice(0, 7), '', 0, 0, 0, 0, 0];
  const junctions = markings.junctions.map((j) => (!patches[j.id] ? j : {
    ...j, ...(j.ring && { ring: clipRing(j.ring, j.x, j.z, patches[j.id]) }),
    legs: j.legs.map((l) => (j.id === 'n25568000' || l[0] === EDGE_WEST || l[0] === EDGE_EAST ? bare(l) : l)),
  }));
  return { ...markings, junctions };
}

/** How far the city's own road ribbon goes down where the block has its bricks (it would show through them). */
export function lombardRibbonDrop(x, z) {
  const [u, v] = toUV(x, z);
  return u > HYDE_KERB_U && u < LEAVENWORTH_KERB_U && v > STAIR_SOUTH[0] - 3 && v < MONTCLAIR.v + 0.8 ? -0.35 : 0;
}

/**
 * The lines no car or walker crosses: the two roadway edges (the kerb, the wall and the hedge behind it), open at
 * the two ends and at the Montclair mouth. Each: [[x, z], ...] in the world.
 */
export function kerbLines() {
  const out = [];
  const s0 = CENTRE.find((p) => p.u >= HYDE_KERB_U + 0.4).s, s1 = [...CENTRE].reverse().find((p) => p.u <= LEAVENWORTH_KERB_U - 0.4).s;
  const thin = (line) => line.filter((p, i) => i === 0 || i === line.length - 1 || Math.abs(CENTRE.find((c) => c.s >= p.s - 1e-6)?.k ?? 0) > 0 || i % 2 === 0);
  for (const side of [1, -1]) {
    const line = thin(edgeLine(side, 0.12, s0, s1));
    if (side > 0) {
      const a = line.filter((p) => p.u <= MONTCLAIR.road[0]), b = line.filter((p) => p.u >= MONTCLAIR.road[1]);
      // the mouth's two sides run from the roadway edge to the house line
      a.push({ u: MONTCLAIR.road[0], v: northEdge(MONTCLAIR.road[0]) + 0.12 }, { u: MONTCLAIR.gap[0], v: MONTCLAIR.v });
      b.unshift({ u: MONTCLAIR.gap[1], v: MONTCLAIR.v }, { u: MONTCLAIR.road[1], v: northEdge(MONTCLAIR.road[1]) + 0.12 });
      out.push(a, b);
    } else out.push(line);
  }
  return out.map((line) => line.map((p) => fromUV(p.u, p.v)));
}

/**
 * Add the kerb lines, the posts and the garden end walls to the world's walls (src/sim/boundary.ts): the car's body and a walker keep the side of a
 * line they are on. Lines have no height, so the chase camera and the ground under the tyres do not change.
 */
export function addLombardWalls(world) {
  const walls = world?.walls;
  if (!walls?.segments || !walls.cells || walls.lombard) return world;
  const CELL = 50, key = (cx, cz) => (cx + 1048576) * 2097152 + (cz + 1048576);
  // A car meets a post as a small cross, a hand wider than it is drawn (a bumper is tested at points). Its arms end there: when they acted on 0.4 m
  // past their ends, two posts held a car that put its corner between them. A person meets it round, as it is drawn, and steps past it (`post`, src/sim/collide.ts).
  const post = ([u, v]) => { const r = BOLLARD_R + 0.14; return [[fromUV(u - r, v), fromUV(u + r, v)], [fromUV(u, v - r), fromUV(u, v + r)]]; };
  const posts = new Set(BOLLARDS.flatMap(post));
  const lines = [...kerbLines(), ...posts, ...[...END_WALLS, ...STAIR_WALLS].map((w) => w.map((p) => fromUV(...p)))];
  for (const line of lines) {
    const free = posts.has(line) ? 0.02 : 0.4;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.02) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      const seg = { ax, az, bx, bz, ux, uz, nx: uz, nz: -ux, len, kind: 'kerb', reachA: i === 0 ? free : 0.04, reachB: i === line.length - 2 ? free : 0.04 };
      if (posts.has(line)) seg.post = BOLLARD_R;
      const index = walls.segments.push(seg) - 1;
      const x0 = Math.min(ax, bx) - 0.5, x1 = Math.max(ax, bx) + 0.5, z0 = Math.min(az, bz) - 0.5, z1 = Math.max(az, bz) + 0.5;
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = key(cx, cz), list = walls.cells.get(k);
        if (list) list.push(index); else walls.cells.set(k, [index]);
      }
    }
  }
  Object.defineProperty(walls, 'lombard', { value: true, enumerable: false });
  return world;
}
