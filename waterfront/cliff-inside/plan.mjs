// The rooms of the 1896 Cliff House, in the hotel's own frame (../sutro-baths/site.mjs): +u toward Point Lobos
// Avenue, +v south, meters, heights over the veranda. The walls stand just inside the drawn outside, and every
// window is one of the outside's. Plans of the lost building are few: which room lies where is our own reading.
export const FLOOR = .21, CEILING = 3.62, UP = 4.22, UP_CEILING = 7.75, TOWER = 16.6, TOWER_CEILING = 20.25;
export const U = 11.78, V = 20.78, BAY = 13.8;
export const rect = (u0, v0, u1, v1) => [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
const TURRET = { u: 10.99, v: 19.58, half: 2.42 };
const turret = (su, sv) => Array.from({ length: 8 }, (_, i) => {
  const a = ((i + .5) * Math.PI) / 4, r = TURRET.half / Math.cos(Math.PI / 8);
  return [su * TURRET.u + r * Math.sin(a), sv * TURRET.v + r * Math.cos(a)];
}).reverse();

/** Outlines that belong together are one room: the first is its body, the rest its bays and turrets. */
export const ROOMS = [
  { id: 'hall', floor: FLOOR, ceiling: UP_CEILING, middle: [5.6, 0], rings: [rect(-1, -5, U, 5), rect(11.5, -3.4, BAY, 3.4)] },
  { id: 'dining', floor: FLOOR, ceiling: CEILING, middle: [-7.9, 0], rings: [rect(-U, -V, -1.2, V), rect(-BAY, -3.4, -11.5, 3.4), turret(-1, -1), turret(-1, 1)] },
  { id: 'parlor', floor: FLOOR, ceiling: CEILING, middle: [5.4, 13], rings: [rect(-1, 5.2, U, V), turret(1, 1)] },
  { id: 'gallery', floor: FLOOR, ceiling: CEILING, middle: [5.4, -13], rings: [rect(-1, -V, U, -5.2), turret(1, -1)] },
  { id: 'landing', floor: UP, ceiling: UP_CEILING, middle: [.8, 0], rings: [rect(-1, -5, 2.3, 5)] },
  { id: 'sitting', floor: UP, ceiling: UP_CEILING, middle: [-6.5, 0], rings: [rect(-U, -11, -1.2, 11), rect(-BAY, -3.4, -11.5, 3.4)] },
  { id: 'tower', floor: TOWER, ceiling: TOWER_CEILING, middle: [0, 2.9], byLift: true, rings: [rect(-4.6, -4.95, 4.6, 4.95)] },
];
/** The hall over the ground floor: what the landing leaves open. */
export const WELL = [rect(2.28, -5, U, 5), rect(11.5, -3.4, BAY, 3.4)];
/** Openings in the walls between two rooms: `along` u or v is the wall's own direction. */
export const WAYS = [
  { id: 'hall-dining', floor: FLOOR, height: 2.75, along: 'v', faces: [-1.2, -1], from: -1.7, to: 1.7 },
  { id: 'dining-parlor', floor: FLOOR, height: 2.55, along: 'v', faces: [-1.2, -1], from: 11.7, to: 14.1 },
  { id: 'dining-gallery', floor: FLOOR, height: 2.55, along: 'v', faces: [-1.2, -1], from: -14.1, to: -11.7 },
  { id: 'hall-parlor', floor: FLOOR, height: 2.55, along: 'u', faces: [5, 5.2], from: 9.6, to: 11.2 },
  { id: 'hall-gallery', floor: FLOOR, height: 2.55, along: 'u', faces: [-5.2, -5], from: 9.6, to: 11.2 },
  { id: 'landing-sitting', floor: UP, height: 2.65, along: 'v', faces: [-1.2, -1], from: -1.4, to: 1.4 },
].map((w) => ({ ...w, ring: w.along === 'v' ? rect(w.faces[0] - .3, w.from, w.faces[1] + .3, w.to) : rect(w.from, w.faces[0] - .3, w.to, w.faces[1] + .3) }));

export const DOORS = [{ at: [BAY, 0], out: [1, 0] }, { at: [-BAY, 0], out: [-1, 0] }].map((d) => ({ ...d, half: 1.12, height: 2.42, steps: [] }));
/** Two flights, one on each side of the hall, up to the landing. */
export const STAIRS = [-1, 1].map((s) => ({ from: [8.9, s * 3.75, FLOOR], to: [2.3, s * 3.75, UP], half: 1.05 }));
export const LIFT = [
  { name: 'Hall', at: [0, -3.95], floor: FLOOR, out: [0, 1] },
  { name: 'Tower', at: [0, 0], floor: TOWER, out: [0, 1] },
];
export const CAR = 1; // half the cage, m

// --- windows: { at: middle on the wall, out: unit vector, half, bottom, top }, as the sashes are drawn outside ---
const sash = (at, out, cell, y, h) => ({ at, out, half: cell * .3, bottom: y + h * .185, top: y + h * .845 });
export const WINDOWS = [];
for (const s of [-1, 1]) for (const v of [6, 8, 10, 12, 14, 16]) for (const t of [-1, 1]) WINDOWS.push(sash([s * U, t * v], [s, 0], 2, 0, 4));
for (const t of [-1, 1]) for (let k = -3; k <= 3; k++) WINDOWS.push(sash([k * 24 / 11, t * V], [0, t], 24 / 11, 0, 4));
for (const su of [-1, 1]) for (const sv of [-1, 1]) for (let i = 0; i < 8; i++) {
  const a = (i * Math.PI) / 4, n = [Math.round(Math.sin(a) * 1e6) / 1e6, Math.round(Math.cos(a) * 1e6) / 1e6];
  if (n[0] * su + n[1] * sv < -.01 || (n[0] * su < -.9 || n[1] * sv < -.9)) continue;
  WINDOWS.push(sash([su * TURRET.u + n[0] * TURRET.half, sv * TURRET.v + n[1] * TURRET.half], n, 2 * TURRET.half * Math.tan(Math.PI / 8), 0, 3.58));
}
for (const t of [-1, 1]) for (const v of [6, 8, 10]) WINDOWS.push({ ...sash([-U, t * v], [-1, 0], 2, 4, 4), bottom: 5.02 });
for (const s of [-1, 1]) {
  for (const v of [-2.55, -.905, .905, 2.55]) WINDOWS.push({ ...sash([s * BAY, v], [s, 0], 1.7, 3.85, 4.15), bottom: 5.02 });
  for (const t of [-1, 1]) WINDOWS.push({ ...sash([s * 12.9, t * 3.4], [0, t], 1.7, 3.85, 4.15), bottom: 5.02 });
}
for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) {
  WINDOWS.push({ ...sash([s * 4.6, k * 1.95], [s, 0], 2.3, 16.38, 4.11), bottom: 17.4 });
  WINDOWS.push({ ...sash([k * 1.8, s * 4.95], [0, s], 2.3, 16.38, 4.11), bottom: 17.4 });
}

