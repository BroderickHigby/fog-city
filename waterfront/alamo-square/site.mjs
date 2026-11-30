// Alamo Square and Postcard Row (the Painted Ladies, 710 to 722 Steiner Street): survey and plan, no three.js.
//
// Frame: Fog City metres (src/geo/project.ts). Steiner Street runs from Grove (north) to Hayes (south) on the
// city's street graph (public/tiles/sf/roads.json, centreline nodes n Grove/Steiner and n Hayes/Steiner below).
// A lot is measured along that centreline (s, metres from the Grove node) and away from it (d, metres east).
// The house frame: X along the street toward Hayes, Y up, Z toward the street (west). Its origin is the lot's
// north front corner on the back of the sidewalk.
//
// Paint (v2): sampled on the sunlit siding, trim and gables of the 1 July 2022 photographs (muted: navy, olive tan,
// sage grey, golden cream, rose beige, grey blue, taupe; darker trim, red or gold accents).
// Lots: the city's building footprints (world.colliders.bin) projected on the centreline give each house its
// width and depth (tools/lots.ts in the asset-pass work folder). Order and paint: photographs of 1 July 2022
// (Dietmar Rabich, Wikimedia Commons, CC BY-SA 4.0, SOURCES.md). The row numbers rise to the north:
// 710 stands next to the apartment house on the Hayes corner, 722 (the Shannon-Kavanaugh house, 1892) holds
// the Grove corner.

/** Centreline nodes of Steiner Street at Grove and at Hayes (roads.json). */
export const GROVE_NODE = [-3463.9, 2103.3];
export const HAYES_NODE = [-3446.4, 2205.9];
const L = Math.hypot(HAYES_NODE[0] - GROVE_NODE[0], HAYES_NODE[1] - GROVE_NODE[1]);
/** Unit vector along Steiner, north to south. */
export const ALONG = [(HAYES_NODE[0] - GROVE_NODE[0]) / L, (HAYES_NODE[1] - GROVE_NODE[1]) / L];
/** Unit vector from the row toward the street (west). ALONG x up = TOWARD, so the house frame is right-handed. */
export const TOWARD = [-ALONG[1], ALONG[0]];
/** Centreline to the back of the east sidewalk: half of the 11 m carriageway and the 3 m walk (src/render/roads.ts). */
export const SIDEWALK_BACK = 8.5;

/** World [x, z] of a point s metres along Steiner from the Grove node and d metres east of the centreline. */
export function streetPoint(s, d) {
  return [GROVE_NODE[0] + ALONG[0] * s - TOWARD[0] * d, GROVE_NODE[1] + ALONG[1] * s - TOWARD[1] * d];
}

const hex = (s) => s;
/**
 * The row from north to south. s0/s1: the lot along the street; back: the rear wall, metres east of the
 * centreline; footprint: the city's footprint the house replaces. Paint: body, trim, accent, second accent,
 * sash, roof (sRGB). form: 'row' (the six Kavanaugh row houses) or 'corner' (722). porch: the side of the stair
 * as seen from the street. gable: the ornament in the front gable.
 */
export const HOUSES = Object.freeze([
  {
    address: '722 Steiner', footprint: '201006.0052851', s0: 8.4, s1: 17.85, back: 29.1, form: 'corner', built: 1892,
    porch: 'left', bay: 'square', gable: 'hip',
    paint: { body: hex('#36424e'), trim: hex('#e4e0d6'), accent: hex('#7a2f2b'), accent2: hex('#2a333f'), sash: hex('#ece9e0'), roof: hex('#6f6258'), door: hex('#8a2b25') },
  },
  {
    address: '720 Steiner', footprint: '201006.0110065', s0: 17.95, s1: 25.0, back: 26.1, form: 'row', built: 1894,
    porch: 'right', bay: 'angled', gable: 'panels', balcony: false,
    paint: { body: hex('#8c8063'), trim: hex('#d8ccad'), accent: hex('#4f4a35'), accent2: hex('#6c6247'), sash: hex('#3e3325'), roof: hex('#67655f'), door: hex('#4e3c2a') },
  },
  {
    address: '718 Steiner', footprint: '201006.0109792', s0: 25.1, s1: 32.1, back: 26.05, form: 'row', built: 1894,
    porch: 'left', bay: 'angled', gable: 'sunburst', balcony: true,
    paint: { body: hex('#8a8b7b'), trim: hex('#e8e3d4'), accent: hex('#475244'), accent2: hex('#a9a691'), sash: hex('#e8e3d4'), roof: hex('#58595a'), door: hex('#3a4637') },
  },
  {
    address: '716 Steiner', footprint: '201006.0112685', s0: 32.2, s1: 39.2, back: 26.8, form: 'row', built: 1895,
    porch: 'left', bay: 'angled', gable: 'triangles', balcony: false,
    paint: { body: hex('#c0a675'), trim: hex('#ece4cf'), accent: hex('#8e2a25'), accent2: hex('#6a4b38'), sash: hex('#ece4cf'), roof: hex('#74513f'), door: hex('#6e2a23') },
  },
  {
    address: '714 Steiner', footprint: '201006.0112735', s0: 39.3, s1: 46.3, back: 27.1, form: 'row', built: 1895,
    porch: 'left', bay: 'angled', gable: 'triangles', balcony: true,
    paint: { body: hex('#c3b2a6'), trim: hex('#ece0c8'), accent: hex('#6e3532'), accent2: hex('#9d8277'), sash: hex('#ece0c8'), roof: hex('#7a5040'), door: hex('#5e2a27') },
  },
  {
    address: '712 Steiner', footprint: '201006.0093068', s0: 46.4, s1: 53.4, back: 27.9, form: 'row', built: 1895,
    porch: 'left', bay: 'angled', gable: 'sunburst', balcony: true,
    paint: { body: hex('#8aa2a8'), trim: hex('#ecece6'), accent: hex('#37506a'), accent2: hex('#6f8593'), sash: hex('#ecece6'), roof: hex('#4c4f54'), door: hex('#2f4259') },
  },
  {
    address: '710 Steiner', footprint: '201006.0105612', s0: 53.5, s1: 60.6, back: 27.9, form: 'row', built: 1896,
    porch: 'left', bay: 'square', gable: 'lattice', balcony: false, tall: true,
    paint: { body: hex('#8b7c66'), trim: hex('#ebe2cf'), accent: hex('#b48c3f'), accent2: hex('#6d5f4c'), sash: hex('#ebe2cf'), roof: hex('#655b53'), door: hex('#5e4f3d') },
  },
]);

