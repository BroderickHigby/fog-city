// harbor-grade meshes as plain typed arrays (no three.js): the cast-concrete promenade decks, their
// coping and sea-wall faces, end returns, land-edge curb faces, gangway landings, the harbor lots,
// and the steel railing. index.js uploads them; the node tests measure them.
//
// Every concrete vertex carries `slab` (metres along the wall, metres across from the wall face;
// or a lot's own along/across frame) and `part` (PART below), which the concrete shader reads for
// its joints, coping, wall staining and lot tint. Heights come from the grade's own surfaces, so the
// drawn deck, the tyre contact and the walkers stand on one surface.
import { pointInPolygon } from '../../src/sim/world.ts';
import { DECK_LIFT, LOT_LIFT, WALL_FOOT, COPING, RAIL, LANDING, STALL, stationAt, endRailReach } from './grade.mjs';

/** Visual lift of the concrete over the surfaces it meets (the route's curb strip top). */
export const OVERLAY_LIFT = 0.008;
/** The shader's part ids. */
export const PART = Object.freeze({ deck: 0, coping: 1, wall: 2, edge: 3, lot: 4, landing: 5, paint: 6 });
/** Stations per deck chunk (one mesh each, so off-screen stretches are culled). */
export const CHUNK_STATIONS = 90;
/** Lot grid cell, metres. */
export const LOT_CELL = 3;

class Mesh {
  constructor() { this.p = []; this.s = []; this.k = []; this.i = []; }
  v(x, y, z, a, b, part) { this.p.push(x, y, z); this.s.push(a, b); this.k.push(part); return this.p.length / 3 - 1; }
  /** Triangle with its front face toward (nx, ny, nz). */
  tri(a, b, c, nx, ny, nz) {
    const P = this.p, ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz >= 0) this.i.push(a, b, c); else this.i.push(a, c, b);
  }
  quad(a, b, c, d, nx, ny, nz) { this.tri(a, b, c, nx, ny, nz); this.tri(a, c, d, nx, ny, nz); }
  done() {
    const n = this.p.length / 3;
    return {
      positions: new Float32Array(this.p), slab: new Float32Array(this.s), part: new Float32Array(this.k),
      indices: n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), vertexCount: n, triangleCount: this.i.length / 3,
    };
  }
}

/**
 * Concrete for one site's stations [i0, i1]: deck, coping, wall face, end returns, land-edge curb
 * faces, gangway landings. surfaces: harborSurfaces(); ground(x,z): the collider ground now;
 * hasCurb(x,z): true where the route's own raised strip already stands (no curb face drawn there).
 */
