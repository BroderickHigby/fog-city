// The inside of the Palace's hall as triangles, with its light in every corner (../interiors/pen.mjs): pure numbers, so
// Node can test them. look.js makes the surfaces, life.js what moves.
import { createPen, hex, roomLight } from '../interiors/pen.mjs';
import { APRON, ARCHES, AXIS, BLOCKS, CEILING, CUTS, DOORS, FLOOR, GAP, IN, MODEL, ORRERY, OUT, PASSAGES, PLANE, ROWS, SEAT, STAGE, STAIRS, THINGS, WAYS, WINGS, on, polar, seatsIn } from './plan.mjs';

const RAD = Math.PI / 180, WHITE = [1, 1, 1], STEEL = hex(0x4d5a5c), DARK = hex(0x2e3335), OAK = hex(0x96683c), DEEP = hex(0x54351f), GOLD = hex(0xd6a84c), RED = hex(0x9c2430), CREAM = hex(0xf0e6d2), STONE = hex(0xd8ccb6), GREEN = hex(0x4c7a48), BLACK = hex(0x191a1d), BRASS = hex(0xb98a3c);
const SKY = [1.25, .14], LAMP = [.9, 1.1];
const TONE = { foyer: hex(0xe9dcc2), machines: hex(0x55758a), fair: hex(0xb9563f), paintings: hex(0x8fa08a), theater: hex(0x6d3a34), stage: hex(0x2c2628) };
/** The skylight: a strip along the middle of the roof. */
export const LIGHT = { r0: 131.4, r1: 140 };
const SPANS = Object.entries(CUTS).map(([id, [a, b]]) => ({ id, a: a + GAP, b: b - GAP }));
/** Lamps hang from the arches, two or three across. */
export const LAMPS = Object.fromEntries(SPANS.map(({ id, a, b }) => [id, ARCHES.filter((d) => d > a && d < b).flatMap((d) => (id === 'theater' ? [122, 150] : [121.5, AXIS, 150]).map((r) => { const [u, v] = on(r, d); return { at: [u, r === AXIS ? 8.6 : 6.2, v], size: 2.6 }; }))]));
LAMPS.stage = [[131, 38], [140, 38], [AXIS, 42]].map(([r, d]) => { const [u, v] = on(r, d); return { at: [u, 9, v], size: 3 }; });
const SHOWN = Object.fromEntries(Object.entries(LAMPS).map(([id, list]) => [id, list.filter(({ at }) => { const [r, d] = polar(at[0], at[2]); return id !== 'stage' && !(Math.abs(r - AXIS) < 1 && ((d < -15 && d > -29) || (d > -46 && d < -37))); })])); // (not where the planets and the plane hang)
const WINDOWS = Object.fromEntries(SPANS.map(({ id, a, b }) => { const list = []; if (id !== 'stage') for (let d = a + 1.1; d < b; d += 2.2) { const [u, v] = on(AXIS, d); list.push({ at: [u, CEILING - .2, v], out: [0, 1, 0], area: id === 'theater' ? 9 : 30 }); } return [id, list]; }));
for (const d of DOORS) WINDOWS.foyer.push({ at: [d.at[0], 2.4, d.at[1]], out: [0, 0, d.out[1]], area: 12 });
const light = roomLight({ windows: WINDOWS, lamps: LAMPS, sunk: { foyer: .36, machines: .3, fair: .33, paintings: .36, theater: .36, stage: .4 } });

/** All at once (the tests). */
export function drawRooms() { const steps = roomsInSteps(); for (;;) { const { value, done } = steps.next(); if (done) return value; } }

