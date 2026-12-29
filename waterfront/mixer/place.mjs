// The mixer's place (waterfront/mixer): the Great Meadow at Upper Fort Mason, on the flat irrigated lawn inside the
// meadow's paths (waterfront/landscape/fort-mason draws its turf). An evening mixer stands there: a bar tent, a
// coffee cart, a photo wall, hedge planters, high-top tables and patio heaters, all built in code (props.js). The
// player parks on Laguna St (or any street near), walks in to the bar, and slips back out to the cab.
//
// Everything here is plain data in the city's frame (metres, +x east, +z south, origin at the Ferry Building) and
// checked on the real city in place.spec-node.mjs: on the meadow, on gentle ground, clear of the buildings, inside
// the Marina district, far from the park-life groups on Marina Green and from the pitch window's east end.
//
// Props are boxes turned by `a` (radians, from +x toward +z: the box's u axis) with half sizes hu (along u) and hv
// (along v), or circles (r). `cover`: tall enough to hide a standing person (a guest cannot see through it). Every
// prop is an obstacle for the guests (they walk round it); the player's walker meets none of them until the game
// adds the mixer's obstacles to the walker's list (see index.js obstacles()).
// Pure: no DOM, no three.js.

export const PLACE = Object.freeze({ name: 'Great Meadow', area: 'Fort Mason', district: 'Marina', street: 'Laguna St' });

/** The bar in the tent: the run starts here (within START_REACH_M). */
export const BAR = Object.freeze({ x: -3255.6, z: -1045 });
/** The tent's middle (the bar stands inside it, against its west wall). */
export const TENT = Object.freeze({ x: -3255, z: -1045 });
/** Where to park: Laguna St at the meadow's west edge, the northbound kerb lane, 4.2 m from the center line (the first note and the Career page suggest it). */
export const PARK = Object.freeze({ x: -3370.09, z: -1047.26, heading: -0.1568 });

const box = (id, kind, x, z, a, hu, hv, h, cover) => Object.freeze({ id, kind, shape: 'box', x, z, a, hu, hv, h, cover });
const disc = (id, kind, x, z, r, h) => Object.freeze({ id, kind, shape: 'disc', x, z, r, h, cover: false });

// The tent: 3.6 m square, walls on its west, north and south sides (a bar's back and sides), open to the east.
const T_HALF = 1.8, WALL = 0.05;
export const TENT_SIZE = Object.freeze({ half: T_HALF, wall: 2.1, peak: 2.9 });

/** Every prop. Walls of the tent are three thin boxes (cover); the counter inside is low (no cover). */
export const PROPS = Object.freeze([
  box('tent-w', 'tent-wall', TENT.x - T_HALF, TENT.z, 0, WALL, T_HALF, 2.1, true),
  box('tent-n', 'tent-wall', TENT.x, TENT.z - T_HALF, 0, T_HALF, WALL, 2.1, true),
  box('tent-s', 'tent-wall', TENT.x, TENT.z + T_HALF, 0, T_HALF, WALL, 2.1, true),
  box('counter', 'counter', TENT.x - 1.25, TENT.z, 0, 0.3, 1.25, 1.05, false),
  box('cart', 'cart', -3270, -1063.5, 0, 1.3, 0.7, 2.2, true),
  box('photo', 'photo-wall', -3279, -1045, 0, 0.18, 1.7, 2.3, true),
  box('hedge-nw', 'hedge', -3269, -1027.5, 0, 1.3, 0.35, 1.8, true),
  box('hedge-w-n', 'hedge', -3287, -1031, 0, 0.35, 1.3, 1.8, true),
  box('hedge-w-s', 'hedge', -3287, -1059, 0, 0.35, 1.3, 1.8, true),
  box('hedge-se', 'hedge', -3240, -1062.5, 0, 1.3, 0.35, 1.8, true),
  box('hedge-ne', 'hedge', -3240, -1027.5, 0, 1.3, 0.35, 1.8, true),
  box('checkin', 'checkin', -3295.2, -1046.5, Math.PI / 2, 0.8, 0.3, 0.75, false),
  disc('t1', 'table', -3263, -1037, 0.35, 1.1),
  disc('t2', 'table', -3263, -1053, 0.35, 1.1),
  disc('t3', 'table', -3247, -1037, 0.35, 1.1),
  disc('t4', 'table', -3247, -1053, 0.35, 1.1),
  disc('t5', 'table', -3269, -1045, 0.35, 1.1),
  disc('t6', 'table', -3281, -1055, 0.35, 1.1),
  disc('t7', 'table', -3281, -1035, 0.35, 1.1),
  disc('t8', 'table', -3255, -1066, 0.35, 1.1),
  disc('t9', 'table', -3255, -1024, 0.35, 1.1),
  disc('t10', 'table', -3235, -1045, 0.35, 1.1),
  disc('heat-1', 'heater', -3251, -1040.5, 0.25, 2.3),
  disc('heat-2', 'heater', -3251, -1049.5, 0.25, 2.3),
  disc('heat-3', 'heater', -3272, -1037, 0.25, 2.3),
  disc('heat-4', 'heater', -3272, -1053, 0.25, 2.3),
]);
export const propById = (id) => PROPS.find((p) => p.id === id) ?? null;

