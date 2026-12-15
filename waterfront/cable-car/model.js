// A single-ended Powell-type cable car for the moving line, after the static car in
// waterfront/hyde-pier/cable-car.js. Original procedural geometry; no photographs and no real
// operator lettering (the route boards carry street names and an invented line name).
//
// Local frame: -z is the open grip end (the car's front), +x is the car's right, y = 0 is the
// rail top. Overall 8.4 m by 2.44 m by 3.2 m.
//
//   buildCablecarParts() -> { paint, metal, glass, boards (geometry with uv), far, triangles }
//   personParts()        -> { clothes, skin } (one standing and one seated figure)
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { Builder, rgb } from '../marina-landmarks/geometry.js';

const maroon = rgb('#6e1f26'), maroonDark = rgb('#4f161b'), cream = rgb('#e6d6b0'), creamShade = rgb('#cbb98f');
const gold = rgb('#c79a3c'), walnut = rgb('#6a4328'), oak = rgb('#a8763f'), oakLight = rgb('#c49058');
const iron = rgb('#2f302e'), steel = rgb('#5b5d5a'), roofGrey = rgb('#8f877a'), roofDark = rgb('#6f685d');
const brass = rgb('#b8913f'), glassTint = rgb('#3b4a4f'), lamp = rgb('#fff1c8'), red = rgb('#a02a22');
const deck = rgb('#4b3a2c');

export const CAR = Object.freeze({ length: 8.4, width: 2.44, height: 3.2, open: [-4.05, -0.55], cabin: [-0.55, 3.35], rear: [3.35, 4.1] });

function kitFor() {
  const k = new Builder();
  // box: centre x, bottom y, centre z, width (x), height, length (z).
  k.bx = (x, y, z, w, h, l, c) => k.box(x, y, z, l, w, h, 0, c, { bottom: true });
  return k;
}

function curvedRoof(k, z0, z1, half, eave, crown, col, under) {
  const profile = [[-half, eave - 0.06], [half, eave - 0.06]];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, x = half * Math.cos(t * Math.PI);
    profile.push([x, eave + crown * Math.sin(Math.PI * t)]);
  }
  k.extrude(profile, (x, y, t) => [x, y, z0 + (z1 - z0) * t], col, { capColor: under });
}

