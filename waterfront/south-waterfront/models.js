// Original geometry for the south waterfront, built in code from the plan (plan.mjs): no files,
// no textures except the generated pier-number atlas. Parts that share a material are merged
// into one buffer per zone; repeated parts (lamps, piles, bollards, boats) are instanced.
//
// Model space for instanced parts: metres, ground at y = 0, front toward -z; an instance turns
// with rotation.y = -heading like every waterfront model.
import * as T from 'three';
import {addLawnTop} from './lawns.js';
import {GREENS} from './sites.mjs';
import { spendLists } from '../spent-lists.mjs';

export const COLORS = Object.freeze({
  concrete: [0.5, 0.49, 0.46], concreteDark: [0.4, 0.39, 0.37], paver: [0.52, 0.5, 0.47],
  fascia: [0.33, 0.3, 0.27], void: [0.05, 0.055, 0.06], seawall: [0.42, 0.41, 0.38], coping: [0.72, 0.71, 0.67],
  stucco: [0.79, 0.75, 0.65], trim: [0.86, 0.83, 0.75], tile: [0.56, 0.25, 0.17], tileDark: [0.36, 0.16, 0.11],
  opening: [0.1, 0.1, 0.11], glass: [0.16, 0.2, 0.23], shed: [0.5, 0.48, 0.44], shedBand: [0.43, 0.41, 0.38],
  door: [0.4, 0.22, 0.14], doorAlt: [0.3, 0.3, 0.31], rail: [0.36, 0.4, 0.4], lamp: [0.15, 0.34, 0.35],
  timber: [0.42, 0.33, 0.24], pile: [0.21, 0.17, 0.13], dock: [0.62, 0.6, 0.55], float: [0.7, 0.7, 0.68],
  canopy: [0.84, 0.85, 0.85], rock: [0.33, 0.31, 0.29], steel: [0.55, 0.58, 0.6], grass: [0.27, 0.43, 0.2], grass2: [0.33, 0.49, 0.24],
  rubble: [0.38, 0.36, 0.33], flagPole: [0.88, 0.88, 0.86],
});

/** Collects triangles with per-vertex normal and colour. */
export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; }
  get triangles() { return this.p.length / 9; }
  tri(a, b, c, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz);
    if (L < 1e-9) return;
    nx /= L; ny /= L; nz /= L;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  }
  /** Quad a b c d, counter-clockwise seen from its front. */
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  /** An oriented box: centre (x, y bottom, z), size (w along the heading's right, h, d along it). */
  box(x, y, z, w, h, d, heading, col, faces = 'all') {
    const s = Math.sin(heading), c = Math.cos(heading);
    // Local +x (right) = (cos, sin) in x/z for heading measured clockwise from north (-z).
    const P = (lx, ly, lz) => [x + lx * c - lz * s, y + ly, z + lx * s + lz * c];
    const hw = w / 2, hd = d / 2;
    const v = [P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, 0, hd), P(-hw, 0, hd), P(-hw, h, -hd), P(hw, h, -hd), P(hw, h, hd), P(-hw, h, hd)];
    this.quad(v[4], v[7], v[6], v[5], col); // top
    this.quad(v[0], v[1], v[5], v[4], col); // -z
    this.quad(v[2], v[3], v[7], v[6], col); // +z
    this.quad(v[3], v[0], v[4], v[7], col); // -x
    this.quad(v[1], v[2], v[6], v[5], col); // +x
    if (faces === 'all') this.quad(v[0], v[3], v[2], v[1], col);
  }
  /** A square-section beam between two 3-D points (rails, arms, slats). */
  beam(a, b, w, h, col) {
    const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz);
    if (L < 1e-6) return;
    const rx = (-dz / L) * w / 2, rz = (dx / L) * w / 2;
    const v = [[a[0] - rx, a[1], a[2] - rz], [a[0] + rx, a[1], a[2] + rz], [b[0] + rx, b[1], b[2] + rz], [b[0] - rx, b[1], b[2] - rz]];
    const u = v.map((q) => [q[0], q[1] + h, q[2]]);
    this.quad(u[0], u[3], u[2], u[1], col);
    this.quad(v[0], v[1], v[2], v[3], col);
    this.quad(v[1], v[2], u[2], u[1], col);
    this.quad(v[3], v[0], u[0], u[3], col);
  }
  /** An upright n-sided prism from y0 to y1 with radius r0 at the bottom and r1 at the top. */
  column(x, z, y0, y1, r0, r1, sides, col, cap = true) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const b0 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0], b1 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
      const t0 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1], t1 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
      this.quad(b1, b0, t0, t1, col);
      if (cap) this.tri([x, y1, z], t1, t0, col);
    }
  }
  /** A horizontal polygon (x/z pairs) at y, facing up or down; optional holes. */
  polygon(poly, y, col, down = false, holes = []) {
    const contour = poly.map(([x, z]) => new T.Vector2(x, z));
    const hs = holes.map((h) => h.map(([x, z]) => new T.Vector2(x, z)));
    const tris = T.ShapeUtils.triangulateShape(contour, hs);
    const all = [...poly, ...holes.flat()];
    for (const [i, j, k] of tris) {
      const a = [all[i][0], y, all[i][1]], b = [all[j][0], y, all[j][1]], c = [all[k][0], y, all[k][1]];
      // Up-facing: the normal must point to +y.
      const up = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]) < 0;
      if (up !== down) this.tri(a, b, c, col); else this.tri(a, c, b, col);
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    spendLists(this, 'p', 'n', 'c');
    return g;
  }
}

