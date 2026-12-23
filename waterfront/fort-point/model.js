// Fort Point, drawn: a low red-brick Third System fort with granite trim, an arcaded
// three-tier parade, an iron gallery on the gorge, the barbette tier with its gun platforms,
// and the 1864 Fort Point Light on the west stair tower. All geometry is generated here from
// site.mjs; no model file is loaded.
//
// The group's origin is the gorge's south-west corner (FRAME.origin) at FLOOR_Y; geometry is
// built in the fort's (u, v) plan and placed with toWorld, so the walls stand exactly on the
// surveyed footprint. Meshes are merged by material (about ten draws).
import * as THREE from 'three';
import {
  FRAME, OUTLINE, FLOOR_Y, LEVELS, PARADE, GORGE_V, GALLERY_V, STAIR_TOWERS, SALLY_PORT_U, LIGHTHOUSE,
  FLAGPOLE, edgeTops, deckAt, insetRing, clipRingV, detourOnCut, signedArea, pointInRing, ringDistance,
} from './site.mjs';
import { spendLists } from '../spent-lists.mjs';
import { brickTextures, graniteTexture, ashlarTexture, concreteTexture, railTexture } from './textures.js';

const [U0, U1] = FRAME.u, [V0, V1] = FRAME.v;
/** Plan (u, y, v) to the group's local [x, y, z]. */
const L = (u, y, v) => [u * U0 + v * V0, y, u * U1 + v * V1];
/** Plan direction (du, dv) to a local horizontal vector. */
const D = (du, dv) => [du * U0 + dv * V0, 0, du * U1 + dv * V1];
const UP = [0, 1, 0], DOWN = [0, -1, 0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const len2 = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const unit2 = (a, b) => { const l = len2(a, b); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };

const colour = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const WHITE = [1, 1, 1];
/** Paint colours (vertex colours on the untextured 'paint' and 'rail' materials). */
const PAINT = {
  iron: colour(0x2b2e2c), rust: colour(0x5b3a29), void: colour(0x0d0b0a), sash: colour(0xe4dfd2),
  white: colour(0xe9e6dc), wood: colour(0x4a3829), siding: colour(0x7a7166), shingle: colour(0x3e3b39),
  clay: colour(0x96583c), slate: colour(0x55595a), roof: colour(0x6a706b), gold: colour(0xc29d4a),
  lantern: colour(0x23292a),
};

function hash(x, y) {
  let h = Math.imul(Math.floor(x) | 0, 374761393) + Math.imul(Math.floor(y) | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Brick weathering: damp and salt near the foot, soft mottling, red-orange algae seaward. */
function weather(seaward) {
  return (p) => {
    const n = noise(p[0] / 7 + 31, p[2] / 7 + p[1] / 9) * 0.6 + noise(p[0] / 2.3, p[1] / 2.3 + p[2] / 2.3) * 0.4;
    const foot = Math.max(0, 1 - (p[1] + 0.5) / 3.2);
    let k = 0.93 + (n - 0.5) * 0.16 - foot * 0.16;
    if (seaward) {
      const algae = Math.max(0, noise(p[0] / 4 + 7, p[1] / 3 + p[2] / 4) - 0.55) * 0.5;
      return [k * (1 + algae * 0.5), k * (1 - algae * 0.15), k * (1 - algae * 0.35)];
    }
    return [k, k * 0.99, k * 0.98];
  };
}
const tint = (k) => [k, k, k];

/** A colour, a colour function of the local point, or one of either per vertex. */
const perVertex = (cols, n) => (typeof cols === 'function' ? Array(n).fill(cols)
  : Array.isArray(cols[0]) || typeof cols[0] === 'function' ? cols : Array(n).fill(cols));

class Builder {
  constructor() { this.buckets = new Map(); }
  bucket(key) {
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { p: [], n: [], uv: [], c: [] }));
    return b;
  }
  /** One triangle; `hint` is the side the face should face (winding is fixed to match). */
  tri(key, a, b, c, hint, uvs = null, cols = WHITE) {
    let n = cross(sub(b, a), sub(c, a));
    const each = perVertex(cols, 3);
    let order = [0, 1, 2];
    if (hint && dot(n, hint) < 0) { order = [0, 2, 1]; n = [-n[0], -n[1], -n[2]]; }
    const l = Math.hypot(n[0], n[1], n[2]);
    if (!(l > 1e-12)) return;
    const vs = [a, b, c], bk = this.bucket(key);
    for (const k of order) {
      const v = vs[k], uv = uvs ? uvs[k] : [0, 0], cl = typeof each[k] === 'function' ? each[k](v) : each[k];
      bk.p.push(v[0], v[1], v[2]);
      bk.n.push(n[0] / l, n[1] / l, n[2] / l);
      bk.uv.push(uv[0], uv[1]);
      bk.c.push(cl[0], cl[1], cl[2]);
    }
  }
  quad(key, a, b, c, d, hint, uvs = null, cols = WHITE) {
    const fn = perVertex(cols, 4);
    this.tri(key, a, b, c, hint, uvs && [uvs[0], uvs[1], uvs[2]], [fn[0], fn[1], fn[2]]);
    this.tri(key, a, c, d, hint, uvs && [uvs[0], uvs[2], uvs[3]], [fn[0], fn[2], fn[3]]);
  }
  /**
   * A vertical wall between plan points A and B from y0 to y1, facing plan direction `out`.
   * UVs are metres (s along the wall from s0, height y). `step` subdivides it so a colour
   * function can vary across it.
   */
  wall(key, A, B, y0, y1, out, { s0 = 0, col = WHITE, step = 0 } = {}) {
    if (!(y1 > y0)) return;
    const length = len2(A, B), ns = step ? Math.max(1, Math.ceil(length / step)) : 1, ny = step ? Math.max(1, Math.ceil((y1 - y0) / step)) : 1;
    const hint = D(out[0], out[1]);
    for (let i = 0; i < ns; i++) {
      const t0 = i / ns, t1 = (i + 1) / ns, p0 = lerp2(A, B, t0), p1 = lerp2(A, B, t1);
      for (let j = 0; j < ny; j++) {
        const ya = y0 + ((y1 - y0) * j) / ny, yb = y0 + ((y1 - y0) * (j + 1)) / ny;
        const a = L(p0[0], ya, p0[1]), b = L(p1[0], ya, p1[1]), c = L(p1[0], yb, p1[1]), d = L(p0[0], yb, p0[1]);
        const sa = s0 + length * t0, sb = s0 + length * t1;
        const cl = typeof col === 'function' ? [col(a), col(b), col(c), col(d)] : col;
        this.quad(key, a, b, c, d, hint, [[sa, ya], [sb, ya], [sb, yb], [sa, yb]], cl);
      }
    }
  }
  /** A horizontal polygon (plan ring, optional holes) at height y facing `hint` (UP/DOWN). */
  flat(key, ring, y, hint = UP, cols = WHITE, holes = []) {
    const contour = ring.map(([u, v]) => new THREE.Vector2(u, v));
    const hs = holes.map((h) => h.map(([u, v]) => new THREE.Vector2(u, v)));
    const all = [...ring, ...holes.flat()];
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, hs)) {
      const a = all[i], b = all[j], c = all[k];
      this.tri(key, L(a[0], y, a[1]), L(b[0], y, b[1]), L(c[0], y, c[1]), hint, [a, b, c], cols);
    }
  }
  /** An axis box in the plan: centre (u, v), half sizes along the plan direction `dir` and across, y0..y1. */
  box(key, u, v, dir, halfAlong, halfAcross, y0, y1, cols = WHITE, { bottom = false } = {}) {
    const [du, dv] = dir, [nu, nv] = [-dv, du];
    const c = (sa, sb) => [u + du * halfAlong * sa + nu * halfAcross * sb, v + dv * halfAlong * sa + nv * halfAcross * sb];
    const ring = [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)];
    for (let i = 0; i < 4; i++) {
      const a = ring[i], b = ring[(i + 1) % 4], m = [(a[0] + b[0]) / 2 - u, (a[1] + b[1]) / 2 - v];
      this.wall(key, a, b, y0, y1, m, { col: cols, s0: i * 2 });
    }
    this.flat(key, ring, y1, UP, cols);
    if (bottom) this.flat(key, ring, y0, DOWN, cols);
  }
  /** A vertical prism with an n-gon section (towers, pots, platforms). */
  prism(key, u, v, r, sides, y0, y1, { cols = WHITE, phase = 0, top = true, rTop = r, bottom = false } = {}) {
    const at = (k, rr) => { const a = phase + (k / sides) * Math.PI * 2; return [u + Math.cos(a) * rr, v + Math.sin(a) * rr]; };
    const per = 2 * r * Math.sin(Math.PI / sides);
    for (let k = 0; k < sides; k++) {
      const a0 = at(k, r), a1 = at(k + 1, r), b0 = at(k, rTop), b1 = at(k + 1, rTop);
      const m = [(a0[0] + a1[0]) / 2 - u, (a0[1] + a1[1]) / 2 - v];
      this.quad(key, L(a0[0], y0, a0[1]), L(a1[0], y0, a1[1]), L(b1[0], y1, b1[1]), L(b0[0], y1, b0[1]), D(m[0], m[1]),
        [[k * per, y0], [(k + 1) * per, y0], [(k + 1) * per, y1], [k * per, y1]], cols);
    }
    const ringTop = Array.from({ length: sides }, (_, k) => at(k, rTop));
    if (top) this.flat(key, ringTop, y1, UP, cols);
    if (bottom) this.flat(key, Array.from({ length: sides }, (_, k) => at(k, r)), y0, DOWN, cols);
  }
  /** A cone or pyramid roof over an n-gon. */
  cone(key, u, v, r, sides, y0, y1, cols = WHITE, phase = 0) {
    const at = (k) => { const a = phase + (k / sides) * Math.PI * 2; return [u + Math.cos(a) * r, v + Math.sin(a) * r]; };
    for (let k = 0; k < sides; k++) {
      const a = at(k), b = at(k + 1), m = [(a[0] + b[0]) / 2 - u, (a[1] + b[1]) / 2 - v];
      const slope = (y1 - y0) / r, hint = [D(m[0], m[1])[0], 0.5 / Math.max(0.2, slope) + 0.2, D(m[0], m[1])[2]];
      this.tri(key, L(a[0], y0, a[1]), L(b[0], y0, b[1]), L(u, y1, v), hint, [[a[0], a[1]], [b[0], b[1]], [u, v]], cols);
    }
  }
  /** A thin beam between two plan-and-height points (legs, braces, rails): a square tube. */
  beam(key, a, b, w, cols = WHITE) {
    const pa = L(a[0], a[1], a[2]), pb = L(b[0], b[1], b[2]), axis = sub(pb, pa);
    const l = Math.hypot(axis[0], axis[1], axis[2]);
    if (!(l > 1e-6)) return;
    const ax = axis.map((x) => x / l), ref = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let s = cross(ax, ref); const sl = Math.hypot(...s); s = s.map((x) => (x / sl) * w / 2);
    let t = cross(ax, s); const tl = Math.hypot(...t); t = t.map((x) => (x / tl) * w / 2);
    const corner = (p, i) => { const sa = i === 0 || i === 3 ? 1 : -1, ta = i < 2 ? 1 : -1; return [p[0] + s[0] * sa + t[0] * ta, p[1] + s[1] * sa + t[1] * ta, p[2] + s[2] * sa + t[2] * ta]; };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, a0 = corner(pa, i), a1 = corner(pa, j), b1 = corner(pb, j), b0 = corner(pb, i);
      const mid = [(a0[0] + a1[0]) / 2 - pa[0], (a0[1] + a1[1]) / 2 - pa[1], (a0[2] + a1[2]) / 2 - pa[2]];
      this.quad(key, a0, a1, b1, b0, mid, null, cols);
    }
  }
}

