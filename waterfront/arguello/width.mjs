// Arguello Boulevard as wide as the real street, from Pacific Avenue (just south of the Presidio's Arguello Gate)
// to Fulton Street at Golden Gate Park (issue 690).
//
// The fault. The road graph gives Arguello the class default for a two-lane collector: 11.4 m of carriageway.
// The game's own building footprints stand a median 17 m west and 12.4 m east of its centre line, and the street
// trees of the city's inventory stand 10.6 m west and 8.6 m east of it. So between the kerb and the houses lay a
// strip of 5 to 11 m with nothing on it, and the street read as a narrow lane between wide grey verges.
//
// The real street (SFMTA, Arguello Safety Project, Dec 2026; SFCTA, Arguello Boulevard Improvements): one travel
// lane each way, a bike lane each way with a painted buffer and green paint (added 2019), parking on both kerbs,
// and fairly wide sidewalks. The lane widths here are the usual San Francisco ones, not read from a drawing:
// travel 3.4 m, buffer 0.8 m, bike lane 1.5 m, parking 2.3 m. 16 m from kerb to kerb.
//
// The correction: these 16 edges keep their ids, nodes, line and two lanes; their width goes from 11.4 to 16 m.
// The line stays where the graph has it, so the east sidewalk keeps 2.5 m and more to the house fronts.
// The rows go into street-fixes/street-widths.mjs, so the baked road ribbons, junction paint and signals follow.
// The poles, posts, hydrants and street trees that stood within the new kerb line step out behind it
// (correctArguelloDetail, correctArguelloTrees). The paint is markings.js (arguelloPaint).

import { streetTrunkRadius } from '../street-canopy/trunks.mjs';
import widthDetail from '../street-fixes/street-widths.json' with { type: 'json' };

/** [edge id, from node, to node, points as roads.json has them]. North to south. */
const EDGES = [
  ['c2414000', 'n27581000', 'n27575000', [[-5791.21, 688.05], [-5785.49, 787.47]]],
  ['c2415000', 'n27575000', 'n27574000', [[-5785.49, 787.47], [-5779.84, 885.64]]],
  ['c2416000', 'n27574000', 'n27578000', [[-5779.84, 885.64], [-5775.97, 953]]],
  ['c2417000', 'n27578000', 'n27570000', [[-5775.97, 953], [-5773.87, 985.25]]],
  ['c2418000', 'n27570000', 'n27566000', [[-5773.87, 985.25], [-5767.09, 1089.76]]],
  ['c2419000', 'n27566000', 'n27564000', [[-5767.09, 1089.76], [-5763.12, 1158.89]]],
  ['c2420000', 'n27564000', 'n27562000', [[-5763.12, 1158.89], [-5755.27, 1295.66]]],
  ['c2421000', 'n27562000', 'n27232000', [[-5755.27, 1295.66], [-5751.21, 1366.47]]],
  ['c2422000', 'n27232000', 'n27230000', [[-5751.21, 1366.47], [-5738.9, 1580.86]]],
  ['c2423000', 'n27230000', 'n27225000', [[-5738.9, 1580.86], [-5727.71, 1794.4]]],
  ['c2424000', 'n27225000', 'n27214000', [[-5727.71, 1794.4], [-5719.46, 1941.44]]],
  ['c2425000', 'n27214000', 'n27213000', [[-5719.46, 1941.44], [-5714.41, 2025.18]]],
  ['c2426000', 'n27213000', 'n27206000', [[-5714.41, 2025.18], [-5707.72, 2143.22]]],
  ['c2427000', 'n27206000', 'n27211000', [[-5707.72, 2143.22], [-5704.04, 2206.71]]],
  ['c2428000', 'n27211000', 'n27204000', [[-5704.04, 2206.71], [-5701.61, 2248.74]]],
  ['c2429000', 'n27204000', 'n27191000', [[-5701.61, 2248.74], [-5695.96, 2352.06]]],
];

