// Triangle collector for the Alamo Square models: flat-shaded triangles with a vertex colour, a surface
// pattern id (materials.js draws the pattern: siding, shingles, brick ...), pattern coordinates in metres on
// the face, and a light value (glass: 1 = a lit room at night, 2 = a lamp). One Mesher per material; the
// houses and the park become a few merged meshes.
//
// Points are given in a local frame; `frame` (a THREE.Matrix4) places them in the world when the geometry is
// built, so pattern coordinates stay small (house metres) and continuous across neighbouring faces.
import * as T from 'three';

const _a = new T.Vector3(), _b = new T.Vector3(), _n = new T.Vector3(), _t = new T.Vector3(), _bt = new T.Vector3();

export class Mesher {
  /** origin: subtracted from points for the pattern coordinates only (keeps them small and precise). */
  constructor(origin = [0, 0, 0]) {
    this.p = []; this.c = []; this.q = []; this.s = []; this.l = []; this.o = origin;
  }

  get triangles() { return this.p.length / 9; }

  /** One triangle a, b, c (counter-clockwise seen from its front). */
  tri(a, b, c, col, pat = 0, light = 0) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    _n.crossVectors(_a, _b);
    const len = _n.length();
    if (!(len > 1e-9)) return;
    _n.multiplyScalar(1 / len);
    // Pattern axes: across the face horizontally, then up the face (up the slope on a roof).
    if (Math.abs(_n.y) > 0.97) { _t.set(1, 0, 0); _bt.set(0, 0, -1); }
    else { _t.set(_n.z, 0, -_n.x).normalize(); _bt.crossVectors(_n, _t).normalize(); }
    for (const v of [a, b, c]) {
      this.p.push(v[0], v[1], v[2]);
      this.c.push(col[0], col[1], col[2]);
      const x = v[0] - this.o[0], y = v[1] - this.o[1], z = v[2] - this.o[2];
      this.q.push(x * _t.x + y * _t.y + z * _t.z, x * _bt.x + y * _bt.y + z * _bt.z);
      this.s.push(pat);
      this.l.push(light);
    }
  }

  /** Quad a, b, c, d in order round its edge, counter-clockwise seen from its front. */
  quad(a, b, c, d, col, pat = 0, light = 0) {
    this.tri(a, b, c, col, pat, light);
    this.tri(a, c, d, col, pat, light);
  }

  /** Quad a, b, c, d (in order round its edge) turned so its face points along dir. */
  quadFacing(a, b, c, d, col, dir, pat = 0, light = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) this.quad(d, c, b, a, col, pat, light);
    else this.quad(a, b, c, d, col, pat, light);
  }

  /** A polygon (convex or a fan from its first point) of 3D points, counter-clockwise from its front. */
  fan(points, col, pat = 0, light = 0) {
    for (let i = 1; i < points.length - 1; i++) this.tri(points[0], points[i], points[i + 1], col, pat, light);
  }

  /**
   * Axis-aligned box x0..x1, y0..y1, z0..z1 in the local frame. `skip` names faces left out
   * ('back' = -z, 'front' = +z, 'left' = -x, 'right' = +x, 'top', 'bottom'). `topCol` colours the top.
   */
  box(x0, x1, y0, y1, z0, z1, col, pat = 0, skip = '', topCol = col, light = 0) {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    if (!skip.includes('front')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, pat, light);
    if (!skip.includes('back')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, pat, light);
    if (!skip.includes('left')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, pat, light);
    if (!skip.includes('right')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, pat, light);
    if (!skip.includes('top')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], topCol, pat, light);
    if (!skip.includes('bottom')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, pat, light);
  }

  /** A solid of revolution on the y axis at (x, z): profile [[radius, y], ...] bottom to top. */
  lathe(x, z, profile, col, sides = 8, pat = 0, light = 0) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      for (let k = 0; k < profile.length - 1; k++) {
        const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
        this.quad([x + c0 * r0, y0, z + s0 * r0], [x + c0 * r1, y1, z + s0 * r1], [x + c1 * r1, y1, z + s1 * r1], [x + c1 * r0, y0, z + s1 * r0], col, pat, light);
      }
      const top = profile[profile.length - 1];
      if (top[0] > 0) this.tri([x, top[1], z], [x + c1 * top[0], top[1], z + s1 * top[0]], [x + c0 * top[0], top[1], z + s0 * top[0]], col, pat, light);
    }
  }

  /** Prism: a 2D ring [[x, z]] (any winding) extruded from y0 to y1. */
  prism(ring, y0, y1, col, pat = 0, { top = true, bottom = false, topCol = col } = {}) {
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length]; area += x0 * z1 - x1 * z0; }
    const r = area > 0 ? ring : [...ring].reverse(); // counter-clockwise in (x, z) seen from below = clockwise from above
    for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length];
      this.quad([bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz], col, pat);
    }
    if (top || bottom) {
      const tris = T.ShapeUtils.triangulateShape(r.map(([x, z]) => new T.Vector2(x, z)), []);
      for (let [i, j, k] of tris) {
        // Face up: (b - a) x (c - a) must have a positive y, i.e. (bz-az)(cx-ax) - (bx-ax)(cz-az) > 0.
        const up = (r[j][1] - r[i][1]) * (r[k][0] - r[i][0]) - (r[j][0] - r[i][0]) * (r[k][1] - r[i][1]);
        if (up < 0) [j, k] = [k, j];
        if (top) this.tri([r[i][0], y1, r[i][1]], [r[j][0], y1, r[j][1]], [r[k][0], y1, r[k][1]], topCol, pat);
        if (bottom) this.tri([r[i][0], y0, r[i][1]], [r[k][0], y0, r[k][1]], [r[j][0], y0, r[j][1]], col, pat);
      }
    }
  }

  /** Append another Mesher's triangles, each point through fn([x, y, z]) => [x, y, z] (a placement). */
  append(other, fn, flip = false) {
    for (let i = 0; i < other.p.length; i += 9) {
      const v = [0, 3, 6].map((o) => fn([other.p[i + o], other.p[i + o + 1], other.p[i + o + 2]]));
      const k = i / 3;
      const col = [other.c[i], other.c[i + 1], other.c[i + 2]];
      if (flip) this.tri(v[0], v[2], v[1], col, other.s[k], other.l[k]);
      else this.tri(v[0], v[1], v[2], col, other.s[k], other.l[k]);
    }
  }

  /** The geometry with the points placed by `frame` (Matrix4) and normals turned with it. */
  geometry(frame = null) {
    const n = this.p.length / 3, pos = new Float32Array(this.p), nor = new Float32Array(n * 3);
    const v = new T.Vector3(), w = new T.Vector3(), u = new T.Vector3();
    for (let i = 0; i < n; i += 3) {
      v.fromArray(pos, i * 3); w.fromArray(pos, i * 3 + 3); u.fromArray(pos, i * 3 + 6);
      w.sub(v); u.sub(v); w.cross(u).normalize();
      for (let k = 0; k < 3; k++) w.toArray(nor, (i + k) * 3);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(nor, 3));
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('patUv', new T.BufferAttribute(new Float32Array(this.q), 2));
    g.setAttribute('pat', new T.BufferAttribute(new Float32Array(this.s), 1));
    g.setAttribute('light', new T.BufferAttribute(new Float32Array(this.l), 1));
    if (frame) g.applyMatrix4(frame);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const _c = new T.Color();
/** Linear RGB of an sRGB hex colour (three.js vertex colours are linear). */
export function rgb(hex) { _c.set(hex); return [_c.r, _c.g, _c.b]; }
/** A colour scaled by k (shade) and mixed toward `toward` by m. */
export function tone(col, k = 1, toward = null, m = 0) {
  const t = toward ?? col;
  return [(col[0] + (t[0] - col[0]) * m) * k, (col[1] + (t[1] - col[1]) * m) * k, (col[2] + (t[2] - col[2]) * m) * k];
}
