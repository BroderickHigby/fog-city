// Caltrans / USCG west span elevation, HAER CA-32 and USDA NAIP. Stations in metres
// follow the imported west span's own heading, increasing toward Yerba Buena Island.
import * as T from 'three';
import { buildBayApproach } from './approach-render.js';
import { Builder } from '../south-waterfront/models.js';
import { toLocal } from '../../src/geo/project.ts';

const origin = toLocal(37.8032496, -122.3723977);
const bearing = (40.38 * Math.PI) / 180;
const sn = Math.sin(bearing),
  cs = Math.cos(bearing);
const concrete = [0.45, 0.44, 0.4],
  steel = [0.31, 0.34, 0.36],
  white = [0.72, 0.75, 0.74];
const pavement = [0.095, 0.1, 0.105],
  lower = [0.18, 0.2, 0.21],
  cable = [0.53, 0.55, 0.55];
export const westPoint = (station, y, side = 0) => [
  origin.x + sn * station + cs * side,
  y,
  origin.z - cs * station + sn * side,
];
export const W1 = -1819 - 1171 * 0.3048;
export const WEST_ANCHORAGE = W1 - 3 * 380 * 0.3048;
const W7 = 355 + 1160 * 0.3048;
const WEST_PORTAL = 832,
  EAST_PORTAL = 1017;

// Replace portions of the loaded landmark without changing the source registry's shared geometry.
function omitTriangles(mesh, omit) {
  const geo = mesh.geometry,
    p = geo.getAttribute('position'),
    src = geo.index;
  const count = src?.count ?? p.count,
    keep = [];
  for (let i = 0; i < count; i += 3) {
    const a = src ? src.getX(i) : i,
      b = src ? src.getX(i + 1) : i + 1,
      c = src ? src.getX(i + 2) : i + 2;
    const station = -(p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
    const height = (p.getY(a) + p.getY(b) + p.getY(c)) / 3;
    if (!omit(station, height)) keep.push(a, b, c);
  }
  if (keep.length < count) mesh.geometry = geo.clone().setIndex(keep);
}

function pathFrames(points) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)],
      b = points[Math.min(i + 1, points.length - 1)],
      l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    return { p, rx: -(b[2] - a[2]) / l, rz: (b[0] - a[0]) / l };
  });
}
const at = (f, side, dy = 0) => [f.p[0] + f.rx * side, f.p[1] + dy, f.p[2] + f.rz * side];
const span = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
function densify(points, maxStep) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / maxStep);
    for (let j = 1; j <= n; j++) out.push(span(a, b, j / n));
  }
  return out;
}

