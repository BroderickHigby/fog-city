import {beachSandTexture,sandShader} from '../landscape/sand-detail.js';
// Geometry kit for the Marina landmarks: flat-shaded triangles with vertex colours, collected per
// material and merged into one mesh per material, so a whole site costs a few draw calls.
// Coordinates: Fog City metres (src/geo/project.ts: origin the Ferry Building clock tower,
// +x east, +y up, +z south). Rings are [x, z] pairs in either winding.
import * as T from 'three';
import { pointKey } from '../fixed.mjs';
import { spendLists } from '../spent-lists.mjs';
import { SCRUB_MEAN, coverTextures } from '../city/cover-scans.js';
import { runSteps } from '../air-perf/steps.mjs';

const color = new T.Color();

/** Linear RGB of an sRGB hex colour, as three.js stores vertex colours. */
export function rgb(hex) {
  color.set(hex);
  return [color.r, color.g, color.b];
}

/** Signed area of a ring (positive when counter-clockwise in x, z). */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
    a += x0 * z1 - x1 * z0;
  }
  return a / 2;
}

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Triangles of a polygon with optional holes: arrays of [[x,z],[x,z],[x,z]], each ordered so its
 * face points up (+y) when drawn a, b, c.
 */
export function triangulate(ring, holes = []) {
  const contour = ring.map(([x, z]) => new T.Vector2(x, z));
  const hs = holes.map((h) => h.map(([x, z]) => new T.Vector2(x, z)));
  const all = [...ring, ...holes.flat()];
  return T.ShapeUtils.triangulateShape(contour, hs).map((f) => {
    const [a, b, c] = f.map((i) => all[i]);
    return ringArea([a, b, c]) < 0 ? [a, b, c] : [a, c, b];
  });
}

/** A point `along` metres down a heading (compass bearing, radians) and `across` to its right. */
export function offset(x, z, heading, along, across = 0) {
  const fx = Math.sin(heading), fz = -Math.cos(heading);
  return [x + fx * along - fz * across, z + fz * along + fx * across];
}

// The same corners again and again (load time, 2026-12-29): a district has thousands of posts, rails and shrubs. The
// directions of a round bar's sides and the corners of a ball are worked out once, and no list is made for each corner.
const rounds = new Map(), balls = new Map(), HALF = new Float64Array(2 * 3 * 64);
/** The cosines and sines of `sides` directions round a circle: [cos, sin, cos, sin, ...]. */
function round(sides) {
  let at = rounds.get(sides);
  if (at) return at;
  rounds.set(sides, at = new Float64Array(2 * sides));
  for (let i = 0; i < sides; i++) {
    const t = (i / sides) * Math.PI * 2;
    at[2 * i] = Math.cos(t); at[2 * i + 1] = Math.sin(t);
  }
  return at;
}
/** The corners of T.IcosahedronGeometry(r, detail) are Math.fround(r * these): its own sums, before they are rounded. */
function ballCorners(detail) {
  let list = balls.get(detail);
  if (list) return list;
  const t = (1 + Math.sqrt(5)) / 2, cols = detail + 1, v = new T.Vector3();
  const at = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => new T.Vector3(...p));
  const faces = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const out = [], put = (p) => { v.copy(p).normalize(); out.push(v.x, v.y, v.z); };
  for (let f = 0; f < faces.length; f += 3) {
    const [a, b, c] = [at[faces[f]], at[faces[f + 1]], at[faces[f + 2]]], rows = [];
    for (let i = 0; i <= cols; i++) {
      const from = a.clone().lerp(c, i / cols), to = b.clone().lerp(c, i / cols), n = cols - i;
      rows.push(Array.from({ length: n + 1 }, (_, j) => (j === 0 && i === cols ? from : from.clone().lerp(to, j / n))));
    }
    for (let i = 0; i < cols; i++) for (let j = 0; j < 2 * (cols - i) - 1; j++) {
      const k = Math.floor(j / 2);
      if (j % 2 === 0) { put(rows[i][k + 1]); put(rows[i + 1][k]); put(rows[i][k]); } else { put(rows[i][k + 1]); put(rows[i + 1][k + 1]); put(rows[i + 1][k]); }
    }
  }
  balls.set(detail, list = Float64Array.from(out));
  return list;
}