/** The near car: four meshes (paint, metal, glass, boards). */
export function buildCablecarParts() {
  const paint = kitFor(), metal = kitFor(), glass = kitFor();
  const P = paint, M = metal;
  // Running gear: two four-wheel trucks under the ends, dark underframe between.
  P.bx(0, 0.38, 0, 1.72, 0.26, 7.0, iron);
  for (const zc of [-2.35, 2.35]) {
    P.bx(0, 0.22, zc, 1.3, 0.22, 1.5, iron);
    for (const z of [zc - 0.42, zc + 0.42]) {
      M.rod([-0.6, 0.29, z], [0.6, 0.29, z], 0.05, steel, 6);
      for (const s of [-1, 1]) M.rod([s * 0.47, 0.29, z], [s * 0.6, 0.29, z], 0.29, steel, 12);
    }
  }
  // Grip housing between the trucks (under the gripman).
  P.bx(0, 0.12, -2.0, 0.34, 0.3, 0.5, iron);
  // Floor and the sill with its gold line.
  P.bx(0, 0.62, 0, 2.3, 0.12, 8.2, deck);
  for (const s of [-1, 1]) {
    P.bx(s * 1.17, 0.58, 0, 0.08, 0.16, 8.2, maroonDark);
    M.bx(s * 1.213, 0.66, 0, 0.012, 0.022, 8.15, gold);
    // Running boards (both sides, full length) on iron brackets.
    P.bx(s * 1.36, 0.46, 0, 0.3, 0.05, 8.0, oak);
    for (const z of [-3.6, -2.0, -0.4, 1.4, 3.0]) P.bx(s * 1.25, 0.40, z, 0.12, 0.1, 0.08, iron);
  }
  // Open grip section: the dash at the front, outward-facing benches, posts and grab poles.
  const [o0, o1] = CAR.open;
  P.bx(0, 0.74, o0 - 0.02, 2.36, 0.72, 0.07, maroon);
  P.bx(0, 1.45, o0 - 0.02, 2.4, 0.06, 0.1, cream);
  M.bx(0, 1.36, o0 - 0.065, 2.0, 0.018, 0.01, gold);
  M.bx(0, 0.86, o0 - 0.065, 2.0, 0.018, 0.01, gold);
  for (const s of [-1, 1]) M.bx(s * 1.0, 0.86, o0 - 0.065, 0.018, 0.5, 0.01, gold);
  M.cylinder(0, 1.06, o0 - 0.09, 0.13, 0.02, lamp, 12); // headlamp lens (faces forward via the dash)
  M.rod([0, 1.06, o0 - 0.04], [0, 1.06, o0 - 0.13], 0.15, brass, 12);
  for (const s of [-1, 1]) {
    // Bench: seat facing outward, back toward the centre aisle.
    P.bx(s * 0.86, 0.72, (o0 + o1) / 2 + 0.05, 0.62, 0.34, o1 - o0 - 0.35, walnut);
    P.bx(s * 0.92, 1.06, (o0 + o1) / 2 + 0.05, 0.62, 0.07, o1 - o0 - 0.3, oakLight);
    P.bx(s * 0.6, 1.06, (o0 + o1) / 2 + 0.05, 0.07, 0.5, o1 - o0 - 0.3, oak);
    for (let j = 0; j < 4; j++) P.bx(s * (0.69 + j * 0.13), 1.135, (o0 + o1) / 2 + 0.05, 0.012, 0.006, o1 - o0 - 0.32, walnut);
    // Bench ends and kick panels in maroon with a gold line.
    P.bx(s * 1.13, 0.72, (o0 + o1) / 2 + 0.05, 0.05, 0.32, o1 - o0 - 0.3, maroon);
    M.bx(s * 1.158, 0.86, (o0 + o1) / 2 + 0.05, 0.008, 0.016, o1 - o0 - 0.5, gold);
    // Roof posts and outer grab poles.
    for (const z of [o0 + 0.08, -2.75, -1.55, o1 - 0.05]) {
      P.bx(s * 1.15, 1.1, z, 0.07, 1.55, 0.07, oak);
      M.rod([s * 1.26, 1.0, z + 0.12], [s * 1.26, 2.5, z + 0.12], 0.018, brass, 6);
      M.rod([s * 1.17, 1.02, z + 0.12], [s * 1.26, 1.0, z + 0.12], 0.016, brass, 5);
      M.rod([s * 1.17, 2.52, z + 0.12], [s * 1.26, 2.5, z + 0.12], 0.016, brass, 5);
    }
    // Overhead hand rail along the open section.
    M.rod([s * 1.08, 2.42, o0 + 0.1], [s * 1.08, 2.42, o1], 0.016, brass, 6);
  }
  // The grip lever and the brake levers in the centre aisle.
  M.rod([0, 0.7, -2.05], [0, 1.65, -2.18], 0.035, steel, 6);
  M.rod([-0.05, 1.65, -2.18], [0.05, 1.65, -2.18], 0.04, iron, 6);
  M.rod([0.22, 0.7, -2.5], [0.24, 1.35, -2.62], 0.028, steel, 6);
  M.rod([-0.22, 0.7, -2.5], [-0.24, 1.3, -2.62], 0.028, steel, 6);
  // Closed cabin: maroon lower panels, cream window posts, glazed sash, letter board.
  const [c0, c1] = CAR.cabin, cm = (c0 + c1) / 2, cl = c1 - c0;
  for (const s of [-1, 1]) {
    const x = s * 1.17;
    P.bx(x, 0.72, cm, 0.07, 0.8, cl, maroon);
    P.bx(x, 1.52, cm, 0.075, 0.06, cl + 0.02, cream);
    P.bx(x, 2.36, cm, 0.075, 0.27, cl + 0.02, cream);
    M.bx(s * 1.208, 2.44, cm, 0.006, 0.012, cl - 0.1, gold);
    M.bx(s * 1.208, 2.54, cm, 0.006, 0.012, cl - 0.1, gold);
    // Gold lining: an inset rectangle on each lower panel.
    const panels = 4, pl = cl / panels;
    for (let j = 0; j < panels; j++) {
      const z = c0 + pl * (j + 0.5);
      M.bx(s * 1.208, 0.82, z, 0.006, 0.014, pl - 0.22, gold);
      M.bx(s * 1.208, 1.38, z, 0.006, 0.014, pl - 0.22, gold);
      M.bx(s * 1.208, 0.82, z - pl / 2 + 0.11, 0.006, 0.574, 0.014, gold);
      M.bx(s * 1.208, 0.82, z + pl / 2 - 0.11, 0.006, 0.574, 0.014, gold);
    }
    for (let j = 0; j <= 5; j++) P.bx(x, 1.56, c0 + j * (cl / 5), 0.08, 0.8, 0.08, cream);
    glass.bx(s * 1.155, 1.58, cm, 0.02, 0.76, cl - 0.04, glassTint);
  }
  for (const z of [c0, c1]) {
    P.bx(0, 0.72, z, 2.34, 0.8, 0.07, maroon);
    for (const x of [-1.12, -0.42, 0.42, 1.12]) P.bx(x, 1.52, z, 0.14, 0.84, 0.075, cream);
    P.bx(0, 2.36, z, 2.36, 0.27, 0.075, cream);
    glass.bx(-0.77, 1.56, z, 0.56, 0.76, 0.02, glassTint);
    glass.bx(0.77, 1.56, z, 0.56, 0.76, 0.02, glassTint);
    P.bx(0, 1.52, z, 0.7, 0.84, 0.05, walnut); // the centre door
    glass.bx(0, 1.78, z + (z === c0 ? -0.03 : 0.03), 0.5, 0.5, 0.01, glassTint);
  }
  // Cabin seats inside (longitudinal), seen through the glass.
  for (const s of [-1, 1]) P.bx(s * 0.92, 0.74, cm, 0.4, 0.4, cl - 0.3, oak);
  // Rear platform and dash (the conductor's end).
  const [r0, r1] = CAR.rear;
  P.bx(0, 0.74, r1 + 0.02, 2.36, 0.72, 0.07, maroon);
  P.bx(0, 1.45, r1 + 0.02, 2.4, 0.06, 0.1, cream);
  M.bx(0, 1.36, r1 + 0.065, 2.0, 0.018, 0.01, gold);
  M.bx(0, 0.86, r1 + 0.065, 2.0, 0.018, 0.01, gold);
  M.cylinder(0.75, 1.1, r1 + 0.07, 0.06, 0.05, red, 8); // tail lamp
  for (const s of [-1, 1]) {
    P.bx(s * 1.15, 1.1, r1 - 0.05, 0.07, 1.55, 0.07, oak);
    M.rod([s * 1.26, 1.0, r0 + 0.25], [s * 1.26, 2.5, r0 + 0.25], 0.018, brass, 6);
    M.rod([s * 1.0, 1.0, r1 - 0.12], [s * 1.0, 2.4, r1 - 0.12], 0.018, brass, 6);
  }
  M.rod([-0.3, 0.7, r0 + 0.3], [-0.3, 1.25, r0 + 0.35], 0.025, steel, 6); // rear brake
  // Roof over the whole car, the clerestory with its little windows, and its cap.
  curvedRoof(P, -4.25, 4.25, 1.27, 2.63, 0.2, roofGrey, roofDark);
  for (const s of [-1, 1]) {
    P.bx(s * 1.255, 2.58, 0, 0.04, 0.07, 8.5, walnut);
    M.bx(s * 1.272, 2.6, 0, 0.008, 0.015, 8.45, gold);
  }
  P.bx(0, 2.76, 0, 1.24, 0.3, 6.6, cream);
  for (const s of [-1, 1]) {
    for (let z = -2.95; z <= 3.0; z += 0.42) glass.bx(s * 0.625, 2.82, z, 0.01, 0.17, 0.3, glassTint);
    M.bx(s * 0.628, 3.02, 0, 0.006, 0.014, 6.5, gold);
  }
  curvedRoof(P, -3.4, 3.4, 0.7, 3.06, 0.12, roofGrey, roofDark);
  // The bell under the front roof, struck by the gripman's rope.
  M.rod([0, 2.64, -3.92], [0, 2.56, -3.92], 0.025, iron, 6);
  M.rod([0, 2.56, -3.92], [0, 2.45, -3.92], 0.085, brass, 12);
  M.rod([0, 2.45, -3.92], [0, 2.42, -3.92], 0.115, brass, 12);
  M.rod([0, 2.5, -3.92], [0, 2.58, -2.4], 0.006, oakLight, 4); // bell rope back to the grip
  // Route boards: front, rear and both clerestory sides.
  const boards = { p: [], uv: [] };
  const quad = (pts, row) => {
    const lo = 1 - (row + 1) / 4 + 0.004, hi = 1 - row / 4 - 0.004, tex = [[0, lo], [1, lo], [1, hi], [0, hi]];
    for (const i of [0, 1, 2, 0, 2, 3]) { boards.p.push(...pts[i]); boards.uv.push(...tex[i]); }
  };
  const fz = -4.27, rz = 4.27;
  quad([[1.0, 2.66, fz], [-1.0, 2.66, fz], [-1.0, 2.92, fz], [1.0, 2.92, fz]], 0);
  quad([[-1.0, 2.66, rz], [1.0, 2.66, rz], [1.0, 2.92, rz], [-1.0, 2.92, rz]], 1);
  for (const s of [-1, 1]) {
    const x = s * 0.632, pts = [[x, 2.79, -2.6], [x, 2.79, 2.6], [x, 2.99, 2.6], [x, 2.99, -2.6]];
    quad(s > 0 ? pts.map((p) => [p[0], p[1], -p[2]]) : pts, 2);
    const y0 = 1.02, y1 = 1.32, d = s * 1.214;
    quad(s > 0 ? [[d, y0, 2.1], [d, y0, 0.9], [d, y1, 0.9], [d, y1, 2.1]] : [[d, y0, 0.9], [d, y0, 2.1], [d, y1, 2.1], [d, y1, 0.9]], 3);
  }
  const bg = new T.BufferGeometry();
  bg.setAttribute('position', new T.Float32BufferAttribute(boards.p, 3));
  bg.setAttribute('uv', new T.Float32BufferAttribute(boards.uv, 2));
  bg.computeVertexNormals();
  const far = buildFarCar();
  const triangles = paint.triangles + metal.triangles + glass.triangles + boards.p.length / 9;
  return { paint: paint.geometry(), metal: metal.geometry(), glass: glass.geometry(), boards: bg, far: far.geometry(), triangles, farTriangles: far.triangles };
}