// Solid fascia, soffit, roadway and parapets share their actual section corners through bends.
function roadbed(b, frames, center, half, dy, depth, sideColor) {
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i - 1],
      g = frames[i],
      l = center - half,
      r = center + half;
    b.quad(at(f, l, dy), at(f, r, dy), at(g, r, dy), at(g, l, dy), pavement);
    b.quad(at(g, l, dy - depth), at(g, r, dy - depth), at(f, r, dy - depth), at(f, l, dy - depth), lower);
    for (const side of [l, r]) {
      b.quad(at(f, side, dy), at(g, side, dy), at(g, side, dy - depth), at(f, side, dy - depth), sideColor);
      b.beam(at(f, side, dy), at(g, side, dy), 0.45, 0.91, sideColor);
    }
  }
}
function suspender(b, a, c, w, color) {
  if (Math.hypot(a[0] - c[0], a[2] - c[2]) < 0.01)
    b.column(a[0], a[2], Math.min(a[1], c[1]), Math.max(a[1], c[1]), w * 0.52, w * 0.52, 5, color);
  else b.beam(a, c, w, w, color);
}
function hangingCable(b, start, end, sag, bottom, spacing, width, color) {
  const length = Math.hypot(end[0] - start[0], end[2] - start[2]);
  const steps = Math.ceil(length / spacing);
  let prev = start;
  for (let i = 1; i <= steps; i++) {
    const u = i / steps,
      p = span(start, end, u);
    p[1] -= 4 * sag * u * (1 - u);
    b.beam(prev, p, width, width, color);
    const foot = bottom?.(u, p);
    if (i < steps && foot && p[1] > foot[1] + 0.7) suspender(b, foot, p, width * 0.25, color);
    prev = p;
  }
}
function shaft(b, a, c, width, depth, color) {
  const direction = new T.Vector3(...c).sub(new T.Vector3(...a)).normalize();
  const x = new T.Vector3(0, 0, 1)
    .cross(direction)
    .normalize()
    .multiplyScalar(width / 2);
  const z = direction
    .clone()
    .cross(x)
    .normalize()
    .multiplyScalar(depth / 2);
  const cap = (p) =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sz]) => new T.Vector3(...p).addScaledVector(x, sx).addScaledVector(z, sz).toArray());
  const bottom = cap(a),
    top = cap(c);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(bottom[i], bottom[j], top[j], top[i], color);
  }
  b.quad(...top, color);
}
function concretePortal(b, t) {
  // The two openings belong to stacked roadways. Portal geometry ends inside the hillside.
  const height = 60,
    bottom = 45;
  for (const side of [-1, 1]) {
    const p = westPoint(t, bottom, side * 13.2);
    b.box(p[0], bottom, p[2], 3.6, 25, 6, bearing, concrete);
  }
  const p = westPoint(t, height + 7.6);
  b.box(p[0], p[1], p[2], 30, 3.2, 6, bearing, concrete);
}
function westCrossing(b) {
  buildBayApproach(b, westPoint(-2203, 37), [sn, -cs], westPoint(WEST_ANCHORAGE, 0));
  // The massive SF cable anchorage belongs inland at Beale, west of the three 380 ft truss bays.
  // The cable drops into its enclosure. Preserve the separate upper and lower roadways.
  for (const side of [-1, 1]) {
    const base = westPoint(WEST_ANCHORAGE, 7, side * 13.7);
    b.box(base[0], 7, base[2], 6.4, 26, 42, bearing, concrete);
    const p = westPoint(W1, 0, side * 12.4);
    b.box(p[0], 1.6, p[2], 6.2, 38.7, 7.6, bearing, concrete);
    b.box(p[0], 39.8, p[2], 7.0, 6, 8.4, bearing, steel);
    const saddle = westPoint(W1, 50, side * 10.5);
    b.beam(westPoint(WEST_ANCHORAGE, 25.5, side * 12), saddle, 1.0, 1.0, cable);
    hangingCable(
      b,
      saddle,
      westPoint(-1819, 156, side * 10.5),
      16,
      (u) => westPoint(W1 + u * (-1819 - W1), 47 + 13 * u, side * 9.75),
      15,
      1.1,
      cable,
    );
    hangingCable(
      b,
      westPoint(355, 156, side * 10.5),
      westPoint(W7, 64, side * 10.5),
      16,
      (u) => westPoint(355 + u * (W7 - 355), 61, side * 9.75),
      15,
      1.1,
      cable,
    );
    // At the island the cables turn over W7 and enter the hillside anchor chambers.
    const islandSaddle = westPoint(W7, 64, side * 10.5);
    const bent = westPoint(W7, 56, side * 10.5);
    b.box(bent[0], 56, bent[2], 4.2, 8.4, 6, bearing, concrete);
    b.beam(islandSaddle, westPoint(WEST_PORTAL - 42, 49, side * 11.2), 1.1, 1.1, cable);
    // Steel open-web piers A and B on the approach to W1.
    for (const t of [W1 - 116, W1 - 232]) {
      const p = westPoint(t, 0, side * 10.6);
      b.box(p[0], 2, p[2], 2.2, 32, 3.1, bearing, steel);
      b.beam(westPoint(t, 8, side * 10.6), westPoint(t, 31, -side * 10.6), 0.85, 1.0, steel);
    }
  }
  b.beam(westPoint(W1, 39, -16), westPoint(W1, 39, 16), 6.4, 2.5, concrete);
  // Imported YBI deck stops at station 717. Continue both decks through the actual portal pair.
  const island = pathFrames(
    densify([westPoint(717, 60), westPoint(WEST_PORTAL, 60), westPoint(EAST_PORTAL, 60)], 18),
  );
  roadbed(b, island, 0, 10, 0, 1.5, concrete);
  roadbed(b, island, 0, 9.5, -9, 1.1, steel);
  concretePortal(b, WEST_PORTAL);
  concretePortal(b, EAST_PORTAL);
  for (const s of [-12, 12]) {
    const p = westPoint(W7, 0, s);
    b.box(p[0], 0, p[2], 5.2, 56, 9, bearing, concrete);
  }
  b.beam(westPoint(W7, 50, -14), westPoint(W7, 50, 14), 8, 2.5, concrete);
}

