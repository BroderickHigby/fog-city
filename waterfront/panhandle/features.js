// Built things in the Panhandle, procedural with vertex colours: the William McKinley Memorial
// (Robert Aitken, 1904: a round stepped granite base, a tall pedestal with a bronze portrait
// medallion, and a bronze robed figure raising a palm frond with a sword at her side), the
// basketball hoops, the playground, the restroom cottage and the drinking fountains.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const rgb = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };
export function paint(g, color) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const n = g.getAttribute('position').count, c = new Float32Array(n * 3), p = g.getAttribute('position');
  const f = typeof color === 'function' ? color : () => rgb(color);
  for (let i = 0; i < n; i++) { const v = f(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = v[0]; c[i * 3 + 1] = v[1]; c[i * 3 + 2] = v[2]; }
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
}
export const merge = (parts) => { const g = mergeGeometries(parts); g.computeBoundingSphere(); g.computeBoundingBox(); return g; };
const box = (w, h, d, x, y, z, c) => paint(new T.BoxGeometry(w, h, d).translate(x, y, z), c);
const cyl = (r0, r1, h, x, y, z, c, seg = 16) => paint(new T.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), c);

const GRANITE = 0xbab6ad, GRANITE_D = 0xa8a49b, BRONZE = 0x4a6a58, BRONZE_D = 0x34493e;
const grain = (base, amp = 0.05) => (x, y, z) => { const c = rgb(base), n = 1 + amp * (Math.sin(x * 13.1 + z * 7.7) * Math.cos(y * 9.3 + x * 3.1)); return [c[0] * n, c[1] * n, c[2] * n]; };

