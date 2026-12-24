// Geometry helpers for the ballpark: a triangle collector with flat normals, vertex colours and
// UVs, and small 2D polygon tools. Pure JavaScript; `toGeometry()` makes the three.js buffers.
// World frame: metres, +x east, +y up, +z south (src/geo/project.ts).
import * as T from 'three';
import { spendLists } from '../spent-lists.mjs';

export const rgb = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };

function normalOf(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** Collects triangles. Each face gets its own vertices (flat shading, crisp masonry edges). */
export class Builder {
  constructor(name = 'part') { this.name = name; this.p = []; this.n = []; this.c = []; this.uv = []; this.i = []; }
  get vertices() { return this.p.length / 3; }
  get triangles() { return this.i.length / 3; }
  /** Quad a b c d, counter-clockwise seen from its front. uvs: four [u, v] pairs (optional). */
  quad(a, b, c, d, color, uvs) {
    const n = normalOf(a, b, c), o = this.vertices;
    const q = uvs ?? [[0, 0], [1, 0], [1, 1], [0, 1]];
    [a, b, c, d].forEach((p, k) => { this.p.push(p[0], p[1], p[2]); this.n.push(...n); this.c.push(...color); this.uv.push(q[k][0], q[k][1]); });
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  tri(a, b, c, color, uvs) {
    const n = normalOf(a, b, c), o = this.vertices;
    const q = uvs ?? [[0, 0], [1, 0], [1, 1]];
    [a, b, c].forEach((p, k) => { this.p.push(p[0], p[1], p[2]); this.n.push(...n); this.c.push(...color); this.uv.push(q[k][0], q[k][1]); });
    this.i.push(o, o + 1, o + 2);
  }
  /**
   * A vertical wall face from (x0,z0) to (x1,z1) between heights y0 and y1, facing the side to
   * the right of travel (+90 degrees clockwise seen from above). UV in metres (u along, v up).
   */
  wall(x0, z0, x1, z1, y0, y1, color, u0 = 0) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    this.quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], color,
      [[u0, y0], [u0 + len, y0], [u0 + len, y1], [u0, y1]]);
  }
  /** Horizontal polygon (x,z ring, any winding) at height y facing up (or down). UV = world x,z. */
  floor(ring, y, color, down = false, uvScale = 1) {
    const pts = ring.map(([x, z]) => new T.Vector2(x, z));
    if (T.ShapeUtils.isClockWise(pts)) pts.reverse();
    const tris = T.ShapeUtils.triangulateShape(pts, []);
    for (const [a, b, c] of tris) {
      const A = [pts[a].x, y, pts[a].y], B = [pts[b].x, y, pts[b].y], C = [pts[c].x, y, pts[c].y];
      const uv = (P) => [P[0] * uvScale, P[2] * uvScale];
      // The triangulator's winding is not promised: orient each triangle by its normal.
      const up = normalOf(A, B, C)[1] > 0;
      if (up !== down) this.tri(A, B, C, color, [uv(A), uv(B), uv(C)]);
      else this.tri(A, C, B, color, [uv(A), uv(C), uv(B)]);
    }
  }
  /** Oriented box: centre (x, z), base y0, top y1, size along heading (len) and across (wid). */
  box(x, z, heading, len, wid, y0, y1, color, { top = true, bottom = false, topColor = color } = {}) {
    const fx = Math.sin(heading), fz = -Math.cos(heading), rx = Math.cos(heading), rz = Math.sin(heading);
    const P = (a, b) => [x + fx * a + rx * b, z + fz * a + rz * b];
    const c = [P(len / 2, -wid / 2), P(len / 2, wid / 2), P(-len / 2, wid / 2), P(-len / 2, -wid / 2)];
    // c runs clockwise seen from above; walk it backwards so every wall faces out.
    for (let k = 4; k > 0; k--) {
      const [ax, az] = c[k % 4], [bx, bz] = c[k - 1];
      this.wall(ax, az, bx, bz, y0, y1, color);
    }
    if (top) this.quad([c[0][0], y1, c[0][1]], [c[3][0], y1, c[3][1]], [c[2][0], y1, c[2][1]], [c[1][0], y1, c[1][1]], topColor);
    if (bottom) this.quad([c[0][0], y0, c[0][1]], [c[1][0], y0, c[1][1]], [c[2][0], y0, c[2][1]], [c[3][0], y0, c[3][1]], color);
  }
  /** Four-faced rectangular steel or timber member, including its far silhouette. */
  beam(from, to, width, color, height=width) {
    const a=new T.Vector3(...from), b=new T.Vector3(...to);
    const axis=b.clone().sub(a);
    if(axis.lengthSq()<1e-8)return;
    axis.normalize();
    const ref=Math.abs(axis.y)>.98?new T.Vector3(1,0,0):new T.Vector3(0,1,0);
    const side=new T.Vector3().crossVectors(axis,ref).normalize().multiplyScalar(width/2);
    const up=new T.Vector3().crossVectors(side,axis).normalize().multiplyScalar(height/2);
    const corners = c => [[-1,-1],[-1,1],[1,1],[1,-1]].map(([s,h])=>c.clone().addScaledVector(side,s).addScaledVector(up,h).toArray());
    const start=corners(a),end=corners(b);
    for(let i=0;i<4;i++){const j=(i+1)%4;this.quad(start[i],start[j],end[j],end[i],color);}
    this.quad(...start.toReversed(),color);this.quad(...end,color);
  }
  /** Vertical cylinder (open or capped) of n sides. */
  cylinder(x, z, r0, r1, y0, y1, n, color, cap = true) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
      const p = (ang, r, y) => [x + Math.cos(ang) * r, y, z + Math.sin(ang) * r];
      this.quad(p(a, r0, y0), p(a, r1, y1), p(b, r1, y1), p(b, r0, y0), color);
      if (cap) this.tri(p(a, r1, y1), [x, y1, z], p(b, r1, y1), color);
    }
  }
  append(other) {
    const o = this.vertices;
    this.p.push(...other.p); this.n.push(...other.n); this.c.push(...other.c); this.uv.push(...other.uv);
    for (const k of other.i) this.i.push(k + o);
    return this;
  }
  toGeometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.vertices > 65535 ? new T.Uint32BufferAttribute(this.i, 1) : new T.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.name = this.name;
    spendLists(this, 'p', 'n', 'c', 'uv', 'i');
    return g;
  }
}

