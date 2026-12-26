// Triangle collector for the Lombard Street block: flat-shaded triangles with a vertex colour, a surface pattern
// id (materials.js draws it: brick pavers, concrete, leaves, stucco ...), pattern coordinates in metres and a
// light value (glass: 1 = a lit room at night). One Mesher per material; the block becomes a few merged meshes.
import * as T from 'three';
import { spendLists } from '../spent-lists.mjs';

const _a = new T.Vector3(), _b = new T.Vector3(), _n = new T.Vector3(), _t = new T.Vector3(), _bt = new T.Vector3();

export class Mesher {
  constructor() { this.p = []; this.c = []; this.q = []; this.s = []; this.l = []; }

  get triangles() { return this.p.length / 9; }

  /**
   * One triangle a, b, c (counter-clockwise seen from its front). uv: three [x, y] pattern coordinates (metres);
   * left out, they are taken on the face: across it horizontally, then up it (on a level face: x east, y north).
   */
  tri(a, b, c, col, pat = 0, uv = null, light = 0) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    _n.crossVectors(_a, _b);
    const len = _n.length();
    if (!(len > 1e-10)) return;
    if (!uv) {
      _n.multiplyScalar(1 / len);
      if (Math.abs(_n.y) > 0.97) { _t.set(1, 0, 0); _bt.set(0, 0, -1); }
      else { _t.set(_n.z, 0, -_n.x).normalize(); _bt.crossVectors(_n, _t).normalize(); }
    }
    const pts = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const v = pts[i], k = Array.isArray(col[0]) ? col[i] : col;
      this.p.push(v[0], v[1], v[2]);
      this.c.push(k[0], k[1], k[2]);
      if (uv) this.q.push(uv[i][0], uv[i][1]);
      else this.q.push(v[0] * _t.x + v[1] * _t.y + v[2] * _t.z, v[0] * _bt.x + v[1] * _bt.y + v[2] * _bt.z);
      this.s.push(pat);
      this.l.push(light);
    }
  }

  /** Quad a, b, c, d in order round its edge, counter-clockwise seen from its front. uv: four pairs or null. */
  quad(a, b, c, d, col, pat = 0, uv = null, light = 0) {
    const k = Array.isArray(col[0]) ? col : null;
    this.tri(a, b, c, k ? [k[0], k[1], k[2]] : col, pat, uv && [uv[0], uv[1], uv[2]], light);
    this.tri(a, c, d, k ? [k[0], k[2], k[3]] : col, pat, uv && [uv[0], uv[2], uv[3]], light);
  }

  /** Quad turned so that its front faces along dir. */
  quadFacing(a, b, c, d, col, dir, pat = 0, uv = null, light = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) this.quad(d, c, b, a, col, pat, uv && [uv[3], uv[2], uv[1], uv[0]], light);
    else this.quad(a, b, c, d, col, pat, uv, light);
  }

  /** A fan from the first point (convex polygons), counter-clockwise from its front. */
  fan(points, col, pat = 0, light = 0) {
    for (let i = 1; i < points.length - 1; i++) this.tri(points[0], points[i], points[i + 1], col, pat, null, light);
  }

  /** Axis-aligned box. skip names faces left out: 'front' (+z), 'back' (-z), 'left' (-x), 'right' (+x), 'top', 'bottom'. */
  box(x0, x1, y0, y1, z0, z1, col, pat = 0, skip = '', topCol = col) {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    if (!skip.includes('front')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, pat);
    if (!skip.includes('back')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, pat);
    if (!skip.includes('left')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, pat);
    if (!skip.includes('right')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, pat);
    if (!skip.includes('top')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], topCol, pat);
    if (!skip.includes('bottom')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, pat);
  }

  /** A solid of revolution on the y axis at (x, z): profile [[radius, y], ...] bottom to top. */
  lathe(x, z, profile, col, sides = 8, pat = 0) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      for (let k = 0; k < profile.length - 1; k++) {
        const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
        this.quad([x + c0 * r0, y0, z + s0 * r0], [x + c0 * r1, y1, z + s0 * r1], [x + c1 * r1, y1, z + s1 * r1], [x + c1 * r0, y0, z + s1 * r0], col, pat);
      }
      const top = profile[profile.length - 1];
      if (top[0] > 0) this.tri([x, top[1], z], [x + c1 * top[0], top[1], z + s1 * top[0]], [x + c0 * top[0], top[1], z + s0 * top[0]], col, pat);
    }
  }

  /** A tube of `sides` faces from a to b (world points), radius r: rails and posts. */
  tube(a, b, r, col, sides = 4, pat = 0) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _a.length();
    if (len < 1e-5) return;
    _a.multiplyScalar(1 / len);
    if (Math.abs(_a.y) > 0.95) _t.set(1, 0, 0); else _t.set(0, 1, 0);
    _b.crossVectors(_a, _t).normalize(); _n.crossVectors(_a, _b);
    const ring = (o) => Array.from({ length: sides }, (_, i) => { const t = (i + 0.5) / sides * Math.PI * 2, cx = Math.cos(t) * r, sx = Math.sin(t) * r; return [o[0] + _b.x * cx + _n.x * sx, o[1] + _b.y * cx + _n.y * sx, o[2] + _b.z * cx + _n.z * sx]; });
    const A = ring(a), B = ring(b);
    for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; this.quad(A[i], B[i], B[j], A[j], col, pat); }
  }

  /** A blob: an icosahedron (20 faces) or a subdivided one (80) at c with radii [rx, ry, rz], lumpy by `lump`. */
  blob(c, r, col, pat = 0, detail = 0, lump = 0, seed = 1) {
    const g = BLOBS[detail] ?? (BLOBS[detail] = blobPoints(detail));
    const h = (x, y, z) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453; return v - Math.floor(v); };
    const P = (i) => { const x = g[i], y = g[i + 1], z = g[i + 2], k = 1 + lump * (h(x, y, z) - 0.5) * 2; return [c[0] + x * r[0] * k, c[1] + y * r[1] * k, c[2] + z * r[2] * k]; };
    for (let i = 0; i < g.length; i += 9) this.tri(P(i), P(i + 3), P(i + 6), col, pat);
  }

  /** The geometry (non-indexed, flat normals). */
  geometry() {
    const n = this.p.length / 3, pos = new Float32Array(this.p), nor = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 3) {
      _a.fromArray(pos, i * 3); _b.fromArray(pos, i * 3 + 3); _n.fromArray(pos, i * 3 + 6);
      _b.sub(_a); _n.sub(_a); _b.cross(_n).normalize();
      for (let k = 0; k < 3; k++) _b.toArray(nor, (i + k) * 3);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(nor, 3));
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('patUv', new T.BufferAttribute(new Float32Array(this.q), 2));
    g.setAttribute('pat', new T.BufferAttribute(new Float32Array(this.s), 1));
    g.setAttribute('light', new T.BufferAttribute(new Float32Array(this.l), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    spendLists(this, 'p', 'c', 'q', 's', 'l');
    return g;
  }
}

const BLOBS = {};
function blobPoints(detail) {
  const g = new T.IcosahedronGeometry(1, detail);
  return Array.from(g.getAttribute('position').array);
}

const _c = new T.Color();
/** Linear RGB of an sRGB hex colour (three.js vertex colours are linear). */
export function rgb(hex) { _c.set(hex); return [_c.r, _c.g, _c.b]; }
/** A colour scaled by k and mixed toward `toward` by m. */
export function tone(col, k = 1, toward = null, m = 0) {
  const t = toward ?? col;
  return [(col[0] + (t[0] - col[0]) * m) * k, (col[1] + (t[1] - col[1]) * m) * k, (col[2] + (t[2] - col[2]) * m) * k];
}
/** A stable 0..1 number from numbers. */
export function hash(...v) {
  let h = 0x9e3779b9;
  for (const x of v) { h = Math.imul(h ^ (Math.floor(x * 977) | 0), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; }
  return (h >>> 0) / 4294967296;
}
