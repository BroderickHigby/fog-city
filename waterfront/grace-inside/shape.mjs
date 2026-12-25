// The inside of Grace Cathedral as triangles, with its light in every corner (../interiors/pen.mjs): pure numbers, so Node
// can test them. look.js makes the surfaces.
import { createPen, hex, roomLight } from '../interiors/pen.mjs';
import { AISLE_SPRING, AISLE_TOP, ALTAR, APSE, ARMS, ARM_SPRING, ARM_TOP, BAY, BAYS, CHAPEL_SPRING, CHAPEL_TOP, CHOIR, CROSS, DOOR, FIRST, FLOOR, FRONT, HALF, LABYRINTH, LAST, MID, N, PIERS, ROOMS, S, SPRING, STEPS, THINGS, TOP, UP, WAYS, bay } from './plan.mjs';

const WHITE = [1, 1, 1], STONE = hex(0xe4dccd), TRIM = hex(0xf1eadc), SHADE = hex(0xbdb3a1), OAK = hex(0x8a5a34), DARK = hex(0x4c2f1c), GOLD = hex(0xd6a84c), IRON = hex(0x2e2c2b), BRONZE = hex(0x6b4a28), LINEN = hex(0xf7f2e6), RED = hex(0x8c2f35), PIPE = hex(0xc9c6bd);
const GLOW = [1.3, .16], LAMP = [.95, 1.05]; // (stained glass, a globe: their own light by day, in the evening)
const W1 = .36; // half the wall over the arches
export const ROSE = { y: 20.7, r: 3.7 };

const LANTERNS = [0, 2, 4, 6].flatMap((k) => [-1, 1].map((s) => [MID + s * 4.7, 8.6, bay(k) + BAY / 2]));
export const LAMPS = {
  nave: [...LANTERNS.map((at) => ({ at, size: 2.6 })), { at: [MID, 17, -30], size: 3 }, { at: [MID, 17, -10], size: 3 }, { at: [MID, 9, 14], size: 3.6 }, { at: [MID, 18, 14], size: 3 }],
  aisle: [1, 3, 5, 7].flatMap((k) => [N + 2.6, S - 3].map((u) => ({ at: [u, 6.4, bay(k)], size: 1.9 }))),
  transept: [[-6, 14], [23, 14]].map(([u, v]) => ({ at: [u, 7.6, v], size: 3 })), choir: [{ at: [MID, 8.6, 27], size: 3.4 }, { at: [MID, 5, 34], size: 2.6 }, { at: [MID, 18, 31], size: 3 }],
  tower: [{ at: [-3.4, 4.8, -43.6], size: 1.6 }, { at: [19.7, 1.6, -45], size: 1.5 }, { at: [19.7, 5, -43], size: 1 }],
  grace: [27, 33, 39].map((v) => ({ at: [23, 5.6, v], size: 1.5 })), nativity: [{ at: [-5.6, 5.4, 27], size: 1.7 }],
};
const from = (at, out, area) => ({ at, out, area }), bays = Array.from({ length: BAYS }, (_, k) => bay(k) + BAY / 2);
const WINDOWS = {
  nave: [...bays.flatMap((v) => [-1, 1].map((s) => from([MID + s * HALF, 21, v], [s, 0, 0], 26))), from([MID, ROSE.y, FRONT], [0, 0, -1], 60), from([MID, 3, FRONT], [0, 0, -1], 18), ...[0, 2, 4, 6].flatMap((k) => [-1, 1].map((s) => from([MID + s * HALF, 6, bays[k]], [s, 0, 0], 22)))],
  aisle: bays.flatMap((v) => [from([N, 8, v], [-1, 0, 0], 40), from([S, 8, v], [1, 0, 0], 40)]),
  transept: [from([ARMS[0], 11, 14], [-1, 0, 0], 90), from([ARMS[1], 11, 14], [1, 0, 0], 90)],
  choir: [...APSE.slice(1).map((b, i) => { const a = APSE[i], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], l = Math.hypot(m[0] - MID, m[1] - 32); return from([m[0], 11, m[1]], [(m[0] - MID) / l, 0, (m[1] - 32) / l], 46); }), from([MID - HALF, 21, 27], [-1, 0, 0], 40), from([MID + HALF, 21, 27], [1, 0, 0], 40)],
  tower: [from([-3.4, 4, -39.9], [0, 0, 1], 14), from([19.7, 4, -39.9], [0, 0, 1], 14), from([-7.2, 4.6, -43.6], [-1, 0, 0], 14), from([23.4, 4.6, -43.6], [1, 0, 0], 14)],
  grace: [0, 1, 2, 3, 4].flatMap((k) => [from([17.6, 5, 24.4 + k * 3.96], [-1, 0, 0], 13), from([28.4, 5, 24.4 + k * 3.96], [1, 0, 0], 13)]),
  nativity: [from([-10.8, 4.6, 27], [-1, 0, 0], 16), from([-.4, 4.6, 27], [1, 0, 0], 16)],
};
const light = roomLight({ windows: WINDOWS, lamps: LAMPS, sunk: { nave: .34, aisle: .32, transept: .33, choir: .36, tower: .33, grace: .36, nativity: .34 } });

/** The curve of a Gothic arch: 1 in the middle, 0 at its feet (t: 0 to 1). */
export const curve = (t) => Math.sqrt(Math.max(0, 2.25 - (Math.min(1, t) + .5) ** 2)) / Math.SQRT2;
const RISE = 1.5; // of a window's or an arch's head, for each meter of half its width
const T8 = [0, .12, .25, .39, .54, .69, .83, .94, 1];
const Q = [0, .2, .4, .58, .74, .87, .96, 1]; // (the steps of a vault, and of the walls that end under it)
const stepped = (t) => { const k = Math.max(1, Q.findIndex((q) => q >= t - 1e-9)), f = (t - Q[k - 1]) / (Q[k] - Q[k - 1]); return curve(Q[k - 1]) + (curve(Q[k]) - curve(Q[k - 1])) * f; };
const headOf = (h) => [...[...T8].reverse().map((t) => [h.s - h.half * t, h.spring + h.half * RISE * curve(t)]), ...T8.slice(1).map((t) => [h.s + h.half * t, h.spring + h.half * RISE * curve(t)])];

/** All at once (the tests). */
export function drawRooms() { const steps = roomsInSteps(); for (;;) { const { value, done } = steps.next(); if (done) return value; } }

