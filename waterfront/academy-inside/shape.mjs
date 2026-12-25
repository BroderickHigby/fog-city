// The inside of the Academy of Sciences as triangles, with its light in every corner (../interiors/pen.mjs): pure numbers,
// so Node can test them. look.js makes the surfaces, life.js what moves.
import { createPen, hex, roomLight } from '../interiors/pen.mjs';
import { BEDS, CAR, DECK, DIORAMAS, DOMES, DOME_DOOR, DOOR, FLOOR, FOOT_IN, GLASS, HIGH, JELLIES, LIFT, PENGUINS, PIAZZA, PLATFORM, PORCH, RAMP, ROOF, ROWS, AISLE, SEA_CEILING, SHAFT, SWAMP, TANKS, THINGS, TOP_DECK, TREETOPS, TRUNK, WAYS, WHALE, girth, platform } from './plan.mjs';

const TAU = 2 * Math.PI, WHITE = [1, 1, 1], PAINT = hex(0xf3f1ea), TRIM = hex(0xfbfaf5), STEEL = hex(0xd7dbdc), SHADE = hex(0xc9ccc8), IRON = hex(0x33373b), WOOD = hex(0xa87447), OAK = hex(0x7a5233), BONE = hex(0xe9dfc6), NAVY = hex(0x1a3350), DEEP = hex(0x122338), BRASS = hex(0xc79a4b);
const SOIL = hex(0x4d3a28), BARK = hex(0x7a6248), LEAVES = [0x4f8a3c, 0x3d7534, 0x6ba046, 0x86b04c, 0x2f6a3c].map(hex), ROCK = hex(0x8c8374), SAND = hex(0xdccba0);
const LAMP = [.95, 1.05], SEA = [.95, .95];
/** The living roof over a sphere, as the landmark draws it: [middle, radius, height of the mound]. */
const MOUNDS = { planetarium: [-28, 2, 19, 8.8], rainforest: [27, 2, 20, 9.2] }, WELL = 14.2;
export const mound = (id, r) => { const [, , R, h] = MOUNDS[id]; return ROOF + h * Math.cos(Math.min(1, r / R) * Math.PI / 2) ** 1.6; };

export const LAMPS = {
  hall: [[-36, -28], [-18, -28], [0, -28], [18, -28], [-6, -8], [6, 10], [-13, 16], [13, 16], [44, -8], [44, 10]].map(([u, v]) => ({ at: [u, 8.4, v], size: 3 })),
  whales: [-32, -20, -8, 4, 14].flatMap((v) => [-67, -51].map((u) => ({ at: [u, 8.6, v], size: 2.6 }))),
  africa: [36, 46, 56, 66].map((u) => ({ at: [u, 6.8, -30], size: 2.6 })), penguins: [{ at: [72, 5, -30], size: 4 }],
  aquarium: [...JELLIES.map(([u, v]) => ({ at: [u, 3, v], size: 1.1 })), { at: [0, 5, 31], size: 2 }, { at: [-34, 4.8, 28], size: 1.2 }, { at: [36, 4.8, 28], size: 1.2 }],
  tank: [-12, -4, 4, 12].map((u) => ({ at: [u, 5, 43.6], size: 5 })), planetarium: [{ at: [-28, 2.6, 2], size: 1.4 }],
  rainforest: [{ at: [27, 6, 2], size: 2.4 }, { at: [21, 4, -4], size: 2.6 }, { at: [33, 4, 8], size: 2.6 }, { at: [27, 15, 2], size: 5 }], roof: [{ at: [0, DECK + 2.4, 20.4], size: 2 }],
};
const from = (at, out, area) => ({ at, out, area }), UP = [0, 1, 0], TO_STREET = [0, 0, -1];
const WINDOWS = {
  hall: [...[-38, -26, -14, 0, 14, 25].map((u) => from([u, 5.6, GLASS], TO_STREET, 110)), ...[-6, 1, 8].map((v) => from([0, HIGH, v], UP, 170)), from([-28, 13, 2], UP, 60), from([27, 13, 2], UP, 60)],
  whales: [...[-68, -59, -50].map((u) => from([u, 5.6, GLASS], TO_STREET, 100)), from([-44, 4, -18], [1, 0, 0], 60)],
  africa: [from([30, 3, -30], [-1, 0, 0], 24), ...DIORAMAS.map(({ at, side }) => from([at, 2.6, side < 0 ? -39 : -20.8], [0, 0, side], 10))], penguins: [from([72, 9, -30], UP, 60)],
  aquarium: [-10, 0, 10].map((u) => from([u, 2.9, TANKS], [0, 0, 1], 42)), tank: [from([0, 5.4, 43.8], UP, 160), from([-10, 5.4, 43.8], UP, 100), from([10, 5.4, 43.8], UP, 100)],
  planetarium: [from([-28, 16, 2], UP, 30)], rainforest: [from([27, 18, 2], UP, 240), from([15, 8, 2], [-1, 0, 0], 120), from([27, 8, -10], TO_STREET, 100), from([39, 8, 2], [1, 0, 0], 60)], roof: [from([0, 40, 18], UP, 9000)],
};
const light = roomLight({ windows: WINDOWS, lamps: LAMPS, sunk: { hall: .42, whales: .4, africa: .34, penguins: .5, aquarium: .3, tank: .5, planetarium: .3, rainforest: .42, roof: .55 } });

/** All at once (the tests). */
export function drawRooms() { const steps = roomsInSteps(); for (;;) { const { value, done } = steps.next(); if (done) return value; } }

