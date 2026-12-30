// The Arguello Gate (1896) where Arguello Boulevard leaves the Presidio: four sandstone piers with carved
// cubic capstones and the broken-ashlar walls beside them (site.mjs has the layout and its sources).
// Also Temple Emanu-El's terracotta dome over its sanctuary at Arguello and Lake, in place of the square
// brick block the city data draws there (replacedIds).
// Two meshes, one material, no textures; hidden when the camera is far away. main.js builds it after the
// first frame (air-perf/start-queue.js) and asks nearby() for the car's and walkers' contacts.
//   const arguello = createArguello(scene, ground);
//   arguello.update(camera.position); arguello.nearby(car); arguello.info();
// ?arguelloGate=0 leaves the gate out, ?templeDome=0 the dome.
import * as T from 'three';
import { Builder, rgb, offset } from '../marina-landmarks/geometry.js';
import { GATE_HEADING, WALLS, piers, gatePoint, gateSolids, TEMPLE, templeSquare, templeLevels } from './site.mjs';

/** Shown within this many metres of the gate. */
export const SHOW_M = 700;
/** The dome is shown within this many metres (as far as the city draws its buildings in detail). */
export const DOME_M = 2500;

// Grey sandstone, a shade warmer in the carving; the walls are darker broken ashlar and basalt.
const STONE = ['#a9a397', '#a29c90', '#b0aa9e', '#9d978b'].map(rgb);
const CARVE = rgb('#8f897d'), RELIEF = rgb('#b9b3a6'), JOINT = rgb('#6f6a61');
const WALL = ['#9c968a', '#928c80', '#a49e92', '#979185', '#a8a296'].map(rgb), COPING = rgb('#b0aa9e'), WALL_CORE = rgb('#8a8478');

const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

/** A square block of masonry centred on (x, z) and turned to the gate: `half` metres each side. */
function block(b, x, z, half, y0, y1, col) { b.box(x, y0, z, 2 * half, 2 * half, y1 - y0, GATE_HEADING, col); }

/** The pier: plinth, a shaft laid in courses (each a hair inset at its joint), the capstone and its crown. */
function pier(b, p, base) {
  const s = p.size, x = p.x, z = p.z;
  let y = base;
  block(b, x, z, s.plinth / 2, y - 0.25, y + s.plinthH, STONE[0]);
  // a chamfer course between the plinth and the shaft
  block(b, x, z, (s.plinth + s.shaft) / 4, y + s.plinthH, y + s.plinthH + 0.12, STONE[2]);
  y += s.plinthH + 0.12;
  const courses = Math.round((s.shaftH - 0.12) / 0.42);
  for (let i = 0; i < courses; i++) {
    const h = (s.shaftH - 0.12) / courses, col = STONE[Math.floor(hash(i, p.across) * STONE.length)];
    block(b, x, z, s.shaft / 2 - 0.012, y, y + 0.018, JOINT);
    block(b, x, z, s.shaft / 2, y + 0.018, y + h, col);
    y += h;
  }
  // the capstone: a projecting moulding, the carved cube, a cornice and the low crown
  block(b, x, z, s.cap / 2 + 0.04, y, y + 0.14, STONE[2]);
  y += 0.14;
  block(b, x, z, s.cap / 2, y, y + s.capH, STONE[1]);
  for (let f = 0; f < 4; f++) panelOnFace(b, p, f, y, s);
  y += s.capH;
  block(b, x, z, s.cap / 2 + 0.08, y, y + 0.16, STONE[2]);
  y += 0.16;
  crown(b, x, z, s.cap / 2 + 0.02, y, s.crownH);
  return y + s.crownH;
}

/** The carved panel on one face of the capstone (f: 0 south, 1 west, 2 north, 3 east), with its emblem on the south face. */
function panelOnFace(b, p, f, y0, s) {
  const turn = GATE_HEADING + (f * Math.PI) / 2, half = s.cap / 2, inset = 0.13 * s.cap / 1.45;
  const [cx, cz] = offset(p.x, p.z, turn, half + 0.006, 0);
  const w = s.cap - 2 * inset, h = s.capH - 2 * inset * 0.8, yc = y0 + s.capH / 2;
  // a recessed frame (darker) and the field inside it
  b.box(cx, yc - h / 2, cz, 0.02, w, h, turn, CARVE);
  const [fx, fz] = offset(p.x, p.z, turn, half + 0.018, 0);
  b.box(fx, yc - h / 2 + 0.05, fz, 0.02, w - 0.1, h - 0.1, turn, STONE[3]);
  if (f === 0) emblem(b, p, turn, half + 0.03, yc, Math.min(w, h) * 0.38);
  else { const [ex, ez] = offset(p.x, p.z, turn, half + 0.03, 0); b.ball(ex, yc, ez, Math.min(w, h) * 0.17, RELIEF, 1, 1); } // a carved rosette
}

