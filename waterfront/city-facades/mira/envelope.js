import { miraGlass } from './glass.js';
import * as THREE from 'three';
import { Builder } from '../../south-waterfront/models.js';
import { cafe, grade, elevation, towerRing, podiumRing, towerHeight, podiumHeight } from './site.mjs';

const porcelain = [0.77, 0.78, 0.78],
  reveal = [0.46, 0.49, 0.5],
  metal = [0.09, 0.12, 0.14];
function panel(mesh, a, b, lo, hi, c) {
  mesh.quad([a[0], lo, a[2]], [a[0], hi, a[2]], [b[0], hi, b[2]], [b[0], lo, b[2]], c);
}
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, 0, a[2] + (b[2] - a[2]) * t];
}

// Separate flat panes, folded white spandrels and recessed balcony slots.
// A floor's bay projection migrates over the eleven-storey curtain-wall module.
function upperFloor(mesh, glazing, edge, side, level, levels, lo, hi, isTower) {
  const count = isTower ? 6 : 7,
    bay = edge.width / count;
  const phase = 2 * Math.PI * (level / 11 + side * 0.23);
  for (let i = 0; i < count; i++) {
    const left = i * bay,
      right = (i + 1) * bay;
    const peak = 0.5 + 0.3 * Math.sin(phase + i * 0.82);
    const protrusion = (isTower ? 1.3 : 0.68) * (0.84 + 0.16 * Math.cos(phase + i * 0.82));
    const balcony = isTower && (i === 1 || i === 4) && level > 1;
    const points = [
      edge.point(left, 0, 0.04),
      edge.point(left + bay * peak, 0, protrusion),
      edge.point(right, 0, 0.04),
    ];
    for (let j = 0; j < 2; j++) {
      const a = points[j],
        b = points[j + 1],
        height = hi - lo;
      const recessed = balcony && (i === 1 ? j === 0 : j === 1);
      const offset = recessed ? -0.82 : -0.095;
      const reset = edge.point(0, 0, 0),
        inside = edge.point(0, 0, offset);
      const recess = (p) => [p[0] + inside[0] - reset[0], 0, p[2] + inside[2] - reset[2]];
      const paneA = recess(a),
        paneB = recess(b);
      const lower = lo + height * (recessed ? 0.31 : 0.26),
        upper = hi - 0.16;
      panel(mesh, a, b, lo, lower, porcelain);
      panel(mesh, a, b, upper, hi, porcelain);
      for (const [outer, inner] of [
        [a, paneA],
        [paneB, b],
      ])
        panel(mesh, outer, inner, lower, upper, reveal);
      const blend = 0.4 + (0.6 * level) / levels;
      const shade = ((level * 17 + i * 23 + side * 3 + j * 11) % 17) / 16;
      const glass = recessed
        ? [0.085, 0.104, 0.104]
        : [
            0.084 + 0.07 * blend + 0.043 * shade,
            0.132 + 0.06 * blend + 0.043 * shade,
            0.17 + 0.08 * blend + 0.048 * shade,
          ];
      panel(glazing, paneA, paneB, lower, upper, glass);
      const rim = Math.min(
        0.26,
        (i === 0 || i === count - 1 ? 0.55 : 0.4) / Math.max(1, Math.hypot(a[0] - b[0], a[2] - b[2])),
      );
      panel(mesh, a, mix(a, b, rim), lower, upper, porcelain);
      panel(mesh, mix(a, b, 0.51), mix(a, b, 0.518), lower, upper, metal);
      const p = (v, y) => [v[0], y, v[2]];
      mesh.quad(p(a, lower), p(paneA, lower), p(paneB, lower), p(b, lower), reveal);
      mesh.quad(p(b, upper), p(paneB, upper), p(paneA, upper), p(a, upper), reveal);
      mesh.quad(
        p(a, lo),
        p(b, lo),
        edge.point(j === 0 ? left + bay * peak : right, lo - grade, 0),
        edge.point(j === 0 ? left : left + bay * peak, lo - grade, 0),
        reveal,
      );
      mesh.quad(
        p(b, hi),
        p(a, hi),
        edge.point(j === 0 ? left : left + bay * peak, hi - grade, 0),
        edge.point(j === 0 ? left + bay * peak : right, hi - grade, 0),
        porcelain,
      );
      if (recessed) {
        panel(mesh, a, b, lower + 0.77, lower + 0.82, metal);
        panel(mesh, mix(a, b, 0.49), mix(a, b, 0.507), lower, lower + 0.79, metal);
      }
    }
  }
}
const streetHeight = 5.36;
function streetFloor(mesh, glazing, edge, gap) {
  const stops = [0, edge.width, ...(gap ? [cafe.from, cafe.to] : [])].sort((a, b) => a - b);
  for (let j = 1; j < stops.length; j++) {
    const start = stops[j - 1],
      end = stops[j];
    if (gap && start === cafe.from) continue;
    const count = Math.max(1, Math.round((end - start) / 4.25));
    for (let i = 0; i < count; i++) {
      const a = start + ((end - start) * i) / count,
        b = start + ((end - start) * (i + 1)) / count;
      const face = (l, r, lo, hi, d, color, batch = mesh) =>
        panel(batch, edge.point(l, 0, d), edge.point(r, 0, d), grade + lo, grade + hi, color);
      face(a, b, -0.75, streetHeight, 0.005, porcelain);
      face(a + 0.28, b - 0.25, 0.12, streetHeight - 0.38, 0.055, [0.095, 0.15, 0.16], glazing);
      face(a + 0.28, b - 0.25, 3.7, 3.78, 0.095, metal);
      face((a + b) / 2 - 0.037, (a + b) / 2 + 0.037, 0.13, streetHeight - 0.38, 0.094, metal);
    }
  }
}
export function miraEnvelope() {
  const mesh = new Builder(),
    glazing = new Builder();
  for (const [ring, levels, height, tower] of [
    [towerRing, 39, towerHeight, true],
    [podiumRing, 10, podiumHeight, false],
  ]) {
    const rise = (height - streetHeight) / (levels - 1);
    for (let side = 0; side < 4; side++) {
      const edge = elevation(ring[side], ring[(side + 1) % 4]);
      // Wings meet on this party wall. Its exposed upper floors are visible.
      const shared = tower ? side === 1 : side === 3;
      if (!shared) streetFloor(mesh, glazing, edge, tower && side === 0);
      for (let i = 0; i < levels - 1; i++) {
        const lo = grade + streetHeight + i * rise,
          hi = lo + rise;
        if (shared && (!tower || hi <= grade + podiumHeight)) continue;
        upperFloor(mesh, glazing, edge, side, i, levels, lo, hi, tower);
      }
    }
    mesh.polygon(ring, grade + height, [0.59, 0.61, 0.61]);
    mesh.polygon(ring, grade + streetHeight - 0.035, reveal, true);
  }
  const building = new THREE.Mesh(
    mesh.geometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.63 }),
  );
  building.name = 'MIRA · folded bays and Folsom podium';
  building.receiveShadow = true;
  const windows = new THREE.Mesh(glazing.geometry(), miraGlass());
  windows.name = 'MIRA · curtain wall';
  const group = new THREE.Group();
  group.add(building, windows);
  return group;
}