const tone = (col, k) => [col[0] * k, col[1] * k, col[2] * k];
const hashTone = (i) => 0.94 + ((Math.imul(i + 7, 2654435761) >>> 0) % 1000) / 1000 * 0.1;

// ------------------------------------------------------------------ decks and strips

/** Deck slab: top, and on water edges a fascia, an underside strip and the dark under-deck. */
export function addDeck(b, deck, waterY) {
  const { polygon, top, edges } = deck;
  const color = deck.id === 'hornblower-landing' ? [.167,.183,.202] : deck.kind === 'pier' ? COLORS.concreteDark : COLORS.paver;
  b.polygon(polygon, top, color);
  for (const e of edges) {
    const [ox, oz] = e.outward, a = e.a, c = e.b;
    const A = (p, y, inset = 0) => [p[0] - ox * inset, y, p[1] - oz * inset];
    if (!e.wet) {
      b.quad(A(a, top - 0.4), A(c, top - 0.4), A(c, top), A(a, top), COLORS.concreteDark);
      continue;
    }
    const f = top - 0.62;
    b.quad(A(a, f), A(c, f), A(c, top), A(a, top), COLORS.fascia);
    b.quad(A(a, f), A(a, f, 1.0), A(c, f, 1.0), A(c, f), COLORS.void);
    if (deck.kind === 'boarding-float') continue;
    if (deck.kind === 'finger-pier' || deck.kind === 'landing') {
      // A concrete edge beam on open piles. The slip remains visible between the columns.
      b.beam(A(a, f - 0.40, 0.5), A(c, f - 0.40, 0.5), 0.8, 0.40, COLORS.concreteDark);
    } else {
      b.quad(A(a, waterY - 0.5, 1.0), A(c, waterY - 0.5, 1.0), A(c, f, 1.0), A(a, f, 1.0), COLORS.void);
    }
  }
}

/** Promenade strip over the coarse shore: deck, seawall face, coping and an inner lip. */
export function addStrip(b, strip, waterY) {
  const { outer, inner, top } = strip, n = outer.length;
  for (let i = 1; i < n; i++) {
    const o0 = [outer[i - 1][0], top[i - 1], outer[i - 1][1]], o1 = [outer[i][0], top[i], outer[i][1]];
    const i0 = [inner[i - 1][0], top[i - 1], inner[i - 1][1]], i1 = [inner[i][0], top[i], inner[i][1]];
    const col = COLORS.paver;
    // Coping band: the outer 0.55 m raised 0.14 m.
    const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    const w0 = Math.hypot(i0[0] - o0[0], i0[2] - o0[2]) || 1, w1 = Math.hypot(i1[0] - o1[0], i1[2] - o1[2]) || 1;
    const c0 = lerp(o0, i0, 0.55 / w0), c1 = lerp(o1, i1, 0.55 / w1);
    const up = (p) => [p[0], p[1] + 0.14, p[2]];
    b.quad(c0, c1, i1, i0, col);
    b.quad(up(o0), up(o1), up(c1), up(c0), COLORS.coping);
    b.quad(c1, c0, up(c0), up(c1), COLORS.coping);
    // Seawall face from the coping to below the water.
    b.quad([o0[0], waterY - 0.5, o0[2]], [o1[0], waterY - 0.5, o1[2]], up(o1), up(o0), COLORS.seawall);
    // Inner lip down into the ground.
    b.quad(i1, [i1[0], i1[1] - 0.45, i1[2]], [i0[0], i0[1] - 0.45, i0[2]], i0, COLORS.concreteDark);
  }
  // End caps.
  for (const k of [0, n - 1]) {
    const o = [outer[k][0], top[k] + 0.14, outer[k][1]], q = [inner[k][0], top[k], inner[k][1]];
    const flip = k === 0;
    const pts = [[o[0], waterY - 0.5, o[2]], [q[0], q[1] - 0.6, q[2]], q, o];
    if (flip) b.quad(pts[0], pts[1], pts[2], pts[3], COLORS.seawall); else b.quad(pts[1], pts[0], pts[3], pts[2], COLORS.seawall);
  }
}

/** Riprap revetment from the toe grid (plan.toes): rows along the seawall, columns out to the water. */
export function addToe(b, toe) {
  for (let i = 1; i < toe.rows.length; i++) {
    const A = toe.rows[i - 1], B = toe.rows[i];
    if (A.reach < 1 || B.reach < 1) continue;
    for (let k = 1; k < toe.cols; k++) {
      const col = tone(COLORS.rock, 0.86 + (((i * 31 + k * 17) % 7) / 7) * 0.24);
      b.quad(A.points[k - 1], A.points[k], B.points[k], B.points[k - 1], col);
    }
  }
}