/** Collects triangles for one material. */
export class Builder {
  constructor() {
    this.p = [];
    this.c = [];
  }

  get triangles() {
    return this.p.length / 9;
  }

  tri(a, b, c, col) {
    // Faces are drawn single-sided; keep them facing the normal of a, b, c.
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  }

  /** Quad a-b-c-d in order; seen from the side where a->b->c turns counter-clockwise. */
  quad(a, b, c, d, col) {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }

  /** A triangle turned so its face points along `dir` (3D). */
  triFacing(a, b, c, col, dir) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) this.tri(a, c, b, col);
    else this.tri(a, b, c, col);
  }

  /** A planar quad a-b-c-d (in order round its edge) turned to face `dir`. */
  quadFacing(a, b, c, d, col, dir) {
    this.triFacing(a, b, c, col, dir);
    this.triFacing(a, c, d, col, dir);
  }

  /** A low-poly ball (a tree crown, a shrub), squashed by `sy` vertically. */
  ball(x, y, z, r, col, sy = 1, detail = 1) {
    const at = ballCorners(detail), { p, c } = this, f = Math.fround, [red, green, blue] = col;
    if (this.tri !== PLAIN) {
      const v = (i) => [x + f(at[i] * r), y + f(at[i + 1] * r) * sy, z + f(at[i + 2] * r)];
      for (let i = 0; i < at.length; i += 9) this.tri(v(i), v(i + 3), v(i + 6), col);
      return;
    }
    for (let i = 0; i < at.length; i += 9) {
      p.push(x + f(at[i] * r), y + f(at[i + 1] * r) * sy, z + f(at[i + 2] * r), x + f(at[i + 3] * r), y + f(at[i + 4] * r) * sy, z + f(at[i + 5] * r),
        x + f(at[i + 6] * r), y + f(at[i + 7] * r) * sy, z + f(at[i + 8] * r));
      c.push(red, green, blue, red, green, blue, red, green, blue);
    }
  }

  /**
   * Extrude a 2D profile [[p, q], ...] between two placements: map(p, q, k) gives the 3D point of
   * profile point (p, q) at k = 0 or 1 (and anywhere between). Side faces point away from the
   * profile's centre; end caps point away from each other. `sideColor(i)` colours the face of
   * profile edge i (from point i to i + 1).
   */
  extrude(profile, map, col, { caps = true, capColor = col, sideColor = null } = {}) {
    const cp = profile.reduce((s, p) => s + p[0], 0) / profile.length, cq = profile.reduce((s, p) => s + p[1], 0) / profile.length;
    const mid = map(cp, cq, 0.5);
    for (let i = 0; i < profile.length; i++) {
      const [p0, q0] = profile[i], [p1, q1] = profile[(i + 1) % profile.length];
      const m = map((p0 + p1) / 2, (q0 + q1) / 2, 0.5);
      const dir = [m[0] - mid[0], m[1] - mid[1], m[2] - mid[2]];
      this.quadFacing(map(p0, q0, 0), map(p1, q1, 0), map(p1, q1, 1), map(p0, q0, 1), sideColor ? sideColor(i) : col, dir);
    }
    if (!caps) return;
    const a = map(cp, cq, 0), b = map(cp, cq, 1);
    const along = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    for (const [t0, t1, t2] of triangulate(profile)) {
      this.triFacing(map(...t0, 1), map(...t1, 1), map(...t2, 1), capColor, along);
      this.triFacing(map(...t0, 0), map(...t1, 0), map(...t2, 0), capColor, along.map((v) => -v));
    }
  }

  /** A flat polygon (vertical or sloped) given as 3D points, turned to face `dir`. */
  polygonFacing(points, col, dir) {
    for (let i = 1; i < points.length - 1; i++) this.triFacing(points[0], points[i], points[i + 1], col, dir);
  }

  /** Both faces of a thin panel. */
  panel(a, b, c, d, col) {
    this.quad(a, b, c, d, col);
    this.quad(a, d, c, b, col);
  }

  /** Oriented box centred on (x, z) at height y0..y0+h, `length` along heading, `width` across. */
  box(x, y0, z, length, width, h, heading, col, { top = col, bottom = false } = {}) {
    const c = [
      offset(x, z, heading, -length / 2, -width / 2),
      offset(x, z, heading, -length / 2, width / 2),
      offset(x, z, heading, length / 2, width / 2),
      offset(x, z, heading, length / 2, -width / 2),
    ];
    this.prism(c, y0, y0 + h, col, { top, bottom });
  }

  /** Box between two ground points (a beam, a rail, a bench seat). */
  beam(ax, ay, az, bx, by, bz, width, height, col) {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1e-6;
    const sx = (-dz / len) * width / 2, sz = (dx / len) * width / 2;
    const p = [
      [ax - sx, ay, az - sz], [ax + sx, ay, az + sz], [bx + sx, by, bz + sz], [bx - sx, by, bz - sz],
    ];
    const q = p.map(([x, y, z]) => [x, y + height, z]);
    this.quad(q[0], q[1], q[2], q[3], col);
    this.quad(p[3], p[2], p[1], p[0], col);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(p[i], p[j], q[j], q[i], col);
    }
  }

  /** A round bar or post from a to b (3D points), `sides` facets, no caps. */
  rod(a, b, r, col, sides = 6) {
    const [ax, ay, az] = a, [bx, by, bz] = b;
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-6) return;
    const one = 1 / len; dx *= one; dy *= one; dz *= one;
    // u: across the bar and level (across x where the bar stands upright); v: across both
    let ux, uy, uz;
    if (Math.abs(dy) < 0.9) { ux = dy * 0 - dz * 1; uy = dz * 0 - dx * 0; uz = dx * 1 - dy * 0; } else { ux = dy * 0 - dz * 0; uy = dz * 1 - dx * 0; uz = dx * 0 - dy * 1; }
    const flat = 1 / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1); ux *= flat; uy *= flat; uz *= flat;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const turn = round(sides), at = sides <= 64 ? HALF : new Float64Array(6 * sides), { p, c } = this, [red, green, blue] = col;
    for (let i = 0, k = 0; i < sides; i++, k += 6) {
      const cu = turn[2 * i] * r, sv = turn[2 * i + 1] * r;
      at[k] = ax + ux * cu + vx * sv; at[k + 1] = ay + uy * cu + vy * sv; at[k + 2] = az + uz * cu + vz * sv;
      at[k + 3] = bx + ux * cu + vx * sv; at[k + 4] = by + uy * cu + vy * sv; at[k + 5] = bz + uz * cu + vz * sv;
    }
    if (this.tri !== PLAIN) {
      const v = (k) => [at[k], at[k + 1], at[k + 2]], ring = Array.from({ length: sides }, (_, i) => [v(6 * i), v(6 * i + 3)]);
      for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; this.quad(ring[i][0], ring[j][0], ring[j][1], ring[i][1], col); }
      return;
    }
    for (let i = 0; i < sides; i++) {
      const k = 6 * i, j = 6 * ((i + 1) % sides);
      p.push(at[k], at[k + 1], at[k + 2], at[j], at[j + 1], at[j + 2], at[j + 3], at[j + 4], at[j + 5],
        at[k], at[k + 1], at[k + 2], at[j + 3], at[j + 4], at[j + 5], at[k + 3], at[k + 4], at[k + 5]);
      c.push(red, green, blue, red, green, blue, red, green, blue, red, green, blue, red, green, blue, red, green, blue);
    }
  }

  /** Vertical cylinder (a pile, a post) with a top cap. */
  cylinder(x, y0, z, r, h, col, sides = 8, cap = true) {
    this.rod([x, y0, z], [x, y0 + h, z], r, col, sides);
    if (!cap) return;
    const at = round(sides), y = y0 + h, { p, c } = this, [red, green, blue] = col;
    if (this.tri !== PLAIN) {
      const v = (i) => [x + at[2 * i] * r, y, z + at[2 * i + 1] * r];
      for (let i = 1; i < sides - 1; i++) this.tri(v(0), v(i + 1), v(i), col);
      return;
    }
    for (let i = 1; i < sides - 1; i++) {
      p.push(x + at[0] * r, y, z + at[1] * r, x + at[2 * i + 2] * r, y, z + at[2 * i + 3] * r, x + at[2 * i] * r, y, z + at[2 * i + 1] * r);
      c.push(red, green, blue, red, green, blue, red, green, blue);
    }
  }

  /**
   * Extrude a ring from y0 to y1 (numbers, or functions of (x, z) for a sloping base or top).
   * Walls face outward whatever the ring's winding.
   */
  prism(ring, y0, y1, col, { top = col, bottom = false, walls = true } = {}) {
    const lo = typeof y0 === 'function' ? y0 : () => y0;
    const hi = typeof y1 === 'function' ? y1 : () => y1;
    const r = ringArea(ring) > 0 ? ring : [...ring].reverse();
    if (walls) {
      for (let i = 0; i < r.length; i++) {
        const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length];
        this.quad([x0, lo(x0, z0), z0], [x0, hi(x0, z0), z0], [x1, hi(x1, z1), z1], [x1, lo(x1, z1), z1], col);
      }
    }
    if (top) for (const [a, b, c] of triangulate(r)) this.tri([a[0], hi(...a), a[1]], [b[0], hi(...b), b[1]], [c[0], hi(...c), c[1]], top);
    if (bottom) for (const [a, b, c] of triangulate(r)) this.tri([a[0], lo(...a), a[1]], [c[0], lo(...c), c[1]], [b[0], lo(...b), b[1]], bottom);
  }

  /**
   * A flat ground cover (court, path, lot) that follows the drawn ground: the polygon is
   * triangulated, then split until no edge is longer than `step`, and every vertex is set at
   * ground(x, z) + lift.
   */
  drape(ring, ground, lift, col, step = 3, holes = []) {
    const r = ringArea(ring) > 0 ? ring : [...ring].reverse();
    const hs = holes.map((h) => (ringArea(h) > 0 ? [...h].reverse() : h));
    const out = [], far = Math.hypot;
    // (a triangle and the lengths of its edges ab, bc and ca: a half keeps one of them)
    const split = (ax, az, bx, bz, cx, cz, ab, bc, ca, depth) => {
      const m = Math.max(ab, bc, ca);
      if (m <= step || depth > 14) { out.push(ax, az, bx, bz, cx, cz); return; }
      if (m === ab) {
        const x = (ax + bx) / 2, z = (az + bz) / 2, over = far(x - cx, z - cz);
        split(ax, az, x, z, cx, cz, far(ax - x, az - z), over, ca, depth + 1); split(x, z, bx, bz, cx, cz, far(x - bx, z - bz), bc, over, depth + 1);
      } else if (m === bc) {
        const x = (bx + cx) / 2, z = (bz + cz) / 2, over = far(x - ax, z - az);
        split(ax, az, bx, bz, x, z, ab, far(bx - x, bz - z), over, depth + 1); split(ax, az, x, z, cx, cz, over, far(x - cx, z - cz), ca, depth + 1);
      } else {
        const x = (cx + ax) / 2, z = (cz + az) / 2, over = far(bx - x, bz - z);
        split(ax, az, bx, bz, x, z, ab, over, far(x - ax, z - az), depth + 1); split(x, z, bx, bz, cx, cz, over, bc, far(cx - x, cz - z), depth + 1);
      }
    };
    for (const [[ax, az], [bx, bz], [cx, cz]] of triangulate(r, hs)) split(ax, az, bx, bz, cx, cz, far(ax - bx, az - bz), far(bx - cx, bz - cz), far(cx - ax, cz - az), 0);
    const y = new Map(), { p, c } = this, [red, green, blue] = col, own = this.tri !== PLAIN, corners = [];
    for (let i = 0; i < out.length; i += 2) {
      const x = out[i], z = out[i + 1], k = pointKey(x, z);
      let at = y.get(k);
      if (at === undefined) y.set(k, at = ground(x, z) + lift);
      if (own) corners.push([x, at, z]); else { p.push(x, at, z); c.push(red, green, blue); }
    }
    for (let i = 0; i < corners.length; i += 3) this.tri(corners[i], corners[i + 1], corners[i + 2], col);
  }

  /** A painted line on the ground from a to b ([x, z]), `width` wide, split every `step` metres. */
  stripe(a, b, width, ground, lift, col, step = 2) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 1e-3) return;
    const nx = (-dz / len) * width / 2, nz = (dx / len) * width / 2;
    const n = Math.max(1, Math.ceil(len / step));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = a[0] + dx * t, z = a[1] + dz * t;
      const l = [x - nx, ground(x - nx, z - nz) + lift, z - nz], r = [x + nx, ground(x + nx, z + nz) + lift, z + nz];
      if (prev) this.quad(prev[0], prev[1], r, l, col);
      prev = [l, r];
    }
  }

  /** A painted polyline loop (court boundary, outline). */
  outline(ring, width, ground, lift, col, closed = true) {
    const n = closed ? ring.length : ring.length - 1;
    for (let i = 0; i < n; i++) this.stripe(ring[i], ring[(i + 1) % ring.length], width, ground, lift, col);
  }

  /** A painted disc or ring on the ground. */
  disc(x, z, r0, r1, ground, lift, col, sides = 20) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const p = (rad, t) => { const px = x + Math.cos(t) * rad, pz = z + Math.sin(t) * rad; return [px, ground(px, pz) + lift, pz]; };
      if (r0 > 0) this.quad(p(r0, a), p(r0, b), p(r1, b), p(r1, a), col);
      else this.tri([x, ground(x, z) + lift, z], p(r1, b), p(r1, a), col);
    }
  }

  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    spendLists(this, 'p', 'c');
    return g;
  }
}

