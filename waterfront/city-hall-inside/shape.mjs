// The inside of City Hall as triangles, with its light in every corner (../interiors/pen.mjs): pure numbers, so Node can
// test them. look.js makes the surfaces.
import { createPen, hex, roomLight } from '../interiors/pen.mjs';
import { BAY, CHAMBER, CHAMBER_CEILING, COURT, COURT_CEILING, DOOR, EDGE, ENTRY, ENTRY_CEILING, FLOOR, H, HALL_HALF, HIGH, LOW, RING, SECOND, SIDES, SPRING, STAIR, STEPS, THINGS, WALL, WAYS, WEST, piers } from './plan.mjs';

const WHITE = [1, 1, 1], STONE = hex(0xf1e8d6), TRIM = hex(0xf7f0e0), SHADE = hex(0xdccfb6), GOLD = hex(0xd2a24a), BRONZE = hex(0x5b4630), OAK = hex(0x9a6538), DARK = hex(0x4a2f1c), BLUE = hex(0x24406b), IRON = hex(0x2c2c30), PINK = hex(0xd9b6a4), LEAF = hex(0x5f9448), LINEN = hex(0xf6f1e6);
const SKY = [1.15, .2], LAMP = [.95, 1.05]; // (a pane or a globe: its own light by day, in the evening)
/** The dome over the open space: arches from SPRUNG, a ring at the top of the pendentives, the drum, the shell, the eye. */
export const SPRUNG = 15.8, CROWN = SPRUNG + H, DRUM = [27.6, 37], SHELL = 38.4, SHELL_R = 10.2, EYE = 2.8, TOP = SHELL + Math.sqrt(SHELL_R ** 2 - EYE ** 2);

const LANTERNS = [...[-1, 1].flatMap((s) => [-6.9, 0, 6.9].map((v) => [s * 13.3, v])), [-6.9, -13.3], [6.9, -13.3]];
export const LAMPS = {
  entry: [-40, -31, -22].map((v) => ({ at: [0, 4.6, v], size: 1.2 })),
  rotunda: [{ at: [-4.3, 4, 3], size: 1.6 }, { at: [4.3, 4, 3], size: 1.6 }, { at: [0, 12, 0], size: 3.2 }, { at: [-9.4, 9.8, 23], size: 1.2 }, { at: [9.4, 9.8, 23], size: 1.2 }, { at: [0, 12, 15], size: 2.4 }],
  dome: [{ at: [0, 27.4, 0], size: 9 }, { at: [0, 39, 0], size: 7 }],
  ring: LANTERNS.map(([u, v]) => ({ at: [u, 5.6, v], size: 1.1 })), upper: LANTERNS.map(([u, v]) => ({ at: [u, 12.4, v], size: 1.4 })),
  hall: [-1, 1].flatMap((s) => [18.6, 24].map((u) => ({ at: [s * u, 4.1, 0], size: .9 }))),
  court: [-1, 1].flatMap((s) => [-12, -4, 4, 12].map((v) => ({ at: [s * 35.5, 5.4, v], size: 1.7 }))),
  chamber: [31.5, 39].flatMap((v) => [-4.4, 4.4].map((u) => ({ at: [u, 12.6, v], size: 2 }))),
};
const from = (at, out, area) => ({ at, out, area }), UP = [0, 1, 0];
const WINDOWS = {
  entry: [from([0, 4, ENTRY.front], [0, 0, -1], 22), from([0, 3, ENTRY.back], [0, 0, 1], 16)],
  rotunda: [from([0, 30, 0], UP, 420), from([-H, 19.5, 0], [-1, 0, 0], 80), from([H, 19.5, 0], [1, 0, 0], 80), from([0, 19.5, -H], [0, 0, -1], 80), from([0, 19, WEST], [0, 0, 1], 60)],
  dome: [from([0, 26, 0], [0, -1, 0], 260), from([0, TOP, 0], UP, 60), ...[0, 1, 2, 3].map((k) => { const a = (k + .5) * Math.PI / 2; return from([Math.cos(a) * 10.4, 32, Math.sin(a) * 10.4], [Math.cos(a), 0, Math.sin(a)], 70); })],
  ring: SIDES.flatMap((s) => s.bays.filter((b) => b < EDGE).map((b) => { const [u, v] = s.at(b, 0); return from([u, 4.2, v], s.id === 'e' ? [0, 0, 1] : [s.id === 'n' ? 1 : -1, 0, 0], 26); })),
  upper: SIDES.flatMap((s) => s.bays.map((b) => { const [u, v] = s.at(b, 0); return from([u, 11.4, v], s.id === 'e' ? [0, 0, 1] : [s.id === 'n' ? 1 : -1, 0, 0], 34); })),
  hall: [-1, 1].flatMap((s) => [from([s * RING, 2.8, 0], [-s, 0, 0], 14), from([s * COURT.near, 2.8, 0], [s, 0, 0], 20)]),
  court: [-1, 1].flatMap((s) => [-15, -9, -3, 3, 9, 15].flatMap((v) => [-4, 4].map((u) => from([s * 35.5 + u, COURT_CEILING, v], UP, 34)))),
  chamber: [-4.8, 0, 4.8].map((u) => from([u, 12.4, CHAMBER.to], [0, 0, 1], 24)),
};
const light = roomLight({ windows: WINDOWS, lamps: LAMPS, sunk: { entry: .36, rotunda: .36, dome: .4, ring: .32, upper: .34, hall: .36, court: .36, chamber: .32 } });

/** All at once (the tests). */
export function drawRooms() { const steps = roomsInSteps(); for (;;) { const { value, done } = steps.next(); if (done) return value; } }

