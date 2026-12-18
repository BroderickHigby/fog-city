// Fort Point (Fort Winfield Scott, 1853–1861): the surveyed site, in the game's local metres.
// Pure data and plane geometry; no three.js (the sim world and the node specs import it).
//
// Sources (README.md has the full list and the reasoning):
//  - Footprint: DataSF Building Footprints record 201006.0000856, exactly as the shipped
//    collider pack carries it. Its 17 edges match the face lengths of the NPS Fort Point
//    Historic Structure Report (2006, "Physical Description") to about 1 m each.
//  - Plan inside the walls (parade, gallery, stair towers): the NPS site plan reproduced in the
//    same report (p. 130), fitted to the footprint corners.
//  - Heights: the report's section I-J (p. 132), scaled by its stair counts (19 and 20 granite
//    steps of 8 in. per tier); HABS CA-1239 photographs 13 and 16 for the gorge front.
//
// Frame: the fort plan is drawn in (u, v). u runs along the gorge (land front) from its
// south-west end P11 to its north-east end P12; v runs from the gorge toward the channel
// front. toWorld/toFort convert. (u, v) is a mirror image of (east, south), so a polygon's
// winding flips between the two frames.

/** The two baked GIS records this site replaces (podium and its LiDAR "tower"). */
export const FORT_POINT_SOURCE_IDS = Object.freeze(['201006.0000856', '201006.0000856-tower']);

/**
 * The records as the shipped pack has them (public/tiles/sf/t-15_-4.collider.json). The far
 * skyline filter needs them before the collider tile loads; the spec checks them against the
 * pack, so a rebuilt pack that moves them fails loudly.
 */
export const FORT_POINT_SOURCE_RECORDS = Object.freeze([
  Object.freeze({
    id: '201006.0000856',
    footprint: Object.freeze([
      [-7312.13, -1705.98], [-7321.01, -1699.98], [-7332.63, -1705.76], [-7336.8, -1705.62],
      [-7372.61, -1681.47], [-7381.33, -1686.52], [-7385.33, -1685.28], [-7388.67, -1678.07],
      [-7387.53, -1674.17], [-7378.11, -1669.61], [-7375.36, -1630.42], [-7370.02, -1627.88],
      [-7311.4, -1666.96], [-7313.13, -1688.43], [-7304.25, -1694.45], [-7303.43, -1698.42],
      [-7308.18, -1705.34],
    ].map((p) => Object.freeze(p))),
    baseY: 4.71,
    topY: 20.42,
  }),
  Object.freeze({
    id: '201006.0000856-tower',
    footprint: Object.freeze([
      [-7351.17, -1648.54], [-7323.74, -1666.82], [-7342.02, -1694.25], [-7369.45, -1675.97],
    ].map((p) => Object.freeze(p))),
    baseY: 4.71,
    topY: 69.32,
  }),
]);

/** The fort's outer footprint (world x, z), the podium record's ring unchanged. */
export const FOOTPRINT = FORT_POINT_SOURCE_RECORDS[0].footprint;

// Frame: P11 is the gorge's south-west end, P12 its north-east end.
const P11 = FOOTPRINT[11], P12 = FOOTPRINT[12];
const GORGE_M = Math.hypot(P12[0] - P11[0], P12[1] - P11[1]);
const U = Object.freeze([(P12[0] - P11[0]) / GORGE_M, (P12[1] - P11[1]) / GORGE_M]);
const V = Object.freeze([U[1], -U[0]]);

export const FRAME = Object.freeze({
  /** World (x, z) of u = v = 0. */
  origin: Object.freeze([P11[0], P11[1]]),
  /** World direction of +u (along the gorge, toward the east bastion). */
  u: U,
  /** World direction of +v (from the gorge toward the channel front). */
  v: V,
  gorgeM: GORGE_M,
});

/** (u, v) to world [x, z]. */
export function toWorld(u, v) {
  return [P11[0] + u * U[0] + v * V[0], P11[1] + u * U[1] + v * V[1]];
}

/** World (x, z) to [u, v]. */
export function toFort(x, z) {
  const dx = x - P11[0], dz = z - P11[1];
  return [dx * U[0] + dz * U[1], dx * V[0] + dz * V[1]];
}

/** The footprint in (u, v). */
export const OUTLINE = Object.freeze(FOOTPRINT.map(([x, z]) => Object.freeze(toFort(x, z))));

/**
 * Heights, metres above FLOOR_Y (the parade and first-tier floor). FLOOR_Y sits 5 cm over the
 * highest shipped ground sample inside the parade, so the drawn courtyard covers the terrain.
 */
