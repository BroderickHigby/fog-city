// The rooms, their light and their furniture as triangles: pure numbers, so Node can test them. look.js makes the
// surfaces. There is no lamp in the scene: every corner carries its light by day (from the room's own windows) and
// after dark (from its chandeliers), and the material goes from one to the other.
import { outerWalls } from '../interiors/house.mjs';
import { pointInPolygon } from '../../src/sim/world.ts';
import { BAY, CAR, CEILING, DOORS, FLOOR, LIFT, ROOMS, STAIRS, THINGS, TOWER, TOWER_CEILING, U, UP, UP_CEILING, V, WAYS, WELL, WINDOWS } from './plan.mjs';

const hex = (h) => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255].map((c) => c ** 2.2);
const CREAM = hex(0xf3ead6), GOLD = hex(0xc79a4b), DARK = hex(0x4a2c1b), WALNUT = hex(0x7d5233), LINEN = hex(0xf6f1e6), IRON = hex(0x2c2a28), WHITE = [1, 1, 1], LEAF = hex(0x6fa04f), MARBLE = hex(0xe4e0d8);
const PAPER = { hall: hex(0xc9a66b), dining: hex(0x7f9a80), parlor: hex(0xb4595a), gallery: hex(0x8d3f45), landing: hex(0xc9a66b), sitting: hex(0x86a3b8), tower: hex(0xe0cfa6) };
const DRAPE = { hall: hex(0x8c2f2f), dining: hex(0x9c3336), parlor: hex(0x6d2436), gallery: hex(0x54402c), landing: hex(0x8c2f2f), sitting: hex(0x2f4d66), tower: hex(0x8c2f2f) };
const WAINSCOT = .85, FRIEZE = .32;
/** { at: [u, y, v], power } */
export const LAMPS = [
  ...[-17, -8.5, 0, 8.5, 17].map((v) => ({ at: [-7.9, 2.86, v], room: 'dining', arms: 6, drop: CEILING })),
  { at: [6.2, 5.7, 0], room: 'hall', arms: 10, size: 1.7, drop: UP_CEILING }, { at: [5.4, 2.86, 13], room: 'parlor', arms: 8, drop: CEILING },
  ...[-9.2, -17].map((v) => ({ at: [5.4, 2.86, v], room: 'gallery', arms: 6, drop: CEILING })), ...[-5.6, 5.6].map((v) => ({ at: [-6.3, 6.9, v], room: 'sitting', arms: 8, drop: UP_CEILING })),
  ...[-3.2, 3.2].map((v) => ({ at: [0, 19.2, v], room: 'tower', arms: 5, size: .7, drop: TOWER_CEILING })),
];
const TWIN = { landing: 'hall' }; // (one space with it)
const roomOf = (id) => TWIN[id] ?? id;
const inRings = (r, u, v) => r.rings.some((ring) => pointInPolygon(u, v, ring));
const windowsOf = Object.fromEntries(ROOMS.map((r) => [r.id, WINDOWS.filter((w) => w.bottom > r.floor - .1 && w.top < r.ceiling + .2 && inRings(r, w.at[0] - w.out[0] * .2, w.at[1] - w.out[1] * .2))]));
const sunk = { hall: .34, gallery: .34, parlor: .32, dining: .3, sitting: .3, tower: .34 };

function lightAt(room, [u, y, v], [nu, ny, nv]) {
  let sky = 0, lamp = 0;
  for (const w of windowsOf[room]) {
    const du = w.at[0] - u, dy = (w.bottom + w.top) / 2 - y, dv = w.at[1] - v, d2 = du * du + dy * dy + dv * dv + .05, d = Math.sqrt(d2);
    const here = (du * nu + dy * ny + dv * nv) / d * .8 + .2, there = (du * w.out[0] + dv * w.out[1]) / d, area = w.half * 2 * (w.top - w.bottom);
    if (here > 0 && there > 0) sky += (area * here * there) / (Math.PI * d2 + area);
  }
  for (const l of LAMPS) {
    if (l.room !== room) continue;
    const du = l.at[0] - u, dy = l.at[1] - y, dv = l.at[2] - v, d2 = du * du + dy * dy + dv * dv, cos = (du * nu + dy * ny + dv * nv) / Math.sqrt(d2 + .01);
    lamp += ((l.size ?? 1) * (.45 + .55 * cos)) / (1 + d2 * .16);
  }
  const base = sunk[room] + .05 * ny, day = Math.min(.8, sky * 1.35), night = .13 + Math.min(.85, lamp * .62);
  return [base * 1.04 + day * .98 + .1 * Math.min(1, lamp), base * .97 + day * 1 + .08 * Math.min(1, lamp), base * .86 + day * 1.03 + .05 * Math.min(1, lamp), night * 1.08, night * .82, night * .56];
}

/** All at once (the tests). */
export function drawRooms() { const steps = roomsInSteps(); for (;;) { const { value, done } = steps.next(); if (done) return value; } }