const sign = signedArea(OUTLINE) > 0 ? 1 : -1;
/** Outward plan normal of the footprint edge from a to b. */
const outward = (a, b) => { const [eu, ev] = unit2(a, b); return [ev * sign, -eu * sign]; };

// ---------- the enceinte: outer walls, parapet, trim ----------

/** Edge i's runs of constant wall top and deck, as [{ t0, t1, top, deck }]. */
function edgeRuns(i) {
  const a = OUTLINE[i], b = OUTLINE[(i + 1) % OUTLINE.length], steps = edgeTops(i);
  const cuts = new Set(steps.map((s) => s[0]).concat([1]));
  if ((a[1] - GORGE_V) * (b[1] - GORGE_V) < 0) cuts.add((GORGE_V - a[1]) / (b[1] - a[1]));
  const ts = [...cuts].sort((x, y) => x - y);
  const inner = INNER, ia = inner[i], ib = inner[(i + 1) % inner.length];
  const runs = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    const t0 = ts[k], t1 = ts[k + 1], tm = (t0 + t1) / 2;
    if (t1 - t0 < 1e-6) continue;
    const top = steps.filter((s) => s[0] <= tm).at(-1)[1];
    const mid = lerp2(ia, ib, tm);
    runs.push({ t0, t1, top, deck: deckAt(mid[0], mid[1]) });
  }
  return runs;
}
const INNER = insetRing(OUTLINE, LEVELS.parapetThick);

function enceinte(g) {
  const n = OUTLINE.length, outerOff = (d) => insetRing(OUTLINE, -d);
  const plinthRing = outerOff(0.1), cordonRing = outerOff(0.12), copeG = outerOff(0.05), copeB = outerOff(0.1);
  let s = 0;
  const runsOf = Array.from({ length: n }, (_, i) => edgeRuns(i));
  for (let i = 0; i < n; i++) {
    const a = OUTLINE[i], b = OUTLINE[(i + 1) % n], out = outward(a, b), ia = INNER[i], ib = INNER[(i + 1) % n];
    const seaward = i !== 10 && i !== 11;
    for (const r of runsOf[i]) {
      const A = lerp2(a, b, r.t0), B = lerp2(a, b, r.t1), Ai = lerp2(ia, ib, r.t0), Bi = lerp2(ia, ib, r.t1);
      const gorgeTrim = r.top >= LEVELS.gorgeParapet - 0.01;
      // Outer brick face, the parapet top and its inner face down to the deck.
      g.wall('brick', A, B, LEVELS.plinth, r.top - 0.3, out, { s0: s + len2(a, b) * r.t0, col: weather(seaward), step: 3.2 });
      g.quad('brick', L(A[0], r.top, A[1]), L(B[0], r.top, B[1]), L(Bi[0], r.top, Bi[1]), L(Ai[0], r.top, Ai[1]), UP,
        [A, B, Bi, Ai], tint(0.8));
      g.wall('brick', Bi, Ai, r.deck, r.top, [-out[0], -out[1]], { col: tint(0.86) });
      // Coping: granite on the land front, a corbelled brick course elsewhere.
      const ring = gorgeTrim ? copeG : copeB, ca = lerp2(ring[i], ring[(i + 1) % n], r.t0), cb = lerp2(ring[i], ring[(i + 1) % n], r.t1);
      g.wall(gorgeTrim ? 'granite' : 'brick', ca, cb, r.top - 0.3, r.top, out, { col: gorgeTrim ? tint(0.98) : tint(0.74) });
      g.quad(gorgeTrim ? 'granite' : 'brick', L(A[0], r.top, A[1]), L(B[0], r.top, B[1]), L(cb[0], r.top, cb[1]), L(ca[0], r.top, ca[1]), UP, [A, B, cb, ca], tint(0.8));
      g.quad(gorgeTrim ? 'granite' : 'brick', L(A[0], r.top - 0.3, A[1]), L(B[0], r.top - 0.3, B[1]), L(cb[0], r.top - 0.3, cb[1]), L(ca[0], r.top - 0.3, ca[1]), DOWN, null, tint(0.6));
    }
    // Steps along the edge: end faces where the wall top changes.
    const runs = runsOf[i];
    for (let k = 0; k + 1 < runs.length; k++) {
      const r0 = runs[k], r1 = runs[k + 1];
      if (Math.abs(r0.top - r1.top) > 0.01) {
        const P = lerp2(a, b, r0.t1), Pi = lerp2(ia, ib, r0.t1), dir = unit2(a, b);
        const towardLow = r0.top < r1.top ? [-dir[0], -dir[1]] : dir;
        g.wall('brick', P, Pi, Math.min(r0.top, r1.top), Math.max(r0.top, r1.top), towardLow, { col: tint(0.82) });
      }
    }
    s += len2(a, b);
  }
  // Corner risers where neighbouring edges have different wall tops.
  for (let i = 0; i < n; i++) {
    const prev = runsOf[(i + n - 1) % n].at(-1), next = runsOf[i][0];
    if (Math.abs(prev.top - next.top) < 0.01) continue;
    const O = OUTLINE[i], I = INNER[i], lowNeighbour = prev.top < next.top ? OUTLINE[(i + n - 1) % n] : OUTLINE[(i + 1) % n];
    const m = unit2(O, I), cand = [m[1], -m[0]], toward = [lowNeighbour[0] - O[0], lowNeighbour[1] - O[1]];
    const face = cand[0] * toward[0] + cand[1] * toward[1] > 0 ? cand : [-cand[0], -cand[1]];
    g.wall('brick', O, I, Math.min(prev.top, next.top), Math.max(prev.top, next.top), face, { col: tint(0.82) });
  }
  // Granite foundation (visible on the seaward faces) and the cordon.
  ringBand(g, 'granite', OUTLINE, plinthRing, LEVELS.footing, LEVELS.plinth, tint(0.9));
  ringBand(g, 'granite', OUTLINE, cordonRing, LEVELS.cordon[0], LEVELS.cordon[1], tint(1));
}

