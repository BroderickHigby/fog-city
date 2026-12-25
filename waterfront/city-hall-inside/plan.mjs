// The rooms of San Francisco City Hall, in the landmark's own frame (assets/blender/models/city_hall.py): -v toward Polk
// Street and the plaza, +v toward Van Ness Avenue, +u south, meters, heights over the ground at the dome. The sizes that
// the City gives for its rooms are held (EVALS.md, 3); where the rooms lie between them is our own reading.
export const FLOOR = .45, SECOND = 7.5, LOW = 7, HIGH = 14.4, ENTRY_CEILING = 6.4, COURT_CEILING = 7.15, CHAMBER_CEILING = 16.4;
export const rect = (u0, v0, u1, v1) => [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];

/** The open space under the dome: 2 H square, with an arm to the west (+v) for the staircase as far as EDGE, where the landing starts. */
export const H = 10.35, EDGE = 19.5, WEST = 26.5, RING = 15.4, WALL = .9;
export const VOID = rect(-H, -H, H, EDGE);
export const COURT = { near: 27.4, far: 43.6, half: 18.75 }, ENTRY = { half: 7.2, front: -47.4, back: -16 }, CHAMBER = { half: 9.2, from: 27.1, to: 45.6 };

/** `ceiling` for the light and the tests; `middle`: where one stands to look about. */
export const ROOMS = [
  { id: 'entry', floor: FLOOR, ceiling: ENTRY_CEILING, middle: [0, -31], ring: rect(-ENTRY.half, ENTRY.front, ENTRY.half, ENTRY.back) },
  { id: 'rotunda', floor: FLOOR, ceiling: 50, middle: [0, -3], ring: rect(-RING, -RING, RING, EDGE) },
  { id: 'north', floor: FLOOR, ceiling: COURT_CEILING, middle: [-35.5, 0], ring: rect(-COURT.far, -COURT.half, -COURT.near, COURT.half) },
  { id: 'south', floor: FLOOR, ceiling: COURT_CEILING, middle: [35.5, 0], ring: rect(COURT.near, -COURT.half, COURT.far, COURT.half) },
  { id: 'gallery', floor: SECOND, ceiling: 50, middle: [0, 23], ring: rect(-RING, -RING, RING, WEST) },
  { id: 'chamber', floor: SECOND, ceiling: CHAMBER_CEILING, middle: [0, 34.2], ring: rect(-CHAMBER.half, CHAMBER.from, CHAMBER.half, CHAMBER.to) },
];
const HALL = 2.2; // half the width of the ways to the light courts
export const WAYS = [
  { id: 'entry-rotunda', floor: FLOOR, height: 5.2, ring: rect(-2.85, ENTRY.back - .3, 2.85, -RING + .3) },
  { id: 'rotunda-north', floor: FLOOR, height: 4.6, ring: rect(-COURT.near - .3, -HALL, -RING + .3, HALL) },
  { id: 'rotunda-south', floor: FLOOR, height: 4.6, ring: rect(RING - .3, -HALL, COURT.near + .3, HALL) },
  { id: 'gallery-chamber', floor: SECOND, height: 3.2, ring: rect(-1.3, WEST - .3, 1.3, CHAMBER.from + .3) },
];
export const HALL_HALF = HALL;

/** The street door in the middle arch of the Polk front, and the granite steps outside as they are drawn. */
const rise = 1.05 / 5;
export const DOOR = { at: [0, ENTRY.front], out: [0, -1], half: 1.4, height: 3, stepsHalf: 13.4,
  steps: [[.3, .3], [.6, .15], ...Array.from({ length: 5 }, (_, k) => [.6 + (k + 1) * .48, -rise * k]), [5, -1.05]] };

export const STAIR = { from: [0, 3.5, FLOOR], to: [0, EDGE, SECOND], half: 3.6 }, STEPS = 47;

/** The arches between the open space and the galleries: [side, middle along the side]; all 5.7 m wide. */
export const BAY = 2.85, SPRING = [3.55, 10.9];
const three = [-6.9, 0, 6.9];
export const SIDES = [
  { id: 'n', at: (s, out) => [-H - out, s], from: -H - WALL, to: WEST, bays: [...three, 14.8, 23.25] },
  { id: 's', at: (s, out) => [H + out, s], from: -H - WALL, to: WEST, bays: [...three, 14.8, 23.25] },
  { id: 'e', at: (s, out) => [s, -H - out], from: -H, to: H, bays: three },
];
/** Solid stretches of a side between its arches. */
export const piers = ({ from, to, bays }, end = to) => { const out = []; let at = from; for (const b of [...bays, Infinity]) { const stop = Math.min(b - BAY, end); if (stop > at) out.push([at, stop]); at = b + BAY; if (at >= end) break; } return out; };