export function siteGeometry(site, surfaces, ground, { i0 = 0, i1 = site.stations.length - 1, hasCurb = () => false } = {}) {
  const m = new Mesh(), st = site.stations;
  const across = Math.max(2, Math.ceil(Math.max(...st.map((s) => s.width)) / 1.5));
  const top = (s, x, z) => Math.max(ground(x, z), s.level) + DECK_LIFT;
  const rows = [], copes = [];
  for (let i = i0; i <= i1; i++) {
    const s = st[i], row = [];
    for (let k = 0; k <= across; k++) {
      const d = COPING.width + ((s.width - COPING.width) * k) / across, x = s.x + s.nx * d, z = s.z + s.nz * d;
      row.push(m.v(x, top(s, x, z) + OVERLAY_LIFT, z, s.t, d, PART.deck));
    }
    rows.push(row);
    const yc = top(s, s.x + s.nx * COPING.width, s.z + s.nz * COPING.width) + OVERLAY_LIFT + COPING.rise;
    copes.push(yc);
  }
  for (let r = 1; r < rows.length; r++) for (let k = 0; k < across; k++) m.quad(rows[r - 1][k], rows[r][k], rows[r][k + 1], rows[r - 1][k + 1], 0, 1, 0);
  // Coping: top, nose face, nose underside, back step; then the wall face under the nose.
  const at = (s, d, y, a, b, part) => m.v(s.x + s.nx * d, y, s.z + s.nz * d, a, b, part);
  let prev = null;
  for (let r = 0; r < rows.length; r++) {
    const s = st[i0 + r], yc = copes[r], yd = m.p[rows[r][0] * 3 + 1];
    const c = {
      topOut: at(s, -COPING.nose, yc, s.t, -COPING.nose, PART.coping), topIn: at(s, COPING.width, yc, s.t, COPING.width, PART.coping),
      noseTop: at(s, -COPING.nose, yc, s.t, yc, PART.coping), noseBot: at(s, -COPING.nose, yc - COPING.depth, s.t, yc - COPING.depth, PART.coping),
      underOut: at(s, -COPING.nose, yc - COPING.depth, s.t, -COPING.nose, PART.coping), underIn: at(s, 0, yc - COPING.depth, s.t, 0, PART.coping),
      backTop: at(s, COPING.width, yc, s.t, yc, PART.coping), backBot: at(s, COPING.width, yd, s.t, yd, PART.coping),
      wallTop: at(s, 0, yc - COPING.depth, s.t, yc - COPING.depth, PART.wall), wallBot: at(s, 0, WALL_FOOT, s.t, WALL_FOOT, PART.wall),
      s,
    };
    if (prev) {
      const ox = -(prev.s.nx + s.nx) / 2, oz = -(prev.s.nz + s.nz) / 2;
      m.quad(prev.topOut, c.topOut, c.topIn, prev.topIn, 0, 1, 0);
      m.quad(prev.noseTop, c.noseTop, c.noseBot, prev.noseBot, ox, 0, oz);
      m.quad(prev.underOut, c.underOut, c.underIn, prev.underIn, 0, -1, 0);
      m.quad(prev.backTop, c.backTop, c.backBot, prev.backBot, -ox, 0, -oz);
      m.quad(prev.wallTop, c.wallTop, c.wallBot, prev.wallBot, ox, 0, oz);
    }
    prev = c;
  }
  // Land-edge curb faces where the deck meets a lot, open ground, or a gap in the route's strip.
  let last = null;
  for (let r = 0; r < rows.length; r++) {
    const s = st[i0 + r], x = s.ix, z = s.iz;
    const strip = s.kind === 'kerb' && hasCurb(x - s.nx * 1.2, z - s.nz * 1.2);
    if (strip) { last = null; continue; }
    const yTop = m.p[rows[r][across] * 3 + 1], foot = (s.kind === 'kerb' ? ground(x, z) + LOT_LIFT : Math.min(ground(x, z), s.level) + LOT_LIFT) - 0.08;
    const cur = { a: m.v(x, yTop, z, s.t, yTop, PART.edge), b: m.v(x, Math.min(foot, yTop - 0.05), z, s.t, foot, PART.edge), s };
    if (last) m.quad(last.a, cur.a, cur.b, last.b, (last.s.nx + s.nx) / 2, 0, (last.s.nz + s.nz) / 2);
    last = cur;
  }
  // End returns: a wall face across the deck's end, from the coping nose to the land edge.
  for (const [end, r] of [['start', 0], ['end', rows.length - 1]]) {
    const i = i0 + r;
    if ((end === 'start' && i !== 0) || (end === 'end' && i !== st.length - 1) || site.ends?.[end] !== 'return') continue;
    const s = st[i], fx = end === 'start' ? -s.tx : s.tx, fz = end === 'start' ? -s.tz : s.tz, cols = [];
    const ds = [-COPING.nose, ...Array.from({ length: across + 1 }, (_, k) => COPING.width + ((s.width - COPING.width) * k) / across)];
    for (const d of ds) {
      const x = s.x + s.nx * d, z = s.z + s.nz * d, y = d < COPING.width ? copes[r] : top(s, x, z) + OVERLAY_LIFT;
      cols.push([m.v(x, y, z, d, y, PART.wall), m.v(x, WALL_FOOT, z, d, WALL_FOOT, PART.wall)]);
    }
    for (let k = 1; k < cols.length; k++) m.quad(cols[k - 1][0], cols[k][0], cols[k][1], cols[k - 1][1], fx, 0, fz);
  }
  // Gangway landings: a cast slab out over the water, flush with the coping.
  for (const g of site.gates) {
    if (!g.ring || g.t < st[i0].t - 1e-6 || g.t > st[i1].t + 1e-6) continue;
    const yt = g.level + DECK_LIFT + OVERLAY_LIFT + COPING.rise, yb = yt - LANDING.thickness;
    const corners = g.ring.map(([x, z]) => {
      const d = (x - g.x) * g.nx + (z - g.z) * g.nz, a = g.t + (x - g.x) * g.tx + (z - g.z) * g.tz;
      return { x, z, a, d };
    });
    const t = corners.map((c) => m.v(c.x, yt, c.z, c.a, c.d, PART.landing));
    m.quad(t[0], t[1], t[2], t[3], 0, 1, 0);
    const b = corners.map((c) => m.v(c.x, yb, c.z, c.a, c.d, PART.landing));
    m.quad(b[0], b[1], b[2], b[3], 0, -1, 0);
    for (const [p, q] of [[1, 2], [2, 3], [3, 0]]) {
      const ex = corners[q].x - corners[p].x, ez = corners[q].z - corners[p].z, mx = (corners[q].x + corners[p].x) / 2 - g.x, mz = (corners[q].z + corners[p].z) / 2 - g.z;
      const len = Math.hypot(ex, ez) || 1, nx = ez / len, nz = -ex / len, flip = nx * mx + nz * mz < 0 ? -1 : 1;
      const a = m.v(corners[p].x, yt, corners[p].z, corners[p].a, yt, PART.landing), bb = m.v(corners[q].x, yt, corners[q].z, corners[q].a, yt, PART.landing);
      const c = m.v(corners[q].x, yb, corners[q].z, corners[q].a, yb, PART.landing), d = m.v(corners[p].x, yb, corners[p].z, corners[p].a, yb, PART.landing);
      m.quad(a, bb, c, d, nx * flip, 0, nz * flip);
    }
  }
  return m.done();
}