/** A band around the footprint from y0 to y1, standing `out` proud of the wall. */
function ringBand(g, key, ring, outRing, y0, y1, col) {
  const n = ring.length;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], oa = outRing[i], ob = outRing[(i + 1) % n], out = outward(a, b);
    g.wall(key, oa, ob, y0, y1, out, { s0: s, col });
    g.quad(key, L(a[0], y1, a[1]), L(b[0], y1, b[1]), L(ob[0], y1, ob[1]), L(oa[0], y1, oa[1]), UP, [a, b, ob, oa], col);
    g.quad(key, L(a[0], y0, a[1]), L(b[0], y0, b[1]), L(ob[0], y0, ob[1]), L(oa[0], y0, oa[1]), DOWN, [a, b, ob, oa], col);
    s += len2(a, b);
  }
}

/** Alternating granite quoins (36 x 24 x 16 in.) on every outside corner. */
function quoins(g) {
  const n = OUTLINE.length, h = 0.406, gap = 0.016, proud = 0.035;
  for (let i = 0; i < n; i++) {
    const P = OUTLINE[(i + n - 1) % n], O = OUTLINE[i], N = OUTLINE[(i + 1) % n];
    const e0 = unit2(P, O), e1 = unit2(O, N), turn = e0[0] * e1[1] - e0[1] * e1[0];
    if (turn * sign <= 0) continue; // inside corner
    const top = Math.min(edgeTops((i + n - 1) % n).at(-1)[1], edgeTops(i)[0][1]) - 0.3;
    const nPrev = outward(P, O), nNext = outward(O, N);
    const back = [-e0[0], -e0[1]], fwd = e1;
    for (let k = 0, y = LEVELS.plinth; y + h <= top + 0.01; k++, y += h) {
      const long = k % 2 === 0, l0 = long ? 0.91 : 0.61, l1 = long ? 0.61 : 0.91;
      quoinLeg(g, O, back, nPrev, nNext, l0, y + gap, y + h, proud);
      quoinLeg(g, O, fwd, nNext, nPrev, l1, y + gap, y + h, proud);
    }
  }
}

function quoinLeg(g, O, along, n, other, length, y0, y1, proud) {
  // Outer face of the leg: from the corner (pushed out along both faces) to `length` along `along`.
  const c0 = [O[0] + n[0] * proud + other[0] * proud, O[1] + n[1] * proud + other[1] * proud];
  const c1 = [O[0] + along[0] * length + n[0] * proud, O[1] + along[1] * length + n[1] * proud];
  const c2 = [O[0] + along[0] * length - n[0] * 0.05, O[1] + along[1] * length - n[1] * 0.05];
  const col = tint(0.93 + hash(O[0] * 13 + y0 * 7, length * 11) * 0.12);
  g.wall('granite', c0, c1, y0, y1, n, { col });
  g.wall('granite', c1, c2, y0, y1, along, { col });
  const c3 = [O[0] - n[0] * 0.05 + other[0] * proud, O[1] - n[1] * 0.05 + other[1] * proud];
  g.quad('granite', L(c0[0], y1, c0[1]), L(c1[0], y1, c1[1]), L(c2[0], y1, c2[1]), L(c3[0], y1, c3[1]), UP, [c0, c1, c2, c3], col);
  g.quad('granite', L(c0[0], y0, c0[1]), L(c1[0], y0, c1[1]), L(c2[0], y0, c2[1]), L(c3[0], y0, c3[1]), DOWN, null, col);
}

// ---------- openings on the outer faces ----------

/** Embrasure columns per footprint edge (fractions along the edge); 30 per tier in all (HABS: 30 gun rooms a floor). */
const EMBRASURES = {
  12: [0.47, 0.66, 0.85], 13: [0.32, 0.68], 15: [0.5], 0: [0.32, 0.68], 1: [0.3, 0.7], 2: [0.5],
  3: [0.08, 0.215, 0.35, 0.485, 0.62, 0.755, 0.89], 4: [0.32, 0.68], 6: [0.5], 8: [0.32, 0.68],
  9: [0.07, 0.17, 0.27, 0.37, 0.47, 0.57, 0.67],
};
const TIER_EMBRASURE_Y = [1.35, 5.31, 9.33];

/** A rectangle on edge i's outer face at fraction t, centred at height yc, `proud` off the wall. */
function facePanel(g, key, i, t, yc, w, h, proud, cols, { du = 0 } = {}) {
  const a = OUTLINE[i], b = OUTLINE[(i + 1) % OUTLINE.length], out = outward(a, b), dir = unit2(a, b);
  const c = lerp2(a, b, t);
  const cu = c[0] + dir[0] * du + out[0] * proud, cv = c[1] + dir[1] * du + out[1] * proud;
  const p = (sa, y) => L(cu + dir[0] * sa * w / 2, y, cv + dir[1] * sa * w / 2);
  g.quad(key, p(-1, yc - h / 2), p(1, yc - h / 2), p(1, yc + h / 2), p(-1, yc + h / 2), D(out[0], out[1]),
    [[0, yc - h / 2], [w, yc - h / 2], [w, yc + h / 2], [0, yc + h / 2]], cols);
  if (proud > 0.02) {
    // Edges of a raised plate.
    const back = (sa, y) => L(c[0] + dir[0] * (du + sa * w / 2), y, c[1] + dir[1] * (du + sa * w / 2));
    for (const [s1, s2, y1, y2, hint] of [[-1, -1, yc - h / 2, yc + h / 2, [-dir[0], -dir[1]]], [1, 1, yc - h / 2, yc + h / 2, dir]]) {
      g.quad(key, back(s1, y1), p(s1, y1), p(s2, y2), back(s2, y2), D(hint[0], hint[1]), null, cols);
    }
    g.quad(key, back(-1, yc + h / 2), back(1, yc + h / 2), p(1, yc + h / 2), p(-1, yc + h / 2), UP, null, cols);
    g.quad(key, back(-1, yc - h / 2), back(1, yc - h / 2), p(1, yc - h / 2), p(-1, yc - h / 2), DOWN, null, cols);
  }
}

function embrasures(g) {
  let count = 0;
  for (const [edge, ts] of Object.entries(EMBRASURES)) {
    const i = Number(edge);
    ts.forEach((t, k) => {
      for (let tier = 0; tier < 3; tier++) {
        const y = TIER_EMBRASURE_Y[tier], r = hash(i * 31 + k, tier * 7 + 3);
        facePanel(g, 'paint', i, t, y, 1.3, 1.47, 0.035, PAINT.rust);
        if (r < 0.3) facePanel(g, 'brick', i, t, y, 0.81, 0.99, 0.04, tint(0.7)); // bricked in
        else facePanel(g, 'paint', i, t, y, 0.81, 0.99, 0.04, PAINT.void);
        count++;
      }
    });
  }
  // East face toward the gorge: rifle slits (first tier) and tall slits (second tier).
  for (const t of [0.12, 0.25]) {
    facePanel(g, 'paint', 12, t, 1.9, 0.15, 0.86, 0.01, PAINT.void);
    facePanel(g, 'paint', 12, t, 5.9, 0.3, 2.44, 0.01, PAINT.void);
  }
  // South flank: two rifle slits.
  facePanel(g, 'paint', 10, 0.5, 1.9, 0.15, 0.86, 0.01, PAINT.void);
  facePanel(g, 'paint', 10, 0.5, 5.9, 0.15, 0.86, 0.01, PAINT.void);
  return count;
}