/** The far car: one mesh, a few hundred triangles. */
function buildFarCar() {
  const k = kitFor();
  k.bx(0, 0.2, 0, 1.6, 0.42, 7.0, iron);
  k.bx(0, 0.6, 0, 2.36, 0.12, 8.2, deck);
  k.bx(0, 0.72, -2.3, 2.36, 0.4, 3.5, maroon);
  k.bx(0, 0.72, 1.4, 2.36, 0.8, 4.0, maroon);
  k.bx(0, 1.52, 1.4, 2.34, 0.84, 3.9, glassTint);
  for (const s of [-1, 1]) for (const z of [-0.55, 0.45, 1.4, 2.35, 3.35]) k.bx(s * 1.17, 1.52, z, 0.08, 0.84, 0.1, cream);
  k.bx(0, 2.36, 1.4, 2.36, 0.27, 4.0, cream);
  for (const s of [-1, 1]) for (const z of [-4.0, -2.75, -1.55, -0.6]) k.bx(s * 1.15, 1.1, z, 0.08, 1.55, 0.08, oak);
  k.bx(0, 1.06, -2.2, 0.9, 0.35, 3.2, walnut);
  curvedRoof(k, -4.25, 4.25, 1.27, 2.63, 0.2, roofGrey, roofDark);
  k.bx(0, 2.76, 0, 1.24, 0.34, 6.6, cream);
  return k;
}