/** Signed area of an x,z ring (positive when counter-clockwise in x right, z down). */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length]; a += x0 * z1 - x1 * z0; }
  return a / 2;
}

export function pointInRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from (x, z) to the segment a-b, and the parameter of the nearest point. */
export function segmentDistance(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return { d: Math.hypot(ax + dx * t - x, az + dz * t - z), t };
}

export function distanceToRing(ring, x, z, closed = true) {
  let best = Infinity;
  const n = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < n; i++) best = Math.min(best, segmentDistance(x, z, ring[i], ring[(i + 1) % ring.length]).d);
  return best;
}

/** Nearest hit of the ray (x,z)+t(dx,dz), t >= 0, with a ring's edges: t or Infinity. */
export function rayHit(ring, x, z, dx, dz, closed = true) {
  let best = Infinity;
  const n = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - x) * ez - (az - z) * ex) / den, s = ((ax - x) * dz - (az - z) * dx) / den;
    if (t >= 0 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return best;
}

/** Resample an open polyline every `step` metres (keeps both ends). */
export function resample(line, step) {
  const out = [line[0]];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i];
    const len = Math.hypot(bx - ax, bz - az);
    let t = step - carry;
    while (t < len - 1e-6) { out.push([ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len]); t += step; }
    carry = (carry + len) % step;
  }
  const last = line.at(-1), prev = out.at(-1);
  if (Math.hypot(last[0] - prev[0], last[1] - prev[1]) > step * 0.35) out.push(last); else out[out.length - 1] = last;
  return out;
}

/** Centripetal-style Catmull-Rom smoothing of an open polyline, `per` points per span. */
export function smooth(line, per = 4) {
  const out = [];
  for (let i = 0; i < line.length - 1; i++) {
    const p0 = line[Math.max(0, i - 1)], p1 = line[i], p2 = line[i + 1], p3 = line[Math.min(line.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(line.at(-1));
  return out;
}

/** Offset an open polyline sideways by d (positive: to the right of travel, seen from above). */
export function offsetLine(line, d) {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
    // Right of travel for heading (tx, tz) in x-east / z-south: (-tz, tx).
    return [p[0] - (tz / l) * d, p[1] + (tx / l) * d];
  });
}

export function lineLength(line) {
  let s = 0;
  for (let i = 1; i < line.length; i++) s += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return s;
}

/** Point and unit tangent at arc length s along an open polyline. */
export function along(line, s) {
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (acc + len >= s || i === line.length - 1) {
      const t = len ? Math.max(0, Math.min(1, (s - acc) / len)) : 0;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: (bx - ax) / (len || 1), tz: (bz - az) / (len || 1) };
    }
    acc += len;
  }
  return { x: line[0][0], z: line[0][1], tx: 1, tz: 0 };
}

/** Deterministic hash in [0, 1) for seeded variety (no Math.random). */
export function hash01(a, b = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
