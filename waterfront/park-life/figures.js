// Instanced people, dogs and ducks for park-life. Every figure is drawn from a few shared meshes
// (head, three hair styles, torso, hips, limb, ball, shoe, skate boot, skirt, cone), one draw call
// each for the whole park, with per-instance colours. The bodies follow rig.mjs joints, so every
// activity's motion shows at any distance; the nearest adults are also drawn as skinned bodies
// (near-bodies.js) and then hidden here.
import { CulledSet } from '../../src/render/pass-cull.ts';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const REF_H = 1.72;

function tint(geometry, rgb) {
  const n = geometry.getAttribute('position').count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = rgb[0]; c[i * 3 + 1] = rgb[1]; c[i * 3 + 2] = rgb[2]; }
  geometry.setAttribute('color', new T.BufferAttribute(c, 3));
  return geometry;
}
const clean = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k); return g; };
const merge = (parts) => { const g = mergeGeometries(parts.map(clean)); g.computeBoundingSphere(); return g; };

function headGeometry() {
  const skull = tint(new T.IcosahedronGeometry(1, 2), [1, 1, 1]);
  const eye = (x) => tint(new T.IcosahedronGeometry(0.13, 0).translate(x, 0.12, -0.9), [0.06, 0.05, 0.05]);
  const brow = (x) => tint(new T.BoxGeometry(0.3, 0.06, 0.08).translate(x, 0.32, -0.9), [0.45, 0.4, 0.38]);
  const nose = tint(new T.IcosahedronGeometry(0.17, 0).scale(0.8, 1.1, 1).translate(0, -0.12, -0.98), [0.95, 0.9, 0.88]);
  const mouth = tint(new T.BoxGeometry(0.34, 0.06, 0.08).translate(0, -0.45, -0.86), [0.45, 0.18, 0.16]);
  const ear = (x) => tint(new T.IcosahedronGeometry(0.22, 0).scale(0.5, 1, 0.8).translate(x, 0.02, 0.05), [0.92, 0.88, 0.86]);
  return merge([skull, eye(-0.34), eye(0.34), brow(-0.34), brow(0.34), nose, mouth, ear(-0.98), ear(0.98)]);
}
// Hair caps on the unit head: keep the sphere above a hairline that is high at the brow and low at the nape.
function capGeometry(extra = []) {
  const s = new T.SphereGeometry(1.09, 14, 10).toNonIndexed(), p = s.getAttribute('position');
  const keep = [];
  const line = (x, z) => { const front = Math.max(0, -z); return -0.45 + 0.85 * front * front - 0.05 * Math.abs(x); };
  for (let i = 0; i < p.count; i += 3) {
    let ok = true;
    for (let k = 0; k < 3; k++) if (p.getY(i + k) < line(p.getX(i + k), p.getZ(i + k))) ok = false;
    if (ok) for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(keep, 3));
  g.computeVertexNormals();
  return merge([tint(g, [1, 1, 1]), ...extra.map((e) => tint(e, [1, 1, 1]))]);
}
function longHair() {
  const back = new T.CylinderGeometry(0.95, 1.05, 2.3, 12, 1, true, Math.PI / 2 + 0.25, Math.PI - 0.5).translate(0, -1.0, 0.05);
  return capGeometry([back]);
}
function bunHair() { return capGeometry([new T.IcosahedronGeometry(0.42, 1).translate(0, 0.72, 0.62)]); }

