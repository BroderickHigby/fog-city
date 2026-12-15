// Roof content for the generic footprint buildings, as seen from 100 to 800 m in the air:
// parapets, stair heads, light wells, skylights, vents, roof decks, solar rows, chimneys,
// water tanks and the big mechanical penthouses of the towers. Pure: plain arrays out, so
// node specs can run it; waterfront/city-air/index.js turns it into one mesh per tile.
//
// Read from aerial photographs of North Beach and Telegraph Hill (SOURCES.md of the
// north-beach-air build): flat roofs bounded by a parapet whose cap is a pale line, a
// dark inner face, light wells as dark notches on the party walls, a stair head on most
// three-storey and taller flats, scattered skylights, and pale cap-sheet or dark torch-down
// roofs. Visual only: colliders and the shipped tile meshes do not change.

/** FNV-1a, so the same parcel id always gets the same roof (streaming, reloads). */
export function hashId(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** The n-th value in [0, 1) for a parcel. */
export function rand(id, n) {
  let x = (hashId(id) ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const lin = (hex) => {
  const c = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
};
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// Parapet caps and cornice faces: painted trim, from the same whites and greys as the
// residential trim of building-character.ts, plus concrete for commercial blocks.
const TRIM = [0xe6ddc9, 0xdfd8ca, 0xd7ccba, 0xeae3d7, 0xccc3af, 0xded6c5, 0xc9c6bf, 0xb9b4aa].map(lin);
const CONCRETE = [0xb8b6ae, 0xa7a8a4, 0xc4c0b5, 0x9a9b98].map(lin);
const INNER = lin(0x6b6965);
const METAL = [0x9aa0a2, 0x8c9396, 0xb3b7b6, 0x7d8386].map(lin);
const GLASS = [0x8fa3ad, 0xa9b9bf, 0xdfe3e0].map(lin);
const WELL = lin(0x1e1c1a);
const DECK = [0x8a6a4c, 0x7a5d43, 0x9b7b58].map(lin);
const SOLAR = lin(0x1d2533);
const BRICK = [0x8a4a38, 0x7b4636, 0x9a6a55].map(lin);
const TANK = [0x6f6459, 0x8b8f8f].map(lin);

/** Footprint without the closing duplicate, near-duplicate or collinear points. */
export function cleanRing(fp) {
  if (!Array.isArray(fp)) return null;
  let pts = fp.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]]);
  if (pts.length > 1) { const a = pts[0], b = pts[pts.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05) pts.pop(); }
  for (let pass = 0; pass < 3 && pts.length > 3; pass++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = out.length ? out[out.length - 1] : pts[pts.length - 1], q = pts[i], r = pts[(i + 1) % pts.length];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.3) continue;
      const ax = q[0] - p[0], az = q[1] - p[1], bx = r[0] - q[0], bz = r[1] - q[1];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la > 1e-6 && lb > 1e-6 && Math.abs(ax * bz - az * bx) / (la * lb) < 0.06 && ax * bx + az * bz > 0) continue;
      out.push(q);
    }
    if (out.length < 3) break;
    pts = out;
  }
  return pts.length >= 3 ? pts : null;
}
export function ringArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return a / 2;
}
export function inside(pts, x, z) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
function segDist(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2)) : 0;
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}
/** Distance from a point to the ring's boundary. */
export function edgeDistance(pts, x, z) {
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, segDist(x, z, pts[j], pts[i]));
  return d;
}
/** A rotated rectangle (centre, half sizes, axis) lies inside the ring with `margin` to spare. */
function rectFits(pts, cx, cz, hw, hd, ux, uz, margin) {
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]];
  for (const [a, b] of corners) {
    const x = cx + ux * hw * a - uz * hd * b, z = cz + uz * hw * a + ux * hd * b;
    if (!inside(pts, x, z) || edgeDistance(pts, x, z) < margin) return false;
  }
  return true;
}

class Buffers {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.idx = []; }
  get vertexCount() { return this.pos.length / 3; }
  v(x, y, z, nx, ny, nz, c) { this.pos.push(x, y, z); this.nrm.push(nx, ny, nz); this.col.push(c[0], c[1], c[2]); return this.vertexCount - 1; }
  quad(p, n, c) { const i = p.map((q) => this.v(q[0], q[1], q[2], n[0], n[1], n[2], c)); this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); }
}