/** Gorge (land front, edge 11): 23 windows on the second and third tiers, slits and the sally port. */
function gorgeFront(g) {
  const i = 11, a = OUTLINE[i], b = OUTLINE[12], length = len2(a, b);
  const at = (u) => (u - a[0]) / length; // edge 11 runs along +u from u = 0
  for (let k = 0; k < 23; k++) {
    const u = 1.6 + 3.0 * k, t = at(u);
    window2(g, i, t, 5.3, 7.6);
    window2(g, i, t, 8.9, 11.0);
  }
  // First tier: ten former windows bricked up in the 1950s left of the sally port, eight rifle slits right of it.
  for (let k = 0; k < 10; k++) facePanel(g, 'brick', i, at(4.6 + k * 3.45), 1.75, 1.0, 1.9, 0.008, tint(0.72));
  for (let k = 0; k < 8; k++) facePanel(g, 'paint', i, at(46.6 + k * 2.8), 1.95, 0.15, 0.86, 0.008, PAINT.void);
  sallyPort(g, at(SALLY_PORT_U));
}

function window2(g, i, t, sill, head) {
  const h = head - sill, yc = (sill + head) / 2, w = 0.62;
  facePanel(g, 'glass', i, t, yc, w, h, 0.006, WHITE);
  // Sash: frame, meeting rail and muntin (1979 reproduction wood sash, painted).
  facePanel(g, 'paint', i, t, head - 0.03, w, 0.06, 0.016, PAINT.sash);
  facePanel(g, 'paint', i, t, sill + 0.03, w, 0.06, 0.016, PAINT.sash);
  facePanel(g, 'paint', i, t, yc, w, 0.05, 0.016, PAINT.sash);
  facePanel(g, 'paint', i, t, yc, 0.04, h, 0.016, PAINT.sash);
  facePanel(g, 'paint', i, t, yc, 0.05, h, 0.016, PAINT.sash, { du: -w / 2 + 0.025 });
  facePanel(g, 'paint', i, t, yc, 0.05, h, 0.016, PAINT.sash, { du: w / 2 - 0.025 });
  // Shallow brick arch above, granite sill below.
  facePanel(g, 'brick', i, t, head + 0.12, w + 0.36, 0.24, 0.012, tint(0.68));
  facePanel(g, 'granite', i, t, sill - 0.06, w + 0.2, 0.12, 0.07, tint(0.95));
}

function sallyPort(g, t) {
  const i = 11;
  // Classical surround (HABS photo 16): brick pilasters on granite bases with granite capitals,
  // a granite architrave, a brick frieze and a deep granite cornice, 5.9 m wide; the second-tier
  // windows sit on the cornice.
  for (const du of [-2.25, 2.25]) {
    facePanel(g, 'granite', i, t, 0.3, 0.84, 0.6, 0.26, tint(0.95), { du });
    facePanel(g, 'brick', i, t, 2.35, 0.7, 3.5, 0.22, tint(0.78), { du });
    facePanel(g, 'granite', i, t, 4.22, 0.9, 0.26, 0.28, tint(1), { du });
  }
  facePanel(g, 'granite', i, t, 4.47, 5.4, 0.24, 0.25, tint(0.97));
  facePanel(g, 'brick', i, t, 4.75, 5.3, 0.32, 0.23, tint(0.72));
  facePanel(g, 'granite', i, t, 5.06, 5.9, 0.3, 0.42, tint(1));
  // The infill between the pilasters, a shade darker, frames the doorway.
  facePanel(g, 'brick', i, t, 2.1, 3.8, 4.2, 0.03, tint(0.86));
  // Doors (pair, 4 ft 10 in. x 9 ft 4 in. each) under a segmental brick arch with granite spring stones and keystone.
  const a = OUTLINE[11], b = OUTLINE[12], c = lerp2(a, b, t), dir = unit2(a, b), out = outward(a, b);
  const p = (s, d) => [c[0] + dir[0] * s + out[0] * d, c[1] + dir[1] * s + out[1] * d];
  const portal = (s, y, proud) => { const [u,v] = p(s,proud); return L(u,y,v); };
  const front = D(...out);
  facePanel(g, 'paint', i, t, 1.42, 2.95, 2.84, 0.064, PAINT.wood);
  for (let du = -1.32; du < 1.43; du += 0.18) {
    facePanel(g, 'paint', i, t, 1.42, 0.017, 2.81, 0.073, colour(0x382c24), { du });
  }
  // The small passage door is set into the left leaf. Its sill meets the stone threshold.
  facePanel(g, 'paint', i, t, 0.8, 0.68, 1.27, 0.077, PAINT.iron, { du: -0.66 });
  facePanel(g, 'paint', i, t, 0.8, 0.59, 1.19, 0.080, colour(0x695348), { du: -0.66 });
  for (const du of [-0.72,0.72]) {
    facePanel(g, 'paint', i, t, 0.19, 1.41, 0.13, 0.085, PAINT.iron, { du });
    facePanel(g, 'paint', i, t, 1.38, 0.56, 0.07, 0.085, PAINT.iron, { du: du * 0.46 });
  }
  // HABS CA-1239-16 shows a shallow segmental arch, with a pale inset over the door,
  // radiating brick voussoirs and a tapered granite keystone under the cornice.
  const segments = 15;
  for (let j = 0; j < segments; j++) {
    const half = 1.51, rise = 0.64, spring = 2.84;
    const arch = (fraction, band, proud) => {
      const angle = Math.PI * fraction;
      return portal(-Math.cos(angle) * (half + band), spring + Math.sin(angle) * (rise + band), proud);
    };
    const start = j / segments, end = (j + 1) / segments;
    const x0 = -half * Math.cos(Math.PI * start), x1 = -half * Math.cos(Math.PI * end);
    g.quad('paint', portal(x0, spring - 0.035, 0.067), portal(x1, spring - 0.035, 0.067),
      arch(end,0,0.067), arch(start,0,0.067), front, null, colour(0xb5a495));
    const keystone = j === Math.floor(segments / 2);
    const gap = 0.0025, band = keystone ? 0.46 : 0.33, proud = keystone ? 0.135 : 0.109;
    g.quad(keystone ? 'granite' : 'brick', arch(start+gap,0,proud), arch(end-gap,0,proud),
      arch(end-gap,band,proud), arch(start+gap,band,proud), front,
      [[0,0],[0.3,0],[0.3,band],[0,band]], tint(keystone ? 1 : 0.80 + (j % 3) * 0.045));
  }
  for (const du of [-1.66, 1.66]) facePanel(g, 'granite', i, t, 2.85, 0.4, 0.36, 0.12, tint(0.97), { du });
  // The ramp down to the door (1:8) between low cheek walls.
  const r = [p(-1.8, 0), p(1.8, 0), p(1.8, 3.0), p(-1.8, 3.0)];
  g.quad('concrete', L(r[0][0], 0.02, r[0][1]), L(r[1][0], 0.02, r[1][1]), L(r[2][0], 0.38, r[2][1]), L(r[3][0], 0.38, r[3][1]), UP, r, tint(0.95));
  for (const s of [-2.0, 2.0]) {
    const q = [p(s - 0.15, 0), p(s + 0.15, 0), p(s + 0.15, 3.0), p(s - 0.15, 3.0)];
    for (const [x, y] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
      const hgt = (k) => (k < 2 ? 0.95 : 0.4);
      const m = [(q[x][0] + q[y][0]) / 2 - (q[0][0] + q[2][0]) / 2, (q[x][1] + q[y][1]) / 2 - (q[0][1] + q[2][1]) / 2];
      g.quad('concrete', L(q[x][0], -0.3, q[x][1]), L(q[y][0], -0.3, q[y][1]), L(q[y][0], hgt(y), q[y][1]), L(q[x][0], hgt(x), q[x][1]), D(m[0], m[1]), null, tint(0.9));
    }
    g.quad('concrete', L(q[0][0], 0.95, q[0][1]), L(q[1][0], 0.95, q[1][1]), L(q[2][0], 0.4, q[2][1]), L(q[3][0], 0.4, q[3][1]), UP, q, tint(0.9));
  }
}