/** Railing: posts every 2 m, top rail and mid rail. base: one height or one per point (profile). */
export function addRail(b, rail) {
  const line = rail.line, base = rail.profile ?? null;
  const yAt = (i) => (base ? base[Math.min(base.length - 1, i)] : rail.base);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], c = line[i], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const ya = yAt(i - 1), yc = yAt(i);
    const steps = Math.max(1, Math.round(L / 2));
    for (let k = 0; k < steps; k++) {
      const t0 = k / steps, t1 = (k + 1) / steps;
      const p0 = [a[0] + (c[0] - a[0]) * t0, ya + (yc - ya) * t0, a[1] + (c[1] - a[1]) * t0];
      const p1 = [a[0] + (c[0] - a[0]) * t1, ya + (yc - ya) * t1, a[1] + (c[1] - a[1]) * t1];
      b.box(p0[0], p0[1], p0[2], 0.07, rail.height, 0.07, 0, COLORS.rail, 'open');
      b.beam([p0[0], p0[1] + rail.height - 0.05, p0[2]], [p1[0], p1[1] + rail.height - 0.05, p1[2]], 0.06, 0.05, COLORS.rail);
      b.beam([p0[0], p0[1] + 0.5, p0[2]], [p1[0], p1[1] + 0.5, p1[2]], 0.035, 0.035, COLORS.rail);
    }
    if (i === line.length - 1) b.box(c[0], yc, c[1], 0.07, rail.height, 0.07, 0, COLORS.rail, 'open');
  }
}

// ------------------------------------------------------------------ street furniture

/** The twin-lantern promenade lamp: pole (metal) and lantern glass (glow), separate geometries. */
export function lampGeometries() {
  const pole = new Builder(), glass = new Builder(), C = COLORS.lamp;
  pole.column(0, 0, 0, 0.55, 0.3, 0.26, 8, C);
  pole.column(0, 0, 0.55, 5.4, 0.13, 0.085, 8, C, false);
  pole.column(0, 0, 5.4, 5.7, 0.11, 0.06, 8, C);
  for (const side of [-1, 1]) {
    const x0 = 0.05 * side, x1 = 0.55 * side, x2 = 0.82 * side;
    pole.beam([x0, 5.18, 0], [x1, 5.42, 0], 0.05, 0.05, C);
    pole.beam([x1, 5.42, 0], [x2, 5.3, 0], 0.05, 0.05, C);
    // Pendant lantern under the arm end: cap (metal), glass (glow).
    pole.column(x2, 0, 5.12, 5.3, 0.2, 0.05, 6, C);
    glass.column(x2, 0, 4.66, 5.12, 0.12, 0.17, 6, [1, 0.93, 0.78]);
    pole.column(x2, 0, 4.58, 4.66, 0.07, 0.12, 6, C);
  }
  return { pole: pole.geometry(), glass: glass.geometry() };
}

export function addBench(b, x, y, z, heading) {
  b.box(x, y + 0.42, z, 1.8, 0.07, 0.48, heading, COLORS.timber);
  const s = Math.sin(heading), c = Math.cos(heading);
  b.box(x - s * 0.22, y + 0.5, z + c * 0.22, 1.8, 0.38, 0.06, heading, COLORS.timber);
  for (const k of [-0.75, 0.75]) b.box(x + c * k, y, z + s * k, 0.08, 0.45, 0.46, heading, COLORS.rail);
}

export function pileGeometry() {
  const b = new Builder();
  b.column(0, 0, 0, 1, 0.21, 0.21, 7, COLORS.pile);
  return b.geometry();
}
export function bollardGeometry() {
  const b = new Builder();
  b.column(0, 0, 0, 0.82, 0.13, 0.12, 8, [1, 1, 1]);
  b.column(0, 0, 0.82, 0.9, 0.12, 0.04, 8, [1, 1, 1]);
  return b.geometry();
}

// ------------------------------------------------------------------ pier fronts and sheds

