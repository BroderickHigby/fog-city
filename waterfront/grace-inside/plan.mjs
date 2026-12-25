// The rooms of Grace Cathedral, in the landmark's own frame (../city/grace-cathedral.mjs): -v toward Taylor Street,
// meters, heights over the ground at the middle. The floor is level; Nob Hill rises round the back of it.
export const FLOOR = .15, CHOIR = .95, ALTAR = 1.43;
export const rect = (u0, v0, u1, v1) => [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
export const disc = ([u, v], r, n = 20) => Array.from({ length: n }, (_, k) => [u + r * Math.cos((k / n) * 2 * Math.PI), v + r * Math.sin((k / n) * 2 * Math.PI)]);

export const box = ([u, v], hu, hv) => rect(u - hu, v - hv, u + hu, v + hv);

/** The bronze doors at the back of the porch, two leaves of five panels. */
export const DOOR = { at: [8.1, -49.6], out: [0, -1], half: 1.7, height: 5, stepsHalf: 2.4, steps: [[.9, 0]] };
/** The nave: its middle, half its width between the piers' lines, the bays from the towers to the crossing. */
export const MID = 8.1, HALF = 7, FRONT = -47.2, BAYS = 8, FIRST = -38.88, BAY = 5.81;
export const bay = (k) => FIRST + BAY * k, LAST = bay(BAYS); // (the last pier stands at the crossing)
export const CROSS = 20.4, PIER = .78;
export const N = -4.4, S = 22.8; // the outer walls of the aisles
/** Heights: where the vault of the nave springs, its top; the aisles' and the chapels' vaults. */
export const SPRING = 19.3, TOP = 28.2, AISLE_SPRING = 13.4, AISLE_TOP = 18.6, CHAPEL_SPRING = 6.4, CHAPEL_TOP = 10.4;
export const ARMS = [-11.8, 30], ARM_SPRING = 14, ARM_TOP = 21.6;
/** The end of the choir: five sides, each with a tall window. */
export const APSE = [[MID - HALF, 34.6], [MID - 5.4, 38.2], [MID - 2.1, 40.6], [MID + 2.1, 40.6], [MID + 5.4, 38.2], [MID + HALF, 34.6]];

export const ROOMS = [
  { id: 'nave', middle: [MID, -20], ring: rect(MID - HALF, FRONT, MID + HALF, CROSS + .2) },
  { id: 'north-aisle', middle: [-1.6, -16], ring: rect(N, FIRST, MID - HALF + .1, LAST + .2) },
  { id: 'south-aisle', middle: [18.9, -16], ring: rect(MID + HALF - .1, FIRST, S, LAST + .2) },
  { id: 'transept', middle: [21, 14], ring: rect(ARMS[0], LAST, ARMS[1], CROSS) },
  { id: 'choir', middle: [MID, 28.5], ring: [[MID - HALF, CROSS], ...APSE, [MID + HALF, CROSS]] },
  { id: 'north-tower', middle: [-3.4, -43], ring: rect(-7.2, FRONT, .2, -39.9) },
  { id: 'south-tower', middle: [19.6, -41], ring: rect(16, FRONT, 23.4, -39.9) },
  { id: 'chapel-of-grace', middle: [23, 30], ring: rect(17.6, 22.4, 28.4, 42.2) },
  { id: 'nativity', middle: [-5.6, 26], ring: rect(-10.8, 22.4, -.4, 31.8) },
];
export const WAYS = [
  { id: 'doorway', ring: rect(MID - 1.72, -49.6, MID + 1.72, FRONT + .1), height: 5, along: 'v' },
  { id: 'way-north-tower', ring: rect(-3.4, -40.1, -.4, FIRST + .1), height: 5.4, along: 'v' },
  { id: 'way-south-tower', ring: rect(16.6, -40.1, 19.6, FIRST + .1), height: 5.4, along: 'v' },
  { id: 'way-grace', ring: rect(20.8, CROSS - .1, 25.2, 22.6), height: 6.4, along: 'v' },
  { id: 'way-nativity', ring: rect(-7.6, CROSS - .1, -3.6, 22.6), height: 6, along: 'v' },
];
/** What the hill may not come into: outlines under the building, a little out from the rooms. */
export const DUG = [rect(-7.6, -47.8, N - .3, -39.5), rect(N - .3, -47.8, S + .3, LAST), rect(S + .3, -47.8, 23.8, -39.5), rect(ARMS[0] - .4, LAST, ARMS[1] + .4, CROSS), rect(1, CROSS, 17, 41), rect(17, CROSS, 30, 42.8), rect(-11.6, CROSS, 1, 32.3)];

// --- the choir's steps ---
export const STEPS = { from: [MID, 21.2, FLOOR], to: [MID, 23.2, CHOIR], half: HALF - .1 };
export const UP = { from: [MID, 31.4, CHOIR], to: [MID, 32.6, ALTAR], half: 3.4 };
export const CHOIR_DECK = [[MID - HALF, STEPS.to[1]], ...APSE, [MID + HALF, STEPS.to[1]]];
export const ALTAR_DECK = [[MID - UP.half, UP.to[1]], [MID - UP.half, 37], [MID + UP.half, 37], [MID + UP.half, UP.to[1]]];

// --- the labyrinth: eleven rings round a rose, like the one in Chartres; the path is our own ---
export const LABYRINTH = { at: [MID, -31.6], r: 5.34, hub: 1.25, rings: 11 };
/** The ring and the quarter (clockwise from the bottom, where one goes in) of each piece of the path; the second half is the first turned round. */
const HALF_WAY = [[5, 0], [4, 0], [3, 0], [2, 0], [1, 0], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [5, 2], [4, 2], [3, 2], [2, 2], [1, 2], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3], [6, 2]];
/** The path from the edge to the middle as plan points; it starts at the side of the doors. */
export function labyrinthPath(step = .12) {
  const { at: [u, v], r, hub, rings } = LABYRINTH, wide = (r - hub) / rings, cells = [...HALF_WAY, ...HALF_WAY.map(([k, q]) => [rings + 1 - k, 3 - q]).reverse()], line = [];
  const mid = (k) => r - (k - .5) * wide, lane = wide * .55, gap = (k) => wide * .5 / mid(k); // (turns keep off the line between the quarters)
  const go = (radius, a) => line.push([u + radius * Math.sin(a), v - radius * Math.cos(a)]); // (0: the bottom, by the doors)
  const start = lane / mid(5);
  for (let y = r; y > mid(5); y -= step) go(y, Math.asin(lane / y));
  cells.forEach(([k, q], i) => {
    const next = cells[i + 1], last = cells[i - 1], up = i === 0 ? true : last[1] !== q ? q > last[1] : !(cells[i - 1].up), radius = mid(k), a0 = q * Math.PI / 2, a1 = a0 + Math.PI / 2;
    cells[i].up = up;
    const crossIn = last && last[1] !== q, crossOut = next && next[1] !== q, low = i === 0 ? start : (q === 0 && k < 5 ? 3.2 : 1) * gap(k), high = i === cells.length - 1 ? lane / radius : (q === 3 && k > 7 ? 3.2 : 1) * gap(k); // (and off the lanes in and out)
    const from = up ? (crossIn ? a0 : a0 + low) : (crossIn ? a1 : a1 - high), to = up ? (crossOut ? a1 : a1 - high) : (crossOut ? a0 : a0 + low), n = Math.max(1, Math.round(Math.abs(to - from) * radius / step));
    for (let j = 0; j <= n; j++) go(radius, from + ((to - from) * j) / n);
  });
  for (let y = mid(rings + 1 - 5); y > hub * .5; y -= step) go(y, -Math.asin(Math.min(.9, lane / y)));
  go(0, 0);
  return line;
}

