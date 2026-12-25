// The old biplane of Crissy Field: our own design (cream and red, wood, wire and a round engine), made in code when the
// player comes near, with a pelican at the stick. One draw for the plane, one for the turning propeller, one for each parcel.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loopPose, PLANE } from './plane-brain.mjs';

const CREAM = '#efe3c2', RED = '#b5302a', WOOD = '#8a5a30', TIN = '#a9b0b4', DARK = '#24282b', GOLD = '#d3a640';
function paint(g, color) {
  const h = g.index ? g.toNonIndexed() : g, c = new T.Color(color), n = h.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  h.setAttribute('color', new T.BufferAttribute(a, 3)); h.deleteAttribute('uv');
  return h;
}
const ball = (r, x, y, z, color, sx = 1, sy = 1, sz = 1) => paint(new T.SphereGeometry(r, 18, 12).scale(sx, sy, sz).translate(x, y, z), color);
const V = new T.Vector3(), UP = new T.Vector3(0, 1, 0), Q = new T.Quaternion();
function rod(a, b, r, color, r2 = r, seg = 8) {
  const A = new T.Vector3(...a), B = new T.Vector3(...b), l = A.distanceTo(B), g = new T.CylinderGeometry(r2, r, l, seg);
  g.applyQuaternion(Q.setFromUnitVectors(UP, V.copy(B).sub(A).normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return paint(g, color);
}
/** A skin over rings: each { p: points [[x, y, z], ...] (as many in each), c: its color }; ends closed. */
function skin(rings) {
  const pos = [], col = [], n = rings[0].p.length, c = new T.Color();
  const tri = (a, b, d) => { pos.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b); };
  const mid = (p) => p.reduce((s, q) => [s[0] + q[0] / n, s[1] + q[1] / n, s[2] + q[2] / n], [0, 0, 0]);
  for (let i = 0; i + 1 < rings.length; i++) { c.set(rings[i].c); for (let j = 0; j < n; j++) { const k = (j + 1) % n, a = rings[i].p, b = rings[i + 1].p; tri(a[j], b[j], a[k]); tri(a[k], b[j], b[k]); } }
  for (const [ring, flip] of [[rings[0], true], [rings.at(-1), false]]) { c.set(ring.c); const m = mid(ring.p); for (let j = 0; j < n; j++) { const k = (j + 1) % n; if (flip) tri(m, ring.p[j], ring.p[k]); else tri(m, ring.p[k], ring.p[j]); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // (round along the skin: points at one place share their normal, but for an edge over 50 degrees)
  const P = g.attributes.position, N = g.attributes.normal, at = new Map(), out = new Float32Array(N.array.length);
  for (let i = 0; i < P.count; i++) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map((v) => Math.round(v * 500)).join(); if (!at.has(k)) at.set(k, []); at.get(k).push(i); }
  for (const list of at.values()) for (const i of list) { let x = 0, y = 0, z = 0; for (const j of list) if (N.getX(i) * N.getX(j) + N.getY(i) * N.getY(j) + N.getZ(i) * N.getZ(j) > 0.64) { x += N.getX(j); y += N.getY(j); z += N.getZ(j); } const l = Math.hypot(x, y, z) || 1; out.set([x / l, y / l, z / l], i * 3); }
  N.array.set(out);
  return g;
}
const hoop = (z, w, h, y, c, square = 0.35) => ({ c, p: Array.from({ length: 20 }, (_, i) => { const a = (i / 20) * Math.PI * 2, s = Math.sin(a), k = Math.cos(a), f = 1 / Math.max(1 - square * 0.29, Math.abs(s) * square + Math.sqrt(1 - Math.min(1, square * 0.6)) ); return [s * w * Math.min(1.12, f), y + k * h * Math.min(1.12, f), z]; }) });
/** A wing from tip to tip: thin, round in front, sharp behind, its tips rounded; painted by its span. */
function wing(y, z, span, chord, dihedral, tone) {
  const rings = [], prof = [[0, 0], [0.04, 0.045], [0.16, 0.075], [0.4, 0.08], [0.7, 0.045], [1, 0.004], [1, -0.004], [0.6, -0.012], [0.2, -0.02], [0.04, -0.022]];
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const u = -1 + (2 * i) / N, x = u * span, e = Math.max(0, Math.abs(u) - 0.82) / 0.18, c = chord * Math.sqrt(Math.max(0.02, 1 - e * e * 0.96)), back = z + (chord - c) * 0.42;
    rings.push({ c: tone(Math.abs(u)), p: prof.map(([a, b]) => [x, y + Math.abs(x) * dihedral + b * chord * (0.4 + 0.6 * (c / chord)), back + a * c]) });
  }
  return skin(rings);
}
function plane() {
  const parts = [], add = (...g) => parts.push(...g), band = (u) => (u > 0.86 ? RED : u > 0.8 ? GOLD : CREAM);
  // the body, nose at -z: red nose, cream sides, a gold line between
  add(skin([hoop(-2.55, 0.5, 0.5, 0, RED), hoop(-2.3, 0.6, 0.6, 0, RED), hoop(-1.5, 0.62, 0.66, 0, RED), hoop(-1.42, 0.625, 0.665, 0, GOLD), hoop(-1.34, 0.625, 0.67, 0, CREAM), hoop(-0.4, 0.6, 0.7, 0.02, CREAM), hoop(1, 0.5, 0.6, 0.06, CREAM), hoop(2.6, 0.27, 0.36, 0.14, CREAM), hoop(3.6, 0.1, 0.18, 0.2, RED), hoop(3.95, 0.04, 0.1, 0.22, RED)]));
  // the round engine: a tin plate, seven cylinders with fins, a ring of exhaust
  add(paint(new T.CylinderGeometry(0.3, 0.4, 0.3, 20).rotateX(-Math.PI / 2).translate(0, 0, -2.68), TIN));
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a); add(rod([s * 0.25, c * 0.25, -2.62], [s * 0.7, c * 0.7, -2.62], 0.12, DARK)); for (let f = 0; f < 4; f++) { const r = 0.38 + f * 0.09; add(rod([s * r, c * r, -2.62], [s * (r + 0.035), c * (r + 0.035), -2.62], 0.155, TIN)); } add(rod([s * 0.68, c * 0.68, -2.62], [s * 0.6, c * 0.6, -2.3], 0.03, GOLD)); }
  add(paint(new T.TorusGeometry(0.66, 0.06, 8, 32).translate(0, 0, -2.34), WOOD));
  // two wings, the upper one ahead; struts and wires between them
  add(wing(1.42, -1.55, 4.9, 1.45, 0.02, band), wing(-0.42, -1.05, 4.5, 1.35, 0.05, band));
  for (const s of [-1, 1]) {
    for (const x of [1.95, 3.7]) {
      const y0 = -0.36 + x * 0.05, y1 = 1.44 + x * 0.02;
      add(rod([s * x, y0, -0.8], [s * x, y1, -1.25], 0.045, WOOD), rod([s * x, y0, 0], [s * x, y1, -0.42], 0.045, WOOD));
    }
    add(rod([s * 0.42, 0.5, -1.15], [s * 0.62, 1.44, -1.2], 0.04, WOOD), rod([s * 0.42, 0.55, -0.3], [s * 0.62, 1.44, -0.45], 0.04, WOOD));
    for (const [a, b] of [[0.5, 1.95], [1.95, 3.7]]) for (const z of [-0.95, -0.2]) add(rod([s * a, -0.36, z], [s * b, 1.45, z - 0.4], 0.012, DARK, 0.012, 5), rod([s * b, -0.28, z], [s * a, 1.45, z - 0.4], 0.012, DARK, 0.012, 5));
    // wheels on their legs
    add(rod([s * 0.4, -0.5, -1.4], [s * 0.85, -1.4, -1.45], 0.05, WOOD), rod([s * 0.4, -0.5, -0.6], [s * 0.85, -1.4, -1.45], 0.045, WOOD));
    add(paint(new T.TorusGeometry(0.33, 0.085, 10, 26).rotateY(Math.PI / 2).translate(s * 0.92, -1.42, -1.45), DARK), paint(new T.CylinderGeometry(0.29, 0.29, 0.06, 24).rotateZ(Math.PI / 2).translate(s * 0.92, -1.42, -1.45), RED));
  }
  add(rod([-0.95, -1.42, -1.45], [0.95, -1.42, -1.45], 0.035, TIN), rod([0, 0, 3.5], [0, -0.32, 3.95], 0.04, WOOD));
  // the tail
  add(wing(0.26, 2.95, 1.6, 1.0, 0, (u) => (u > 0.75 ? RED : CREAM)));
  const fin = [[2.75, 0.32], [3.0, 0.85], [3.3, 1.22], [3.65, 1.32], [3.95, 1.18], [4.1, 0.8], [4.1, 0.35], [3.9, 0.12]];
  add(skin([-0.035, 0.035].map((x) => ({ c: RED, p: fin.map(([z, y]) => [x, y, z]).reverse() })).reverse()));
  // the open seat, its glass, a leather rim
  add(paint(new T.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2).scale(1, 1, 1.35).translate(0, 0.735, 0.35), DARK), paint(new T.TorusGeometry(0.43, 0.05, 8, 28).rotateX(Math.PI / 2).scale(1, 1, 1.32).translate(0, 0.72, 0.35), WOOD));
  add(paint(new T.BoxGeometry(0.62, 0.3, 0.03).rotateX(-0.5).translate(0, 0.9, -0.2), '#bfe0e6'));
  return mergeGeometries(parts);
}
/** A brown pelican in a leather cap and goggles. */
function pelican() {
  const brown = '#7a6a5a', white = '#f1ead9', beak = '#e0a24a', leather = '#5a3520';
  return mergeGeometries([ball(0.34, 0, 0.72, 0.42, brown, 1, 1.1, 1), rod([0, 0.95, 0.42], [0, 1.32, 0.28], 0.13, white, 0.11, 14), ball(0.2, 0, 1.42, 0.24, white, 0.95, 1, 1.1), ball(0.212, 0, 1.47, 0.27, leather, 0.98, 0.92, 1.08), ball(0.08, -0.19, 1.38, 0.28, leather), ball(0.08, 0.19, 1.38, 0.28, leather),
    rod([0, 1.4, 0.06], [0, 1.24, -0.62], 0.085, beak, 0.03, 12), ball(0.13, 0, 1.24, -0.12, '#c98a5a', 0.6, 0.85, 1.9),
    ...[-1, 1].flatMap((s) => [paint(new T.TorusGeometry(0.075, 0.022, 8, 20).rotateY(s * 0.55).translate(s * 0.1, 1.47, 0.045), GOLD), ball(0.066, s * 0.1, 1.47, 0.05, '#a8dbe2', 1, 1, 0.5), ball(0.028, s * 0.098, 1.47, 0.01, '#101214')])]);
}
function parcel() {
  const parts = [paint(new T.BoxGeometry(0.95, 0.75, 0.95).translate(0, 0.38, 0), '#c99a5e'), paint(new T.BoxGeometry(0.97, 0.77, 0.16).translate(0, 0.385, 0), RED), paint(new T.BoxGeometry(0.16, 0.77, 0.97).translate(0, 0.385, 0), RED)];
  for (const s of [-1, 1]) parts.push(paint(new T.TorusGeometry(0.17, 0.05, 8, 18).scale(1, 0.7, 1).rotateZ(s * 0.5).translate(s * 0.17, 0.87, 0), RED));
  return mergeGeometries(parts);
}
function chute() {
  const parts = [], n = 10;
  for (let i = 0; i < n; i++) parts.push(paint(new T.SphereGeometry(1.35, 4, 7, (i / n) * Math.PI * 2, (Math.PI * 2) / n, 0, Math.PI * 0.46).scale(1, 0.85, 1).translate(0, 1.75, 0), i % 2 ? CREAM : RED));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; parts.push(rod([0, 0.75, 0], [Math.sin(a) * 1.32, 1.9, Math.cos(a) * 1.32], 0.012, DARK, 0.012, 4)); }
  return mergeGeometries(parts);
}