/** The route board atlas: four rows (front, rear, side board, car number) on a canvas. */
export function boardTexture(number = 0, inbound = false) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const ahead = inbound ? 'POWELL & MARKET' : 'HYDE & BEACH', behind = ahead;
  const rows = [[ahead, '#1d1a16', '#f2e6c6'], [behind, '#1d1a16', '#f2e6c6'], ['POWELL & HYDE STS', '#f0e4c0', '#6e1f26'], [String(number || ''), '#e9cf86', '#6e1f26']];
  rows.forEach(([text, bg, fg], i) => {
    g.fillStyle = bg; g.fillRect(0, i * 64, 512, 64);
    g.strokeStyle = '#c79a3c'; g.lineWidth = 3; g.strokeRect(5, i * 64 + 5, 502, 54);
    g.fillStyle = fg; g.font = `bold ${i === 3 ? 44 : 36}px Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, i * 64 + 34, 480);
  });
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = roleAnisotropy('prop',4);
  return t;
}

/**
 * People: a standing figure and a seated one, each as clothes (tinted per rider) and skin
 * (tinted per skin tone). Origin at the feet (standing) or the seat (seated), facing -z.
 */
export function personParts() {
  const make = (seated) => {
    const cl = new Builder(), sk = new Builder(), w = [1, 1, 1], dark = [0.32, 0.3, 0.3];
    const hip = seated ? 0.0 : 0.88;
    if (seated) {
      for (const s of [-1, 1]) {
        cl.rod([s * 0.1, 0.02, 0.05], [s * 0.1, 0.02, -0.38], 0.075, dark, 6);
        cl.rod([s * 0.1, 0.02, -0.38], [s * 0.1, -0.42, -0.42], 0.065, dark, 6);
        cl.box(s * 0.1, -0.47, -0.47, 0.22, 0.1, 0.07, 0, dark);
      }
    } else {
      for (const s of [-1, 1]) {
        cl.rod([s * 0.1, 0.06, 0], [s * 0.1, hip, 0], 0.07, dark, 6);
        cl.box(s * 0.1, 0, -0.05, 0.25, 0.1, 0.08, 0, dark);
      }
    }
    // Torso, shoulders, arms.
    cl.rod([0, hip, 0], [0, hip + 0.55, 0], 0.17, w, 8);
    cl.rod([-0.2, hip + 0.52, 0], [0.2, hip + 0.52, 0], 0.07, w, 6);
    for (const s of [-1, 1]) cl.rod([s * 0.22, hip + 0.52, 0], [s * 0.25, hip + 0.18, -0.06], 0.05, w, 5);
    for (const s of [-1, 1]) sk.ball(s * 0.25, hip + 0.15, -0.07, 0.045, w, 1, 0);
    sk.rod([0, hip + 0.58, 0], [0, hip + 0.66, 0], 0.05, w, 6);
    sk.ball(0, hip + 0.77, 0, 0.11, w, 1.15, 1);
    return { clothes: cl.geometry(), skin: sk.geometry(), triangles: cl.triangles + sk.triangles };
  };
  return { standing: make(false), seated: make(true) };
}

/** A gripman's or conductor's cap and a hand-pushing crew figure share the standing parts. */
export const CLOTHES = ['#2c3a4f', '#7b2d26', '#3d5a3c', '#b49a6a', '#5b4a6a', '#d0c7b5', '#33302c', '#8a6b3d', '#4b6f8c', '#9c4f3a'];
export const SKIN = ['#e9c6a3', '#c99772', '#8d5a3b', '#5a3a28', '#f1d3b8', '#b07a52'];
export const UNIFORM = '#26303d';