/** The plain triangle function. A builder with one of its own (texture places, a second list) gets every triangle through it. */
const PLAIN = Builder.prototype.tri;

/** Shared materials. One set per createMarinaLandmarks call. */
export function createMaterials() {
  const std = (name, props) => {
    const m = new T.MeshStandardMaterial({ vertexColors: true, ...props });
    m.name = 'marina:' + name;
    return m;
  };
  const terrainCover = (name, fragment) => {
    const mat = std(name, { roughness: 0.99, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    mat.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec3 terrainPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nterrainPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = `varying vec3 terrainPoint;
        float terrainHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float terrainNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(terrainHash(i), terrainHash(i+vec2(1,0)), f.x), mix(terrainHash(i+vec2(0,1)), terrainHash(i+vec2(1,1)), f.x), f.y);
        }\n` + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + fragment);
      if (name === 'park-turf') {
        const { scrub, blades } = coverTextures();
        shader.uniforms.turfScrub = { value: scrub };
        shader.uniforms.turfBlades = { value: blades };
        shader.fragmentShader = 'uniform sampler2D turfScrub;\nuniform sampler2D turfBlades;\n' + shader.fragmentShader;
      }
      if(name==='sand'){
        shader.uniforms.beachGrain={value:beachSandTexture()};
        shader.fragmentShader=sandShader+'\n'+shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\nvec2 sandSlope=beachSample(terrainPoint.xz).rg*2.-1.; normal=normalize(normal+(viewMatrix*vec4(sandSlope.x,0.,-sandSlope.y,0.)).xyz*.52);'
        );
      }
    };
    mat.customProgramCacheKey = () => `marina:${name}`;
    return mat;
  };
  return {
    // Walls, roofs, decks and structures.
    matte: std('matte', { roughness: 0.86, metalness: 0, envMapIntensity: 0.55 }),
    // Deck tops that carry a tileable timber or concrete set (index.js adds the maps; ../deck-surfaces).
    deck: std('deck', { roughness: 0.88, metalness: 0, envMapIntensity: 0.55 }),
    // Painted and powder-coated steel, chain link frames, rails.
    metal: std('metal', { roughness: 0.42, metalness: 0.55, envMapIntensity: 0.8 }),
    // Glazing: dark, glossy, with an interior glow that follows the weather's light.
    glass: std('glass', { roughness: 0.08, metalness: 0.1, envMapIntensity: 1.25, emissive: new T.Color(0xffd6a0), emissiveIntensity: 0 }),
    // Ground covers drawn over the city's terrain; the offset keeps them above it.
    ground: std('ground', { roughness: 0.94, metalness: 0, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    sand: terrainCover('sand', `
      vec2 p = terrainPoint.xz;
      float broad = terrainNoise(p * 0.32), coarse = terrainNoise(p * 3.5);
      float grain = beachTone(beachSample(p));
      float detailAmount = 1.0 - smoothstep(0.15, 0.75, length(fwidth(p)));
      float wet = 1.0 - smoothstep(0.14, 0.72, terrainPoint.y + (broad - 0.5) * 0.22);
      diffuseColor.rgb *= (0.90 + 0.14 * broad + 0.07 * coarse) * mix(1.0, grain, detailAmount) * (1.0 - wet * 0.36);
    `),
    // The same grass as the city's ground beside it (city/ground-cover.js), from the same two scans.
    parkTurf: terrainCover('park-turf', `
      vec2 p = terrainPoint.xz;
      vec3 sA = mix(texture2D(turfScrub, p / 10.3).rgb, texture2D(turfScrub, mat2(0.8, -0.6, 0.6, 0.8) * p / 15.7 + vec2(0.43, 0.11)).rgb, smoothstep(0.3, 0.7, terrainNoise(p * 0.043)));
      vec3 sB = texture2D(turfScrub, p / 47.0 + vec2(0.31, 0.67)).rgb, mean = vec3(${SCRUB_MEAN.map((v) => v.toFixed(4)).join(', ')});
      vec3 scan = min(sA, vec3(0.36, 0.3, 0.12)) * clamp(sB / mean, vec3(0.6), vec3(1.5));
      float tone = dot(scan / mean, vec3(0.3, 0.6, 0.1));
      vec3 lush = vec3(0.117, 0.193, 0.045) * mix(1.0, tone, 0.6) * vec3(0.8, 0.86, 0.92);
      vec3 turf = mix(lush, dot(scan, vec3(0.21, 0.72, 0.07)) * vec3(0.38, 1.06, 0.21), 0.3);
      float patches = terrainNoise(p * 0.0087 + 3.1) * 0.4 + terrainNoise(p * 0.027) * 0.35 + terrainNoise(p * 0.11) * 0.25;
      turf = mix(turf, vec3(0.2, 0.165, 0.075) * (0.75 + 0.5 * sA.r / mean.r), clamp((patches - 0.42) * 2.2, 0.06, 0.8) * 0.8);
      float px = max(length(dFdx(p)), length(dFdy(p)));
      turf *= 1.0 + (texture2D(turfBlades, p / 1.15).b * 1.99 - 1.0) * 0.55 * (1.0 - smoothstep(0.02, 0.12, px));
      // The builders' own green only sets how light a lawn is.
      diffuseColor.rgb = turf * clamp(diffuseColor.g / 0.22, 0.8, 1.2);
    `),
    // Parking lots: paving lanes, worn and dark patches, and the stone of the mix close by.
    asphalt: terrainCover('asphalt', `
      vec2 p = mod(terrainPoint.xz, 2048.0);
      float px = length(fwidth(p));
      float broad = terrainNoise(p * 0.07), patchy = terrainNoise(p * 0.41 + 17.0), mottle = terrainNoise(p * 2.3);
      vec2 q = mat2(0.819, 0.574, -0.574, 0.819) * p, r = mat2(0.454, -0.891, 0.891, 0.454) * p;
      float stone = terrainNoise(q * 43.0) * 0.5 + terrainNoise(r * 79.0) * 0.5 - 0.5;
      // Lanes of the paver, 3.6 m wide along the seawall, each a little different, with a tar seam between.
      float across = dot(p, vec2(0.1625, 0.9867)) / 3.6 + (broad - 0.5) * 0.05;
      float lane = terrainHash(vec2(floor(across), 3.0)) - 0.5;
      float seam = 1.0 - smoothstep(0.0, 0.012 + px * 0.28, abs(fract(across) - 0.5) - 0.488 + 0.012);
      seam = (1.0 - seam) * (1.0 - smoothstep(0.03, 0.16, px)) * smoothstep(0.35, 0.6, patchy);
      // Thin cracks where the paving is old.
      float line = abs(terrainNoise(p * 0.55 + mottle * 0.35) - 0.5);
      float crack = (1.0 - smoothstep(0.002, 0.005 + px * 0.4, line)) * smoothstep(0.52, 0.72, broad) * (1.0 - smoothstep(0.02, 0.10, px));
      float tone = 0.86 + 0.22 * broad + 0.16 * (patchy - 0.5) + 0.07 * (mottle - 0.5) + 0.09 * lane;
      tone += stone * 0.4 * (1.0 - smoothstep(0.004, 0.022, px));
      diffuseColor.rgb *= tone * (1.0 - 0.42 * seam) * (1.0 - 0.3 * crack);
    `),
    // Paint on ground covers.
    paint: std('paint', { roughness: 0.7, metalness: 0, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),
    // Chain-link fence fabric: see-through mesh drawn as faint panels.
    fence: (() => {
      const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4, transparent: true, opacity: 0.2, depthWrite: false, side: T.DoubleSide });
      m.name = 'marina:fence';
      return m;
    })(),
  };
}

