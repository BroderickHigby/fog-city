// The silly things' shapes, made here from lathes and balls: garden gnomes of glazed clay, a toadstool, balloons, a small
// hot air balloon. Colors are in the points, so that one material draws them all (stage.js). Sizes in metres, feet at 0,
// faces look to -z.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const color = new T.Color(), m4 = new T.Matrix4(), quat = new T.Quaternion(), euler = new T.Euler();
/** A part with one color (or color(point) for each point), put in its place. */
function part(g, tone, { at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1] } = {}) {
  g = g.index ? g : g.clone();
  g.applyMatrix4(m4.compose(new T.Vector3(...at), quat.setFromEuler(euler.set(...turn)), new T.Vector3(...size)));
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { color.set(typeof tone === 'function' ? tone(p.getX(i), p.getY(i), p.getZ(i)) : tone); c.set([color.r, color.g, color.b], i * 3); }
  g.setAttribute('color', new T.BufferAttribute(c, 3)); g.deleteAttribute('uv');
  return g;
}
/** 1 for the shape near by, less for the one far away: the share of its facets. */
let fine = 1;
const facets = (n, least = 4) => Math.max(least, Math.round(n * fine));
const ball = (r, w = 14, h = 10) => new T.SphereGeometry(r, facets(w), facets(h, 3));
const ring = (r, tube, a, b) => new T.TorusGeometry(r, tube, facets(a, 3), facets(b, 6));
const turned = (points, n = 18) => new T.LatheGeometry(points.map(([r, y]) => new T.Vector2(r, y)), facets(n, 6));
/** Bends what is above y0 forward and aside, more the higher it is. */
function bend(g, y0, x, z) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = Math.max(0, p.getY(i) - y0); p.setX(i, p.getX(i) + x * k * k); p.setZ(i, p.getZ(i) + z * k * k); } g.computeVertexNormals(); return g; }

export const HATS = Object.freeze(['#c7241c', '#1f5fae', '#2f8a3a', '#e0a31a', '#7a3aa0']);
const COATS = ['#27549b', '#b3352a', '#d08a1e', '#5b3f8c', '#2f7f6a'];

