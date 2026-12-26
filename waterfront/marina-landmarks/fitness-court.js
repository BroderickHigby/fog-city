// The outdoor fitness court at Marina Green. Sizes follow the published plans of this kind of court: 2 ft (0.61 m)
// sports tiles in several blues with a 1 ft ramp at the edge, a 6 ft training wall under a 9 ft 11 in header that is
// covered in graphics from end to end, boxes in pairs of three heights, and stencilled station marks. The mural is our
// own (the bay, the headlands and the bridge) and the letters name the park: no program, sponsor or mark.
// Everything is vertex colored geometry in the site's own meshes: no texture and no new material.
import { rgb } from './geometry.js';

const TILE = 0.61, RAMP = 0.3, WALL_H = 1.86, TOP_H = 3.02;
const C = {
  deep: rgb(0x163f7d), blue: rgb(0x2164b0), sky: rgb(0x3d92d0), aqua: rgb(0x72c3dc),
  navy: rgb(0x14264a), white: rgb(0xeef1ee), lime: rgb(0xb4d334), orange: rgb(0xd0482a),
  steel: rgb(0x23282c), rubber: rgb(0x24292d), rubberTop: rgb(0x343b40), bolt: rgb(0x8d9498), slab: rgb(0xa9a49a),
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const dim = (c, k) => c.map((v) => v * k);
const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Block letters and digits as strokes on a 4 by 6 grid, y up. */
export const GLYPHS = Object.freeze({
  M: [[0, 0, 0, 6], [0, 6, 2, 3], [2, 3, 4, 6], [4, 6, 4, 0]], A: [[0, 0, 2, 6], [2, 6, 4, 0], [0.8, 2.2, 3.2, 2.2]],
  R: [[0, 0, 0, 6], [0, 6, 3.6, 6], [3.6, 6, 3.6, 3.1], [3.6, 3.1, 0, 3.1], [1.6, 3.1, 4, 0]], I: [[0, 0, 0, 6]],
  N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]], G: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [4, 0, 4, 2.8], [4, 2.8, 2.2, 2.8]],
  E: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [0, 3, 3.2, 3]],
  1: [[2, 0, 2, 6], [2, 6, 0.8, 5]], 2: [[0, 6, 4, 6], [4, 6, 4, 3], [4, 3, 0, 3], [0, 3, 0, 0], [0, 0, 4, 0]],
  3: [[0, 6, 4, 6], [4, 6, 4, 0], [4, 0, 0, 0], [1, 3, 4, 3]], 4: [[0, 6, 0, 2.6], [0, 2.6, 4, 2.6], [3.2, 6, 3.2, 0]],
  5: [[4, 6, 0, 6], [0, 6, 0, 3], [0, 3, 4, 3], [4, 3, 4, 0], [4, 0, 0, 0]], 6: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [4, 0, 4, 3], [4, 3, 0, 3]],
  7: [[0, 6, 4, 6], [4, 6, 1.4, 0]],
  B: [[0, 0, 0, 6], [0, 6, 3.5, 6], [3.5, 6, 3.5, 3.2], [0, 3.2, 4, 3.2], [4, 3.2, 4, 0], [4, 0, 0, 0]], C: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0]],
  D: [[0, 0, 0, 6], [0, 6, 2.6, 6], [2.6, 6, 4, 4.4], [4, 4.4, 4, 1.6], [4, 1.6, 2.6, 0], [2.6, 0, 0, 0]], F: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 3, 3.2, 3]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]], L: [[0, 6, 0, 0], [0, 0, 3.8, 0]], O: [[0, 0, 0, 6], [0, 6, 4, 6], [4, 6, 4, 0], [4, 0, 0, 0]],
  P: [[0, 0, 0, 6], [0, 6, 4, 6], [4, 6, 4, 2.9], [4, 2.9, 0, 2.9]], S: [[4, 6, 0, 6], [0, 6, 0, 3], [0, 3, 4, 3], [4, 3, 4, 0], [4, 0, 0, 0]],
  T: [[0, 6, 4, 6], [2, 6, 2, 0]], W: [[0, 6, 1, 0], [1, 0, 2, 3.6], [2, 3.6, 3, 0], [3, 0, 4, 6]], Y: [[0, 6, 2, 3], [4, 6, 2, 3], [2, 3, 2, 0]],
});