/** One Builder per material; build() turns the non-empty ones into meshes under `group`. */
export class Kit {
  constructor(materials) {
    this.materials = materials;
    this.b = {};
    for (const k of Object.keys(materials)) this.b[k] = new Builder();
  }

  get matte() { return this.b.matte; }
  get metal() { return this.b.metal; }
  get glass() { return this.b.glass; }
  get ground() { return this.b.ground; }
  get paint() { return this.b.paint; }
  get fence() { return this.b.fence; }

  build(...args) { return runSteps(this.buildSteps(...args)); }

  /** build(), one mesh a step (air-perf/steps.mjs). */
  *buildSteps(group, name, { shadows = true } = {}) {
    let triangles = 0;
    for (const [k, builder] of Object.entries(this.b)) {
      if (!builder.triangles) continue;
      if (builder.p.some((v) => !Number.isFinite(v))) throw Error(`${name}:${k} has a non-finite vertex`);
      const mesh = new T.Mesh(builder.geometry(), this.materials[k]);
      mesh.name = `${name}:${k}`;
      const solid = k === 'matte' || k === 'metal' || k === 'glass' || k === 'stucco' || k === 'tile' || k === 'pane' || k === 'lit';
      mesh.castShadow = shadows && solid;
      mesh.receiveShadow = k !== 'fence';
      if (k === 'fence') mesh.renderOrder = 2;
      triangles += builder.triangles;
      group.add(mesh);
      // The mesh holds its own copy; drop the plain arrays (the kit can stay referenced by site closures).
      builder.p = [];
      builder.c = [];
      yield;
    }
    return triangles;
  }
}