/** Station ranges for a site's chunks: [[i0, i1], ...] overlapping by one station. */
export function siteChunks(site, size = CHUNK_STATIONS) {
  const n = site.stations.length, out = [];
  for (let i0 = 0; i0 < n - 1; i0 += size) out.push([i0, Math.min(n - 1, i0 + size)]);
  return out;
}

// --- lots ---------------------------------------------------------------------------------------

function clipToCell(poly, u0, v0, u1, v1) {
  let out = poly;
  for (const [axis, val, keepAbove] of [[0, u0, true], [0, u1, false], [1, v0, true], [1, v1, false]]) {
    const inp = out;
    out = [];
    if (!inp.length) break;
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length];
      const ina = keepAbove ? a[axis] >= val : a[axis] <= val, inb = keepAbove ? b[axis] >= val : b[axis] <= val;
      if (ina) out.push(a);
      if (ina !== inb) {
        const f = (val - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      }
    }
  }
  return out;
}

function area2(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]; return a; }

/** Ear clipping for a small simple polygon; returns index triples into poly. */
export function triangulate(poly) {
  const n = poly.length;
  if (n < 3) return [];
  const idx = [...Array(n).keys()];
  if (area2(poly) < 0) idx.reverse();
  const out = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < 4 * n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = poly[ia], b = poly[ib], c = poly[ic];
      if (cross(a, b, c) <= 1e-12) continue;
      let inside = false;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        const p = poly[j];
        if (cross(a, b, p) > 0 && cross(b, c, p) > 0 && cross(c, a, p) > 0) { inside = true; break; }
      }
      if (inside) continue;
      out.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

/**
 * A lot's paving (and its entrance aprons): the outline cut into LOT_CELL cells in the lot's own
 * frame, each cell's piece triangulated and draped on the lot surface; plus curb faces along the
 * outline except where it lies under a deck or in an entrance. surfaces: harborSurfaces().
 */