/** Metres across one half, from the centre line out to the kerb. */
export const ARGUELLO_LANES = Object.freeze({ travel: 3.4, buffer: 0.8, bike: 1.5, parking: 2.3 });
export const ARGUELLO = Object.freeze({
  was: 11.4,
  widthM: 2 * (ARGUELLO_LANES.travel + ARGUELLO_LANES.buffer + ARGUELLO_LANES.bike + ARGUELLO_LANES.parking),
  lanes: 2,
  edges: Object.freeze(EDGES.map(([id]) => id)),
  nodes: Object.freeze([...new Set(EDGES.flatMap(([, a, b]) => [a, b]))]),
});
export const ARGUELLO_EDGES = new Set(ARGUELLO.edges);

/** The rows of street-fixes/street-widths.mjs. */
export const ARGUELLO_FIXES = Object.freeze(EDGES.map(([id, , , points]) => Object.freeze({
  id, lanes: ARGUELLO.lanes, was: ARGUELLO.was, widthM: ARGUELLO.widthM, before: points, after: points,
})));

/**
 * The paint of one half, as offsets from the centre line (metres, positive out): [from, to, kind].
 * kind: 'line' a white line of that width, 'green' the bike lane's green.
 */
export function arguelloPaint() {
  const { travel, buffer, bike } = ARGUELLO_LANES, w = 0.1;
  return [
    [travel - w / 2, travel + w / 2, 'line'],                         // the travel lane's edge
    [travel + buffer - w / 2, travel + buffer + w / 2, 'line'],       // the buffer's outer line
    [travel + buffer + w / 2, travel + buffer + bike - w / 2, 'green'],
    [travel + buffer + bike - w / 2, travel + buffer + bike + w / 2, 'line'], // the bike lane beside the parked cars
  ];
}

const SEGMENTS = EDGES.flatMap(([id, , , p]) => p.slice(1).map((q, i) => [p[i], q, id]));
/** Past a node, metres: a thing there belongs to the junction, not to the block. */
const JUNCTION_M = 9;
/** How far past a node a corner post stands, at most, metres. */
const CORNER_M = 14;

/**
 * The block of Arguello a point stands beside: { d, nx, nz } (distance from the line and the unit step outwards), or null.
 * `corner`: a corner post, which stands past the end of its block, in the junction's corner.
 */
export function besideArguello(x, z, corner = false) {
  let best = null;
  for (const [[ax, az], [bx, bz]] of SEGMENTS) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), t = ((x - ax) * dx + (z - az) * dz) / L;
    if (corner ? t < -CORNER_M || t > L + CORNER_M : t < JUNCTION_M || t > L - JUNCTION_M) continue;
    const px = ax + dx / L * t, pz = az + dz / L * t, d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) best = { d, nx: d ? (x - px) / d : 0, nz: d ? (z - pz) / d : 0 };
  }
  return best;
}

/** How far behind the new kerb a moved post and a moved tree stand, metres. */
export const POST_BACK_M = 0.6, TREE_BACK_M = 0.9;
/** Only things this near the line moved: farther ones already stood on the old sidewalk's back half or beyond. */
const REACH_M = ARGUELLO.widthM / 2 + 2;
/**
 * The box round all of its blocks that holds everything stepOut can move (a corner post's foot on the line lies at most
 * CORNER_M past an end; one metre is to spare). Every tree and post of the city is asked: some 130,000 of them, and
 * all but a few hundred stand outside of it.
 */
const ROOM_M = REACH_M + CORNER_M + 1, WAY = SEGMENTS.flatMap(([a, b]) => [a, b]);
const WEST = Math.min(...WAY.map((p) => p[0])) - ROOM_M, EAST = Math.max(...WAY.map((p) => p[0])) + ROOM_M;
const NORTH = Math.min(...WAY.map((p) => p[1])) - ROOM_M, SOUTH = Math.max(...WAY.map((p) => p[1])) + ROOM_M;
export const nearArguello = (x, z) => x >= WEST && x <= EAST && z >= NORTH && z <= SOUTH;