/** The same in small steps, so that the game can draw its pictures in between; returns { parts, pictures }. */
export function* roomsInSteps() {
  const parts = {};
  let mat = 'plain', tint = WHITE, room = 'hall', T = null, bright = null;
  const set = (o) => { ({ mat = mat, tint = tint, room = room, bright = null } = o); };
  const part = () => (parts[mat] ??= { position: [], uv: [], day: [], night: [] });
  function corner(p, n, uv) {
    const at = T ? T.point(p) : p, dir = T ? T.turn(n) : n, to = part();
    to.position.push(...at); to.uv.push(...uv);
    if (bright !== null) { to.day.push(...tint.map((c) => c * bright)); to.night.push(...tint.map((c) => c * bright)); return; }
    const l = lightAt(room, at, dir), k = shade(at, dir);
    to.day.push(tint[0] * l[0] * k, tint[1] * l[1] * k, tint[2] * l[2] * k); to.night.push(tint[0] * l[3] * k, tint[1] * l[4] * k, tint[2] * l[5] * k);
  }
  /** The dark at the foot of what stands on a floor. */
  function shade([u, y, v], n) {
    if (n[1] < .9 || T) return 1;
    let k = 1;
    for (const t of THINGS) if (Math.abs(y - t.floor) < .06) { const d = Math.hypot(Math.max(0, Math.abs(u - t.at[0]) - t.hu * .8), Math.max(0, Math.abs(v - t.at[1]) - t.hv * .8)); if (d < 1.2) k = Math.min(k, .62 + .38 * Math.min(1, d / .7)); }
    return k;
  }
  /** Four corners (in order round the face), seen from the side `n` points to; cut in cells for the light. */
  function quad(a, b, c, d, n, { cell = 1e9, uv = null, size = 1 } = {}) {
    const mix = (p, q, t) => p.map((x, i) => x + (q[i] - x) * t), len = (p, q) => Math.hypot(...p.map((x, i) => x - q[i]));
    const nx = Math.max(1, Math.ceil(Math.max(len(a, b), len(d, c)) / cell)), ny = Math.max(1, Math.ceil(Math.max(len(a, d), len(b, c)) / cell));
    const e1 = b.map((x, i) => x - a[i]), e2 = d.map((x, i) => x - a[i]), e3 = c.map((x, i) => x - a[i]);
    const side = (p, q) => (p[1] * q[2] - p[2] * q[1]) * n[0] + (p[2] * q[0] - p[0] * q[2]) * n[1] + (p[0] * q[1] - p[1] * q[0]) * n[2];
    const flip = side(e1, e3) + side(e3, e2) < 0;
    const at = (i, j) => mix(mix(a, b, i / nx), mix(d, c, i / nx), j / ny);
    const map = (p, i, j) => (uv ? [uv[0] + (uv[2] - uv[0]) * (i / nx), uv[1] + (uv[3] - uv[1]) * (j / ny)] : Math.abs(n[1]) > .6 ? [p[0] / size, p[2] / size] : [(Math.abs(n[0]) > .7 ? p[2] : p[0]) / size, p[1] / size]);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([k, m]) => { const p = at(k, m); return [p, map(p, k, m)]; });
      for (const t of flip ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]) for (const k of t) corner(q[k][0], n, q[k][1]);
    }
  }
  const flat = (u0, v0, u1, v1, y, up, o) => quad([u0, y, v0], [u1, y, v0], [u1, y, v1], [u0, y, v1], [0, up, 0], o);
  /** A box from its middle and half sizes; `skip` names faces nobody sees (x X y Y z Z). */
  function box(u, y, v, a, h, b, skip = '', o) {
    const p = (i, j, k) => [u + i * a, y + j * h, v + k * b];
    if (!skip.includes('X')) quad(p(1, -1, -1), p(1, -1, 1), p(1, 1, 1), p(1, 1, -1), [1, 0, 0], o);
    if (!skip.includes('x')) quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), [-1, 0, 0], o);
    if (!skip.includes('Y')) quad(p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), [0, 1, 0], o);
    if (!skip.includes('y')) quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), [0, -1, 0], o);
    if (!skip.includes('Z')) quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), [0, 0, 1], o);
    if (!skip.includes('z')) quad(p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), [0, 0, -1], o);
  }
  /** Turned on a lathe: [[radius, height], ...] from the bottom up. */
  function lathe(u, v, profile, n = 10, pleat = 0) {
    for (let k = 1; k < profile.length; k++) for (let i = 0; i < n; i++) {
      const [r0, y0] = profile[k - 1], [r1, y1] = profile[k], a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, m = (a + b) / 2, l = Math.hypot(r1 - r0, y1 - y0) || 1;
      const fold = (j) => 1 + (j % 2 ? pleat : -pleat), p = (r, t, y, j) => [u + r * fold(j) * Math.cos(t), y, v + r * fold(j) * Math.sin(t)], nr = (y1 - y0) / l, ny = (r0 - r1) / l, N = [Math.cos(m) * nr, ny, Math.sin(m) * nr];
      if (r0 < 1e-4) tri(p(r1, a, y1, i), p(r1, b, y1, i + 1), p(0, a, y0, 0), N); else if (r1 < 1e-4) tri(p(r0, a, y0, i), p(r0, b, y0, i + 1), p(0, a, y1, 0), N);
      else quad(p(r0, a, y0, i), p(r0, b, y0, i + 1), p(r1, b, y1, i + 1), p(r1, a, y1, i), N);
    }
  }
  function tri(a, b, c, n) {
    const e = b.map((x, i) => x - a[i]), f = c.map((x, i) => x - a[i]), s = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (const p of s < 0 ? [a, c, b] : [a, b, c]) corner(p, n, [p[0], p[2]]);
  }
  /** A square bar from a to b. */
  function bar(a, b, w, h = w) {
    const d = b.map((x, i) => x - a[i]), l = Math.hypot(...d), e = d.map((x) => x / l), s = Math.abs(e[1]) > .95 ? [1, 0, 0] : [-e[2], 0, e[0]].map((x) => x / Math.hypot(e[0], e[2]));
    const t = [e[1] * s[2] - e[2] * s[1], e[2] * s[0] - e[0] * s[2], e[0] * s[1] - e[1] * s[0]], p = (o, i, j) => o.map((x, k) => x + (s[k] * i * w) / 2 + (t[k] * j * h) / 2);
    for (const [i, j, k, m, n] of [[1, -1, 1, 1, s], [-1, -1, -1, 1, s.map((x) => -x)], [-1, 1, 1, 1, t], [-1, -1, 1, -1, t.map((x) => -x)]]) quad(p(a, i, j), p(a, k, m), p(b, k, m), p(b, i, j), n);
  }
  const place = ({ at: [u, v], turn, floor }, draw) => {
    const c = Math.cos(turn), s = Math.sin(turn);
    T = { point: ([x, y, z]) => [u + x * c - z * s, floor + y, v + x * s + z * c], turn: ([x, y, z]) => [x * c - z * s, y, x * s + z * c] };
    draw(); T = null;
  };

  // --- walls, with the windows of the outside in them ---
  function wall(r, a, b, y0, y1, low = y0) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    let n = [-e[1], e[0]];
    if (!inRings(r, (a[0] + b[0]) / 2 + n[0] * .1, (a[1] + b[1]) / 2 + n[1] * .1)) n = [e[1], -e[0]];
    const id = roomOf(r.id), N = [n[0], 0, n[1]], at = (s, y, out = 0) => [a[0] + e[0] * s - n[0] * out, y, a[1] + e[1] * s - n[1] * out], corners = r.rings.length > 1 && Math.abs(e[0] * e[1]) > .1;
    const turret = corners || (l < 2.1 && Math.abs(a[0]) > 8 && Math.abs(a[1]) > 17), deep = turret ? .11 : .2, rail = low + WAINSCOT, frieze = y1 - FRIEZE;
    /** The wall itself from s0 to s1, ya to yb: panels, paper, frieze. */
    const fill = (s0, s1, ya, yb) => {
      if (s1 - s0 < .003) return;
      for (const [from, to, m, t, size] of [[-9, rail, 'wood', WALNUT, 1.1], [rail, frieze, 'paper', PAPER[r.id], .9], [frieze, 99, 'plain', CREAM, 1]]) {
        const lo = Math.max(ya, from), hi = Math.min(yb, to);
        if (hi - lo > .003) { set({ mat: m, tint: t, room: id }); quad(at(s0, lo), at(s1, lo), at(s1, hi), at(s0, hi), N, { cell: .9, size }); }
      }
    };
    const mine = WINDOWS.filter((w) => Math.abs(w.out[0] * n[0] + w.out[1] * n[1] + 1) < .02 && Math.abs((w.at[0] - a[0]) * n[0] + (w.at[1] - a[1]) * n[1]) < .06 && w.bottom > y0 - .1 && w.top < y1 + .01)
      .map((w) => ({ ...w, s: (w.at[0] - a[0]) * e[0] + (w.at[1] - a[1]) * e[1] })).filter((w) => w.s - w.half > -.01 && w.s + w.half < l + .01).sort((p, q) => p.s - q.s);
    let done = 0;
    for (const w of mine) {
      const s0 = w.s - w.half, s1 = w.s + w.half, spring = w.top - w.half;
      fill(done, s0, y0, y1); fill(s0, s1, y0, w.bottom); fill(s0, s1, w.top, y1); done = s1;
      const arc = Array.from({ length: 9 }, (_, k) => { const t = Math.PI * (1 - k / 8); return [w.s + w.half * Math.cos(t), spring + w.half * Math.sin(t)]; });
      set({ mat: 'paper', tint: PAPER[r.id], room: id });
      for (let k = 1; k < 9; k++) quad(at(...arc[k - 1]), at(...arc[k]), at(arc[k][0], w.top), at(arc[k - 1][0], w.top), N, { size: .9 });
      // the reveal, the sill, the bars and the pane
      set({ mat: 'plain', tint: CREAM, room: id });
      const edge = [[s0, w.bottom], ...arc, [s1, w.bottom]];
      edge.forEach(([s, y], k) => { const [q, z] = edge[(k + 1) % edge.length], dx = w.s - (s + q) / 2, dy = (w.bottom + w.top) / 2 - (y + z) / 2, d = Math.hypot(dx, dy); quad(at(s, y), at(q, z), at(q, z, deep), at(s, y, deep), [(e[0] * dx) / d, dy / d, (e[1] * dx) / d]); });
      const strip = (s, y, hs, hy) => { quad(at(s - hs, y - hy, deep - .03), at(s + hs, y - hy, deep - .03), at(s + hs, y + hy, deep - .03), at(s - hs, y + hy, deep - .03), N); };
      strip(w.s, (w.bottom + w.top) / 2, .022, (w.top - w.bottom) / 2); strip(w.s, spring, w.half, .022); strip(w.s, (w.bottom + spring) / 2, w.half, .022);
      // a casing round the opening
      const band = [[s0, w.bottom], ...arc, [s1, w.bottom]].map(([s, y], k) => { const c = Math.max(0, Math.min(8, k - 1)), t = Math.PI * (1 - c / 8); return [[s, y], [s + .085 * Math.cos(t), y + .085 * Math.sin(t)]]; });
      for (let k = 1; k < band.length; k++) quad(at(...band[k - 1][0], -.02), at(...band[k][0], -.02), at(...band[k][1], -.02), at(...band[k - 1][1], -.02), N);
      quad(at(s0 - .12, w.bottom, -.1), at(s1 + .12, w.bottom, -.1), at(s1 + .12, w.bottom, 0), at(s0 - .12, w.bottom, 0), [0, 1, 0]);
      quad(at(s0 - .12, w.bottom, -.1), at(s1 + .12, w.bottom, -.1), at(s1 + .12, w.bottom - .06, -.1), at(s0 - .12, w.bottom - .06, -.1), N);
      set({ mat: 'glass', tint: WHITE, room: id });
      quad(at(s0, w.bottom, deep), at(s1, w.bottom, deep), at(s1, w.top, deep), at(s0, w.top, deep), N, { uv: [0, 0, 1, 1] });
      // drapes, tied back, on a brass rod
      if (r.id === 'tower' || turret) continue;
      const head = Math.min(y1 - .12, w.top + .16), foot = low + .06;
      for (const side of [-1, 1]) {
        set({ mat: 'plain', tint: DRAPE[r.id], room: id });
        const wide = (y) => (y > foot + (head - foot) * .42 ? .16 + .34 * ((y - foot - (head - foot) * .42) / ((head - foot) * .58)) ** 1.6 : .16 + .08 * (1 - (y - foot) / ((head - foot) * .42)));
        const rows = [0, .25, .42, .55, .7, .85, 1].map((t) => foot + (head - foot) * t), folds = 5;
        for (let j = 1; j < rows.length; j++) for (let k = 0; k < folds; k++) {
          const p = (i, y) => at(w.s + side * (w.half + .16 - (wide(y) * i) / folds), y, i % 2 ? -.14 : -.07), slant = side * (k % 2 ? .5 : -.5), m = Math.hypot(1, slant);
          quad(p(k, rows[j - 1]), p(k + 1, rows[j - 1]), p(k + 1, rows[j]), p(k, rows[j]), [(n[0] + e[0] * slant) / m, 0, (n[1] + e[1] * slant) / m]);
        }
        set({ mat: 'plain', tint: GOLD, room: id });
        const y = foot + (head - foot) * .42; quad(at(w.s + side * (w.half + .18), y - .03, -.16), at(w.s + side * (w.half - .02), y - .03, -.16), at(w.s + side * (w.half - .02), y + .03, -.16), at(w.s + side * (w.half + .18), y + .03, -.16), N);
      }
      set({ mat: 'plain', tint: GOLD, room: id });
      quad(at(s0 - .26, head - .03, -.15), at(s1 + .26, head - .03, -.15), at(s1 + .26, head + .03, -.15), at(s0 - .26, head + .03, -.15), N);
    }
    fill(done, l, y0, y1);
    // base, chair rail and crown
    const run = (ya, za, yb, zb, t, m = 'plain') => { set({ mat: m, tint: t, room: id }); const d = Math.hypot(yb - ya, zb - za), up = (zb - za) / d, out = Math.abs(yb - ya) / d; quad(at(0, ya, -za), at(l, ya, -za), at(l, yb, -zb), at(0, yb, -zb), [n[0] * out, -up, n[1] * out], { cell: 1.6 }); };
    if (y0 === low) { run(low, .03, low + .16, .03, DARK); run(low + .16, .03, low + .17, 0, DARK); }
    if (!mine.length) { run(rail - .05, .03, rail + .02, .03, WALNUT); run(rail + .02, .03, rail + .03, 0, WALNUT); run(rail - .06, 0, rail - .05, .03, WALNUT); }
    run(frieze - .03, .02, frieze + .02, .02, GOLD);
    if (y1 !== CEILING || id !== 'hall') { run(y1 - .16, .02, y1, .17, CREAM); }
    // the panels of the wainscot, as dark lines
    set({ mat: 'plain', tint: DARK, room: id });
    const count = Math.round(l / .8);
    if (y0 === low) for (let k = 0; k < count; k++) { const s0 = (l * (k + .12)) / count, s1 = (l * (k + .88)) / count, mid = (s0 + s1) / 2; if (mine.some((w) => mid > w.s - w.half - .3 && mid < w.s + w.half + .3)) continue; for (const [p, q, z, t] of [[s0, s1, low + .24, low + .255], [s0, s1, rail - .13, rail - .115], [s0, s0 + .015, low + .255, rail - .13], [s1 - .015, s1, low + .255, rail - .13]]) quad(at(p, z, -.004), at(q, z, -.004), at(q, t, -.004), at(p, t, -.004), N); }
  }

  const levels = [
    { rooms: ROOMS.filter((r) => r.floor === FLOOR), ways: WAYS.filter((w) => w.floor === FLOOR), doors: DOORS },
    { rooms: [...ROOMS.filter((r) => r.floor === UP), { ...ROOMS[0], floor: UP, from: CEILING, rings: WELL }], ways: WAYS.filter((w) => w.floor === UP), doors: [] },
    { rooms: ROOMS.filter((r) => r.floor === TOWER), ways: [], doors: [] },
  ];
  for (const { rooms, ways, doors } of levels) {
    const rings = {};
    for (const r of rooms) r.rings.forEach((ring, i) => { rings[r.id + '-' + i] = ring; });
    for (const w of ways) rings[w.id] = w.ring;
    for (const [au, av, bu, bv] of outerWalls(rings, doors)) {
      const l = Math.hypot(bu - au, bv - av), m = [(au + bu) / 2, (av + bv) / 2], k = [(-(bv - av) / l) * .1, ((bu - au) / l) * .1];
      const r = rooms.find((q) => inRings(q, m[0] + k[0], m[1] + k[1]) || inRings(q, m[0] - k[0], m[1] - k[1]));
      const way = ways.some((w) => (w.along === 'v' ? m[0] > w.faces[0] + .01 && m[0] < w.faces[1] - .01 : m[1] > w.faces[0] + .01 && m[1] < w.faces[1] - .01));
      if (!r || way || l < .01) continue;
      if (r.id === 'landing' || r.from) wall(r, [au, av], [bu, bv], r.from ?? CEILING, r.ceiling, UP); else wall(r, [au, av], [bu, bv], r.floor, r.floor === FLOOR ? CEILING : r.ceiling);
      yield;
    }
    // the ways between two rooms, cased in walnut
    for (const w of ways) {
      const top = w.floor + w.height, [f0, f1] = w.faces, at = (s, y, f) => (w.along === 'v' ? [f, y, s] : [s, y, f]), N = (x, y, z) => (w.along === 'v' ? [z, y, x] : [x, y, z]);
      for (const [f, o] of [[f0, -1], [f1, 1]]) {
        const mid = (w.from + w.to) / 2, spot = at(mid, 0, f + o * .1), r = ROOMS.find((q) => q.floor === w.floor && inRings(q, spot[0], spot[2])), id = roomOf(r.id), ceiling = r.floor === FLOOR ? CEILING : r.ceiling;
        set({ mat: 'paper', tint: PAPER[r.id], room: id }); quad(at(w.from, top, f), at(w.to, top, f), at(w.to, ceiling, f), at(w.from, ceiling, f), N(0, 0, o), { cell: .9, size: .9 });
        set({ mat: 'plain', tint: CREAM, room: id }); quad(at(w.from, ceiling - FRIEZE, f + o * .004), at(w.to, ceiling - FRIEZE, f + o * .004), at(w.to, ceiling, f + o * .004), at(w.from, ceiling, f + o * .004), N(0, 0, o));
        set({ mat: 'wood', tint: WALNUT, room: id });
        const face = (s0, s1, y0, y1) => { const g = f + o * .035; quad(at(s0, y0, g), at(s1, y0, g), at(s1, y1, g), at(s0, y1, g), N(0, 0, o)); quad(at(s0, y0, g), at(s0, y1, g), at(s0, y1, f), at(s0, y0, f), N(-1, 0, 0)); quad(at(s1, y0, g), at(s1, y1, g), at(s1, y1, f), at(s1, y0, f), N(1, 0, 0)); quad(at(s0, y1, g), at(s1, y1, g), at(s1, y1, f), at(s0, y1, f), [0, 1, 0]); };
        face(w.from - .16, w.from, w.floor, top + .16); face(w.to, w.to + .16, w.floor, top + .16); face(w.from, w.to, top, top + .16); face(w.from - .22, w.to + .22, top + .16, top + .22);
      }
      set({ mat: 'wood', tint: WALNUT, room: 'hall' });
      quad(at(w.from, w.floor, f0), at(w.from, w.floor, f1), at(w.from, top, f1), at(w.from, top, f0), N(1, 0, 0)); quad(at(w.to, w.floor, f0), at(w.to, w.floor, f1), at(w.to, top, f1), at(w.to, top, f0), N(-1, 0, 0)); quad(at(w.from, top, f0), at(w.to, top, f0), at(w.to, top, f1), at(w.from, top, f1), [0, -1, 0]);
      set({ mat: 'floor', tint: WHITE }); const [p, q] = [at(w.from, 0, f0), at(w.to, 0, f1)]; flat(p[0], p[2], q[0], q[2], w.floor, 1, { size: 1.6 });
      yield;
    }
  }
  // over each street or ocean door, and its jambs
  for (const d of DOORS) {
    const o = d.out[0], u = d.at[0], id = o > 0 ? 'hall' : 'dining', top = FLOOR + d.height;
    set({ mat: 'paper', tint: PAPER[id], room: id }); quad([u, top, -d.half], [u, top, d.half], [u, CEILING, d.half], [u, CEILING, -d.half], [-o, 0, 0], { cell: .8, size: .9 });
    set({ mat: 'wood', tint: WALNUT, room: id });
    for (const s of [-1, 1]) quad([u, FLOOR, s * d.half], [u + o * .2, FLOOR, s * d.half], [u + o * .2, top, s * d.half], [u, top, s * d.half], [0, 0, -s]);
    quad([u, top, -d.half], [u + o * .2, top, -d.half], [u + o * .2, top, d.half], [u, top, d.half], [0, -1, 0]);
    set({ mat: 'plain', tint: hex(0x8d7a5c), room: id }); flat(Math.min(u, u + o * .2), -d.half, Math.max(u, u + o * .2), d.half, FLOOR, 1); quad([u + o * .2, 0, -d.half], [u + o * .2, 0, d.half], [u + o * .2, FLOOR, d.half], [u + o * .2, FLOOR, -d.half], [o, 0, 0]);
    set({ mat: 'plain', tint: GOLD, room: id }); for (const s of [-1, 1]) box(u - o * .03, top / 2 + .1, s * (d.half + .07), .03, top / 2 - .1, .07); box(u - o * .03, top + .07, 0, .03, .07, d.half + .14);
  }

  // --- floors and ceilings ---
  const ground = (id, ...r) => { set({ mat: 'floor', tint: WHITE, room: id }); flat(...r, 1, { cell: .75, size: 1.6 }); }, over = (id, u0, v0, u1, v1, y) => { set({ mat: 'plain', tint: CREAM, room: id }); flat(u0, v0, u1, v1, y, -1, { cell: 1.2 }); };
  ground('hall', -1, -5, U, 5, FLOOR); yield; ground('hall', U, -3.4, BAY, 3.4, FLOOR); yield; for (let k = 0; k < 5; k++) { const at = (i) => -V + ((V + V) * i) / 5; ground('dining', -U, at(k), -1.2, at(k + 1), FLOOR); yield; } ground('dining', -BAY, -3.4, -U, 3.4, FLOOR); yield; for (let k = 0; k < 2; k++) { const at = (i) => 5.2 + ((V - 5.2) * i) / 2; ground('parlor', -1, at(k), U, at(k + 1), FLOOR); yield; } for (let k = 0; k < 2; k++) { const at = (i) => -V + ((-5.2 + V) * i) / 2; ground('gallery', -1, at(k), U, at(k + 1), FLOOR); yield; }
  yield;
  over('dining', -U, -V, -1.2, V, CEILING); yield; over('dining', -BAY, -3.4, -U, 3.4, CEILING); yield; over('parlor', -1, 5.2, U, V, CEILING); yield; over('gallery', -1, -V, U, -5.2, CEILING);
  yield;
  over('hall', -1, -5, 2.3, 5, CEILING); yield; over('hall', -1, -5, U, 5, UP_CEILING); yield; over('hall', U, -3.4, BAY, 3.4, UP_CEILING);
  yield;
  ground('hall', -1, -5, 2.3, 5, UP); yield; for (let k = 0; k < 3; k++) { const at = (i) => -11 + ((11 + 11) * i) / 3; ground('sitting', -U, at(k), -1.2, at(k + 1), UP); yield; } ground('sitting', -BAY, -3.4, -U, 3.4, UP); yield; over('sitting', -U, -11, -1.2, 11, UP_CEILING); yield; over('sitting', -BAY, -3.4, -U, 3.4, UP_CEILING);
  yield;
  ground('tower', -4.6, -4.95, 4.6, 4.95, TOWER); yield; over('tower', -4.6, -4.95, 4.6, 4.95, TOWER_CEILING);
  yield;
  for (const r of ROOMS) for (const ring of r.rings) if (ring.length === 8) {
    const c = [0, 1].map((i) => ring.reduce((n, p) => n + p[i], 0) / 8);
    ring.forEach((p, i) => { const q = ring[(i + 1) % 8]; for (const [y, up, m, t] of [[FLOOR - .012, 1, 'floor', WHITE], [CEILING + .012, -1, 'plain', CREAM]]) { set({ mat: m, tint: t, room: r.id }); const e = (k, f) => c[k] + (f[k] - c[k]); corners3([e(0, p), y, e(1, p)], [e(0, q), y, e(1, q)], [c[0], y, c[1]], [0, up, 0]); } });
  }
  function corners3(a, b, c, n) { const f = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); for (const p of f * n[1] < 0 ? [a, c, b] : [a, b, c]) corner(p, n, [p[0] / 1.6, p[2] / 1.6]); }
  // beams under the ceilings
  const beam = (id, u0, v0, u1, v1, y) => { set({ mat: 'plain', tint: hex(0xe6d7b8), room: id }); box((u0 + u1) / 2, y - .06, (v0 + v1) / 2, (u1 - u0) / 2, .06, (v1 - v0) / 2, 'Y', { cell: 1.6 }); };
  for (let k = -4; k <= 4; k++) beam('dining', -U, k * 4.25 - .11 + (k === 0 ? 2.1 : 0), -1.2, k * 4.25 + .11 + (k === 0 ? 2.1 : 0), CEILING);
  for (const v of [8.6, 10.8, 15.2, 17.6]) { beam('parlor', -1, v - .1, U, v + .1, CEILING); beam('gallery', -1, -v - .1, U, -v + .1, CEILING); }
  for (const v of [-8, -3, 3, 8]) beam('sitting', -U, v - .1, -1.2, v + .1, UP_CEILING);
  for (const u of [3.4, 9]) beam('hall', u - .1, -5, u + .1, 5, UP_CEILING);

  yield;
  // --- the hall: two flights of stairs, the landing's edge, the cage of the lift ---
  const STEPS = 22, foot = STAIRS[0].from[0], headU = STAIRS[0].to[0], tread = (foot - headU) / STEPS, rise = (UP - FLOOR) / STEPS;
  const post = (u, y, v, h) => { set({ mat: 'plain', tint: DARK, room: 'hall' }); box(u, y + h / 2, v, .075, h / 2, .075, 'y'); box(u, y + h + .02, v, .1, .03, .1); set({ mat: 'lamp', tint: hex(0xffe3a8), bright: 1 }); lathe(u, v, [[0, y + h + .06], [.09, y + h + .11], [.11, y + h + .19], [.07, y + h + .28], [0, y + h + .31]], 8); };
  for (const { from: [, v], half } of STAIRS) {
    const s = Math.sign(v), inner = v - s * half, wallV = s * 5, a = Math.min(inner, wallV), b = Math.max(inner, wallV), c0 = v - .62, c1 = v + .62;
    for (let k = 0; k < STEPS; k++) {
      const u1 = foot - tread * k, u0 = u1 - tread, y = FLOOR + rise * k, z = y + rise;
      for (const [p, q, m, t] of [[a, c0, 'wood', WALNUT], [c0, c1, 'carpet', WHITE], [c1, b, 'wood', WALNUT]]) {
        set({ mat: m, tint: t.map((x) => x * .7), room: 'hall' }); quad([u1, y, p], [u1, y, q], [u1, z, q], [u1, z, p], [1, 0, 0], { size: 1.4 });
        set({ mat: m, tint: t, room: 'hall' }); quad([u0, z, p], [u1, z, p], [u1, z, q], [u0, z, q], [0, 1, 0], { size: 1.4 });
      }
      set({ mat: 'plain', tint: GOLD, room: 'hall' }); quad([u1 + .012, z - .02, c0], [u1 + .012, z - .02, c1], [u1 + .012, z, c1], [u1 + .012, z, c0], [1, 0, 0]);
      set({ mat: 'wood', tint: WALNUT, room: 'hall' }); quad([u0, FLOOR, inner], [u1, FLOOR, inner], [u1, z, inner], [u0, z, inner], [0, 0, -s], { size: 1.1 });
      set({ mat: 'plain', tint: CREAM, room: 'hall' }); box((u0 + u1) / 2, z + .43, inner - s * -.05, .022, .43, .022, 'yY');
    }
    set({ mat: 'plain', tint: DARK, room: 'hall' }); bar([foot + .05, FLOOR + .98, inner + s * .05], [headU, UP + .98, inner + s * .05], .08, .06); bar([foot + .05, FLOOR + .16, inner - s * .015], [headU, UP + .16, inner - s * .015], .03, .22);
    set({ mat: 'wood', tint: WALNUT, room: 'hall' }); quad([headU, FLOOR, a], [headU, FLOOR, b], [headU, UP, b], [headU, UP, a], [-1, 0, 0], { cell: 1, size: 1.1 });
    post(foot + .12, FLOOR, inner + s * .05, 1.1); post(headU - .05, UP, inner + s * .05, 1.1);
  }
  set({ mat: 'plain', tint: CREAM, room: 'hall' });
  const span = 3.75 - STAIRS[0].half;
  quad([headU, CEILING, -span], [headU, CEILING, span], [headU, UP, span], [headU, UP, -span], [1, 0, 0], { cell: 1 });
  for (let v = -span + .12; v < span - .05; v += .16) box(headU - .05, UP + .47, v, .022, .47, .022, 'yY');
  set({ mat: 'plain', tint: DARK, room: 'hall' }); box(headU - .05, UP + .97, 0, .045, .035, span); box(headU + .01, UP - .02, 0, .02, .05, span);
  function cage([u, v], floor, top, open) {
    const e = CAR + .1;
    set({ mat: 'wood', tint: WALNUT, room: open === 'tower' ? 'tower' : 'hall' });
    for (const s of [-1, 1]) { quad([u + s * e, floor, v - e], [u + s * e, floor, v + e], [u + s * e, top, v + e], [u + s * e, top, v - e], [s, 0, 0], { cell: 1.1 }); }
    quad([u - e, floor, v - e], [u + e, floor, v - e], [u + e, top, v - e], [u - e, top, v - e], [0, 0, -1], { cell: 1.1 });
    const lintel = open ? floor + 2.35 : floor;
    quad([u - e, lintel, v + e], [u + e, lintel, v + e], [u + e, top, v + e], [u - e, top, v + e], [0, 0, 1], { cell: 1.1 });
    set({ mat: 'plain', tint: GOLD, room: open === 'tower' ? 'tower' : 'hall' });
    for (let k = -4; k <= 4; k++) if (!open) box(u + k * .22, floor + 1.15, v + e + .012, .012, 1.1, .012, 'z');
    for (const s of [-1, 1]) box(u + s * (e - .06), floor + 1.18, v + e + .015, .06, 1.18, .015, 'z'); box(u, floor + 2.4, v + e + .015, e, .06, .015, 'z');
    if (!open) return;
    set({ mat: 'wood', tint: hex(0x9a6a42), room: open === 'tower' ? 'tower' : 'hall', bright: .55 });
    for (const s of [-1, 1]) { quad([u + s * CAR, floor, v - CAR], [u + s * CAR, floor, v + e], [u + s * CAR, lintel, v + e], [u + s * CAR, lintel, v - CAR], [-s, 0, 0]); quad([u + s * CAR, floor, v + e], [u + s * e, floor, v + e], [u + s * e, lintel, v + e], [u + s * CAR, lintel, v + e], [0, 0, 1]); }
    quad([u - CAR, floor, v - CAR], [u + CAR, floor, v - CAR], [u + CAR, lintel, v - CAR], [u - CAR, lintel, v - CAR], [0, 0, 1]);
    set({ mat: 'lamp', tint: hex(0xffe3a8), bright: .9 }); flat(u - CAR, v - CAR, u + CAR, v + e, lintel, -1);
    set({ mat: 'carpet', tint: WHITE, bright: .6 }); flat(u - CAR, v - CAR, u + CAR, v + e, floor + .015, 1, { size: 1.4 });
  }
  yield;
  cage(LIFT[0].at, FLOOR, CEILING, 'hall'); cage(LIFT[0].at, UP, UP_CEILING, null); cage(LIFT[1].at, TOWER, TOWER_CEILING, 'tower');
  /** A carpet with a border. */
  const rug = (id, floor, u0, v0, u1, v1) => { set({ mat: 'carpet', tint: WHITE, room: id }); const y = floor + .022; flat(u0, v0, u1, v1, y, 1, { cell: 1, size: 1.4 }); set({ mat: 'plain', tint: hex(0x7a5a2a), room: id }); for (const [a, b, c, d] of [[u0 - .12, v0 - .12, u1 + .12, v0], [u0 - .12, v1, u1 + .12, v1 + .12], [u0 - .12, v0, u0, v1], [u1, v0, u1 + .12, v1]]) flat(a, b, c, d, y, 1); };
  rug('hall', FLOOR, -.9, -1.1, 13.6, 1.1); rug('dining', FLOOR, -13.4, -1.1, -1.4, 1.1); rug('parlor', FLOOR, .4, 7, 8, 11.4); rug('parlor', FLOOR, 4.6, 14.6, 9.6, 18.4); rug('gallery', FLOOR, 4.6, -18.2, 6.2, -7.6);
  rug('hall', UP, -.9, -1.1, 1.8, 1.1); rug('sitting', UP, -10.6, 3.6, -5.6, 9.6); rug('sitting', UP, -10.6, -9.6, -5.6, -3.6); rug('sitting', UP, -13.4, -1.1, -1.4, 1.1);

  // --- furniture (drawn round its own middle, looking along -v) ---
  const wood = (t = WALNUT) => set({ mat: 'wood', tint: t }), plain = (t) => set({ mat: 'plain', tint: t });
  const legs = (a, b, h, w = .025) => { for (const i of [-1, 1]) for (const j of [-1, 1]) box(i * a, h / 2, j * b, w, h / 2, w, 'yY'); };
  function chair(u, v, turn) {
    const c = Math.cos(turn), s = Math.sin(turn), at = (x, z) => [u + x * c - z * s, v + x * s + z * c], was = T, inner = { point: ([x, y, z]) => { const [p, q] = at(x, z); return was.point([p, y, q]); }, turn: ([x, y, z]) => was.turn([x * c - z * s, y, x * s + z * c]) };
    T = inner; plain(DARK); legs(.19, .19, .45); plain(hex(0x8b2d2f)); box(0, .475, 0, .22, .03, .22, 'y'); plain(DARK);
    for (const i of [-1, 1]) box(i * .19, .72, .2, .02, .24, .02, 'y'); box(0, .95, .2, .22, .05, .02); box(0, .7, .2, .05, .2, .012, 'yY'); T = was;
  }
  const seat = (w, t) => { // (a sofa or an armchair of half width w)
    plain(t); box(0, .3, 0, w - .12, .14, .38, 'y'); box(0, .62, .33, w - .06, .34, .1); for (const i of [-1, 1]) { box(i * (w - .09), .36, -.02, .09, .26, .4, 'y'); }
    plain(t.map((x) => Math.min(1, x * 1.25))); for (let k = 0, n = Math.max(1, Math.round((w - .18) / .34)); k < n; k++) box(((k + .5) / n - .5) * 2 * (w - .2), .47, -.06, (w - .2) / n - .012, .05, .3, 'y');
    plain(DARK); box(0, .985, .33, w * .7, .035, .06, 'y'); box(0, .08, 0, w - .05, .08, .4, 'yY');
  };
  const DRAW = {
    table() {
      plain(LINEN); lathe(0, 0, [[.56, .2], [.52, .5], [.5, .75]], 16, .035); disc(.5, .75, 16); plain(DARK); lathe(0, 0, [[.2, 0], [.06, .1], [.05, .25]], 6);
      for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2 + Math.PI / 4, x = Math.cos(a), z = Math.sin(a); chair(x * .73, z * .73, a - Math.PI / 2 + Math.PI * 0); plain(WHITE); T2disc(x * .33, z * .33, .12, .762); plain(hex(0xb9c9cc)); lathe(x * .33 + z * .15, z * .33 - x * .15, [[.03, .752], [.008, .78], [.035, .85], [.03, .88]], 5); }
      plain(GOLD); lathe(0, 0, [[.06, .752], [.015, .78], [.015, 1]], 6); set({ mat: 'lamp', tint: hex(0xffd9a0), bright: .95 }); lathe(0, 0, [[.12, .98], [.06, 1.14]], 8); disc(.06, 1.14, 8);
    },
    sideboard() { wood(); box(0, .46, 0, 1.2, .46, .28, 'yZ'); plain(MARBLE); box(0, .94, 0, 1.24, .025, .3, 'yZ'); plain(GOLD); box(0, 1.65, .24, 1.1, .68, .04, 'Z'); set({ mat: 'art', tint: WHITE }); quad([-1, 1.05, .19], [1, 1.05, .19], [1, 2.2, .19], [-1, 2.2, .19], [0, 0, -1], { uv: cell(15) }); plain(GOLD); for (const x of [-.8, -.3, .35, .8]) { lathe(x, -.05, [[.05, .966], [.09, 1.02], [.09, 1.14], [.03, 1.22], [.03, 1.3]], 7); } plain(DARK); for (const x of [-.6, 0, .6]) box(x, .46, -.285, .26, .34, .006, 'Z'); },
    palm() { plain(hex(0x5c7f86)); lathe(0, 0, [[.17, 0], [.27, .16], [.28, .4], [.23, .5]], 10); plain(hex(0x2c1f16)); disc(.22, .47, 10); plain(hex(0x6b4f30)); lathe(0, 0, [[.05, .46], [.035, 1.15]], 5);
      plain(LEAF); for (let k = 0; k < 11; k++) { const a = k * 2.4, long = .62 + (k % 3) * .12, up = .55 - (k % 4) * .12, pts = [0, .35, .7, 1].map((t) => [Math.cos(a) * long * t, 1.1 + up * Math.sin(t * 2.6) + .1 * t - .25 * t * t, Math.sin(a) * long * t]), side = [-Math.sin(a), 0, Math.cos(a)], w = [.03, .12, .09, .005]; for (let j = 1; j < 4; j++) for (const face of [1, -1]) quad(pts[j - 1].map((x, i) => x - side[i] * w[j - 1]), pts[j - 1].map((x, i) => x + side[i] * w[j - 1]), pts[j].map((x, i) => x + side[i] * w[j]), pts[j].map((x, i) => x - side[i] * w[j]), [0, face, 0]); } },
    piano() { const black = hex(0x1b1715); plain(black); const ring = [[-.75, -.75], [.75, -.75], [.75, .1], [.5, .6], [.1, 1], [-.35, 1.05], [-.75, .8]]; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); quad([p[0], .62, p[1]], [q[0], .62, q[1]], [q[0], .98, q[1]], [p[0], .98, p[1]], [(q[1] - p[1]) / l, 0, -(q[0] - p[0]) / l]); if (i && i < ring.length - 1) { tri([ring[0][0], .98, ring[0][1]], [p[0], .98, p[1]], [q[0], .98, q[1]], [0, 1, 0]); tri([ring[0][0], .62, ring[0][1]], [p[0], .62, p[1]], [q[0], .62, q[1]], [0, -1, 0]); } }); for (const [x, z] of [[-.6, -.6], [.6, -.6], [-.2, .8]]) lathe(x, z, [[.05, 0], [.04, .3], [.07, .62]], 8); plain(LINEN); box(0, .72, -.84, .62, .02, .09); plain(black); box(0, .68, -.84, .7, .025, .1); box(0, 1.12, -.5, .4, .14, .012); plain(hex(0x54201f)); box(0, .5, -1.25, .35, .04, .16); plain(black); for (const i of [-1, 1]) box(i * .3, .23, -1.25, .025, .23, .12, 'yY'); },
    hearth() { plain(MARBLE); for (const i of [-1, 1]) box(i * .85, .55, 0, .25, .55, .28, 'yz'); box(0, .97, 0, .6, .13, .28, 'z'); box(0, 1.14, .02, 1.2, .045, .33, 'z'); plain(IRON); for (const i of [-1, 1]) quad([i * .6, 0, -.28], [i * .6, 0, .28], [i * .6, .84, .28], [i * .6, .84, -.28], [-i, 0, 0]); quad([-.6, 0, -.27], [.6, 0, -.27], [.6, .84, -.27], [-.6, .84, -.27], [0, 0, 1]); quad([-.6, .84, -.28], [.6, .84, -.28], [.6, .84, .28], [-.6, .84, .28], [0, -1, 0]); plain(DARK); for (const x of [-.2, 0, .2]) box(x, .12, 0, .16, .05, .06); set({ mat: 'lamp', tint: hex(0xff9a3c), bright: 1 }); for (const [x, h] of [[-.25, .3], [-.08, .45], [.1, .38], [.27, .26]]) lathe(x, 0, [[.05, .14], [.08, .22], [0, .14 + h]], 6); plain(GOLD); box(0, 2.15, -.2, 1.05, .8, .06, 'z'); set({ mat: 'art', tint: WHITE }); quad([-.9, 1.5, -.13], [.9, 1.5, -.13], [.9, 2.8, -.13], [-.9, 2.8, -.13], [0, 0, 1], { uv: cell(15) }); plain(GOLD); lathe(-.7, .1, [[.08, 1.186], [.1, 1.3], [.04, 1.42], [.05, 1.5]], 8); lathe(.7, .1, [[.08, 1.186], [.1, 1.3], [.04, 1.42], [.05, 1.5]], 8); wood(); box(0, 1.33, .08, .16, .14, .08); },
    sofa() { seat(1.05, hex(0x8a4048)); }, armchair() { seat(.45, hex(0x54715c)); },
    tea() { wood(DARK); box(0, .47, 0, .48, .025, .33); legs(.42, .27, .45, .03); plain(LINEN); lathe(-.1, 0, [[.05, .496], [.1, .56], [.08, .64], [.02, .68]], 8); for (const x of [.2, .32]) lathe(x, .08, [[.03, .496], [.05, .55]], 7); },
    case() { wood(); box(0, .4, 0, .85, .4, .5, 'y'); plain(GOLD); for (const i of [-1, 1]) for (const j of [-1, 1]) box(i * .83, .97, j * .48, .015, .17, .015, 'y'); plain(hex(0x6b2630)); flat(-.82, -.47, .82, .47, .812, 1); plain(MARBLE); lathe(-.45, 0, [[.16, .815], [.12, .87], [.03, .95], [0, .96]], 8); plain(hex(0xb7793f)); box(.1, .84, .05, .2, .02, .14); lathe(.55, -.05, [[.04, .815], [.14, .87], [.13, .97], [.05, 1.02]], 9); set({ mat: 'glass', tint: WHITE }); for (const i of [-1, 1]) quad([-.84, .8, i * .49], [.84, .8, i * .49], [.84, 1.14, i * .49], [-.84, 1.14, i * .49], [0, 0, i], { uv: [0, 0, 1, 1] }); flat(-.84, -.49, .84, .49, 1.14, 1, { uv: [0, 0, 1, 1] }); },
    bench() { plain(hex(0x6b2630)); box(0, .43, 0, 1, .06, .3); wood(DARK); legs(.9, .22, .37, .04); },
    bust() { wood(hex(0x6f7d72)); box(0, .55, 0, .26, .55, .26, 'y'); box(0, 1.12, 0, .3, .03, .3); plain(MARBLE); lathe(0, 0, [[.1, 1.15], [.07, 1.24], [.2, 1.36], [.19, 1.44], [.07, 1.5], [.065, 1.56], [.1, 1.62], [.115, 1.72], [.09, 1.82], [0, 1.88]], 12); },
    clock() { wood(DARK); box(0, .3, 0, .3, .3, .22, 'y'); box(0, 1.05, 0, .2, .5, .16, 'yY'); box(0, 1.9, 0, .28, .36, .2); box(0, 2.3, 0, .32, .04, .23); plain(LINEN); const p = (k) => [.19 * Math.cos(k * .5236), 1.92 + .19 * Math.sin(k * .5236), -.205]; for (let k = 0; k < 12; k++) tri([0, 1.92, -.205], p(k), p(k + 1), [0, 0, -1]); plain(IRON); box(.03, 1.97, -.212, .008, .07, .003); box(-.04, 1.9, -.212, .05, .007, .003); plain(GOLD); box(0, 1.05, -.165, .13, .4, .004); },
    scope() { wood(DARK); for (let k = 0; k < 3; k++) { const a = k * 2.094; bar([Math.cos(a) * .28, 0, Math.sin(a) * .28], [0, 1.2, 0], .035); } plain(GOLD); bar([0, 1.18, .25], [0, 1.42, -.45], .085); bar([0, 1.12, .42], [0, 1.18, .25], .055); lathe(0, 0, [[.06, 1.16], [.06, 1.26]], 8); },
  };
  function disc(r, y, n) { T2disc(0, 0, r, y, n); }
  function T2disc(u, v, r, y, n = 8) { for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832, b = ((k + 1) / n) * 6.2832; tri([u, y, v], [u + r * Math.cos(a), y, v + r * Math.sin(a)], [u + r * Math.cos(b), y, v + r * Math.sin(b)], [0, 1, 0]); } }
  for (const t of THINGS) { room = roomOf(ROOMS.find((r) => r.floor === t.floor && inRings(r, ...t.at)).id); place(t, DRAW[t.kind]); yield; }
  // chandeliers: a brass stem, curved arms, a globe on each
  for (const l of LAMPS) {
    yield;
    const [u, y, v] = l.at, reach = .42 * (l.size ?? 1) ** .8;
    set({ mat: 'plain', tint: GOLD, room: l.room }); bar([u, y, v], [u, l.drop, v], .03); lathe(u, v, [[0, y - .16], [.05, y - .1], [.09, y - .02], [.04, y + .06], [.02, y + .2]], 8); lathe(u, v, [[.02, l.drop - .1], [.12, l.drop - .02], [.12, l.drop]], 8);
    for (let k = 0; k < l.arms; k++) { const a = (k / l.arms) * 6.2832, c = Math.cos(a), s = Math.sin(a), p = [u + c * reach, y - .03, v + s * reach]; set({ mat: 'plain', tint: GOLD, room: l.room }); bar([u, y - .05, v], [u + c * reach * .6, y - .13, v + s * reach * .6], .022); bar([u + c * reach * .6, y - .13, v + s * reach * .6], p, .022); set({ mat: 'lamp', tint: hex(0xffe3a8), bright: 1 }); lathe(p[0], p[2], [[0, y - .03], [.06, y + .01], [.075, y + .07], [.05, y + .13], [0, y + .15]], 9); }
  }
  // --- pictures in gilt frames ---
  function cell(i) { const x = (i % 4) / 4, y = 1 - Math.floor(i / 4) / 4; return [x + .002, y - .248, x + .248, y - .002]; }
  const pictures = [];
  /** `n` looks into the room. */
  function picture(id, i, [u, y, v], n, w, h) {
    const e = [-n[1], n[0]], at = (s, t, o) => [u + e[0] * s + n[0] * o, y + t, v + e[1] * s + n[1] * o], N = [n[0], 0, n[1]];
    set({ mat: 'plain', tint: GOLD, room: id }); const f = .07;
    for (const [a, b, c, d] of [[-w - f, -h - f, w + f, -h], [-w - f, h, w + f, h + f], [-w - f, -h, -w, h], [w, -h, w + f, h]]) quad(at(a, b, .05), at(c, b, .05), at(c, d, .05), at(a, d, .05), N);
    for (const s of [-1, 1]) { quad(at(s * (w + f), -h - f, 0), at(s * (w + f), -h - f, .05), at(s * (w + f), h + f, .05), at(s * (w + f), h + f, 0), [e[0] * s, 0, e[1] * s]); quad(at(-w - f, s * (h + f), 0), at(w + f, s * (h + f), 0), at(w + f, s * (h + f), .05), at(-w - f, s * (h + f), .05), [0, s, 0]); }
    set({ mat: 'art', tint: WHITE, room: id }); const c = cell(i % 15); quad(at(w, -h, .03), at(-w, -h, .03), at(-w, h, .03), at(w, h, .03), N, { uv: c }); pictures.push(i % 15);
  }
  [-7.2, -9.6, -16.3, -18.4].forEach((v, k) => picture('gallery', k, [-1, 1.95, v], [1, 0], .8, .6)); [1, 3.4, 5.8, 8.1].forEach((u, k) => picture('gallery', 4 + k, [u, 1.95, -5.2], [0, -1], .8, .6));
  picture('parlor', 8, [-1, 1.95, 8.4], [1, 0], .8, .6); picture('parlor', 9, [-1, 1.95, 16.2], [1, 0], .8, .6); [-1, 1].forEach((t, k) => { picture('hall', 10 + k, [6.6, 6.1, t * 5], [0, -t], 1.5, 1.05); picture('dining', 12 + k, [-1.2, 1.95, t * 5.6], [-1, 0], .9, .65); picture('dining', 2 + k * 3, [-1.2, 1.95, t * 17.6], [-1, 0], .9, .65); picture('sitting', 14 - k, [-6.4, 6, t * 11], [0, -t], 1.1, .8); });

  const packed = {};
  for (const [name, p] of Object.entries(parts)) { packed[name] = {}; for (const [k, a] of Object.entries(p)) { packed[name][k] = new Float32Array(a); yield; } }
  return { parts: packed, pictures };
}