/**
 * An axis-in-plan box (5 faces: no bottom). (cx, cz) centre, (ux, uz) unit long axis,
 * hw/hd half width along/across, y0..y1. `top` colours the lid.
 */
function box(B, cx, cz, ux, uz, hw, hd, y0, y1, side, top = side) {
  const vx = -uz, vz = ux;
  const P = (a, b, y) => [cx + ux * hw * a + vx * hd * b, y, cz + uz * hw * a + vz * hd * b];
  B.quad([P(-1, -1, y1), P(-1, 1, y1), P(1, 1, y1), P(1, -1, y1)], [0, 1, 0], top);
  const sides = [[[-1, -1], [1, -1], [-vx, -vz]], [[1, -1], [1, 1], [ux, uz]], [[1, 1], [-1, 1], [vx, vz]], [[-1, 1], [-1, -1], [-ux, -uz]]];
  for (const [[a0, b0], [a1, b1], [nx, nz]] of sides) {
    const shade = 0.82 + 0.18 * Math.max(0, nx * 0.3 - nz * 0.95);
    B.quad([P(a0, b0, y0), P(a1, b1, y0), P(a1, b1, y1), P(a0, b0, y1)], [nx, 0, nz], scale(side, shade));
  }
}
/** A flat rectangle just above the roof (light well, deck). */
function slab(B, cx, cz, ux, uz, hw, hd, y, c) {
  const vx = -uz, vz = ux;
  const P = (a, b) => [cx + ux * hw * a + vx * hd * b, y, cz + uz * hw * a + vz * hd * b];
  B.quad([P(-1, -1), P(-1, 1), P(1, 1), P(1, -1)], [0, 1, 0], c);
}
/** An n-sided upright cylinder with a lid. */
function drum(B, cx, cz, r, y0, y1, c, n = 8) {
  const ring = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ring.push([Math.cos(a), Math.sin(a)]); }
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], nx = (a[0] + b[0]) / 2, nz = (a[1] + b[1]) / 2;
    B.quad([[cx + a[0] * r, y0, cz + a[1] * r], [cx + b[0] * r, y0, cz + b[1] * r], [cx + b[0] * r, y1, cz + b[1] * r], [cx + a[0] * r, y1, cz + a[1] * r]], [nx, 0, nz], scale(c, 0.85 + 0.15 * nx));
  }
  const centre = B.v(cx, y1 + r * 0.12, cz, 0, 1, 0, scale(c, 1.1));
  const lid = ring.map((p) => B.v(cx + p[0] * r, y1, cz + p[1] * r, 0, 1, 0, scale(c, 1.05)));
  for (let i = 0; i < n; i++) B.idx.push(centre, lid[(i + 1) % n], lid[i]);
}

/** Every outward-facing quad's winding is fixed later by the material (DoubleSide off): keep CCW from outside. */
function fixWinding(B, from) {
  const p = B.pos, n = B.nrm, idx = B.idx;
  for (let t = from; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ex = p[b * 3] - p[a * 3], ey = p[b * 3 + 1] - p[a * 3 + 1], ez = p[b * 3 + 2] - p[a * 3 + 2];
    const fx = p[c * 3] - p[a * 3], fy = p[c * 3 + 1] - p[a * 3 + 1], fz = p[c * 3 + 2] - p[a * 3 + 2];
    const cx = ey * fz - ez * fy, cy = ez * fx - ex * fz, cz = ex * fy - ey * fx;
    if (cx * n[a * 3] + cy * n[a * 3 + 1] + cz * n[a * 3 + 2] < 0) { idx[t + 1] = c; idx[t + 2] = b; }
  }
}

/** How a parcel reads from the air: its kind decides parapet, equipment and finishes. */
export function roofPlan(b) {
  const pts = cleanRing(b.footprint);
  if (!pts || b.underY !== undefined || !(b.topY > b.baseY)) return null;
  const H = b.topY - b.baseY, area = Math.abs(ringArea(pts));
  if (H < 3.2 || area < 10) return null;
  const meta = b.meta ?? {};
  const use = typeof meta.use === 'string' ? meta.use.toLowerCase() : '';
  const kind = typeof meta.kind === 'string' ? meta.kind.toLowerCase() : '';
  if (kind === 'seawall' || kind === 'wall' || kind === 'plain') return null;
  const shed = kind === 'pier' || kind === 'shed' || use.includes('industrial') || use.includes('warehouse');
  const tower = H >= 30;
  const commercial = tower || use.includes('office') || use.includes('retail') || use.includes('commercial') || area > 900;
  const year = Number.isFinite(meta.year) ? meta.year : null;
  return { pts, H, area, shed, tower, commercial, residential: !commercial && !shed, year };
}

