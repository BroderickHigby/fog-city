// DataSF surveyed footprints. The Port's H5 project photograph shows open dining decks,
// large divided glazing and dining umbrellas between these two separate two-storey restaurants.
import * as T from 'three';
import { Builder } from '../south-waterfront/models.js';

export const RINCON_RESTAURANTS = [
  {
    id: '201006.0004264',
    footprint: [
      [379.9, 506.7],
      [376.96, 501.21],
      [373.12, 503.27],
      [373.88, 504.69],
      [368.2, 507.73],
      [383.22, 535.65],
      [384.95, 534.72],
      [387.79, 540.06],
      [397.43, 534.91],
      [393.94, 528.36],
      [402.48, 523.92],
      [390.97, 501.13],
    ],
    baseY: 3.31,
    topY: 11.25,
  },
  {
    id: '201006.0006996',
    footprint: [
      [407.79, 545.98],
      [407.01, 544.6],
      [406.03, 545.16],
      [406.42, 545.85],
      [396.84, 551.18],
      [399.01, 555.07],
      [401.06, 553.93],
      [406.24, 563.54],
      [407.89, 562.72],
      [419.39, 575.12],
      [430.43, 569.25],
      [429.92, 568.32],
      [426.63, 570.52],
      [422.73, 563.27],
      [426.09, 561.44],
      [415.7, 541.78],
    ],
    baseY: 3.41,
    topY: 10.93,
  },
];
const dark = [0.1, 0.13, 0.13],
  glass = [0.16, 0.235, 0.25],
  reflection = [0.21, 0.29, 0.3];
const limestone = [0.56, 0.46, 0.34],
  brick = [0.36, 0.19, 0.13],
  roof = [0.105, 0.12, 0.12];
function restaurant(b, record, wall) {
  const ring = record.footprint,
    base = record.baseY - 0.05,
    top = record.topY;
  const orientation = Math.sign(
    ring.reduce((s, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return s + p[0] * q[1] - p[1] * q[0];
    }, 0),
  );
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      c = ring[(i + 1) % ring.length],
      dx = c[0] - a[0],
      dz = c[1] - a[1],
      length = Math.hypot(dx, dz);
    const nx = (orientation * dz) / length,
      nz = (-orientation * dx) / length;
    const P = (u, y, offset = 0) => [a[0] + dx * u + nx * offset, y, a[1] + dz * u + nz * offset];
    const face = (u, v, lo, hi, d, col) => b.quad(P(u, lo, d), P(v, lo, d), P(v, hi, d), P(u, hi, d), col);
    if (length < 4) {
      face(0, 1, base, top, 0, wall);
      continue;
    }
    const bays = Math.max(1, Math.round(length / 4.2)),
      cap = top - 0.48;
    face(0, 1, base, base + 0.52, 0, wall);
    face(0, 1, cap, top, 0, wall);
    for (let j = 0; j < bays; j++) {
      const u = j / bays,
        v = (j + 1) / bays,
        gap = 0.31 / length;
      face(u, u + gap, base + 0.52, cap, 0, wall);
      face(v - gap, v, base + 0.52, cap, 0, wall);
      b.quad(
        P(u + gap, base + 0.52),
        P(u + gap, cap),
        P(u + gap, cap, -0.22),
        P(u + gap, base + 0.52, -0.22),
        wall,
      );
      b.quad(
        P(v - gap, base + 0.52, -0.22),
        P(v - gap, cap, -0.22),
        P(v - gap, cap),
        P(v - gap, base + 0.52),
        wall,
      );
      face(u + gap, v - gap, base + 0.52, cap, -0.22, j % 3 === 0 ? reflection : glass);
      const middle = base + (top - base) * 0.52;
      b.beam(P(u + gap, middle, -0.14), P(v - gap, middle, -0.14), 0.08, 0.15, dark);
      const m = P((u + v) / 2, base + 0.52, -0.13);
      b.column(m[0], m[2], base + 0.52, cap, 0.052, 0.052, 5, dark);
    }
    b.beam(P(0, top, 0.06), P(1, top, 0.06), 0.38, 0.23, roof);
  }
  b.polygon(ring, top + 0.065, roof);
}
function parasol(b, x, z, y, r) {
  const canopy = [
      [0.81, 0.75, 0.62],
      [0.68, 0.61, 0.48],
    ],
    metal = [0.12, 0.105, 0.09];
  b.column(x, z, y, y + 2.55, 0.05, 0.046, 7, metal);
  for (let j = 0; j < 8; j++) {
    const p = (a) => [x + r * Math.cos(a), y + 2.0, z + r * Math.sin(a)];
    b.tri([x, y + 2.58, z], p((j * Math.PI) / 4), p(((j + 1) * Math.PI) / 4), canopy[j % 2]);
  }
  b.column(x, z, y + 0.69, y + 0.78, 0.85, 0.85, 10, [0.31, 0.23, 0.17]);
  for (let j = 0; j < 4; j++) {
    const a = (j * Math.PI) / 2 + 0.2;
    b.box(x + Math.cos(a) * 1.06, y, z + Math.sin(a) * 1.06, 0.45, 0.45, 0.44, -a, metal);
  }
}
export function addRinconRestaurants(parent) {
  const b = new Builder();
  restaurant(b, RINCON_RESTAURANTS[0], limestone);
  restaurant(b, RINCON_RESTAURANTS[1], brick);
  for (const [x, z] of [
    [400, 529],
    [406, 535],
    [411, 538],
    [414, 544],
    [405, 527],
    [416, 535],
  ])
    parasol(b, x, z, 3.58, 2.05);
  const mesh = new T.Mesh(
    b.geometry(),
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.72 }),
  );
  mesh.name = 'Rincon Park dining terraces';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return {
    mesh,
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}
