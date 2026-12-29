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

/** Normals shared by every face that meets at a point: a curved surface without facets. */
function smooth(g) {
  g = g.index ? g.toNonIndexed() : g;
  g.computeVertexNormals();
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), sums = new Map();
  const key = (i) => Math.round(p.getX(i) * 5e3) + ',' + Math.round(p.getY(i) * 5e3) + ',' + Math.round(p.getZ(i) * 5e3);
  for (let i = 0; i < p.count; i++) {
    const k = key(i), v = sums.get(k) ?? [0, 0, 0];
    v[0] += n.getX(i); v[1] += n.getY(i); v[2] += n.getZ(i); sums.set(k, v);
  }
  for (let i = 0; i < p.count; i++) { const v = sums.get(key(i)), l = Math.hypot(...v) || 1; n.setXYZ(i, v[0] / l, v[1] / l, v[2] / l); }
  return g;
}

/** A head in a unit ball: the face looks along -z, narrows to the chin and is flatter than the back. */
function headGeometry() {
  const skull = new T.IcosahedronGeometry(1, 2), p = skull.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), low = Math.max(0, -y), front = Math.max(0, -z);
    p.setXYZ(i, x * (0.94 - 0.3 * low * low), y * (y < 0 ? 1.06 : 1), z * (z < 0 ? 0.93 + 0.05 * low : 1 - 0.34 * low * low) - 0.05 * low * front);
  }
  const ball = (x, y, z, sx, sy, sz, rgb) => tint(smooth(new T.IcosahedronGeometry(1, 0).scale(sx, sy, sz).translate(x, y, z)), rgb);
  const eye = (x) => ball(x, 0.08, -0.86, 0.095, 0.06, 0.05, [0.07, 0.055, 0.05]);
  const brow = (x) => tint(new T.BoxGeometry(0.27, 0.045, 0.06).translate(x, 0.24, -0.87), [0.42, 0.36, 0.34]);
  const nose = tint(smooth(new T.ConeGeometry(0.13, 0.36, 5).scale(1, 1, 0.9).translate(0, -0.08, -0.94)), [0.95, 0.9, 0.88]);
  const mouth = tint(new T.BoxGeometry(0.3, 0.05, 0.06).translate(0, -0.45, -0.87), [0.62, 0.34, 0.32]);
  const ear = (x) => ball(x, -0.02, 0.08, 0.09, 0.2, 0.14, [0.92, 0.86, 0.84]);
  return merge([tint(smooth(skull), [1, 1, 1]), eye(-0.33), eye(0.33), brow(-0.33), brow(0.33), nose, mouth, ear(-0.93), ear(0.93)]);
}
// Hair caps on the unit head: a shell that ends at the hairline, high at the brow and low at the nape.
// Points below the hairline slide up to it, so its edge is a clean curve, and the faces they flatten go.
function capGeometry(extra = []) {
  const s = new T.SphereGeometry(1.09, 14, 9).toNonIndexed(), p = s.getAttribute('position');
  const line = (x, z) => { const front = Math.max(0, -z); return -0.45 + 1.02 * front * front - 0.05 * Math.abs(x); };
  const at = (i) => {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < line(x, z)) {
      const a = Math.atan2(x, z);
      // The hairline crosses each meridian once: halve the interval to it.
      let lo = -1.0, hi = 1.09;
      for (let k = 0; k < 18; k++) { y = (lo + hi) / 2; const w = Math.sqrt(Math.max(0, 1.09 * 1.09 - y * y)); x = Math.sin(a) * w; z = Math.cos(a) * w; if (y < line(x, z)) lo = y; else hi = y; }
    }
    // Locks: shallow waves from the crown down.
    const lock = 1 + 0.022 * Math.sin(Math.atan2(x, z) * 9 + y * 3) * Math.min(1, Math.hypot(x, z));
    return [x * lock, y, z * lock];
  };
  const keep = [];
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
    const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    if (Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) > 1e-3) keep.push(...a, ...b, ...c);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(keep, 3));
  return merge([tint(smooth(g), [1, 1, 1]), ...extra.map((e) => tint(e, [1, 1, 1]))]);
}
function longHair() {
  // A closed fall behind the head (+z), tapering between the shoulder blades. It used to hang over the face.
  const fall = new T.SphereGeometry(1, 8, 5).scale(0.86, 1.25, 0.42).translate(0, -0.95, 0.72);
  return capGeometry([smooth(fall)]);
}
function bunHair() { return capGeometry([new T.IcosahedronGeometry(0.42, 1).translate(0, 0.72, 0.62)]); }

