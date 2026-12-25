// The rooms of the Palace's exhibition hall. One long curved hall: a place in it is a radius and an angle (degrees) round
// the middle of the curve, which lies out in the lagoon. The house's own frame has -v toward the rotunda, u along the curve.
const RAD = Math.PI / 180;
export const HUB = 136, IN = 115.9, OUT = 155.4, AXIS = 135.7; // (from the survey's outline: 114.4 and 157 m)
export const FLOOR = .5, CEILING = 13.4;
/** A place as [u, v]. */
export const on = (r, deg) => [r * Math.sin(deg * RAD), r * Math.cos(deg * RAD) - HUB];
/** And back: [radius, degrees]. */
export const polar = (u, v) => [Math.hypot(u, v + HUB), Math.atan2(u, v + HUB) / RAD];
export const sector = (r0, r1, a, b, step = 2.5) => { const n = Math.max(1, Math.ceil(Math.abs(b - a) / step)), line = (r) => Array.from({ length: n + 1 }, (_, k) => on(r, a + ((b - a) * k) / n)); return [...line(r0), ...line(r1).reverse()]; };
export const rect = (u0, v0, u1, v1) => [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
export const disc = ([u, v], r, n = 14) => Array.from({ length: n }, (_, k) => [u + r * Math.cos((k / n) * 2 * Math.PI), v + r * Math.sin((k / n) * 2 * Math.PI)]);
/** A box `hx` along the curve and `hz` across it, turned with the hall. */
export const block = (r, deg, hx, hz) => { const [u, v] = on(r, deg), c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return [[-hx, -hz], [-hx, hz], [hx, hz], [hx, -hz]].map(([x, z]) => [u + x * c + z * s, v - x * s + z * c]); };

export const GAP = .13; // (half a wall between two halls, degrees)
export const CUTS = { fair: [-59.2, -36.5], machines: [-36.5, -7.5], foyer: [-7.5, 7.5], paintings: [7.5, 19.5], theater: [19.5, 36], stage: [36, 45] };
const hall = (id, r0 = IN, r1 = OUT) => sector(r0, r1, CUTS[id][0] + GAP, CUTS[id][1] - GAP);
export const WINGS = [124, 147.4]; // (the sides of the stage)
export const ROOMS = [
  { id: 'foyer', middle: on(131, -4), ring: hall('foyer') },
  { id: 'machines', middle: on(AXIS, -18), ring: hall('machines') },
  { id: 'fair', middle: on(127, -47), ring: hall('fair') },
  { id: 'paintings', middle: on(131, 13), ring: hall('paintings') },
  { id: 'theater', middle: on(128, 24), ring: hall('theater') },
  { id: 'stage', middle: on(AXIS, 40), ring: hall('stage', ...WINGS), up: true },
];
const way = (id, deg, r, half, height) => ({ id, deg, r, half, height, ring: sector(r - half, r + half, deg - .2, deg + .2) });
export const WAYS = [
  way('way-fair', -36.5, AXIS, 5, 6), way('way-machines', -7.5, AXIS, 5, 6), way('way-paintings', 7.5, AXIS, 5, 6),
  way('way-theater-in', 19.5, 122, 2, 4), way('way-theater-out', 19.5, 149, 2, 4), way('proscenium', 36, AXIS, 9, 8.6),
];
/** The street door and the door to the rotunda; [middle along the curve, inner line, outer line] of their passages. */
export const DOORS = [
  { at: [0, 20.75], out: [0, 1], half: 1.8, height: 3.9, stepsHalf: 2.6, steps: [[.75, .25]] },
  { at: [3, -21.86], out: [0, -1], half: 1.8, height: 3.9, stepsHalf: 2.6, steps: [[.75, .25]] },
];
export const PASSAGES = [{ id: 'street-way', ring: rect(-1.82, 19, 1.82, 20.75) }, { id: 'lagoon-way', ring: rect(1.18, -21.86, 4.82, -19.8) }];

// --- the theater ---
export const STAGE = FLOOR + .95, APRON = 35;
export const DECKS = [sector(WINGS[0], WINGS[1], 36.1, 45), sector(AXIS - 9, AXIS + 9, APRON, 36.2, .6)];
export const STAIRS = [128, 143.4].map((r) => ({ r, from: [...on(r, 33.6), FLOOR], to: [...on(r, APRON), STAGE], half: 1 }));
export const SEAT = .55, ROWS = Array.from({ length: 17 }, (_, k) => 25 + k * .42), BLOCKS = [[117.4, 126.9], [129.1, 142.3], [144.5, 153.9]];
export const seatsIn = ([a, b]) => Math.floor((b - a) / SEAT);
export const SEATS = ROWS.length * BLOCKS.reduce((n, b) => n + seatsIn(b), 0);

// --- what stands in the halls: at (r, deg), half sizes along and across the curve, or a radius; `top` over the floor ---
export const THINGS = [];
const put = (kind, r, deg, size, top, more = {}) => THINGS.push({ kind, r, deg, at: on(r, deg), ...(size.length ? { hx: size[0], hz: size[1] } : { round: size }), top, floor: FLOOR, ...more });
put('desk', 145, -3.6, [2.2, .5], 1.1);
for (const [r, d] of [[118.6, -5.6], [118.6, 6], [152.6, -5.8], [152.6, 5.8]]) put('planter', r, d, .8, 1);
// Machines: all of them behind a rail or on a stand, so that nobody stands where something moves.
put('waves', 124.5, -13.5, [4.4, .9], 3.6);
put('gears', 150.5, -13.5, [5.2, .8], 6);
put('wheel', 122, -22.4, [2.6, .9], 5.2);
put('tower', 147.6, -23, 3.1, 8);
put('storm', 123.6, -30.4, 1.9, 7);
put('sparks', 148.4, -31.4, 2.7, 6);
export const ORRERY = { at: on(AXIS, -22), y: 8.6, reach: 6.2 };
// The fair of 1915.
export const MODEL = { r: AXIS, deg: -48, hx: 9, hz: 4.2, top: .85 };
put('model', MODEL.r, MODEL.deg, [MODEL.hx, MODEL.hz], 1.6);
put('popcorn', 150, -39.2, [1.1, .65], 2.2);
put('booth', 120.6, -39.4, 1.25, 3);
for (const r of [122, 149.4]) put('bench', r, -52, [1.4, .3], .5);
export const PLANE = { at: on(AXIS, -41.2), y: 7.6 };
// Paintings: two walls that stand free, benches, a stone figure.
for (const r of [126, 145.4]) put('panel', r, 13.5, [5.6, .18], 3.8);
for (const r of [121, 150.6]) put('bench', r, 13.5, [1.5, .3], .5);
put('figure', AXIS, 13.5, .8, 2.6);
put('piano', 131, 39.6, [.95, .8], 1.1, { floor: STAGE });
/** The steel arches, and the posts they stand on. */
export const ARCHES = [-57.4, -53, -48.6, -44.2, -39.8, -33, -28.6, -24.2, -19.8, -15.4, -11, -4.2, 4.2, 10.4, 16.6, 22.4, 27, 31.6];
export const POSTS = ARCHES.flatMap((deg) => [[IN + .4, deg], [OUT - .4, deg]]);

export const TOUR = [
  [0, 28], [0, 23], [0, 17], on(AXIS, 0), on(AXIS, -10), on(AXIS, -20), on(AXIS, -36.5), on(127, -40.5), on(127, -55), on(AXIS, -56.4), on(145, -55), on(145, -41), on(AXIS, -36.5), on(AXIS, -20), on(AXIS, 0),
  on(131, 10), on(131, 16.6), on(122, 18), on(122, 21.4), on(128, 23), on(128, 33.2), on(128, 35.5), on(AXIS, 38), on(AXIS, 41), on(AXIS, 38), on(143.4, 35.5), on(143.4, 33.2), on(143.4, 23), on(149, 21.4), on(149, 18), on(141, 16), on(141, 10), on(AXIS, 4),
  on(122, 2), [3, -18.4], [3, -23], [3, -29], [3, -23], [3, -18.4], on(AXIS, 2), [0, 17], [0, 23], [0, 28],
];