// --- what stands in the rooms ---
export const THINGS = [];
const put = (kind, u, v, size, top, more = {}) => THINGS.push({ kind, at: [u, v], ...(size.length ? { hu: size[0], hv: size[1] } : { r: size }), top, floor: FLOOR, turn: 0, ...more });
/** Two blocks of pews with an aisle in the middle. */
export const PEWS = Array.from({ length: 15 }, (_, k) => -20.6 + k * 1.45), PEW = 2.45;
for (const v of PEWS) for (const s of [-1, 1]) put('pew', MID + s * 3.5, v, [PEW, .3], 1);
put('font', -3.6, -43.6, .75, 1.15);
put('candles', 19.7, -45.6, [1.7, .35], 1.2);
put('pulpit', MID - 5.4, 19.4, 1, 2.4);
put('lectern', MID + 5.4, 19.6, .45, 1.3);
for (const s of [-1, 1]) for (const v of [25.2, 26.7]) put('stall', MID + s * 5.4, v + .6, [.45, .6], 1.1, { floor: CHOIR, long: true });
put('altar', MID, 34.4, [1.7, .55], 1.05, { floor: ALTAR });
for (const s of [-1, 1]) put('candle', MID + s * 2.6, 34.4, .2, 1.5, { floor: ALTAR });
put('chapel-altar', 23, 40.2, [1.5, .5], 1.05); // the Chapel of Grace
for (const v of [27, 28.6, 30.2, 31.8, 33.4]) for (const s of [-1, 1]) put('pew', 23 + s * 2.9, v, [1.7, .3], 1, { short: true });
put('crib-altar', -5.6, 30.6, [1.4, .5], 1.05); // the Chapel of the Nativity
for (const s of [-1, 1]) put('pew', -5.6 + s * 2.6, 27, [1.5, .3], 1, { short: true });
/** Lines of the piers, both sides, and where the crossing's stand. */
export const PIERS = [-1, 1].flatMap((s) => [...Array.from({ length: BAYS + 1 }, (_, k) => [MID + s * HALF, bay(k)]), [MID + s * HALF, CROSS]]);

export const TOUR = [
  [MID, -62], [MID, -52], [MID, -46], [MID, -31.6], [3, -36], [-1.9, -37.4], [-1.9, -42], [-1.9, -37.4], [-1.9, -10], [-1.9, 10], [-5.6, 14], [-5.6, 25.2], [-5.6, 14], [MID, 14], [MID, 22], [MID, 26],
  [MID, 33.2], [MID, 26], [MID, 14], [23, 14], [23, 24], [23, 38], [23, 24], [23, 14], [19, 6], [19, -20], [18.1, -37.4], [18.1, -43], [18.1, -37.4], [12, -36], [MID, -40], [MID, -46], [MID, -52], [MID, -62],
];
