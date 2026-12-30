// The Chestnut Street stairway on Russian Hill and the steps at the end of Culebra Terrace: the plan, in metres.
// No three.js here, so the plan can be tested in node (chestnut-steps.spec-node.mjs).
//
// The real place (issue 692): Chestnut Street stops at Culebra Terrace, and a stairway of about 1915 climbs the last
// 70 ft to the dead-end stub of Chestnut west of Larkin Street, through a grove of Monterey and Canary Island pines.
// It is Y-shaped: one wide flight at the bottom, then a flight on each side that meets the stub's two sidewalks at the
// top. Culebra Terrace is a lane of small cottages that leaves Chestnut to the south and ends at a second set of steps
// up to Lombard Street. Sources: sfstairways.com (Chestnut Street between Culebra Terrace and Larkin Street) and
// Russian Hill Neighbors (Explore the hill, Chestnut Street Stairway Garden).
//
// The city's street records leave the stairway out (it is not a street): Chestnut St ends at node n50345000 just above
// Culebra Ter, and starts again at n50362000, the foot of the stub. The ground between them is the survey's, kept as
// it is by road-level/keeps.mjs GAPS, so the stairs lie on it. Nothing here moves the ground, the roads or a collider:
// a car still goes down the slope as before (fun first), and a walker climbs it as the ground lets him.

/** The foot (road end above Culebra Terrace) and the head (the stub's end) on Chestnut Street's centre line. */
export const FOOT = Object.freeze([-2509.35, -788.5]);
export const HEAD = Object.freeze([-2470.6, -793.8]);
const DX = HEAD[0] - FOOT[0], DZ = HEAD[1] - FOOT[1];
/** Metres from the foot to the head along the street. */
export const LENGTH = Math.hypot(DX, DZ);
/** Unit vector up the stairs (east, a little north) and the one to its left (north, a little west). */
export const ALONG = Object.freeze([DX / LENGTH, DZ / LENGTH]);
export const LEFT = Object.freeze([ALONG[1], -ALONG[0]]);

/** World x, z of a stairway position: u metres up from the foot, v metres to the north of the centre line. */
export function fromUV(u, v) {
  return [FOOT[0] + ALONG[0] * u + LEFT[0] * v, FOOT[1] + ALONG[1] * u + LEFT[1] * v];
}
/** Stairway position [u, v] of a world point. */
export function toUV(x, z) {
  const dx = x - FOOT[0], dz = z - FOOT[1];
  return [dx * ALONG[0] + dz * ALONG[1], dx * LEFT[0] + dz * LEFT[1]];
}

/** Depth of a tread (m): 28 cm, so the risers on this 1 in 2 slope come out near 15 to 18 cm. */
export const TREAD = 0.28;
/** The stub's roadway is 11 m wide on the centre line; its kerbs stand 5.5 m out. */
export const STUB_KERB = 5.5;
/**
 * The flights, each a band [u0, u1] x [v0, v1]. The houses stand 10.7 m to the north and 8.4 m to the south of the
 * centre line (their footprints in the city's buildings), so the stub's north sidewalk is the wider one.
 *  - wide: from the road end up the middle of the street;
 *  - split: two treads the whole width, where the wide flight turns into the two side flights;
 *  - north and south: up the line of the stub's sidewalks to its head.
 */
export const FLIGHTS = Object.freeze([
  { name: 'wide', u: [0.6, 13.8], v: [-2.7, 2.7] },
  { name: 'split', u: [13.8, 13.8 + 2 * TREAD], v: [-8.1, 8.8] },
  { name: 'north', u: [13.8 + 2 * TREAD, LENGTH + 0.4], v: [6.3, 8.8] },
  { name: 'south', u: [13.8 + 2 * TREAD, LENGTH + 0.4], v: [-8.1, -5.8] },
].map(Object.freeze));

/** Number of treads of a flight, and the band of tread k. */
export function treadsOf(flight) {
  return Math.max(1, Math.round((flight.u[1] - flight.u[0]) / TREAD));
}
export function treadBand(flight, k) {
  const n = treadsOf(flight), d = (flight.u[1] - flight.u[0]) / n;
  return [flight.u[0] + k * d, flight.u[0] + (k + 1) * d];
}