/** The parapet a parcel gets: height above the roof and thickness (m), or null for none. */
export function parapetOf(b, plan = roofPlan(b)) {
  if (!plan || plan.shed || plan.H < 4.5) return null;
  const id = String(b.id);
  if (rand(id, 2) <= 0.08) return null;
  return plan.tower ? { hp: 1.0 + rand(id, 3) * 0.6, t: 0.45 } : { hp: 0.4 + rand(id, 3) * 0.7, t: 0.32 };
}

/** Unit direction of a ring's longest edge: the roof's long axis. */
export function roofAxis(pts) {
  let ux = 1, uz = 0, best = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (l > best) { best = l; ux = (c[0] - a[0]) / l; uz = (c[1] - a[1]) / l; }
  }
  return { ux, uz };
}

// ---------------------------------------------------------------- roof trays
// A flat roof inside a parapet is a tray: the parapet hides part of the sky from the roof
// next to it, and grime washes to its foot. The shell's own roof (the building shader,
// city-air/shaders.js) shades that when it knows the tray, and it learns it without a new
// attribute: on the roof vertices of a parapeted, near-rectangular parcel, uv becomes metres
// in the parcel's frame (u along the long axis, from the roof's centre; it was world x, z,
// which the shader also has as a position) and the three spare bytes of the roof flag
// (_facade x, y, z: storey, glazing and year, read only on walls) carry the half length and
// half width (11 bits each, 0.1 m) and a parapet class (2 bits); w = 254 marks it and still
// reads as a roof (every test is w >= 0.5).

/** Parapet height and thickness of each class the shader decodes (shaders.js fcAirTray). */
export const TRAY_PARAPETS = Object.freeze([[0.5, 0.32], [0.75, 0.32], [1.0, 0.32], [1.3, 0.45]]);
/** The roof flag byte of a tray roof (a plain roof has 255). */
export const TRAY_MARK = 254;
/** Share of its bounding box a footprint must fill for the box to stand in for its parapet. */
export const TRAY_FILL = 0.86;

export function trayClass(parapet) {
  if (parapet.t > 0.4) return 3;
  return parapet.hp < 0.625 ? 0 : parapet.hp < 0.875 ? 1 : 2;
}

/** The tray of a parcel's roof: { ux, uz } its long axis and `cls` its parapet; null without one. */
export function trayFor(b, plan = roofPlan(b)) {
  const parapet = parapetOf(b, plan);
  if (!parapet) return null;
  // The tightest box on one of the edges (the smallest enclosing rectangle has a side on one).
  const pts = plan.pts;
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (l < 1) continue;
    let ux = (c[0] - a[0]) / l, uz = (c[1] - a[1]) / l;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of pts) {
      const u = x * ux + z * uz, v = z * ux - x * uz;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    // u along the box's long side.
    if (v1 - v0 > u1 - u0) [ux, uz] = [-uz, ux];
    const box = (u1 - u0) * (v1 - v0);
    if (box > 0 && (!best || box < best.box - 1e-9)) best = { ux, uz, box };
  }
  if (!best || plan.area / best.box < TRAY_FILL) return null;
  return { ux: best.ux, uz: best.uz, cls: trayClass(parapet) };
}

/** Bytes x, y, z, w of a tray roof's _facade; null when a half size is out of range (0.1 .. 204.7 m). */
export function encodeTray(hw, hd, cls) {
  const a = Math.round(hw * 10), c = Math.round(hd * 10);
  if (!(a >= 1 && a <= 2047 && c >= 1 && c <= 2047) || !(cls >= 0 && cls <= 3)) return null;
  return [a >> 3, ((a & 7) << 5) | (c >> 6), ((c & 63) << 2) | cls, TRAY_MARK];
}
/** encodeTray's inverse (what the shader computes): { hw, hd, hp, t } or null for a plain roof. */
export function decodeTray([x, y, z, w]) {
  if (w !== TRAY_MARK) return null;
  const [hp, t] = TRAY_PARAPETS[z & 3];
  return { hw: (x * 8 + (y >> 5)) * 0.1, hd: ((y & 31) * 64 + (z >> 2)) * 0.1, hp, t };
}