/** McKinley Memorial, base centre at the origin, the figure facing -z. About 10.5 m tall. */
export function monument() {
  const parts = [];
  // four round steps
  [[5.1, 0], [4.5, 0.2], [3.9, 0.4], [3.3, 0.6]].forEach(([r, y]) => parts.push(paint(new T.CylinderGeometry(r, r + 0.03, 0.2, 48).translate(0, y + 0.1, 0), grain(y % 0.4 ? GRANITE : GRANITE_D))));
  // square plinth, die and cap
  parts.push(box(2.6, 0.45, 2.6, 0, 1.025, 0, grain(GRANITE_D)));
  parts.push(box(2.2, 0.3, 2.2, 0, 1.4, 0, grain(GRANITE)));
  parts.push(box(1.62, 3.3, 1.62, 0, 3.2, 0, grain(GRANITE, 0.035)));
  parts.push(box(1.82, 0.22, 1.82, 0, 1.66, 0, grain(GRANITE_D)));
  parts.push(box(1.9, 0.18, 1.9, 0, 4.92, 0, grain(GRANITE_D)));
  parts.push(box(1.72, 0.24, 1.72, 0, 5.12, 0, grain(GRANITE)));
  parts.push(box(1.4, 0.2, 1.4, 0, 5.34, 0, grain(GRANITE_D)));
  // bronze medallion with the portrait, and the inscription band
  parts.push(paint(new T.CylinderGeometry(0.42, 0.42, 0.05, 28).rotateX(Math.PI / 2).translate(0, 3.85, -0.835), BRONZE));
  parts.push(paint(new T.IcosahedronGeometry(0.2, 1).scale(0.7, 1, 0.35).translate(0.05, 3.88, -0.87), BRONZE_D));
  parts.push(box(1.1, 0.12, 0.02, 0, 2.55, -0.815, 0x8f8b82));
  // the figure: a robed woman, 3.05 m, right arm raised with a palm frond, a sword in the left hand
  const s = 3.05 / 1.75, base = 5.44;
  const robe = [[0.001, 0], [0.42, 0], [0.4, 0.15], [0.32, 0.55], [0.25, 0.95], [0.23, 1.15], [0.2, 1.32], [0.17, 1.42], [0.06, 1.5], [0.001, 1.5]].map(([r, y]) => new T.Vector2(r * s, y * s));
  parts.push(paint(new T.LatheGeometry(robe, 18).scale(1, 1, 0.78).translate(0, base, 0), (x, y) => (y < base + 0.3 ? rgb(BRONZE_D) : rgb(BRONZE))));
  // folds of the cloak over the back
  parts.push(paint(new T.CylinderGeometry(0.22 * s, 0.46 * s, 1.25 * s, 12, 1, true, -0.4, Math.PI + 0.8).translate(0, base + 0.75 * s, 0.05 * s), BRONZE_D));
  parts.push(paint(new T.IcosahedronGeometry(0.115 * s, 2).scale(0.9, 1.08, 1).translate(0, base + 1.62 * s, -0.02 * s), BRONZE));
  parts.push(paint(new T.IcosahedronGeometry(0.12 * s, 1).scale(0.95, 0.6, 1).translate(0, base + 1.7 * s, 0.03 * s), BRONZE_D)); // hair bound up
  parts.push(cyl(0.05 * s, 0.06 * s, 0.12 * s, 0, base + 1.5 * s, 0, BRONZE));
  // raised right arm and the frond
  const arm = (a, b, r) => { const v = new T.Vector3().subVectors(b, a), g = new T.CylinderGeometry(r, r * 1.1, v.length(), 8).translate(0, v.length() / 2, 0); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.clone().normalize())); g.translate(a.x, a.y, a.z); return paint(g, BRONZE); };
  const sh = new T.Vector3(0.2 * s, base + 1.36 * s, 0), el = new T.Vector3(0.27 * s, base + 1.72 * s, -0.04 * s), hand = new T.Vector3(0.24 * s, base + 2.05 * s, -0.06 * s);
  parts.push(arm(sh, el, 0.05 * s), arm(el, hand, 0.045 * s));
  for (let k = 0; k < 7; k++) parts.push(paint(new T.ConeGeometry(0.05 * s, 0.5 * s, 4).rotateZ((k - 3) * 0.22).translate(0.24 * s + (k - 3) * 0.03 * s, base + 2.35 * s + Math.abs(k - 3) * -0.04 * s, -0.06 * s), BRONZE));
  parts.push(box(0.03 * s, 0.75 * s, 0.03 * s, 0.24 * s, base + 2.1 * s, -0.06 * s, BRONZE_D));
  // left arm down to the sword hilt; the sword point rests by the hem
  const lsh = new T.Vector3(-0.2 * s, base + 1.36 * s, 0), lel = new T.Vector3(-0.27 * s, base + 1.05 * s, -0.02 * s), lh = new T.Vector3(-0.3 * s, base + 0.8 * s, -0.08 * s);
  parts.push(arm(lsh, lel, 0.05 * s), arm(lel, lh, 0.045 * s));
  parts.push(box(0.04 * s, 0.85 * s, 0.015 * s, -0.31 * s, base + 0.38 * s, -0.12 * s, BRONZE_D), box(0.2 * s, 0.03 * s, 0.03 * s, -0.31 * s, base + 0.82 * s, -0.11 * s, BRONZE_D));
  return merge(parts);
}

/** A basketball hoop on a gooseneck post, the rim facing -z, post base at the origin. */
export function hoop() {
  const parts = [cyl(0.075, 0.085, 3.2, 0, 1.6, 0.95, 0x2f4a3a, 10), box(0.08, 0.08, 1.0, 0, 3.25, 0.5, 0x2f4a3a), box(1.83, 1.07, 0.04, 0, 3.45, 0.0, 0xf3f3f0),
    box(0.59, 0.45, 0.045, 0, 3.27, -0.005, 0xd94a2a), box(0.53, 0.39, 0.05, 0, 3.27, -0.006, 0xf3f3f0),
    paint(new T.TorusGeometry(0.23, 0.012, 6, 20).rotateX(Math.PI / 2).translate(0, 3.05, -0.25), 0xe0581e)];
  // the net: a few cords
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; parts.push(box(0.008, 0.38, 0.008, Math.cos(a) * 0.19, 2.86, -0.25 + Math.sin(a) * 0.19, 0xf0f0f0)); }
  return merge(parts);
}