// Torso shell in the chest frame: y from the hip line (0) to the neck (1), widths in metres for a 1.72 m adult.
// round < 1 squares the section off (a chest is not an ellipse); shades darkens each ring, bottom to top.
function ringsGeometry(rings, seg = 10, { round = 1, shades = null } = {}) {
  // (bottom ring first: the skirt's rings run hem last, and its faces pointed inwards, a cape round the legs)
  rings = [...rings].sort((a, b) => a[0] - b[0]);
  const sq = (v) => Math.sign(v) * Math.pow(Math.abs(v), round);
  const pos = [], tone = [];
  for (let r = 1; r < rings.length; r++) {
    const [y0, w0, d0, o0 = 0] = rings[r - 1], [y1, w1, d1, o1 = 0] = rings[r];
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const v = (y, w, d, o, a) => [sq(Math.sin(a)) * w, y, sq(Math.cos(a)) * d + o];
      const p00 = v(y0, w0, d0, o0, a0), p01 = v(y0, w0, d0, o0, a1), p10 = v(y1, w1, d1, o1, a0), p11 = v(y1, w1, d1, o1, a1);
      pos.push(...p00, ...p01, ...p11, ...p00, ...p11, ...p10);
      const t0 = shades?.[r - 1] ?? 1, t1 = shades?.[r] ?? 1;
      tone.push(t0, t0, t1, t0, t1, t1);
    }
  }
  // caps
  // (the bottom cap faces down, the top one up)
  for (const [[y, w, d, o = 0], up] of [[rings[0], false], [rings.at(-1), true]]) for (let k = 0; k < seg; k++) {
    let a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    if (up) [a0, a1] = [a1, a0];
    pos.push(0, y, o, sq(Math.sin(a1)) * w, y, sq(Math.cos(a1)) * d + o, sq(Math.sin(a0)) * w, y, sq(Math.cos(a0)) * d + o);
    const t = (up ? shades?.at(-1) : shades?.[0]) ?? 1;
    tone.push(t, t, t);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  const out = tint(smooth(g), [1, 1, 1]), c = out.getAttribute('color');
  tone.forEach((t, i) => c.setXYZ(i, t, t, t));
  return out;
}
// The chest is widest at the armpits, the shoulders slope into the collar, and a shirt hangs a little over the belt.
const TORSO = [[-0.07, 0.17, 0.122], [0.1, 0.156, 0.108], [0.3, 0.143, 0.098], [0.52, 0.16, 0.11, -0.006], [0.72, 0.181, 0.11], [0.84, 0.192, 0.094, 0.008], [0.915, 0.176, 0.08, 0.012], [0.965, 0.105, 0.068, 0.012], [1.02, 0.055, 0.054, 0.012]];
const TORSO_SHADE = [0.84, 0.95, 0.97, 1, 1, 1, 1, 0.88, 0.72];
const HIPS = [[-0.14, 0.13, 0.1], [-0.09, 0.156, 0.112, 0.006], [-0.03, 0.162, 0.114, 0.006], [0.04, 0.146, 0.099], [0.12, 0.118, 0.08]];
const HIPS_SHADE = [0.88, 0.95, 1, 0.95, 0.9];
const SKIRT = [[0.16, 0.15, 0.105], [0.02, 0.19, 0.14], [-0.28, 0.26, 0.21], [-0.33, 0.27, 0.22]];