/** The strokes of `text`, `size` high, as quads [[s, h] x 4] from (0, 0) to the right; and the text's width. */
export function lettering(text, size, weight = 0.17) {
  const k = size / 6, w = size * weight / 2, quads = [];
  let x = 0;
  for (const ch of text) {
    if (ch === ' ') { x += 3.2 * k; continue; }
    for (const [x0, y0, x1, y1] of GLYPHS[ch]) {
      const l = Math.hypot(x1 - x0, y1 - y0) * k, ux = (x1 - x0) * k / l, uy = (y1 - y0) * k / l;
      // (square ends, so that two strokes close their corner)
      const a = [x + x0 * k - ux * w, y0 * k - uy * w], b = [x + x1 * k + ux * w, y1 * k + uy * w];
      quads.push([[a[0] + uy * w, a[1] - ux * w], [b[0] + uy * w, b[1] - ux * w], [b[0] - uy * w, b[1] + ux * w], [a[0] - uy * w, a[1] + ux * w]]);
    }
    x += (ch === 'I' || ch === '1' ? 1.7 : 5.7) * k;
  }
  return { quads, width: x - 1.7 * k };
}

/** The mural's edges from the foot up at s (0 to 1 along the wall), each at or above the one before, and its paints. */
export const MURAL = [C.navy, C.deep, C.white, C.blue, C.aqua, C.sky, rgb(0x4b7d4a), rgb(0x2f6673), rgb(0xf0a04a), rgb(0xffe2a0), rgb(0xe8694a), rgb(0x8c3d6b)];
export function muralEdges(s, H = WALL_H) {
  const wave = (n, p) => Math.sin(s * Math.PI * 2 * n + p);
  const crest = 0.05 * Math.max(0, wave(5, 1)) + 0.012, sun = Math.sqrt(Math.max(0, 1 - ((s - 0.27) / 0.075) ** 2)) * 0.36;
  const e = [0.14, 0.36 + 0.07 * wave(4, 0), 0, 0.66 + 0.07 * wave(3, 2), 0, 0.92 + 0.02 * wave(6, 1),
    0.92 + 0.44 * Math.max(0, Math.sin((s - 0.62) * 5.2)) + 0.03 * wave(9, 0) * (s > 0.62 ? 1 : 0),
    1.0 + 0.16 * Math.max(0, wave(1.3, 4.6)) + 0.03 * wave(5, 2), 1.3 - sun, 1.3 + sun, 1.62 + 0.03 * wave(2, 1), H];
  e[2] = e[1] + crest; e[4] = e[3] + crest * 0.8;
  for (let i = 1; i < e.length; i++) e[i] = Math.min(H, Math.max(e[i], e[i - 1]));
  return e;
}