export function* roomsInSteps() {
  const pen = createPen({ light, start: 'foyer', shade: ([u, y, v], n) => {
    if (n[1] < .9 || y > FLOOR + .06) return 1;
    let k = 1; for (const t of THINGS) { const d = Math.hypot(u - t.at[0], v - t.at[1]) - (t.round ?? Math.min(t.hx, t.hz)); if (d < .9) k = Math.min(k, .66 + .34 * Math.max(0, d) / .9); } return k;
  } });
  const { set, quad, flat, box, lathe, bar, disc, place } = pen;
  let room = 'foyer';
  const use = (mat, tint = WHITE, more) => set({ mat, tint, room, ...more }), plain = (tint, more) => use('plain', tint, more), glow = (tint = hex(0xffe2ac), l = LAMP) => use('plain', tint, { bright: l });
  const cell = (i, [a, b, c, d] = [0, 0, 1, 1]) => { const x = (i % 4) / 4, y = 1 - Math.floor(i / 4) / 4, x0 = x + .002, x1 = x + .248, y0 = y - .248, y1 = y - .002; return [x0 + (x1 - x0) * a, y0 + (y1 - y0) * b, x0 + (x1 - x0) * c, y0 + (y1 - y0) * d]; };
  /** `draw` at a place of the hall: x along the curve, z out from its middle, y from `floor`. */
  const stand = (r, deg, draw, { turn = 0, floor = FLOOR } = {}) => place({ at: on(r, deg), turn: -deg * RAD + turn, floor }, draw);
  const p3 = (r, deg, y) => { const [u, v] = on(r, deg); return [u, y, v]; };

  /** A wall from a to b seen from the side `n`, with square holes [{ s, half, top }]: what one draws on it is at (s, y, out). */
  function wallOf(a, b, n) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], N3 = [n[0], 0, n[1]], right = n[0] * e[1] - n[1] * e[0] > 0 ? -1 : 1, at = (s, y, out = 0) => [a[0] + e[0] * s + n[0] * out, y, a[1] + e[1] * s + n[1] * out];
    const w = { l, at,
      piece(s0, s1, y0, y1, out = 0, o = { cell: 2.6, uv: null }) { if (s1 - s0 > .002 && y1 - y0 > .002) quad(at(s0, y0, out), at(s1, y0, out), at(s1, y1, out), at(s0, y1, out), N3, o); },
      fill(y0, y1, holes = [], tint, mat = 'wall') { use(mat, tint); let s = 0; const o = { cell: 2.6, size: 3 }; for (const h of [...holes].sort((p, q) => p.s - q.s)) { w.piece(s, h.s - h.half, y0, y1, 0, o); if (y1 > h.top) w.piece(h.s - h.half, h.s + h.half, Math.max(y0, h.top), y1, 0, o); s = h.s + h.half; } w.piece(s, l, y0, y1, 0, o); },
      block(s, half, y0, y1, out, inset = 0) { w.piece(s - half, s + half, y0, y1, out, { cell: 3 }); for (const k of [-1, 1]) quad(at(s + k * half, y0, inset), at(s + k * half, y0, out), at(s + k * half, y1, out), at(s + k * half, y1, inset), [e[0] * k, 0, e[1] * k], { cell: 3 }); quad(at(s - half, y1, inset), at(s + half, y1, inset), at(s + half, y1, out), at(s - half, y1, out), [0, 1, 0]); quad(at(s - half, y0, inset), at(s + half, y0, inset), at(s + half, y0, out), at(s - half, y0, out), [0, -1, 0]); },
      band(y0, y1, out, tint, holes = []) { plain(tint); let s = 0; for (const h of [...holes].sort((p, q) => p.s - q.s)) { if (y0 >= h.top) continue; if (h.s - h.half > s + .01) w.block((s + h.s - h.half) / 2, (h.s - h.half - s) / 2, y0, y1, out); s = h.s + h.half; } if (l > s + .01) w.block((s + l) / 2, (l - s) / 2, y0, y1, out); },
      picture(i, s, y, hw, hh, { out = .08, frame = GOLD, crop, more } = {}) { if (frame) { plain(frame); w.block(s, hw + .12, y - hh - .12, y + hh + .12, out - .02); } use('art', WHITE, more); quad(at(s - right * hw, y - hh, out), at(s + right * hw, y - hh, out), at(s + right * hw, y + hh, out), at(s - right * hw, y + hh, out), N3, { cell: 2.6, uv: cell(i, crop) }); },
      /** A frame round a way through. */
      frame(h, tint = DEEP) { plain(tint); w.block(h.s - h.half - .14, .14, FLOOR, h.top + .28, .08); w.block(h.s + h.half + .14, .14, FLOOR, h.top + .28, .08); w.block(h.s, h.half, h.top, h.top + .28, .08); },
    };
    return w;
  }
  const turned = (r, deg) => [Math.sin(deg * RAD) * r, Math.cos(deg * RAD) * r];
  /** The way through a wall between two halls: floor, sides, top. */
  function passage(w) {
    const half = w.half, [a, b] = [w.deg - GAP, w.deg + GAP], c = (r, d, y) => p3(r, d, y), top = FLOOR + w.height;
    use('floor'); quad(c(w.r - half, a, FLOOR), c(w.r + half, a, FLOOR), c(w.r + half, b, FLOOR), c(w.r - half, b, FLOOR), [0, 1, 0], { cell: 2, size: 4 });
    plain(DEEP); for (const s of [-1, 1]) quad(c(w.r + s * half, a, FLOOR), c(w.r + s * half, b, FLOOR), c(w.r + s * half, b, top), c(w.r + s * half, a, top), [...turned(-s, w.deg).slice(0, 1), 0, ...turned(-s, w.deg).slice(1)], { cell: 3 });
    quad(c(w.r - half, a, top), c(w.r + half, a, top), c(w.r + half, b, top), c(w.r - half, b, top), [0, -1, 0], { cell: 3 });
  }

  // --- floors, roofs and walls of the halls, one after the other ---
  for (const { id, a, b } of SPANS) {
    room = id; const theater = id === 'stage', r0 = theater ? WINGS[0] : IN, r1 = theater ? WINGS[1] : OUT, n = Math.ceil((b - a) / 2.5), low = theater ? STAGE : FLOOR, tone = TONE[id];
    for (let k = 0; k < n; k++) {
      const d0 = a + ((b - a) * k) / n, d1 = a + ((b - a) * (k + 1)) / n, face = (ra, rb, y, up, o) => quad(p3(ra, d0, y), p3(rb, d0, y), p3(rb, d1, y), p3(ra, d1, y), [0, up, 0], o);
      use(theater ? 'wood' : id === 'theater' ? 'wall' : 'floor', theater ? OAK : id === 'theater' ? hex(0x9c3f48) : WHITE); face(r0, r1, low, 1, { cell: 2.4, size: theater ? 2 : 4 });
      use('wood', theater ? BLACK : hex(0xc9a37a)); for (const [ra, rb] of theater ? [[r0, r1]] : [[r0, LIGHT.r0], [LIGHT.r1, r1]]) face(ra, rb, CEILING, -1, { cell: 3, size: 2 });
      if (!theater) { glow(hex(0xe8f1f6), id === 'theater' ? [.34, .08] : SKY); face(LIGHT.r0, LIGHT.r1, CEILING - .02, -1, { cell: 6 }); plain(STEEL); for (const r of [LIGHT.r0, 134.2, 137.1, LIGHT.r1]) bar(p3(r, d0, CEILING - .1), p3(r, d1, CEILING - .1), .14, .2); for (let j = 0; j < 4; j++) { const d = d0 + ((d1 - d0) * j) / 4; bar(p3(LIGHT.r0, d, CEILING - .08), p3(LIGHT.r1, d, CEILING - .08), .07, .12); } }
      // the two long walls, with the doors in the foyer
      for (const [r, s] of [[r0, 1], [r1, -1]]) {
        const [p, q] = [on(r, d0), on(r, d1)], m = (d0 + d1) / 2, w = wallOf(p, q, turned(s, m)), holes = theater ? [] : DOORS.filter((d) => Math.sign(d.out[1]) === -s && id === 'foyer').flatMap((d) => { const t = ((d.at[0] - p[0]) / (q[0] - p[0])) * w.l; return t + d.half > 0 && t - d.half < w.l ? [{ s: t, half: d.half, top: FLOOR + d.height }] : []; });
        const clip = holes.map((h) => { const x0 = Math.max(0, h.s - h.half), x1 = Math.min(w.l, h.s + h.half); return { s: (x0 + x1) / 2, half: (x1 - x0) / 2, top: h.top }; });
        w.fill(low, CEILING, clip, tone); if (theater) continue;
        w.band(FLOOR, FLOOR + .28, .06, DEEP, clip); w.band(4.9, 5.08, .07, id === 'machines' ? BRASS : GOLD, clip);
      }
      yield;
    }
  }
  /** The straight walls across the hall; `s`: the side one stands on (1: the greater angle). */
  const across = (id, deg, s, r0, r1, low, holes) => { room = id; const w = wallOf(on(r0, deg), on(r1, deg), [Math.cos(deg * RAD) * s, -Math.sin(deg * RAD) * s]); const h = holes.map((q) => ({ s: q.r - r0, half: q.half, top: FLOOR + q.height })); w.fill(low, CEILING, h, TONE[id]); if (id !== 'stage') { w.band(FLOOR, FLOOR + .28, .06, DEEP, h); w.band(id === 'theater' && s < 0 ? 9.6 : 6.6, id === 'theater' && s < 0 ? 9.8 : 6.78, .07, GOLD, h); } for (const q of h) if (id !== 'stage') w.frame(q); return w; };
  const ways = (...ids) => WAYS.filter((w) => ids.includes(w.id)), [F, M, Y, P, T, S] = ['fair', 'machines', 'foyer', 'paintings', 'theater', 'stage'].map((id) => SPANS.find((q) => q.id === id));
  const mid = AXIS - IN, SIGN = [0, .28, 1, .72];
  { const end = across('fair', F.a, 1, IN, OUT, FLOOR, []); end.picture(1, mid, 4.6, 4.6, 3.45); end.picture(2, mid - 11.5, 3.5, 2.7, 2.05); end.picture(3, mid + 11.5, 3.5, 2.7, 2.05); yield; }
  { const w = across('fair', F.b, -1, IN, OUT, FLOOR, ways('way-fair')); w.picture(10, mid, 7.9, 3.4, .84, { crop: SIGN, frame: DEEP }); w.picture(2, mid - 12, 3.3, 2.4, 1.8); w.picture(3, mid + 12, 3.3, 2.4, 1.8); yield; }
  { const w = across('machines', M.a, 1, IN, OUT, FLOOR, ways('way-fair')); w.picture(11, mid, 7.9, 3.4, .84, { crop: SIGN, frame: DEEP }); w.picture(15, mid - 12, 3, 2.2, 1.65); yield; }
  { const w = across('machines', M.b, -1, IN, OUT, FLOOR, ways('way-machines')); w.picture(14, mid - 12, 3, 2.2, 1.65); yield; }
  { const w = across('foyer', Y.a, 1, IN, OUT, FLOOR, ways('way-machines')); w.picture(10, mid, 7.9, 3.4, .84, { crop: SIGN, frame: DEEP }); w.picture(0, mid - 12.2, 3.4, 3.3, 2.47); w.picture(3, mid + 12.2, 3.4, 3.3, 2.47); yield; }
  { const w = across('foyer', Y.b, -1, IN, OUT, FLOOR, ways('way-paintings')); w.picture(12, mid, 7.9, 3.4, .84, { crop: SIGN, frame: DEEP }); w.picture(1, mid - 12.2, 3.4, 3.3, 2.47); w.picture(5, mid + 12.2, 3.4, 3.3, 2.47); yield; }
  { const w = across('paintings', P.a, 1, IN, OUT, FLOOR, ways('way-paintings')); w.picture(4, mid - 12, 3, 2.6, 1.95); w.picture(7, mid + 12, 3, 2.6, 1.95); yield; }
  { const w = across('paintings', P.b, -1, IN, OUT, FLOOR, ways('way-theater-in', 'way-theater-out')); w.picture(13, 122 - IN, 5.5, 1.9, .47, { crop: SIGN, frame: DEEP }); w.picture(13, 149 - IN, 5.5, 1.9, .47, { crop: SIGN, frame: DEEP }); w.picture(9, mid, 3.4, 4, 3); yield; }
  { across('theater', T.a, 1, IN, OUT, FLOOR, ways('way-theater-in', 'way-theater-out')); yield; const w = across('theater', T.b, -1, IN, OUT, FLOOR, ways('proscenium')); plain(GOLD); for (const [h, d] of [[9.3, .3], [9.9, .18]]) { const y = FLOOR + 8.6; w.block(mid - h, .16, FLOOR, y + h - 9, d); w.block(mid + h, .16, FLOOR, y + h - 9, d); w.block(mid, h + .16, y + h - 9, y + h - 8.7, d); } yield; }
  { across('stage', S.a, 1, ...WINGS, STAGE, ways('proscenium').map((q) => ({ ...q, r: q.r }))); const w = across('stage', S.b, -1, ...WINGS, STAGE, []); w.picture(8, AXIS - WINGS[0], 5.9, 8.8, 4.4, { frame: null, out: .3 }); yield; }
  for (const w of WAYS) { room = w.id === 'way-fair' ? 'fair' : w.id === 'way-machines' ? 'machines' : w.id === 'proscenium' ? 'theater' : 'paintings'; passage(w); }
  room = 'foyer'; yield;
  for (const [i, { ring }] of PASSAGES.entries()) { // (the passages to the two doors, through the thick wall)
    const d = DOORS[i], [u0, u1] = [d.at[0] - d.half, d.at[0] + d.half], s = d.out[1], inner = (u) => (s > 0 ? Math.sqrt(OUT ** 2 - u * u) - 136 : Math.sqrt(IN ** 2 - u * u) - 136), end = d.at[1], top = FLOOR + d.height; void ring;
    use('floor'); quad([u0, FLOOR, inner(u0) - s * .02], [u1, FLOOR, inner(u1) - s * .02], [u1, FLOOR, end], [u0, FLOOR, end], [0, 1, 0], { cell: 1, size: 4 });
    use('wall', TONE.foyer); for (const [u, n] of [[u0, 1], [u1, -1]]) quad([u, FLOOR, inner(u) - s * .02], [u, FLOOR, end], [u, top, end], [u, top, inner(u) - s * .02], [n, 0, 0], { cell: 1.4, size: 3 });
    quad([u0, top, inner(u0) - s * .02], [u1, top, inner(u1) - s * .02], [u1, top, end], [u0, top, end], [0, -1, 0], { cell: 1.4, size: 3 });
    plain(DEEP); for (const [u, k] of [[u0, -1], [u1, 1]]) box(u + k * .16, FLOOR + d.height / 2 + .14, inner(u) - s * .05, .16, d.height / 2 + .14, .09); box(d.at[0], top + .16, inner(d.at[0]) - s * .05, d.half, .16, .1);
  }
  yield;

  // --- the steel arches, and the lamps on them ---
  const steelIn = (d) => SPANS.find((q) => d > q.a && d < q.b).id;
  for (const [k, d] of ARCHES.entries()) {
    room = steelIn(d); plain(STEEL); const c = (IN + OUT) / 2, h = (OUT - IN) / 2 - .35, y = (t) => 11.7 - 7.2 * Math.abs(t) ** 4.5, N = 12, up = CEILING - .28;
    for (const s of [-1, 1]) { bar(p3(c + s * h, d, FLOOR), p3(c + s * h, d, up), .3, .34); bar(p3(c + s * (h - .9), d, FLOOR), p3(c + s * (h - .9), d, 4.6), .2, .26); for (let j = 0; j < 4; j++) bar(p3(c + s * (h - (j % 2 ? .9 : 0)), d, FLOOR + j), p3(c + s * (h - (j % 2 ? 0 : .9)), d, FLOOR + j + 1), .1); }
    bar(p3(c - h, d, up), p3(c + h, d, up), .24, .26);
    for (let j = 0; j < N; j++) { const t0 = -1 + (2 * j) / N, t1 = -1 + (2 * (j + 1)) / N, q = (t) => p3(c + t * (h - .9 * Math.abs(t) ** 6), d, y(t)); bar(q(t0), q(t1), .22, .24); bar(q(t0), p3(c + (t0 + 1 / N) * h, d, up), .11); bar(p3(c + (t0 + 1 / N) * h, d, up), q(t1), .11); }
    if (k % 3 === 2) yield;
  }
  yield;
  for (const [id, list] of Object.entries(SHOWN)) { room = id; for (const { at: [u, y, v] } of list) { plain(BLACK); bar([u, y + .5, v], [u, y > 8 ? 11.6 : 9.6, v], .035); lathe(u, v, [[.62, y + .06], [.2, y + .4], [.06, y + .55]], 9); glow(); lathe(u, v, [[0, y - .1], [.26, y - .02], [.3, y + .1]], 8); plain(CREAM); disc(u, v, .6, y + .07, 9, -1); } yield; }

  // --- the foyer ---
  room = 'foyer';
  stand(145, -3.6, () => { plain(DEEP); box(0, .5, 0, 2.2, .5, .5, 'y'); plain(CREAM); box(0, 1.05, 0, 2.3, .05, .6); plain(GOLD); for (let k = -2; k <= 2; k++) box(k * .8, .5, -.51, .3, .3, .02, 'Zy'); glow(); for (const s of [-1.7, 1.7]) lathe(s, 0, [[.06, 1.1], [.06, 1.35], [.18, 1.4], [.12, 1.65], [0, 1.68]], 7); plain(RED); for (let k = 0; k < 4; k++) box(-.7 + k * .45, 1.13, -.1, .14, .03, .2); });
  for (const t of THINGS.filter((q) => q.kind === 'planter')) { const [u, v] = t.at; plain(STONE); lathe(u, v, [[.5, FLOOR], [.62, FLOOR + .1], [.5, FLOOR + .2], [.74, FLOOR + .75], [.8, FLOOR + .8], [.8, FLOOR + .92], [.6, FLOOR + .92]], 12); plain(DEEP); lathe(u, v, [[.09, FLOOR + .8], [.06, FLOOR + 2.1]], 6); for (let k = 0; k < 14; k++) { const a = k * 2.4, l = 1 + (k % 3) * .25, y = FLOOR + 2 + (k % 4) * .1, e = [u + Math.cos(a) * l, y + .7 - (k % 3) * .35, v + Math.sin(a) * l], m = [u + Math.cos(a) * l * .5, y + .75, v + Math.sin(a) * l * .5], s = [-Math.sin(a) * .16, 0, Math.cos(a) * .16]; plain(k % 2 ? GREEN : hex(0x6d9a58)); for (const f of [1, -1]) { quad([u, y, v], m.map((x, i) => x + s[i]), e, m.map((x, i) => x - s[i]), [0, f, 0]); } } }
  // a floor star, and glass jewels over it, like those of the fair
  { const [u, v] = on(AXIS, 0), y = FLOOR + .012; plain(hex(0x7d2b30)); disc(u, v, 4.4, y, 40); plain(CREAM); disc(u, v, 4.1, y + .004, 40); for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.2832, r = k % 2 ? 2.5 : 3.9, w = .2, q = (t, l) => [u + l * Math.cos(t), y + .008 + (k % 2 ? 0 : .003), v + l * Math.sin(t)]; plain(k % 2 ? hex(0xc79a4b) : hex(0x35566b)); pen.tri([u, y + .009, v], q(a - w, r * .34), q(a, r), [0, 1, 0]); plain(k % 2 ? hex(0xa87c34) : hex(0x274252)); pen.tri([u, y + .009, v], q(a, r), q(a + w, r * .34), [0, 1, 0]); }
    plain(BRASS); bar([u, 9.4, v], [u, 13, v], .05); for (const [r, q] of [[1.9, 8.2], [1.2, 9]]) lathe(u, v, [[r, q], [r + .06, q + .05], [r, q + .1]], 24); const tones = [0xffd27a, 0xff7a6a, 0x8fe0ff, 0xa8ffb8, 0xd9b0ff]; for (let k = 0; k < 40; k++) { const a = (k / 24) * 6.2832, inner = k > 23, r = inner ? 1.2 : 1.9, b = inner ? ((k - 24) / 16) * 6.2832 : a, g = (inner ? 9 : 8.2) - .1; glow(hex(tones[k % 5]), [.95, 1.1]); lathe(u + r * Math.cos(b), v + r * Math.sin(b), [[0, g - .42], [.09, g - .2], [0, g]], 5); } }
  yield;

  // --- the hall of machines: what stands still (life.js turns the rest) ---
  room = 'machines';
  stand(124.5, -13.5, () => { plain(DEEP); box(0, .12, 0, 4.4, .12, .9); plain(BRASS); for (const s of [-1, 1]) { bar([s * 4.1, .2, -.6], [s * 4.1, 3.5, 0], .12); bar([s * 4.1, .2, .6], [s * 4.1, 3.5, 0], .12); } bar([-4.3, 3.5, 0], [4.3, 3.5, 0], .16); });
  stand(150.5, -13.5, () => { plain(DEEP); box(0, .15, 0, 5.2, .15, .8); plain(BRASS); for (const x of [-3, .55, 3.1]) bar([x, .2, .45], [x, x === .55 ? 4.3 : 2.4, .45], .2); });
  stand(122, -22.4, () => { plain(DEEP); box(0, .15, 0, 2.6, .15, .9); plain(BRASS); for (const s of [-1, 1]) bar([s * 1.6, .2, -.55], [0, 2.75, -.35], .16); });
  { const t = THINGS.find((q) => q.kind === 'tower'); stand(t.r, t.deg, () => { plain(DEEP); lathe(0, 0, [[3.1, 0], [3.1, .25], [2.9, .25]], 24); disc(0, 0, 2.9, .25, 24); rail(2.95, .25); plain(STEEL); for (let k = 0; k < 4; k++) { const a = (k / 4) * 6.2832; bar([.5 * Math.cos(a), .25, .5 * Math.sin(a)], [.5 * Math.cos(a), 7.6, .5 * Math.sin(a)], .09); } plain(hex(0xd8483a)); for (const s of [-.16, .16]) { let last = null; for (let k = 0; k <= 150; k++) { const q = track(k / 150, s); if (last) bar(last, q, .045); last = q; } } plain(hex(0xf0c040)); lathe(0, 0, [[0, 7.5], [.75, 7.55], [.95, 7.9], [.9, 7.9], [.7, 7.65], [0, 7.62]], 14); }); }
  yield;
  for (const [r, s] of [[IN + .16, 1], [OUT - .16, -1]]) for (const [tint, y0, high, turns, off] of [[0xff5fa8, 8.6, 1.5, 5, 0], [0x5fe0ff, 8.6, 1.1, 8, 1.4], [0xffd35f, 8.6, .55, 13, .6]]) { let last = null; for (let k = 0; k <= 130; k++) { const t = k / 130, a = M.a + 1 + (M.b - M.a - 2) * t, q = p3(r, a, y0 + high * Math.sin(t * turns * 6.2832 + off * s)); glow(hex(tint), [1.25, 1.3]); if (last) bar(last, q, .07); last = q; } } // (light tubes: three waves on each long wall)
  for (const t of THINGS.filter((q) => ['waves', 'gears', 'wheel', 'tower', 'storm', 'sparks'].includes(q.kind))) { const [u, v] = t.at, r = Math.min((t.round ?? t.hx) + 1.3, 5.9), y = FLOOR + .008; plain(hex({ waves: 0xf0c040, gears: 0xe08a3a, wheel: 0xd8483a, tower: 0x4fb0e0, storm: 0x8fd0d8, sparks: 0xb58ae0 }[t.kind])); for (let k = 0; k < 40; k++) { const q = (e, l) => [u + l * Math.cos((e / 40) * 6.2832), y, v + l * Math.sin((e / 40) * 6.2832)]; quad(q(k, r - .28), q(k + 1, r - .28), q(k + 1, r), q(k, r), [0, 1, 0]); } }
  function rail(r, y0, n = 20) { plain(BRASS); for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832, b = ((k + 1) / n) * 6.2832, q = (t, y) => [r * Math.cos(t), y, r * Math.sin(t)]; bar(q(a, y0 + 1), q(b, y0 + 1), .06); bar(q(a, y0 + .5), q(b, y0 + .5), .03); if (k % 2) bar(q(a, y0), q(a, y0 + 1), .04); } }
  { const t = THINGS.find((q) => q.kind === 'storm'); stand(t.r, t.deg, () => { plain(BLACK); lathe(0, 0, [[1.9, 0], [1.9, .3], [1.2, .4], [.5, .42], [0, .42]], 24); rail(1.8, .2, 16); plain(STEEL); lathe(0, 0, [[0, 6.5], [1.3, 6.6], [1.5, 7.2], [.5, 7.6], [.5, 10.5]], 18); }); }
  { const t = THINGS.find((q) => q.kind === 'sparks'); stand(t.r, t.deg, () => { plain(BLACK); lathe(0, 0, [[2.7, 0], [2.7, .2], [0, .2]], 24); rail(2.55, .2); plain(hex(0xb8643a)); for (const s of [-1.1, 1.1]) { lathe(s, 0, [[.34, .2], [.34, 3.3]], 12); } plain(hex(0x6d3a22)); for (const s of [-1.1, 1.1]) for (let k = 0; k < 12; k++) lathe(s, 0, [[.345, .4 + k * .24], [.38, .45 + k * .24], [.345, .5 + k * .24]], 10); plain(STEEL); for (const s of [-1.1, 1.1]) lathe(s, 0, [[0, 3.3], [.55, 3.42], [.66, 3.65], [.55, 3.88], [0, 4]], 14); }); }
  { const [u, v] = ORRERY.at; plain(BRASS); bar([u, ORRERY.y, v], [u, 13, v], .1); }
  yield;

  // --- the fair of 1915 ---
  room = 'fair';
  stand(MODEL.r, MODEL.deg, () => {
    const { hx, hz, top } = MODEL; plain(DEEP); box(0, top / 2 - .03, 0, hx, top / 2 - .03, hz, 'yY', { cell: 3 }); plain(GOLD); for (const s of [-1, 1]) { box(0, top + .02, s * (hz - .06), hx, .08, .06); box(s * (hx - .06), top + .02, 0, .06, .08, hz); }
    plain(hex(0x7c9a62)); flat(-hx + .1, -hz + .1, hx - .1, hz - .1, top - .02, 1, { cell: 1.5 }); plain(hex(0x3f7f9a)); flat(-hx + .1, hz - 1.5, hx - .1, hz - .1, top - .005, 1, { cell: 2 }); plain(hex(0xd9c9a0)); flat(-hx + .3, -2.1, hx - .3, -1.75, top - .004, 1); flat(-hx + .3, 1.9, hx - .3, 2.4, top - .004, 1);
    const pale = [0xe8d3a4, 0xdcc08c, 0xe6c79a], dome = (x, z, r, y, tone) => { plain(tone); lathe(x, z, [[r, y], [r * .95, y + r * .4], [r * .7, y + r * .78], [r * .34, y + r * .98], [0, y + r * 1.02]], 10); };
    for (let k = 0; k < 8; k++) { const x = -6.9 + (k % 4) * 3.1 + (k % 4 > 1 ? 2.6 : 0), z = k < 4 ? -.9 : .95; plain(hex(pale[k % 3])); box(x, top + .27, z, 1.25, .27, .72, 'y'); plain(hex(0xb9563f)); box(x, top + .57, z, 1.1, .04, .58, 'y'); dome(x, z, .42, top + .6, hex(k % 2 ? 0x4f8a78 : 0xc98a3a)); plain(hex(0xb79c6a)); for (let j = -5; j <= 5; j++) box(x + j * .22, top + .24, z + (k < 4 ? -.74 : .74), .03, .22, .03, 'y'); }
    // the tower of jewels
    for (let k = 0; k < 7; k++) { const s = .95 - k * .125; plain(hex(k % 2 ? 0xe8d3a4 : 0xd8b678)); box(0, top + .25 + k * .5, 0, s, .25, s, 'y'); for (let j = 0; j < 8; j++) { const a = (j / 8) * 6.2832 + .39; glow(hex([0xffd27a, 0xff6a5a, 0x7fd8ff, 0x9affb0][(j + k) % 4]), [.95, 1.15]); box(Math.max(-s, Math.min(s, 1.5 * s * Math.cos(a))), top + .42 + k * .5, Math.max(-s, Math.min(s, 1.5 * s * Math.sin(a))), .05, .05, .05); } }
    dome(0, 0, .22, top + 3.75, GOLD); plain(GOLD); bar([0, top + 3.9, 0], [0, top + 4.3, 0], .03);
    // the rotunda with its lagoon, at the end of the ground
    plain(hex(0x3f7f9a)); disc(7.2, -.2, 1.2, top - .001, 18); plain(hex(0xc9956a)); for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832; lathe(7.2 + .5 * Math.cos(a), -.2 + .5 * Math.sin(a), [[.07, top], [.07, top + .62]], 5); } lathe(7.2, -.2, [[.62, top + .6], [.62, top + .82], [.5, top + .84]], 16); dome(7.2, -.2, .5, top + .84, hex(0xc77a4a));
    plain(hex(0x3f6b3a)); for (let k = 0; k < 60; k++) { const x = -8.5 + ((k * .618) % 1) * 17, z = k % 2 ? -3.1 + (k % 5) * .13 : 2.1; if (Math.abs(x) < 1.2) continue; lathe(x, z, [[.02, top], [.13, top + .1], [.1, top + .26], [0, top + .4]], 5); }
    plain(hex(0xf4efe2)); for (let k = 0; k < 7; k++) { const x = -7.4 + k * 2.3; box(x, top + .05, hz - .8, .28, .05, .08); bar([x, top + .08, hz - .8], [x, top + .5, hz - .8], .015); }
    plain(hex(0xd0503a)); box(-8.2, top + .12, -3.2, .3, .12, .3); // (the foot of the arm that lifts a little house: life.js)
  });
  yield;
  stand(150, -39.2, () => { plain(RED); box(0, .75, 0, 1, .35, .55); plain(GOLD); for (const x of [-.95, .95]) for (const z of [-.5, .5]) bar([x, 1.1, z], [x, 1.95, z], .05); plain(CREAM); for (let k = 0; k < 6; k++) { plain(k % 2 ? CREAM : RED); box(-.92 + k * .368, 2.06, 0, .184, .1, .65); } plain(hex(0xfff0b8)); for (let k = 0; k < 60; k++) box(-.8 + ((k * .618) % 1) * 1.6, 1.14 + ((k * .37) % 1) * .2, -.42 + ((k * .77) % 1) * .84, .05, .045, .05, 'y'); plain(DARK); for (const x of [-.6, .6]) for (const z of [-.6, .6]) wheelOf(x, .42, z, .4); });
  function wheelOf(x, y, z, r) { let last = null; for (let k = 0; k <= 12; k++) { const a = (k / 12) * 6.2832, q = [x + r * Math.cos(a), y + r * Math.sin(a), z]; if (last) bar(last, q, .05); if (k < 6) bar([x, y, z], q, .025); last = q; } }
  stand(120.6, -39.4, () => { for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832 + .39, b = a + .7854, q = (t, r, y) => [r * Math.cos(t), y, r * Math.sin(t)], m = [Math.cos((a + b) / 2), 0, Math.sin((a + b) / 2)]; plain(k % 2 ? CREAM : hex(0x35566b)); quad(q(a, 1.2, 0), q(b, 1.2, 0), q(b, 1.2, 1.1), q(a, 1.2, 1.1), m); plain(k % 2 ? RED : CREAM); quad(q(a, 1.5, 2.3), q(b, 1.5, 2.3), [0, 3, 0], [0, 3, 0], [m[0] * .5, .8, m[2] * .5]); quad(q(a, 1.5, 2.3), q(b, 1.5, 2.3), [0, 2.3, 0], [0, 2.3, 0], [0, -1, 0]); plain(GOLD); bar(q(a, 1.2, 0), q(a, 1.2, 2.3), .07); } plain(DEEP); disc(0, 0, 1.2, 1.1, 8); glow(); lathe(0, 0, [[0, 1.95], [.14, 2.1], [0, 2.28]], 7); });
  const bench = (r, d) => stand(r, d, () => { plain(OAK); box(0, .45, 0, 1.4, .05, .3); plain(DARK); for (const s of [-1.1, 1.1]) box(s, .2, 0, .05, .2, .26); });
  for (const t of THINGS.filter((q) => q.kind === 'bench')) { room = t.deg < 0 ? 'fair' : 'paintings'; bench(t.r, t.deg); }
  // the plane: two wings, struts, a seat of basket work; its propeller turns in life.js
  room = 'fair';
  place({ at: PLANE.at, turn: .6, floor: PLANE.y }, () => {
    const cloth = hex(0xead9ae); for (const y of [0, 1.5]) { plain(cloth); box(0, y, 0, 5, .05, .72, '', { cell: 1.6 }); plain(OAK); for (const z of [-.7, .7]) bar([-5, y, z], [5, y, z], .07); }
    plain(OAK); for (const x of [-4.4, -2.6, -.8, .8, 2.6, 4.4]) for (const z of [-.6, .6]) bar([x, 0, z], [x, 1.5, z], .05); plain(DARK); for (const x of [-4.4, -2.6, .8, 2.6]) { bar([x, 0, -.6], [x + 1.8, 1.5, -.6], .018); bar([x + 1.8, 0, -.6], [x, 1.5, -.6], .018); }
    plain(OAK); for (const x of [-.55, .55]) { bar([x, 0, .5], [x * .3, .55, 4.6], .06); bar([x, 1.5, .5], [x * .3, .75, 4.6], .06); for (const z of [1.6, 2.8, 3.8]) bar([x * (1 - z * .15), .13 * z, z], [x * (1 - z * .15), 1.5 - .17 * z, z], .04); } plain(cloth); box(0, .66, 4.7, 1.5, .03, .45); box(0, 1.05, 4.75, .03, .5, .4);
    plain(hex(0x9c7a44)); box(0, .3, -.1, .32, .28, .32); plain(DARK); box(0, .7, -.05, .22, .16, .4); for (const x of [-.7, .7]) wheelOf(x, -.75, 0, .32); bar([-.7, -.75, 0], [.7, -.75, 0], .04); for (const x of [-.7, .7]) bar([x, -.75, 0], [x * .6, 0, 0], .04);
    for (const x of [-3, 3]) bar([x, 1.55, 0], [x, 13 - PLANE.y, 0], .02);
  });
  // strings of flags from arch to arch
  for (const r of [120, 151.5]) for (let k = 0; k < 40; k++) { const d0 = -57 + k * .5, sag = (t) => 7.2 - Math.sin(((t + 57) / 5) * Math.PI) ** 2 * .7, q = (t) => p3(r, t, sag(t)); plain(DARK); bar(q(d0), q(d0 + .5), .02); const a = q(d0 + .08), b = q(d0 + .42), m = q(d0 + .25); plain(hex([0xd8483a, 0xf0c040, 0x3f7f9a, 0xf4efe2][k % 4])); for (const s of [1, -1]) pen.tri(a, b, [m[0], m[1] - .55, m[2]], [turned(s, d0)[0], 0, turned(s, d0)[1]]); }
  yield;

  // --- the paintings ---
  room = 'paintings';
  for (const [r, list] of [[126, [4, 5, 6, 7]], [145.4, [9, 6, 8, 0]]]) stand(r, 13.5, () => {
    plain(CREAM); box(0, 1.9, 0, 5.6, 1.9, .18, '', { cell: 1.8 }); plain(DEEP); box(0, .1, 0, 5.62, .1, .2);
    for (const [k, i] of list.entries()) { const s = k < 2 ? -1 : 1, x = k % 2 ? 2.6 : -2.6; plain(GOLD); box(x, 2.1, s * .2, 1.85, 1.42, .05); use('art'); quad([x + s * 1.7, 1.8 + .3 - 1.27, s * .26], [x - s * 1.7, .83, s * .26], [x - s * 1.7, 3.37, s * .26], [x + s * 1.7, 3.37, s * .26], [0, 0, s], { cell: 1.8, uv: ((q) => (s > 0 ? [q[2], q[1], q[0], q[3]] : [q[2], q[1], q[0], q[3]]))(cell(i)) }); }
  });
  { const [u, v] = on(AXIS, 13.5); plain(STONE); lathe(u, v, [[.8, FLOOR], [.8, FLOOR + .16], [.62, FLOOR + .24], [.56, FLOOR + 1], [.66, FLOOR + 1.1], [.5, FLOOR + 1.12]], 18); plain(hex(0xefe8da)); lathe(u, v, [[.42, FLOOR + 1.12], [.34, FLOOR + 1.5], [.16, FLOOR + 1.8], [.22, FLOOR + 2], [.15, FLOOR + 2.18], [.08, FLOOR + 2.22]], 14); lathe(u, v, [[.05, FLOOR + 2.2], [.15, FLOOR + 2.3], [.17, FLOOR + 2.42], [.1, FLOOR + 2.56], [0, FLOOR + 2.6]], 12); for (const s of [-1, 1]) { bar([u + s * .2, FLOOR + 2, v], [u + s * .5, FLOOR + 2.3, v - .1], .1); bar([u + s * .5, FLOOR + 2.3, v - .1], [u + s * .28, FLOOR + 2.75, v - .05], .08); } }
  yield;

  // --- the theater ---
  room = 'theater';
  for (const [k, d] of ROWS.entries()) {
    for (const b of BLOCKS) { const n = seatsIn(b), first = (b[0] + b[1] - n * SEAT) / 2; for (let j = 0; j < n; j++) stand(first + (j + .5) * SEAT, d, () => { // (x along the curve, to the stage)
      plain(k % 2 ? RED : hex(0x8c1f2b)); const h = SEAT / 2 - .025; quad([-.16, .92, -h], [-.16, .92, h], [-.06, .42, h], [-.06, .42, -h], [1, .2, 0]); quad([-.06, .46, -h], [-.06, .46, h], [.27, .46, h], [.27, .46, -h], [0, 1, 0]); quad([.27, .46, -h], [.27, .46, h], [.27, .2, h], [.27, .2, -h], [1, 0, 0]);
      plain(hex(0x7d3a2c)); { const e = SEAT / 2; quad([-.2, .95, -e], [-.2, .95, e], [-.16, .1, e], [-.16, .1, -e], [-1, 0, 0]); quad([-.17, .9, -e], [-.17, .9, e], [-.15, .1, e], [-.15, .1, -e], [1, 0, 0]); } quad([-.2, .95, -h], [-.2, .95, h], [-.16, .92, h], [-.16, .92, -h], [0, 1, 0]); });
      for (const r of [b[0] + .02, b[1] - .02]) stand(r, d, () => { plain(DEEP); box(.03, .33, 0, .24, .33, .03); }); }
    if (k % 2) yield;
  }
  { // the front of the stage, its steps, the curtain
    const d0 = APRON, half = 9, w = wallOf(on(AXIS - half, d0), on(AXIS + half, d0), [-Math.cos(d0 * RAD), Math.sin(d0 * RAD)]); plain(DEEP); w.piece(0, w.l, FLOOR, STAGE); plain(GOLD); w.block(w.l / 2, w.l / 2, STAGE - .12, STAGE, .05); glow(); for (let k = 0; k < 14; k++) w.block(1 + k * 1.23, .1, STAGE, STAGE + .1, .02, -.14);
    use('wood', OAK); quad(p3(AXIS - half, d0, STAGE), p3(AXIS + half, d0, STAGE), p3(AXIS + half, 36.13, STAGE), p3(AXIS - half, 36.13, STAGE), [0, 1, 0], { cell: 1.6, size: 2 });
    plain(DEEP); for (const s of [-1, 1]) { const n = turned(s, 35.5); quad(p3(AXIS + s * half, d0, FLOOR), p3(AXIS + s * half, 36, FLOOR), p3(AXIS + s * half, 36, STAGE), p3(AXIS + s * half, d0, STAGE), [n[0], 0, n[1]]); }
    for (const { r, half: h } of STAIRS) { const N = 6; for (let k = 0; k < N; k++) { const a = 33.6 + ((APRON - 33.6) * k) / N, b = 33.6 + ((APRON - 33.6) * (k + 1)) / N, y = FLOOR + ((STAGE - FLOOR) * (k + 1)) / N - .04, y0 = FLOOR + ((STAGE - FLOOR) * k) / N - .04, m = [-Math.cos(a * RAD), 0, Math.sin(a * RAD)]; use('wood', OAK); quad(p3(r - h, a, y), p3(r + h, a, y), p3(r + h, b, y), p3(r - h, b, y), [0, 1, 0], { size: 2 }); plain(DEEP); quad(p3(r - h, a, k ? y0 : FLOOR), p3(r + h, a, k ? y0 : FLOOR), p3(r + h, a, y), p3(r - h, a, y), m); for (const s of [-1, 1]) { const n = turned(s, a); quad(p3(r + s * h, a, FLOOR), p3(r + s * h, b, FLOOR), p3(r + s * h, b, y), p3(r + s * h, a, y), [n[0], 0, n[1]]); } } }
    const fold = (s, i) => .16 * Math.sin(i * 1.9) * s, hang = (r0, r1, d, y0, y1, n, tint, side = -1) => { let last = null; for (let i = 0; i <= n; i++) { const r = r0 + ((r1 - r0) * i) / n, q = [r, d + fold(1, i) / AXIS / RAD]; if (last) { const lit = i % 2 ? 1 : .72; plain(tint.map((c) => c * lit)); for (const s of [side, -side]) quad(p3(last[0], last[1], y0), p3(q[0], q[1], y0), p3(q[0], q[1], y1), p3(last[0], last[1], y1), [Math.cos(d * RAD) * s, 0, -Math.sin(d * RAD) * s], { cell: 3 }); } last = q; } };
    room = 'stage'; hang(126.2, 130, 36.5, STAGE + .02, 9.6, 16, RED); hang(141.4, 145.2, 36.5, STAGE + .02, 9.6, 16, RED); hang(126, 145.4, 36.42, 7.8, 9.8, 60, hex(0xb02c38)); hang(125, 128.6, 40.4, STAGE + .02, 11, 14, hex(0x2c3d63)); hang(142.8, 146.4, 40.4, STAGE + .02, 11, 14, hex(0x2c3d63));
    yield;
    stand(131, 39.6, () => { plain(BLACK); box(0, .86, 0, .95, .12, .5); box(.1, .86, .55, .7, .12, .3); for (const [x, z] of [[-.8, -.35], [.8, -.35], [0, .7]]) lathe(x, z, [[.04, 0], [.07, .74]], 6); quad([-.95, 1, .5], [.95, 1, .5], [.95, 1.75, .8], [-.95, 1.75, .8], [0, .4, -1]); quad([-.95, 1, .5], [.95, 1, .5], [.95, 1.75, .8], [-.95, 1.75, .8], [0, -.4, 1]); plain(CREAM); box(0, .92, -.56, .8, .03, .1); plain(BLACK); for (let k = 0; k < 14; k++) if (k % 7 !== 2 && k % 7 !== 6) box(-.72 + k * .11, .96, -.52, .02, .015, .06); }, { floor: STAGE });
    plain(STEEL); for (const d of [37.6, 41]) { bar(p3(WINGS[0], d, 11.4), p3(WINGS[1], d, 11.4), .12); for (let k = 0; k < 7; k++) { const [u, v] = on(126 + k * 3.2, d); plain(BLACK); lathe(u, v, [[.2, 10.7], [.14, 11.3], [0, 11.35]], 7); glow(hex([0xffe2ac, 0xffa0a0, 0xa0c8ff][k % 3]), [1.1, 1.1]); disc(u, v, .19, 10.71, 7, -1); plain(STEEL); } }
  }
  yield;
  return { parts: yield* pen.packed() };
}
/** The way of the balls in the red tower: `t` from the top (0) to the bottom (1); `side`: a rail beside the middle. Meters from its foot. */
export function track(t, side = 0) { const a = t * 6.2832 * 6, r = .95 + 1.5 * t ** .8 + side, y = 7.4 - 6.7 * t; return [r * Math.cos(a), y, r * Math.sin(a)]; }