/** The rooms in small steps, so that the game can draw its pictures in between; returns { parts }. */
export function* roomsInSteps() {
  const pen = createPen({ light, start: 'hall', shade: ([u, y, v], n) => {
    if (n[1] < .9 || Math.abs(y - FLOOR) > .06) return 1;
    let k = 1;
    for (const t of THINGS) { const d = t.r ? Math.hypot(u - t.at[0], v - t.at[1]) - t.r * .85 : Math.hypot(Math.max(0, Math.abs(u - t.at[0]) - t.hu * .85), Math.max(0, Math.abs(v - t.at[1]) - t.hv * .85)); if (d < 1.4) k = Math.min(k, .64 + .36 * Math.max(0, Math.min(1, d / .9))); }
    return k;
  } });
  const { set, quad, flat, box, lathe, tri, bar, disc, place, corner } = pen;
  let room = 'hall', seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, spread = (a) => (random() - .5) * 2 * a;
  const use = (mat, tint, more) => set({ mat, tint, room, ...more }), plain = (tint, more) => use('plain', tint, more);
  const cell = (i) => { const x = (i % 4) / 4, y = 1 - Math.floor(i / 4) / 4; return [x + .002, y - .248, x + .248, y - .002]; };
  const both = (a, b, c, d, n, o) => { quad(a, b, c, d, n, o); quad(a, b, c, d, n.map((x) => -x), o); };

  /** A wall along u or v seen from `n`: s runs with the plan's own number. */
  function wall(axis, at, side, s0, s1, y0, y1, holes = [], o = {}) {
    const n = axis === 'u' ? [0, 0, side] : [side, 0, 0], p = (s, y) => (axis === 'u' ? [s, y, at] : [at, y, s]);
    const piece = (a, b, c, d) => { if (b - a > .01 && d - c > .01) quad(p(a, c), p(b, c), p(b, d), p(a, d), n, { cell: 2.4, size: 3, ...o }); };
    let done = s0;
    for (const [a, b, top] of [...holes].sort((x, y) => x[0] - y[0])) { piece(done, a, y0, y1); piece(a, b, top, y1); done = b; }
    piece(done, s1, y0, y1);
  }
  /** A flat floor or ceiling with a round hole or a round patch cut from a square. */
  function around([u, v], r, half, y, up, o) {
    const n = 40, edge = (a) => { const c = Math.cos(a), s = Math.sin(a), k = half / Math.max(Math.abs(c), Math.abs(s)); return [u + c * k, y, v + s * k]; }, ring = (a) => [u + r * Math.cos(a), y, v + r * Math.sin(a)];
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU, b = ((k + 1) / n) * TAU; quad(ring(a), ring(b), edge(b), edge(a), [0, up, 0], o); }
  }
  /** Quads of a round wall about [u, v]: from (r0, y0) to (r1, y1), its good side out (1) or in (-1). */
  function round([u, v], r0, y0, r1, y1, side, { a0 = 0, a1 = TAU, n = 36, uv = null, ...o } = {}) {
    const l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = ((y1 - y0) / l) * side, ny = ((r0 - r1) / l) * side;
    for (let k = 0; k < n; k++) {
      const a = a0 + ((a1 - a0) * k) / n, b = a0 + ((a1 - a0) * (k + 1)) / n, m = (a + b) / 2, p = (r, t, y) => [u + r * Math.cos(t), y, v + r * Math.sin(t)];
      quad(p(r0, a, y0), p(r0, b, y0), p(r1, b, y1), p(r1, a, y1), [Math.cos(m) * nr, ny, Math.sin(m) * nr], uv ? { uv: [uv[0] + ((uv[2] - uv[0]) * k) / n, uv[1], uv[0] + ((uv[2] - uv[0]) * (k + 1)) / n, uv[3]] } : { size: 3, ...o });
    }
  }
  /** A body from rings along x: [[x, y of its middle, half width, half height], ...]. */
  function body(rings, n = 10) {
    const at = ([x, y, w, h], k) => { const a = (k / n) * TAU; return [x, y + Math.sin(a) * h, Math.cos(a) * w]; };
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < n; k++) { const a = ((k + .5) / n) * TAU, p = rings[i - 1], q = rings[i], lean = (p[2] + p[3] - q[2] - q[3]) / 2 / (Math.abs(q[0] - p[0]) || 1) * Math.sign(q[0] - p[0]), m = Math.hypot(1, lean); quad(at(p, k), at(p, k + 1), at(q, k + 1), at(q, k), [lean / m, Math.sin(a) / m, Math.cos(a) / m]); }
  }
  const ball = (x, y, z, r, n = 8, k = 1) => lathe(x, z, Array.from({ length: 6 }, (_, i) => { const t = (i / 5 - .5) * Math.PI; return [r * Math.cos(t), y + r * k * Math.sin(t)]; }).map(([a, b]) => [Math.abs(a) < 1e-4 ? 0 : a, b]), n);
  const lamp = ([u, y, v], top) => { plain(TRIM, { bright: LAMP }); lathe(u, v, [[0, y - .28], [.34, y - .22], [.385, y - .13]], 14); plain(STEEL); lathe(u, v, [[.38, y - .14], [.3, y + .1], [.06, y + .24], [0, y + .25]], 14); bar([u, y + .2, v], [u, top, v], .025); };

  // --- floors ---
  const F = { cell: 2.6, size: 3 }, ground = (u0, v0, u1, v1, o = F) => flat(u0, v0, u1, v1, FLOOR, 1, o);
  use('floor', WHITE); ground(-44.6, -39.4, 29.4, -20.2); yield; ground(-44.6, -20.2, 48, 0); yield; ground(-44.6, 0, 48, 18.8); yield; ground(-PORCH, -41.7, PORCH, -39.4);
  room = 'whales'; use('floor', WHITE); ground(-73.8, -39.4, -44.6, 18); yield;
  room = 'africa'; use('floor', hex(0xe6d2b4)); ground(29.4, -39, 75.2, -20.2); yield;
  room = 'aquarium'; use('floor', hex(0x7d93a8)); ground(-44, 18.8, -5, TANKS); ground(5, 18.8, 48, TANKS); ground(-5, 18.8, 5, 26); ground(-5, 36, 5, TANKS); around(SWAMP.at, SWAMP.r - .1, 5, FLOOR, 1, { size: 3, cell: 2 }); yield;

  // --- the hall: its ceiling with the wells of the spheres and the piazza, its walls, the glass front ---
  room = 'hall'; plain(PAINT);
  const C = { cell: 3.4 }, over = (u0, v0, u1, v1) => flat(u0, v0, u1, v1, HIGH, -1, C);
  over(-44, -39.4, 29.4, -20.2); yield; over(-44, -20.2, 48, -13); over(-44, 17, 48, 18); over(-44, -13, -43, 17); over(-13, -13, -11, 17); over(11, -13, 12, 17); over(42, -13, 48, 17); over(-11, -13, 11, -12); over(-11, 14, 11, 17); yield;
  for (const [id, d] of Object.entries(DOMES)) {
    room = 'hall'; plain(PAINT); around(d.at, WELL, 15, HIGH, -1, {});
    const N = 7, under = (r) => mound(id, r) - .34; round(d.at, WELL, HIGH, WELL, under(WELL), -1, { n: 40 });
    for (let k = 0; k < N; k++) { const r0 = WELL * (1 - k / N), r1 = WELL * (1 - (k + 1) / N); round(d.at, r0, under(r0), r1, under(r1), -1, { n: 40 }); }
    plain(TRIM); round(d.at, WELL + .25, HIGH - .02, WELL - .12, HIGH - .16, -1, { n: 40 }); round(d.at, WELL - .12, HIGH - .16, WELL - .12, HIGH + .2, -1, { n: 40 }); yield;
  }
  { const [u0, v0, u1, v1] = PIAZZA, top = ROOF + .55; plain(TRIM); wall('u', v0, 1, u0, u1, HIGH, top); wall('u', v1, -1, u0, u1, HIGH, top); wall('v', u0, 1, v0, v1, HIGH, top); wall('v', u1, -1, v0, v1, HIGH, top); }
  const hole = (id) => { const w = WAYS.find((x) => x.id === id), [a, , c] = w.ring; return w.along === 'u' ? [a[1], c[1], FLOOR + w.height] : [a[0], c[0], FLOOR + w.height]; };
  plain(PAINT); wall('v', -44, 1, GLASS, 18, FLOOR, HIGH, [hole('hall-whales')]); wall('v', 48, -1, -20.2, 18, FLOOR, HIGH); wall('u', -20.2, 1, 29.4, 48, FLOOR, HIGH); yield;
  const doors = ['hall-sea', 'hall-sea-west', 'hall-sea-east'].map(hole); wall('u', 18, -1, -44, 48, FLOOR, HIGH, doors); yield;
  use('stone', WHITE); wall('v', 29.4, -1, GLASS, -20.2, FLOOR, HIGH, [hole('hall-africa')], { size: 3.6 }); yield;
  // the linings of the openings
  for (const w of WAYS) { const [[a0, b0], , [a1, b1]] = w.ring, y = FLOOR + w.height, u0 = w.along === 'u' ? Math.max(a0, w.id === 'hall-whales' ? -44.6 : 29.4) : a0, u1 = w.along === 'u' ? Math.min(a1, w.id === 'hall-whales' ? -44 : 30) : a1, v0 = w.along === 'v' ? 18 : b0, v1 = w.along === 'v' ? 18.8 : b1; plain(TRIM);
    if (w.along === 'u') { wall('u', b0, 1, u0, u1, FLOOR, y); wall('u', b1, -1, u0, u1, FLOOR, y); } else { wall('v', a0, 1, v0, v1, FLOOR, y); wall('v', a1, -1, v0, v1, FLOOR, y); } flat(u0, v0, u1, v1, y, -1); }
  // the front: clear panes between slim posts, also behind the whales
  for (const [r, u0, u1] of [['whales', -73.8, -44], ['hall', -44, 29.4]]) {
    room = r; plain(STEEL);
    for (let u = Math.ceil(u0 / 1.5) * 1.5; u <= u1; u += 1.5) { const y = Math.abs(u) < PORCH - .1 ? FLOOR + 3.95 : FLOOR - .1; box(u, (y + HIGH + .4) / 2, GLASS, .04, (HIGH + .4 - y) / 2, .09, 'yY'); }
    for (const y of [4.3, 7.4]) box((u0 + u1) / 2, y, GLASS, (u1 - u0) / 2, .05, .07, 'xX'); if (u1 < 0) box((u0 + u1) / 2, FLOOR + .05, GLASS, (u1 - u0) / 2, .12, .1); else for (const [a, b] of [[u0, -PORCH], [PORCH, u1]]) box((a + b) / 2, FLOOR + .05, GLASS, (b - a) / 2, .12, .1);
    use('glass', WHITE); quad([u0, FLOOR + (r === 'hall' ? 3.95 : 0), GLASS], [u1, FLOOR + (r === 'hall' ? 3.95 : 0), GLASS], [u1, HIGH, GLASS], [u0, HIGH, GLASS], TO_STREET);
    if (r === 'hall') for (const [a, b] of [[u0, -PORCH], [PORCH, u1]]) quad([a, FLOOR, GLASS], [b, FLOOR, GLASS], [b, FLOOR + 3.95, GLASS], [a, FLOOR + 3.95, GLASS], TO_STREET);
    yield;
  }
  { room = 'hall'; const v = DOOR.at[1], top = 4.2; plain(PAINT); flat(-PORCH, v, PORCH, GLASS, top - .02, -1, C); plain(IRON);
    for (const s of [-1, 1]) for (const z of [v, GLASS]) box(s * PORCH, top / 2, z, .06, top / 2, .06, 'yY');
    use('glass', WHITE); for (const [a, b, y0, y1] of [[-PORCH, -1.45, FLOOR, top], [1.45, PORCH, FLOOR, top], [-1.45, 1.45, FLOOR + DOOR.height + .1, top]]) quad([a, y0, v], [b, y0, v], [b, y1, v], [a, y1, v], TO_STREET);
    for (const s of [-1, 1]) quad([s * PORCH, FLOOR, v], [s * PORCH, FLOOR, GLASS], [s * PORCH, top, GLASS], [s * PORCH, top, v], [s, 0, 0]);
    plain(IRON); flat(-3.4, v + .3, 3.4, GLASS + 2.4, FLOOR + .012, 1); } // (a mat)
  for (const l of LAMPS.hall) lamp(l.at, HIGH); yield;
  // slim steel columns with their four arms
  for (const [u, v] of [[-15, -22], [15, -22], [-15, 15.9], [15, 15.9], [-40, -22], [40, -16]]) { plain(TRIM); lathe(u, v, [[.34, FLOOR], [.34, FLOOR + .1], [.17, FLOOR + .16], [.17, HIGH - 1.6]], 12); for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; bar([u, HIGH - 1.75, v], [u + 1.7 * Math.cos(a), HIGH, v + 1.7 * Math.sin(a)], .12); } }
  // the old aquarium's classical front round the way to the sea
  { use('stone', WHITE); const at = 17.3; for (const s of [-1, 1]) for (const u of [4.3, 6.9]) { lathe(s * u, at, [[.62, FLOOR], [.62, FLOOR + .3], [.5, FLOOR + .42], [.46, 5.6], [.4, 5.7], [.58, 5.95]], 16, .02); box(s * u, 6.06, at, .66, .12, .66); }
    box(0, 6.5, at + .1, 8, .32, .62); plain(TRIM); box(0, 6.92, at, 8.3, .1, .8); use('stone', WHITE); const y0 = 7.02, y1 = 9; for (const z of [at - .5]) { tri([-8, y0, z], [8, y0, z], [0, y1, z], TO_STREET); } plain(TRIM); for (const s of [-1, 1]) { bar([s * 8.4, y0 + .02, at - .1], [0, y1 + .1, at - .1], .3, 1.3); }
    plain(BRASS); lathe(0, at - .55, [[0, 7.55], [.4, 7.6], [.52, 7.85], [.3, 8.15], [0, 8.3]], 14); for (const s of [-1, 1]) bar([s * .45, 7.7, at - .55], [s * 1.5, 7.45, at - .55], .16); }
  yield;

  // --- the two spheres ---
  const rowsOf = (d, r) => { const top = 3.25, out = [FLOOR, 1.8, top]; for (let k = 1; k <= 9; k++) out.push(d.up + r * Math.sin(Math.asin((top - d.up) / r) + ((Math.PI / 2 - Math.asin((top - d.up) / r)) * k) / 9)); return out; };
  function* sphere(d, r, side, paint) {
    const gap = Math.asin(DOME_DOOR / FOOT_IN), ys = rowsOf(d, r), R = (y) => girth({ up: d.up, r }, y);
    for (let j = 1; j < ys.length; j++) { paint(j, ys); round(d.at, R(ys[j - 1]), ys[j - 1], R(ys[j]), ys[j], side, { a0: d.door + gap, a1: d.door + TAU - gap, n: 35 }); if (j > 2) round(d.at, R(ys[j - 1]), ys[j - 1], R(ys[j]), ys[j], side, { a0: d.door - gap, a1: d.door + gap, n: 2 }); yield; }
  }
  const portal = (d, tint) => place({ at: d.at, turn: d.door }, () => { plain(tint); for (const s of [-1, 1]) box(11.05, FLOOR + 1.6, s * (DOME_DOOR + .2), 1.35, 1.6, .2, 'y'); box(11.05, FLOOR + 3.15, 0, 1.35, .25, DOME_DOOR + .4); });
  { const d = DOMES.planetarium; room = 'hall'; yield* sphere(d, d.r, 1, (j) => plain(j % 2 ? PAINT : TRIM)); portal(d, NAVY);
    plain(SHADE); round(d.at, girth(d, d.up) + .06, d.up - .12, girth(d, d.up) + .06, d.up + .12, 1); 
    room = 'planetarium'; plain(DEEP); { const [u, v] = d.at; for (let k = 0; k < 36; k++) { const a = (k / 36) * TAU, b = ((k + 1) / 36) * TAU, p = (r, t) => [u + r * Math.cos(t), FLOOR + .015, v + r * Math.sin(t)]; for (const [r0, r1] of [[0, 5], [5, FOOT_IN + .1]]) if (r0) quad(p(r0, a), p(r0, b), p(r1, b), p(r1, a), UP); else tri(p(0, 0), p(r1, a), p(r1, b), UP); } }
    const r = d.r - .3, gap = Math.asin(DOME_DOOR / FOOT_IN), ys = rowsOf(d, r), R = (y) => girth({ up: d.up, r }, y), M = 40, low = Math.acos((3.25 - d.up) / r);
    plain(NAVY); for (let j = 1; j < 3; j++) round(d.at, R(ys[j - 1]), ys[j - 1], R(ys[j]), ys[j], -1, { a0: d.door + gap, a1: d.door + TAU - gap, n: 35 });
    for (let j = 3; j < ys.length; j++) { use('stars', WHITE, { bright: [1, 1] }); for (let k = 0; k < M; k++) { const a = (k / M) * TAU, b = ((k + 1) / M) * TAU, p = (y, t) => [d.at[0] + R(y) * Math.cos(t), y, d.at[1] + R(y) * Math.sin(t)], q = (y, t) => { const far = Math.acos(Math.min(1, (y - d.up) / r)) / low; return [.5 + .49 * far * Math.cos(t), .5 + .49 * far * Math.sin(t)]; }, c = [[ys[j - 1], a], [ys[j - 1], b], [ys[j], b], [ys[j], a]]; for (const i of [0, 1, 2, 0, 2, 3]) corner(p(...c[i]), [0, -1, 0], q(...c[i])); } yield; }
    plain(hex(0x4a8bd0), { bright: [.8, .8] }); round(d.at, R(3.2) - .02, 3.2, R(3.3) - .02, 3.3, -1); // (a line of blue light under the sky)
    for (const [row, radius] of ROWS.entries()) for (let q = 0; q < 4; q++) { const cut = AISLE / radius, a0 = (q * Math.PI) / 2 + cut, a1 = ((q + 1) * Math.PI) / 2 - cut, n = Math.floor(((a1 - a0) * radius) / .66);
      for (let k = 0; k < n; k++) { const a = a0 + ((a1 - a0) * (k + .5)) / n; place({ at: [d.at[0] + radius * Math.cos(a), d.at[1] + radius * Math.sin(a)], turn: a - Math.PI / 2 }, () => { plain(hex(row % 2 ? 0x34598c : 0x2b4d7c)); box(0, .42 + FLOOR, 0, .26, .07, .26); quad([-.26, FLOOR + .42, .2], [.26, FLOOR + .42, .2], [.26, FLOOR + 1.02, .36], [-.26, FLOOR + 1.02, .36], [0, .26, -.96]); quad([-.26, FLOOR + .42, .22], [.26, FLOOR + .42, .22], [.26, FLOOR + 1.02, .38], [-.26, FLOOR + 1.02, .38], [0, -.26, .96]); plain(IRON); box(0, FLOOR + .18, 0, .06, .18, .16, 'yY'); }); } yield; } }
  { const d = DOMES.rainforest, ys = rowsOf(d, d.r), R = (y) => girth(d, y), [u, v] = d.at; room = 'hall'; portal(d, TRIM);
    yield* sphere(d, d.r, 1, () => use('glass', WHITE)); room = 'rainforest'; plain(TRIM);
    const gap = Math.asin(DOME_DOOR / FOOT_IN), N = 24, p = (y, a, r = R(y)) => [u + r * Math.cos(a), y, v + r * Math.sin(a)];
    for (let k = 0; k < N; k++) { const a = d.door + gap + ((TAU - 2 * gap) * k) / (N - 1); for (let j = 1; j < ys.length - (k % 2 ? 2 : 0); j++) bar(p(ys[j - 1], a), p(ys[j], a), .09, .12); } yield;
    for (let j = 1; j < ys.length - 1; j++) for (let k = 0; k < 36; k++) { const a = d.door + (k / 36) * TAU, b = d.door + ((k + 1) / 36) * TAU, m = Math.abs(Math.atan2(Math.sin((a + b) / 2 - d.door), Math.cos((a + b) / 2 - d.door))); if (j < 2 && m < gap + .05) continue; bar(p(ys[j], a), p(ys[j], b), .07, .09); }
    plain(SHADE); round(d.at, R(FLOOR) + .12, FLOOR + .5, R(FLOOR) + .02, FLOOR, 1, { a0: d.door + gap, a1: d.door + TAU - gap, n: 34 }); round(d.at, R(FLOOR) - .1, FLOOR, R(FLOOR) - .1, FLOOR + .5, -1, { a0: d.door + gap, a1: d.door + TAU - gap, n: 34 }); yield; }

  // --- the rainforest: floor, ramp, treetops, trees ---
  room = 'rainforest';
  const [RU, RV] = RAMP.at, polar = (r, a, y) => [RU + r * Math.cos(a), y, RV + r * Math.sin(a)];
  plain(hex(0xb7a78a)); for (let k = 0; k < 36; k++) { const a = (k / 36) * TAU, b = ((k + 1) / 36) * TAU; quad(polar(1, a, FLOOR + .015), polar(1, b, FLOOR + .015), polar(FOOT_IN - .1, b, FLOOR + .015), polar(FOOT_IN - .1, a, FLOOR + .015), UP, { cell: 3.2 }); }
  { const n = 44, step = RAMP.sweep / n, y = (k) => RAMP.from + ((RAMP.to - RAMP.from) * k) / n;
    for (let k = 0; k < n; k++) { const a = RAMP.start + step * k, b = a + step, y0 = y(k), y1 = y(k + 1), T = .24, side = (r, s) => { const m = (a + b) / 2; quad(polar(r, a, y0 - T), polar(r, b, y1 - T), polar(r, b, y1 + .1), polar(r, a, y0 + .1), [Math.cos(m) * s, 0, Math.sin(m) * s]); };
      plain(hex(k % 2 ? 0xbf9467 : 0xb88c5e)); quad(polar(RAMP.r0, a, y0), polar(RAMP.r0, b, y1), polar(RAMP.r1, b, y1), polar(RAMP.r1, a, y0), UP); plain(TRIM); quad(polar(RAMP.r0, a, y0 - T), polar(RAMP.r0, b, y1 - T), polar(RAMP.r1, b, y1 - T), polar(RAMP.r1, a, y0 - T), [0, -1, 0]);
      for (const [r, s] of [[RAMP.r1 + .06, 1], [RAMP.r1, -1], [RAMP.r0 - .06, -1], [RAMP.r0, 1]]) side(r, s);
      plain(STEEL); for (const r of [RAMP.r0 - .03, RAMP.r1 + .03]) { const [q0, q1] = [polar(r, a, y0), polar(r, b, y1)]; box(q0[0], y0 + .52, q0[2], .025, .52, .025, 'yY'); for (const h of [.35, .7]) bar([q0[0], y0 + h, q0[2]], [q1[0], y1 + h, q1[2]], .018); plain(WOOD); bar([q0[0], y0 + 1.06, q0[2]], [q1[0], y1 + 1.06, q1[2]], .07); plain(STEEL); }
      if (k % 6 === 3) { plain(TRIM); const [c0, , c1] = polar(RAMP.r1 - .2, a, 0); bar([c0, y0 - T, c1], [RU + 9.6 * Math.cos(a), Math.max(FLOOR, y0 - T - 2.4), RV + 9.6 * Math.sin(a)], .09); } if (k % 11 === 10) yield; } }
  { const ring = platform(), n = ring.length / 2, y = TREETOPS; plain(hex(0xb88c5e));
    for (let k = 1; k < n; k++) { const [a, b, c, d] = [ring[k - 1], ring[k], ring[2 * n - 1 - k], ring[2 * n - k]].map(([u, v]) => [u, v]); for (const [h, up] of [[y, 1], [y - .24, -1]]) { plain(up > 0 ? hex(0xb88c5e) : TRIM); quad([a[0], h, a[1]], [b[0], h, b[1]], [c[0], h, c[1]], [d[0], h, d[1]], [0, up, 0], { cell: 2 }); } }
    const line = [...ring.slice(0, n), ...ring.slice(n), ring[0]]; for (let k = 1; k < line.length; k++) { const [a, b] = [line[k - 1], line[k]], long = Math.hypot(b[0] - a[0], b[1] - a[1]), first = k === line.length - 1, e = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]; for (const s of [-1, 1]) { plain(TRIM); quad([a[0], y - .24, a[1]], [b[0], y - .24, b[1]], [b[0], y + .1, b[1]], [a[0], y + .1, a[1]], [e[1] * s, 0, -e[0] * s]); } const stop = first ? 1 - (RAMP.r1 - RAMP.r0) / long : 1, q = [a[0] + (b[0] - a[0]) * stop, a[1] + (b[1] - a[1]) * stop]; plain(WOOD); bar([a[0], y + 1.06, a[1]], [q[0], y + 1.06, q[1]], .07); plain(STEEL); for (const h of [.35, .7]) bar([a[0], y + h, a[1]], [q[0], y + h, q[1]], .018); box(a[0], y + .52, a[1], .025, .52, .025, 'yY'); }
    yield; }
  // the lift: a glass car at each stop, its frame down to the floor
  for (const [i, { at: [u, v], floor, out }] of LIFT.entries()) {
    room = i === 2 ? 'roof' : 'rainforest'; const top = floor + 2.6, e = (CAR + SHAFT) / 2; plain(STEEL); for (const a of [-1, 1]) for (const b of [-1, 1]) box(u + a * e, (floor + (i ? top : TREETOPS - .24)) / 2, v + b * e, .06, ((i ? top : TREETOPS - .24) - floor) / 2, .06, i ? 'y' : 'yY');
    plain(TRIM); box(u, top + .06, v, SHAFT, .08, SHAFT); plain(WHITE, { bright: LAMP }); flat(u - .5, v - .5, u + .5, v + .5, top - .03, -1); plain(IRON); flat(u - CAR, v - CAR, u + CAR, v + CAR, floor + .02, 1);
    use('glass', WHITE); const up = i ? top : TREETOPS - .24; for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const open = du === Math.sign(out[0]) && dv === Math.sign(out[1]), y0 = open ? top : floor; if (up - y0 < .1) continue; if (du) quad([u + du * e, y0, v - e], [u + du * e, y0, v + e], [u + du * e, up, v + e], [u + du * e, up, v - e], [du, 0, 0]); else quad([u - e, y0, v + dv * e], [u + e, y0, v + dv * e], [u + e, up, v + dv * e], [u - e, up, v + dv * e], [0, 0, dv]); }
    // an arrow over the way in
    const w = place, s = out[0] ? [0, 1] : [1, 0], c = [u + Math.sign(out[0]) * (e + .09), v + Math.sign(out[1]) * (e + .09)], n = [Math.sign(out[0]), 0, Math.sign(out[1])], flip = i === 2 ? -1 : 1; void w; plain(WHITE, { bright: LAMP }); tri([c[0] - s[0] * .2, top + .26 - .14 * flip + .16, c[1] - s[1] * .2], [c[0] + s[0] * .2, top + .26 - .14 * flip + .16, c[1] + s[1] * .2], [c[0], top + .26 + .2 * flip + .16, c[1]], n);
  }
  yield;
  room = 'rainforest';
  /** One long leaf that bends down, seen from both sides. */
  const frond = (at, a, long, wide, rise, tint) => { plain(tint); const d = [Math.cos(a), Math.sin(a)], p = (t, s) => [at[0] + d[0] * long * t - d[1] * s, at[1] + rise * t * (1 - t) * 4 - long * .42 * t * t, at[2] + d[1] * long * t + d[0] * s], w = [.25, 1, .7, 0]; for (let k = 0; k < 3; k++) { const [t0, t1] = [k / 3, (k + 1) / 3]; both(p(t0, -wide * w[k]), p(t0, wide * w[k]), p(t1, wide * w[k + 1]), p(t1, -wide * w[k + 1]), [0, 1, 0]); } };
  const fern = (u, v, y, size, n = 8, tint = LEAVES[Math.floor(random() * 5)]) => { const turn = random() * 6; for (let k = 0; k < n; k++) frond([u, y, v], turn + (k / n) * TAU + spread(.2), size * (.8 + random() * .4), size * .13, size * .42, tint.map((c) => c * (.8 + random() * .4))); };
  const palm = (u, v, y, h, size) => { plain(BARK); let p = [u, y, v]; for (let k = 1; k <= 4; k++) { const q = [u + Math.sin(k * .4 + u) * .1 * k, y + (h * k) / 4, v + Math.cos(k * .5 + v) * .08 * k]; bar(p, q, .2 - k * .02); p = q; } fern(p[0], p[2], p[1], size, 11); };
  /** A tuft of pointed leaves round one twig: many small ones read as a crown, a few large ones as cut paper. */
  const tuft = (c, size, n = 11) => { if (Math.hypot(c[0] - RU, c[1] - DOMES.rainforest.up, c[2] - RV) > DOMES.rainforest.r - .5 - size * 1.3) return; const shade = .62 + random() * .5, tint = LEAVES[Math.floor(random() * 5)]; for (let k = 0; k < n; k++) { const a = k * 2.4 + random(), up = 1 - (2 * k + 1) / n, flat = Math.sqrt(1 - up * up), d = [Math.cos(a) * flat, up * .6, Math.sin(a) * flat], side = [-Math.sin(a) * size * .24, spread(size * .12), Math.cos(a) * size * .24], at = (t, s) => c.map((x, i) => x + d[i] * size * t + side[i] * s - (i === 1 ? size * .3 * t * t : 0)); plain(tint.map((x) => x * shade * (.8 + random() * .45 + up * .18))); both(at(.15, 0), at(.6, 1), at(1.2, 0), at(.6, -1), UP); } };
  for (const b of BEDS) { const n = 12; for (let k = 0; k < n; k++) { const a = b.a0 + ((b.a1 - b.a0) * k) / n, c = b.a0 + ((b.a1 - b.a0) * (k + 1)) / n, m = (a + c) / 2, top = FLOOR + .42; plain(SOIL); quad(polar(b.r0, a, top), polar(b.r0, c, top), polar(b.r1, c, top), polar(b.r1, a, top), UP, { cell: 2 }); plain(ROCK); for (const [r, s] of [[b.r1, 1], [b.r0, -1]]) for (const [w, y] of [[s, FLOOR], [-s, top - .02]]) quad(polar(r, a, y), polar(r, c, y), polar(r, c, top + .08), polar(r, a, top + .08), [Math.cos(m) * w, 0, Math.sin(m) * w]); }
    plain(ROCK); for (const a of [b.a0, b.a1]) for (const s of [-1, 1]) quad(polar(b.r0, a, FLOOR), polar(b.r1, a, FLOOR), polar(b.r1, a, FLOOR + .5), polar(b.r0, a, FLOOR + .5), [-Math.sin(a) * s, 0, Math.cos(a) * s]);
    for (let k = 0; k < 44; k++) { const a = b.a0 + .1 + random() * (b.a1 - b.a0 - .2), r = b.r0 + .4 + random() * (b.r1 - b.r0 - 1.1), [u, , v] = polar(r, a, 0); if (k < 4) palm(u, v, FLOOR + .4, 3 + random() * 3.6, 2); else fern(u, v, FLOOR + .42 + random() * .3, .6 + random() * (k % 6 === 1 && r > 3.6 && r < 5.8 ? 1 : .7), k % 6 === 1 ? 11 : 8); if (k % 5 === 0) { plain([hex(0xe0457b), hex(0xf2a12f), hex(0xc94fd0)][k % 3]); for (let j = 0; j < 5; j++) ball(u + spread(.4), FLOOR + 1.1 + random() * .5, v + spread(.4), .045, 5); } if (k % 9 === 8) yield; } yield; }
  { plain(BARK); const root = [[1.05, FLOOR], [.8, FLOOR + .7], [.56, FLOOR + 1.8], [.46, 5], [.4, 10], [.3, 14.5]]; lathe(RU, RV, root, 12, .05); for (let k = 0; k < 6; k++) { const a = k * 1.05; bar(polar(.95, a, FLOOR + .1), polar(.4, a, FLOOR + 2.6), .16, .5); }
    for (let k = 0; k < 11; k++) { const a = k * 2.4, y = 9.8 + k * .52, long = 5.6 - Math.abs(k - 4) * .35, tip = [RU + Math.cos(a) * long, Math.min(y + 2.2, 17.2), RV + Math.sin(a) * long]; plain(BARK); bar([RU, y, RV], tip, .17); bar(tip.map((x, i) => (x + [RU, y, RV][i]) / 2), [tip[0] + spread(1.6), tip[1] + .6, tip[2] + spread(1.6)], .1);
      for (let j = 0; j < 20; j++) { const t = .4 + random() * .66; tuft([RU + Math.cos(a) * long * t + spread(1.5), y + (tip[1] - y) * t + spread(.8), RV + Math.sin(a) * long * t + spread(1.5)], .5 + random() * .35); }
      if (k % 3 === 0) { plain(LEAVES[1]); let p = tip; for (let j = 0; j < 7; j++) { const q = [p[0] + spread(.16), p[1] - 1.1, p[2] + spread(.16)]; if (q[1] < 3) break; bar(p, q, .035); frond(q, random() * 6, .34, .09, .05, LEAVES[j % 5]); p = q; } } yield; } }

  seed = 1994041751; // (the draw the piazza's palms and the reef were looked at with: leaves added above do not move them)
  // --- the piazza's trees and tables, the desks, the tyrant lizard ---
  room = 'hall';
  const kinds = {
    planter({ r }) { plain(TRIM); lathe(0, 0, [[r * .86, 0], [r, .12], [r, .55]], 20); plain(SOIL); disc(0, 0, r - .06, .5, 16); plain(TRIM); lathe(0, 0, [[r - .1, .5], [r, .56]], 20); palm(0, 0, .5, 4.6, 2.3); fern(.3, .2, .5, .8); fern(-.4, -.1, .5, .7); },
    table() { plain(TRIM); lathe(0, 0, [[.3, 0], [.05, .06], [.05, .7]], 10); lathe(0, 0, [[.55, .7], [.56, .74], [0, .745]], 18); disc(0, 0, .55, .7, 14, -1); for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2 + .6; place({ at: [Math.cos(a) * .88, Math.sin(a) * .88], turn: a - Math.PI / 2 }, () => { plain(hex(0xd2563b)); box(0, .45, 0, .2, .02, .2); box(0, .72, .2, .2, .15, .012); plain(STEEL); for (const x of [-.17, .17]) for (const z of [-.17, .17]) box(x, .22, z, .012, .22, .012, 'yY'); }); } },
    desk({ hu, hv }) { plain(WOOD); box(0, .5, 0, hu, .5, hv, 'y'); plain(TRIM); box(0, 1.04, 0, hu + .06, .04, hv + .08); plain(IRON); for (const x of [-1.2, 1.2]) { box(x, 1.3, 0, .22, .15, .015); box(x, 1.13, 0, .03, .06, .03); } },
    bench({ hu, hv }) { plain(WOOD); box(0, .42, 0, hu, .05, hv); plain(IRON); for (const s of [-1, 1]) box(s * (hu - .3), .18, 0, .05, .19, hv - .05, 'yY'); },
    trex() { // (its skeleton, 40 feet in the ground, 28 here; the head low, the tail out straight)
      plain(SHADE); box(0, .2, 0, 4.2, .2, 1.7, 'y'); plain(IRON); box(0, .41, 0, 4.1, .012, 1.6, 'y'); plain(BONE);
      const spine = [[-4, 2.3], [-3.2, 2.45], [-2.4, 2.6], [-1.6, 2.72], [-.8, 2.85], [0, 2.95], [.6, 3.05], [1.2, 3.25], [1.8, 3.6], [2.2, 4], [2.5, 4.35]];
      for (let k = 1; k < spine.length; k++) { const [a, b] = [spine[k - 1], spine[k]]; for (let j = 0; j < 4; j++) { const t = (j + .5) / 4, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, s = .05 + .11 * Math.max(0, 1 - Math.abs(x - .3) / 4.4); box(x, y, 0, .07, s, s); box(x, y + s * 1.9, 0, .03, s, .02); } }
      for (let k = 0; k < 9; k++) { const x = .15 + k * .2, y = 3 + Math.max(0, x - .6) * .42, w = .62 - Math.abs(k - 3) * .05; for (const s of [-1, 1]) { bar([x, y, 0], [x - .08, y - .25, s * w * .8], .045); bar([x - .08, y - .25, s * w * .8], [x - .12, y - .8, s * w], .045); bar([x - .12, y - .8, s * w], [x, y - 1.25 + k * .03, s * w * .45], .04); } }
      for (const s of [-1, 1]) { const f = s > 0 ? .55 : -.5; bar([-.3, 2.75, s * .28], [.15 + f * .5, 1.75, s * .5], .19); bar([.15 + f * .5, 1.75, s * .5], [-.35 + f, 1, s * .5], .14); bar([-.35 + f, 1, s * .5], [f, .52, s * .5], .11); for (const q of [-.2, 0, .2]) bar([f, .5, s * .5], [f + .42, .44, s * .5 + q], .08); box(-.3, 2.85, s * .2, .42, .22, .04); bar([-.2, 2.6, s * .15], [.2, 1.95, s * .1], .1); bar([1.45, 2.75, s * .42], [1.75, 2.45, s * .45], .06); bar([1.75, 2.45, s * .45], [1.98, 2.55, s * .42], .045); }
      // the skull: a deep box of struts, two jaws, teeth
      for (const s of [-1, 1]) { bar([2.45, 4.6, s * .26], [3.0, 4.72, s * .2], .13); bar([3, 4.72, s * .2], [3.75, 4.4, s * .12], .13); bar([2.45, 4.6, s * .26], [2.5, 4.05, s * .28], .12); bar([2.5, 4.05, s * .28], [3.75, 4.12, s * .13], .11); bar([2.95, 4.7, s * .2], [2.95, 4.08, s * .22], .09); bar([3.35, 4.6, s * .16], [3.3, 4.1, s * .18], .07); bar([2.42, 4, s * .26], [3.6, 3.58, s * .12], .13); for (let k = 0; k < 8; k++) { const x = 2.85 + k * .115, z = s * (.21 - k * .011); lathe(x, z, [[0, 3.87 - (k % 3) * .02], [.03, 4.06]], 4); lathe(x - .02, z, [[.026, 3.86 - k * .035], [0, 3.99 - k * .035]], 4); } } box(3.76, 4.26, 0, .05, .13, .13); box(3.62, 3.6, 0, .05, .06, .13);
      plain(IRON); for (const x of [-1.6, 1.1]) bar([x, .4, 0], [x, x < 0 ? 2.7 : 3.1, 0], .05); },
    case({ pick }) { plain(OAK); box(0, .42, 0, 1.45, .42, .65, 'y'); plain(hex([0xb9c9d6, 0xd9c9ac, 0xc3d3bd][pick % 3])); flat(-1.4, -.6, 1.4, .6, .86, 1); for (let k = 0; k < 6; k++) { const x = -1.1 + k * .44, z = spread(.2); if (pick % 2) { plain(hex([0xe7c7a0, 0xd89a7a, 0xf0e4cf][k % 3])); lathe(x, z, [[.02, .86], [.15, .93], [.13, 1], [.07, 1.08], [.02, 1.16], [0, 1.17]], 9, .06); } else { plain([hex(0x7ba6c9), hex(0xa877c4), hex(0x66b58b)][k % 3]); for (let j = 0; j < 4; j++) lathe(x + spread(.09), z + spread(.09), [[.05, .86], [.045, 1 + random() * .16], [0, 1.08 + random() * .16]], 5); } } use('glass', WHITE); box(0, 1.1, 0, 1.44, .24, .64, 'y'); },
    pendulum({ r }) { plain(IRON); lathe(0, 0, [[r - .25, 0], [r - .25, .012]], 32); use('art', WHITE); { const c = cell(13), n = 32; for (let k = 0; k < n; k++) { const a = (k / n) * TAU, b = ((k + 1) / n) * TAU, uv = (t, q) => [(c[0] + c[2]) / 2 + Math.cos(t) * q * .092, (c[1] + c[3]) / 2 + Math.sin(t) * q * .122], R = r - .25; for (const [t, q] of [[0, 0], [b, 1], [a, 1]]) corner([Math.cos(t) * R * q, .03, Math.sin(t) * R * q], UP, uv(t, q)); } }
      plain(BRASS); for (let k = 0; k < 48; k++) { const a = (k / 48) * TAU; lathe(Math.cos(a) * 2.45, Math.sin(a) * 2.45, [[.03, .03], [.025, .22], [0, .24]], 5); } plain(OAK); lathe(0, 0, [[r, .96], [r + .05, 1.02], [r - .08, 1.05], [r - .1, .98]], 32); plain(IRON); for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; box(Math.cos(a) * (r - .03), .49, Math.sin(a) * (r - .03), .025, .49, .025, 'yY'); } use('glass', WHITE); round([0, 0], r - .03, .05, r - .03, .95, 1, { n: 32 }); },
    stars() { plain(IRON); lathe(0, 0, [[1, 0], [1, .3], [.55, .5], [.3, .9], [.3, 1.2]], 18); plain(hex(0x20262e)); ball(0, 1.85, 0, .72, 16); plain(hex(0xbfe0ff), { bright: [1, 1] }); for (let k = 0; k < 40; k++) { const y = -.8 + (k / 39) * 1.6, a = k * 2.4, s = Math.sqrt(1 - Math.min(.99, y * y)); const c = [Math.cos(a) * s * .7, 1.85 + y * .7, Math.sin(a) * s * .7]; box(...c, .022, .022, .022); } },
    touch({ hu, hv }) { plain(ROCK); box(0, .42, 0, hu, .42, hv, 'yY'); plain(hex(0x3a8fb0), { bright: [.55, .6] }); flat(-hu + .15, -hv + .15, hu - .15, hv - .15, .76, 1); plain(TRIM); for (const s of [-1, 1]) { box(0, .87, s * (hv - .08), hu, .04, .1); box(s * (hu - .08), .87, 0, .1, .04, hv); } for (let k = 0; k < 9; k++) { const x = spread(hu - .5), z = spread(hv - .4); plain([hex(0xe2683c), hex(0x8c4fb0), hex(0xf0b63a)][k % 3]); for (let j = 0; j < 5; j++) { const a = (j / 5) * TAU + k; tri([x, .8, z], [x + Math.cos(a) * .2, .775, z + Math.sin(a) * .2], [x + Math.cos(a + .7) * .08, .775, z + Math.sin(a + .7) * .08], UP); tri([x, .8, z], [x + Math.cos(a) * .2, .775, z + Math.sin(a) * .2], [x + Math.cos(a - .7) * .08, .775, z + Math.sin(a - .7) * .08], UP); } } },
    jelly({ r }) { plain(IRON); lathe(0, 0, [[r, 0], [r, .5], [r - .08, .55]], 24); lathe(0, 0, [[r - .08, 4.9], [r, 4.95], [r, SEA_CEILING - FLOOR]], 24); use('art', WHITE, { bright: SEA }); const c = cell(7); for (const s of [0, 1, 2]) round([0, 0], r - .1, .55, r - .1, 4.9, 1, { a0: (s * TAU) / 3, a1: ((s + 1) * TAU) / 3, n: 8, uv: c }); },
  };
  for (const t of THINGS) if (kinds[t.kind]) { const [u, v] = t.at; room = t.kind === 'stars' ? 'planetarium' : u < -44.6 ? 'whales' : u > 30 && v < -20 ? 'africa' : v > 18.8 ? 'aquarium' : 'hall'; place({ at: t.at, turn: t.turn, floor: FLOOR }, () => kinds[t.kind](t)); yield; }

  // --- the whale hall ---
  room = 'whales'; plain(PAINT); flat(-73.8, -39.4, -44.6, 18, HIGH, -1, C); wall('v', -44.6, -1, GLASS, 18, FLOOR, HIGH, [hole('hall-whales')]); yield; plain(hex(0x2f5a78)); wall('v', -73.8, 1, GLASS, 18, FLOOR, HIGH); plain(hex(0x3f6f8e)); wall('u', 18, -1, -73.8, -44.6, FLOOR, HIGH); yield;
  for (const [k, v] of [-31, -19, -7, 5].entries()) { plain(OAK); box(-73.72, 4.1, v, .06, 2.4, 3.2, 'x'); use('art', WHITE); quad([-73.64, 1.85, v + 3.05], [-73.64, 1.85, v - 3.05], [-73.64, 6.35, v - 3.05], [-73.64, 6.35, v + 3.05], [1, 0, 0], { uv: cell([10, 11, 12, 14][k]) }); }
  { const [u, m] = WHALE.at, y = WHALE.y, L = WHALE.long / 2, z = (t) => m - L + t * WHALE.long, sag = (t) => y + .5 * Math.sin(t * Math.PI); plain(BONE);
    for (let k = 0; k < 58; k++) { const t = .235 + (k / 57) * .75, s = .27 * (1 - Math.abs(t - .45) * 1.35); box(u, sag(t), z(t), s, s, .13); box(u, sag(t) + s * 1.9, z(t), .035, s * 1.1, .09); if (t < .85) box(u, sag(t), z(t), s * 2.6, .035, .09); if (k % 20 === 19) yield; }
    for (let k = 0; k < 15; k++) { const t = .25 + k * .0165, w = 1.75 - Math.abs(k - 5) * .07; for (const s of [-1, 1]) { let p = [u, sag(t), z(t)]; for (let j = 1; j <= 5; j++) { const a = (j / 5) * 2.3, q = [u + s * w * Math.sin(a), sag(t) - w * .95 * (1 - Math.cos(a)) * .82, z(t) + j * .13]; bar(p, q, .1); p = q; } } } yield;
    for (const s of [-1, 1]) { let p = [u + s * .75, y - .55, z(.225)]; for (let j = 1; j <= 7; j++) { const t = .225 - (j / 7) * .225, q = [u + s * (.75 + 1.05 * Math.sin((j / 7) * Math.PI * .86)) * (j === 7 ? .3 : 1), y - .75 - .15 * Math.sin((j / 7) * Math.PI), z(t)]; bar(p, q, .26, .32); p = q; } bar([u + s * .8, y + .1, z(.225)], [u + s * .3, y + .25, z(.01)], .3, .22); bar([u + s * .2, y + .32, z(.23)], [u + s * .12, y + .3, z(0)], .2, .18);
      bar([u + s * 1.3, y - .7, z(.28)], [u + s * 2.6, y - 1.5, z(.33)], .26, .16); ball(u + s * 2.6, y - 1.5, z(.33), .2, 8); for (const q of [0, .22, .44]) bar([u + s * 2.6, y - 1.5, z(.33) + q * .5], [u + s * 3.6, y - 2.2, z(.38) + q], .1); }
    body([[0, 0, .1, .1]], 3); place({ at: [u, z(.21)], turn: Math.PI / 2 }, () => body([[-.9, y + .1, .5, .35], [-.3, y + .15, 1.05, .6], [.35, y + .15, .95, .55], [.7, y + .1, .35, .3]], 12)); plain(IRON); for (const t of [.1, .3, .5, .7, .9]) for (const s of [-.5, .5]) bar([u, sag(t) + .3, z(t)], [u + s, HIGH, z(t)], .018); yield; }
  for (const l of LAMPS.whales) lamp(l.at, HIGH); yield;

  // --- the African Hall ---
  room = 'africa'; use('stone', WHITE); const S = { size: 3.6 }, top = 9; wall('u', -39, 1, 30, 75.2, FLOOR, top, [], S); yield; wall('u', -20.8, -1, 30, 75.2, FLOOR, top, [], S); yield; wall('v', 30, 1, -39, -20.8, FLOOR, top, [hole('hall-africa')], S); wall('v', 75.2, -1, -39, -20.8, FLOOR, top, [], S); plain(hex(0xe9dcc2)); flat(30, -39, 75.2, -20.8, top, -1, C); yield;
  plain(hex(0xb98a55)); for (let u = 34; u < 75; u += 5.1) box(u, top - .2, -29.9, .18, .2, 9.1, 'YzZ'); box(52.6, top - .25, -38.9, 22.6, .25, .12, 'YxX'); box(52.6, top - .25, -20.9, 22.6, .25, .12, 'YxX');
  for (const { at: u, side, pick } of DIORAMAS) { const v = side < 0 ? -39 : -20.8, n = -side, face = v + n * .06; plain(OAK); for (const [a, y, hu, hy] of [[0, .78 + .2, 3.35, .18], [0, 4.72, 3.35, .16], [-3.2, 2.85, .16, 1.9], [3.2, 2.85, .16, 1.9]]) box(u + a, y, v + n * .16, hu, hy, .17, side < 0 ? 'z' : 'Z'); plain(IRON); box(u, .68, v + n * .3, 2.4, .08, .28); use('art', WHITE, { bright: [1, 1] }); quad([u - 3.05 * n, 1.15, face], [u + 3.05 * n, 1.15, face], [u + 3.05 * n, 4.58, face], [u - 3.05 * n, 4.58, face], [0, 0, n], { uv: cell(pick) }); use('glass', WHITE); quad([u - 3.05, 1.15, v + n * .3], [u + 3.05, 1.15, v + n * .3], [u + 3.05, 4.58, v + n * .3], [u - 3.05, 4.58, v + n * .3], [0, 0, n]); }
  for (const l of LAMPS.africa) lamp(l.at, top); yield;
  { const { u0, v0, v1 } = PENGUINS, end = 75.1, sill = FLOOR + .55, high = FLOOR + 3.6; room = 'africa'; use('stone', hex(0xe8dcc4)); box((u0 + end) / 2, (high + top) / 2, (v0 + v1) / 2, (end - u0) / 2, (top - high) / 2, (v1 - v0) / 2, 'yYX'); for (const s of [v0, v1]) quad([u0, FLOOR, s], [end, FLOOR, s], [end, high, s], [u0, high, s], [0, 0, s === v0 ? -1 : 1], { size: 3.6, cell: 2.4 }); plain(IRON); box(u0 + .06, (FLOOR + sill) / 2, (v0 + v1) / 2, .1, (sill - FLOOR) / 2 + .04, (v1 - v0) / 2, 'y'); for (const s of [v0, v1]) box(u0 + .06, (sill + high) / 2, s, .1, (high - sill) / 2, .1);
    room = 'penguins'; use('art', WHITE, { bright: [.95, .95] }); quad([end, sill, v0], [end, sill, v1], [end, high, v1], [end, high, v0], [-1, 0, 0], { uv: cell(5) }); plain(hex(0xb9d3df)); for (const s of [v0 + .04, v1 - .04]) quad([u0, sill, s], [end, sill, s], [end, high, s], [u0, high, s], [0, 0, s < -30 ? 1 : -1], { cell: 2 }); flat(u0, v0, end, v1, high, -1, C); plain(hex(0x3f9dbb), { bright: [.7, .7] }); flat(u0 + .1, v0, u0 + 2.6, v1, sill + .1, 1); plain(SAND); flat(u0 + 2.4, v0, end, v1, sill + .25, 1, { cell: 2 }); quad([u0 + 2.4, sill, v0], [u0 + 2.4, sill, v1], [u0 + 2.4, sill + .25, v1], [u0 + 2.4, sill + .25, v0], [-1, 0, 0]);
    for (let k = 0; k < 11; k++) { plain(ROCK.map((x) => x * (.8 + random() * .5))); const r = .35 + random() * .7; lathe(u0 + 2.4 + random() * 1.9, v0 + .8 + ((v1 - v0 - 1.6) * k) / 10, [[r, sill], [r * .9, sill + r * .5], [r * .5, sill + r * .85], [0, sill + r * .9]], 7, .12); } use('glass', WHITE); quad([u0, sill, v0], [u0, sill, v1], [u0, high, v1], [u0, high, v0], [-1, 0, 0]); yield;
    const penguin = (u, v, a, y) => place({ at: [u, v], turn: a, floor: y }, () => { const black = hex(0x23262b); plain(black); lathe(0, 0, [[.05, .02], [.14, .1], [.17, .28], [.13, .46], [.075, .54], [.085, .62], [.05, .69], [0, .71]], 12); plain(TRIM); for (const [y0, y1, w0, w1, z0, z1] of [[.08, .28, .07, .125, -.13, -.176], [.28, .46, .125, .075, -.176, -.14]]) quad([-w0, y0, z0], [w0, y0, z0], [w1, y1, z1], [-w1, y1, z1], [0, 0, -1]); plain(black); for (const s of [-1, 1]) both([s * .15, .46, 0], [s * .19, .44, .05], [s * .25, .16, .04], [s * .22, .16, -.02], [s, 0, 0]); lathe(0, -.12, [[.02, .59], [.015, .62], [0, .63]], 5); plain(hex(0xe59a3a)); for (const s of [-1, 1]) box(s * .06, .015, -.09, .035, .015, .07); });
    for (let k = 0; k < 13; k++) { penguin(u0 + 2.9 + random() * 2.1, v0 + 1 + ((v1 - v0 - 2) * k) / 12, Math.PI * -.5 + spread(1.3), sill + .25); if (k % 5 === 4) yield; } yield; }

  // --- the aquarium ---
  room = 'aquarium'; plain(DEEP); flat(-44, 18.8, 48, TANKS, SEA_CEILING, -1, C); plain(NAVY); wall('u', 18.8, 1, -44, 48, FLOOR, SEA_CEILING, doors); wall('v', -44, 1, 18.8, TANKS, FLOOR, SEA_CEILING); wall('v', 48, -1, 18.8, TANKS, FLOOR, SEA_CEILING); yield;
  const PANE = 15, sill = FLOOR + .55, crown = 5.1; plain(DEEP); wall('u', TANKS, -1, -44, -PANE, FLOOR, SEA_CEILING); wall('u', TANKS, -1, PANE, 48, FLOOR, SEA_CEILING); wall('u', TANKS, -1, -PANE, PANE, FLOOR, sill); wall('u', TANKS, -1, -PANE, PANE, crown, SEA_CEILING); yield;
  plain(BRASS); box(0, sill, TANKS - .05, PANE + .12, .07, .09); box(0, crown, TANKS - .05, PANE + .12, .07, .09); for (const s of [-1, 1]) box(s * (PANE + .05), (sill + crown) / 2, TANKS - .05, .07, (crown - sill) / 2, .09, 'yY');
  use('glass', WHITE); quad([-PANE, sill, TANKS], [PANE, sill, TANKS], [PANE, crown, TANKS], [-PANE, crown, TANKS], [0, 0, -1]);
  room = 'tank'; { const back = 45.7, lo = sill - .1, hi = crown + .1, c = cell(6); use('art', WHITE, { bright: SEA }); for (let k = 0; k < 5; k++) { const a = -PANE - .1 + k * 6.04, b = a + 6.04, f = k % 2; quad([a, lo, back], [b, lo, back], [b, hi, back], [a, hi, back], [0, 0, -1], { uv: f ? [c[2], c[1], c[0], c[3]] : c }); }
    plain(hex(0x2f86b4), { bright: [.7, .7] }); for (const s of [-1, 1]) quad([s * (PANE + .1), lo, TANKS], [s * (PANE + .1), lo, back], [s * (PANE + .1), hi, back], [s * (PANE + .1), hi, TANKS], [-s, 0, 0]); plain(hex(0xc7f2ff), { bright: [1.1, 1.1] }); flat(-PANE - .1, TANKS, PANE + .1, back, hi, -1); plain(SAND.map((x, i) => x * [.62, .9, 1][i]), { bright: [.85, .85] }); flat(-PANE - .1, TANKS, PANE + .1, back, lo + .02, 1);
    const CORAL = [0xf0688c, 0xf39a3c, 0x9f6fe0, 0xf5d451, 0x53c7b0, 0xe2553d].map(hex);
    for (let k = 0; k < 46; k++) { const u = -PANE + .6 + ((2 * PANE - 1.2) * k) / 45 + spread(.2), v = TANKS + .7 + random() * 2.5, size = .3 + random() * .6 + (v - TANKS) * .22; plain(CORAL[k % 6].map((x) => x * (.75 + random() * .35)), { bright: [.95, .95] });
      if (k % 4 === 0) ball(u, lo + size * .35, v, size * .6, 10, .8); else if (k % 4 === 1) for (let j = 0; j < 9; j++) { const a = j * 2.4, p = [u, lo, v], q = [u + Math.cos(a) * size * .4, lo + size * (.6 + random() * .5), v + Math.sin(a) * size * .3]; bar(p, q, .07); bar(q, [q[0] + spread(.2), q[1] + size * .4, q[2] + spread(.15)], .045); } else if (k % 4 === 2) lathe(u, v, [[.06, lo], [.08, lo + size * .5], [size * .55, lo + size * .75], [size * .7, lo + size * .86]], 12, .06); else for (let j = 0; j < 7; j++) lathe(u + spread(size * .4), v + spread(size * .3), [[.05, lo], [.08, lo + size * (.5 + random() * .6)], [0, lo + size * (.7 + random() * .6)]], 6); if (k % 8 === 7) yield; } }
  room = 'aquarium'; for (const [s, i] of [[-1, 8], [1, 9]]) for (const k of [0, 1]) { const u = s * (21.5 + k * 9.5); plain(BRASS); box(u, 2.7, TANKS - .06, 3.7, 1.55, .08, 'Z'); use('art', WHITE, { bright: SEA }); quad([u + 3.55, 1.28, TANKS - .15], [u - 3.55, 1.28, TANKS - .15], [u - 3.55, 4.12, TANKS - .15], [u + 3.55, 4.12, TANKS - .15], [0, 0, -1], { uv: k ? cell(i) : cell(17 - i) }); }
  yield;
  { const { at, r, deep } = SWAMP, [u, v] = at; plain(ROCK); round(at, r - .1, deep, r - .1, FLOOR + .02, -1, { n: 32 }); plain(hex(0x2f4a35), { bright: [.42, .5] }); disc(u, v, r - .1, deep + .55, 32); plain(IRON); for (let k = 0; k < 20; k++) { const a = (k / 20) * TAU; box(u + (r - .04) * Math.cos(a), FLOOR + .5, v + (r - .04) * Math.sin(a), .02, .5, .02, 'yY'); } plain(BRASS); lathe(u, v, [[r - .1, FLOOR + 1], [r, FLOOR + 1.05], [r + .06, FLOOR + 1], [r, FLOOR + .96]], 32); use('glass', WHITE); round(at, r - .04, FLOOR, r - .04, FLOOR + .95, 1, { n: 32 });
    const water = deep + .55; plain(ROCK.map((x) => x * .8)); lathe(u + .3, v - .4, [[2.3, water - .1], [2.1, water + .16], [1.5, water + .27], [0, water + .3]], 14, .05); place({ at: [u + .3, v - .4], turn: .5, floor: water + .28 }, () => { // the white alligator
      const pale = hex(0xf3eedf); plain(pale); body([[-1.85, .1, .015, .015], [-1.3, .12, .07, .06], [-.7, .15, .14, .11], [-.2, .2, .25, .17], [.3, .21, .29, .18], [.72, .19, .2, .14], [.95, .19, .17, .12], [1.12, .18, .16, .1], [1.35, .15, .1, .06], [1.62, .13, .08, .045], [1.72, .13, .03, .02]], 12);
      for (let k = 0; k < 14; k++) { const x = -1.5 + k * .16; for (const s of [-1, 1]) lathe(x, s * (.05 + .02 * Math.min(k, 6) * .5), [[.03, .16 + .013 * Math.min(k, 9)], [0, .27 + .013 * Math.min(k, 9)]], 4); } for (const x of [.55, -.3]) for (const s of [-1, 1]) { bar([x, .16, s * .2], [x + .1, .08, s * .42], .09); bar([x + .1, .08, s * .42], [x + .28, .02, s * .46], .07); } for (const s of [-1, 1]) ball(1.06, .29, s * .09, .045, 6); plain(hex(0xd98d8d)); for (const s of [-1, 1]) box(1.09, .3, s * .12, .012, .014, .014); });
    for (const [a, h] of [[2.6, 4.6], [4.4, 4.4], [.9, 4.7]]) { const c = [u + 3 * Math.cos(a), v + 3 * Math.sin(a)]; plain(BARK); lathe(...c, [[.5, deep], [.26, deep + .9], [.16, h - 1], [.13, SEA_CEILING]], 8, .1); plain(LEAVES[4]); for (let k = 0; k < 5; k++) fern(c[0] + spread(.2), c[1] + spread(.2), 2.6 + k * .5, .8, 5); } plain(hex(0x5c6b3c)); for (const [a, r1] of [[5.4, 2.9], [1.8, 2.6], [3.5, 2.9]]) lathe(u + r1 * Math.cos(a), v + r1 * Math.sin(a), [[.22, water], [.2, water + .07], [.1, water + .13], [0, water + .14]], 9); yield; }

  // --- up on the living roof: boards, a railing ---
  room = 'roof'; { const [[u0, v0], , [u1, v1]] = TOP_DECK, n = 22; for (let k = 0; k < n; k++) { plain(WOOD.map((x) => x * (.86 + (k * 7 % 5) * .06))); flat(u0, v0 + ((v1 - v0) * k) / n + .012, u1, v0 + ((v1 - v0) * (k + 1)) / n - .012, DECK, 1); } plain(IRON); flat(u0, v0, u1, v1, DECK - .03, 1); plain(TRIM); for (const [a, b] of [[[u0, v0], [u1, v0]], [[u1, v0], [u1, v1]], [[u1, v1], [u0, v1]], [[u0, v1], [u0, v0]]]) { const long = Math.hypot(b[0] - a[0], b[1] - a[1]), e = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]; quad([a[0], ROOF - .3, a[1]], [b[0], ROOF - .3, b[1]], [b[0], DECK, b[1]], [a[0], DECK, a[1]], [e[1], 0, -e[0]]); for (let s = 0; s < long; s += 1.4) box(a[0] + e[0] * s, DECK + .55, a[1] + e[1] * s, .03, .55, .03, 'yY'); plain(STEEL); for (const h of [.3, .55, .8]) bar([a[0], DECK + h, a[1]], [b[0], DECK + h, b[1]], .02); plain(WOOD); bar([a[0], DECK + 1.1, a[1]], [b[0], DECK + 1.1, b[1]], .09); plain(TRIM); } }
  yield;
  return { parts: yield* pen.packed() };
}