/** Builds the court in frame `f` (fitness.js courtFrame) with its surface at `top`. The steel and the wall cast shadows. */
export function buildCourt(kit, near, f, corners, y0, top) {
  const P = (a, b, h) => { const [x, z] = f.at(a, b); return [x, top + h, z]; };
  const UP = [0, 1, 0], solid = kit.matte, metal = kit.metal, paint = near.paint, flat = () => top;
  const along = Math.atan2(f.u[0], -f.u[1]);
  const rod = (p, q, r = 0.045, col = C.steel, sides = 8) => metal.rod(p, q, r, col, sides);

  // Slab, the ramp round the tiles (scuffed where people step on it) and the tiles.
  solid.prism(corners, y0 - 0.2, top - 0.03, C.slab, { top: C.deep });
  const rim = [[0, 0], [f.A, 0], [f.A, f.B], [0, f.B]], inner = [[RAMP, RAMP], [f.A - RAMP, RAMP], [f.A - RAMP, f.B - RAMP], [RAMP, f.B - RAMP]];
  for (let i = 0; i < 4; i++) for (let k = 0, n = 10; k < n; k++) {
    const j = (i + 1) % 4, at = (r, t, h) => P(r[i][0] + (r[j][0] - r[i][0]) * t, r[i][1] + (r[j][1] - r[i][1]) * t, h);
    solid.quadFacing(at(rim, k / n, -0.028), at(rim, (k + 1) / n, -0.028), at(inner, (k + 1) / n, 0), at(inner, k / n, 0), mix(C.navy, C.slab, 0.08 + 0.3 * hash(i, k) ** 2), UP);
  }
  const na = Math.round((f.A - 2 * RAMP) / TILE), nb = Math.round((f.B - 2 * RAMP) / TILE), da = (f.A - 2 * RAMP) / na, db = (f.B - 2 * RAMP) / nb, seam = 0.005;
  const blues = [C.deep, C.blue, C.sky, C.aqua];
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    // Bright in the middle, deep at the wall and the edges, with a loose edge between two blues.
    const u = (i + 0.5) / na, v = (j + 0.5) / nb, r = Math.hypot((u - 0.56) * 1.75, (v - 0.5) * 2);
    const step = Math.max(0, Math.min(3, Math.floor((1.12 - r) * 3.6 + (hash(i, j) - 0.5) * 1.1)));
    const tone = 0.93 + 0.12 * hash(j + 7, i), a = RAMP + i * da, b = RAMP + j * db;
    solid.quadFacing(P(a + seam, b + seam, 0), P(a + da - seam, b + seam, 0), P(a + da - seam, b + db - seam, 0), P(a + seam, b + db - seam, 0), dim(mix(blues[step], C.slab, 0.05 + 0.1 * hash(i + 3, j + 9) ** 3), tone), UP);
  }

  // Paint: thin where feet turn. Each short piece keeps its own share of the floor under it.
  const LINE = 0.008, worn = (col, i, j) => mix(col, C.blue, 0.04 + 0.5 * hash(i, j) ** 3);
  const arc = (a, b, r, w, t0, t1, col, n, lift = LINE) => {
    for (let i = 0; i < n; i++) {
      const s = t0 + (t1 - t0) * i / n, t = t0 + (t1 - t0) * (i + 1) / n, at = (q, m) => P(a + Math.cos(q) * m, b + Math.sin(q) * m, lift);
      paint.quadFacing(at(s, r), at(t, r), at(t, r + w), at(s, r + w), worn(col, a * 7 + i, b), UP);
    }
  };
  const line = (a0, b0, a1, b1, w, col = C.white) => {
    const l = Math.hypot(a1 - a0, b1 - b0), n = Math.max(1, Math.round(l / 0.4)), oa = -(b1 - b0) / l * w / 2, ob = (a1 - a0) / l * w / 2;
    for (let i = 0; i < n; i++) {
      const p = (t, s) => P(a0 + (a1 - a0) * t + oa * s, b0 + (b1 - b0) * t + ob * s, LINE);
      paint.quadFacing(p(i / n, -1), p((i + 1) / n, -1), p((i + 1) / n, 1), p(i / n, 1), worn(col, a0 * 5 + i, b0 + b1), UP);
    }
  };
  const TAU = Math.PI * 2, mid = f.B / 2;
  // Two sweeps round the rig, open toward the wall, in white and lime.
  arc(6.9, mid, 4.05, 0.09, -2.5, 2.5, C.white, 40);
  arc(6.9, mid, 4.24, 0.2, -2.1, 2.1, C.lime, 34);
  // Seven stations: a ring in two colors and a number to read from the street side.
  const stations = [[2.0, f.B - 1.5], [f.A / 2, f.B - 1.35], [f.A - 1.5, f.B - 1.5], [f.A - 1.35, mid], [f.A - 1.5, 1.5], [f.A / 2, 1.35], [2.0, 1.5]];
  stations.forEach(([a, b], i) => {
    arc(a, b, 0.86, 0.09, 0, TAU, C.white, 28);
    arc(a, b, 0.98, 0.05, 0.4 + i, 0.4 + i + 4.4, C.lime, 20);
    const { quads, width } = lettering(String(i + 1), 0.62, 0.2);
    for (const q of quads) paint.quadFacing(...q.map(([x, y]) => P(a + x - width / 2, b + 0.31 - y, LINE)), worn(C.white, i, q[0][0]), UP);
  });
  // Agility: a ladder between two stations and two patterns of five dots.
  for (const b of [f.B - 1.8, f.B - 1.0]) line(3.4, b, 5.4, b, 0.05);
  for (let i = 0; i <= 5; i++) line(3.4 + i * 0.4, f.B - 1.8, 3.4 + i * 0.4, f.B - 1.0, 0.05);
  for (const a0 of [3.7, 8.4]) for (const [a, b] of [[0, 0], [0.8, 0], [0.4, 0.4], [0, 0.8], [0.8, 0.8]]) arc(a0 + a, 0.95 + b, 0, 0.09, 0, TAU, C.lime, 10);

  // The training wall: a steel box on a foot strip, five ribs a side, and a header that carries the park's name.
  const a0 = 0.5, a1 = 0.86, b0 = 1.0, L = f.B - 2.0, slot = (h) => (a, b) => P(a, b, h);
  const slab = (A0, A1, B0, B1, h0, h1, col, topCol = col) => {
    const lo = slot(h0), hi = slot(h1), r = [[A0, B0], [A1, B0], [A1, B1], [A0, B1]], c = [(A0 + A1) / 2, (B0 + B1) / 2];
    for (let i = 0; i < 4; i++) {
      const p = r[i], q = r[(i + 1) % 4], m = [(p[0] + q[0]) / 2 - c[0], (p[1] + q[1]) / 2 - c[1]];
      solid.quadFacing(lo(...p), lo(...q), hi(...q), hi(...p), col, [f.u[0] * m[0] + f.v[0] * m[1], 0, f.u[1] * m[0] + f.v[1] * m[1]]);
    }
    solid.quadFacing(...r.map((p) => hi(...p)), topCol, UP);
    solid.quadFacing(...r.map((p) => lo(...p)), dim(col, 0.6), [0, -1, 0]);
  };
  slab(a0, a1, b0, b0 + L, 0, WALL_H, C.navy);
  slab(a0 - 0.05, a1 + 0.05, b0 - 0.05, b0 + L + 0.05, 0, 0.12, C.steel);
  slab(a0 - 0.12, a1 + 0.12, b0 - 0.1, b0 + L + 0.1, 2.42, TOP_H, C.navy, C.lime);
  slab(a0 - 0.13, a1 + 0.13, b0 - 0.11, b0 + L + 0.11, 2.36, 2.42, C.lime);
  for (let i = 0; i <= 5; i++) { const b = b0 + 0.12 + (L - 0.24) * i / 5; slab(a0 + 0.06, a1 - 0.06, b - 0.06, b + 0.06, WALL_H, 2.36, C.steel); }
  // Both long faces: `face(s, h, out)` runs left to right as somebody in front of that face reads it.
  for (const side of [1, -1]) {
    const dir = [f.u[0] * side, 0, f.u[1] * side], face = (m, h, out) => P(side > 0 ? a1 + out : a0 - out, side > 0 ? b0 + L - m : b0 + m, h);
    const n = 64;
    for (let i = 0; i < n; i++) {
      const s0 = i / n, s1 = (i + 1) / n, e0 = muralEdges(s0), e1 = muralEdges(s1);
      for (let k = 0; k < e0.length; k++) {
        const l0 = k ? e0[k - 1] : 0, l1 = k ? e1[k - 1] : 0;
        if (e0[k] - l0 < 1e-4 && e1[k] - l1 < 1e-4) continue;
        // Sun and salt dull a panel here and there; shoes mark the lowest part.
        const col = mix(MURAL[k], C.slab, 0.04 + 0.05 * hash(Math.floor(s0 * 5), side) + (k < 2 ? 0.16 * hash(i, k) ** 2 : 0));
        solid.quadFacing(face(s0 * L, l0, 0.012), face(s1 * L, l1, 0.012), face(s1 * L, e1[k], 0.012), face(s0 * L, e0[k], 0.012), col, dir);
      }
    }
    // The bridge, cut from steel plate and held off the wall: two towers, the deck, the main cable and its hangers.
    const bar = (m0, h0, m1, h1, w, out = 0.05) => {
      const l = Math.hypot(m1 - m0, h1 - h0), x = -(h1 - h0) / l * w / 2, y = (m1 - m0) / l * w / 2;
      solid.quadFacing(face(m0 - x, h0 - y, out), face(m1 - x, h1 - y, out), face(m1 + x, h1 + y, out), face(m0 + x, h0 + y, out), C.orange, dir);
    };
    const t0 = L * 0.4, t1 = L * 0.8, deck = 0.98, head = 1.76, cable = (m) => m < t0 ? deck + (head - deck) * (m / t0) ** 2 : m > t1 ? deck + (head - deck) * ((L - m) / (L - t1)) ** 2 : 1.08 + (head - 1.08) * ((m - (t0 + t1) / 2) / ((t1 - t0) / 2)) ** 2;
    bar(0.05, deck, L - 0.05, deck, 0.07);
    for (const t of [t0, t1]) {
      for (const o of [-0.11, 0.11]) bar(t + o, 0.5, t + o, head + 0.04, 0.075);
      for (const h of [0.72, 1.22, 1.48, 1.72]) bar(t - 0.11, h, t + 0.11, h, 0.07);
    }
    for (let i = 0; i < 44; i++) { const m = 0.05 + (L - 0.1) * i / 44, q = 0.05 + (L - 0.1) * (i + 1) / 44; bar(m, cable(m), q, cable(q), 0.035); }
    for (let i = 1; i < 30; i++) { const m = L * i / 30; if (cable(m) - deck > 0.08) bar(m, deck, m, cable(m), 0.014, 0.046); }
    const { quads, width } = lettering('MARINA GREEN', 0.36);
    for (const q of quads) solid.quadFacing(...q.map(([x, y]) => face(L / 2 - width / 2 + x, 2.54 + y, 0.135)), C.white, dir);
  }
  // On the court face: pull-up bars between the ribs, rings on straps, rowing handles and three foothold strips.
  for (const i of [0, 2, 4]) {
    const p = b0 + 0.3 + (L - 0.6) * i / 5, q = b0 + 0.3 + (L - 0.6) * (i + 1) / 5;
    rod(P(a1 + 0.62, p, 2.2), P(a1 + 0.62, q, 2.2), 0.022, C.lime);
    for (const b of [p, q]) { rod(P(a1 + 0.08, b, 2.4), P(a1 + 0.62, b, 2.2), 0.032); rod(P(a1, b, 1.7), P(a1 + 0.62, b, 2.2), 0.022); }
  }
  for (const i of [1, 3]) for (const o of [0.35, 0.65]) {
    const b = b0 + L * (i + o) / 5, hang = i === 1 ? 1.35 : 0.95;
    rod(P(a1 + 0.2, b, 2.4), P(a1 + 0.2, b, hang + 0.11), 0.012, C.steel, 4);
    for (let k = 0; k < 10; k++) { const s = TAU * k / 10, t = TAU * (k + 1) / 10; rod(P(a1 + 0.2, b + Math.sin(s) * 0.11, hang + Math.cos(s) * 0.11), P(a1 + 0.2, b + Math.sin(t) * 0.11, hang + Math.cos(t) * 0.11), 0.016, C.lime, 5); }
  }

  // The rig: two frames of 5 in steel on bolted plates, monkey bars, side bars at three heights, and rings.
  const post = (a, b, h, r = 0.068) => {
    rod(P(a, b, 0), P(a, b, h), r, C.steel, 10);
    const [x, z] = f.at(a, b);
    metal.box(x, top, z, r * 4, r * 4, 0.016, along, C.steel);
    for (const [p, q] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) rod(P(a + p * r * 1.5, b + q * r * 1.5, 0), P(a + p * r * 1.5, b + q * r * 1.5, 0.04), 0.014, C.bolt, 5);
    rod(P(a, b, h - 0.42), P(a, b, h - 0.24), r + 0.006, C.lime, 10);
    metal.cylinder(x, top + h, z, r + 0.008, 0.02, C.steel, 10);
  };
  const g0 = 3.9, g1 = 9.9, gm = (g0 + g1) / 2;
  for (const b of [mid - 1.05, mid + 1.05]) {
    for (const a of [g0, gm, g1]) post(a, b, 2.75);
    rod(P(g0, b, 2.6), P(g1, b, 2.6), 0.055);
  }
  for (const a of [g0, gm, g1]) rod(P(a, mid - 1.05, 2.6), P(a, mid + 1.05, 2.6), 0.055);
  for (let a = g0 + 0.38; a < g1 - 0.2; a += 0.42) if (Math.abs(a - gm) > 0.12) rod(P(a, mid - 1.05, 2.54), P(a, mid + 1.05, 2.54), 0.021, C.lime);
  for (const [s, from, to, h] of [[-1, g0, gm, 1.95], [1, g0, gm, 2.25], [1, gm, g1, 1.35]]) {
    rod(P(from, mid + s * 1.75, h), P(to, mid + s * 1.75, h), 0.024, C.lime);
    for (const a of [from, to]) { rod(P(a, mid + s * 1.05, h), P(a, mid + s * 1.75, h), 0.034); rod(P(a, mid + s * 1.05, h - 0.32), P(a, mid + s * 1.6, h), 0.02); }
  }
  // Dip bars, push handles and the sit-up bench.
  for (const b of [2.7, 3.3]) { rod(P(11.0, b, 1.2), P(12.2, b, 1.2), 0.028, C.lime); for (const a of [11.1, 12.1]) rod(P(a, b, 0), P(a, b, 1.2), 0.042); }
  for (const b of [f.B - 3.0, f.B - 2.5]) { rod(P(5.9, b, 0.35), P(6.6, b, 0.35), 0.024, C.lime); for (const a of [5.95, 6.55]) rod(P(a, b, 0), P(a, b, 0.35), 0.03); }
  {
    const pad = (h) => [P(5.6, 2.55, 0.28 + h), P(7.5, 2.55, 0.74 + h), P(7.5, 3.1, 0.74 + h), P(5.6, 3.1, 0.28 + h)], u = pad(0.07), d = pad(0);
    solid.quadFacing(...u, C.blue, UP);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, m = [0, 2].map((k) => (u[i][k] + u[j][k]) / 2 - (u[0][k] + u[2][k]) / 2); solid.quadFacing(d[i], d[j], u[j], u[i], C.rubber, [m[0], 0, m[1]]); }
    for (const [a, h] of [[5.8, 0.33], [7.3, 0.69]]) for (const b of [2.62, 3.03]) rod(P(a, b, 0), P(a, b, h), 0.034);
  }
  // Boxes in pairs at three heights: black rubber, a lime edge and a top scuffed by shoes.
  for (const [i, [a, h]] of [[9.6, 0.3], [10.7, 0.45], [11.8, 0.6]].entries()) for (const b of [f.B - 3.4, f.B - 4.2]) {
    const [x, z] = f.at(a, b);
    solid.box(x, top, z, 0.72, 0.62, h - 0.05, along, C.rubber);
    solid.box(x, top + h - 0.05, z, 0.74, 0.64, 0.035, along, C.lime);
    solid.box(x, top + h - 0.015, z, 0.7, 0.6, 0.015, along, mix(C.rubberTop, C.slab, 0.15 * hash(i, b)));
  }
}