/** The south-face emblem in low relief: each pier has its own (site.mjs). */
function emblem(b, p, turn, out, yc, r) {
  const at = (across, up = 0, depth = 0) => { const [x, z] = offset(p.x, p.z, turn, out + depth, across); return [x, yc + up, z]; };
  if (p.emblem === 'eagle') {
    // body, head, and two raised wings
    const [x, y, z] = at(0); b.ball(x, y, z, r * 0.32, RELIEF, 1.3, 1);
    const [hx, hy, hz] = at(0, r * 0.5); b.ball(hx, hy, hz, r * 0.16, RELIEF, 1, 1);
    for (const side of [-1, 1]) { const [wx, wy, wz] = at(side * r * 0.55, r * 0.18); b.box(wx, wy - r * 0.3, wz, 0.05, r * 0.7, r * 0.6, turn, RELIEF); }
  } else if (p.emblem === 'castle') {
    // the Corps of Engineers' castle: a wall with three towers
    const [x, , z] = at(0); b.box(x, yc - r * 0.45, z, 0.05, r * 1.4, r * 0.55, turn, RELIEF);
    for (const k of [-1, 0, 1]) { const [tx, , tz] = at(k * r * 0.55); b.box(tx, yc - r * 0.45, tz, 0.07, r * 0.32, r * (k ? 0.95 : 1.15), turn, RELIEF); }
  } else if (p.emblem === 'cannons') {
    for (const side of [-1, 1]) b.rod(at(-side * r * 0.7, -r * 0.6), at(side * r * 0.7, r * 0.6), r * 0.09, RELIEF, 6);
    const [x, y, z] = at(0); b.ball(x, y, z, r * 0.2, RELIEF, 1, 1);
  } else {
    // a shield
    const [x, , z] = at(0); b.box(x, yc - r * 0.25, z, 0.05, r * 1.0, r * 0.85, turn, RELIEF);
    const [px, py, pz] = at(0, -r * 0.42); b.ball(px, py, pz, r * 0.3, RELIEF, 0.8, 1);
  }
}

/** A low four-sided pyramid on the cornice. */
function crown(b, x, z, half, y0, h) {
  const c = [offset(x, z, GATE_HEADING, -half, -half), offset(x, z, GATE_HEADING, -half, half), offset(x, z, GATE_HEADING, half, half), offset(x, z, GATE_HEADING, half, -half)];
  const top = [x, y0 + h, z];
  for (let i = 0; i < 4; i++) {
    const a = c[i], d = c[(i + 1) % 4], mid = [(a[0] + d[0]) / 2 - x, h, (a[1] + d[1]) / 2 - z];
    b.triFacing([a[0], y0, a[1]], [d[0], y0, d[1]], top, STONE[2], mid);
  }
}

/** A wall of broken ashlar: stones of random length in three courses, a flat coping on top. */
function wall(b, w, ground) {
  const step = 0.5, n = Math.ceil(w.length / step);
  let base = Infinity;
  for (let i = 0; i <= n; i++) { const [x, z] = gatePoint(0, w.side * (w.from + (w.length * i) / n)); base = Math.min(base, ground(x, z)); }
  // one solid body (no daylight through the joints), dressed on both faces with courses of ashlar 1.5 cm proud
  const [cx, cz] = gatePoint(0, w.side * (w.from + w.length / 2));
  b.box(cx, base - 0.2, cz, w.length, w.thick, w.height + 0.1, GATE_HEADING + Math.PI / 2, WALL_CORE);
  const rows = 3, rowH = (w.height - 0.1) / rows;
  for (const face of [-1, 1]) for (let r = 0; r < rows; r++) {
    let a = r % 2 ? 0.22 : 0;
    if (a) { const [x, z] = offset(...gatePoint(0, w.side * (w.from + a / 2)), GATE_HEADING, face * (w.thick / 2 + 0.008), 0); b.box(x, base + r * rowH, z, a - 0.025, 0.016, rowH - 0.025, GATE_HEADING + Math.PI / 2, WALL[r % WALL.length]); }
    while (a < w.length - 0.05) {
      const len = Math.min(w.length - a, 0.45 + 0.5 * hash(a * 7 + r, w.side * face)), mid = w.from + a + len / 2;
      const [x, z] = offset(...gatePoint(0, w.side * mid), GATE_HEADING, face * (w.thick / 2 + 0.008), 0), col = WALL[Math.floor(hash(r + face, a * 13 + w.side) * WALL.length)];
      b.box(x, base + r * rowH, z, len - 0.025, 0.016, rowH - 0.025, GATE_HEADING + Math.PI / 2, col);
      a += len;
    }
  }
  b.box(cx, base + w.height - 0.1, cz, w.length, w.thick + 0.08, 0.1, GATE_HEADING + Math.PI / 2, COPING);
}