/**
 * Write the trays (id -> trayFor) into a building geometry's roof vertices; `ranges` are its
 * fcBuildings index ranges, `matrix` its world matrix (or null). A range whose roof is not one
 * level (a setback) keeps its roof. Returns the number of roofs written.
 */
export function applyRoofTrays(geometry, matrix, ranges, trays) {
  const index = geometry.index, at = geometry.attributes ?? {};
  const pos = at.position, uv = at.uv, fac = at._facade;
  if (!index || !pos || !uv || !fac || !trays?.size || !Array.isArray(ranges)) return 0;
  const e = matrix?.elements ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  let written = 0;
  for (const [id, first, count] of ranges) {
    const tray = trays.get(id);
    if (!tray || !(count > 0)) continue;
    const seen = new Set(), roof = [];
    let y0 = Infinity, y1 = -Infinity;
    for (let i = first; i < Math.min(first + count, index.count); i++) {
      const v = index.getX(i);
      if (seen.has(v) || v >= pos.count || fac.getW(v) < 0.5) continue;
      seen.add(v);
      const px = pos.getX(v), py = pos.getY(v), pz = pos.getZ(v);
      const x = e[0] * px + e[4] * py + e[8] * pz + e[12], y = e[1] * px + e[5] * py + e[9] * pz + e[13], z = e[2] * px + e[6] * py + e[10] * pz + e[14];
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      roof.push([v, x * tray.ux + z * tray.uz, z * tray.ux - x * tray.uz]);
    }
    if (roof.length < 3 || y1 - y0 > 0.1) continue;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [, u, v] of roof) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const code = encodeTray((u1 - u0) / 2, (v1 - v0) / 2, tray.cls);
    if (!code) continue;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
    for (const [v, u, w] of roof) {
      uv.setXY(v, u - cu, w - cv);
      fac.setXYZW(v, code[0] / 255, code[1] / 255, code[2] / 255, code[3] / 255);
    }
    written++;
  }
  if (written) { uv.needsUpdate = true; fac.needsUpdate = true; }
  return written;
}

/**
 * Roof detail for one parcel into B. Returns the index counts it added to the base part
 * (seen at every distance) and to the near part (small items).
 */