/**
 * The lawn the guests keep to (a ring, clockwise on the map): the flat oval inside the meadow's paths and its west
 * slope down toward Laguna St. A guest never steps off it, so a player off the lawn cannot be cornered.
 */
export const LAWN = Object.freeze([
  [-3300, -1076], [-3282, -1094], [-3252, -1102], [-3218, -1104], [-3196, -1092], [-3186, -1062], [-3186, -1018],
  [-3196, -994], [-3222, -986], [-3262, -986], [-3292, -990], [-3322, -986], [-3346, -992], [-3352, -1018],
  [-3350, -1036], [-3336, -1052], [-3316, -1066],
].map((p) => Object.freeze(p)));

/** Where a group may stand: round a high-top table (`table`), or in the open. `side`: the side of the bar it is on. */
export const GROUP_SPOTS = Object.freeze([
  { id: 'g-t1', table: 't1' }, { id: 'g-t2', table: 't2' }, { id: 'g-t3', table: 't3' }, { id: 'g-t4', table: 't4' },
  { id: 'g-t5', table: 't5' }, { id: 'g-t6', table: 't6' }, { id: 'g-t7', table: 't7' }, { id: 'g-t8', table: 't8' },
  { id: 'g-t9', table: 't9' }, { id: 'g-t10', table: 't10' },
  // (in front of the photo wall: a group having its picture taken; on the open lawn south and north of the venue)
  { id: 'g-photo', x: -3275.4, z: -1045 },
  { id: 'g-south', x: -3262, z: -1010 },
  { id: 'g-north', x: -3258, z: -1086 },
  { id: 'g-west', x: -3306, z: -1030 },
].map((s) => {
  const t = s.table ? propById(s.table) : null;
  return Object.freeze({ id: s.id, x: t ? t.x : s.x, z: t ? t.z : s.z, table: s.table ?? null });
}));

/** Loops a roaming guest walks (a drink in hand), stopping at each corner for a look round. */
export const ROAMS = Object.freeze([
  { id: 'r-south', points: [[-3251.5, -1045], [-3246, -1058], [-3262, -1069], [-3276, -1067], [-3276.5, -1052], [-3265.5, -1047.5]] },
  { id: 'r-north', points: [[-3251.5, -1045], [-3245, -1031], [-3258, -1021], [-3276, -1024], [-3276.5, -1038], [-3265.5, -1042.5]] },
  { id: 'r-west', points: [[-3274, -1060], [-3292, -1068], [-3300, -1046], [-3292, -1024], [-3274, -1030], [-3276.5, -1050]] },
].map((r) => Object.freeze({ id: r.id, points: Object.freeze(r.points.map((p) => Object.freeze(p))) })));

/** The check-in desk's host: stands behind the desk, looks out along the entrance path, then back at the party. */
export const HOST = Object.freeze({ x: -3294.2, z: -1046.5, out: (3 * Math.PI) / 2 + 0.12, in: Math.PI / 2 });

/**
 * The lawn's four sides as seen from the bar (compass bearings, radians): on the side of the cab, a late arrival
 * walks in from the edge to the bar, and someone paces on a phone call between the venue and the edge.
 */
export const SIDES = Object.freeze([
  { id: 'west', bearing: (3 * Math.PI) / 2, late: [[-3348, -1030], [-3322, -1040], [-3300, -1049], [-3270, -1047.5], [-3252.5, -1045]],
    pace: [[-3318, -1026], [-3322, -1058]] },
  { id: 'south', bearing: Math.PI, late: [[-3240, -990], [-3246, -1015], [-3250, -1033], [-3252.5, -1043]],
    pace: [[-3274, -1004], [-3244, -1000]] },
  { id: 'north', bearing: 0, late: [[-3234, -1100], [-3242, -1078], [-3250, -1056], [-3252.5, -1047]],
    pace: [[-3266, -1090], [-3238, -1092]] },
  { id: 'east', bearing: Math.PI / 2, late: [[-3190, -1050], [-3215, -1048], [-3236, -1046], [-3252, -1045]],
    pace: [[-3206, -1062], [-3206, -1030]] },
].map((s) => Object.freeze({ id: s.id, bearing: s.bearing, late: Object.freeze(s.late.map((p) => Object.freeze(p))), pace: Object.freeze(s.pace.map((p) => Object.freeze(p))) })));

// ------------------------------------------------------------------ geometry the rules share