// ---------- the parade: arcades, gallery, floor ----------

const TIER_TOPS = [LEVELS.tiers[1], LEVELS.tiers[2], LEVELS.barbette];
const paradeSign = signedArea(PARADE) > 0 ? 1 : -1;
/** Plan normal of a parade edge pointing into the courtyard. */
const intoParade = (a, b) => { const [eu, ev] = unit2(a, b); return [-ev * paradeSign, eu * paradeSign]; };

/** Openings along a face of length `length`, around an optional stair tower at s = towerS. */
function layoutOpenings(length, towerS = null, r = 2.6, { wide = 3.3, pier = 1.3, narrow = 1.5, margin = 0.9 } = {}) {
  const fill = (s0, s1) => {
    const span = s1 - s0, n = Math.floor((span + pier - margin * 2 + 0.01) / (wide + pier));
    if (n < 1) return span >= narrow + 0.5 ? [{ s: (s0 + s1) / 2, w: Math.min(narrow, span - 0.5), narrow: true }] : [];
    const pitch = (span - margin * 2 + pier) / n, w = Math.min(wide, pitch - pier);
    return Array.from({ length: n }, (_, k) => ({ s: s0 + margin - pier / 2 + pitch * (k + 0.5), w, narrow: false }));
  };
  if (towerS === null) return fill(0, length);
  const out = [], gapL = towerS - r - 0.35, gapR = towerS + r + 0.35;
  // A 5 ft opening on each side of the tower (HSR, west lighthouse face), then full casemates.
  out.push({ s: gapL - narrow / 2, w: narrow, narrow: true }, { s: gapR + narrow / 2, w: narrow, narrow: true });
  out.push(...fill(0, gapL - narrow - 0.9), ...fill(gapR + narrow + 0.9, length));
  return out.sort((x, y) => x.s - y.s);
}

/** Arch outline from the left jamb's spring to the right jamb's spring, in (s, y). */
function archPoints(s, w, floor, tier, narrow) {
  const crownWide = [3.0, 3.0, 3.8][tier];
  const pts = [];
  if (tier === 2 || narrow) {
    // Round arches; narrow openings keep the wide arches' crown (HSR, west lighthouse face).
    const rad = w / 2, cy = floor + crownWide - rad, steps = 10;
    for (let k = 0; k <= steps; k++) { const a = Math.PI - (k / steps) * Math.PI; pts.push([s + Math.cos(a) * rad, cy + Math.sin(a) * rad]); }
    return { pts, spring: cy };
  }
  const rise = 0.55, spring = floor + crownWide - rise, half = w / 2;
  const R = (half * half + rise * rise) / (2 * rise), cy = spring + rise - R, a0 = Math.asin(half / R), steps = 8;
  for (let k = 0; k <= steps; k++) { const a = -a0 + (2 * a0 * k) / steps; pts.push([s + Math.sin(a) * R, cy + Math.cos(a) * R]); }
  return { pts, spring };
}

function arcadeFace(g, A, B, towerS, stats, layout = {}) {
  const length = len2(A, B), dir = unit2(A, B), into = intoParade(A, B), hint = D(into[0], into[1]);
  const at = (s, y, d = 0) => L(A[0] + dir[0] * s + into[0] * d, y, A[1] + dir[1] * s + into[1] * d);
  const openings = layoutOpenings(length, towerS, 2.6, layout);
  const depth = 3.0;
  for (let tier = 0; tier < 3; tier++) {
    const y0 = LEVELS.tiers[tier], y1 = TIER_TOPS[tier], key = tier === 0 ? 'ashlar' : 'brick';
    const contour = [[0, y0]], arches = [];
    for (const o of openings) {
      const w = tier === 2 && !o.narrow ? Math.min(o.w, 3.4) : o.w;
      const { pts, spring } = archPoints(o.s, w, y0, tier, o.narrow);
      arches.push({ o, w, pts, spring });
      contour.push([o.s - w / 2, y0], ...pts, [o.s + w / 2, y0]);
    }
    contour.push([length, y0], [length, y1], [0, y1]);
    const shape = contour.map(([s, y]) => new THREE.Vector2(s, y));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(shape, [])) {
      const p = [contour[i], contour[j], contour[k]];
      g.tri(key, at(p[0][0], p[0][1]), at(p[1][0], p[1][1]), at(p[2][0], p[2][1]), hint, p, tier === 0 ? tint(0.97) : weather(false));
    }
    for (const { o, w, pts, spring } of arches) {
      const dark = tint(0.42), sl = o.s - w / 2, sr = o.s + w / 2;
      // Jambs, soffit, floor and the back wall of the casemate behind the opening.
      g.quad(key, at(sl, y0), at(sl, y0, -depth), at(sl, spring, -depth), at(sl, spring), D(dir[0], dir[1]), [[0, y0], [depth, y0], [depth, spring], [0, spring]], dark);
      g.quad(key, at(sr, y0), at(sr, y0, -depth), at(sr, spring, -depth), at(sr, spring), D(-dir[0], -dir[1]), [[0, y0], [depth, y0], [depth, spring], [0, spring]], dark);
      for (let k = 0; k + 1 < pts.length; k++) {
        const p0 = pts[k], p1 = pts[k + 1], mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
        // The soffit faces the opening: toward the arch's centre line and down.
        const ds = o.s - mid[0], dy = spring - mid[1] - 0.001, hd = D(dir[0] * ds, dir[1] * ds);
        g.quad('brick', at(p0[0], p0[1]), at(p1[0], p1[1]), at(p1[0], p1[1], -depth), at(p0[0], p0[1], -depth),
          [hd[0], dy, hd[2]], [[p0[0], 0], [p1[0], 0], [p1[0], depth], [p0[0], depth]], tint(0.36));
      }
      const crown = Math.max(...pts.map((p) => p[1]));
      g.quad('brick', at(sl, y0, -depth), at(sr, y0, -depth), at(sr, crown, -depth), at(sl, crown, -depth), hint, [[sl, y0], [sr, y0], [sr, crown], [sl, crown]], tint(0.3));
      g.quad('concrete', at(sl, y0 + 0.01), at(sr, y0 + 0.01), at(sr, y0 + 0.01, -depth), at(sl, y0 + 0.01, -depth), UP, [[sl, 0], [sr, 0], [sr, depth], [sl, depth]], tint(0.55));
      if (tier > 0) railPanel(g, at(sl, y0, 0.04), at(sr, y0, 0.04), 0.95, PAINT.iron, hint);
      stats.casemateOpenings++;
    }
    // Granite floor band (the slab edge) and, at the top, the coping.
    if (tier > 0) faceBand(g, 'granite', A, B, into, y0 - 0.22, y0 + 0.04, 0.08);
  }
  faceBand(g, 'granite', A, B, into, LEVELS.barbette - 0.28, LEVELS.barbette + 0.04, 0.12);
  railPanel(g, at(0, LEVELS.barbette + 0.04, -0.2), at(length, LEVELS.barbette + 0.04, -0.2), 0.95, PAINT.iron, hint);
}

/** A band along a straight face, `proud` into the parade. */
function faceBand(g, key, A, B, into, y0, y1, proud) {
  const oa = [A[0] + into[0] * proud, A[1] + into[1] * proud], ob = [B[0] + into[0] * proud, B[1] + into[1] * proud];
  g.wall(key, oa, ob, y0, y1, into, { col: tint(0.97) });
  g.quad(key, L(A[0], y1, A[1]), L(B[0], y1, B[1]), L(ob[0], y1, ob[1]), L(oa[0], y1, oa[1]), UP, [A, B, ob, oa], tint(0.97));
  g.quad(key, L(A[0], y0, A[1]), L(B[0], y0, B[1]), L(ob[0], y0, ob[1]), L(oa[0], y0, oa[1]), DOWN, null, tint(0.8));
}

/** A honeycomb railing panel between two local points at its foot, `h` tall. */
function railPanel(g, a, b, h, col, hint) {
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
  g.quad('rail', a, b, [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]], hint, [[0, 0], [l, 0], [l, h], [0, h]], col);
}