export function addRoof(base, near, b, plan = roofPlan(b), neighbourTop = null) {
  if (!plan) return null;
  const { pts, H, area, shed, tower, commercial, residential, year } = plan;
  const id = String(b.id), y = b.topY;
  const r = (n) => rand(id, n);
  const b0 = base.idx.length, n0 = near.idx.length;
  const ccw = ringArea(pts) > 0;
  const trim = commercial ? CONCRETE[Math.floor(r(1) * CONCRETE.length)] : TRIM[Math.floor(r(1) * TRIM.length)];
  // Parapet: the outer face continues the wall, a pale cap, a darker inner face.
  const parapet = parapetOf(b, plan);
  if (parapet) {
    const { hp, t } = parapet;
    const inner = scale(INNER, 0.85 + r(4) * 0.4);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 0.8) continue;
      // Inward normal: left of the edge for a counter-clockwise ring (x right, z down the map).
      let nx = (ccw ? -dz : dz) / len, nz = (ccw ? dx : -dx) / len;
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
      if (!inside(pts, mx + nx * 0.05, mz + nz * 0.05)) { nx = -nx; nz = -nz; }
      // A party wall: the neighbour's height across this edge hides the outer face, or all of it.
      const next = neighbourTop ? neighbourTop(mx - nx * 0.6, mz - nz * 0.6, id) : -Infinity;
      if (next >= y + hp + 0.3) continue;
      const ia = [a[0] + nx * t, a[1] + nz * t], ic = [c[0] + nx * t, c[1] + nz * t];
      if (next < y + 0.3) base.quad([[a[0], y - 0.05, a[1]], [c[0], y - 0.05, c[1]], [c[0], y + hp, c[1]], [a[0], y + hp, a[1]]], [-nx, 0, -nz], scale(trim, 0.92));
      // Cap and inner face in one sloped quad: pale along the top, dark at its foot (two
      // triangles a side less than a cap plus a face, and the same read from the air).
      const sl = Math.hypot(t, hp), sn = [nx * hp / sl, t / sl, nz * hp / sl];
      const top = scale(trim, 1.06);
      const i0 = base.v(a[0], y + hp, a[1], ...sn, top), i1 = base.v(c[0], y + hp, c[1], ...sn, top);
      const i2 = base.v(ic[0], y + 0.02, ic[1], ...sn, inner), i3 = base.v(ia[0], y + 0.02, ia[1], ...sn, inner);
      base.idx.push(i0, i1, i2, i0, i2, i3);
    }
  }
  // Long axis of the roof, for equipment rows (the longest edge).
  const { ux, uz } = roofAxis(pts);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
  const placed = [];
  let salt = 100;
  // Rejection sampling: up to `tries` spots that keep `margin` from the parapet and others.
  const spot = (hw, hd, margin, tries = 14, preferEdge = false) => {
    let pick = null, pickD = Infinity;
    for (let k = 0; k < tries; k++) {
      const x = minX + (maxX - minX) * r(salt++), z = minZ + (maxZ - minZ) * r(salt++);
      if (!rectFits(pts, x, z, hw, hd, ux, uz, margin)) continue;
      const R = Math.hypot(hw, hd);
      if (placed.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2] + R + 0.4)) continue;
      if (!preferEdge) { pick = [x, z]; break; }
      const d = edgeDistance(pts, x, z);
      if (d < pickD) { pickD = d; pick = [x, z]; }
    }
    if (pick) placed.push([pick[0], pick[1], Math.hypot(hw, hd)]);
    return pick;
  };
  // Towers: a mechanical penthouse with louvres, and often a second plant box.
  if (tower && area > 120) {
    const s = Math.sqrt(area);
    const hw = Math.min(14, s * (0.2 + r(5) * 0.1)), hd = Math.min(10, s * (0.15 + r(6) * 0.08));
    const at = spot(hw, hd, 1.2, 20);
    if (at) {
      const ph = 3.2 + r(7) * 2.8;
      box(base, at[0], at[1], ux, uz, hw, hd, y, y + ph, scale(trim, 0.85), scale(METAL[1], 0.7));
      if (r(8) < 0.6) { const e = spot(hw * 0.5, hd * 0.6, 1.0); if (e) box(base, e[0], e[1], ux, uz, hw * 0.5, hd * 0.6, y, y + 1.6, METAL[Math.floor(r(9) * 4)]); }
    }
  }
  // Stair head: most flats of three storeys and more have one.
  if (!shed && !tower && H >= 8 && area >= 70 && r(10) < 0.78) {
    const hw = 1.05 + r(11) * 0.35, hd = 1.35 + r(12) * 0.45;
    const at = spot(hw, hd, 0.45);
    if (at) box(base, at[0], at[1], ux, uz, hw, hd, y, y + 2.3 + r(13) * 0.4, scale(trim, 0.95), scale(INNER, 1.2));
  }
  // Light wells: dark notches, usually against a party wall.
  if (residential && area >= 110 && r(14) < 0.65) {
    const wells = area > 320 ? 2 : 1;
    for (let k = 0; k < wells; k++) {
      const hw = 0.9 + r(15 + k) * 0.7, hd = 1.2 + r(17 + k) * 0.9;
      const at = spot(hw, hd, 0.3, 16, true);
      if (at) slab(base, at[0], at[1], ux, uz, hw, hd, y + 0.08, WELL);
    }
  }
  // Commercial plant: condensers and duct boxes.
  if ((commercial || area > 260) && !tower) {
    const n = 1 + Math.floor(r(20) * (area > 600 ? 4 : 2.5));
    for (let k = 0; k < n; k++) {
      const hw = 0.6 + r(21 + k) * 0.9, hd = 0.45 + r(25 + k) * 0.6;
      const at = spot(hw, hd, 0.6);
      if (at) box(near, at[0], at[1], ux, uz, hw, hd, y, y + 0.7 + r(29 + k) * 0.6, METAL[Math.floor(r(33 + k) * 4)]);
    }
  }
  // Skylights: pale glass or acrylic, low.
  const sky = Math.floor(r(40) * (area > 200 ? 4 : area > 60 ? 2.6 : 1.4));
  for (let k = 0; k < sky; k++) {
    const hw = 0.45 + r(41 + k) * 0.35, hd = 0.55 + r(45 + k) * 0.45;
    const at = spot(hw, hd, 0.5);
    if (at) box(near, at[0], at[1], ux, uz, hw, hd, y, y + 0.28, scale(trim, 0.9), GLASS[Math.floor(r(49 + k) * 3)]);
  }
  // A wooden roof deck on some flats.
  if (residential && H < 22 && area >= 60 && r(55) < 0.3) {
    const hw = 1.4 + r(56) * 1.2, hd = 1.4 + r(57) * 1.0;
    const at = spot(hw, hd, 0.4);
    if (at) box(near, at[0], at[1], ux, uz, hw, hd, y, y + 0.22, scale(DECK[Math.floor(r(58) * 3)], 0.8), DECK[Math.floor(r(58) * 3)]);
  }
  // Solar rows.
  if (area >= 80 && r(60) < 0.13) {
    const rows = 1 + Math.floor(r(61) * 3);
    for (let k = 0; k < rows; k++) {
      const hw = 1.6 + r(62 + k) * 1.8, hd = 0.85;
      const at = spot(hw, hd, 0.6);
      if (at) box(near, at[0], at[1], ux, uz, hw, hd, y + 0.15, y + 0.45, METAL[3], SOLAR);
    }
  }
  // Chimneys on the older houses.
  if (residential && year !== null && year < 1925 && r(70) < 0.55) {
    const n = 1 + Math.floor(r(71) * 2);
    for (let k = 0; k < n; k++) {
      const at = spot(0.3, 0.45, 0.25, 10, true);
      if (at) box(near, at[0], at[1], ux, uz, 0.3, 0.45, y, y + 1.1 + r(72 + k) * 0.6, BRICK[Math.floor(r(74 + k) * 3)]);
    }
  }
  // Water tanks: a few taller old blocks.
  if (H >= 22 && !tower && r(80) < 0.12) {
    const rr = 1.3 + r(81) * 0.7;
    const at = spot(rr, rr, 0.8);
    if (at) { box(near, at[0], at[1], ux, uz, rr * 0.8, rr * 0.8, y, y + 1.1, METAL[3]); drum(near, at[0], at[1], rr, y + 1.1, y + 3.6 + r(82), TANK[Math.floor(r(83) * 2)]); }
  }
  fixWinding(base, b0);
  fixWinding(near, n0);
  return { base: base.idx.length - b0, near: near.idx.length - n0 };
}