// Temple Emanu-El: cream stucco, terracotta tile, a bronze-green lantern.
const STUCCO = rgb('#d9cdb4'), STUCCO_DARK = rgb('#c4b79c'), RECESS = rgb('#5d5246'), TILE = ['#b35a33', '#a8512e', '#bd6439', '#9f4b2b'].map(rgb), RIB = rgb('#8e4428'), LANTERN = rgb('#6f8a73');

/** The sanctuary block over the lower roof, the drum with its arched windows, the ribbed tiled dome and the lantern. */
function temple(b) {
  const sq = templeSquare(), lv = templeLevels(), half = sq.side / 2, c = Math.cos(sq.turn), s = Math.sin(sq.turn);
  const at = (u, v) => [sq.x + u * c - v * s, sq.z + u * s + v * c];
  const ring = [at(-half, -half), at(half, -half), at(half, half), at(-half, half)];
  b.prism(ring, TEMPLE.roof - 0.5, lv.blockTop, STUCCO);
  // a cornice and a band of three tall arched windows on each face of the block
  const ringOut = [at(-half - 0.35, -half - 0.35), at(half + 0.35, -half - 0.35), at(half + 0.35, half + 0.35), at(-half - 0.35, half + 0.35)];
  b.prism(ringOut, lv.blockTop - 0.45, lv.blockTop, STUCCO_DARK);
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2, nu = Math.cos(a), nv = Math.sin(a);
    for (const k of [-1, 0, 1]) {
      const tu = -nv, tv = nu, along = k * half * 0.55, out = half + 0.02;
      const [x, z] = at(nu * out + tu * along, nv * out + tv * along);
      const heading = Math.atan2(nu * c - nv * s, -(nu * s + nv * c));
      b.box(x, TEMPLE.roof + 0.6, z, 0.04, 2.0, 3.2, heading, RECESS);
      b.box(x, TEMPLE.roof + 3.8, z, 0.04, 1.4, 0.35, heading, RECESS);
    }
  }
  // drum: 24 sides, arched windows between pilasters
  const R = half * 0.86, n = 24, drum = [];
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * Math.PI * 2; drum.push(at(Math.cos(t) * R, Math.sin(t) * R)); }
  b.prism(drum, lv.blockTop - 0.2, lv.drumTop, STUCCO);
  for (let i = 0; i < n; i += 2) {
    const t = (i / n) * Math.PI * 2, [x, z] = at(Math.cos(t) * (R * Math.cos(Math.PI / n) + 0.03), Math.sin(t) * (R * Math.cos(Math.PI / n) + 0.03));
    const heading = Math.atan2(Math.cos(t) * c - Math.sin(t) * s, -(Math.cos(t) * s + Math.sin(t) * c));
    b.box(x, lv.blockTop + 0.7, z, 0.04, 1.1, 2.6, heading, RECESS);
  }
  // the dome: a raised profile in rings of tile, a rib on every third meridian
  const H = lv.domeTop - lv.drumTop, rings = 14, segs = 48;
  const profile = (k) => { const t = (k / rings) * (Math.PI / 2); return [R * 1.02 * Math.cos(t), lv.drumTop + H * Math.pow(Math.sin(t), 0.9)]; };
  for (let k = 0; k < rings; k++) {
    const [r0, y0] = profile(k), [r1, y1] = profile(k + 1);
    for (let j = 0; j < segs; j++) {
      const t0 = (j / segs) * Math.PI * 2, t1 = ((j + 1) / segs) * Math.PI * 2;
      const p = (r, y, t) => { const [x, z] = at(Math.cos(t) * r, Math.sin(t) * r); return [x, y, z]; };
      const col = j % 4 === 0 ? RIB : TILE[(j * 7 + k * 3) % TILE.length];
      const mid = (t0 + t1) / 2, out = [Math.cos(mid) * c - Math.sin(mid) * s, 0.5, Math.cos(mid) * s + Math.sin(mid) * c];
      b.quadFacing(p(r0, y0, t0), p(r0, y0, t1), p(r1, y1, t1), p(r1, y1, t0), col, out);
    }
  }
  // lantern: a small open drum (posts), its own little dome and a finial
  const lr = R * 0.14, lb = lv.domeTop - 0.3;
  b.cylinder(sq.x, lb, sq.z, lr, 1.9, STUCCO, 12, true);
  b.ball(sq.x, lb + 1.9, sq.z, lr * 1.05, LANTERN, 0.8, 1);
  b.cylinder(sq.x, lb + 1.9 + lr * 0.7, sq.z, 0.12, lv.lanternTop - (lb + 1.9 + lr * 0.7), LANTERN, 6, true);
}