export function lotGeometry(lot, model, surfaces, ground) {
  const m = new Mesh(), ca = Math.cos(lot.angle), sa = Math.sin(lot.angle);
  const toUV = ([x, z]) => [x * ca + z * sa, -x * sa + z * ca];
  const toXZ = ([u, v]) => [u * ca - v * sa, u * sa + v * ca];
  const pave = (ring, apron) => {
    const uv = ring.map(toUV), us = uv.map((p) => p[0]), vs = uv.map((p) => p[1]);
    for (let u0 = Math.floor(Math.min(...us) / LOT_CELL) * LOT_CELL; u0 < Math.max(...us); u0 += LOT_CELL)
      for (let v0 = Math.floor(Math.min(...vs) / LOT_CELL) * LOT_CELL; v0 < Math.max(...vs); v0 += LOT_CELL) {
        const piece = clipToCell(uv, u0, v0, u0 + LOT_CELL, v0 + LOT_CELL);
        if (piece.length < 3 || Math.abs(area2(piece)) < 1e-4) continue;
        const ids = piece.map((p) => {
          const [x, z] = toXZ(p);
          const y = apron ? Math.max(ground(x, z), lot.level) + LOT_LIFT : surfaces.lotTop(x, z, lot);
          return m.v(x, y + OVERLAY_LIFT, z, p[0], p[1], PART.lot);
        });
        for (const [a, b, c] of triangulate(piece)) m.tri(ids[a], ids[b], ids[c], 0, 1, 0);
      }
  };
  pave(lot.ring, false);
  for (const e of lot.entrances) pave(e.ring, true);
  // Stall dividers: worn white paint strips, perpendicular to each row's base line.
  let stalls = 0;
  for (const row of lot.stalls ?? []) {
    const pts = row.line;
    let carry = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      let px = -uz, pz = ux;
      if (px * row.toward[0] + pz * row.toward[1] < 0) { px = -px; pz = -pz; }
      for (let t = carry; t <= len + 1e-6; t += STALL.pitch) {
        const x0 = ax + ux * t, z0 = az + uz * t, hw = STALL.line / 2, q = [];
        for (const [o, d] of [[-hw, 0], [hw, 0], [hw, STALL.depth], [-hw, STALL.depth]]) {
          const x = x0 + ux * o + px * d, z = z0 + uz * o + pz * d;
          const [u, v] = toUV([x, z]);
          q.push(m.v(x, surfaces.lotTop(x, z, lot) + OVERLAY_LIFT + 0.004, z, u, v, PART.paint));
        }
        m.quad(q[0], q[1], q[2], q[3], 0, 1, 0);
        stalls++;
        carry = t + STALL.pitch - len;
      }
    }
  }
  // Curb faces along the outline (outward), skipping stretches under a deck or in an entrance.
  const r = lot.ring, inside = (x, z) => lot.entrances.some((e) => pointInPolygon(x, z, e.ring)) || !!model.deckAt(x, z);
  const ccw = area2(r.map((p) => [p[0], p[1]])) > 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / 1.5));
    // Outward normal: for a counter-clockwise ring in (x, z) the right-hand normal points out.
    let nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len;
    if (!ccw) { nx = -nx; nz = -nz; }
    let lastPair = null;
    for (let k = 0; k <= steps; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / steps, z = a[1] + ((b[1] - a[1]) * k) / steps;
      const mx = x - nx * 0.3, mz = z - nz * 0.3;
      if (inside(mx, mz) || inside(x + nx * 0.6, z + nz * 0.6)) { lastPair = null; continue; }
      const yt = surfaces.lotTop(mx, mz, lot) + OVERLAY_LIFT, yb = Math.min(ground(x, z), yt - LOT_LIFT) - 0.12;
      const pair = [m.v(x, yt, z, (k * len) / steps, yt, PART.edge), m.v(x, yb, z, (k * len) / steps, yb, PART.edge)];
      if (lastPair) m.quad(lastPair[0], pair[0], pair[1], lastPair[1], nx, 0, nz);
      lastPair = pair;
    }
  }
  const out = m.done();
  out.stalls = stalls;
  return out;
}

// --- railing ------------------------------------------------------------------------------------