/** Map facade-local (x along a->b, y up, z out to the street) to world. */
function facadeFrame(f) {
  const L = f.length, dx = (f.b[0] - f.a[0]) / L, dz = (f.b[1] - f.a[1]) / L, [nx, nz] = f.normal;
  return (x, y, z) => [f.a[0] + dx * x + nx * z, f.base + y, f.a[1] + dz * x + nz * z];
}
/** Quad in facade space facing the street (+z). */
function fq(b, P, x0, y0, x1, y1, z, col) { b.quad(P(x1, y0, z), P(x0, y0, z), P(x0, y1, z), P(x1, y1, z), col); }
/** Arched dark opening (rectangle + half circle) in facade space, z in front of the wall. */
function archPanel(b, P, xc, w, y0, spring, z, col) {
  const r = w / 2, pts = [[xc - r, y0], [xc + r, y0]];
  for (let k = 0; k <= 10; k++) { const a = (k / 10) * Math.PI; pts.push([xc + r * Math.cos(a), spring + r * Math.sin(a)]); }
  pts.push([xc - r, spring]);
  const tris = T.ShapeUtils.triangulateShape(pts.map(([x, y]) => new T.Vector2(x, y)), []);
  for (const [i, j, k] of tris) {
    const a = P(pts[i][0], pts[i][1], z), c = P(pts[j][0], pts[j][1], z), d = P(pts[k][0], pts[k][1], z);
    const front = (pts[j][0] - pts[i][0]) * (pts[k][1] - pts[i][1]) - (pts[j][1] - pts[i][1]) * (pts[k][0] - pts[i][0]) < 0;
    // Facade-space x runs along a->b and z is the street side: a clockwise x/y triangle faces +z.
    if (front) b.tri(a, c, d, col); else b.tri(a, d, c, col);
  }
}
/** A sloped clay-tile pent roof along x0..x1 at height y, projecting `out` from z0. */
function pentRoof(b, P, x0, x1, y, z0, out) {
  const r0 = P(x0, y + 0.5, z0), r1 = P(x1, y + 0.5, z0), e0 = P(x0, y, z0 + out), e1 = P(x1, y, z0 + out);
  b.quad(r0, e0, e1, r1, COLORS.tile);
  b.quad(P(x0, y - 0.14, z0 + out), P(x0, y - 0.14, z0), P(x1, y - 0.14, z0), P(x1, y - 0.14, z0 + out), COLORS.tileDark);
  b.quad(P(x0, y - 0.14, z0 + out), P(x1, y - 0.14, z0 + out), e1, e0, COLORS.tileDark);
}