export function createArguello(scene, ground, { params = new URLSearchParams(globalThis.location?.search ?? '') } = {}) {
  const root = new T.Group(); root.name = 'Arguello Gate'; root.visible = false;
  const on = params.get('arguelloGate') !== '0';
  const solids = on ? gateSolids() : [];
  let triangles = 0, top = 0;
  if (on) {
    const b = new Builder();
    for (const p of piers()) {
      // the pier stands on the lowest ground under its plinth
      const h = p.size.plinth / 2, base = Math.min(...[[-h, -h], [-h, h], [h, -h], [h, h], [0, 0]].map(([a, c]) => { const [x, z] = offset(p.x, p.z, GATE_HEADING, a, c); return ground(x, z); }));
      top = Math.max(top, pier(b, p, base) - base);
    }
    for (const w of WALLS) wall(b, w, ground);
    triangles = b.triangles;
    const material = new T.MeshStandardMaterial({ name: 'arguello:gate-stone', vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true });
    const mesh = new T.Mesh(b.geometry(), material);
    mesh.name = 'Arguello Gate stone'; mesh.castShadow = true; mesh.receiveShadow = true;
    root.add(mesh);
    scene.add(root);
  }
  // Temple Emanu-El's dome, in its own mesh so it can be shown from much further (it is seen down Arguello and from the Presidio).
  const domeOn = params.get('templeDome') !== '0', dome = new T.Group(); dome.name = 'Temple Emanu-El dome'; dome.visible = false;
  let domeTriangles = 0;
  if (domeOn) {
    const b = new Builder(); temple(b); domeTriangles = b.triangles;
    const mesh = new T.Mesh(b.geometry(), new T.MeshStandardMaterial({ name: 'arguello:temple', vertexColors: true, roughness: 0.8, metalness: 0, flatShading: false }));
    mesh.name = 'Temple Emanu-El dome'; mesh.castShadow = true; mesh.receiveShadow = true;
    dome.add(mesh); scene.add(dome);
  }
  const tsq = templeSquare();
  const [gx, gz] = gatePoint(0, 0);
  return {
    /** The city records this draws in place of: hide their meshes (main.js hideLate), keep their colliders. */
    replacedIds: domeOn ? [TEMPLE.tower] : [],
    update(eye) { root.visible = on && Math.hypot(eye.x - gx, eye.z - gz) < SHOW_M; dome.visible = domeOn && Math.hypot(eye.x - tsq.x, eye.z - tsq.z) < DOME_M; },
    /** Solid circles within `reach` metres of p, in the car's contact form { x, z, r, person: false }. */
    nearby(p, reach = 12) {
      const out = [];
      for (const c of solids) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push({ x: c.x, z: c.z, r: c.r, person: false });
      return out;
    },
    /** Every solid circle, for walkers: { x, z, r, kind: 'fixture' }. */
    obstacles() { return solids.map((c) => ({ x: c.x, z: c.z, r: c.r, kind: 'fixture' })); },
    info: () => ({ on, shown: root.visible, triangles, dome: { on: domeOn, shown: dome.visible, triangles: domeTriangles }, solids: solids.length, tallest: Math.round(top * 100) / 100, at: [gx, gz] }),
    dispose() { dome.parent?.remove(dome); dome.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); root.parent?.remove(root); root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}