// --- what stands in the rooms: { kind, at, turn (radians: 0 looks along -v, PI / 2 along +u), and the box { hu, hv, top } that stops a walker }
export const THINGS = [];
const put = (kind, u, v, hu, hv, top, more = {}) => THINGS.push({ kind, at: [u, v], hu, hv, top, floor: FLOOR, turn: 0, ...more });
for (const t of [-1, 1]) {
  put('bust', t * 6.3, -40, .4, .4, 2.1, { turn: (-t * Math.PI) / 2 });
  put('bench', t * 6.5, -33, .3, 1.1, .5, { turn: Math.PI / 2 });
  put('bench', t * 6.5, -23, .3, 1.1, .5, { turn: Math.PI / 2 });
  put('torch', t * 4.3, 3, .35, .35, 3.4);
  for (const v of [-12.9, 16.6]) put('bench', t * 14.7, v, .3, 1.1, .5, { turn: Math.PI / 2 });
  put('flag', t * 2.3, 25.9, .3, .3, 3.4, { floor: SECOND, pick: t < 0 ? 0 : 1 });
  put('flag', t * 2.3, -14.7, .3, .3, 3.4, { floor: SECOND, pick: t < 0 ? 0 : 2 });
  for (const v of [-6.9, 6.9]) put('bench', t * 14.7, v, .3, 1.1, .5, { floor: SECOND, turn: Math.PI / 2 });
  // the chamber: rows of oak benches, the desks and the president's seat
  for (const v of [29.6, 30.9, 32.2]) put('pew', t * 4.9, v, 3, .32, 1.05, { floor: SECOND, turn: Math.PI });
  for (const [u, v, a] of [[2.6, 40.6, .25], [4.9, 39.6, .55], [6.7, 38, .95]]) put('desk', t * u, v, .75, .55, 1.15, { floor: SECOND, turn: -t * a });
  put('flag', t * 2.2, 44.8, .3, .3, 3.4, { floor: SECOND, pick: t < 0 ? 0 : 1 });
}
put('dais', 0, 43.4, 1.9, .7, 1.7, { floor: SECOND });
put('lectern', 0, 35.6, .4, .3, 1.2, { floor: SECOND, turn: Math.PI });
// The North Light Court is set for an evening; the marble counters stand along its north wall.
for (const v of [-12, 0, 12]) put('counter', -42.5, v, .4, 4.2, 1.2, { turn: -Math.PI / 2 });
for (const v of [-13.6, -8, 8, 13.6]) for (const u of [-38.6, -32.4]) put('round', u, v, 1.05, 1.05, 1);
for (const v of [-17.4, 17.4]) for (const u of [-41.8, -29]) put('tree', u, v, .5, .5, 3);
put('piano', -35.5, -17, 1, 1.1, 1.1, { turn: Math.PI });
// The South Light Court: the vault, the goddess's head, clocks, and cases with the city's story.
put('vault', 41.9, 0, 1.4, 1.9, 4, { turn: -Math.PI / 2 });
put('goddess', 35.5, 0, 1.1, 1.1, 3.2, { turn: -Math.PI / 2 });
for (const v of [-14, -7.5, 7.5, 14]) put('case', 35.5, v, .95, .55, 1.15);
for (const v of [-18.3, 18.3]) put('clock', 35.5, v, .4, .4, 3.4, { turn: v < 0 ? Math.PI : 0 });
for (const v of [-10.5, 10.5]) for (const u of [30.2, 40.8]) put('panel', u, v, .15, 1.4, 2.5, { turn: Math.PI / 2, pick: (u > 35 ? 2 : 0) + (v > 0 ? 1 : 0) });

/** From Polk Street: up the steps, every room, up the grand staircase, once around the gallery, the chamber, and out. */
export const TOUR = [
  [0, -57], [0, -51], [0, -45], [0, -31], [0, -14], [-6, -5], [-13, 0], [-24, 0], [-30, 0], [-30, 10], [-35.5, 11], [-35.5, -11], [-30, -6], [-30, 0], [-20, 0], [-8, -2], [0, -2], [8, -2], [20, 0], [30, 0], [31.6, -7],
  [33, -16], [37.6, -15.6], [38, -5], [38, 6], [33, 5.6], [31.6, 2], [28, 0], [18, 0], [12, 0], [6, 0], [0, 1], [0, 4], [0, 18], [0, 21.5], [-9, 23.2], [-13, 23], [-13, 12], [-13, -13], [0, -13], [13, -13], [13, 12], [13, 23],
  [4, 23.2], [0, 24.6], [0, 28.4], [0, 34], [2, 36.6], [0, 38], [-1.6, 35], [0, 33], [0, 28.4], [0, 21.5], [0, 18], [0, 4], [0, 1], [0, -14], [0, -31], [0, -45], [0, -51], [0, -57],
];