/** One gnome, 1.05 m to the tip of the hat. n picks hat, coat and beard. */
function gnome(n) {
  const hat = HATS[n % HATS.length], coat = COATS[n % COATS.length], skin = '#e9a985', white = n % 3 === 2 ? '#c9c2b8' : '#f4efe6', out = [];
  for (const s of [-1, 1]) {
    out.push(part(ball(0.095), '#4a2f1d', { at: [0.1 * s, 0.075, -0.045], size: [0.95, 0.8, 1.55] }), part(turned([[0.085, 0.08], [0.1, 0.16], [0.105, 0.26]], 10), '#5c4a36', { at: [0.1 * s, 0, 0] }));
    // arms out and up, a fist at the end: always about to say something
    out.push(part(new T.CapsuleGeometry(0.06, 0.15, facets(3, 1), facets(9)), coat, { at: [0.275 * s, 0.47, -0.02], turn: [0.25, 0, 0.95 * s] }), part(ball(0.062, 10, 8), skin, { at: [0.375 * s, 0.55, -0.04] }), part(ring(0.058, 0.018, 6, 12), white, { at: [0.345 * s, 0.525, -0.035], turn: [Math.PI / 2 - 0.6, 0, -0.95 * s] }));
    out.push(part(ball(0.021, 8, 6), '#1c1713', { at: [0.062 * s, 0.655, -0.158] }), part(ball(0.052, 9, 7), '#e58d70', { at: [0.1 * s, 0.61, -0.118], size: [1, 0.85, 0.7] }), part(ball(0.036, 8, 6), white, { at: [0.064 * s, 0.695, -0.15], size: [1.3, 0.5, 0.7], turn: [0, 0, -0.3 * s] }), part(ball(0.04, 8, 6), skin, { at: [0.17 * s, 0.635, 0] }));
    out.push(part(ball(0.05, 9, 7), white, { at: [0.055 * s, 0.578, -0.165], size: [1.35, 0.6, 0.8], turn: [0, 0, 0.35 * s] }));
  }
  out.push(part(turned([[0, 0.19], [0.2, 0.2], [0.245, 0.27], [0.25, 0.36], [0.215, 0.47], [0.15, 0.56], [0, 0.58]]), coat));
  out.push(part(ring(0.243, 0.024, 7, 20), '#2a1c12', { at: [0, 0.335, 0], turn: [Math.PI / 2, 0, 0] }), part(new T.BoxGeometry(0.085, 0.07, 0.03), '#e3b341', { at: [0, 0.335, -0.262] }));
  out.push(part(ball(0.165), skin, { at: [0, 0.635, 0] }), part(ball(0.052, 10, 8), '#dd7f63', { at: [0, 0.622, -0.182], size: [1, 0.95, 1] }));
  // the beard: a bib that ends in a point
  out.push(part(bend(turned([[0, 0.3], [0.05, 0.34], [0.115, 0.43], [0.15, 0.53], [0.14, 0.6], [0, 0.62]], 14), 0, 0, 0), white, { at: [0, 0, -0.085], size: [1.05, 1, 0.8] }));
  out.push(part(bend(turned([[0.2, 0.7], [0.205, 0.725], [0.17, 0.76], [0.13, 0.85], [0.075, 0.96], [0.028, 1.05], [0, 1.07]]), 0.8, 0.9 * (n % 2 ? 1 : -1), 0.7), hat), part(ring(0.19, 0.03, 8, 20), hat, { at: [0, 0.71, 0], turn: [Math.PI / 2, 0, 0] }));
  return mergeGeometries(out.map((g) => g.toNonIndexed()));
}
function stool() {
  // (its spots are flat drops laid on the cap)
  const out = [part(turned([[0, 0], [0.2, 0], [0.17, 0.12], [0.13, 0.35], [0.16, 0.56]], 16), '#efe5cf'), part(new T.SphereGeometry(0.62, facets(28, 8), facets(10, 3), 0, Math.PI * 2, 0, Math.PI / 2), '#c4221b', { at: [0, 0.55, 0], size: [1, 0.68, 1] }), part(turned([[0.12, 0.56], [0.62, 0.55]], 32), '#e9d8ba')];
  for (let i = 0; i < 12; i++) { const a = i * 2.4, h = 0.14 + 0.84 * ((i * 0.618 + 0.3) % 1), k = Math.sqrt(1 - h * h); out.push(part(ball(0.055 + 0.03 * (i % 3), 12, 6), '#fbf6ea', { at: [Math.sin(a) * k * 0.61, 0.55 + h * 0.415, Math.cos(a) * k * 0.61], turn: [0, a, 0], size: [1, 0.35 + 0.65 * k, 1 - 0.65 * k] })); }
  return mergeGeometries(out.map((g) => g.toNonIndexed()));
}
/** A party balloon, 0.42 to its knot; white, so that each one gets its color where it is drawn. */
const party = () => mergeGeometries([part(turned([[0, -0.44], [0.035, -0.45], [0.02, -0.41], [0.09, -0.35], [0.2, -0.2], [0.27, 0], [0.28, 0.1], [0.24, 0.24], [0.13, 0.34], [0, 0.375]], 20), '#ffffff')].map((g) => g.toNonIndexed()));
const string = () => mergeGeometries([part(new T.CylinderGeometry(0.006, 0.006, 1, 4, 1, true), '#e9e4d8', { at: [0, 0.5, 0] })].map((g) => g.toNonIndexed()));