function box(P, I, cx, cy, cz, hx, hy, hz, ax, az) {
  // A box centred at (cx, cy, cz), half sizes (hx along a=(ax,az), hy up, hz across), axis-aligned to a.
  const bx = -az, bz = ax, base = P.length / 3;
  for (const sy of [-1, 1]) for (const sa of [-1, 1]) for (const sb of [-1, 1])
    P.push(cx + ax * hx * sa + bx * hz * sb, cy + hy * sy, cz + az * hx * sa + bz * hz * sb);
  // Corner index = (sy>0)*4 + (sa>0)*2 + (sb>0). Faces as quads with outward normals.
  const faces = [[0, 1, 3, 2, 0, -1, 0], [4, 6, 7, 5, 0, 1, 0], [0, 4, 5, 1, -ax, 0, -az], [2, 3, 7, 6, ax, 0, az], [0, 2, 6, 4, -bx, 0, -bz], [1, 5, 7, 3, bx, 0, bz]];
  for (const [a, b, c, d] of faces) I.push(base + a, base + b, base + c, base + a, base + c, base + d);
}

/** Steel railing along every wall (gaps at gangway gates) and across the end returns. */
export function railingGeometry(model, surfaces, ground) {
  const P = [], I = [];
  let posts = 0;
  const yAt = (x, z) => { const p = model.deckAt(x, z); return p ? surfaces.deckTop(x, z, p) + OVERLAY_LIFT : ground(x, z); };
  const run = (pts) => {
    // pts: [{x,z}] along one unbroken stretch; posts at the ends and every postSpacing.
    if (pts.length < 2) return;
    let prev = null;
    for (const p of pts) {
      const y = yAt(p.x, p.z);
      box(P, I, p.x, y + RAIL.height / 2, p.z, 0.035, RAIL.height / 2, 0.035, 1, 0);
      posts++;
      if (prev) {
        const dx = p.x - prev.x, dz = p.z - prev.z, len = Math.hypot(dx, dz) || 1, ax = dx / len, az = dz / len;
        const mx = (p.x + prev.x) / 2, mz = (p.z + prev.z) / 2, my = (y + prev.y) / 2;
        box(P, I, mx, my + RAIL.height - 0.025, mz, len / 2, 0.025, 0.03, ax, az);
        box(P, I, mx, my + RAIL.height * 0.48, mz, len / 2, 0.015, 0.015, ax, az);
      }
      prev = { ...p, y };
    }
  };
  for (const site of model.sites) {
    const st = site.stations, L = site.length;
    const point = (t) => { const p = stationAt(site, t); return { x: p.x + p.nx * RAIL.inset, z: p.z + p.nz * RAIL.inset }; };
    const gates = site.gates.slice().sort((a, b) => a.t - b.t);
    let t0 = RAIL.inset;
    for (const g of [...gates, { t0: L - RAIL.inset, t1: Infinity }]) {
      const t1 = Math.min(g.t0, L - RAIL.inset);
      if (t1 - t0 > 0.5) {
        const n = Math.max(1, Math.ceil((t1 - t0) / RAIL.postSpacing)), pts = [];
        for (let k = 0; k <= n; k++) pts.push(point(t0 + ((t1 - t0) * k) / n));
        run(pts);
      }
      t0 = g.t1;
    }
    for (const [end, s] of [['start', st[0]], ['end', st.at(-1)]]) {
      if (site.ends?.[end] !== 'return') continue;
      const sx = end === 'start' ? s.tx : -s.tx, sz = end === 'start' ? s.tz : -s.tz, pts = [];
      const len = endRailReach(site, end) - RAIL.inset, n = Math.max(1, Math.ceil(len / RAIL.postSpacing));
      for (let k = 0; k <= n; k++) { const d = RAIL.inset + (len * k) / n; pts.push({ x: s.x + s.nx * d + sx * RAIL.inset, z: s.z + s.nz * d + sz * RAIL.inset }); }
      run(pts);
    }
  }
  const n = P.length / 3;
  return { positions: new Float32Array(P), indices: n > 65535 ? new Uint32Array(I) : new Uint16Array(I), vertexCount: n, triangleCount: I.length / 3, posts };
}