/** The rooms in small steps, so that the game can draw its pictures in between; returns { parts, glass (square meters) }. */
export function* roomsInSteps() {
  const pen = createPen({ light, start: 'nave', shade: ([u, y, v], n) => {
    if (n[1] < .9) return 1;
    let k = 1;
    for (const t of THINGS) if (Math.abs(y - t.floor) < .06) { const d = t.r ? Math.hypot(u - t.at[0], v - t.at[1]) - t.r * .9 : Math.hypot(Math.max(0, Math.abs(u - t.at[0]) - t.hu), Math.max(0, Math.abs(v - t.at[1]) - t.hv)); if (d < .7) k = Math.min(k, .68 + .32 * Math.max(0, d) / .7); }
    for (const [a, b] of PIERS) { const d = Math.hypot(u - a, v - b) - .7; if (d < .9) k = Math.min(k, .7 + .3 * Math.max(0, d) / .9); }
    return k;
  } });
  const { set, quad, flat, box, lathe, tri, bar, disc, place } = pen;
  let room = 'nave', glass = 0;
  const use = (mat, tint = WHITE, more) => set({ mat, tint, room, ...more }), stone = (tint = STONE) => use('stone', tint), plain = (tint, more) => use('plain', tint, more), O = { cell: 2.2, size: 3.6 };
  const cell = (i) => { const x = (i % 4) / 4, y = 1 - Math.floor(i / 4) / 4; return [x + .002, y - .248, x + .248, y - .002]; };

  /** A wall seen from the side `n`, from a to b (plan points): what one draws on it is at (s along, y, out of it). */
  function wallOf(a, b, n) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], N3 = [n[0], 0, n[1]], at = (s, y, out = 0) => [a[0] + e[0] * s + n[0] * out, y, a[1] + e[1] * s + n[1] * out];
    const right = n[0] * e[1] - n[1] * e[0] > 0 ? 1 : -1; // (left to right for who looks at it)
    const w = { l, at,
      piece(s0, s1, y0, y1, out = 0, o = O) { if (s1 - s0 > .002 && y1 - y0 > .002) quad(at(s0, y0, out), at(s1, y0, out), at(s1, y1, out), at(s0, y1, out), N3, o); },
      /** The wall from y0 up to `top` (a height, or a curve of s) with pointed holes { s, half, bottom, spring }. */
      fill(y0, top, holes = [], [from0, to0] = [0, l], bends = []) {
        const roof = typeof top === 'number' ? () => top : top, cuts = new Set([from0, to0, ...bends.filter((s) => s > from0 && s < to0)]);
        for (const h of holes) for (const [s] of headOf(h)) cuts.add(s);
        const S0 = [...cuts].sort((p, q) => p - q);
        for (let k = 1; k < S0.length; k++) {
          const [s0, s1] = [S0[k - 1], S0[k]], m = (s0 + s1) / 2, h = holes.find((q) => Math.abs(m - q.s) < q.half), t0 = roof(s0), t1 = roof(s1);
          if (s1 - s0 < 1e-4) continue;
          const up = (lo0, lo1) => { if (t0 - lo0 > .002 || t1 - lo1 > .002) quad(at(s0, lo0), at(s1, lo1), at(s1, Math.max(lo1, t1)), at(s0, Math.max(lo0, t0)), N3, O); };
          if (!h) { up(y0, y0); continue; }
          if ((h.bottom ?? y0) > y0) w.piece(s0, s1, y0, h.bottom);
          const head = (s) => h.spring + h.half * RISE * curve(Math.abs(s - h.s) / h.half); up(head(s0), head(s1));
        }
      },
      /** The inner side of a hole, `deep` into the wall. */
      reveal(h, deep, y0 = h.bottom, sill = true) {
        const line = [[h.s - h.half, y0], ...headOf(h), [h.s + h.half, y0]];
        for (let k = 1; k < line.length; k++) { const [p, q] = [line[k - 1], line[k]], d = [q[1] - p[1], -(q[0] - p[0])], m = Math.hypot(...d); if (m < 1e-4) continue; quad(at(...p), at(...q), at(...q, -deep), at(...p, -deep), [e[0] * d[0] / m, d[1] / m, e[1] * d[0] / m], { cell: 2.6, size: 3.6 }); }
        if (sill && h.bottom !== undefined) quad(at(h.s - h.half, h.bottom), at(h.s + h.half, h.bottom), at(h.s + h.half, h.bottom, -deep), at(h.s - h.half, h.bottom, -deep), [0, 1, 0]);
      },
      /** Stained glass in a hole: cell `i` of the eight tall windows, with a stone bar up the middle of a wide one. */
      pane(h, deep, i, split = 1) {
        const high = h.half * RISE, bottom = h.bottom, all = h.spring + high - bottom, wide = 2 * h.half, x0 = (i % 8) / 8 + .002, x1 = x0 + .121, tall0 = Math.min(1, all / (8 * wide / split)); glass += wide * (h.spring - bottom) + wide * high * .72;
        use('panes', WHITE, { bright: GLOW });
        const uv = (s, y) => [x0 + (x1 - x0) * ((((right > 0 ? s - h.s + h.half : h.s + h.half - s) / wide) * split) % 1.0001), .002 + .996 * tall0 * ((y - bottom) / all)];
        const line = headOf(h), face = (p, q, r, t) => { const s0 = [p, q, r, t].map(([s, y]) => [at(s, y, -deep), uv(s, y)]), a3 = s0[0][0], b3 = s0[1][0], c3 = s0[2][0], n1 = b3.map((x, k) => x - a3[k]), n2 = c3.map((x, k) => x - a3[k]), turn = (n1[1] * n2[2] - n1[2] * n2[1]) * N3[0] + (n1[0] * n2[1] - n1[1] * n2[0]) * N3[2] > 0; for (const k of turn ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) pen.corner(s0[k][0], N3, s0[k][1]); };
        for (let k = 1; k < line.length; k++) face([line[k - 1][0], bottom], [line[k][0], bottom], line[k], line[k - 1]);
        stone(TRIM); for (let k = 1; k < split; k++) { const s = h.s - h.half + (wide * k) / split; w.block(s, .07, bottom, h.spring + high * curve(Math.abs(s - h.s) / h.half), -deep + .14, -deep); }
        plain(IRON); for (let y = bottom + 1.2; y < h.spring; y += 1.2) w.piece(h.s - h.half, h.s + h.half, y, y + .035, -deep + .02, {});
      },
      /** A moulding round a hole's head and down its sides to `foot`. */
      hood(h, wide = .2, proud = .1, foot = h.bottom) {
        const big = { ...h, half: h.half + wide }, inner = [[h.s - h.half, foot], ...headOf(h), [h.s + h.half, foot]], outer = [[h.s - big.half, foot], ...headOf(big), [h.s + big.half, foot]];
        for (let k = 1; k < inner.length; k++) { const [p, q, r, t] = [inner[k - 1], inner[k], outer[k], outer[k - 1]], d = [r[1] - t[1], -(r[0] - t[0])], m = Math.hypot(...d) || 1; if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-4) continue; quad(at(...p, proud), at(...q, proud), at(...r, proud), at(...t, proud), N3); quad(at(...t, 0), at(...r, 0), at(...r, proud), at(...t, proud), [-e[0] * d[0] / m, -d[1] / m, -e[1] * d[0] / m]); quad(at(...p, 0), at(...q, 0), at(...q, proud), at(...p, proud), [e[0] * d[0] / m, d[1] / m, e[1] * d[0] / m]); }
      },
      block(s, half, y0, y1, out, inset = 0) {
        w.piece(s - half, s + half, y0, y1, out, { cell: 3, size: 3.6 });
        for (const k of [-1, 1]) quad(at(s + k * half, y0, inset), at(s + k * half, y0, out), at(s + k * half, y1, out), at(s + k * half, y1, inset), [e[0] * k, 0, e[1] * k], { cell: 3, size: 3.6 });
        quad(at(s - half, y1, inset), at(s + half, y1, inset), at(s + half, y1, out), at(s - half, y1, out), [0, 1, 0]); quad(at(s - half, y0, inset), at(s + half, y0, inset), at(s + half, y0, out), at(s - half, y0, out), [0, -1, 0]);
      },
      band(y0, y1, out, tint = TRIM, gaps = []) { plain(tint); let done = 0; for (const [p, q] of [...gaps, [l, l]]) { if (p > done + .01) w.block((done + p) / 2, (p - done) / 2, y0, y1, out); done = q; } },
      /** A picture (a cell of the atlas) in a frame. */
      picture(i, s, y, hw, hh, out = .06, frame = GOLD, more) { if (frame) { plain(frame); w.block(s, hw + .12, y - hh - .12, y + hh + .12, out - .02); } use('art', WHITE, more); quad(at(s - right * hw, y - hh, out), at(s + right * hw, y - hh, out), at(s + right * hw, y + hh, out), at(s - right * hw, y + hh, out), N3, { uv: cell(i), cell: 1.4 }); },
    };
    return w;
  }
  /** One bay of a rib vault, u0 to u1 by v0 to v1, from `spring` to `top`, with its ribs. */
  function vault(u0, u1, v0, v1, spring, top, { rib = .2, first = true, last = true, along = 'v' } = {}) {
    const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2, a = (u1 - u0) / 2, b = (v1 - v0) / 2, y = (t) => spring + (top - spring) * curve(t), C = { cell: 3, size: 3.6 };
    stone(TRIM);
    for (let k = 1; k < Q.length; k++) for (const s of [-1, 1]) for (const r of [-1, 1]) {
      const [t0, t1] = [Q[k - 1], Q[k]], [y0, y1] = [y(t0), y(t1)], fall = (y0 - y1) / (t1 - t0);
      const nu = [-s * fall / a, -1, 0], nv = [0, -1, -r * fall / b], unit = (n) => { const l = Math.hypot(...n); return n.map((x) => x / l); };
      quad([mu + s * a * t0, y0, mv + r * b * t0], [mu + s * a * t0, y0, mv + r * b], [mu + s * a * t1, y1, mv + r * b], [mu + s * a * t1, y1, mv + r * b * t1], unit(nu), C);
      quad([mu + s * a * t0, y0, mv + r * b * t0], [mu + s * a, y0, mv + r * b * t0], [mu + s * a, y1, mv + r * b * t1], [mu + s * a * t1, y1, mv + r * b * t1], unit(nv), C);
      plain(SHADE); bar([mu + s * a * t0, y0 - .03, mv + r * b * t0], [mu + s * a * t1, y1 - .03, mv + r * b * t1], rib); stone(TRIM);
    }
    plain(SHADE); lathe(mu, mv, [[0, top - .28], [.26, top - .22], [.34, top - .06]], 8);
    for (const [on, r] of [[first, -1], [last, 1]]) if (on) for (let k = 1; k < Q.length; k++) for (const s of [-1, 1]) { const p = (t) => (along === 'v' ? [mu + s * a * t, y(t) - .06, mv + r * b] : [mu + r * a, y(t) - .06, mv + s * b * t]); bar(p(Q[k - 1]), p(Q[k]), rib * 1.7, rib * 1.5); }
  }
  /** The curve a vault leaves on the wall beside its bays: [[from, to], ...] along the wall. */
  const under = (list, spring, top) => ({ line: (s) => { const b = list.find(([p, q]) => s >= p - 1e-6 && s <= q + 1e-6) ?? list[0], m = (b[0] + b[1]) / 2; return spring + (top - spring) * stepped(Math.min(1, Math.abs(s - m) / ((b[1] - b[0]) / 2))); }, bends: list.flatMap(([p, q]) => Q.flatMap((t) => { const m = (p + q) / 2, h = (q - p) / 2; return [m - h * t, m + h * t]; })) });
  const floor = (u0, v0, u1, v1, y = FLOOR) => { use('floor', WHITE); flat(u0, v0, u1, v1, y, 1, { cell: 1.6, size: 3 }); };
  /** A round shaft with a base and a leafy capital. */
  function shaft(u, v, r, y0, y1, n = 8) { stone(TRIM); lathe(u, v, [[r * 1.7, y0], [r * 1.7, y0 + .25], [r, y0 + .5], [r, y1 - .55]], n); plain(TRIM); lathe(u, v, [[r, y1 - .55], [r * 1.25, y1 - .4], [r * 1.15, y1 - .28], [r * 1.9, y1]], n, .06); }
  function lantern([u, y, v], top, size = 1) { plain(IRON); bar([u, y + .7 * size, v], [u, top, v], .03); lathe(u, v, [[.34 * size, y + .4 * size], [.12 * size, y + .62 * size], [.02, y + .8 * size]], 6); lathe(u, v, [[0, y - .62 * size], [.1 * size, y - .5 * size], [.3 * size, y - .42 * size]], 6); for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.2832; bar([u + .3 * size * Math.cos(a), y - .42 * size, v + .3 * size * Math.sin(a)], [u + .33 * size * Math.cos(a), y + .42 * size, v + .33 * size * Math.sin(a)], .035); } use('plain', hex(0xffe2ac), { bright: LAMP }); lathe(u, v, [[.27 * size, y - .4 * size], [.3 * size, y + .4 * size]], 6); }
  const way = (id, s) => { const w = WAYS.find((q) => q.id === id), [[u0], , [u1]] = w.ring, half = (u1 - u0) / 2; return { s, half, spring: FLOOR + w.height - half * RISE, bottom: undefined }; };

  // --- floors ---
  const lab = 5.5, [LU, LV] = LABYRINTH.at;
  floor(MID - HALF, FRONT - 2.4, MID + HALF, LV - lab); floor(MID - HALF, LV - lab, LU - lab, LV + lab); floor(LU + lab, LV - lab, MID + HALF, LV + lab); yield;
  floor(MID - HALF, LV + lab, MID + HALF, LAST); yield; use('labyrinth'); quad([LU - lab, FLOOR, LV - lab], [LU + lab, FLOOR, LV - lab], [LU + lab, FLOOR, LV + lab], [LU - lab, FLOOR, LV + lab], [0, 1, 0], { uv: [0, 0, 1, 1], cell: 1.4 });
  room = 'aisle'; floor(N, FIRST, MID - HALF, LAST); yield; floor(MID + HALF, FIRST, S, LAST); yield;
  room = 'transept'; floor(ARMS[0], LAST, ARMS[1], STEPS.from[1]); yield;

  // --- the nave: arches, a row of small arches over them, windows under the vault ---
  for (const s of [-1, 1]) {
    room = 'nave'; const u = MID + s * (HALF - W1), w = wallOf([u, FRONT], [u, LAST], [-s, 0]), off = FIRST - FRONT, list = [[0, off], ...bays.map((_, k) => [off + k * BAY, off + (k + 1) * BAY])], roof = under(list, SPRING, TOP);
    const arches = bays.map((_, k) => ({ s: off + (k + .5) * BAY, half: BAY / 2 - .66, spring: 7.6 })), tall = bays.map((_, k) => ({ s: off + (k + .5) * BAY, half: 1.35, bottom: 18, spring: 21.4 }));
    stone(); w.fill(FLOOR, 12.6, arches); yield; for (const h of arches) { stone(TRIM); w.reveal(h, 2 * W1, FLOOR, false); w.hood(h, .26, .1, 7.6); } yield;
    const small = bays.flatMap((_, k) => [-1, 0, 1].map((j) => ({ s: off + (k + .5) * BAY + j * 1.45, half: .5, bottom: 13.5, spring: 15.3 })));
    stone(); w.fill(12.6, 17.2, small); yield; for (const h of small) { stone(SHADE); w.reveal(h, .5); plain(hex(0x6b645a)); w.piece(h.s - h.half, h.s + h.half, h.bottom, h.spring + h.half * RISE, -.5, {}); plain(TRIM); w.block(h.s, .06, h.bottom, h.spring + .4, .02, -.1); } yield;
    stone(); w.fill(17.2, roof.line, tall, [0, w.l], roof.bends); yield; for (const [k, h] of tall.entries()) { stone(TRIM); w.reveal(h, .3); w.pane(h, .3, k + (s > 0 ? 3 : 0), 2); } yield;
    for (const [y0, y1, out] of [[12.6, 12.95, .16], [16.9, 17.2, .2]]) w.band(y0, y1, out);
    const front = { s: off / 2, half: 1.7, bottom: 1.2, spring: 6.4 }; stone(TRIM); w.hood(front, .24, .14); w.picture(s < 0 ? 0 : 1, off / 2, 4.4, 1.6, 1.2, .05, GOLD); // (beside the doors)
    for (let k = 0; k <= BAYS; k++) { const v = bay(k), q = MID + s * (HALF - W1 - .16); shaft(q, v, .17, FLOOR, SPRING); }
    yield;
    // the other side of the same wall, over the aisle
    room = 'aisle'; const x = wallOf([MID + s * (HALF + W1), FIRST], [MID + s * (HALF + W1), LAST], [s, 0]), low = under(bays.map((_, k) => [k * BAY, (k + 1) * BAY]), AISLE_SPRING, AISLE_TOP);
    stone(); x.fill(FLOOR, low.line, arches.map((h) => ({ ...h, s: h.s - off })), [0, x.l], low.bends); yield;
  }
  // the clustered piers
  room = 'nave';
  for (const [i, [u, v]] of PIERS.entries()) { stone(STONE); lathe(u, v, [[.78, FLOOR], [.78, FLOOR + .35], [.6, FLOOR + .55], [.6, 7.2]], 8); plain(TRIM); lathe(u, v, [[.6, 7.05], [.72, 7.25], [.68, 7.4], [.84, 7.7]], 8, .03); for (const [a, b] of [[.56, .56], [-.56, .56], [.56, -.56], [-.56, -.56]]) { stone(TRIM); lathe(u + a * .9, v + b * .9, [[.17, FLOOR + .3], [.11, FLOOR + .55], [.11, 7.1], [.2, 7.5]], 6); } if (i % 5 === 4) yield; }
  for (const [a, b] of [[FRONT, FIRST], ...bays.map((_, k) => [bay(k), bay(k + 1)])]) { vault(MID - HALF + W1, MID + HALF - W1, a, b, SPRING, TOP, { rib: .22, last: false }); yield; }
  vault(MID - HALF + W1, MID + HALF - W1, LAST, CROSS, SPRING, TOP, { rib: .26 }); yield;
  // the front: the doors from inside, and the rose
  { const u0 = MID - HALF + W1, w = wallOf([u0, FRONT], [2 * MID - u0, FRONT], [0, 1]), m = w.l / 2, one = under([[0, w.l]], SPRING, TOP), d = DOOR.half + .02, high = FLOOR + DOOR.height; stone(); w.fill(FLOOR, SPRING, [], [0, m - d]); w.fill(FLOOR, SPRING, [], [m + d, w.l]); w.fill(high, SPRING, [], [m - d, m + d]); w.fill(SPRING, one.line, [], [0, w.l], one.bends); yield;
    stone(TRIM); for (const k of [-1, 1]) quad([MID + k * d, FLOOR, FRONT], [MID + k * d, FLOOR, -49.75], [MID + k * d, high, -49.75], [MID + k * d, high, FRONT], [-k, 0, 0], O); quad([MID - d, high, FRONT], [MID + d, high, FRONT], [MID + d, high, -49.75], [MID - d, high, -49.75], [0, -1, 0]);
    w.hood({ s: m, half: d + .25, spring: high, bottom: FLOOR }, .3, .2); w.picture(8, m, high + 1.05, 1.4, .8, .05, null); w.band(12.6, 12.95, .16); w.band(16.4, 16.7, .2);
    const n = 40, ring = (r0, r1, out, uv) => { for (let k = 0; k < n; k++) { const p = (r, j) => w.at(m + r * Math.cos((j / n) * 6.2832), ROSE.y + r * Math.sin((j / n) * 6.2832), out), t = (r, j) => [.5 + .49 * (r / ROSE.r) * Math.cos((j / n) * 6.2832), .5 + .49 * (r / ROSE.r) * Math.sin((j / n) * 6.2832)]; if (uv) for (const j of [[0, k], [r1, k], [r1, k + 1]]) pen.corner(p(...j), [0, 0, 1], t(...j)); else quad(p(r0, k), p(r1, k), p(r1, k + 1), p(r0, k + 1), [0, 0, 1]); } };
    use('rose', WHITE, { bright: GLOW }); ring(0, ROSE.r, .05, true); glass += Math.PI * ROSE.r ** 2; plain(TRIM); ring(ROSE.r - .02, ROSE.r + .4, .16); ring(ROSE.r + .4, ROSE.r + .5, .06); }
  yield;

  // --- the aisles: a tall window in each bay, murals under them ---
  room = 'aisle';
  for (const [s, u, inner] of [[-1, N, MID - HALF - W1], [1, S, MID + HALF + W1]]) {
    const w = wallOf([u, FIRST], [u, LAST], [-s, 0]), roof = under(bays.map((_, k) => [k * BAY, (k + 1) * BAY]), AISLE_SPRING, AISLE_TOP), tall = bays.map((_, k) => ({ s: (k + .5) * BAY, half: 1.45, bottom: 4.7, spring: 12.4 }));
    stone(); w.fill(FLOOR, roof.line, tall, [0, w.l], roof.bends); yield;
    for (const [k, h] of tall.entries()) { stone(TRIM); w.reveal(h, .22); w.hood(h, .2, .08, h.bottom); w.pane(h, .22, k * 3 + (s > 0 ? 1 : 0), 2); if (k % 3 === 2) yield; if (k % 2 === (s > 0 ? 0 : 1) && k < 7) w.picture([2, 3, 4, 5][Math.floor(k / 2)] % 6, h.s, 2.6, 2.1, 1.5); } yield;
    w.band(FLOOR, FLOOR + .3, .1, SHADE); w.band(4.25, 4.45, .12);
    for (let k = 0; k <= BAYS; k++) { shaft(u - s * .16, bay(k), .15, FLOOR, AISLE_SPRING); shaft(inner + s * .2, bay(k), .13, 7.4, AISLE_SPRING, 6); } yield;
    for (let k = 0; k < BAYS; k++) { vault(Math.min(u, inner), Math.max(u, inner), bay(k), bay(k + 1), AISLE_SPRING, AISLE_TOP, { rib: .16 }); if (k % 2) yield; }
    // the end by the tower, and the way into the chapel under it
    const [a, b] = [Math.min(u, inner), Math.max(u, inner)], e = wallOf([a, FIRST], [b, FIRST], [0, 1]), end = under([[0, e.l]], AISLE_SPRING, AISLE_TOP), id = s < 0 ? 'way-north-tower' : 'way-south-tower', ring = WAYS.find((q) => q.id === id).ring, h = way(id, (ring[0][0] + ring[2][0]) / 2 - a);
    stone(); e.fill(FLOOR, end.line, [h], [0, e.l], end.bends); stone(TRIM); e.reveal(h, 1.02, FLOOR, false); e.hood(h, .2, .1, FLOOR); floor(ring[0][0], ring[0][1], ring[2][0], FIRST); yield;
    const o = wallOf([a, LAST], [b, LAST], [0, -1]); stone(); const g = { s: o.l / 2, half: o.l / 2 - .35, spring: 9.6 }; o.fill(FLOOR, end.line, [g], [0, o.l], end.bends); stone(TRIM); o.hood(g, .2, .08, FLOOR); yield; // (into the transept)
  }
  for (const l of LAMPS.aisle) lantern(l.at, AISLE_SPRING + 2.2, .8); yield;

  // --- the crossing and the two arms ---
  room = 'transept';
  for (const s of [-1, 1]) {
    const u = MID + s * (HALF - W1), w = wallOf([u, LAST], [u, CROSS], [-s, 0]), roof = under([[0, w.l]], SPRING, TOP), g = { s: w.l / 2, half: 5.5, spring: 11.6 }; room = 'nave'; stone(); w.fill(FLOOR, roof.line, [g], [0, w.l], roof.bends); stone(TRIM); w.reveal(g, 2 * W1, FLOOR, false); w.hood(g, .4, .14, FLOOR); yield;
    room = 'transept'; const inner = MID + s * (HALF + W1), end = s < 0 ? ARMS[0] : ARMS[1], [a, b] = [Math.min(inner, end), Math.max(inner, end)], m = (a + b) / 2, x = wallOf([inner, LAST], [inner, CROSS], [s, 0]), arm = under([[0, x.l]], ARM_SPRING, ARM_TOP);
    stone(); x.fill(FLOOR, arm.line, [g], [0, x.l], arm.bends); yield;
    vault(a, m, LAST, CROSS, ARM_SPRING, ARM_TOP, { rib: .2, along: 'u', first: false }); yield; vault(m, b, LAST, CROSS, ARM_SPRING, ARM_TOP, { rib: .2, along: 'u', first: false, last: false }); yield;
    // the end wall: three tall windows
    const e = wallOf([end, LAST], [end, CROSS], [-s, 0]), three = [-3.5, 0, 3.5].map((d) => ({ s: e.l / 2 + d, half: 1.35, bottom: 5.6, spring: d ? 13 : 15.4 })); stone(); e.fill(FLOOR, arm.line, three, [0, e.l], arm.bends); yield; for (const [k, h] of three.entries()) { stone(TRIM); e.reveal(h, .25); e.hood(h, .18, .08); e.pane(h, .25, k * 2 + (s > 0 ? 1 : 0) + 1, 2); } e.band(4.9, 5.1, .12); e.band(FLOOR, FLOOR + .3, .1, SHADE); e.picture(s < 0 ? 9 : 10, e.l / 2, 2.9, 2.2, 1.65); yield;
    // toward the front: the end of the aisle; toward the back: the way into the chapel
    const sides = under([[0, m - a], [m - a, b - a]], ARM_SPRING, ARM_TOP), p = wallOf([a, LAST], [b, LAST], [0, 1]), [i0, i1] = s < 0 ? [N, MID - HALF - W1] : [MID + HALF + W1, S], mouth = { s: (i0 + i1) / 2 - a, half: (i1 - i0) / 2 - .35, spring: 9.6 }; stone(); p.fill(FLOOR, sides.line, [mouth], [0, p.l], sides.bends); stone(TRIM); p.hood(mouth, .2, .08, FLOOR); yield;
    const id = s < 0 ? 'way-nativity' : 'way-grace', ring = WAYS.find((q) => q.id === id).ring, q = wallOf([a, CROSS], [b, CROSS], [0, -1]), h = way(id, (ring[0][0] + ring[2][0]) / 2 - a); stone(); q.fill(FLOOR, sides.line, [h], [0, q.l], sides.bends); stone(TRIM); q.reveal(h, 2, FLOOR, false); q.hood(h, .26, .12, FLOOR); floor(ring[0][0], STEPS.from[1], ring[2][0], 22.4); yield;
    for (const v of [LAST, CROSS]) shaft(m, v + (v === LAST ? .2 : -.2), .18, FLOOR, ARM_SPRING); lantern(LAMPS.transept[s < 0 ? 0 : 1].at, ARM_TOP - .2, 1.3); yield;
  }

  // --- the choir: steps, stalls, organ, altar, five windows ---
  room = 'choir';
  { const flight = ({ from: [u, v0, y0], to: [, v1, y1], half }) => { const n = Math.round((y1 - y0) / .16); for (let k = 0; k < n; k++) { const a = v0 + ((v1 - v0) * k) / n, b = v0 + ((v1 - v0) * (k + 1)) / n, y = y0 + ((y1 - y0) * (k + 1)) / n; stone(TRIM); quad([u - half, y - (y1 - y0) / n, a], [u + half, y - (y1 - y0) / n, a], [u + half, y, a], [u - half, y, a], [0, 0, -1], { cell: 3, size: 3.6 }); flat(u - half, a, u + half, b, y, 1, { cell: 2, size: 3.6 }); } };
    flight({ ...STEPS, half: HALF }); flight(UP); yield;
    floor(MID - HALF, STEPS.to[1], MID + HALF, APSE[0][1], CHOIR); yield; use('floor'); for (let k = 1; k < APSE.length; k++) tri([MID, CHOIR, 34.6], [APSE[k - 1][0], CHOIR, APSE[k - 1][1]], [APSE[k][0], CHOIR, APSE[k][1]], [0, 1, 0]);
    floor(MID - UP.half, UP.to[1], MID + UP.half, 37, ALTAR); stone(TRIM); for (const s of [-1, 1]) { quad([MID + s * UP.half, CHOIR, UP.to[1]], [MID + s * UP.half, CHOIR, 37], [MID + s * UP.half, ALTAR, 37], [MID + s * UP.half, ALTAR, UP.to[1]], [s, 0, 0]); tri([MID + s * UP.half, CHOIR, UP.from[1]], [MID + s * UP.half, CHOIR, UP.to[1]], [MID + s * UP.half, ALTAR, UP.to[1]], [s, 0, 0]); } quad([MID - UP.half, CHOIR, 37], [MID + UP.half, CHOIR, 37], [MID + UP.half, ALTAR, 37], [MID - UP.half, ALTAR, 37], [0, 0, 1]);
    use('art'); quad([MID - .9, CHOIR + .006, 24.4], [MID + .9, CHOIR + .006, 24.4], [MID + .9, CHOIR + .006, 31.3], [MID - .9, CHOIR + .006, 31.3], [0, 1, 0], { uv: cell(11), cell: 1.6 }); yield; }
  const deep = [[CROSS, 27.5], [27.5, APSE[0][1]]];
  for (const s of [-1, 1]) {
    const u = MID + s * HALF, w = wallOf([u, CROSS], [u, APSE[0][1]], [-s, 0]), roof = under(deep.map(([a, b]) => [a - CROSS, b - CROSS]), SPRING, TOP), tall = deep.map(([a, b]) => ({ s: (a + b) / 2 - CROSS, half: 1.5, bottom: 17.6, spring: 21 }));
    stone(); w.fill(FLOOR, roof.line, tall, [0, w.l], roof.bends); yield; for (const [k, h] of tall.entries()) { stone(TRIM); w.reveal(h, .25); w.pane(h, .25, k + 5, 2); } w.band(16.6, 16.9, .2); w.band(CHOIR + 4, CHOIR + 4.25, .16); for (const v of [CROSS, 27.5, APSE[0][1]]) shaft(u - s * .2, v, .18, FLOOR, SPRING); yield;
    // the organ: an oak case with its pipes, over the stalls
    const m = 25.3 - CROSS; use('wood', OAK); w.block(m, 2.5, 5.6, 6.9, .9); for (const k of [-1, 1]) w.block(m + k * 2.4, .16, 6.9, 13.4, .7); w.block(m, 2.5, 5.2, 5.6, .5); plain(GOLD); w.block(m, 2.56, 6.9, 7.02, .94);
    for (let k = 0; k < 17; k++) { const d = (k - 8) / 8, tall0 = 3 + 3.2 * Math.abs(Math.cos(d * 4.7)), p = w.at(m + d * 2.12, 0, .55); plain(PIPE); lathe(p[0], p[2], [[.04, 7.02], [.115, 7.5], [.115, 7.02 + tall0]], 7); plain(IRON); const f = w.at(m + d * 2.12, 7.62, .672); box(f[0], f[1], f[2], .01, .1, .05); } yield;
  }
  for (const [a, b] of deep) { vault(MID - HALF, MID + HALF, a, b, SPRING, TOP, { rib: .22, first: false }); yield; }
  for (let k = 1; k < APSE.length; k++) {
    const a = APSE[k - 1], b = APSE[k], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c = [MID, 34.6], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l], f = (m[0] - c[0]) * n[0] + (m[1] - c[1]) * n[1] > 0 ? -1 : 1, w = wallOf(a, b, [n[0] * f, n[1] * f]), h = { s: l / 2, half: 1.15, bottom: 5.4, spring: 16.4 };
    stone(); w.fill(CHOIR, SPRING, [h]); stone(TRIM); w.reveal(h, .25); w.hood(h, .16, .08); w.pane(h, .25, k + 1, 2); w.band(SPRING - .3, SPRING, .14); w.band(CHOIR + 4, CHOIR + 4.25, .12); shaft(b[0] + (c[0] - b[0]) * .03, b[1] + (c[1] - b[1]) * .03, .16, CHOIR, SPRING); yield;
    const Q = [0, .13, .28, .45, .65, .84, 1], p = (e, t) => [c[0] + (e[0] - c[0]) * t, SPRING + (TOP - SPRING) * curve(t), c[1] + (e[1] - c[1]) * t]; // (the ribs meet over the altar)
    for (let j = 1; j < Q.length; j++) { const N0 = [n[0] * f * .6, -.8, n[1] * f * .6]; stone(TRIM); if (j === 1) tri(p(a, 0), p(a, Q[1]), p(b, Q[1]), N0); else quad(p(a, Q[j - 1]), p(b, Q[j - 1]), p(b, Q[j]), p(a, Q[j]), N0, { cell: 3, size: 3.6 }); plain(SHADE); const q = (t) => { const r = p(b, t); return [r[0], r[1] - .04, r[2]]; }; bar(q(Q[j - 1]), q(Q[j]), .2); } yield;
  }
  { const [u, v] = [MID, 34.4], y = ALTAR; plain(GOLD); bar([u, y + 4.2, 36.4], [u, y + 7.6, 36.4], .14); bar([u - .95, y + 6.5, 36.4], [u + .95, y + 6.5, 36.4], .14); plain(IRON); for (const s of [-1, 1]) bar([u + s * .9, y + 6.55, 36.4], [u + s * 1.6, TOP - 2.2, 36.4], .02); void v; }
  lantern(LAMPS.choir[0].at, TOP - 1, 1.3); for (const at of LANTERNS) lantern(at, SPRING + 6.4, 1.15); lantern([MID, 9.4, 14], TOP - .2, 1.7); yield;

  // --- the chapels ---
  const chapel = (id, name, spring, top, count, holes, more) => {
    room = name; const [[u0, v0], , [u1, v1]] = ROOMS.find((r) => r.id === id).ring, list = Array.from({ length: count }, (_, k) => [((v1 - v0) * k) / count, ((v1 - v0) * (k + 1)) / count]), roof = under(list, spring, top), end = under([[0, u1 - u0]], spring, top);
    floor(u0, v0, u1, v1); for (const [a, b] of list) vault(u0, u1, v0 + a, v0 + b, spring, top, { rib: .13 });
    const walls = { n: wallOf([u0, v0], [u0, v1], [1, 0]), s: wallOf([u1, v0], [u1, v1], [-1, 0]), e: wallOf([u0, v0], [u1, v0], [0, 1]), w: wallOf([u0, v1], [u1, v1], [0, -1]) };
    for (const side of ['n', 's']) { const all = holes.sides ? list.map(([a, b]) => ({ s: (a + b) / 2, ...holes.sides })) : []; stone(); walls[side].fill(FLOOR, roof.line, all, [0, v1 - v0], roof.bends); all.forEach((h, k) => { stone(TRIM); walls[side].reveal(h, .2); walls[side].pane(h, .2, k + (side === 'n' ? 2 : 5), 2); }); for (const [a] of list.slice(1)) shaft(side === 'n' ? u0 + .12 : u1 - .12, v0 + a, .1, FLOOR, spring, 6); }
    stone(); walls.e.fill(FLOOR, end.line, holes.e ?? [], [0, u1 - u0], end.bends); walls.w.fill(FLOOR, end.line, holes.w ?? [], [0, u1 - u0], end.bends); for (const side of ['n', 's']) walls[side].band(FLOOR, FLOOR + .25, .08, SHADE);
    more?.(walls, { u0, v0, u1, v1 });
  };
  const door = (id, u0) => { const ring = WAYS.find((q) => q.id === id).ring; return way(id, (ring[0][0] + ring[2][0]) / 2 - u0); };
  chapel('chapel-of-grace', 'grace', CHAPEL_SPRING, CHAPEL_TOP, 5, { sides: { half: 1.1, bottom: 1.9, spring: 6 }, e: [door('way-grace', 17.6)], w: [{ s: 5.4, half: 1.6, bottom: 4.4, spring: 6.2 }] }, (w) => { stone(TRIM); const h = { s: 5.4, half: 1.6, bottom: 4.4, spring: 6.2 }; w.w.reveal(h, .2); w.w.pane(h, .2, 0, 2); w.w.picture(6, 5.4, 2.75, 1.7, 1.275, .1); for (const s of [-1, 1]) w.w.picture(7, 5.4 + s * 3.6, 2.6, 1.1, .82, .06); }); yield;
  chapel('nativity', 'nativity', CHAPEL_SPRING, CHAPEL_TOP, 2, { sides: { half: 1.1, bottom: 2.4, spring: 5.8 }, e: [door('way-nativity', -10.8)] }, (w) => { w.w.picture(12, 5.2, 4, 3, 2.25, .08); }); yield;
  chapel('north-tower', 'tower', 6.6, 10, 1, { sides: null, e: [], w: [door('way-north-tower', -7.2)] }, (w) => { for (const [side, i] of [['n', 1], ['s', 6]]) { const h = { s: 3.65, half: 1.3, bottom: 2.4, spring: 5.6 }; stone(TRIM); w[side].hood(h, .2, .1); w[side].pane(h, -.03, i, 2); } w.e.picture(13, 3.7, 3, 2, 1.5); }); yield;
  chapel('south-tower', 'tower', 6.6, 10, 1, { sides: null, e: [], w: [door('way-south-tower', 16)] }, (w) => { for (const [side, i] of [['n', 3], ['s', 0]]) { const h = { s: 3.65, half: 1.3, bottom: 2.4, spring: 5.6 }; stone(TRIM); w[side].hood(h, .2, .1); w[side].pane(h, -.03, i, 2); } w.e.picture(14, 3.7, 3.6, 2, 1.5); }); yield;
  for (const l of [...LAMPS.grace, ...LAMPS.nativity]) { room = 'grace'; lantern(l.at, 9.6, .6); } room = 'tower'; lantern(LAMPS.tower[0].at, 9.6, .7); lantern(LAMPS.tower[2].at, 9.6, .5); yield;

  // --- what stands in the rooms ---
  const cloth = (hu, y, hv) => { plain(LINEN); box(0, y, 0, hu + .06, .03, hv + .06); box(0, y - .22, -hv - .05, hu * .5, .2, .01); };
  const flame = (x, y, z, r = .02) => { plain(LINEN); lathe(x, z, [[r, y - .22], [r, y]], 5); plain(hex(0xffc860), { bright: [1.2, 1.5] }); lathe(x, z, [[0, y], [r * .9, y + .04], [0, y + .12]], 5); };
  const kinds = {
    pew({ hu }) { use('wood', OAK); box(0, .45, -.02, hu, .035, .24); box(0, .72, .26, hu, .3, .03, ''); plain(DARK); box(0, 1.03, .26, hu + .03, .025, .05); for (const s of [-1, 1]) { use('wood', DARK); box(s * hu, .5, .02, .04, .5, .3); } box(0, .2, .2, hu, .2, .02, 'yXx'); box(0, .16, -.42, hu * .95, .03, .1); },
    font() { stone(TRIM); lathe(0, 0, [[.75, 0], [.75, .16], [.6, .2], [.28, .36], [.26, .72], [.62, .92], [.68, 1.14], [.58, 1.14], [.46, 1.02], [0, 1]], 8); plain(hex(0x6fa8b8), { bright: [.75, .4] }); disc(0, 0, .5, 1.06, 12); },
    candles({ hu, hv }) { plain(IRON); box(0, .8, 0, hu, .03, hv); for (const s of [-1, 1]) for (const k of [-1, 1]) bar([s * (hu - .1), 0, k * (hv - .06)], [s * (hu - .1), .8, k * (hv - .06)], .04); for (let r = 0; r < 3; r++) for (let k = 0; k < 11; k++) if ((k * 7 + r * 5) % 9 !== 4) flame(-hu + .15 + (k * (2 * hu - .3)) / 10, 1.02 + r * .12, -hv + .12 + r * .22, .028); for (let r = 1; r < 3; r++) { plain(IRON); box(0, .8 + r * .06, -hv + .12 + r * .22, hu, .06 * r, .08); } },
    pulpit() { stone(TRIM); lathe(0, 0, [[.62, 0], [.5, .2], [.34, .5], [.34, 1], [.95, 1.35], [1, 1.45], [1, 2.35], [1.06, 2.4], [.9, 2.4], [.9, 1.5], [0, 1.5]], 8); plain(GOLD); lathe(0, 0, [[1.02, 1.5], [1.02, 1.56]], 8); lathe(0, 0, [[1.02, 2.2], [1.02, 2.26]], 8); },
    lectern() { use('wood', DARK); lathe(0, 0, [[.4, 0], [.36, .1], [.08, .2], [.08, 1]], 8); plain(OAK); quad([-.4, 1.02, .22], [.4, 1.02, .22], [.4, 1.3, -.22], [-.4, 1.3, -.22], [0, .85, .5]); quad([-.4, 1, .24], [.4, 1, .24], [.4, 1.28, -.24], [-.4, 1.28, -.24], [0, -.85, -.5]); plain(LINEN); quad([-.28, 1.045, .19], [.28, 1.045, .19], [.28, 1.3, -.2], [-.28, 1.3, -.2], [0, .85, .5]); },
    stall({ at }) { const s = at[0] < MID ? 1 : -1; use('wood', OAK); box(0, .24, 0, .3, .24, .58, 'y'); box(-s * .36, .7, 0, .06, .7, .6); plain(DARK); for (const k of [-1, 1]) box(0, .55, k * .57, .4, .55, .03); box(-s * .34, 1.42, 0, .1, .03, .62); plain(RED); box(0, .5, 0, .28, .03, .5); },
    altar({ hu, hv }) { stone(TRIM); box(0, .5, 0, hu, .5, hv, 'y'); plain(GOLD); for (let k = -2; k <= 2; k++) box(k * .62, .5, -hv - .01, .22, .32, .015); cloth(hu, 1.03, hv); for (const s of [-1, 1]) { plain(GOLD); lathe(s * 1.2, 0, [[.1, 1.06], [.03, 1.12], [.03, 1.4], [.07, 1.44]], 7); flame(s * 1.2, 1.7, 0, .03); } plain(GOLD); lathe(0, 0, [[.12, 1.06], [.03, 1.14], [.04, 1.26], [.12, 1.36], [.13, 1.5]], 9); },
    candle() { plain(GOLD); lathe(0, 0, [[.2, 0], [.18, .05], [.04, .14], [.04, 1.2], [.12, 1.28]], 8); flame(0, 1.7, 0, .05); },
    'chapel-altar'({ hu, hv }) { stone(TRIM); box(0, .5, 0, hu, .5, hv, 'y'); cloth(hu, 1.03, hv); for (const s of [-1, 1]) flame(s * 1.1, 1.36, 0, .03); },
    'crib-altar'({ hu, hv }) { use('wood', OAK); box(0, .5, 0, hu, .5, hv, 'y'); cloth(hu, 1.03, hv); for (const s of [-1, 1]) flame(s * 1.05, 1.36, 0, .03); },
  };
  let done = 0;
  for (const t of THINGS) { const [u, v] = t.at; room = v < -39 ? 'tower' : t.floor > FLOOR ? 'choir' : v > 22 ? (u > 15 ? 'grace' : 'nativity') : 'nave'; place({ at: t.at, floor: t.floor }, () => kinds[t.kind](t)); if (++done % 6 === 0) yield; }
  return { parts: yield* pen.packed(), glass };
}