/** [x, z] stepped out behind the new kerb, or null when the point is not inside it. */
export function stepOut(x, z, back, corner = false) {
  if (!nearArguello(x, z)) return null;
  const at = besideArguello(x, z, corner), to = ARGUELLO.widthM / 2 + back;
  if (!at || at.d >= to || at.d > REACH_M) return null;
  const r2 = (v) => Math.round(v * 100) / 100;
  return [r2(x + at.nx * (to - at.d)), r2(z + at.nz * (to - at.d))];
}

/** The asphalt patch of each of Arguello's junctions, as street-widths.json lays it: { x, z, ring: [dx, dz, ...] } by node. */
const PATCHES = new Map(widthDetail.junctions.filter((j) => ARGUELLO.nodes.includes(j.id)).map((j) => [j.id, j]));
/** Whether a point stands on a junction's patch (its ring, relative to the node). */
export function onPatch(j, x, z) {
  const px = x - j.x, pz = z - j.z, r = j.ring;
  let inside = false;
  for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
    const [ax, az, bx, bz] = [r[i], r[i + 1], r[k], r[k + 1]];
    if ((az > pz) !== (bz > pz) && px < (bx - ax) * (pz - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
/** A corner post moved on, away from its node, until it stands POST_BACK_M clear of the junction's patch. */
function offPatch(node, x, z) {
  const j = PATCHES.get(node);
  if (!j) return null;
  const clear = (a, b) => !onPatch(j, a, b) && [0, 1, 2, 3, 4, 5, 6, 7].every((i) => !onPatch(j, a + POST_BACK_M * Math.cos(i * Math.PI / 4), b + POST_BACK_M * Math.sin(i * Math.PI / 4)));
  if (clear(x, z)) return null;
  const d = Math.hypot(x - j.x, z - j.z) || 1, ux = (x - j.x) / d, uz = (z - j.z) / d;
  for (let s = 0.1; s < 6; s += 0.1) if (clear(x + ux * s, z + uz * s)) return [Math.round((x + ux * s) * 100) / 100, Math.round((z + uz * s) * 100) / 100];
  return null;
}

const movePosts = (list, corner = false) => list?.map((r) => {
  // (a corner post of a cross street's own junction away from Arguello is not one of these: its node is not Arguello's)
  if (corner && !ARGUELLO.nodes.includes(r.node)) return r;
  let p = stepOut(r.x, r.z, POST_BACK_M, corner);
  if (corner) p = offPatch(r.node, ...(p ?? [r.x, r.z])) ?? p;
  return p ? { ...r, x: p[0], z: p[1] } : r;
});

/** Street detail ({ furniture, signs }) with Arguello's stop signs, signal poles, corner posts and kerb signs behind the new kerb. */
export function correctArguelloDetail(detail) {
  const out = { ...detail };
  if (detail.furniture) out.furniture = { ...detail.furniture, signals: movePosts(detail.furniture.signals), stopSigns: movePosts(detail.furniture.stopSigns) };
  if (detail.signs) out.signs = { ...detail.signs, corners: movePosts(detail.signs.corners, true), curb: movePosts(detail.signs.curb) };
  return out;
}

/**
 * street-trees.json rows ([id, x, z, class, height, ...]) with Arguello's kerb trees behind the new kerb: far enough
 * that the trunk envelope the game keeps off the asphalt (street-canopy/trunks.mjs) clears it. Rows are copied, not changed.
 */
export function correctArguelloTrees(rows, classes) {
  return rows.map((row) => {
    if (!nearArguello(row[1], row[2])) return row; // (before its trunk is worked out)
    const p = stepOut(row[1], row[2], Math.max(TREE_BACK_M, streetTrunkRadius(row, classes) + 0.15));
    return p ? [row[0], p[0], p[1], ...row.slice(3)] : row;
  });
}