/** The rooms in small steps, so that the game can draw its pictures in between; returns { parts }. */
export function* roomsInSteps() {
  const pen = createPen({ light, start: 'rotunda', shade: ([u, y, v], n) => {
    if (n[1] < .9) return 1;
    let k = 1;
    for (const t of THINGS) if (Math.abs(y - t.floor) < .06) { const turned = Math.abs(Math.sin(t.turn)) > .7 && t.kind === 'desk', d = Math.hypot(Math.max(0, Math.abs(u - t.at[0]) - (turned ? t.hv : t.hu) * .8), Math.max(0, Math.abs(v - t.at[1]) - (turned ? t.hu : t.hv) * .8)); if (d < 1.2) k = Math.min(k, .66 + .34 * Math.min(1, d / .7)); }
    return k;
  } });
  const { set, quad, flat, box, lathe, tri, bar, disc, place } = pen;
  let room = 'rotunda';
  const use = (mat, tint, more) => set({ mat, tint, room, ...more }), stone = (tint = STONE) => use('stone', tint), plain = (tint) => use('plain', tint);
  const cell = (i) => { const x = (i % 4) / 4, y = 1 - Math.floor(i / 4) / 4; return [x + .002, y - .248, x + .248, y - .002]; };

  /** A wall seen from the side `n`, from a to b (plan points): what one draws on it is at (s along, y, out of it). */
  function wallOf(a, b, n) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], N = [n[0], 0, n[1]];
    const at = (s, y, out = 0) => [a[0] + e[0] * s + n[0] * out, y, a[1] + e[1] * s + n[1] * out];
    const arcOf = (h) => Array.from({ length: 13 }, (_, k) => { const t = Math.PI * (1 - k / 12); return [h.s + h.half * Math.cos(t), h.spring + h.half * Math.sin(t)]; });
    const w = { l, N, at,
      piece(s0, s1, y0, y1, out = 0, o = {}) { if (s1 - s0 > .002 && y1 - y0 > .002) quad(at(s0, y0, out), at(s1, y0, out), at(s1, y1, out), at(s0, y1, out), N, { cell: 1.7, size: 3, ...o }); },
      /** The wall with holes { s, half, bottom, spring (a round head) or top }. */
      fill(y0, y1, holes = [], o = {}) {
        let done = o.from ?? 0; const end = o.to ?? l;
        for (const h of holes) {
          const s0 = h.s - h.half, s1 = h.s + h.half, top = h.top ?? h.spring + h.half;
          w.piece(done, s0, y0, y1, 0, o); w.piece(s0, s1, y0, h.bottom ?? y0, 0, o); w.piece(s0, s1, top, y1, 0, o); done = s1;
          if (h.spring === undefined) continue;
          const arc = arcOf(h);
          for (let k = 1; k < arc.length; k++) quad(at(...arc[k - 1]), at(...arc[k]), at(arc[k][0], top), at(arc[k - 1][0], top), N, { size: 3 });
        }
        w.piece(done, end, y0, y1, 0, o);
      },
      /** The inner side of a hole, `deep` into the wall. */
      reveal(h, deep, y0, o = { size: 3 }) {
        const edge = h.spring === undefined ? [[h.s - h.half, h.top], [h.s + h.half, h.top]] : arcOf(h), line = [[h.s - h.half, h.bottom ?? y0], ...edge, [h.s + h.half, h.bottom ?? y0]], mid = [h.s, ((h.bottom ?? y0) + (h.spring ?? h.top)) / 2];
        for (let k = 1; k < line.length; k++) { const [p, q] = [line[k - 1], line[k]], d = [q[1] - p[1], -(q[0] - p[0])], m = Math.hypot(...d) || 1, f = d[0] * (mid[0] - (p[0] + q[0]) / 2) + d[1] * (mid[1] - (p[1] + q[1]) / 2) > 0 ? 1 / m : -1 / m; quad(at(...p), at(...q), at(...q, -deep), at(...p, -deep), [e[0] * d[0] * f, d[1] * f, e[1] * d[0] * f], { cell: 1.6, ...o }); }
        if (h.bottom !== undefined && h.bottom > y0) quad(at(h.s - h.half, h.bottom), at(h.s + h.half, h.bottom), at(h.s + h.half, h.bottom, -deep), at(h.s - h.half, h.bottom, -deep), [0, 1, 0]);
      },
      /** A glowing pane in a hole, with its bars in the picture. */
      pane(h, deep, size = 3, y0 = 0) {
        const bottom = h.bottom ?? h.spring ?? y0; use('sky', WHITE, { bright: SKY }); // (with no bottom: only the round head)
        if (h.spring === undefined) { w.piece(h.s - h.half, h.s + h.half, bottom, h.top, -deep, { cell: 1e9, size }); return; }
        if (bottom < h.spring) w.piece(h.s - h.half, h.s + h.half, bottom, h.spring, -deep, { cell: 1e9, size });
        const arc = arcOf(h); for (let k = 1; k < arc.length; k++) quad(at(arc[k - 1][0], h.spring, -deep), at(arc[k][0], h.spring, -deep), at(...arc[k], -deep), at(...arc[k - 1], -deep), N, { size });
      },
      /** A moulded band round a hole's head, proud of the wall. */
      hood(h, wide = .3, proud = .07) {
        const arc = arcOf(h), out = arc.map(([s, y]) => [h.s + (s - h.s) * (1 + wide / h.half), h.spring + (y - h.spring) * (1 + wide / h.half)]);
        for (let k = 1; k < arc.length; k++) { const m = [(arc[k][0] + arc[k - 1][0]) / 2 - h.s, (arc[k][1] + arc[k - 1][1]) / 2 - h.spring], d = Math.hypot(...m); quad(at(...arc[k - 1], proud), at(...arc[k], proud), at(...out[k], proud), at(...out[k - 1], proud), N); quad(at(...out[k - 1]), at(...out[k]), at(...out[k], proud), at(...out[k - 1], proud), [e[0] * m[0] / d, m[1] / d, e[1] * m[0] / d]); quad(at(...arc[k - 1]), at(...arc[k]), at(...arc[k], proud), at(...arc[k - 1], proud), [-e[0] * m[0] / d, -m[1] / d, -e[1] * m[0] / d]); }
        for (const s of [-1, 1]) w.block(h.s + s * (h.half + wide / 2), wide / 2 + .06, h.spring - .24, h.spring, proud + .05); // (its two feet)
        w.block(h.s, .24, h.spring + h.half - .1, h.spring + h.half + wide + .16, proud + .12);
      },
      /** A block on the wall. */
      block(s, half, y0, y1, out, inset = 0) {
        w.piece(s - half, s + half, y0, y1, out, { cell: 2.4 });
        for (const k of [-1, 1]) quad(at(s + k * half, y0, inset), at(s + k * half, y0, out), at(s + k * half, y1, out), at(s + k * half, y1, inset), [e[0] * k, 0, e[1] * k], { cell: 2.4, size: 3 });
        quad(at(s - half, y1, inset), at(s + half, y1, inset), at(s + half, y1, out), at(s - half, y1, out), [0, 1, 0]); quad(at(s - half, y0, inset), at(s + half, y0, inset), at(s + half, y0, out), at(s - half, y0, out), [0, -1, 0]);
      },
      /** A band along the wall: [[height from, height to, out], ...] from the bottom up; `gaps`: [[s0, s1], ...] it leaves out. */
      band(steps, tint, gaps = [], ends = 0) {
        let at0 = -ends; const spans = [];
        for (const [a, b] of [...gaps, [l + ends, l + ends]]) { if (a > at0) spans.push([at0, a]); at0 = b; }
        for (const [a, b] of spans) for (const [y0, y1, out, t = tint] of steps) { plain(t); w.block((a + b) / 2, (b - a) / 2, y0, y1, out); }
      },
      /** A flat pilaster with a base and a gilt capital. */
      pilaster(s, half, y0, y1, out = .12) {
        stone(TRIM); w.block(s, half, y0 + .35, y1 - .5, out); plain(SHADE); w.block(s, half + .07, y0, y0 + .35, out + .07); plain(GOLD); w.block(s, half + .05, y1 - .5, y1 - .42, out + .05); plain(TRIM); w.block(s, half + .02, y1 - .42, y1 - .12, out + .03); w.block(s, half + .1, y1 - .12, y1, out + .1);
      },
      /** A shut oak door with a stone head. */
      door(s, half, y0, top) {
        use('wood', OAK); w.block(s, half, y0, top, .03); plain(DARK); w.block(s, .012, y0, top, .04); plain(GOLD); for (const k of [-1, 1]) w.block(s + k * .12, .02, y0 + 1, y0 + 1.25, .08);
        plain(TRIM); for (const k of [-1, 1]) w.block(s + k * (half + .14), .14, y0, top + .1, .1); w.block(s, half + .42, top + .1, top + .42, .14); w.block(s, half + .55, top + .42, top + .54, .24);
      },
    };
    return w;
  }
  /** The four walls of a room's rectangle, seen from inside: { n, s, e, w } with n at -u, s at +u, e at -v, w at +v. */
  const wallsOf = (u0, v0, u1, v1) => ({ n: wallOf([u0, v0], [u0, v1], [1, 0]), s: wallOf([u1, v0], [u1, v1], [-1, 0]), e: wallOf([u0, v0], [u1, v0], [0, 1]), w: wallOf([u0, v1], [u1, v1], [0, -1]) });
  const floor = (u0, v0, u1, v1, y) => { use('floor', WHITE); flat(u0, v0, u1, v1, y, 1, { cell: 1.5, size: 2.4 }); };
  const ceiling = (u0, v0, u1, v1, y, tint = TRIM) => { plain(tint); flat(u0, v0, u1, v1, y, -1, { cell: 1.7 }); };
  /** Beams under a ceiling that make coffers. */
  const beams = (u0, v0, u1, v1, y, nu, nv, tint = STONE, deep = .16, w = .16) => { plain(tint); for (let k = 0; k <= nu; k++) box(u0 + ((u1 - u0) * k) / nu, y - deep / 2, (v0 + v1) / 2, w, deep / 2, (v1 - v0) / 2, 'YzZ', { cell: 3 }); for (let k = 0; k <= nv; k++) box((u0 + u1) / 2, y - deep / 2 - .004, v0 + ((v1 - v0) * k) / nv, (u1 - u0) / 2, deep / 2, w, 'YxX', { cell: 3 }); };
  const CROWNED = (y, out = .12) => [[y - .42, y - .3, out * .5], [y - .3, y - .14, out, GOLD], [y - .14, y, out * 2.1]];
  const FOOT = (y) => [[y, y + .3, .06, SHADE], [y + .3, y + .36, .035, SHADE]];
  /** A round column with a base and a leafy capital, gilt at its lips. */
  function column(u, v, r, y0, y1, n = 14, tint = TRIM) {
    const h = y1 - y0; plain(SHADE); box(u, y0 + .09, v, r * 1.4, .09, r * 1.4, 'y'); lathe(u, v, [[r * 1.36, y0 + .18], [r * 1.36, y0 + .3], [r * 1.08, y0 + .42]], n);
    stone(tint); lathe(u, v, [[r, y0 + .42], [r, y0 + h * .4], [r * .86, y1 - r * 2.4 - .16]], n, .012);
    plain(GOLD); lathe(u, v, [[r * .94, y1 - r * 2.4 - .16], [r * .94, y1 - r * 2.4 - .06]], n); plain(TRIM); lathe(u, v, [[r * .86, y1 - r * 2.4 - .06], [r * 1.02, y1 - r * 1.5], [r * .98, y1 - r * 1.2], [r * 1.34, y1 - .16]], n, .07); box(u, y1 - .08, v, r * 1.42, .08, r * 1.42);
  }
  /** Stone balusters under a rail, from a to b (plan points) with their feet on y. */
  function balustrade(a, b, y, gap = .34) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), along = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]), n = Math.max(1, Math.round(l / gap)), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], hu = along ? l / 2 : .16, hv = along ? .16 : l / 2;
    plain(TRIM); box(m[0], y + .07, m[1], hu, .07, hv, 'y', { cell: 2 }); box(m[0], y + .94, m[1], along ? hu : hu + .04, .07, along ? hv + .04 : hv, '', { cell: 2 });
    for (let k = 0; k < n; k++) { const t = (k + .5) / n; lathe(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, [[.045, y + .14], [.1, y + .36], [.045, y + .66], [.07, y + .87]], 5); }
  }
  /** A bronze lantern on a chain. */
  function lantern(u, y, v, top, size = 1) {
    plain(BRONZE); bar([u, y + .5 * size, v], [u, top, v], .025); lathe(u, v, [[.06, top - .1], [.16, top - .02]], 8);
    lathe(u, v, [[.05, y - .46 * size], [.22 * size, y - .34 * size]], 8); lathe(u, v, [[.26 * size, y + .3 * size], [.1 * size, y + .46 * size], [.03, y + .56 * size]], 8);
    use('lamp', hex(0xffe6b4), { bright: LAMP }); lathe(u, v, [[.2 * size, y - .34 * size], [.25 * size, y + .3 * size]], 8);
    plain(GOLD); lathe(u, v, [[.27 * size, y + .26 * size], [.27 * size, y + .33 * size]], 8);
  }
  /** A chandelier: a gilt ring of globes. */
  function chandelier(u, y, v, top, r, n) {
    plain(GOLD); bar([u, y, v], [u, top, v], .04); lathe(u, v, [[0, y - .5], [.12, y - .4], [.2, y - .2], [.08, y], [.05, y + .5]], 9); lathe(u, v, [[.05, top - .14], [.22, top - .02]], 9);
    lathe(u, v, [[r - .05, y - .05], [r + .05, y - .05], [r + .05, y + .05], [r - .05, y + .05], [r - .05, y - .05]], 24);
    for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; bar([u, y + .3, v], [u + r * Math.cos(a), y, v + r * Math.sin(a)], .03); }
    use('lamp', hex(0xffe6b4), { bright: LAMP }); for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832; lathe(u + r * Math.cos(a), v + r * Math.sin(a), [[0, y + .04], [.1, y + .12], [.12, y + .22], [.07, y + .32], [0, y + .35]], 8); }
  }
  /** A picture (a cell of the atlas) on a wall. */
  const relief = (w, i, s, y, hw, hh, out, frame = GOLD, more) => { if (frame) { plain(frame); for (const [a, b, c, d] of [[-hw - .1, -hh - .1, hw + .1, -hh], [-hw - .1, hh, hw + .1, hh + .1], [-hw - .1, -hh, -hw, hh], [hw, -hh, hw + .1, hh]]) w.block(s + (a + c) / 2, (c - a) / 2, y + b, y + d, out + .05); }
    use('art', WHITE, more); const c = cell(i), right = w.N[0] * (w.at(1, 0)[2] - w.at(0, 0)[2]) - w.N[2] * (w.at(1, 0)[0] - w.at(0, 0)[0]) > 0 ? 1 : -1; // (left to right for who looks at it)
    quad(w.at(s - right * hw, y - hh, out), w.at(s + right * hw, y - hh, out), w.at(s + right * hw, y + hh, out), w.at(s - right * hw, y + hh, out), w.N, { uv: c, cell: 1.2 }); };

  // --- the entrance hall ---
  room = 'entry';
  {
    const { half: a, front, back } = ENTRY, y = FLOOR, top = ENTRY_CEILING, w = wallsOf(-a, front, a, back), out = { s: a, half: DOOR.half, top: FLOOR + DOOR.height }, fan = { s: a, half: DOOR.half, bottom: FLOOR + DOOR.height + .12, spring: 4.45 };
    floor(-a, front, a, back, y); yield; ceiling(-a, front, a, back, top); beams(-a, front, a, back, top, 4, 9); yield;
    stone(); w.n.fill(y, top); w.s.fill(y, top); yield;
    w.e.fill(y, 3.5, [out]); w.e.fill(3.5, top, [{ ...fan, bottom: 3.57 }]); w.e.reveal(fan, .3, 3.5); w.e.pane(fan, .3, 1.4); plain(BRONZE); w.e.block(a, DOOR.half, FLOOR + DOOR.height, FLOOR + DOOR.height + .12, .04, -.3);
    plain(BRONZE); for (const s of [-1, 1]) w.e.block(a + s * (DOOR.half + .06), .06, y, 4.4, .05); stone(TRIM); w.e.hood({ ...fan, half: fan.half + .12 }, .26);
    for (const s of [-4.8, 4.8]) { const h = { s: a + s, half: 1.4, bottom: 1.2, spring: 4.4 }; w.e.pane({ ...h, half: 1.3 }, -.03, 1.4); stone(TRIM); w.e.hood({ ...h, half: 1.3 }, .26); }
    const way = { s: a, half: 2.85, top: FLOOR + 5.2 }; stone(); w.w.fill(y, top, [way]); w.w.reveal(way, .6, y); floor(-2.85, back, 2.85, -RING, y);
    for (const s of ['n', 's']) { w[s].band(FOOT(y), SHADE); w[s].band(CROWNED(top), TRIM); for (let k = 0; k <= 5; k++) w[s].pilaster(.6 + k * 6.04, .38, y, top - .42); for (const k of [2, 4]) w[s].door(.6 + (k - .5) * 6.04, .85, y, 2.9); relief(w[s], s === 'n' ? 9 : 10, .6 + 2.5 * 6.04, 3.4, 1.5, 1, .02); yield; }
    w.e.band(CROWNED(top), TRIM); w.w.band(CROWNED(top), TRIM, []);
    for (const l of LAMPS.entry) chandelier(...l.at, top, .75, 10);
  }
  yield;

  // --- under the dome: floors, and the ring of galleries on both floors ---
  room = 'rotunda';
  use('rose', WHITE); flat(-H, -H, H, H, FLOOR, 1, { cell: 1.5, uv: [0, 0, 1, 1] }); yield;
  floor(-H, H, H, EDGE, FLOOR); yield;
  room = 'ring';
  floor(-RING, -RING, -H, EDGE, FLOOR); floor(H, -RING, RING, EDGE, FLOOR); yield; floor(-H, -RING, H, -H, FLOOR); yield;
  ceiling(-RING, -RING, -H, EDGE, LOW); ceiling(H, -RING, RING, EDGE, LOW); ceiling(-H, -RING, H, -H, LOW); yield;
  for (const s of [-1, 1]) beams(Math.min(s * 11.25, s * RING), -RING, Math.max(s * 11.25, s * RING), EDGE, LOW, 1, 7, STONE, .22, .3); beams(-11.25, -RING, 11.25, -11.25, LOW, 3, 1, STONE, .22, .3); yield;
  room = 'upper';
  floor(-RING, -RING, -H, WEST, SECOND); floor(H, -RING, RING, WEST, SECOND); yield; floor(-H, -RING, H, -H, SECOND); yield;
  ceiling(-RING, -RING, -11.25, WEST, HIGH); ceiling(11.25, -RING, RING, WEST, HIGH); ceiling(-11.25, -RING, 11.25, -11.25, HIGH); yield;
  for (const s of [-1, 1]) beams(Math.min(s * 11.25, s * RING), -RING, Math.max(s * 11.25, s * RING), WEST, HIGH, 1, 7, STONE, .22, .3); beams(-11.25, -RING, 11.25, -11.25, HIGH, 3, 1, STONE, .22, .3); yield;
  room = 'rotunda';
  floor(-H, EDGE, H, WEST, SECOND); yield;

  // the walls behind the galleries
  for (const [id, y, top] of [['ring', FLOOR, LOW], ['upper', SECOND, HIGH]]) {
    room = id;
    const low = id === 'ring', w = wallsOf(-RING, -RING, RING, low ? EDGE : WEST), hall = { s: RING, half: HALL_HALF, top: FLOOR + 4.6 };
    for (const side of ['n', 's']) {
      stone(); w[side].fill(y, top, low ? [hall] : []); w[side].band(CROWNED(top), TRIM); w[side].band(FOOT(y), SHADE, low ? [[RING - HALL_HALF, RING + HALL_HALF]] : []); yield;
      for (const v of low ? [-10.35, -3.45, 3.45, 10.35, 18.6] : [-10.35, -3.45, 3.45, 10.35, 19]) w[side].pilaster(RING + v, .4, y, top - .42);
      for (const v of low ? [-6.9, 6.9] : [-6.9, 0, 6.9, 14.6]) w[side].door(RING + v, .9, y, y + 2.6);
      if (low) { plain(TRIM); w[side].block(RING, HALL_HALF + .3, FLOOR + 4.6, FLOOR + 4.9, .12); for (const k of [-1, 1]) w[side].block(RING + k * (HALL_HALF + .15), .15, y, FLOOR + 4.6, .1); }
      yield;
    }
    const way = { s: RING, half: 2.85, top: FLOOR + 5.2 };
    stone(); w.e.fill(y, top, low ? [way] : []); w.e.band(CROWNED(top), TRIM); w.e.band(FOOT(y), SHADE, low ? [[RING - 2.85, RING + 2.85]] : []); for (const u of [-10.35, -3.9, 3.9, 10.35]) w.e.pilaster(RING + u, .4, y, top - .42); yield;
    if (low) { stone(); w.w.fill(y, top, [], { to: RING - H }); w.w.fill(y, top, [], { from: RING + H }); room = 'rotunda'; stone(); w.w.fill(y, top, [], { from: RING - H, to: RING - STAIR.half - .4 }); w.w.fill(y, top, [], { from: RING + STAIR.half + .4, to: RING + H }); for (const s of [-1, 1]) w.w.door(RING + s * 7, .9, y, y + 2.6); room = id; }
    else { for (const u of [-6.9, 6.9]) w.e.door(RING + u, .9, y, y + 2.6); w.e.door(RING, 1.2, y, y + 3); plain(GOLD); w.e.block(RING, 1.1, y + 3.75, y + 4.35, .1); stone(); w.w.fill(y, top, [], { to: RING - 11.25 }); w.w.fill(y, top, [], { from: RING + 11.25 }); }
    yield;
    for (const [u, v] of LANTERNS) { const l = LAMPS[id].find((q) => q.at[0] === u && q.at[2] === v); lantern(...l.at, top, low ? 1 : 1.2); }
    yield;
  }

  // the arches between: two faces, their undersides, columns and balustrades
  const sideWall = (s, back) => { const [a, b] = [s.at(s.from, back ? WALL : 0), s.at(s.to, back ? WALL : 0)], n = s.id === 'e' ? [0, 1] : [s.id === 'n' ? 1 : -1, 0]; return wallOf(a, b, back ? n.map((x) => -x) : n); };
  for (const s of SIDES) for (const back of [false, true]) {
    const w = sideWall(s, back), S = (x) => x - s.from, lowEnd = S(s.id === 'e' ? s.to : EDGE);
    const low = s.bays.filter((b) => b < EDGE).map((b) => ({ s: S(b), half: BAY, spring: SPRING[0] })), high = s.bays.map((b) => ({ s: S(b), half: BAY, spring: SPRING[1] })), start = s.id === 'e' ? 0 : WALL; // (the corner is the other side's)
    room = back ? 'ring' : 'rotunda'; stone(); w.fill(FLOOR, back ? LOW : SECOND - .5, low, { from: back ? 0 : start, to: lowEnd }); yield;
    if (!back && s.id !== 'e') { stone(); w.fill(LOW, SECOND - .5, [], { from: lowEnd }); }
    room = back ? 'upper' : 'rotunda'; stone(); w.fill(SECOND, HIGH, high, { from: back ? 0 : start }); yield;
    if (back) continue;
    room = 'ring'; stone(TRIM); for (const h of low) w.reveal(h, WALL, FLOOR); room = 'upper'; for (const h of high) w.reveal(h, WALL, SECOND); yield;
    room = 'rotunda';
    for (const h of low) { stone(TRIM); w.hood(h); } for (const h of high) { stone(TRIM); w.hood(h, .26); } yield;
    w.band([[SECOND - .5, SECOND - .32, .3], [SECOND - .32, SECOND - .12, .44, GOLD], [SECOND - .12, SECOND, .66]], TRIM); // (the edge of the floor, wide enough for the columns)
    w.band([[HIGH, HIGH + .5, .3], [HIGH + .5, HIGH + .95, .24, SHADE], [HIGH + .95, HIGH + 1.12, .42, GOLD], [HIGH + 1.12, SPRUNG, .62]], TRIM); yield;
    const spots = s.id === 'e' ? [-3.45, 3.45] : [-3.45, 3.45, 19.05], at = (b, o) => s.at(b, o);
    for (const b of spots) for (const d of [-.32, .32]) { const [u, v] = at(b + d, -.3); column(u, v, .24, SECOND, HIGH, 12); }
    for (const b of s.id === 'e' ? [] : [-9.95, 9.95, 11.45]) { const [u, v] = at(b, -.32); column(u, v, .27, SECOND, HIGH, 12); }
    for (const b of s.id === 'e' ? [-9.6, 9.6] : []) { const [u, v] = at(b, -.32); column(u, v, .27, SECOND, HIGH, 12); }
    yield;
    for (const b of s.bays) if (b < EDGE) balustrade(at(b - BAY, .3), at(b + BAY, .3), SECOND);
    if (s.id !== 'e') for (const b of [...spots.slice(0, 2), 10.7]) { const k = S(b); plain(GOLD); w.block(k, .22, 4.6, 5.4, .05); }
    yield;
  }
  // over the galleries' arches the undersides of the floor and the ends of the arms' walls
  room = 'rotunda';
  // --- the four great arches, the lunettes, the pendentives ---
  const DEEP = .8;
  const great = { half: H, spring: SPRUNG };
  for (const [a, b, n] of [[[-H, -H], [-H, H], [1, 0]], [[H, -H], [H, H], [-1, 0]], [[-H, -H], [H, -H], [0, 1]]]) {
    const w = wallOf(a, b, n), h = { ...great, s: H }, win = { s: H, half: 7.4, spring: SPRUNG + .9 };
    stone(TRIM); w.reveal(h, DEEP, SPRUNG);
    // the wall behind: a ring of stone round a wide window
    const back = wallOf([a[0] - n[0] * DEEP, a[1] - n[1] * DEEP], [b[0] - n[0] * DEEP, b[1] - n[1] * DEEP], n), N = 24, arc = (r, y, k) => { const t = Math.PI * (1 - k / N); return [H + r * Math.cos(t), y + r * Math.sin(t)]; };
    stone(); back.piece(0, 2 * H, SPRUNG, win.spring, 0); for (let k = 0; k < N; k++) { const q = [arc(win.half, win.spring, k), arc(win.half, win.spring, k + 1), arc(H, SPRUNG, k + 1), arc(H, SPRUNG, k)]; q[2][1] = Math.max(q[2][1], k + 1 === N ? win.spring : 0); q[3][1] = Math.max(q[3][1], k === 0 ? win.spring : 0); quad(...q.map((p) => back.at(...p)), back.N, { cell: 2, size: 3 }); }
    back.pane(win, -.02, 3.7); stone(TRIM); back.hood({ ...win }, .4, .16);
    plain(TRIM); for (const x of [-4.9, -1.7, 1.7, 4.9]) back.block(H + x, .16, win.spring, win.spring + Math.sqrt(win.half ** 2 - x * x) - .02, .14); back.block(H, win.half, win.spring - .2, win.spring + .08, .3); back.block(H, 6.5, win.spring + 3.2, win.spring + 3.45, .12);
    yield;
  }
  // (the crossing's own ribs)
  { const w = wallOf([-H, -H], [H, -H], [0, 1]), N = 24;
    for (const [face, o] of [[(s, y) => [s - H, y, -H], [0, 0, 1]], [(s, y) => [-H, y, s - H], [1, 0, 0]], [(s, y) => [H, y, s - H], [-1, 0, 0]], [(s, y) => [s - H, y, H], [0, 0, -1]]]) {
      plain(GOLD); for (let k = 0; k < N; k++) { const p = (r, j) => { const t = Math.PI * (1 - j / N); return face(H + r * Math.cos(t), SPRUNG + r * Math.sin(t)).map((x, i) => x + o[i] * .06); }; if (p(H, k)[1] > SPRUNG - .01) quad(p(H - .34, k), p(H - .34, k + 1), p(H - .02, k + 1), p(H - .02, k), o); }
    } void w; }
  yield;
  room = 'dome';
  const R = H * Math.SQRT2, ROWS = 7, COLS = 8;
  for (let q = 0; q < 4; q++) {
    const p = (i, j) => { const y = SPRUNG + (H * j) / ROWS, r = Math.sqrt(R * R - (y - SPRUNG) ** 2), slack = Math.acos(Math.min(1, H / r)), a = (q * Math.PI) / 2 + slack + ((Math.PI / 2 - 2 * slack) * i) / COLS; return [r * Math.cos(a), y, r * Math.sin(a)]; };
    stone();
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const c = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)], m = c.reduce((s, x) => s.map((n, k) => n + x[k] / 4), [0, 0, 0]), n = [-m[0], SPRUNG - m[1], -m[2]], l = Math.hypot(...n); if (j === 0 && Math.hypot(c[0][0] - c[1][0], c[0][2] - c[1][2]) < .01) tri(c[0], c[2], c[3], n.map((x) => x / l)); else quad(...c, n.map((x) => x / l), { size: 3 }); }
    // a medallion on each
    const a = Math.PI / 4 + (q * Math.PI) / 2, y = SPRUNG + 5.6, r = Math.sqrt(R * R - 5.6 ** 2) - .3, o = [-Math.cos(a) * r, -(y - SPRUNG), -Math.sin(a) * r], l = Math.hypot(...o), n = o.map((x) => x / l), e = [-Math.sin(a), 0, Math.cos(a)], f = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]], up = f[1] < 0 ? f.map((x) => -x) : f, right = up === f ? e : e.map((x) => x), M = [Math.cos(a) * r, y, Math.sin(a) * r], at = (t, z, k = 0) => M.map((x, i) => x + (right[i] * Math.cos(t) + up[i] * Math.sin(t)) * z + n[i] * k), c = cell(1 + q), look = right[0] * (up[1] * n[2] - up[2] * n[1]) + right[1] * (up[2] * n[0] - up[0] * n[2]) + right[2] * (up[0] * n[1] - up[1] * n[0]) > 0 ? 1 : -1;
    for (let k = 0; k < 20; k++) { const s = (k / 20) * 6.2832, t = ((k + 1) / 20) * 6.2832, uv = (x, z) => [(c[0] + c[2]) / 2 + look * Math.cos(x) * z * .12, (c[1] + c[3]) / 2 + Math.sin(x) * z * .12];
      use('art', WHITE); for (const [b, d, g] of [[s, t, 1]]) { const P = [M.map((x, i) => x + n[i] * .1), at(b, 1.75 * g, .1), at(d, 1.75 * g, .1)], U = [uv(0, 0), uv(b, 1), uv(d, 1)], v1 = P[1].map((x, i) => x - P[0][i]), v2 = P[2].map((x, i) => x - P[0][i]), front = (v1[1] * v2[2] - v1[2] * v2[1]) * n[0] + (v1[2] * v2[0] - v1[0] * v2[2]) * n[1] + (v1[0] * v2[1] - v1[1] * v2[0]) * n[2] > 0; for (const i of front ? [0, 1, 2] : [0, 2, 1]) pen.corner(P[i], n, U[i]); }
      plain(GOLD); quad(at(s, 1.72, .16), at(t, 1.72, .16), at(t, 2, .16), at(s, 2, .16), n); plain(TRIM); quad(at(s, 2, .16), at(t, 2, .16), at(t, 2.2, -.35), at(s, 2.2, -.35), at((s + t) / 2, 1).map((x, i) => x - M[i])); }
    yield;
  }
  // --- the drum, its columns and windows, the coffered shell, the eye ---
  const SEG = 48, round = (r0, y0, r1, y1, out, o = {}) => { for (let k = 0; k < SEG; k++) { const a = (k / SEG) * 6.2832, b = ((k + 1) / SEG) * 6.2832, m = (a + b) / 2, l = Math.hypot(r1 - r0, y1 - y0), nr = (-(y1 - y0) / l) * out, ny = ((r1 - r0) / l) * out, p = (r, t, y) => [r * Math.cos(t), y, r * Math.sin(t)]; quad(p(r0, a, y0), p(r0, b, y0), p(r1, b, y1), p(r1, a, y1), [Math.cos(m) * nr, ny, Math.sin(m) * nr], { size: 3, ...(o.uv ? { uv: [k / SEG * o.uv, 0, (k + 1) / SEG * o.uv, 1] } : {}) }); } };
  plain(TRIM); round(H, CROWN, H - .5, CROWN + .3, 1); round(H - .5, CROWN + .3, H - .5, CROWN + .55, 1); plain(GOLD); round(H - .5, CROWN + .55, H - .55, CROWN + .75, 1); plain(TRIM); round(H - .55, CROWN + .75, H - .9, CROWN + 1.1, 1); round(H - .9, CROWN + 1.1, H - .9, DRUM[0], 1); round(H - .9, DRUM[0], 11.3, DRUM[0], 1); yield;
  // where the ring of the pendentives meets the square nothing is open: the arches end under it
  stone(); round(11.3, DRUM[0], 11.3, DRUM[1], 1); yield;
  for (let k = 0; k < 16; k++) {
    const a = ((k + .5) / 16) * 6.2832, c = Math.cos(a), s = Math.sin(a), t = [-s, c], w = wallOf([c * 11 - t[0] * 1.6, s * 11 - t[1] * 1.6], [c * 11 + t[0] * 1.6, s * 11 + t[1] * 1.6], [-c, -s]), h = { s: 1.6, half: 1.05, bottom: DRUM[0] + 1.5, spring: DRUM[1] - 3 };
    w.pane(h, 0, 1.05); plain(GOLD); w.hood({ ...h, half: 1.06 }, .16, .08); plain(TRIM); for (const j of [-1, 1]) w.block(1.6 + j * 1.16, .1, h.bottom, h.spring, .1); w.block(1.6, 1.4, h.bottom - .2, h.bottom, .16);
    const b = (k / 16) * 6.2832; column(Math.cos(b) * 10.1, Math.sin(b) * 10.1, .34, DRUM[0], DRUM[1], 10);
    if (k % 4 === 3) yield;
  }
  plain(TRIM); round(11.3, DRUM[1], 9.7, DRUM[1], 1); round(9.7, DRUM[1], 9.7, DRUM[1] + .6, 1); plain(GOLD); round(9.7, DRUM[1] + .6, 9.5, DRUM[1] + .8, 1); plain(TRIM); round(9.5, DRUM[1] + .8, 9.1, DRUM[1] + 1.15, 1); round(9.1, DRUM[1] + 1.15, 9.1, SHELL, 1); round(9.1, SHELL, SHELL_R, SHELL, 1); yield;
  { const last = Math.acos(EYE / SHELL_R), rows = 7; use('coffer', WHITE);
    for (let j = 0; j < rows; j++) { const p = (i) => (last * (1 - (1 - i / rows) ** 1.25)), q = [p(j), p(j + 1)]; round(SHELL_R * Math.cos(q[0]), SHELL + SHELL_R * Math.sin(q[0]), SHELL_R * Math.cos(q[1]), SHELL + SHELL_R * Math.sin(q[1]), 1, { uv: 24 }); yield; } }
  plain(GOLD); round(EYE, TOP, EYE - .2, TOP - .12, 1); round(EYE - .2, TOP - .12, EYE - .35, TOP + .1, 1); plain(TRIM); round(EYE - .35, TOP + .1, EYE - .35, TOP + 2.2, 1);
  use('lamp', hex(0xfff1cf), { bright: [1.1, .9] }); for (let k = 0; k < 24; k++) { const a = (k / 24) * 6.2832, b = ((k + 1) / 24) * 6.2832, r = EYE - .35; tri([0, TOP + 2.2, 0], [r * Math.cos(a), TOP + 2.2, r * Math.sin(a)], [r * Math.cos(b), TOP + 2.2, r * Math.sin(b)], [0, -1, 0]); }
  plain(GOLD); for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.2832; bar([Math.cos(a) * .5, TOP + 2.1, Math.sin(a) * .5], [Math.cos(a) * 2.4, TOP + 2.1, Math.sin(a) * 2.4], .08); } lathe(0, 0, [[0, TOP + 1.7], [.5, TOP + 1.9], [.55, TOP + 2.19]], 16);
  yield;

  // --- the arm over the staircase: a coffered barrel, and the wall before the chamber ---
  room = 'rotunda';
  for (let j = 0; j < 5; j++) { use('coffer', WHITE); const v0 = H + ((WEST - H) * j) / 5, v1 = H + ((WEST - H) * (j + 1)) / 5;
    for (let k = 0; k < 18; k++) { const p = (i) => { const t = (i / 18) * Math.PI; return [H * Math.cos(t), SPRUNG + H * Math.sin(t)]; }, [a, b] = [p(k), p(k + 1)], t = ((k + .5) / 18) * Math.PI; quad([a[0], a[1], v0], [b[0], b[1], v0], [b[0], b[1], v1], [a[0], a[1], v1], [-Math.cos(t), -Math.sin(t), 0], { uv: [0, 0, 1, 1] }); } yield; }
  {
    const w = wallOf([-11.25, WEST], [11.25, WEST], [0, -1]), M = 11.25, way = { s: M, half: 1.3, top: SECOND + 3.2 }, win = { s: M, half: 5.6, spring: 17.6 }, N = 24;
    stone(); w.fill(SECOND, HIGH, [way]); w.fill(HIGH, SPRUNG, [], { from: .9, to: 2 * M - .9 }); w.reveal(way, .6, SECOND); yield;
    // the round head of the wall, with its window
    const arc = (r, y, k) => { const t = Math.PI * (1 - k / N); return [M + r * Math.cos(t), y + r * Math.sin(t)]; };
    stone(); w.piece(M - H, M + H, SPRUNG, win.spring, 0); for (let k = 0; k < N; k++) quad(...[arc(win.half, win.spring, k), arc(win.half, win.spring, k + 1), arc(H + .14, SPRUNG, k + 1), arc(H + .14, SPRUNG, k)].map(([s, y], i) => w.at(s, i > 1 ? Math.max(y, k === 0 || k === N - 1 ? Math.min(win.spring, SPRUNG + 9) * (y < win.spring ? 1 : 0) : 0) : y)), w.N, { cell: 2, size: 3 });
    w.pane(win, -.02, 2.8); stone(TRIM); w.hood({ ...win }, .4, .16); plain(TRIM); for (const x of [-2.8, 0, 2.8]) w.block(M + x, .12, win.spring, win.spring + Math.sqrt(win.half ** 2 - x * x) - .02, .12); w.block(M, win.half, win.spring - .2, win.spring + .06, .2);
    w.band([[HIGH, HIGH + .5, .3], [HIGH + .5, HIGH + .95, .24, SHADE], [HIGH + .95, HIGH + 1.12, .42, GOLD], [HIGH + 1.12, SPRUNG, .62]], TRIM); w.band(FOOT(SECOND), SHADE, [[M - 1.3, M + 1.3]]); yield;
    plain(TRIM); for (const k of [-1, 1]) w.block(M + k * 1.48, .18, SECOND, SECOND + 3.2, .14); w.block(M, 1.95, SECOND + 3.2, SECOND + 3.5, .2); plain(GOLD); w.block(M, 1.8, SECOND + 3.5, SECOND + 3.58, .24);
    relief(w, 0, M, SECOND + 5.1, 1.9, 1.25, .1, TRIM);
    for (const k of [-1, 1]) { const [u, v] = [k * 3.4, WEST - .5]; column(u, v, .36, SECOND, HIGH, 14); column(k * 8.9, v, .36, SECOND, HIGH, 14); const h = { s: M + k * 6.2, half: 1.25, bottom: SECOND + .9, spring: SECOND + 3.4 }; stone(SHADE); w.pane(h, -.02, 1.25); stone(TRIM); w.hood(h, .24); }
  }
  yield;
  for (const s of [-1, 1]) balustrade([s * STAIR.half, EDGE + .1], [s * H, EDGE + .1], SECOND);
  { const w = wallOf([-H, EDGE], [H, EDGE], [0, -1]); stone(); w.fill(LOW, SECOND - .5, [], { from: 0, to: H - STAIR.half - .4 }); w.fill(LOW, SECOND - .5, [], { from: H + STAIR.half + .4 }); const gap = [[H - STAIR.half - .02, H + STAIR.half + .02]]; w.band([[SECOND - .5, SECOND - .32, .1], [SECOND - .32, SECOND - .12, .16, GOLD], [SECOND - .12, SECOND, .22]], TRIM, gap); }
  yield;

  // --- the grand staircase ---
  { const [, v0, y0] = STAIR.from, [, v1, y1] = STAIR.to, tread = (v1 - v0) / STEPS, up = (y1 - y0) / STEPS, a = STAIR.half;
    for (let k = 0; k < STEPS; k++) {
      const v = v0 + tread * k, y = y0 + up * k, z = y + up;
      use('floor', hex(0xd9d0c4)); quad([-a, y, v], [a, y, v], [a, z, v], [-a, z, v], [0, 0, -1], { cell: 2.4, size: 2.4 });
      use('floor', hex(0xfbf6ee)); quad([-a, z, v], [a, z, v], [a, z, v + tread], [-a, z, v + tread], UP, { cell: 2.4, size: 2.4 });
      plain(hex(0xb5a790)); quad([-a, z - .035, v - .012], [a, z - .035, v - .012], [a, z, v - .012], [-a, z, v - .012], [0, 0, -1]); quad([-a, z + .002, v - .012], [a, z + .002, v - .012], [a, z + .002, v + .03], [-a, z + .002, v + .03], UP);
      // the sides below the rail, and the lowest steps spreading out
      for (const s of [-1, 1]) {
        stone(); quad([s * (a + .4), FLOOR, v], [s * (a + .4), FLOOR, v + tread], [s * (a + .4), z + .12, v + tread], [s * (a + .4), z + .12, v], [s, 0, 0], { cell: 2, size: 3 }); quad([s * a, y, v], [s * a, y, v + tread], [s * a, z + .12, v + tread], [s * a, z + .12, v], [-s, 0, 0]); plain(TRIM); flat(Math.min(s * a, s * (a + .4)), v, Math.max(s * a, s * (a + .4)), v + tread, z + .12, 1); quad([s * a, z + .12 - up, v], [s * (a + .4), z + .12 - up, v], [s * (a + .4), z + .12, v], [s * a, z + .12, v], [0, 0, -1]);
        if (k > 1) lathe(s * (a + .2), v + tread / 2, [[.05, z + .12], [.105, z + .34], [.05, z + .62], [.075, z + .84]], 5);
      }
      if (k % 8 === 7) yield;
    }
    for (const s of [-1, 1]) { plain(TRIM); bar([s * (a + .2), y0 + up + .92, v0 + .3], [s * (a + .2), y1 + up + .9, v1], .42, .14); box(s * (a + .2), y0 + .62, v0 + .05, .34, .62, .34, 'y'); plain(GOLD); box(s * (a + .2), y0 + 1.27, v0 + .05, .37, .03, .37); plain(TRIM); lathe(s * (a + .2), v0 + .05, [[.12, y0 + 1.3], [.26, y0 + 1.46], [.28, y0 + 1.62], [.16, y0 + 1.82], [0, y0 + 1.9]], 12); box(s * (a + .2), y1 + .52, v1 + .1, .27, .52, .27, 'y'); plain(GOLD); box(s * (a + .2), y1 + 1.06, v1 + .1, .3, .03, .3); } }
  yield;

  // --- the ways to the light courts, and the courts under glass ---
  for (const s of [-1, 1]) {
    room = 'hall';
    const top = FLOOR + 4.6, [u0, u1] = [Math.min(s * RING, s * COURT.near), Math.max(s * RING, s * COURT.near)], w = wallsOf(u0, -HALL_HALF, u1, HALL_HALF);
    floor(u0, -HALL_HALF, u1, HALL_HALF, FLOOR); ceiling(u0, -HALL_HALF, u1, HALL_HALF, top); beams(u0, -HALL_HALF, u1, HALL_HALF, top, 6, 1);
    for (const side of ['e', 'w']) { stone(); w[side].fill(FLOOR, top); w[side].band(FOOT(FLOOR), SHADE); w[side].band(CROWNED(top), TRIM); for (let k = 0; k < 4; k++) w[side].pilaster(1.2 + k * 3.2, .3, FLOOR, top - .42); relief(w[side], 9 + ((side === 'e' ? 0 : 1) + (s < 0 ? 0 : 2)), 6, 2.5, 1.05, .75, .02); }
    for (const l of LAMPS.hall) if (Math.sign(l.at[0]) === s) lantern(...l.at, top, .7);
    yield;
    room = 'court';
    const { near, far, half } = COURT, a = Math.min(s * near, s * far), b = Math.max(s * near, s * far), c = wallsOf(a, -half, b, half), inner = s < 0 ? c.s : c.n, outer = s < 0 ? c.n : c.s, high = COURT_CEILING, hole = { s: half, half: HALL_HALF, top };
    for (let k = 0; k < 4; k++) { floor(a, -half + (half / 2) * k, b, -half + (half / 2) * (k + 1), FLOOR); yield; }
    // a cove of plaster round a ceiling of glass
    ceiling(a, -half, b, -half + 1.5, high); ceiling(a, half - 1.5, b, half, high); ceiling(a, -half + 1.5, a + 1.5, half - 1.5, high); ceiling(b - 1.5, -half + 1.5, b, half - 1.5, high);
    use('sky', WHITE, { bright: SKY }); flat(a + 1.5, -half + 1.5, b - 1.5, half - 1.5, high + .3, -1, { size: 3.3 });
    { const g = wallsOf(a + 1.5, -half + 1.5, b - 1.5, half - 1.5); plain(GOLD); for (const q of Object.values(g)) q.piece(0, q.l, high, high + .3, 0, { cell: 3 }); }
    beams(a + 1.5, -half + 1.5, b - 1.5, half - 1.5, high + .12, 3, 8, TRIM, .2, .09); yield;
    stone(); inner.fill(FLOOR, high, [hole]); outer.fill(FLOOR, high); c.e.fill(FLOOR, high); c.w.fill(FLOOR, high); yield;
    for (const q of [inner, outer, c.e, c.w]) { const skip = q === inner ? [[half - HALL_HALF, half + HALL_HALF]] : []; q.band(FOOT(FLOOR), SHADE, skip); q.band(CROWNED(high), TRIM); const n = Math.round(q.l / 4.7), gap = (q.l - 1.2) / n; for (let k = 0; k <= n; k++) q.pilaster(.6 + k * gap, .36, FLOOR, high - .42);
      for (let k = 0; k < n; k++) { const m = .6 + (k + .5) * gap; if (q === inner && Math.abs(m - half) < 3.2) continue; const h = { s: m, half: 1.25, bottom: FLOOR + 1.3, spring: 4.2 }; if (q === outer && s > 0 && Math.abs(m - half) < 2.6) continue; q.pane(h, -.02, 1.25); stone(TRIM); q.hood(h, .22); yield; } }
    plain(TRIM); inner.block(half, HALL_HALF + .3, top, top + .3, .12); for (const k of [-1, 1]) inner.block(half + k * (HALL_HALF + .15), .15, FLOOR, top, .1);
    for (const l of LAMPS.court) if (Math.sign(l.at[0]) === s) chandelier(...l.at, high + .1, .8, 8);
    yield;
  }

  // --- the Supervisors' chamber: oak to the ceiling ---
  room = 'chamber';
  { const { half: a, from: v0, to: v1 } = CHAMBER, y = SECOND, top = CHAMBER_CEILING, w = wallsOf(-a, v0, a, v1), way = { s: a, half: 1.3, top: y + 3.2 }, wood = (t = OAK) => use('wood', t);
    use('carpet', WHITE); for (let k = 0; k < 3; k++) { flat(-a, v0 + ((v1 - v0) * k) / 3, a, v0 + ((v1 - v0) * (k + 1)) / 3, y, 1, { cell: 1.5, size: 2 }); yield; } floor(-1.3, WEST, 1.3, v0, y);
    wood(); for (const s of ['n', 's']) w[s].fill(y, top, [], { size: 2.4 }); w.e.fill(y, top, [way], { size: 2.4 }); yield; const wins = [-4.8, 0, 4.8].map((u) => ({ s: a + u, half: 1.45, bottom: y + 2.6, spring: 14 })); w.w.fill(y, top, wins, { size: 2.4 }); yield;
    for (const h of wins) { wood(); w.w.reveal(h, .4, y, { size: 2.4 }); w.w.pane(h, .4, 1.45); plain(GOLD); w.w.hood(h, .16, .1); for (const k of [-1, 1]) for (let j = 0; j < 4; j++) { plain(j % 2 ? BLUE : BLUE.map((x) => x * 1.7)); w.w.block(h.s + k * (h.half + .5 - j * .15), .075, y + .9, 15.2, .1 + (j % 2) * .06); } plain(GOLD); w.w.block(h.s, h.half + .75, 15.2, 15.36, .2); yield; }
    for (const s of ['n', 's']) { for (let k = 0; k <= 5; k++) { wood(hex(0xb27a48)); w[s].block(.5 + k * 3.5, .32, y, top - .6, .14); plain(GOLD); w[s].block(.5 + k * 3.5, .36, top - .75, top - .6, .18); } for (let k = 0; k < 5; k++) { wood(hex(0x84522b)); w[s].block(2.25 + k * 3.5, 1.1, y + 1.4, y + 4.6, .04); plain(GOLD); w[s].block(2.25 + k * 3.5, 1.16, y + 4.6, y + 4.68, .07); w[s].block(2.25 + k * 3.5, 1.16, y + 1.32, y + 1.4, .07); } yield; }
    for (const s of ['n', 's', 'e', 'w']) { wood(DARK); w[s].band([[y, y + .4, .06, DARK]], DARK, s === 'e' ? [[a - 1.3, a + 1.3]] : []); w[s].band([[top - .6, top - .35, .14, hex(0xb27a48)], [top - .35, top - .22, .2, GOLD], [top - .22, top, .34, hex(0xb27a48)]], OAK); }
    wood(DARK); for (const k of [-1, 1]) w.e.block(a + k * 1.45, .15, y, y + 3.2, .1); w.e.block(a, 1.75, y + 3.2, y + 3.5, .16);
    ceiling(-a, v0, a, v1, top, hex(0x8a5c35)); beams(-a, v0, a, v1, top, 4, 5, hex(0xb27a48), .5, .22); yield;
    relief({ N: [0, -1, 0], at: (s, q) => [s, top - .06, 36.35 + q], block() {} }, 8, 0, 0, 1.75, 1.5, 0, null);
    for (const l of LAMPS.chamber) chandelier(...l.at, top - .4, .95, 12);
    wood(DARK); for (const s of [-1, 1]) { box(s * 5.35, y + .8, 34.4, 3.85, .06, .07); for (let k = 0; k < 16; k++) box(s * (1.7 + k * .49), y + .39, 34.4, .035, .37, .035, 'yY'); } }
  yield;

  // --- furniture (drawn round its own middle, looking along -v) ---
  const wood = (t = OAK) => use('wood', t);
  const cut = (i, x0, y0, x1, y1, z) => { use('art', WHITE); quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], [0, 0, -1], { uv: cell(i) }); };
  const DRAW = {
    bust() { plain(PINK); box(0, .6, 0, .3, .6, .3, 'y'); plain(TRIM); box(0, 1.23, 0, .36, .03, .36); plain(hex(0x6b5138)); lathe(0, 0, [[.12, 1.26], [.09, 1.36], [.26, 1.5], [.25, 1.6], [.09, 1.67], [.08, 1.74], [.125, 1.82], [.14, 1.94], [.11, 2.05], [0, 2.11]], 14); },
    bench({ hu, hv }) { const long = Math.max(hu, hv); plain(TRIM); box(0, .44, 0, long, .06, .3); for (const s of [-1, 1]) box(s * (long - .25), .19, 0, .12, .19, .24, 'yY'); },
    torch() { plain(TRIM); box(0, .35, 0, .34, .35, .34, 'y'); plain(BRONZE); lathe(0, 0, [[.24, .7], [.12, .85], [.07, 1.1], [.06, 2.3], [.12, 2.45], [.05, 2.6]], 10); for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; bar([0, 2.35, 0], [Math.cos(a) * .32, 2.6, Math.sin(a) * .32], .035); } use('lamp', hex(0xffe6b4), { bright: LAMP }); for (let k = 0; k < 5; k++) { const a = (k * Math.PI) / 2, r = k < 4 ? .32 : 0, y = k < 4 ? 2.6 : 2.85; lathe(Math.cos(a) * r, Math.sin(a) * r, [[0, y], [.12, y + .08], [.15, y + .2], [.1, y + .33], [0, y + .38]], 9); } },
    flag({ pick }) { plain(GOLD); lathe(0, 0, [[.24, 0], [.2, .08], [.05, .14]], 12); lathe(0, 0, [[0, 3.3], [.07, 3.38], [0, 3.5]], 8); wood(DARK); bar([0, .1, 0], [0, 3.3, 0], .04); use('art', WHITE); const c = cell(5 + pick), n = 6; for (const z of [1, -1]) for (let k = 0; k < n; k++) { const x = (i) => .03 + i * .115, f = (i) => (i % 2 ? .08 : -.05) + .02, d = z * .006, t = (i) => c[0] + ((c[2] - c[0]) * i) / n; quad([x(k), 1.5 - k * .1, f(k) + d], [x(k + 1), 1.4 - k * .1, f(k + 1) + d], [x(k + 1), 3.1 - k * .13, f(k + 1) + d], [x(k), 3.23 - k * .13, f(k) + d], [k % 2 ? .6 * z : -.6 * z, 0, .8 * z], { uv: [t(k), c[1], t(k + 1), c[3]] }); } },
    pew({ hu }) { wood(); box(0, .45, -.04, hu, .035, .24); box(0, .78, .22, hu, .27, .03); wood(DARK); for (const s of [-1, 0, 1]) box(s * (hu - .05), .5, .04, .05, .5, .28, 'y'); box(0, 1.06, .22, hu, .02, .06); },
    desk() { wood(); box(0, .4, -.3, .75, .4, .04, 'y'); for (const s of [-1, 1]) box(s * .72, .4, 0, .03, .4, .3, 'y'); wood(DARK); box(0, .82, -.05, .78, .03, .4); plain(BLUE); box(0, .5, .62, .27, .05, .26, 'y'); box(0, .88, .86, .27, .34, .05, 'y'); plain(IRON); box(.35, .98, -.1, .16, .1, .02); bar([-.3, .85, -.1], [-.3, 1.12, -.22], .018); plain(LINEN); box(-.05, .855, .08, .12, .006, .16); },
    dais() { wood(hex(0x84522b)); box(0, .1, .1, 2.1, .1, 1, 'y'); wood(); box(0, .75, -.5, 1.9, .55, .07, 'y'); for (const s of [-1, 1]) box(s * 1.84, .75, -.1, .06, .55, .4, 'y'); wood(DARK); box(0, 1.32, -.4, 1.96, .035, .26); plain(GOLD); latheFront(0, .78, -.58, .34); plain(BLUE); box(0, .95, .5, .4, .7, .08, 'y'); wood(DARK); box(0, 1.72, .5, .46, .07, .1); },
    lectern() { wood(); box(0, .5, 0, .32, .5, .22, 'y'); wood(DARK); box(0, 1.05, 0, .4, .04, .3); plain(IRON); bar([0, 1.08, 0], [0, 1.35, -.15], .02); },
    counter({ hv }) { plain(PINK); box(0, .52, 0, hv, .52, .32, 'yY'); plain(TRIM); box(0, 1.08, 0, hv + .08, .04, .4); box(0, .1, 0, hv + .04, .1, .36, 'y'); plain(BRONZE); for (let k = -4; k <= 4; k++) box(k * (hv / 4.6), 1.45, .1, .02, .33, .02, 'yY'); box(0, 1.8, .1, hv, .025, .03); plain(GOLD); for (let k = -3; k <= 3; k += 2) box(k * (hv / 4.6), .55, -.325, .5, .3, .006, 'Z'); },
    round() { plain(LINEN); lathe(0, 0, [[.84, .03], [.79, .4], [.76, .74]], 20, .03); disc(0, 0, .76, .74, 20); plain(LEAF); for (let k = 0; k < 7; k++) { const a = k * 2.4; lathe(Math.cos(a) * .1, Math.sin(a) * .1, [[0, .86], [.07, .93], [0, 1.02]], 5); } plain(hex(0xe6c7d3)); for (let k = 0; k < 6; k++) { const a = k * 1.05; lathe(Math.cos(a) * .13, Math.sin(a) * .13, [[0, .96], [.055, 1], [0, 1.06]], 5); } plain(GOLD); lathe(0, 0, [[.05, .745], [.1, .8], [.08, .9]], 9);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.2832, c = [Math.cos(a), Math.sin(a)]; plain(TRIM); disc(c[0] * .52, c[1] * .52, .12, .752, 10); place({ at: [c[0] * .98, c[1] * .98], turn: a - Math.PI / 2 }, () => { plain(GOLD); box(0, .45, 0, .2, .02, .2); for (const x of [-.18, .18]) { box(x, .22, -.18, .015, .22, .015, 'yY'); box(x, .46, .18, .015, .46, .015, 'yY'); } box(0, .9, .18, .2, .03, .015); box(0, .7, .18, .02, .18, .01, 'yY'); }); } },
    tree() { plain(TRIM); box(0, .28, 0, .4, .28, .4, 'y'); plain(hex(0x35281c)); flat(-.36, -.36, .36, .36, .565, 1); plain(hex(0x6b4f30)); lathe(0, 0, [[.05, .56], [.035, 1.7]], 6); plain(LEAF); for (let k = 0; k < 26; k++) { const a = k * 2.4, y = 1.35 + (k / 26) * 1.5, r = .62 * Math.sin(((k + 3) / 30) * Math.PI) + .12, m = [Math.cos(a) * r, y, Math.sin(a) * r], e = [-Math.sin(a) * .2, 0, Math.cos(a) * .2]; for (const z of [1, -1]) quad([0, y - .1, 0], [m[0] * .6 - e[0], y + .05, m[2] * .6 - e[2]], [m[0] * 1.15, y - .04, m[2] * 1.15], [m[0] * .6 + e[0], y + .05, m[2] * .6 + e[2]], [0, z, 0]); } },
    piano() { const black = hex(0x1b1715); plain(black); box(0, .8, .1, .75, .17, .85); for (const [x, z] of [[-.6, -.6], [.6, -.6], [0, .8]]) lathe(x, z, [[.05, 0], [.04, .3], [.07, .62]], 8); plain(LINEN); box(0, .76, -.86, .62, .02, .1); plain(black); box(0, .72, -.86, .7, .025, .11); box(0, 1.14, -.5, .4, .16, .012); box(0, .45, -1.15, .35, .05, .16); for (const s of [-1, 1]) box(s * .3, .2, -1.15, .025, .2, .12, 'yY'); },
    vault() { // (the old treasury's strong door, half open on its frame)
      const steel = hex(0x8f979c), bright = hex(0xc9d0d2); plain(IRON); box(0, 1.9, .95, 1.75, 1.9, .3, 'yZ'); plain(steel); for (const s of [-1, 1]) box(s * 1.5, 1.8, .6, .25, 1.8, .1, 'y'); box(0, 3.45, .6, 1.75, .2, .1); plain(hex(0x14161a)); quad([-1.25, .05, .62], [1.25, .05, .62], [1.25, 3.25, .62], [-1.25, 3.25, .62], [0, 0, -1]);
      place({ at: [-1.2, .5], turn: -.95 }, () => { plain(steel); box(1.15, 1.65, 0, 1.15, 1.6, .16); plain(bright); box(1.15, 1.65, -.18, .95, 1.4, .02, 'Z'); wheel(1.15, 1.65, -.24, .42); plain(GOLD); for (const y of [.6, 1.65, 2.7]) for (const s of [-1, 1]) box(1.15 + s * 1.1, y, -.17, .1, .06, .07); }); },
    goddess() { plain(PINK); box(0, .55, 0, .95, .55, .95, 'y'); plain(TRIM); box(0, 1.13, 0, 1.03, .04, 1.03); const m = hex(0x7f9d8c); plain(m); lathe(0, 0, [[.52, 1.17], [.5, 1.24], [.34, 1.38], [.27, 1.55], [.26, 1.8], [.3, 1.95]], 22); head(m); plain(m.map((x) => x * 1.35)); for (let k = 0; k < 9; k++) { const a = Math.PI + (k / 8) * Math.PI; lathe(Math.cos(a) * .47, Math.sin(a) * .5 + .04, [[0, 2.76], [.075, 2.83], [.085, 2.91], [.05, 2.99], [0, 3.02]], 8); } },
    case() { wood(); box(0, .4, 0, .92, .4, .5, 'y'); plain(GOLD); for (const i of [-1, 1]) for (const j of [-1, 1]) box(i * .9, .97, j * .48, .015, .17, .015, 'y'); plain(BLUE); flat(-.89, -.47, .89, .47, .812, 1); plain(BRONZE); lathe(-.5, 0, [[.18, .815], [.18, .88], [.06, .95], [.12, 1.04], [0, 1.1]], 10); plain(LINEN); box(.1, .83, 0, .22, .012, .3); use('art', WHITE); flat(-.1 + .02, -.28, .3, .28, .846, 1, { uv: cell(12) }); plain(GOLD); for (const x of [.5, .66, .8]) lathe(x, 0, [[.05, .815], [.05, .86], [.02, .9]], 8); use('glass', WHITE); for (const i of [-1, 1]) quad([-.91, .8, i * .49], [.91, .8, i * .49], [.91, 1.14, i * .49], [-.91, 1.14, i * .49], [0, 0, i]); flat(-.91, -.49, .91, .49, 1.14, 1); },
    clock() { plain(BRONZE); lathe(0, 0, [[.38, 0], [.34, .2], [.12, .4], [.1, 2.3], [.2, 2.45]], 12); box(0, 2.85, 0, .42, .42, .12); for (const z of [-1, 1]) place({ at: [0, 0], turn: z < 0 ? 0 : Math.PI }, () => cut(13, -.36, 2.49, .36, 3.21, -.125)); plain(GOLD); box(0, 3.3, 0, .46, .04, .16); },
    panel({ pick }) { wood(DARK); for (const s of [-1, 1]) box(s * 1.32, 1.2, 0, .05, 1.2, .12, 'y'); box(0, 1.45, 0, 1.3, .95, .05); for (const z of [-1, 1]) place({ at: [0, 0], turn: z < 0 ? 0 : Math.PI }, () => cut(9 + ((pick + (z < 0 ? 0 : 2)) % 4), -1.2, .6, 1.2, 2.3, -.056)); },
  };
  /** A calm face that looks along -v, with waves of hair: a ball pushed in and out. */
  function head(tone) {
    const COLS = 44, ROWS = 40, bump = (a, y, a0, y0, wa, wy) => Math.exp(-(((a - a0) / wa) ** 2) - ((y - y0) / wy) ** 2);
    const at = (i, j) => {
      const a = (i / COLS) * 6.2832 - Math.PI, t = -1 + (2 * j) / ROWS, y = 2.36 + .67 * Math.sin((t * Math.PI) / 2), s = Math.abs(a), ring = Math.cos((t * Math.PI) / 2) ** .8;
      const hair = Math.min(1, Math.max(0, (s - .82 + (y > 2.6 ? (y - 2.6) * 3.4 : 0)) * 6)) * Math.min(1, ring * 1.5), jaw = y < 2.2 ? (2.2 - y) * .3 * Math.min(1, s) * (s < 1.9 ? 1 : .5) : 0;
      let r = .47 * ring - jaw + hair * (.05 + .018 * Math.sin(y * 26 + s * 7));
      r += .1 * bump(a, y, 0, 2.26, .13, .055) + .055 * bump(a, y, 0, 2.38, .1, .12) + .03 * bump(s, y, .3, 2.53, .3, .04) - .05 * bump(s, y, .36, 2.43, .17, .055) + .026 * bump(s, y, .36, 2.425, .1, .03);
      r += .05 * bump(a, y, 0, 2.1, .21, .026) + .05 * bump(a, y, 0, 2.02, .17, .028) + .05 * bump(a, y, 0, 1.88, .24, .06) + .02 * bump(s, y, .55, 2.2, .22, .1);
      return [r * Math.sin(a) * .95, y, -r * Math.cos(a) * 1.12];
    };
    const normal = (i, j) => { const [a, b, c, d] = [at(i - 1, j), at(i + 1, j), at(i, Math.max(0, j - 1)), at(i, Math.min(ROWS, j + 1))], e = b.map((x, k) => x - a[k]), f = d.map((x, k) => x - c[k]), n = [e[2] * f[1] - e[1] * f[2], e[0] * f[2] - e[2] * f[0], e[1] * f[0] - e[0] * f[1]], l = Math.hypot(...n) || 1, p = at(i, j), out = n[0] * p[0] + n[1] * (p[1] - 2.36) + n[2] * p[2] < 0 ? -1 : 1; return n.map((x) => (x * out) / l); };
    plain(tone);
    const shape = Array.from({ length: COLS + 1 }, (_, i) => Array.from({ length: ROWS + 1 }, (_, j) => ({ p: at(i, j), n: normal(i, j) })));
    const lit = ({ p, n }) => { const a = Math.atan2(p[0], -p[2]), k = (.72 + .4 * Math.max(-.6, n[1])) * (1 - .55 * bump(a, p[1], 0, 2.06, .24, .012) - .4 * bump(Math.abs(a), p[1], .36, 2.455, .17, .016) - .25 * bump(Math.abs(a), p[1], .36, 2.395, .13, .014)); use('plain', tone.map((x) => x * k)); pen.corner(p, n, [0, 0]); }; // (the light of the room is soft: the face keeps its shade from above)
    for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) { const [a, b, c, d] = [shape[i][j], shape[i + 1][j], shape[i + 1][j + 1], shape[i][j + 1]]; for (const q of [a, c, b, a, d, c]) lit(q); }
  }
  /** A flat round plate that looks along -v. */
  function latheFront(x, y, z, r, n = 18) { for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832, b = ((k + 1) / n) * 6.2832; tri([x, y, z], [x + r * Math.cos(a), y + r * Math.sin(a), z], [x + r * Math.cos(b), y + r * Math.sin(b), z], [0, 0, -1]); } }
  function wheel(x, y, z, r) { plain(GOLD); for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.2832, b = ((k + 1) / 14) * 6.2832; bar([x + r * Math.cos(a), y + r * Math.sin(a), z], [x + r * Math.cos(b), y + r * Math.sin(b), z], .05); } for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.2832; bar([x, y, z], [x + r * Math.cos(a), y + r * Math.sin(a), z], .035); } }
  const roomAt = { entry: 'entry', chamber: 'chamber' };
  for (const t of THINGS) {
    const [u, v] = t.at; room = t.floor === SECOND ? (v > CHAMBER.from ? roomAt.chamber : Math.abs(u) > H || v < -H ? 'upper' : 'rotunda') : v < ENTRY.back ? roomAt.entry : Math.abs(u) > COURT.near ? 'court' : Math.abs(u) > H || v < -H ? 'ring' : 'rotunda';
    place(t, () => DRAW[t.kind](t)); yield;
  }
  void WAYS; void piers;
  return { parts: yield* pen.packed() };
}