function gallery(g, stats) {
  const [pa, pb] = PARADE, u0 = pa[0], u1 = pb[0], wallV = GALLERY_V, colV = GORGE_V - 0.1;
  const into = [0, 1];
  // Barracks wall (gorge side of the parade), up to the raised gorge deck.
  g.wall('brick', [u0, wallV], [u1, wallV], 0, LEVELS.gorgeDeck, into, { col: weather(false), step: 3.2 });
  // The gallery's end walls.
  g.wall('brick', [u0, wallV], [u0, GORGE_V], 0, LEVELS.gorgeDeck, [1, 0], { col: tint(0.85) });
  g.wall('brick', [u1, GORGE_V], [u1, wallV], 0, LEVELS.gorgeDeck, [-1, 0], { col: tint(0.85) });
  // Columns: 10 ft on centre, 12 ft apart at the sally port (HSR, southeast courtyard face).
  const cols = [];
  for (let k = 0; ; k++) { const u = SALLY_PORT_U - 1.83 - 3.05 * k; if (u < u0 + 0.9) break; cols.push(u); }
  for (let k = 0; ; k++) { const u = SALLY_PORT_U + 1.83 + 3.05 * k; if (u > u1 - 0.9) break; cols.push(u); }
  cols.sort((x, y) => x - y);
  const levels = [0, LEVELS.tiers[1], LEVELS.tiers[2]], tops = [LEVELS.tiers[1] - 0.25, LEVELS.tiers[2] - 0.25, 11.7];
  for (const u of cols) {
    for (let t = 0; t < 3; t++) {
      g.prism('paint', u, colV, 0.085, 8, levels[t] + (t === 0 ? 0.15 : 0), tops[t], { cols: PAINT.sash, top: false });
      // Modified Corinthian capital, flaring up to the beam.
      g.prism('paint', u, colV, 0.09, 8, tops[t] - 0.2, tops[t], { cols: PAINT.sash, rTop: 0.17 });
    }
    g.box('granite', u, colV, [1, 0], 0.2, 0.2, 0, 0.15, tint(0.95));
  }
  stats.galleryColumns = cols.length;
  // Balconies at the second and third tiers: slate floor, brick-vault soffit, painted iron fascia and railing.
  for (const y of [LEVELS.tiers[1], LEVELS.tiers[2]]) {
    const ring = [[u0, wallV], [u1, wallV], [u1, GORGE_V + 0.05], [u0, GORGE_V + 0.05]];
    g.flat('paint', ring, y, UP, PAINT.slate);
    g.flat('brick', ring, y - 0.25, DOWN, tint(0.7));
    g.wall('paint', [u0, GORGE_V + 0.05], [u1, GORGE_V + 0.05], y - 0.25, y, into, { col: PAINT.sash });
    railPanel(g, L(u0, y, GORGE_V), L(u1, y, GORGE_V), 0.95, PAINT.sash, D(0, 1));
  }
  // Shed roof over the third-tier balcony, sloping out to the balcony face.
  const r = [[u0, wallV], [u1, wallV], [u1, GORGE_V + 0.25], [u0, GORGE_V + 0.25]];
  g.quad('paint', L(r[0][0], 12.5, r[0][1]), L(r[1][0], 12.5, r[1][1]), L(r[2][0], 11.85, r[2][1]), L(r[3][0], 11.85, r[3][1]), UP, null, PAINT.roof);
  g.quad('paint', L(r[0][0], 12.42, r[0][1]), L(r[1][0], 12.42, r[1][1]), L(r[2][0], 11.77, r[2][1]), L(r[3][0], 11.77, r[3][1]), DOWN, null, tint(0.5));
  g.wall('paint', [u0, GORGE_V + 0.25], [u1, GORGE_V + 0.25], 11.6, 11.85, into, { col: PAINT.roof });
  // Walkway railing on the gorge deck above the gallery.
  railPanel(g, L(u0, LEVELS.gorgeDeck, wallV + 0.05), L(u1, LEVELS.gorgeDeck, wallV + 0.05), 0.95, PAINT.iron, D(0, 1));
  // Doors and windows centred between the columns; the inner gates at the sally port.
  const bays = [];
  for (let k = 0; k + 1 < cols.length; k++) bays.push((cols[k] + cols[k + 1]) / 2);
  for (const [k, u] of bays.entries()) {
    const sally = Math.abs(u - SALLY_PORT_U) < 0.5;
    for (let t = 0; t < 3; t++) {
      const y = levels[t], door = sally ? false : (k + t) % 3 === 0;
      if (sally && t === 0) {
        gWallPanel(g, u, wallV, 0.02, 2.9, 0, 3.3, PAINT.void);
        g.quad('rail', L(u - 1.45, 0, wallV + 0.05), L(u + 1.45, 0, wallV + 0.05), L(u + 1.45, 3.1, wallV + 0.05), L(u - 1.45, 3.1, wallV + 0.05), D(0, 1), [[0, 0], [2.9, 0], [2.9, 3.1], [0, 3.1]], PAINT.wood);
        continue;
      }
      if (door) gWallPanel(g, u, wallV, 0.015, 1.1, y, y + 2.35, PAINT.wood);
      else {
        gWallPanel(g, u, wallV, 0.01, 1.0, y + 0.9, y + 2.75, PAINT.void);
        gWallPanel(g, u, wallV, 0.014, 1.06, y + 0.86, y + 0.92, PAINT.sash);
        gWallPanel(g, u, wallV, 0.014, 1.06, y + 1.8, y + 1.86, PAINT.sash);
        gWallPanel(g, u, wallV, 0.014, 0.05, y + 0.9, y + 2.75, PAINT.sash);
      }
    }
  }
  // Iron gallery stairway at the east end (two flights).
  for (let t = 0; t < 2; t++) {
    const y0 = levels[t], y1 = levels[t + 1], ua = u1 - 0.6, ub = u1 - 4.8, v0 = wallV + 0.3, v1 = wallV + 1.4;
    g.quad('paint', L(ua, y0, v0), L(ua, y0, v1), L(ub, y1, v1), L(ub, y1, v0), UP, null, PAINT.sash);
    g.quad('paint', L(ua, y0 - 0.2, v0), L(ua, y0 - 0.2, v1), L(ub, y1 - 0.2, v1), L(ub, y1 - 0.2, v0), DOWN, null, PAINT.sash);
    g.quad('rail', L(ua, y0, v1), L(ub, y1, v1), L(ub, y1 + 0.9, v1), L(ua, y0 + 0.9, v1), D(0, 1), [[0, 0], [4.2, 0], [4.2, 0.9], [0, 0.9]], PAINT.sash);
  }
}

/** A rectangle on the barracks wall (v = const, facing +v). */
function gWallPanel(g, u, v, proud, w, y0, y1, col) {
  g.quad('paint', L(u - w / 2, y0, v + proud), L(u + w / 2, y0, v + proud), L(u + w / 2, y1, v + proud), L(u - w / 2, y1, v + proud), D(0, 1), null, col);
}

function paradeFloor(g) {
  const [pa, pb, pc, pd, pe, pf] = PARADE;
  const ring = [[pa[0], GALLERY_V], [pb[0], GALLERY_V], pb, pc, pd, pe, pf, pa];
  g.flat('concrete', ring, 0.01, UP, tint(1.04));
  const c = [44, 26];
  g.flat('paint', [[c[0] - 0.3, c[1] - 0.3], [c[0] + 0.3, c[1] - 0.3], [c[0] + 0.3, c[1] + 0.3], [c[0] - 0.3, c[1] + 0.3]], 0.016, UP, PAINT.iron);
  // Shot furnace (heated shot for the guns), brick, beside the channel casemates.
  g.box('brick', 64.1, 34.4, [1, 0], 2.6, 1.15, 0, 2.4, weather(false));
  g.box('brick', 66.2, 34.4, [1, 0], 0.38, 0.38, 2.4, 4.2, tint(0.85));
  g.box('paint', 61.6, 34.4, [1, 0], 0.03, 0.45, 0.3, 1.1, PAINT.iron);
}

// ---------- barbette tier ----------