/** The hot air balloon's cloth: gores in bands of color, an open mouth, 11 m tall and 9.5 m wide over a basket at 0. */
const CLOTH = [['#d8352a', '#f6efe0', '#f2b632'], ['#2369b3', '#f6efe0', '#ef7f2d'], ['#7b3fa3', '#f7c53b', '#e8486a'], ['#1f9a8a', '#fdf4dc', '#e2432f'], ['#f2b632', '#d8352a', '#2f7fc4']];
function envelope(n) {
  const c = CLOTH[n % CLOTH.length], gores = 24, profile = [[0.75, 2.6], [1.5, 3.7], [2.7, 5.2], [3.9, 7], [4.6, 8.8], [4.7, 10.2], [4.35, 11.6], [3.5, 12.8], [2.1, 13.7], [0.8, 14.05], [0, 14.1]];
  const g = new T.LatheGeometry(new T.SplineCurve(profile.map(([r, y]) => new T.Vector2(r, y))).getPoints(facets(26, 9)).map((p) => new T.Vector2(Math.max(0, p.x), p.y)), fine < 1 ? gores : gores * 4).toNonIndexed();
  // (each gore bulges between its seams)
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(x, z), k = 1 + 0.035 * Math.abs(Math.sin((a * gores) / 2)); p.setX(i, x * k); p.setZ(i, z * k); }
  // (one color for each triangle, by its middle)
  const tones = new Float32Array(p.count * 3), nm = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), d = new T.Vector3();
  g.computeVertexNormals();
  const smooth = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
    const x = (a.x + b.x + d.x) / 3, y = (a.y + b.y + d.y) / 3, z = (a.z + b.z + d.z) / 3, k = Math.floor(((Math.atan2(x, z) / (Math.PI * 2) + 1) % 1) * gores);
    const band = y > 8.6 && y < 10.6, zig = n % 2 ? (k + Math.floor(y / 1.6)) % 3 : k % 2;
    color.set(y > 13.4 || y < 3.3 ? c[2] : band && n % 3 !== 1 ? c[(k + 1) % 2 ? 2 : 1] : c[zig]);
    for (let j = 0; j < 3; j++) { tones.set([color.r, color.g, color.b], (i + j) * 3); nm.fromBufferAttribute(p, i + j); nm.set(nm.x, (nm.y - 9) * 0.75, nm.z).normalize(); smooth.set([nm.x, nm.y, nm.z], (i + j) * 3); }
  }
  g.setAttribute('color', new T.BufferAttribute(tones, 3)); g.setAttribute('normal', new T.BufferAttribute(smooth, 3)); g.deleteAttribute('uv');
  return g;
}
function basket() {
  const out = [part(new T.CylinderGeometry(0.78, 0.68, 0.95, 20, 5, true), (x, y) => (Math.round(y * 10 + Math.atan2(x, 0.3) * 6) % 2 ? '#a9743c' : '#8a5a2b'), { at: [0, 0.48, 0] }), part(new T.CircleGeometry(0.7, 18), '#6e4722', { at: [0, 0.04, 0], turn: [Math.PI / 2, 0, 0] }), part(ring(0.79, 0.06, 8, 22), '#5a3519', { at: [0, 0.96, 0], turn: [Math.PI / 2, 0, 0] }), part(new T.CylinderGeometry(0.7, 0.62, 0.9, 18, 1, true).scale(-1, 1, 1), '#5f3d1d', { at: [0, 0.5, 0] }), part(new T.CylinderGeometry(0.17, 0.2, 0.3, 10), '#b9bec4', { at: [0, 1.95, 0] })];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; out.push(part(new T.CylinderGeometry(0.018, 0.018, 1.72, 4), '#3c3024', { at: [Math.sin(a) * 0.77, 1.8, Math.cos(a) * 0.77] })); }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; out.push(part(ball(0.13, 8, 6), '#c9b48a', { at: [Math.sin(a) * 0.86, 0.55, Math.cos(a) * 0.86], size: [1, 1.5, 1] })); }
  return mergeGeometries(out.map((g) => g.toNonIndexed()));
}
const flame = () => mergeGeometries([part(turned([[0, 0], [0.16, 0.15], [0.2, 0.4], [0.1, 0.95], [0, 1.35]], 9), (x, y) => (y < 0.5 ? '#fff3b0' : '#ff8a1f'))].map((g) => g.toNonIndexed()));

/**
 * Every shape: [name, near, far], one after the other, so that the caller can rest between them (the gnomes and the cloth
 * take about 10 ms each to make). `far` is the plain one for a distance, or null.
 */
export function* makeShapes() {
  const both = (make, share) => { fine = 1; const near = make(); let far = null; if (share) { fine = share; far = make(); fine = 1; } return [near, far]; };
  for (let n = 0; n < 5; n++) yield ['gnome', ...both(() => gnome(n), 0.42)];
  for (let n = 0; n < 5; n++) yield ['envelope', ...both(() => envelope(n), 0.4)];
  yield ['stool', ...both(stool, 0.4)]; yield ['balloon', ...both(party, 0.45)]; yield ['basket', ...both(basket, 0.4)]; yield ['string', ...both(string)]; yield ['flame', ...both(flame)];
}
export const PARTY = Object.freeze(['#e8322b', '#ffc928', '#2f86e0', '#37b24d', '#ff6fb1', '#ff8a1f', '#8b4fd0', '#19b8b0']);