/** Mission Revival (Piers 26, 28) or Mediterranean (Pier 38) bulkhead front. Returns the label rectangle. */
export function addFacade(b, f, rooms = null) {
  const P = facadeFrame(f), L = f.length, z0 = f.offset, H = f.roof - f.base;
  const Hw = Math.min(12.5, Math.max(7, H));
  if (f.style === 'mission') {
    const Wc = Math.min(18, Math.max(12, L * 0.42)), xc = L / 2, x0 = xc - Wc / 2, x1 = xc + Wc / 2;
    // The pavilion stands 1.2 m proud of the wings, so its portal reveal ends in front of the shed wall.
    const Hs = Hw + 2.4, Hp = Hw + 5.6, zf = z0 + 1.2;
    // Wings: stucco skin, cornice, pent roof, openings.
    for (const [wa, wb] of [[0, x0], [x1, L]]) {
      fq(b, P, wa, 0, wb, Hw, z0, COLORS.stucco);
      b.quad(P(wa, Hw, z0), P(wb, Hw, z0), P(wb, Hw, z0 - 1.2), P(wa, Hw, z0 - 1.2), COLORS.trim);
      fq(b, P, wa, Hw - 0.45, wb, Hw, z0 + 0.06, COLORS.trim);
      pentRoof(b, P, wa + 0.6, wb - 0.6, Hw * 0.6, z0, 1.25);
      const mid = (wa + wb) / 2, span = wb - wa;
      archPanel(b, P, mid, Math.min(4.2, span * 0.4), 0.9, Hw * 0.6 - 2.6, z0 + 0.05, COLORS.glass);
      if (span > 9) for (const s of [-1, 1]) fq(b, P, mid + s * span * 0.33 - 0.7, 0, mid + s * span * 0.33 + 0.7, 2.6, z0 + 0.05, COLORS.opening);
    }
    // Central pavilion: a block 5.5 m deep with the curvilinear parapet on its front.
    const top = (x) => {
      const u = Math.abs(x - xc) / (Wc / 2);
      let y = Hs;
      if (u < 0.86) { const s = Math.min(1, (0.86 - u) / 0.36); y += (Hp - Hs) * 0.72 * s * s * (3 - 2 * s); }
      if (u < 0.3) y += (Hp - Hs) * 0.28 * Math.sqrt(1 - (u / 0.3) ** 2);
      return y;
    };
    const xs = []; for (let k = 0; k <= 28; k++) xs.push(x0 + (k / 28) * Wc);
    const outline = [[x0, 0], [x1, 0], ...xs.slice().reverse().map((x) => [x, top(x)])];
    const aw = Wc * 0.42, spring = Hw * 0.62, hole = [];
    for (let k = 0; k <= 12; k++) { const a = (k / 12) * Math.PI; hole.push([xc + (aw / 2) * Math.cos(a), spring + (aw / 2) * Math.sin(a)]); }
    hole.push([xc - aw / 2, 0.02], [xc + aw / 2, 0.02]);
    // The arch opening reaches the sidewalk: the outline is split into two halves round it.
    const left = [[x0, 0], [xc - aw / 2, 0], ...hole.slice(0, 13).reverse().filter((p) => p[0] <= xc + 1e-6), ...xs.filter((x) => x <= xc).reverse().map((x) => [x, top(x)])];
    const right = [[xc + aw / 2, 0], [x1, 0], ...xs.filter((x) => x >= xc).reverse().map((x) => [x, top(x)]), ...hole.slice(0, 13).filter((p) => p[0] >= xc - 1e-6).reverse()];
    for (const part of [left, right]) {
      const tris = T.ShapeUtils.triangulateShape(part.map(([x, y]) => new T.Vector2(x, y)), []);
      for (const [i, j, k] of tris) {
        const a = P(part[i][0], part[i][1], zf), c = P(part[j][0], part[j][1], zf), d = P(part[k][0], part[k][1], zf);
        const cw = (part[j][0] - part[i][0]) * (part[k][1] - part[i][1]) - (part[j][1] - part[i][1]) * (part[k][0] - part[i][0]) < 0;
        if (cw) b.tri(a, c, d, COLORS.stucco); else b.tri(a, d, c, COLORS.stucco);
      }
    }
    // Arch reveal and the dark interior behind it.
    for (let k = 0; k < 12; k++) {
      const p = hole[k], q = hole[k + 1];
      b.quad(P(p[0], p[1], zf), P(q[0], q[1], zf), P(q[0], q[1], zf - 0.9), P(p[0], p[1], zf - 0.9), COLORS.trim);
    }
    for (const s of [-1, 1]) b.quad(P(xc + s * aw / 2, 0, zf - 0.9), P(xc + s * aw / 2, 0, zf), P(xc + s * aw / 2, spring, zf), P(xc + s * aw / 2, spring, zf - 0.9), COLORS.trim);
    // The portal stands open: the shed's interior is traced behind it (shed-interior.js).
    if (rooms) openRoom(rooms, P, xc - aw / 2, xc + aw / 2, spring + aw / 2, zf - 0.9, { x0: -17, x1: aw + 17, roomHeight: 12.5, depth: 150 });
    else fq(b, P, xc - aw / 2, 0, xc + aw / 2, spring + aw / 2, zf - 0.9, COLORS.opening);
    // Parapet back, crest edge, pavilion sides and roof.
    for (let k = 0; k < xs.length - 1; k++) {
      const xa = xs[k], xb = xs[k + 1];
      b.quad(P(xa, top(xa), zf), P(xb, top(xb), zf), P(xb, top(xb), zf - 0.5), P(xa, top(xa), zf - 0.5), COLORS.trim);
      b.quad(P(xa, Hs, zf - 0.5), P(xa, top(xa), zf - 0.5), P(xb, top(xb), zf - 0.5), P(xb, Hs, zf - 0.5), COLORS.stucco);
    }
    for (const [x, s] of [[x0, -1], [x1, 1]]) {
      const q = [P(x, 0, zf), P(x, 0, zf - 5.5), P(x, Hs, zf - 5.5), P(x, Hs, zf)];
      if (s > 0) b.quad(q[1], q[0], q[3], q[2], COLORS.stucco); else b.quad(q[0], q[1], q[2], q[3], COLORS.stucco);
    }
    b.quad(P(x0, Hs, zf - 0.5), P(x1, Hs, zf - 0.5), P(x1, Hs, zf - 5.5), P(x0, Hs, zf - 5.5), COLORS.concreteDark);
    // Pilaster caps either side of the gable.
    for (const x of [x0 + 0.5, x1 - 0.5]) b.box(...P(x, Hs, zf + 0.15), 1.2, 0.6, 0.5, 0, COLORS.trim);
    return { x: xc, y: Hs + 0.25, w: Math.min(7, Wc * 0.42), h: 1.15, z: zf + 0.03, P };
  }
  // Mediterranean: a long two-storey front on each straight run of the wall (Pier 38's bends),
  // arched ground bays, a tile eave, and a raised centre block with a hipped tile cap at the bend.
  const pts = f.front ?? [f.a, f.b], last = pts.length - 1;
  const seg = (i) => { const a = pts[i], c = pts[i + 1], L2 = Math.hypot(c[0] - a[0], c[1] - a[1]); return { a, b: c, length: L2, normal: [(c[1] - a[1]) / L2, -(c[0] - a[0]) / L2], base: f.base }; };
  const Wc = 16, Hc = Hw + 2.2;
  // The centre block sits on the first run, ending 1 m past its far end (the bend).
  const s0 = seg(0), P0 = facadeFrame(s0), xc = last > 1 ? s0.length - 7 : s0.length / 2;
  const runs = last > 1
    ? [[s0, 0, xc - Wc / 2], ...Array.from({ length: last - 1 }, (_, k) => [seg(k + 1), k === 0 ? 1 : 0, seg(k + 1).length])]
    : [[s0, 0, xc - Wc / 2], [s0, xc + Wc / 2, s0.length]];
  for (const [sg, wa, wb] of runs) {
    if (wb - wa < 2) continue;
    const Q = facadeFrame(sg);
    fq(b, Q, wa, 0, wb, Hw, z0, COLORS.stucco);
    pentRoof(b, Q, wa, wb, Hw - 0.2, z0, 1.1);
    const bays = Math.max(1, Math.floor((wb - wa) / 6.4));
    for (let k = 0; k < bays; k++) {
      const mx = wa + ((k + 0.5) / bays) * (wb - wa);
      archPanel(b, Q, mx, 3.1, 0, 2.6, z0 + 0.05, k % 3 === 1 ? COLORS.glass : COLORS.opening);
      fq(b, Q, mx - 0.8, Hw * 0.58, mx + 0.8, Hw * 0.58 + 1.5, z0 + 0.05, COLORS.glass);
    }
  }
  const x0 = xc - Wc / 2, x1 = xc + Wc / 2;
  fq(b, P0, x0, 0, x1, Hc, z0 + 0.4, COLORS.stucco);
  for (const [x, s] of [[x0, -1], [x1, 1]]) {
    const q = [P0(x, 0, z0 + 0.4), P0(x, 0, z0 - 4), P0(x, Hc, z0 - 4), P0(x, Hc, z0 + 0.4)];
    if (s > 0) b.quad(q[1], q[0], q[3], q[2], COLORS.stucco); else b.quad(q[0], q[1], q[2], q[3], COLORS.stucco);
  }
  const r0 = P0(x0 - 0.5, Hc, z0 + 1.0), r1 = P0(x1 + 0.5, Hc, z0 + 1.0), r2 = P0(x1 + 0.5, Hc, z0 - 4.5), r3 = P0(x0 - 0.5, Hc, z0 - 4.5);
  const k0 = P0(x0 + 3, Hc + 1.6, z0 - 1.75), k1 = P0(x1 - 3, Hc + 1.6, z0 - 1.75);
  b.quad(r0, r1, k1, k0, COLORS.tile); b.quad(r2, r3, k0, k1, COLORS.tile); b.tri(r3, r0, k0, COLORS.tile); b.tri(r1, r2, k1, COLORS.tile);
  archPanel(b, P0, xc, 6, 0, 3.6, z0 + 0.45, COLORS.opening);
  for (const s of [-1, 1]) archPanel(b, P0, xc + s * 5.2, 1.6, Hw * 0.55, Hw * 0.55 + 1.3, z0 + 0.45, COLORS.glass);
  return { x: xc, y: Hw - 0.1, w: 5.6, h: 1.05, z: z0 + 0.43, P: P0 };
}