export const FLOOR_Y = 5.15;
export const LEVELS = Object.freeze({
  /** Bottom of the granite foundation: below every ground sample along the walls. */
  footing: -4.2,
  /** Top of the visible granite foundation course. */
  plinth: 0.45,
  /** Casemate tier floors (19 and 20 granite steps of 8 in. per tier). */
  tiers: Object.freeze([0, 3.96, 7.98]),
  /** Seaward barbette deck (the terreplein over the third tier). */
  barbette: 13.4,
  /** Granite cordon (the continuous dripstone course). */
  cordon: Object.freeze([12.7, 13.05]),
  /** Seaward parapet top: 48.8 ft over the first tier (section I-J). */
  parapet: 14.9,
  /** Barbette over the gorge, raised above the seaward deck (HSR, barbette tier). */
  gorgeDeck: 15.1,
  /** Gorge parapet top: the land front is the tallest wall (HABS photo 13; LiDAR podium median 15.3 m). */
  gorgeParapet: 16.6,
  /** Parapet thickness, 6 ft. */
  parapetThick: 1.83,
});

/**
 * The gorge block runs from the land front to the colonnade (v = GORGE_V); the barracks wall
 * faces the parade at GALLERY_V, with the iron gallery between the two.
 */
export const GORGE_V = 15.0;
export const GALLERY_V = 12.6;

/** The parade (courtyard) at the colonnade and arcade faces, (u, v). */
export const PARADE = Object.freeze([
  [19.6, 15.0], [69.0, 15.0], [68.3, 37.8], [40.1, 36.9], [19.4, 23.5], [16.6, 18.2],
].map((p) => Object.freeze(p)));

/** Circular granite stair towers (HSR "Stairs"); #2 carries the Fort Point Light. */
export const STAIR_TOWERS = Object.freeze([
  Object.freeze({ id: 'stair-1', u: 15.6, v: 14.9, r: 2.6, top: 'penthouse', sides: 10 }),
  Object.freeze({ id: 'stair-2', u: 29.23, v: 31.17, r: 2.6, top: 'lighthouse' }),
  Object.freeze({ id: 'stair-3', u: 69.8, v: 25.6, r: 2.6, top: 'penthouse', sides: 9 }),
]);

/**
 * The sally port (only entrance), slightly right of the gorge's centre seen from the lot:
 * 14 of the 23 upper windows lie to its left and 9 to its right (HABS photos 13 and 16).
 */
export const SALLY_PORT_U = 42.1;

/** Fort Point Light (1864) and the 64 ft flagpole, (u, v) and height above FLOOR_Y. */
export const LIGHTHOUSE = Object.freeze({ u: 29.23, v: 31.17, base: 13.65, top: 21.9 });
export const FLAGPOLE = Object.freeze({ u: 67.75, v: 37.25, base: 7.98, top: 27.5 });

/**
 * Top of the outer wall along each footprint edge i (from FOOTPRINT[i] to FOOTPRINT[i + 1]),
 * as [fromFraction, top] steps. Unlisted edges are seaward faces at LEVELS.parapet.
 * The east face steps down 2 ft toward its bastion; the west face steps down in six steps
 * from the gorge to the north (HSR, exterior elevations).
 */
export function edgeTops(i) {
  const g = LEVELS.gorgeParapet, s = LEVELS.parapet;
  if (i === 10 || i === 11) return [[0, g]];
  if (i === 12) return [[0, g], [0.42, g - 0.6]];
  if (i === 9) {
    const end = gorgeFraction(9), steps = [];
    for (let k = 0; k < 6; k++) steps.push([(end * k) / 6, s + k * 0.25]);
    steps.push([end, g]);
    return steps;
  }
  return [[0, s]];
}

/** Where the gorge block (v < GORGE_V) starts or ends along edge 9 or 12, as a fraction. */
function gorgeFraction(i) {
  const [, va] = OUTLINE[i], [, vb] = OUTLINE[(i + 1) % OUTLINE.length];
  return Math.min(1, Math.max(0, (GORGE_V - va) / (vb - va)));
}

/** Barbette deck height at (u, v): the raised gorge section or the seaward deck. */
export function deckAt(u, v) {
  const inGallery = u > PARADE[0][0] && u < PARADE[1][0] && v > GALLERY_V;
  return v < GORGE_V && !inGallery ? LEVELS.gorgeDeck : LEVELS.barbette;
}

// ---------- plane geometry ----------

export function signedArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

export function pointInRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from (x, y) to the ring's boundary. */
export function ringDistance(ring, x, y) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