/** A play structure cluster for the Panhandle Playground, centred at the origin. */
export function playground() {
  const parts = [];
  const post = (x, z, h, c = 0x2f6f4e) => parts.push(box(0.12, h, 0.12, x, h / 2, z, c));
  const tower = (x, z, h, roof) => {
    for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) post(x + dx, z + dz, h + 1.5);
    parts.push(box(2.0, 0.1, 2.0, x, h, z, 0x7a6248));
    for (const [dx, dz, w, d] of [[0, -1, 2, 0.06], [-1, 0, 0.06, 2]]) parts.push(box(w, 0.7, d, x + dx * 0.95, h + 0.45, z + dz * 0.95, 0x2f6f4e));
    parts.push(paint(new T.ConeGeometry(1.6, 1.1, 4).rotateY(Math.PI / 4).translate(x, h + 2.05, z), roof));
  };
  tower(-3, -1, 1.6, 0xd94a2a);
  tower(2.5, 0.5, 2.2, 0x2f6fb3);
  parts.push(box(3.6, 0.1, 1.2, -0.2, 1.9, -0.3, 0x7a6248)); // bridge
  // slides
  parts.push(paint(new T.BoxGeometry(0.75, 0.08, 3.6).rotateX(-0.55).translate(-3, 0.95, -3.4), 0xf2c14e));
  parts.push(paint(new T.CylinderGeometry(0.55, 0.55, 3.6, 12, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).rotateX(0.62).translate(2.5, 1.2, 3.2), 0xf2c14e));
  // swing set
  for (const x of [-6.5, -2.5]) for (const z of [3.2, 4.6]) parts.push(paint(new T.BoxGeometry(0.09, 2.7, 0.09).rotateX(z < 4 ? 0.25 : -0.25).translate(x, 1.3, 3.9 + (z < 4 ? -0.35 : 0.35) * 0), 0x2f6f4e));
  parts.push(box(4.3, 0.1, 0.1, -4.5, 2.6, 3.9, 0x2f6f4e));
  for (const x of [-5.5, -3.5]) { parts.push(box(0.02, 2.0, 0.02, x - 0.22, 1.6, 3.9, 0x888888), box(0.02, 2.0, 0.02, x + 0.22, 1.6, 3.9, 0x888888), box(0.5, 0.05, 0.2, x, 0.6, 3.9, 0x222222)); }
  // spring riders and a climbing dome
  parts.push(cyl(0.05, 0.05, 0.4, 5.5, 0.2, -2.5, 0x888888), paint(new T.IcosahedronGeometry(0.35, 1).scale(1.2, 0.8, 0.6).translate(5.5, 0.62, -2.5), 0x6cbf4e));
  parts.push(paint(new T.IcosahedronGeometry(1.6, 1).translate(5.8, 0.2, 2.6), 0xd94a2a));
  return merge(parts);
}

/** The restroom cottage: cream walls, green trim, a hipped shingle roof. Front door faces -z. */
export function restroom() {
  const parts = [box(6.2, 3.0, 4.2, 0, 1.5, 0, 0xe6dcc0), box(6.4, 0.3, 4.4, 0, 0.15, 0, 0x8a8478)];
  for (const x of [-3.05, 3.05]) parts.push(box(0.14, 3.0, 4.3, x, 1.5, 0, 0x2f5a3e));
  for (const z of [-2.05, 2.05]) parts.push(box(6.3, 0.14, 0.14, 0, 2.95, z, 0x2f5a3e));
  for (const x of [-1.3, 1.3]) parts.push(box(1.0, 2.1, 0.08, x, 1.05, -2.1, 0x2f5a3e));
  parts.push(box(1.6, 0.5, 0.06, 0, 2.3, -2.12, 0x6f7d5c));
  parts.push(paint(new T.ConeGeometry(4.9, 2.2, 4).rotateY(Math.PI / 4).scale(1.0, 1, 0.68).translate(0, 4.1, 0), 0x5d6b55));
  return merge(parts.map((g) => { if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g; }));
}
export function fountain() {
  const parts = [cyl(0.2, 0.24, 0.95, 0, 0.475, 0, 0x6f766e, 12), cyl(0.3, 0.22, 0.12, 0, 1.0, 0, 0x8f968e, 12), cyl(0.18, 0.18, 0.06, 0.45, 0.12, 0, 0x8f968e, 12)];
  return merge(parts.map((g) => { if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g; }));
}