/** Riprap rock: a lumpy icosahedron (20 triangles), instanced and turned per rock. */
export function rockGeometry() {
  const g = new T.IcosahedronGeometry(0.62, 0);
  const p = g.attributes.position;
  const bumps = [1, 0.82, 1.12, 0.9, 1.05, 0.78, 1.15, 0.95, 0.86, 1.08, 0.92, 1.02];
  const key = (x, y, z) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`, seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = key(p.getX(i), p.getY(i), p.getZ(i));
    if (!seen.has(k)) seen.set(k, bumps[seen.size % bumps.length]);
    const s = seen.get(k);
    p.setXYZ(i, p.getX(i) * s * 1.25, p.getY(i) * s * 0.62, p.getZ(i) * s);
  }
  g.computeVertexNormals();
  const n = p.count, col = new Float32Array(n * 3).fill(1);
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  return g;
}

/** An open doorway from x0 to x1 (facade space), floor to y1, at depth z: an interior-mapped room. */
function openRoom(rooms, P, x0, x1, y1, z, room) {
  const o = P(0, 0, 0), ex = P(1, 0, 0), ez = P(0, 0, 1);
  const right = [ex[0] - o[0], 0, ex[2] - o[2]], inward = [o[0] - ez[0], 0, o[2] - ez[2]];
  rooms.opening(P(x0, 0, z), P(x1, 0, z), P(x1, y1, z), P(x0, y1, z), { right, inward, width: x1 - x0, height: y1, ...room });
}

/** Slip-side shed wall: concrete skin, roll-up cargo doors, paired windows, a cornice band. */
export function addSkin(b, s, rooms = null) {
  const P = facadeFrame({ ...s, base: s.base }), L = s.length, H = s.top - s.base, z0 = s.offset;
  if (H < 2.5) return;
  const bays = Math.max(1, Math.round(L / s.doorPitch)), w = L / bays;
  const doorH = Math.min(5.4, H * 0.62), doorW = Math.min(5.4, w * 0.5);
  for (let k = 0; k < bays; k++) {
    const xa = k * w, xb = (k + 1) * w, mx = (xa + xb) / 2, col = tone(COLORS.shed, hashTone(k));
    fq(b, P, xa, 0, xb, H, z0, col);
    fq(b, P, xa, 0, xa + 0.5, H, z0 + 0.14, COLORS.shedBand);
    b.quad(P(xa + 0.5, 0, z0 + 0.14), P(xa + 0.5, 0, z0), P(xa + 0.5, H, z0), P(xa + 0.5, H, z0 + 0.14), COLORS.shedBand);
    b.quad(P(xa, 0, z0), P(xa, 0, z0 + 0.14), P(xa, H, z0 + 0.14), P(xa, H, z0), COLORS.shedBand);
    // On Pier 26 every other cargo door is rolled up and shows the shed inside.
    if (rooms && s.id.startsWith('pier-26') && k % 2 === 1) openRoom(rooms, P, mx - doorW / 2, mx + doorW / 2, doorH, z0 + 0.07, { x0: -30, x1: doorW + 30, roomHeight: Math.max(doorH + 2, H - 0.6), depth: 44 });
    else fq(b, P, mx - doorW / 2, 0, mx + doorW / 2, doorH, z0 + 0.07, (k * 7) % 5 === 2 ? COLORS.doorAlt : COLORS.door);
    if (H > doorH + 2.2) for (const s2 of [-1, 1]) fq(b, P, mx + s2 * (doorW / 2 + 1.0) - 0.45, doorH + 0.9, mx + s2 * (doorW / 2 + 1.0) + 0.45, doorH + 2.2, z0 + 0.06, COLORS.glass);
  }
  fq(b, P, 0, H - 0.55, L, H - 0.05, z0 + 0.22, COLORS.shedBand);
  b.quad(P(0, H - 0.05, z0 + 0.22), P(L, H - 0.05, z0 + 0.22), P(L, H - 0.05, z0), P(0, H - 0.05, z0), COLORS.shedBand);
  b.quad(P(L, H - 0.55, z0 + 0.22), P(0, H - 0.55, z0 + 0.22), P(0, H - 0.55, z0), P(L, H - 0.55, z0), COLORS.shedBand);
}

// ------------------------------------------------------------------ ferry terminal parts

export function addGangway(b, metal, gw) {
  const [ax, az, ay] = gw.a, [bx, bz, by] = gw.b, L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L;
  const nx = dz, nz = -dx, h = gw.width / 2;
  const at = (t, side, dy = 0) => [ax + dx * t + nx * side * h, ay + (by - ay) * (t / L) + dy, az + dz * t + nz * side * h];
  b.quad(at(0, -1), at(L, -1), at(L, 1), at(0, 1), COLORS.steel);
  b.quad(at(0, 1, -0.35), at(L, 1, -0.35), at(L, -1, -0.35), at(0, -1, -0.35), COLORS.void);
  for (const s of [-1, 1]) {
    const q = [at(0, s, -0.35), at(L, s, -0.35), at(L, s), at(0, s)];
    if (s > 0) b.quad(q[0], q[1], q[2], q[3], COLORS.steel); else b.quad(q[1], q[0], q[3], q[2], COLORS.steel);
    metal.beam(at(0, s * 0.95, 1.05), at(L, s * 0.95, 1.05), 0.06, 0.06, COLORS.rail);
    for (let t = 0; t <= L; t += 2.5) metal.box(...at(t, s * 0.95), 0.06, 1.1, 0.06, 0, COLORS.rail, 'open');
  }
  if (gw.canopy) {
    for (let t = 1; t < L; t += 4.5) for (const s of [-1, 1]) metal.box(...at(t, s * 1.1), 0.12, 2.9, 0.12, 0, COLORS.canopy, 'open');
    // Roof slab 0.14 m thick: a light top, a dark soffit and its edges (never two faces on one plane).
    const r = (t, s, dy = 0) => at(t, s * 1.55, 2.9 + dy);
    b.quad(r(0, -1, 0.14), r(L, -1, 0.14), r(L, 1, 0.14), r(0, 1, 0.14), COLORS.canopy);
    b.quad(r(0, 1), r(L, 1), r(L, -1), r(0, -1), COLORS.concreteDark);
    for (const s of [-1, 1]) b.quad(r(0, s), r(L, s), r(L, s, 0.14), r(0, s, 0.14), COLORS.canopy);
  }
}

export function addFloat(b, metal, fl, waterY) {
  const bottom = waterY - 0.7;
  b.box(fl.x, bottom, fl.z, fl.width, fl.top - bottom, fl.length, fl.heading, COLORS.float, 'open');
  const s = Math.sin(fl.heading), c = Math.cos(fl.heading);
  for (const side of [-1, 1]) b.box(fl.x + c * side * (fl.width / 2 + 0.12), fl.top - 0.55, fl.z + s * side * (fl.width / 2 + 0.12), 0.24, 0.5, fl.length * 0.96, fl.heading, COLORS.void, 'open');
  if (!fl.canopy) return;
  const len = fl.length * 0.72, fx = -s, fz = c; // along the float (local -z toward heading)
  for (let t = -len / 2; t <= len / 2 + 0.01; t += len / 6) for (const side of [-1, 1]) {
    metal.box(fl.x + c * side * (fl.width / 2 - 0.6) - Math.sin(fl.heading) * t, fl.top, fl.z + s * side * (fl.width / 2 - 0.6) + Math.cos(fl.heading) * t, 0.16, 3.2, 0.16, fl.heading, COLORS.canopy, 'open');
  }
  // Shallow gabled roof.
  const P = (lx, y, lz) => [fl.x + lx * c - lz * Math.sin(fl.heading), fl.top + y, fl.z + lx * s + lz * Math.cos(fl.heading)];
  const hw = fl.width / 2 + 0.4, hl = len / 2 + 0.8;
  b.quad(P(-hw, 3.2, -hl), P(-hw, 3.2, hl), P(0, 3.75, hl), P(0, 3.75, -hl), COLORS.canopy);
  b.quad(P(hw, 3.2, hl), P(hw, 3.2, -hl), P(0, 3.75, -hl), P(0, 3.75, hl), COLORS.canopy);
  b.quad(P(-hw, 3.18, hl), P(-hw, 3.18, -hl), P(hw, 3.18, -hl), P(hw, 3.18, hl), COLORS.concreteDark);
  void fx; void fz;
}

/** Granite steps on the terminal's WETA Plaza, with a broad tread for seated visitors. */
export function addTerrace(b, tier) {
  b.polygon(tier.polygon,tier.top,[.49,.47,.43]);
  for(let i=0;i<tier.polygon.length;i++) {
    const [x,z]=tier.polygon[i], [xx,zz]=tier.polygon[(i+1)%tier.polygon.length];
    b.quad([x,tier.base,z],[xx,tier.base,zz],[xx,tier.top,zz],[x,tier.top,z],[.38,.36,.34]);
  }
}

/** A flagpole on the roof with a plain cloth flag (no emblem), baked in a gentle wave. */
export function addFlag(metal, cloth, fl, col) {
  metal.column(fl.x, fl.z, fl.y, fl.y + fl.height, 0.075, 0.05, 6, COLORS.flagPole);
  metal.column(fl.x, fl.z, fl.y + fl.height, fl.y + fl.height + 0.18, 0.1, 0.02, 6, [0.8, 0.7, 0.3]);
  // The flag streams toward the bay (model +z), 2.6 x 1.5 m.
  // fl.heading is the landmark's rotation.y: its model +z (the bay side) is (sin, cos) in x/z.
  const dirx = Math.sin(fl.heading), dirz = Math.cos(fl.heading);
  const W = 2.6, Hh = 1.5, top = fl.y + fl.height - 0.15, seg = 6;
  for (let k = 0; k < seg; k++) {
    const t0 = k / seg, t1 = (k + 1) / seg, w0 = Math.sin(t0 * 5) * 0.18 * t0, w1 = Math.sin(t1 * 5) * 0.18 * t1;
    const P = (t, w, y) => [fl.x + dirx * W * t - dirz * w, y, fl.z + dirz * W * t + dirx * w];
    cloth.quad(P(t0, w0, top - Hh), P(t1, w1, top - Hh - 0.05 * t1), P(t1, w1, top - 0.05 * t1), P(t0, w0, top), col);
  }
}

/** Raised turf bed with a concrete curb. */
export function addGreen(b, gr) {
  const poly = gr.polygon;
  const turf = addLawnTop(b, gr);
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k], q = poly[(k + 1) % poly.length];
    b.quad([q[0], gr.top - 0.5, q[1]], [p[0], gr.top - 0.5, p[1]], [p[0], gr.top, p[1]], [q[0], gr.top, q[1]], COLORS.concreteDark);
  }
  // OLIN's low seat walls follow the landward curve. Leave the paths and the
  // small entries by the restaurants open. The planting strip has a narrower lip.
  if (gr.id === 'rincon-oval' || gr.id === 'rincon-round') {
    const edgeIndices = gr.id === 'rincon-oval' ? [19,20,21,22,23,24,25,26] : [0,1,2,3,4,5,6];
    // The planner may reverse the source winding. Look up the original survey vertices.
    const source = GREENS.find(bed => bed.id === gr.id).polygon;
    for (const k of edgeIndices) {
      const a=source[k], c=source[k+1];
      b.beam([a[0],gr.top-.04,a[1]],[c[0],gr.top-.04,c[1]],.57,.37,[.32,.30,.28]);
      b.beam([a[0],gr.top+.33,a[1]],[c[0],gr.top+.33,c[1]],.64,.09,[.47,.45,.41]);
    }
  }
  return turf;
}

export function addDock(b, d, waterY) {
  const col = d.kind === 'breakwater' ? COLORS.rubble : d.kind === 'fixed' ? COLORS.concreteDark : tone(COLORS.dock, d.kind === 'finger' ? 0.95 : 1);
  const bottom = d.kind === 'fixed' || d.kind === 'breakwater' ? waterY - 0.6 : d.top - 0.5;
  const top = d.kind === 'breakwater' ? waterY + 1.1 : d.top;
  b.box(d.x, bottom, d.z, d.width, top - bottom, d.length, d.heading, col, 'open');
}

/** The pier-number labels as one canvas atlas (dark letters, alpha-tested). Browser only. */
export function labelAtlas(labels) {
  if (typeof document === 'undefined' || !labels.length) return null;
  const rowH = 96, canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = rowH * labels.length;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#4a4038';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  labels.forEach((t,i)=>{
    const pierFive=t==='PIER 5';
    ctx.font=(pierFive?'56px':'bold 66px')+' Georgia, "Times New Roman", serif';
    const inscription=pierFive?'· PIER · 5 ·':t;
    ctx.fillText(inscription.split('').join(String.fromCharCode(8202)),256,rowH*(i+.53));
  });
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, rows: labels.length };
}