// A limb from its upper joint (y 0) to its lower one (y 1): fullest just below the joint, slim at the end.
const LIMB = [[-0.03, 0.94], [0.24, 1.06], [0.62, 0.9], [1.04, 0.72]];
function limbGeometry() {
  const seg = 7, pos = [];
  for (let r = 1; r < LIMB.length; r++) for (let k = 0; k < seg; k++) {
    const v = ([y, w], a) => [Math.sin(a) * w, y, Math.cos(a) * w], a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    const p00 = v(LIMB[r - 1], a0), p01 = v(LIMB[r - 1], a1), p10 = v(LIMB[r], a0), p11 = v(LIMB[r], a1);
    pos.push(...p00, ...p01, ...p11, ...p00, ...p11, ...p10);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  return tint(smooth(g), [1, 1, 1]);
}
// A shoe: a flat sole, a rounded toe (-z) and an upper that rises to the ankle.
const SHOE = [[0, 0.043, 0.132, -0.035], [0.026, 0.047, 0.138, -0.035], [0.05, 0.043, 0.122, -0.028], [0.078, 0.036, 0.076, 0.012], [0.105, 0.034, 0.046, 0.036]];
const BOOT = [[0, 0.043, 0.132, -0.035], [0.026, 0.047, 0.138, -0.035], [0.06, 0.044, 0.12, -0.026], [0.095, 0.04, 0.074, 0.014], [0.18, 0.042, 0.054, 0.03]];
function shoeGeometry(skate) {
  const parts = [ringsGeometry(skate ? BOOT : SHOE, 8, { round: 0.8, shades: [0.55, 0.8, 1, 1, 0.75] })];
  if (skate) for (const z of [-0.12, -0.04, 0.04, 0.11]) parts.push(tint(clean(new T.CylinderGeometry(0.03, 0.03, 0.08, 5).rotateZ(Math.PI / 2).translate(0, -0.015, z)), [0.16, 0.12, 0.14]));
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

const copy = (from, a, to, b, n) => { for (let i = 0; i < n; i++) to[b + i] = from[a + i]; };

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
      torso: make('torsos', ringsGeometry(TORSO, 10, { round: 0.86, shades: TORSO_SHADE }), capacity), hips: make('hips', ringsGeometry(HIPS, 10, { round: 0.9, shades: HIPS_SHADE }), capacity),
      skirt: make('skirts', ringsGeometry(SKIRT, 12), capacity),
      limb: make('limbs', limbGeometry(), capacity * 11), ball: make('balls', tint(clean(new T.SphereGeometry(1, 8, 4)), [1, 1, 1]), capacity * 9),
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
  /** How many of each part are written so far: before a person whose parts are to be kept. */
  marks() { for (const k in this.m) this.m[k].mark = this.m[k].n; return true; }
  /** The parts written since marks(), to be written again as they are with replay(); `old` is this person's last tape, whose memory is used again. */
  tape(old) {
    const out = old ?? new Map();
    for (const k in this.m) {
      const e = this.m[k], a = e.mark, n = e.n - a;
      let t = out.get(k);
      if (t) t.n = n;
      if (n <= 0) continue;
      if (!t || t.room < n) out.set(k, t = { e, n, room: n, matrices: new Float32Array(n * 16), colors: new Float32Array(n * 3), spheres: new Float32Array(n * 4) });
      copy(e.set ? e.set.matrices[0] : e.mesh.instanceMatrix.array, a * 16, t.matrices, 0, n * 16);
      copy(e.set ? e.set.colors[0] : e.mesh.instanceColor.array, a * 3, t.colors, 0, n * 3);
      if (e.set) copy(e.set.spheres, a * 4, t.spheres, 0, n * 4);
    }
    return out;
  }
  replay(tape) {
    for (const { e, n, matrices, colors, spheres } of tape.values()) {
      if (n <= 0 || e.n + n > e.cap) continue;
      copy(matrices, 0, e.set ? e.set.matrices[0] : e.mesh.instanceMatrix.array, e.n * 16, n * 16);
      copy(colors, 0, e.set ? e.set.colors[0] : e.mesh.instanceColor.array, e.n * 3, n * 3);
      if (e.set) copy(spheres, 0, e.set.spheres, e.n * 4, n * 4);
      e.n += n;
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
    this.limb([neck[0], neck[1] - 0.03 * k, neck[2]], head, 0.056 * g, look.skin);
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
      this.ball(S, 0.05 * g, look.sleeve);
      this.ball(E, 0.04 * g, sl);
      this.hand(E, Wr, k, look.skin);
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
  /** A hand past the wrist: a flat palm and fingers in line with the forearm. */
  hand(E, W, k, color) {
    let yx = W[0] - E[0], yy = W[1] - E[1], yz = W[2] - E[2];
    const l = Math.hypot(yx, yy, yz) || 1; yx /= l; yy /= l; yz /= l;
    const flat = Math.abs(yy) > 0.9, rx = flat ? 1 : 0, ry = flat ? 0 : 1;
    let xx = -yz * ry, xy = yz * rx, xz = yx * ry - yy * rx;
    const n = Math.hypot(xx, xy, xz) || 1; xx /= n; xy /= n; xz /= n;
    const zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx, a = 0.026 * k, b = 0.078 * k, c = 0.042 * k;
    this.put('ball', [xx * a, xy * a, xz * a], [yx * b, yy * b, yz * b], [zx * c, zy * c, zz * c], [W[0] + yx * 0.06 * k, W[1] + yy * 0.06 * k, W[2] + yz * 0.06 * k], color);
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