/** The ring moved inward by d (mitred corners). Works on either winding. */
export function insetRing(ring, d) {
  const sign = signedArea(ring) > 0 ? 1 : -1, n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
    const e0 = norm([c[0] - p[0], c[1] - p[1]]), e1 = norm([q[0] - c[0], q[1] - c[1]]);
    // Inward normals: left of the edge for a positive (counter-clockwise) ring.
    const n0 = [-e0[1] * sign, e0[0] * sign], n1 = [-e1[1] * sign, e1[0] * sign];
    const a0 = [p[0] + n0[0] * d, p[1] + n0[1] * d], a1 = [c[0] + n1[0] * d, c[1] + n1[1] * d];
    const hit = intersectLines(a0, e0, a1, e1);
    out.push(hit ?? [c[0] + n1[0] * d, c[1] + n1[1] * d]);
  }
  return out;
}

function norm([x, y]) {
  const l = Math.hypot(x, y);
  return [x / l, y / l];
}

function intersectLines(p, r, q, s) {
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / den;
  return [p[0] + r[0] * t, p[1] + r[1] * t];
}

/**
 * Clip a ring to the half-plane v >= at (keep 'above') or v <= at (keep 'below').
 * The cut line crosses the fort's rings twice, so the result is one ring.
 */
export function clipRingV(ring, at, keep) {
  const inside = (p) => (keep === 'above' ? p[1] >= at : p[1] <= at);
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (at - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, at]);
    }
  }
  return out;
}

/**
 * Replace a ring's run along the line v = at between the two cut points with a detour.
 * `detour` lists points in ascending u; it is reversed as the ring's direction needs.
 */
export function detourOnCut(ring, at, detour) {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    if (Math.abs(a[1] - at) > 1e-9 || Math.abs(b[1] - at) > 1e-9) continue;
    const path = a[0] < b[0] ? detour : [...detour].reverse();
    return [...ring.slice(0, i + 1), ...path, ...ring.slice(i + 1)];
  }
  throw new Error(`detourOnCut: no edge along v = ${at}`);
}

// ---------- collision parts ----------

const gorgeEdgeU = (i) => {
  // The footprint edge i where it crosses v = GORGE_V.
  const [ua, va] = OUTLINE[i], [ub, vb] = OUTLINE[(i + 1) % OUTLINE.length];
  return ua + ((ub - ua) * (GORGE_V - va)) / (vb - va);
};

/**
 * The authored collision parts in (u, v) with heights over FLOOR_Y. Together they cover the
 * surveyed footprint exactly; the parade is a low slab, so footprint masks (lawns, signal
 * poles) still see one solid site.
 */
export function partOutlines() {
  const o = OUTLINE, wU = gorgeEdgeU(9), eU = gorgeEdgeU(12);
  const [pa, pb, pc, pd, pe, pf] = PARADE;
  const nwAt = (u) => {
    const [ua, va] = o[3], [ub, vb] = o[4];
    return va + ((vb - va) * (u - ua)) / (ub - ua);
  };
  return [
    { id: 'fort-point:gorge', label: 'gorge and barracks', top: LEVELS.gorgeParapet,
      ring: [o[11], o[12], [eU, GORGE_V], [wU, GORGE_V], o[10]] },
    { id: 'fort-point:east-casemates', label: 'east casemates and bastion', top: LEVELS.parapet,
      ring: [pb, [eU, GORGE_V], o[13], o[14], o[15], o[16], o[0], o[1], o[2], o[3], [pc[0], nwAt(pc[0])], pc] },
    { id: 'fort-point:west-casemates', label: 'channel and west casemates, west bastion', top: LEVELS.parapet,
      ring: [pc, [pc[0], nwAt(pc[0])], o[4], o[5], o[6], o[7], o[8], o[9], [wU, GORGE_V], pa, pf, pe, pd] },
    { id: 'fort-point:parade', label: 'parade ground', top: 0.05, ring: PARADE },
  ];
}

/**
 * Collision parts as BuildingCollider records (world x, z): from the source podium's street
 * level `baseY` up to each part's top. The tile index needs nothing else.
 */
export function fortPointColliders(baseY = FORT_POINT_SOURCE_RECORDS[0].baseY) {
  return partOutlines().map((p) => ({
    id: p.id,
    footprint: p.ring.map(([u, v]) => {
      const [x, z] = toWorld(u, v);
      return [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000];
    }),
    baseY,
    topY: Math.round((FLOOR_Y + p.top) * 1000) / 1000,
  }));
}

/** World point helpers for cameras, QA and neighbouring layers. */
export const FORT_POINT_SPOTS = Object.freeze({
  lighthouse: Object.freeze([...toWorld(LIGHTHOUSE.u, LIGHTHOUSE.v), FLOOR_Y + LIGHTHOUSE.top]),
  flagpole: Object.freeze([...toWorld(FLAGPOLE.u, FLAGPOLE.v), FLOOR_Y + FLAGPOLE.top]),
  sallyPort: Object.freeze([...toWorld(SALLY_PORT_U, 0), FLOOR_Y]),
  parade: Object.freeze([...toWorld(44, 26), FLOOR_Y]),
});