export const EAST_TOWER = [3116, 160, -2198];
// Deck centre and touchdown traced from the NAIP natural-colour orthophoto.
const eastLine = [
  westPoint(EAST_PORTAL, 60),
  [2696, 59, -1836],
  [2780, 59, -1934],
  [2872, 58, -2026],
  [2972, 58, -2091],
  EAST_TOWER.map((v, i) => (i === 1 ? 58 : v)),
  [3427, 57, -2411],
  [3480, 56, -2443],
  [3610, 55, -2507],
  [3830, 53, -2563],
  [4270, 49, -2654],
  [4850, 41, -2772],
  [5370, 29, -2872],
  [5690, 17, -2921],
  [6010, 7, -2965],
  [6360, 3.8, -3025],
  [6750, 3.9, -3133],
];
function eastCrossing(b) {
  const fs = pathFrames(densify(eastLine, 22));
  let distance = 0,
    lastPier = 0;
  const split = fs.map((f, i) => {
    if (i) distance += Math.hypot(f.p[0] - fs[i - 1].p[0], f.p[2] - fs[i - 1].p[2]);
    const spread = Math.min(1, distance / 410);
    if (distance - lastPier >= 147 && (f.p[0] < 2950 || f.p[0] > 3480) && f.p[1] > 6) {
      lastPier = distance;
      for (const s of [-1, 1]) {
        const p = at(f, s * (3 + 15 * spread));
        b.column(p[0], p[2], -2, p[1] - 3.4, 3.6, 4.4, 10, concrete);
      }
    }
    return { f, spread };
  });
  for (const direction of [-1, 1]) {
    const laneFrames = split.map(({ f, spread }) => {
      const dy = direction === 1 ? -9 * (1 - spread) : 0;
      return { ...f, p: at(f, direction * 17.7 * spread, dy) };
    });
    // The five traffic lanes fan from the stacked decks into two parallel concrete box girders.
    for (let i = 1; i < laneFrames.length; i++) {
      const halfA = 10 + 3.9 * split[i - 1].spread,
        halfB = 10 + 3.9 * split[i].spread;
      const f = laneFrames[i - 1],
        g = laneFrames[i];
      b.quad(at(f, -halfA), at(f, halfA), at(g, halfB), at(g, -halfB), pavement);
      b.quad(at(g, -halfB, -3.4), at(g, halfB, -3.4), at(f, halfA, -3.4), at(f, -halfA, -3.4), concrete);
      for (const s of [-1, 1]) {
        b.quad(
          at(f, s * halfA, -3.4),
          at(g, s * halfB, -3.4),
          at(g, s * halfB, 0.85),
          at(f, s * halfA, 0.85),
          white,
        );
        b.beam(at(f, s * halfA, 0.8), at(g, s * halfB, 0.8), 0.5, 0.22, white);
      }
    }
  }
  const heading = Math.atan2(0.832, 0.555),
    frame = { p: [EAST_TOWER[0], 0, EAST_TOWER[2]], rx: Math.cos(heading), rz: Math.sin(heading) };
  const P = (along, y, side) => [
    frame.p[0] + along * Math.sin(heading) + side * frame.rx,
    y,
    frame.p[2] - along * Math.cos(heading) + side * frame.rz,
  ];
  const foot = P(0, 0, 0);
  b.box(foot[0], -2, foot[2], 21, 15, 26, heading, concrete);
  for (const [along, side] of [
    [-4, -4],
    [-4, 4],
    [4, -4],
    [4, 4],
  ]) {
    // Four steel shafts taper and remain separated by a visible slot.
    shaft(b, P(along, 13, side), P(along * 0.42, 157, side * 0.42), 4.0, 4.0, white);
  }
  for (const h of [37, 66, 92, 119, 144, 157]) {
    const p = P(0, h, 0);
    b.box(p[0], h, p[2], 6.5, 2.6, 7.5, heading, white);
  }
  b.column(foot[0], foot[2], 157, 160, 3.4, 2.7, 12, white);
  for (const side of [-1, 1]) {
    const saddle = P(0, 157, side * 3),
      outer = side * 30.8;
    hangingCable(b, P(-180, 57.8, outer), saddle, 11, (u, p) => P(-180 + 180 * u, 58, outer), 12, 1.3, white);
    hangingCable(b, saddle, P(385, 55.7, outer), 28, (u) => P(385 * u, 58 - 2 * u, outer), 12, 1.3, white);
  }
  // Bay Bridge Trail shoreline and low fill at the Oakland landing, outside the shipped SF tiles.
  const shore = [
    [5508, -2822],
    [5610, -2850],
    [5690, -2884],
    [6010, -2940],
    [6310, -3012],
    [6560, -3146],
    [6775, -3290],
    [6910, -3540],
    [7375, -3820],
    [8200, -3570],
    [8110, -2610],
    [7010, -2640],
    [6790, -2588],
    [6610, -2530],
    [6420, -2640],
    [6360, -2755],
    [6060, -2790],
    [5620, -2720],
  ];
  b.polygon(shore, 2.2, [0.31, 0.33, 0.24]);
  for (let i = 0; i < shore.length; i++) {
    const a = shore[i],
      c = shore[(i + 1) % shore.length];
    b.quad([a[0], 2.2, a[1]], [c[0], 2.2, c[1]], [c[0], -0.8, c[1]], [a[0], -0.8, a[1]], concrete);
  }
}

export function correctBayBridge(model) {
  if (model.name !== 'landmark:bay-bridge-west' || model.userData.approaches) return null;
  model.traverse((n) => {
    if (!n.isMesh) return;
    const group = n.parent?.name ?? '',
      part = n.name;
    if (part === 'anchorages' || group === 'anchorages') omitTriangles(n, (t) => t < -1500 || t > 500);
    if (part === 'cables' || group === 'cables') omitTriangles(n, (t) => t < -1819 || t > 355);
    if (part.startsWith('deck') || group === 'deck') omitTriangles(n, (t, y) => t < -1990 && y < 36.5);
  });
  const batch = new Builder();
  westCrossing(batch);
  eastCrossing(batch);
  model.updateMatrix();
  const geometry = batch.geometry().applyMatrix4(model.matrix.clone().invert());
  const mesh = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.83 }),
  );
  mesh.name = 'Bay Bridge approaches, tunnel and east crossing';
  model.add(mesh);
  return (model.userData.approaches = {
    triangles: batch.triangles,
    westPortal: westPoint(WEST_PORTAL, 60),
    eastPortal: westPoint(EAST_PORTAL, 60),
    eastTower: [...EAST_TOWER],
    w1: westPoint(W1, 0),
  });
}
