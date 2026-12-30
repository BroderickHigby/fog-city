// The Presidio's Lombard Gate (Lombard St at Lyon St), the post's "front door" since 1896. Issue #725, later parts.
//
// Sources (text; the photos are not reachable from the cloud):
// - NPS, "Lombard Gate" (nps.gov/places/000/lombard-gate.htm): restored sandstone gate posts; two cannons, war
//   trophies from Cuba (Spanish-American War), stand guard at the gates.
// - NPS, "Lombard Gate - Agraciado / Agrabiado: Presidio Cannons": bronze cannons outside the gate, a stone wall
//   and trees behind them.
// - San Francisco Chronicle, "Presidio gate's makeover restores 1896 look" (2009-08-04): four piers of Colusa
//   sandstone, 12-foot pillars flanking the roadway at Lombard and Lyon, four carvings on top of each (the bald
//   eagle facing outward on the two roadway piers, twin Victories facing each other across the road, Army branch
//   emblems on the two piers at the pedestrian walks), red, white and blue Presidio shields on the piers, white
//   glass globe lamps on top as in the 1930s.
//
// Frame: O is on the Lombard St centreline GATE_V metres west of its Lyon St junction (node n of edge c19486000).
// v runs along Lombard into the Presidio (west), u across it (+u to the south kerb). Units metres, headings as
// everywhere in the game (clockwise from north).
export const JUNCTION = Object.freeze([-4721.1, -328.4]);
export const TOWARD = Object.freeze([-4745.8, -325.9]); // next point of Lombard St (c19486000) inside the Presidio
export const ROAD_HALF = 5.7; // Lombard St, 11.4 m in the road table
export const GATE_V = 15;
export const WAKE_M = 650, HIDE_M = 800;

const dx = TOWARD[0] - JUNCTION[0], dz = TOWARD[1] - JUNCTION[1], L = Math.hypot(dx, dz);
/** Unit vector west along Lombard (v) and across it (u, toward the south kerb). */
export const ALONG = Object.freeze([dx / L, dz / L]);
export const ACROSS = Object.freeze([-dz / L, dx / L].map((c, i, a) => (a[1] < 0 ? -c : c)));
export const ORIGIN = Object.freeze([JUNCTION[0] + ALONG[0] * GATE_V, JUNCTION[1] + ALONG[1] * GATE_V]);
/** World (x, z) of gate point (u, v). */
export const gatePoint = (u, v) => [ORIGIN[0] + ACROSS[0] * u + ALONG[0] * v, ORIGIN[1] + ACROSS[1] * u + ALONG[1] * v];
/** Heading of the gate's outward face (toward the city, east): the way a visitor arriving from Lyon St looks is opposite. */
export const OUT_HEADING = Math.atan2(-ALONG[0], ALONG[1]);

// Piers: two big ones at the kerbs, two smaller ones past the sidewalks. Sizes in metres; `top` is the top of the
// carved block (12 ft is 3.66 m).
export const PIERS = Object.freeze([
  { id: 'road-north', u: -(ROAD_HALF + 0.85), side: 0.62, plinth: 0.78, shaft: 2.62, top: 3.66, road: true },
  { id: 'road-south', u: ROAD_HALF + 0.85, side: 0.62, plinth: 0.78, shaft: 2.62, top: 3.66, road: true },
  { id: 'walk-north', u: -(ROAD_HALF + 3.6), side: 0.46, plinth: 0.58, shaft: 2.2, top: 3.05, road: false },
  { id: 'walk-south', u: ROAD_HALF + 3.6, side: 0.46, plinth: 0.58, shaft: 2.2, top: 3.05, road: false },
]);
/** Low stone walls running out from the walk piers along the post's boundary (a stone wall stands behind the cannons). */
export const WALLS = Object.freeze([
  { id: 'wall-north', u0: -(ROAD_HALF + 4.1), u1: -(ROAD_HALF + 16), height: 0.95, half: 0.26 },
  { id: 'wall-south', u0: ROAD_HALF + 4.1, u1: ROAD_HALF + 16, height: 0.95, half: 0.26 },
]);
/** The two bronze cannons on their carriages, outside the gate, muzzles toward the city. */
/** A wall's steps: [u from, u to] pieces of about 2 m. */
export function wallSteps(w) {
  const n = Math.max(1, Math.round(Math.abs(w.u1 - w.u0) / 2));
  return Array.from({ length: n }, (_, i) => [w.u0 + ((w.u1 - w.u0) * i) / n, w.u0 + ((w.u1 - w.u0) * (i + 1)) / n]);
}
export const CANNONS = Object.freeze([
  { id: 'agraciado', u: -(ROAD_HALF + 8.6), v: -2.1 },
  { id: 'agrabiado', u: ROAD_HALF + 8.6, v: -2.1 },
]);
export const STONE = Object.freeze([0.74, 0.66, 0.53]); // Colusa sandstone, warm buff
export const STONE_DARK = Object.freeze([0.62, 0.55, 0.44]);
export const BRONZE = Object.freeze([0.42, 0.33, 0.17]);
export const WOOD = Object.freeze([0.32, 0.21, 0.12]);
export const IRON = Object.freeze([0.07, 0.07, 0.08]);
export const SHIELD = Object.freeze({ red: [0.72, 0.1, 0.1], white: [0.92, 0.92, 0.9], blue: [0.1, 0.17, 0.45] });