export const SCALE = 1.35;
export function createPlaneBody(scene, floor) {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: T.DoubleSide, name: 'wild plane' });
  const root = new T.Group(), body = new T.Mesh(plane(), material), bird = new T.Mesh(pelican(), material), prop = new T.Group(), blur = new T.Mesh(new T.CircleGeometry(1.15, 40), new T.MeshBasicMaterial({ color: '#d9cdb0', transparent: true, opacity: 0.22, depthWrite: false, side: T.DoubleSide, name: 'wild propeller' }));
  root.name = 'wild plane'; root.rotation.order = 'YXZ'; root.scale.setScalar(SCALE);
  const blade = new T.Mesh(mergeGeometries([paint(new T.BoxGeometry(0.16, 2.3, 0.05), WOOD), ball(0.15, 0, 0, -0.05, TIN, 1, 1, 1.5)]), material);
  prop.position.set(0, 0, -2.95); prop.add(blade, blur); root.add(body, bird, prop); body.castShadow = true; scene.add(root);
  // (the red scarf: a strip that waves behind)
  const L = 12, sg = new T.PlaneGeometry(0.16, 1.7, 1, L).rotateX(Math.PI / 2).translate(0, 0, 0.85), sp = sg.attributes.position; sg.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: sp.count }, () => new T.Color(RED).toArray()).flat(), 3));
  const flag = new T.Mesh(sg, material); flag.position.set(0, 1.12, 0.45); root.add(flag);
  const box = parcel(), silk = chute(), pool = Array.from({ length: PLANE.parcels }, () => { const g = new T.Group(), b = new T.Mesh(box, material), c = new T.Mesh(silk, material); b.castShadow = true; g.add(b, c); g.visible = false; scene.add(g); return g; });
  let t = 0, y = null;
  return {
    root,
    frame(dt, s, p) {
      t += dt;
      const g = Math.max(0, floor(s.x, s.z)); y = y === null ? g : y + (g - y) * (1 - Math.exp(-dt * 2));
      const loop = loopPose(s.loop);
      root.position.set(s.x, y + s.high + loop.up, s.z);
      root.rotation.set(s.pitch + loop.turn, -s.heading, -s.bank + Math.sin(t * 1.7) * 0.03);
      blade.rotation.z = t * 38; blur.material.opacity = 0.2 + 0.05 * Math.sin(t * 40);
      const look = p ? Math.atan2(-(p.x - s.x), -(p.z - s.z)) + s.heading : 0, w = Math.max(-1.2, Math.min(1.2, Math.atan2(Math.sin(look), Math.cos(look))));
      bird.rotation.y += (w * 0.5 - bird.rotation.y) * (1 - Math.exp(-dt * 4)); bird.position.set(-0.4 * Math.sin(bird.rotation.y), 0, 0.4 - 0.4 * Math.cos(bird.rotation.y));
      for (let i = 0; i < sp.count; i++) { const k = sp.getZ(i) / 1.7; sp.setX(i, (i % 2 ? 0.08 : -0.08) + Math.sin(k * 7 - t * 17) * 0.16 * k); sp.setY(i, Math.sin(k * 5 - t * 13) * 0.14 * k); }
      sp.needsUpdate = true;
      pool.forEach((o, i) => {
        const b = s.parcels[i]; o.visible = Boolean(b);
        if (!b) return;
        const k = b.state === 'falls' ? b.t / PLANE.fall : 1, e = 1 - (1 - k) ** 1.6, h = floor(b.x, b.z), top = Math.max(0, floor(b.from.x, b.from.z)) + b.from.high;
        o.position.set(b.from.x + (b.x - b.from.x) * e, h + (top - h) * (1 - k), b.from.z + (b.z - b.from.z) * e);
        o.rotation.set(Math.sin(t * 3 + b.id) * 0.2 * (1 - k), b.id * 1.3 + t * (1 - k), Math.cos(t * 2.6 + b.id) * 0.2 * (1 - k));
        o.scale.setScalar(b.state === 'lies' ? 1.15 + 0.08 * Math.sin(t * 6) : 1.15);
        const c = o.children[1], fold = b.state === 'lies' ? Math.min(1, b.t * 2.5) : 0; c.visible = fold < 1; c.scale.set(Math.min(1, k * 5 + 0.1) * (1 + 0.3 * fold), 1 - 0.85 * fold, Math.min(1, k * 5 + 0.1) * (1 + 0.3 * fold));
      });
    },
    show(on) { root.visible = on; if (!on) for (const o of pool) o.visible = false; },
    dispose() { root.removeFromParent(); for (const o of pool) o.removeFromParent(); for (const m of [body, bird, blade, blur, flag]) m.geometry.dispose(); box.dispose(); silk.dispose(); material.dispose(); blur.material.dispose(); },
  };
}