/** Point in ring (even-odd). */
export function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
// (the lawn as flat numbers and its box: onLawn runs a few dozen times a step)
const LAWN_X = Float64Array.from(LAWN, (p) => p[0]), LAWN_Z = Float64Array.from(LAWN, (p) => p[1]);
/** The lawn's box: [west, east, north, south] (x0, x1, z0, z1). */
export const LAWN_BOX = Object.freeze([Math.min(...LAWN_X), Math.max(...LAWN_X), Math.min(...LAWN_Z), Math.max(...LAWN_Z)]);
export function onLawn(x, z) {
  if (x < LAWN_BOX[0] || x > LAWN_BOX[1] || z < LAWN_BOX[2] || z > LAWN_BOX[3]) return false;
  let inside = false;
  for (let i = 0, j = LAWN_X.length - 1; i < LAWN_X.length; j = i++) {
    const zi = LAWN_Z[i], zj = LAWN_Z[j];
    if ((zi > z) !== (zj > z) && x < ((LAWN_X[j] - LAWN_X[i]) * (z - zi)) / (zj - zi) + LAWN_X[i]) inside = !inside;
  }
  return inside;
}

/** The nearest point of the lawn's edge to (x, z): [x, z]. */
export function lawnEdgePoint(x, z) {
  let best = null, bd = Infinity;
  for (let i = 0; i < LAWN.length; i++) {
    const [ax, az] = LAWN[i], [bx, bz] = LAWN[(i + 1) % LAWN.length];
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const px = ax + dx * t, pz = az + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bd) { bd = d; best = [px, pz]; }
  }
  return best;
}

/** A prop's footprint in its own frame: (x, z) -> [u, v]. */
function local(p, x, z) {
  const c = Math.cos(p.a), s = Math.sin(p.a), dx = x - p.x, dz = z - p.z;
  return [dx * c + dz * s, -dx * s + dz * c];
}

/** Is (x, z) inside prop `p` grown by `pad` metres? */
export function insideProp(p, x, z, pad = 0) {
  if (p.shape === 'disc') return (x - p.x) ** 2 + (z - p.z) ** 2 < (p.r + pad) ** 2;
  const [u, v] = local(p, x, z);
  return Math.abs(u) < p.hu + pad && Math.abs(v) < p.hv + pad;
}

/** Does the segment (ax, az)-(bx, bz) cross prop `p` grown by `pad`? (slab test on the box; distance test on a disc) */
export function segmentHitsProp(p, ax, az, bx, bz, pad = 0) {
  if (p.shape === 'disc') {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
    return (ax + dx * t - p.x) ** 2 + (az + dz * t - p.z) ** 2 < (p.r + pad) ** 2;
  }
  const [au, av] = local(p, ax, az), [bu, bv] = local(p, bx, bz);
  const du = bu - au, dv = bv - av, hu = p.hu + pad, hv = p.hv + pad;
  let t0 = 0, t1 = 1;
  for (const [o, d, h] of [[au, du, hu], [av, dv, hv]]) {
    if (Math.abs(d) < 1e-12) { if (o < -h || o > h) return false; continue; }
    let ta = (-h - o) / d, tb = (h - o) / d;
    if (ta > tb) { const q = ta; ta = tb; tb = q; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}

/** The point of prop `p` grown by `pad` nearest to (x, z) pushed out of it: [x, z] (unchanged when outside). */
export function pushOut(p, x, z, pad) {
  if (p.shape === 'disc') {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), r = p.r + pad;
    if (d >= r) return null;
    if (d < 1e-6) return [p.x + r, p.z];
    return [p.x + (dx / d) * r, p.z + (dz / d) * r];
  }
  const [u, v] = local(p, x, z), hu = p.hu + pad, hv = p.hv + pad;
  if (Math.abs(u) >= hu || Math.abs(v) >= hv) return null;
  let nu = u, nv = v;
  if (hu - Math.abs(u) < hv - Math.abs(v)) nu = Math.sign(u || 1) * hu; else nv = Math.sign(v || 1) * hv;
  const c = Math.cos(p.a), s = Math.sin(p.a);
  return [p.x + nu * c - nv * s, p.z + nu * s + nv * c];
}

/** The corners of a box prop grown by `pad` (or 8 points round a disc): [[x, z], ...]. */
export function corners(p, pad = 0) {
  if (p.shape === 'disc') {
    const r = (p.r + pad) / Math.cos(Math.PI / 8);
    return Array.from({ length: 8 }, (_, i) => [p.x + Math.cos((i * Math.PI) / 4) * r, p.z + Math.sin((i * Math.PI) / 4) * r]);
  }
  const c = Math.cos(p.a), s = Math.sin(p.a), hu = p.hu + pad, hv = p.hv + pad;
  return [[hu, hv], [-hu, hv], [-hu, -hv], [hu, -hv]].map(([u, v]) => [p.x + u * c - v * s, p.z + u * s + v * c]);
}

/** The cover props (tall: they hide a standing person). */
export const COVER = Object.freeze(PROPS.filter((p) => p.cover));