/**
 * Roof detail for many parcels. Each parcel gets an index range in the base part and one in
 * the near part, so a hidden parcel (a landmark took its place) can be collapsed later.
 */
export function buildRoofs(buildings, skip = () => false) {
  const steps = buildRoofsSteps(buildings, skip, Infinity);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** buildRoofs as steps of `chunk` parcels (a generator that returns the same result), for a frame budget. */
export function* buildRoofsSteps(buildings, skip = () => false, chunk = 6) {
  const base = new Buffers(), near = new Buffers();
  // Parcels by 20 m cell, for the party-wall test: the top of whatever stands at (x, z).
  const grid = new Map(), rings = new Map();
  for (const b of buildings) {
    const pts = b && typeof b.id === 'string' && b.underY === undefined ? cleanRing(b.footprint) : null;
    if (!pts) continue;
    rings.set(b.id, pts);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    for (let i = Math.floor(x0 / 20); i <= Math.floor(x1 / 20); i++) for (let j = Math.floor(z0 / 20); j <= Math.floor(z1 / 20); j++) {
      const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b);
    }
  }
  const neighbourTop = (x, z, self) => {
    let top = -Infinity;
    for (const o of grid.get(Math.floor(x / 20) + ',' + Math.floor(z / 20)) ?? []) {
      if (o.id !== self && o.topY > top && inside(rings.get(o.id), x, z)) top = o.topY;
    }
    return top;
  };
  yield;
  const ranges = [];
  let parcels = 0, seen = 0;
  for (const b of buildings) {
    if (++seen % chunk === 0) yield;
    if (!b || typeof b.id !== 'string' || skip(b.id)) continue;
    const bi = base.idx.length, ni = near.idx.length;
    const out = addRoof(base, near, b, roofPlan(b), neighbourTop);
    if (!out || (out.base === 0 && out.near === 0)) continue;
    parcels++;
    ranges.push([b.id, bi, out.base, ni, out.near]);
  }
  return { base, near, ranges, parcels };
}

export { Buffers as RoofBuffers };