/** Handrails: [v, u0, u1] lines 0.95 m over the treads, on both edges of each flight and down the middle of the wide one. */
export const RAILS = Object.freeze([
  [-2.6, 0.6, 13.8], [0, 0.6, 13.8], [2.6, 0.6, 13.8],
  [6.4, 14.5, LENGTH + 0.4], [8.7, 14.5, LENGTH + 0.4],
  [-8.0, 14.5, LENGTH + 0.4], [-5.9, 14.5, LENGTH + 0.4],
].map(Object.freeze));
/** The guard rail across the stub's dead end, between the two side flights, over the pines below. */
export const GUARD = Object.freeze({ u: LENGTH + 0.25, v: [-5.6, 6.2] });

/**
 * The planted beds of the stairway garden beside the wide flight, up to the house fronts and the side flights:
 * [u0, u1, v0, v1]. The pines stand in the middle of the slope above the split, as the city's street trees put them.
 */
export const BEDS = Object.freeze([
  [0.9, 13.4, 3.0, 8.2], [0.9, 13.4, -7.4, -3.0],
  [15.0, 30.0, 4.4, 6.0], [15.0, 30.0, -5.6, -4.0],
].map(Object.freeze));

// ---- Culebra Terrace's steps up to Lombard Street ----

/** Culebra Terrace's south end (its street record ends at n50370000) and the Lombard Street sidewalk above it. The
 *  steps climb through the gap between the two houses there (city footprints), 1.4 m wide. */
export const CULEBRA_STEPS = Object.freeze({
  foot: Object.freeze([-2508.8, -716.0]),
  head: Object.freeze([-2506.8, -690.4]),
  half: 0.7,
  tread: 0.34,
});

// ---- The treads on the ground (pure: the builder and the tests share it) ----

/** A frame for a straight run of steps: world point of (u up the steps, v to the left). */
export function frameOf(foot, head) {
  const dx = head[0] - foot[0], dz = head[1] - foot[1], len = Math.hypot(dx, dz), a = [dx / len, dz / len], l = [a[1], -a[0]];
  return { len, along: a, left: l, at: (u, v) => [foot[0] + a[0] * u + l[0] * v, foot[1] + a[1] * u + l[1] * v] };
}
/** The Chestnut stairway's frame (fromUV above, as a frame). */
export const CHESTNUT = Object.freeze({ ...frameOf(FOOT, HEAD), at: fromUV });
/** Culebra Terrace's steps as one flight in their own frame. */
export const CULEBRA = (() => {
  const f = frameOf(CULEBRA_STEPS.foot, CULEBRA_STEPS.head);
  return Object.freeze({ ...f, flight: Object.freeze({ name: 'culebra', u: [0, f.len], v: [-CULEBRA_STEPS.half, CULEBRA_STEPS.half] }) });
})();

/** Lift of a tread over the highest ground under it (m), so the concrete never dips into the survey's slope. */
export const TREAD_LIFT = 0.03;

/** Where the slope also falls across a flight, its high edge is cut into the ground by up to this much (m), as real
 *  steps are set into a hillside; the skirt on the low edge covers the rest. */
export const EDGE_CUT = 0.1;
/**
 * The treads of a flight on the ground: [{ k, u0, u1, v0, v1, y }]. A tread is level; its top is the highest ground
 * along its middle (or at its edges less EDGE_CUT) plus TREAD_LIFT, and never lower than the tread below it (so a
 * rise is never negative).
 */
export function treads(ground, frame, flight, depth = TREAD) {
  const n = Math.max(1, Math.round((flight.u[1] - flight.u[0]) / depth)), d = (flight.u[1] - flight.u[0]) / n, out = [];
  const [v0, v1] = flight.v, vs = [v0, (v0 + v1) / 2, v1];
  let below = -Infinity;
  for (let k = 0; k < n; k++) {
    const u0 = flight.u[0] + k * d, u1 = u0 + d;
    let middle = -Infinity, edge = -Infinity;
    for (const u of [u0, (u0 + u1) / 2, u1]) for (const v of vs) {
      const g = ground(...frame.at(u, v));
      if (v === vs[1]) middle = Math.max(middle, g); else edge = Math.max(edge, g);
    }
    const y = Math.max(Math.max(middle, edge - EDGE_CUT) + TREAD_LIFT, below);
    out.push({ k, u0, u1, v0, v1, y });
    below = y;
  }
  return out;
}
/** Height of the tread of a flight under stairway position u (the nearest tread at the ends). */
export function treadHeightAt(list, u) {
  for (const t of list) if (u >= t.u0 && u < t.u1) return t.y;
  return u < list[0].u0 ? list[0].y : list.at(-1).y;
}