// --- what stands in the rooms: { kind, at, turn (radians, 0 looks along -v), and a box { hu, hv, top } that stops a walker }
export const THINGS = [];
const put = (kind, u, v, hu, hv, top, more = {}) => THINGS.push({ kind, at: [u, v], hu, hv, top, floor: FLOOR, turn: 0, ...more });
for (const t of [-1, 1]) {
  for (const v of [5.4, 8.6, 11.8, 15]) for (const u of [-9.7, -6.1]) put('table', u, t * v, .95, .95, 1);
  put('sideboard', -5.6, t * 20.45, 1.2, .3, 1.1, { turn: t < 0 ? Math.PI : 0 });
  put('palm', -1.9, t * 3.1, .35, .35, 2);
  put('palm', -8.3, t * 19.95, .35, .35, 2);
}
put('piano', 1.6, 18.6, .95, 1.1, 1.1, { turn: Math.PI / 2 });
put('hearth', 3.6, 5.5, 1.1, .3, 3.3);
put('sofa', 3.6, 9.6, 1.05, .45, .95, { turn: 0 });
put('armchair', 1.2, 8, .45, .45, .95, { turn: -Math.PI / 2 });
put('armchair', 6, 8, .45, .45, .95, { turn: Math.PI / 2 });
put('tea', 3.6, 8, .5, .35, .55);
put('sofa', 10.9, 12, .45, 1.05, .95, { turn: Math.PI / 2 });
put('tea', 9.6, 12, .35, .5, .55, { turn: Math.PI / 2 });
put('armchair', 6.4, 17.4, .45, .45, .95, { turn: Math.PI });
put('armchair', 8.6, 17.4, .45, .45, .95, { turn: Math.PI });
put('palm', 11.1, 6.1, .35, .35, 2);
for (const [u, v] of [[3.2, -10], [3.2, -16], [7.6, -10], [7.6, -16]]) put('case', u, v, .85, .5, 1.15);
put('bench', 5.4, -13, 1, .3, .5);
put('bust', 10.9, -6.2, .35, .35, 1.9);
put('bust', -.4, -19.9, .35, .35, 1.9);
put('clock', 11.35, 4.4, .3, .35, 2.4, { turn: Math.PI / 2 });
put('palm', 11.2, -4.3, .35, .35, 2);
for (const t of [-1, 1]) {
  put('sofa', -7.4, t * 6, .45, 1.05, .95, { floor: UP, turn: -Math.PI / 2 });
  put('armchair', -9.6, t * 8.6, .45, .45, .95, { floor: UP, turn: -Math.PI / 2 });
  put('tea', -9.2, t * 6, .35, .5, .55, { floor: UP, turn: Math.PI / 2 });
  put('case', -3, t * 10.3, .85, .5, 1.15, { floor: UP });
  put('palm', -1.9, t * 4, .35, .35, 2, { floor: UP });
  put('scope', -12.9, t * 2.4, .3, .3, 1.5, { floor: UP, turn: -Math.PI / 2 });
  put('scope', t * 3.6, -3.9, .3, .3, 1.5, { floor: TOWER, turn: t * 2.4 });
}

/** From the avenue: up the steps, every room, the stairs, the ocean door's bay, and out. */
const DOWN = [[16.2, 0], [22, 0]];
export const TOUR = [
  [22, 0], [16.2, 0], [12.6, 0], [10.4, 0], [10.4, 6.6], [8.6, 10.2], [8.4, 14.6], [10.6, 19.3], [8.4, 14.6], [5, 14.4], [.4, 12.9], [-3, 12.9], [-3.6, 17.6], [-7.9, 17.6], [-10.7, 19.3], [-7.9, 17.6],
  [-7.9, 0], [-12.6, 0], [-7.9, 0], [-7.9, -17.6], [-10.7, -19.3], [-7.9, -17.6], [-3.6, -17.6], [-3, -12.9], [.4, -12.9], [5.4, -18.4], [10.6, -19.3], [9.8, -13], [10.4, -7], [10.4, -2], [-3, 0], [-1, 0],
  [10, 2], [9.9, 3.75], [8.8, 3.75], [1.4, 3.75], [.6, 0], [-3.4, 0], [-5.4, 8.6], [-5.4, -8.6], [-5.4, 0], [-12.4, 0], [-3.4, 0], [.6, 0], [1.4, -3.4], [2.6, -3.75], [9.9, -3.75], [10.6, 0], ...DOWN,
];