// Torso shell in the chest frame: y from the hip line (0) to the neck (1), widths in metres for a 1.72 m adult.
function ringsGeometry(rings, seg = 10) {
  // (bottom ring first: the skirt's rings run hem last, and its faces pointed inwards, a cape round the legs)
  rings = [...rings].sort((a, b) => a[0] - b[0]);
  const pos = [];
  for (let r = 1; r < rings.length; r++) {
    const [y0, w0, d0, o0 = 0] = rings[r - 1], [y1, w1, d1, o1 = 0] = rings[r];
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const v = (y, w, d, o, a) => [Math.sin(a) * w, y, Math.cos(a) * d + o];
      const p00 = v(y0, w0, d0, o0, a0), p01 = v(y0, w0, d0, o0, a1), p10 = v(y1, w1, d1, o1, a0), p11 = v(y1, w1, d1, o1, a1);
      pos.push(...p00, ...p01, ...p11, ...p00, ...p11, ...p10);
    }
  }
  // caps
  // (the bottom cap faces down, the top one up)
  for (const [[y, w, d, o = 0], up] of [[rings[0], false], [rings.at(-1), true]]) for (let k = 0; k < seg; k++) {
    let a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    if (up) [a0, a1] = [a1, a0];
    pos.push(0, y, o, Math.sin(a1) * w, y, Math.cos(a1) * d + o, Math.sin(a0) * w, y, Math.cos(a0) * d + o);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return tint(g, [1, 1, 1]);
}
const TORSO = [[-0.02, 0.15, 0.1], [0.22, 0.132, 0.092], [0.5, 0.158, 0.108, -0.006], [0.74, 0.178, 0.104], [0.88, 0.176, 0.088, 0.01], [0.97, 0.11, 0.07, 0.01], [1.0, 0.06, 0.05, 0.01]];
const HIPS = [[-0.13, 0.14, 0.1], [-0.05, 0.165, 0.11], [0.06, 0.162, 0.108], [0.16, 0.142, 0.096]];
const SKIRT = [[0.16, 0.15, 0.105], [0.02, 0.19, 0.14], [-0.28, 0.26, 0.21], [-0.33, 0.27, 0.22]];

function limbGeometry() {
  const g = new T.CylinderGeometry(0.82, 1, 1.08, 8, 1, true).translate(0, 0.5, 0);
  return tint(clean(g), [1, 1, 1]);
}
function shoeGeometry(skate) {
  const sole = new T.BoxGeometry(0.098, 0.03, 0.27).translate(0, 0.015, -0.035);
  const upper = new T.BoxGeometry(0.09, skate ? 0.15 : 0.065, 0.22).translate(0, (skate ? 0.15 : 0.065) / 2 + 0.03, -0.01);
  const toe = new T.IcosahedronGeometry(0.05, 1).scale(0.95, 0.7, 1).translate(0, 0.05, -0.135);
  const parts = [tint(clean(sole), [0.92, 0.92, 0.92]), tint(clean(upper), [1, 1, 1]), tint(clean(toe), [1, 1, 1])];
  if (skate) for (const z of [-0.12, -0.04, 0.04, 0.11]) parts.push(tint(clean(new T.CylinderGeometry(0.03, 0.03, 0.08, 8).rotateZ(Math.PI / 2).translate(0, -0.015, z)), [0.16, 0.12, 0.14]));
  return merge(parts);
}

export const SKIN = [0xf1c7a5, 0xe0ac82, 0xc68a5e, 0x9c6a43, 0x6e4a2f, 0x4a3122, 0xf5d0b5, 0xd9a07a, 0xb57a52];
const HAIR = [0x1c1714, 0x2e2119, 0x4a3324, 0x7a5333, 0xa7844e, 0xd9c08a, 0x8c8c8c, 0xa0452a, 0x1d3a6b, 0x7a2f6b];
const SHIRT = [0xd9483b, 0x2f6fb3, 0xf2c14e, 0x3f9b6b, 0xffffff, 0x222222, 0xe57aa1, 0x7a5ea8, 0xf08a3c, 0x5fb8c6, 0x9bbf4a, 0xb8b8b0, 0x8a2e3b, 0x2c3e66];
const SPORT = [0x18d1b7, 0xff4f8b, 0xc8f03c, 0xff8a1f, 0x3a7bff, 0x111111, 0xffffff];
const VEST = [0x24324d, 0x2a2a2a, 0x4b5a3a, 0x5a5f66, 0x1f4d4a];
const PANTS = [0x2e4a7a, 0x3b5f8f, 0x1e2433, 0xb59a6e, 0x4d4d4d, 0x222222, 0x6b5a45, 0x8a9aa8];
const SHOES = [0xf2f2f2, 0x1d1d1d, 0x6a4a32, 0xd94a3a, 0x3a6fd9, 0xe8e0c8];
const COATS = [0xc9933f, 0x3a2a1e, 0xeee6d6, 0x8a5a2b, 0x1c1c1c, 0xb07b4a];