function decks(g) {
  const [pa, pb, pc, pd, pe, pf] = PARADE;
  const gorge = detourOnCut(clipRingV(INNER, GORGE_V, 'below'), GORGE_V, [[pa[0], GORGE_V], [pa[0], GALLERY_V], [pb[0], GALLERY_V], [pb[0], GORGE_V]]);
  const main = detourOnCut(clipRingV(INNER, GORGE_V, 'above'), GORGE_V, [pa, pf, pe, pd, pc, pb]);
  // Weathered concrete over the old grass terreplein, darker than the parade's.
  g.flat('concrete', gorge, LEVELS.gorgeDeck, UP, (p) => tint(0.74 + (noise(p[0] / 6, p[2] / 6) - 0.5) * 0.12));
  g.flat('concrete', main, LEVELS.barbette, UP, (p) => tint(0.74 + (noise(p[0] / 6, p[2] / 6) - 0.5) * 0.12));
  // Where the raised gorge deck drops to the seaward deck (outside the gallery).
  const cut = clipRingV(INNER, GORGE_V, 'above').filter((p) => Math.abs(p[1] - GORGE_V) < 1e-6).map((p) => p[0]).sort((x, y) => x - y);
  if (cut.length === 2) {
    g.wall('brick', [cut[0], GORGE_V], [pa[0], GORGE_V], LEVELS.barbette, LEVELS.gorgeDeck, [0, 1], { col: tint(0.85) });
    g.wall('brick', [pb[0], GORGE_V], [cut[1], GORGE_V], LEVELS.barbette, LEVELS.gorgeDeck, [0, 1], { col: tint(0.85) });
  }
  return { gorge, main };
}

function barbetteDetail(g, deckRings, stats) {
  // 25 circular gun platforms (15 ft brick circles with an 11.5 ft granite octagon) behind the seaward parapets.
  const path = insetRing(OUTLINE, LEVELS.parapetThick + 2.45), spots = [];
  let walked = 0, next = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[i], b = path[(i + 1) % path.length], l = len2(a, b);
    for (; next < walked + l; next += 1.0) {
      const p = lerp2(a, b, (next - walked) / l);
      const clear = p[1] > GORGE_V + 1.5 && pointInRing(deckRings.main, p[0], p[1]) && ringDistance(deckRings.main, p[0], p[1]) > 2.0
        && STAIR_TOWERS.every((t) => Math.hypot(p[0] - t.u, p[1] - t.v) > t.r + 2.6)
        && spots.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 5.6);
      if (clear) spots.push(p);
    }
    walked += l;
  }
  for (const [u, v] of spots.slice(0, 25)) {
    g.prism('brick', u, v, 2.29, 16, LEVELS.barbette, LEVELS.barbette + 0.36, { cols: tint(0.8) });
    g.prism('granite', u, v, 1.75, 8, LEVELS.barbette + 0.36, LEVELS.barbette + 0.5, { cols: tint(0.92), phase: Math.PI / 8 });
    g.box('paint', u, v, [1, 0], 0.12, 0.12, LEVELS.barbette + 0.5, LEVELS.barbette + 0.6, PAINT.rust);
  }
  stats.gunPlatforms = Math.min(25, spots.length);
  // Eleven square 32-pounder pads on the raised gorge deck, and the barracks' clay chimney pots.
  for (let k = 0; k < 11; k++) {
    const u = 8 + k * 5.4, v = LEVELS.parapetThick + 1.0;
    g.box('brick', u, v, [1, 0], 1.07, 0.84, LEVELS.gorgeDeck, LEVELS.gorgeDeck + 0.5, tint(0.8));
    g.box('granite', u, v, [1, 0], 0.3, 0.3, LEVELS.gorgeDeck + 0.5, LEVELS.gorgeDeck + 0.56, tint(0.95));
  }
  for (let set = 0; set < 10; set++) {
    for (let k = 0; k < 3; k++) {
      const u = 10.5 + set * 5.4 + (k - 1) * 0.42, v = 4.4;
      g.prism('paint', u, v, 0.15, 8, LEVELS.gorgeDeck, LEVELS.gorgeParapet + 0.45, { cols: PAINT.clay, rTop: 0.13 });
    }
  }
  // WWII searchlight shelter (concrete, 12 x 18 x 10 ft) beside the stair #1 penthouse.
  const s1 = STAIR_TOWERS[0], sl = [s1.u - 6.6, s1.v + 6.0], dirW = unit2(OUTLINE[10], OUTLINE[9]);
  g.box('concrete', sl[0], sl[1], dirW, 2.74, 1.83, LEVELS.barbette, LEVELS.barbette + 3.05, tint(0.82));
}

// ---------- towers, penthouses, the light ----------

function stairTowers(g) {
  const centre = PARADE.reduce((s, p) => [s[0] + p[0] / PARADE.length, s[1] + p[1] / PARADE.length], [0, 0]);
  for (const t of STAIR_TOWERS) {
    const deck = deckAt(t.u, t.v), top = deck + 0.25;
    // An octagon face, not a corner, toward the parade.
    const face = Math.atan2(centre[1] - t.v, centre[0] - t.u), phase = face - Math.PI / 8;
    g.prism('ashlar', t.u, t.v, t.r, 8, 0, LEVELS.tiers[1], { phase, top: false });
    g.prism('brick', t.u, t.v, t.r, 8, LEVELS.tiers[1], top - 0.25, { phase, top: false, cols: weather(false) });
    for (const y of [LEVELS.tiers[1], LEVELS.tiers[2]]) g.prism('granite', t.u, t.v, t.r + 0.07, 8, y - 0.2, y + 0.05, { phase });
    g.prism('granite', t.u, t.v, t.r + 0.1, 8, top - 0.25, top, { phase });
    // Doors and slit windows on the parade face.
    const fu = Math.cos(face), fv = Math.sin(face), apo = t.r * Math.cos(Math.PI / 8);
    const at = (d, y) => [t.u + fu * (apo + d), y, t.v + fv * (apo + d)];
    const side = [-fv, fu];
    const panel = (w, y0, y1, d, col) => {
      const c = at(d, 0), p = (sa, y) => L(c[0] + side[0] * sa * w / 2, y, c[2] + side[1] * sa * w / 2);
      g.quad('paint', p(-1, y0), p(1, y0), p(1, y1), p(-1, y1), D(fu, fv), null, col);
    };
    if (t.id !== 'stair-1') {
      panel(1.4, 0.3, 2.45, 0.02, PAINT.wood);
      panel(0.04, 0.3, 2.45, 0.03, PAINT.iron);
      g.box('granite', t.u + fu * (apo + 0.35), t.v + fv * (apo + 0.35), [side[0], side[1]], 0.9, 0.35, 0, 0.3, tint(0.95));
    }
    for (const y of [5.2, 9.4]) panel(0.38, y, y + 0.85, 0.01, PAINT.void);
    if (t.top === 'penthouse') penthouse(g, t.u, t.v, top, t.sides ?? 9);
  }
}

function penthouse(g, u, v, base, sides) {
  g.prism('paint', u, v, 2.1, sides, base, base + 2.4, { cols: PAINT.siding, top: false });
  g.cone('paint', u, v, 2.35, sides, base + 2.4, base + 3.35, PAINT.shingle);
  g.prism('paint', u, v, 2.36, sides, base + 2.32, base + 2.42, { cols: PAINT.white, top: false });
  for (let k = 0; k < sides; k += 3) {
    const a = (k / sides) * Math.PI * 2 + Math.PI / sides, c = [u + Math.cos(a) * 2.06, v + Math.sin(a) * 2.06];
    const side = [-Math.sin(a), Math.cos(a)], p = (sa, y) => L(c[0] + side[0] * sa * 0.38, y, c[1] + side[1] * sa * 0.38);
    g.quad('glass', p(-1, base + 1.0), p(1, base + 1.0), p(1, base + 2.0), p(-1, base + 2.0), D(Math.cos(a), Math.sin(a)), null, WHITE);
  }
}

