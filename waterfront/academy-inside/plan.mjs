// The rooms of the California Academy of Sciences, in the landmark's own frame (assets/blender/models/
// academy_of_sciences.py): -v toward the Music Concourse, meters, heights over the ground at the middle. The spheres, the
// piazza and the limestone wing stand where the landmark has them; the aquarium is on this floor, not under it.
export const FLOOR = .35, GLASS = -39.4, HIGH = 10.7, ROOF = 11.18, DECK = 11.6;
export const rect = (u0, v0, u1, v1) => [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
export const disc = ([u, v], r, n = 36) => Array.from({ length: n }, (_, k) => [u + r * Math.cos((k / n) * 2 * Math.PI), v + r * Math.sin((k / n) * 2 * Math.PI)]);

/** The door in the middle of the glazed porch; its posts stand every 1.5 m. */
export const DOOR = { at: [0, -41.6], out: [0, -1], half: 1.42, height: 2.2, stepsHalf: 2.2, steps: [[.45, .23], [.9, .12]] };
export const PORCH = 9, PIAZZA = [-11, -12, 11, 14];

/** The two spheres: middle on the floor, height of their middle, radius; the angle of the door in them. */
export const DOMES = {
  planetarium: { at: [-28, 2], up: 7.2, r: 12.2, door: 0 },
  rainforest: { at: [27, 2], up: 7.2, r: 12.5, door: Math.PI },
};
export const DOME_DOOR = 1.7, FOOT_IN = 10.2, FOOT_OUT = 11.7; // half the door, and the ring that stops walkers
/** The radius of a dome at a height. */
export const girth = ({ up, r }, y) => Math.sqrt(Math.max(0, r * r - (y - up) ** 2));

/** The ramp through the trees: it starts beside the door and climbs one turn and a quarter. */
const [RU, RV] = DOMES.rainforest.at;
export const TREETOPS = 8.6;
export const RAMP = { at: [RU, RV], r0: 7.5, r1: 9.4, start: Math.PI + .34, sweep: 2.5 * Math.PI, from: FLOOR, to: TREETOPS };
const END = RAMP.start + RAMP.sweep, MIDDLE = END + .5; // (angles of the platform at its end)
export const PLATFORM = { a0: END, a1: END + 1, r0: 2.6, r1: RAMP.r1 };
const round = (r, a) => [RU + r * Math.cos(a), RV + r * Math.sin(a)];
export const platform = () => { const out = [], n = 8; for (let k = 0; k <= n; k++) out.push(round(PLATFORM.r1, PLATFORM.a0 - .02 + ((PLATFORM.a1 - PLATFORM.a0 + .02) * k) / n)); for (let k = n; k >= 0; k--) out.push(round(PLATFORM.r0, PLATFORM.a0 - .02 + ((PLATFORM.a1 - PLATFORM.a0 + .02) * k) / n)); return out; };
/** Points along the ramp, for a walker. */
export const climb = (n = 24) => Array.from({ length: n + 1 }, (_, k) => round((RAMP.r0 + RAMP.r1) / 2, RAMP.start + .03 + ((RAMP.sweep - .03) * k) / n));

// The lift's car stands square to the plan: on the floor, at the treetops, and in a glass box on the roof.
const CAR_AT = round(4, MIDDLE);
export const CAR = 1.05, SHAFT = 1.17;
export const TOP_DECK = rect(-7, 15.4, 7, 22);
export const LIFT = [
  { name: 'Rainforest floor', at: CAR_AT, floor: FLOOR, out: [-2.4, 0] },
  { name: 'Treetops', at: CAR_AT, floor: TREETOPS, out: [0, -2.4] },
  { name: 'Living roof', at: [0, 20.4], floor: DECK, out: [0, -2.4] },
];

export const HALL = [[-44, -39.2], [-44, 18], [48, 18], [48, -20.2], [29.4, -20.2], [29.4, -39.2]];
export const TANKS = 42; // the front of the reef tank; behind it the water goes to 45.6
export const SEA_CEILING = 5.6;
export const ROOMS = [
  { id: 'hall', middle: [0, -20], ceiling: HIGH, ring: HALL },
  { id: 'porch', middle: null, ceiling: 4.1, ring: rect(-PORCH, -41.6, PORCH, -39) },
  { id: 'whales', middle: [-59, -8], ceiling: HIGH, ring: rect(-73.8, -39.2, -44.6, 18) },
  { id: 'africa', middle: [52, -30], ceiling: 9, ring: rect(30, -39, 75.2, -20.8) },
  { id: 'aquarium', middle: [0, 22.4], ceiling: SEA_CEILING, ring: rect(-44, 18.8, 48, TANKS) },
  { id: 'planetarium', middle: [-28, 2], ceiling: 19, ring: disc(DOMES.planetarium.at, FOOT_OUT) },
  { id: 'rainforest', middle: [20.6, 2], ceiling: 19, ring: disc(DOMES.rainforest.at, FOOT_OUT) },
];
/** Openings between the rooms: `rect`, and which way one goes through. */
export const WAYS = [
  { id: 'hall-whales', ring: rect(-44.9, -27, -43.7, -9), height: 7, along: 'u' },
  { id: 'hall-africa', ring: rect(29.1, -33.4, 30.3, -26.6), height: 5.6, along: 'u' },
  { id: 'hall-sea', ring: rect(-3.2, 17.7, 3.2, 19.1), height: 4.4, along: 'v' },
  { id: 'hall-sea-west', ring: rect(-36, 17.7, -32, 19.1), height: 3.4, along: 'v' },
  { id: 'hall-sea-east', ring: rect(36, 17.7, 40, 19.1), height: 3.4, along: 'v' },
];

// --- what stands in the rooms: { kind, at, turn (radians: 0 looks along -v, PI / 2 along +u) } with r, or half sizes hu and hv, and top ---
export const THINGS = [];
const put = (kind, u, v, size, top, more = {}) => THINGS.push({ kind, at: [u, v], ...(size.length ? { hu: size[0], hv: size[1] } : { r: size }), top, turn: 0, ...more });
put('trex', 14, -29.5, [4.2, 1.7], 6, { turn: 0 });
put('desk', -14, -31, [2.6, .5], 1.1);
put('desk', -14, -27, [2.6, .5], 1.1);
for (const u of [-22, 22]) put('bench', u, -20, [1.4, .3], .5);
for (const [u, v] of [[-9, -9], [9, -9], [-9, 11], [9, 11]]) put('planter', u, v, 1.1, 1);
for (const u of [-3.4, 3.4]) for (const v of [-4, 5]) put('table', u, v, 1.15, 1);
export const PENDULUM = { at: [-59, 9.5], r: 3.4 };
put('pendulum', ...PENDULUM.at, PENDULUM.r, 1.05);
export const WHALE = { at: [-59, -9], long: 26.4, y: 7.1 };
for (const [k, v] of [-31, -17, -3].entries()) for (const s of [-1, 1]) put('case', -59 + s * 9, v, [1.5, .7], 1.3, { pick: k * 2 + (s > 0 ? 1 : 0) });
put('bench', -59, -9, [1.6, .35], .5);
// the African Hall: pictures of the savanna behind glass on both sides, penguins at the end
export const DIORAMAS = [38, 46.5, 55, 63.5].flatMap((u, k) => [{ at: u, side: -1, pick: k }, { at: u, side: 1, pick: (k + 2) % 5 }]);
for (const u of [42, 51, 60]) put('bench', u, -30, [1.5, .35], .5);
export const PENGUINS = { u0: 69.6, v0: -36.6, v1: -23.2 };
put('penguins', (PENGUINS.u0 + 75.2) / 2, (PENGUINS.v0 + PENGUINS.v1) / 2, [(75.2 - PENGUINS.u0) / 2, (PENGUINS.v1 - PENGUINS.v0) / 2], 4);
// the aquarium: the swamp with its white alligator, columns of jellyfish
export const SWAMP = { at: [0, 31], r: 4.4, deep: -.9 };
put('swamp', ...SWAMP.at, SWAMP.r, 1.05);
export const JELLIES = [[-13, 25], [13, 25], [-13, 36], [13, 36]];
for (const [u, v] of JELLIES) put('jelly', u, v, 1, 6);
for (const u of [-24, 24]) put('touch', u, 31, [2.6, 1.3], .95);
for (const u of [-20, 0, 20]) put('bench', u, 39.2, [1.6, .3], .5);
/** Rows of seats round the star machine, open toward the door and across. */
export const ROWS = [4.2, 5.8, 7.4, 9], AISLE = .95;
put('stars', ...DOMES.planetarium.at, 1, 2.6);
// the forest floor: the great tree in the middle, beds of plants beside the path from the door to the lift
export const TRUNK = 1.05;
export const BEDS = [[MIDDLE + .62, MIDDLE + 2.2], [MIDDLE + 3.9, MIDDLE + 5.6]].map(([a0, a1]) => ({ a0, a1, r0: 2.3, r1: 6.9 }));
put('tree', RU, RV, TRUNK, 18);

const way = climb();
/** From the porch: the whale hall, the planetarium, the African Hall, the aquarium, up the ramp to the treetops and back, and out. */
export const TOUR = [
  [0, -47], [0, -44], [0, -39], [0, -24], [-38, -19], [-52, -18], [-59, -13], [-56, -12], [-54, 3], [-53, -14], [-38, -16], [-20, -15], [-13, -4], [-13, 2], [-18, 2], [-24.6, 2], [-18, 2], [-13, 2], [-6, -6], [0, -16],
  [24, -30], [33, -30], [38, -33], [66, -33], [66, -27], [38, -27], [33, -30], [24, -30], [18, -20], [6, -9], [6.4, 8], [0, 15.6], [0, 21.4], [30, 21.4], [38, 22], [38, 17], [38, 22], [30, 21.4], [4, 21.4], [7, 27], [8, 32], [5, 37.6], [-6, 37.4], [-8, 31], [-20, 24], [-34, 22], [-34, 17], [-30, 15.6], [-13, 14.8], [0, 16.4], [13, 14.4], [13, 2],
  [18, 2], ...way, round(6.6, MIDDLE), ...[...way].reverse(), [18, 2], [13, 2], [12.6, -14], [4, -24], [0, -39], [0, -44], [0, -47],
];