const lin = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };
const pick = (list, r) => list[Math.floor(r * list.length) % list.length];
const h01 = (seed, k) => { let h = Math.imul((seed ^ 0x9e3779b9) + k * 0x632be59b, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

/** Colours and clothes of a member, from its seed and role. */
export function lookFor(m, print = null) {
  const s = m.seed;
  if (m.kind === 'dog') return { coat: lin(pick(COATS, h01(s, 1))), dark: lin(0x161210), collar: lin(pick([0xd9483b, 0x3a6fd9, 0x3f9b6b, 0xf2c14e], h01(s, 2))) };
  if (m.kind === 'duck') return m.drake ? { head: lin(0x1d5a36), body: lin(0xb9b4a8), chest: lin(0x6b3a28), tail: lin(0x2a2a2a), bill: lin(0xe6b422) } : { head: lin(0x7a5a3a), body: lin(0x8a6a48), chest: lin(0x7a5c40), tail: lin(0x5a4430), bill: lin(0xd28a2a) };
  const sport = m.sport || m.role === 'runner' || m.role === 'skater';
  const vest = m.vest;
  const r = (k) => h01(s, k);
  if (print) {
    const torso = lin(print.top);
    return { print, skin: lin(pick(SKIN, r(1))), hair: lin(print.hair), style: 0, torso, sleeve: torso,
      pants: lin(print.bottom), shoes: lin(0x281c17), skirt: false, shorts: false, shortSleeve: false, skates: false };
  }
  const style = m.kind === 'child' ? (r(5) < 0.5 ? 0 : r(5) < 0.8 ? 1 : 2) : r(5) < 0.42 ? 0 : r(5) < 0.72 ? 1 : r(5) < 0.9 ? 2 : 3;
  const skirt = !sport && !vest && r(8) < 0.16;
  const shorts = !skirt && (sport ? r(9) < 0.7 : r(9) < 0.25);
  const shortSleeve = sport || r(10) < 0.55;
  const shirt = lin(sport ? pick(SPORT, r(11)) : pick(SHIRT, r(11)));
  return {
    skin: lin(pick(SKIN, r(1))), hair: lin(pick(HAIR, r(2) * (m.kind === 'child' ? 0.6 : 1))), style,
    torso: vest ? lin(pick(VEST, r(12))) : shirt, sleeve: vest ? lin(pick([0xdfe8f2, 0xffffff, 0x9fb7d6], r(13))) : shirt,
    pants: lin(sport ? pick([0x1a1a1a, 0x2b2b3a, 0x3a3a3a], r(14)) : pick(PANTS, r(14))), shoes: lin(pick(SHOES, r(15))),
    skirt, shorts, shortSleeve, skates: !!m.skates,
  };
}

export class Figures {
  constructor(capacity = 420) {
    this.group = new T.Group();
    this.group.name = 'park-life figures';
    const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
    const hairMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
    const make = (name, geometry, count, material = mat) => {
      const mesh = new T.InstancedMesh(geometry, material, count);
      mesh.name = 'park-life ' + name;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      mesh.instanceColor.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled = false; mesh.count = 0; mesh.castShadow = false; mesh.receiveShadow = false;
      this.group.add(mesh);
      return { mesh, n: 0, cap: count };
    };
    this.m = {
      head: make('heads', headGeometry(), capacity),
      hair0: make('hair short', capGeometry(), capacity, hairMat), hair1: make('hair long', longHair(), capacity, hairMat), hair2: make('hair bun', bunHair(), capacity, hairMat),
      torso: make('torsos', ringsGeometry(TORSO), capacity), hips: make('hips', ringsGeometry(HIPS, 10), capacity),
      skirt: make('skirts', ringsGeometry(SKIRT, 12), capacity),
      limb: make('limbs', limbGeometry(), capacity * 11), ball: make('balls', tint(clean(new T.IcosahedronGeometry(1, 1)), [1, 1, 1]), capacity * 9),
      shoe: make('shoes', shoeGeometry(false), capacity * 2), skate: make('skates', shoeGeometry(true), 40),
      cone: make('cones', tint(clean(new T.ConeGeometry(1, 1, 8).translate(0, 0.5, 0)), [1, 1, 1]), 200),
    };
    this.v = new Float64Array(3);
  }
  /**
   * View culling (src/render/pass-cull.ts): each part's instances are written to a source list, and at
   * each screen render only those in view are drawn.
   */
  usePassCull(registry) {
    if (this.culled) return;
    this.culled = true;
    for (const k in this.m) {
      const e = this.m[k];
      e.set = new CulledSet([e.mesh], e.cap, [true]);
      // Frustum only: a figure's parts (hands, shoes, hair) are each smaller than a pixel far away but read together.
      e.set.minPx = 0;
      const g = e.mesh.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      e.bound = g.boundingSphere;
    }
    registry.add({ flush: (views) => { for (const k in this.m) this.m[k].set.flush(views); } });
  }
  begin() { for (const k in this.m) this.m[k].n = 0; }
  end() {
    for (const k in this.m) {
      const e = this.m[k];
      e.mesh.visible = e.n > 0;
      if (e.set) { e.set.count = e.n; e.set.changed(); continue; }
      e.mesh.count = e.n;
      if (e.n) { e.mesh.instanceMatrix.needsUpdate = true; e.mesh.instanceColor.needsUpdate = true; }
    }
  }
  // Write an instance: basis columns X, Y, Z (world, scaled) and position.
  put(key, X, Y, Z, P, color) {
    const e = this.m[key];
    if (e.n >= e.cap) return;
    const a = e.set ? e.set.matrices[0] : e.mesh.instanceMatrix.array, o = e.n * 16;
    a[o] = X[0]; a[o + 1] = X[1]; a[o + 2] = X[2]; a[o + 3] = 0;
    a[o + 4] = Y[0]; a[o + 5] = Y[1]; a[o + 6] = Y[2]; a[o + 7] = 0;
    a[o + 8] = Z[0]; a[o + 9] = Z[1]; a[o + 10] = Z[2]; a[o + 11] = 0;
    a[o + 12] = P[0]; a[o + 13] = P[1]; a[o + 14] = P[2]; a[o + 15] = 1;
    const c = e.set ? e.set.colors[0] : e.mesh.instanceColor.array, q = e.n * 3;
    c[q] = color[0]; c[q + 1] = color[1]; c[q + 2] = color[2];
    if (e.set) {
      // The part's bounds: its geometry's sphere through the basis (largest column scales the radius).
      const b = e.bound, cx = b.center.x, cy = b.center.y, cz = b.center.z;
      const s = Math.sqrt(Math.max(X[0] * X[0] + X[1] * X[1] + X[2] * X[2], Y[0] * Y[0] + Y[1] * Y[1] + Y[2] * Y[2], Z[0] * Z[0] + Z[1] * Z[1] + Z[2] * Z[2]));
      e.set.setSphere(e.n, P[0] + X[0] * cx + Y[0] * cy + Z[0] * cz, P[1] + X[1] * cx + Y[1] * cy + Z[1] * cz, P[2] + X[2] * cx + Y[2] * cy + Z[2] * cz, b.radius * s);
    }
    e.n++;
  }
  /** A capsule-ish limb between world points A and B, radius r (top) in metres. */
  limb(A, B, r, color, key = 'limb') {
    const yx = B[0] - A[0], yy = B[1] - A[1], yz = B[2] - A[2], l = Math.hypot(yx, yy, yz) || 1e-4;
    const ux = yx / l, uy = yy / l, uz = yz / l;
    // X = normalize(cross(u, ref)), ref = up unless u is near vertical
    let rx = 0, ry = 1, rz = 0;
    if (Math.abs(uy) > 0.9) { rx = 1; ry = 0; }
    let xx = uy * rz - uz * ry, xy = uz * rx - ux * rz, xz = ux * ry - uy * rx;
    const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    // Z = X x u, so X, u, Z is right-handed (u x X, as it was, mirrors the tube: three.js draws an instance
    // with a mirrored basis inside out, its far wall lit from the wrong side between the joint balls)
    const zx = xy * uz - xz * uy, zy = xz * ux - xx * uz, zz = xx * uy - xy * ux;
    this.put(key, [xx * r, xy * r, xz * r], [yx, yy, yz], [zx * r, zy * r, zz * r], A, color);
  }
  /** A shape in a frame: world basis columns (unit) cx, cy, cz, scaled by s = [sx, sy, sz], at P. */
  framed(key, cx, cy, cz, s, P, color) {
    this.put(key, [cx[0] * s[0], cx[1] * s[0], cx[2] * s[0]], [cy[0] * s[1], cy[1] * s[1], cy[2] * s[1]], [cz[0] * s[2], cz[1] * s[2], cz[2] * s[2]], P, color);
  }

  /** Draw a solved person. root: [x, y, z] world, heading, j: rig joints, d: dims, look. */
  person(root, heading, j, d, look) {
    const c = Math.cos(heading), s = Math.sin(heading), [wx, wy, wz] = root;
    const W = (v) => [wx + v[0] * c - v[2] * s, wy + v[1], wz + v[0] * s + v[2] * c];
    const Wd = (x, y, z) => [x * c - z * s, y, x * s + z * c];
    const col = (R, k) => Wd(R[k], R[3 + k], R[6 + k]);
    const k = d.H / REF_H, g = d.girth * k * (d.child ? 1.05 : 1);
    const Rp = j.Rp, Rc = j.Rc, Rh = j.Rh;
    // torso and hips
    const P = W(j.P);
    this.framed('torso', col(Rc, 0), col(Rc, 1), col(Rc, 2), [g, d.torso, g], P, look.torso);
    this.framed(look.skirt ? 'skirt' : 'hips', col(Rp, 0), col(Rp, 1), col(Rp, 2), [g, k, g], P, look.pants);
    if (look.skirt) this.framed('hips', col(Rp, 0), col(Rp, 1), col(Rp, 2), [g * 0.95, k * 0.9, g * 0.95], P, look.pants);
    // neck and head
    const neck = W(j.neck), head = W(j.head);
    this.limb(neck, head, 0.052 * g, look.skin);
    const hs = [d.headR * 0.9, d.headR * 1.04, d.headR * 0.98];
    const hx = col(Rh, 0), hy = col(Rh, 1), hz = col(Rh, 2);
    this.framed('head', hx, hy, hz, hs, head, look.skin);
    if (look.print) {
      const r = d.headR * 1.48;
      this.framed('hair0', hx, hy, hz, [r, r, r], head.map((v, i) => v + .031*k*hy[i] + .023*k*hz[i]), look.hair);
    } else if (look.style < 3) this.framed('hair' + look.style, hx, hy, hz, hs, head, look.hair);
    // arms
    const sl = look.shortSleeve ? look.skin : look.sleeve;
    for (const [sh, el, wr] of [[j.shL, j.elL, j.wrL], [j.shR, j.elR, j.wrR]]) {
      const S = W(sh), E = W(el), Wr = W(wr);
      this.limb(S, E, 0.05 * g, look.sleeve);
      this.limb(E, Wr, 0.04 * g, sl);
      this.ball(S, 0.058 * g, look.sleeve);
      this.ball(E, 0.04 * g, sl);
      const hx2 = Wr[0] + (Wr[0] - E[0]) * 0.22, hy2 = Wr[1] + (Wr[1] - E[1]) * 0.22, hz2 = Wr[2] + (Wr[2] - E[2]) * 0.22;
      this.ball([hx2, hy2, hz2], 0.045 * k, look.skin, 1.25);
    }
    // legs
    const leg2 = look.shorts || look.skirt ? look.skin : look.pants;
    for (const [hip, kn, an, toe] of [[j.hipL, j.knL, j.anL, j.toL], [j.hipR, j.knR, j.anR, j.toR]]) {
      const H = W(hip), K = W(kn), A = W(an), To = W(toe);
      this.limb(H, K, 0.078 * g, look.skirt ? look.skin : look.pants);
      this.limb(K, A, 0.054 * g, leg2);
      this.ball(K, 0.056 * g, look.shorts && !look.skirt ? look.skin : leg2);
      // shoe: from the ankle toward the toe
      let fx = To[0] - A[0], fy = To[1] - A[1], fz = To[2] - A[2];
      const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
      // shoe basis: Z = back (from toe to heel), Y ~ up, X = Y x Z
      const Z = [-fx, -fy, -fz];
      let ux = 0, uy = 1, uz = 0; const dd = ux * Z[0] + uy * Z[1] + uz * Z[2]; ux -= Z[0] * dd; uy -= Z[1] * dd; uz -= Z[2] * dd;
      const ul = Math.hypot(ux, uy, uz) || 1; const Y = [ux / ul, uy / ul, uz / ul];
      const X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
      const base = [A[0] - Y[0] * d.ankleY * 0.95 + fx * 0.06 * k, A[1] - Y[1] * d.ankleY * 0.95 + fy * 0.06 * k, A[2] - Y[2] * d.ankleY * 0.95 + fz * 0.06 * k];
      this.framed(look.skates ? 'skate' : 'shoe', X, Y, Z, [k, k, k * (d.footLen / 0.258)], base, look.shoes);
    }
  }
  ball(P, r, color, stretch = 1) { this.put('ball', [r, 0, 0], [0, r * stretch, 0], [0, 0, r], P, color); }
  ballFramed(P, X, Y, Z, s, color) { this.framed('ball', X, Y, Z, s, P, color); }

  /** A dog: state { gait, phase, wag }, size about 0.6 m at the shoulder. */
  dog(root, heading, st, look, scale = 1) {
    const c = Math.cos(heading), s = Math.sin(heading), [wx, wy, wz] = root, q = scale;
    const W = (x, y, z) => [wx + (x * c - z * s) * q, wy + y * q, wz + (x * s + z * c) * q];
    const Wd = (x, y, z) => [x * c - z * s, y, x * s + z * c];
    const ph = (st.phase ?? 0) * Math.PI * 2, gait = st.gait ?? 'stand';
    const run = gait === 'run', sitting = gait === 'sit';
    const bob = run ? 0.04 * Math.abs(Math.sin(ph)) : 0, pitch = sitting ? 0.55 : run ? 0.06 * Math.sin(ph) : 0;
    const bodyY = (sitting ? 0.38 : 0.44) + bob;
    const fwd = Wd(0, Math.sin(pitch), -Math.cos(pitch)), up = Wd(0, Math.cos(pitch), Math.sin(pitch)), side = Wd(1, 0, 0);
    // (the body's long axis is backwards, not `fwd`: side, up, fwd is a mirrored basis and draws inside out)
    this.framed('ball', side, up, [-fwd[0], -fwd[1], -fwd[2]], [0.15 * q, 0.15 * q, 0.31 * q], W(0, bodyY, 0.02), look.coat);
    const chest = W(0, bodyY + 0.04 + (sitting ? 0.1 : 0), -0.2 + (sitting ? 0.05 : 0));
    this.ball(chest, 0.155 * q, look.coat);
    const headP = W(0, bodyY + 0.2 + (sitting ? 0.16 : 0) + 0.02 * Math.sin(ph * 2), -0.42 + (sitting ? 0.12 : 0));
    this.framed('ball', side, Wd(0, 1, 0), Wd(0, 0, 1), [0.1 * q, 0.105 * q, 0.12 * q], headP, look.coat);
    const snout = [headP[0] + fwd[0] * 0.11 * q, headP[1] - 0.03 * q, headP[2] + fwd[2] * 0.11 * q];
    this.ball(snout, 0.055 * q, look.coat, 0.85);
    this.ball([snout[0] + fwd[0] * 0.05 * q, snout[1] + 0.012 * q, snout[2] + fwd[2] * 0.05 * q], 0.022 * q, look.dark);
    for (const e of [-1, 1]) this.put('cone', [side[0] * 0.04 * q, 0, side[2] * 0.04 * q], [e * side[0] * 0.03 * q, -0.1 * q, e * side[2] * 0.03 * q], [fwd[0] * 0.02 * q, 0, fwd[2] * 0.02 * q], [headP[0] + side[0] * e * 0.07 * q, headP[1] + 0.07 * q, headP[2] + side[2] * e * 0.07 * q], look.coat);
    this.limb(W(0, bodyY + 0.1, -0.33 + (sitting ? 0.06 : 0)), [chest[0], chest[1] + 0.03 * q, chest[2]], 0.02 * q, look.collar); // collar strap hint
    // legs: shoulders and hips, paws swing in a gallop
    const legs = [[-0.08, -0.22, 0], [0.08, -0.22, 0.15], [-0.08, 0.2, 0.5], [0.08, 0.2, 0.65]];
    for (const [lx, lz, off] of legs) {
      const a = ph + off * Math.PI * 2, swing = run ? 0.2 * Math.sin(a) : 0, lift = run ? 0.08 * Math.max(0, Math.cos(a)) : 0;
      const top = W(lx, bodyY - 0.02 + (sitting && lz > 0 ? -0.18 : 0), lz);
      let paw = W(lx * 1.1, 0.03 + lift, lz + swing + (sitting && lz > 0 ? -0.05 : 0));
      if (sitting && lz > 0) paw = W(lx * 1.4, 0.03, lz - 0.12);
      this.limb(top, paw, 0.045 * q, look.coat);
      this.ball(paw, 0.04 * q, look.coat, 0.6);
    }
    const wag = Math.sin((st.phase ?? 0) * 9 + (st.wag ? 0 : 0)) * (st.wag || run ? 0.12 : 0.03);
    this.limb(W(0, bodyY + 0.06, 0.3), W(wag, bodyY + 0.24, 0.46), 0.03 * q, look.coat);
  }

  /** A duck: state { gait, phase, quack, bob }. */
  duck(root, heading, st, look) {
    const c = Math.cos(heading), s = Math.sin(heading), [wx, wy, wz] = root;
    const ph = (st.phase ?? 0) * Math.PI * 2, wad = st.gait === 'waddle' ? 1 : 0.25;
    const roll = 0.16 * wad * Math.sin(ph), pump = (st.quack ? 0.05 : 0) + 0.012 * (st.bob ?? 0);
    const Wd = (x, y, z) => [x * c - z * s, y, x * s + z * c];
    const W = (x, y, z) => { const v = Wd(x, y, z); return [wx + v[0], wy + v[1], wz + v[2]]; };
    const side = Wd(Math.cos(roll), Math.sin(roll), 0), up = Wd(-Math.sin(roll), Math.cos(roll), 0), fwd = Wd(0, 0, -1), back = Wd(0, 0, 1);
    const body = W(0, 0.17, 0.02);
    this.framed('ball', side, up, back, [0.11, 0.095, 0.18], body, look.body);
    this.framed('ball', side, up, back, [0.095, 0.085, 0.07], W(0, 0.18, -0.12), look.chest);
    // (the tail's flat side down, not up: side, back, up is mirrored and draws inside out)
    this.put('cone', [side[0] * 0.06, side[1] * 0.06, side[2] * 0.06], [back[0] * 0.12, 0.05, back[2] * 0.12], [-up[0] * 0.03, -up[1] * 0.03, -up[2] * 0.03], W(0, 0.2, 0.15), look.tail);
    const neckTop = W(0, 0.33, -0.13 - pump);
    this.limb(W(0, 0.2, -0.12), neckTop, 0.04, look.head);
    this.framed('ball', side, up, back, [0.055, 0.055, 0.065], neckTop, look.head);
    this.framed('ball', side, up, back, [0.028, 0.012, 0.055], [neckTop[0] + fwd[0] * 0.07, neckTop[1] - 0.015 + (st.quack ? 0.01 : 0), neckTop[2] + fwd[2] * 0.07], look.bill);
    for (const e of [-1, 1]) {
      const step = st.gait === 'waddle' ? 0.05 * Math.sin(ph + (e > 0 ? Math.PI : 0)) : 0;
      this.limb(W(e * 0.04, 0.1, 0), W(e * 0.045, 0.01, -0.01 + step), 0.012, look.bill);
      this.framed('ball', Wd(1, 0, 0), Wd(0, 1, 0), Wd(0, 0, 1), [0.03, 0.006, 0.04], W(e * 0.045, 0.006, -0.03 + step), look.bill);
    }
  }
}