/** Fort Point Light (1864): a white six-legged iron tower, watch room, gallery and lantern, 27 ft. */
function lighthouse(g) {
  const { u, v, base } = LIGHTHOUSE, legs = 6, phase = Math.PI / 6;
  const ring = (r, k) => { const a = phase + (k / legs) * Math.PI * 2; return [u + Math.cos(a) * r, v + Math.sin(a) * r]; };
  g.prism('paint', u, v, 1.75, legs, base, base + 0.15, { cols: PAINT.iron, phase });
  const yLeg0 = base + 0.15, yMid = base + 1.85, yRoom = base + 3.45;
  for (let k = 0; k < legs; k++) {
    const a0 = ring(1.55, k), a1 = ring(1.08, k), m0 = ring(1.315, k), b0 = ring(1.55, k + 1), bm = ring(1.315, k + 1), b1 = ring(1.08, k + 1);
    g.beam('paint', [a0[0], yLeg0, a0[1]], [a1[0], yRoom, a1[1]], 0.1, PAINT.white);
    // Two tiers of X bracing and the rings.
    g.beam('paint', [a0[0], yLeg0 + 0.1, a0[1]], [bm[0], yMid, bm[1]], 0.045, PAINT.white);
    g.beam('paint', [b0[0], yLeg0 + 0.1, b0[1]], [m0[0], yMid, m0[1]], 0.045, PAINT.white);
    g.beam('paint', [m0[0], yMid, m0[1]], [b1[0], yRoom, b1[1]], 0.045, PAINT.white);
    g.beam('paint', [bm[0], yMid, bm[1]], [a1[0], yRoom, a1[1]], 0.045, PAINT.white);
    g.beam('paint', [m0[0], yMid, m0[1]], [bm[0], yMid, bm[1]], 0.05, PAINT.white);
  }
  // Central stair column.
  g.prism('paint', u, v, 0.22, 8, yLeg0, yRoom, { cols: PAINT.iron, top: false });
  // Watch room: white, tapering, with a door and a window.
  const yGallery = base + 5.65;
  g.prism('paint', u, v, 1.18, legs, yRoom, yGallery, { cols: PAINT.white, rTop: 0.95, phase, bottom: true });
  for (const [k, y0, y1] of [[0, yRoom + 0.15, yRoom + 1.9], [3, yRoom + 0.9, yRoom + 1.6]]) {
    const a = phase + ((k + 0.5) / legs) * Math.PI * 2, c = [u + Math.cos(a) * 1.08, v + Math.sin(a) * 1.08], side = [-Math.sin(a), Math.cos(a)];
    const p = (sa, y) => L(c[0] + side[0] * sa * 0.32, y, c[1] + side[1] * sa * 0.32);
    g.quad('paint', p(-1, y0), p(1, y0), p(1, y1), p(-1, y1), D(Math.cos(a), Math.sin(a)), null, k === 0 ? PAINT.iron : PAINT.lantern);
  }
  // Gallery deck and rail.
  g.prism('paint', u, v, 1.42, legs, yGallery, yGallery + 0.12, { cols: PAINT.white, phase, bottom: true });
  for (let k = 0; k < legs; k++) {
    const a = ring(1.38, k), b = ring(1.38, k + 1);
    g.beam('paint', [a[0], yGallery + 0.12, a[1]], [a[0], yGallery + 1.0, a[1]], 0.035, PAINT.iron);
    g.beam('paint', [a[0], yGallery + 1.0, a[1]], [b[0], yGallery + 1.0, b[1]], 0.035, PAINT.iron);
    g.beam('paint', [a[0], yGallery + 0.55, a[1]], [b[0], yGallery + 0.55, b[1]], 0.02, PAINT.iron);
  }
  // Lantern: glazed panes between dark astragals, a domed roof, ventilator ball and finial.
  const yLantern = yGallery + 0.12, yRoof = yLantern + 1.33;
  g.prism('paint', u, v, 0.84, legs, yLantern, yLantern + 0.32, { cols: PAINT.lantern, phase });
  g.prism('lantern', u, v, 0.78, legs, yLantern + 0.32, yRoof, { phase, top: false });
  for (let k = 0; k < legs; k++) {
    const a = ring(0.8, k);
    g.beam('paint', [a[0], yLantern + 0.32, a[1]], [a[0], yRoof, a[1]], 0.05, PAINT.lantern);
  }
  g.cone('paint', u, v, 0.98, legs, yRoof, yRoof + 0.62, PAINT.lantern, phase);
  g.prism('paint', u, v, 0.17, 8, yRoof + 0.62, yRoof + 0.86, { cols: PAINT.lantern, rTop: 0.1 });
  g.beam('paint', [u, yRoof + 0.86, v], [u, LIGHTHOUSE.top, v], 0.03, PAINT.lantern);
}

function flagpole(g) {
  const { u, v, base, top } = FLAGPOLE;
  g.prism('paint', u, v, 0.11, 8, base, top - 0.2, { cols: PAINT.white, rTop: 0.05, top: false });
  g.prism('paint', u, v, 0.12, 8, top - 0.2, top, { cols: PAINT.gold, rTop: 0.05 });
  for (const y of [LEVELS.tiers[2] + 0.4, LEVELS.barbette + 0.5]) g.box('paint', u, v, [1, 0], 0.16, 0.16, y, y + 0.08, PAINT.iron);
}

// ---------- assembly ----------

let shared = null;
/** One set of materials and textures for every fort instance in the page. */
export function fortPointMaterials() {
  if (shared) return shared;
  const brick = brickTextures(), granite = graniteTexture(), ashlar = ashlarTexture(), concrete = concreteTexture(), rail = railTexture();
  const std = (name, o) => new THREE.MeshStandardMaterial({ name: `fort-point:${name}`, vertexColors: true, ...o });
  shared = {
    textures: [brick.map, brick.normalMap, granite, ashlar, concrete, rail],
    brick: std('brick', { map: brick.map, normalMap: brick.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.9, metalness: 0 }),
    granite: std('granite', { map: granite, roughness: 0.78, metalness: 0 }),
    ashlar: std('ashlar', { map: ashlar, roughness: 0.82, metalness: 0 }),
    concrete: std('concrete', { map: concrete, roughness: 0.93, metalness: 0 }),
    paint: std('paint', { roughness: 0.62, metalness: 0.08 }),
    glass: std('glass', { color: 0x2b3438, roughness: 0.12, metalness: 0.5 }),
    lantern: std('lantern-glass', { color: 0x46575c, roughness: 0.05, metalness: 0.65, emissive: 0x000000 }),
    rail: std('railing', { alphaMap: rail, alphaTest: 0.5, alphaToCoverage: true, transparent: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.2 }),
  };
  return shared;
}

/** Dispose the shared materials and textures (after every fort model is gone). */
export function disposeFortPointMaterials() {
  if (!shared) return;
  for (const [k, m] of Object.entries(shared)) if (k !== 'textures') m.dispose();
  for (const t of shared.textures) t.dispose();
  shared = null;
}

/**
 * Build the fort. Returns a THREE.Group named 'landmark:fort-point' at the gorge's south-west
 * corner (FRAME.origin) and FLOOR_Y; position it there in world space (render.js does).
 * userData: { id, name, stats } with triangle and element counts for QA.
 */
export function createFortPointModel({ materials = fortPointMaterials() } = {}) {
  const g = new Builder(), stats = { casemateOpenings: 0, embrasures: 0, galleryColumns: 0, gunPlatforms: 0 };
  enceinte(g);
  quoins(g);
  stats.embrasures = embrasures(g);
  gorgeFront(g);
  const deckRings = decks(g);
  const [pa, pb, pc, pd, pe, pf] = PARADE;
  const along = (A, B, t) => { const d = unit2(A, B); return (t.u - A[0]) * d[0] + (t.v - A[1]) * d[1]; };
  arcadeFace(g, pb, pc, along(pb, pc, STAIR_TOWERS[2]), stats);
  arcadeFace(g, pc, pd, null, stats, { margin: 1.6 });
  arcadeFace(g, pd, pe, along(pd, pe, STAIR_TOWERS[1]), stats);
  arcadeFace(g, pe, pf, null, stats, { wide: 1.6, pier: 1.0 });
  arcadeFace(g, pf, pa, null, stats);
  gallery(g, stats);
  paradeFloor(g);
  barbetteDetail(g, deckRings, stats);
  stairTowers(g);
  lighthouse(g);
  flagpole(g);

  const group = new THREE.Group();
  group.name = 'landmark:fort-point';
  let triangles = 0;
  for (const [key, b] of g.buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, materials[key]);
    mesh.name = `fort-point:${key}`;
    mesh.castShadow = key !== 'glass' && key !== 'lantern';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    triangles += b.p.length / 9;
    spendLists(b, 'p', 'n', 'uv', 'c');
  }
  group.userData = { id: 'fort-point', name: 'Fort Point National Historic Site', stats: { ...stats, triangles, meshes: group.children.length } };
  return group;
}

export { FLOOR_Y };