/** Footprints the row replaces (hidden near and far through main.js's replacedIds). */
export const REPLACED_IDS = Object.freeze(HOUSES.map((h) => h.footprint));

/** The house frame of one lot: origin (north front corner on the back of the sidewalk), width and depth. */
export function lotFrame(house) {
  const [x, z] = streetPoint(house.s0, SIDEWALK_BACK);
  return { x, z, width: house.s1 - house.s0, depth: house.back - SIDEWALK_BACK, along: ALONG, toward: TOWARD };
}

/** World [x, z] of a point in a lot's frame (lx along the street, lz toward the street). */
export function lotPoint(frame, lx, lz) {
  return [frame.x + frame.along[0] * lx + frame.toward[0] * lz, frame.z + frame.along[1] * lx + frame.toward[1] * lz];
}

// ---------------------------------------------------------------------------------------------------------
// The park: the block inside Steiner (east), Scott (west), Hayes (south) and Fulton (north). Corners are the
// street-graph junctions; the park edge is the back of each sidewalk (8.5 m from the centrelines).
export const CORNERS = Object.freeze({
  steinerFulton: [-3480.6, 1998.9],
  steinerHayes: [-3446.4, 2205.9],
  scottHayes: [-3737.0, 2252.5],
  scottFulton: [-3770.3, 2045.8],
});

/** The park ring (back of sidewalk), counter-clockwise from the Steiner and Fulton corner. */
export function parkRing(inset = SIDEWALK_BACK) {
  const c = CORNERS, order = [c.steinerFulton, c.steinerHayes, c.scottHayes, c.scottFulton];
  // Offset each side inward, then intersect neighbouring sides.
  const lines = order.map((a, i) => {
    const b = order[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    // Inward normal: the park centre is on this side.
    let nx = -dz / len, nz = dx / len;
    const cx = (c.steinerFulton[0] + c.scottHayes[0]) / 2, cz = (c.steinerFulton[1] + c.scottHayes[1]) / 2;
    if ((cx - a[0]) * nx + (cz - a[1]) * nz < 0) { nx = -nx; nz = -nz; }
    return { p: [a[0] + nx * inset, a[1] + nz * inset], d: [dx / len, dz / len] };
  });
  return lines.map((l, i) => {
    const m = lines[(i + 3) % 4];
    // Intersect m (previous side) and l.
    const den = m.d[0] * l.d[1] - m.d[1] * l.d[0];
    const t = ((l.p[0] - m.p[0]) * l.d[1] - (l.p[1] - m.p[1]) * l.d[0]) / den;
    return [m.p[0] + m.d[0] * t, m.p[1] + m.d[1] * t];
  });
}

/** The park in a unit square: u from Steiner (0) to Scott (1), v from Fulton (0) to Hayes (1). */
export function parkPoint(u, v, ring = parkRing()) {
  const [sf, sh, ch, cf] = ring;
  const top = [sf[0] + (cf[0] - sf[0]) * u, sf[1] + (cf[1] - sf[1]) * u];
  const bottom = [sh[0] + (ch[0] - sh[0]) * u, sh[1] + (ch[1] - sh[1]) * u];
  return [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v];
}

/** Bounds [x0, z0, x1, z1] of the park ring. */
export function parkBounds(ring = parkRing()) {
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}
