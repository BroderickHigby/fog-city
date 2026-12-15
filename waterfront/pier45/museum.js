// Exterior of the Pampanito museum at Pier 45 East. The hull ends, beam, gangway
// and quay attachment are traced from SF's 2025 8 cm orthophoto. +Z is forward.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { wallsNear } from '../../src/sim/boundary.ts';
import { Builder, rgb } from '../marina-landmarks/geometry.js';

const stern = [-2094, -1683.875];
const bow = [-2021.5, -1622];
const length = Math.hypot(bow[0] - stern[0], bow[1] - stern[1]);
const white = rgb(0xffffff),
  silver = rgb(0x929c9d),
  dark = rgb(0x4d595b),
  edge = rgb(0x343b3b);
const cable = rgb(0x97896c),
  timber = rgb(0x605e52),
  safety = rgb(0xb3b9b8);
const clamp = T.MathUtils.clamp;
const mix = T.MathUtils.lerp;
// From the registered orthophoto: fraction of overall length, beam half-width,
// deck half-width, main deck height above water and casing/saddle join height.
const stations = [
  [0, 0.035, 0.025, 2.44, 0.5],
  [0.025, 0.64, 0.36, 2.38, 0.48],
  [0.07, 1.48, 0.73, 2.3, 0.57],
  [0.12, 2.05, 1.33, 2.48, 0.73],
  [0.19, 2.74, 1.86, 2.8, 0.93],
  [0.28, 3.35, 2.16, 3.12, 1.11],
  [0.39, 3.94, 2.38, 3.22, 1.19],
  [0.49, 4.04, 2.46, 3.28, 1.19],
  [0.6, 4.1, 2.52, 3.35, 1.18],
  [0.69, 3.92, 2.54, 3.48, 1.11],
  [0.79, 3.13, 2.4, 3.7, 0.8],
  [0.88, 2.18, 1.85, 4.1, 0.62],
  [0.94, 1.27, 1.1, 4.42, 0.58],
  [0.98, 0.51, 0.48, 4.69, 0.58],
  [1, 0.035, 0.026, 4.79, 0.6],
];
const upper = (t) => {
  let i = 1;
  while (i < stations.length - 1 && t > stations[i][0]) i++;
  const a = stations[i - 1],
    b = stations[i],
    u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
  return a.map((v, j) => mix(v, b[j], u));
};
const lineY = (t) => upper(t)[3];
const z = (t) => (t - 0.5) * length;

const sail = [
  [0.452, 0.08, 3.49, 3.22],
  [0.467, 1.1, 4.36, 3.24],
  [0.483, 1.39, 5.1, 3.25],
  [0.495, 1.56, 5.6, 3.27],
  [0.513, 1.5, 6.9, 3.28],
  [0.548, 1.64, 7.12, 3.32],
  [0.581, 1.62, 7.2, 3.33],
  [0.6, 1.48, 7.18, 3.34],
  [0.612, 0.91, 6.82, 3.35],
  [0.618, 0.08, 6.56, 3.35],
];
const deckEnd = [0.97, lineY(41.57 / length) + 0.06, -length / 2 + 41.57];
const quay = [-12.26, 1.55, -length / 2 + 41.86];
const gang = (u, w, h) => [mix(quay[0], deckEnd[0], u), mix(quay[1], deckEnd[1], u) + h, mix(quay[2], deckEnd[2], u) + w];
const visitorEdge = (side, t) => [side * (upper(t)[2] - 0.12), lineY(t), z(t)];
// The break in the quay-facing rail lands on the actual museum gangway.
const visitorRails = [
  [0.18, 0.24, 0.34, 0.422].map((t) => visitorEdge(-1, t)),
  [0.449, 0.51, 0.62, 0.7, 0.79].map((t) => visitorEdge(-1, t)),
  [0.18, 0.24, 0.34, 0.43, 0.51, 0.62, 0.7, 0.79].map((t) => visitorEdge(1, t)),
  [visitorEdge(-1, 0.18), visitorEdge(1, 0.18)],
  [visitorEdge(-1, 0.79), visitorEdge(1, 0.79)],
];
const forwardX = (bow[0] - stern[0]) / length,
  forwardZ = (bow[1] - stern[1]) / length;
const xCenter = (stern[0] + bow[0]) / 2,
  zCenter = (stern[1] + bow[1]) / 2;
const outsideMuseum = (x, z) => x < -2097 || x > -2018 || z < -1687 || z > -1618;
function worldPoint([x, y, z]) {
  return [xCenter + x * forwardZ + z * forwardX, y, zCenter - x * forwardX + z * forwardZ];
}

/** Raised foot support for the public ramp and the railed portion of the exterior deck. */
export function museumFootHeight(x, z) {
  if (outsideMuseum(x, z)) return null;
  const dx = x - xCenter,
    dz = z - zCenter,
    w = dx * forwardZ - dz * forwardX,
    s = dx * forwardX + dz * forwardZ;
  const u = (w - quay[0]) / (deckEnd[0] - quay[0]);
  if (u >= 0 && u <= 1 && Math.abs(s - mix(quay[2], deckEnd[2], u)) <= 0.91) return mix(quay[1], deckEnd[1], u);
  const t = s / length + 0.5;
  if (t < 0.18 || t > 0.79) return null;
  const data = upper(t);
  if (Math.abs(w) > data[2] - 0.12) return null;
  for (let i = 1; i < sail.length; i++) {
    const [a, wa] = sail[i - 1],
      [b, wb] = sail[i];
    if (t >= a && t <= b && Math.abs(w) <= mix(wa, wb, (t - a) / (b - a))) return null;
  }
  return data[3];
}

function wall(p, q, halfWidth, key) {
  const [ax, , az] = worldPoint(p),
    [bx, , bz] = worldPoint(q),
    dx = bx - ax,
    dz = bz - az;
  const x = (ax + bx) / 2,
    z = (az + bz) / 2,
    hl = Math.hypot(dx, dz) / 2;
  return {
    x,
    z,
    r: hl + halfWidth,
    body: { key: 'pampanito-' + key, x, z, box: { heading: Math.atan2(dx, -dz), hl, hw: halfWidth } },
  };
}
const footWalls = [];
function edgeWalls(run) {
  for (let i = 1; i < run.length; i++) footWalls.push(wall(run[i - 1], run[i], 0.027, footWalls.length));
}
for (const run of visitorRails) edgeWalls(run);
for (const side of [-1, 1]) {
  edgeWalls([gang(0, side * 0.93, 0), gang(1, side * 0.93, 0)]);
  edgeWalls(sail.map(([t, w]) => [side * w, 0, z(t)]));
}
/** Only the on-foot controller requests these rails and museum exterior barriers. */
export function museumFootObstacles(point) {
  if (outsideMuseum(point.x, point.z)) return [];
  return footWalls.filter((w) => Math.hypot(w.x - point.x, w.z - point.z) < w.r + 2);
}

// The source shoreline has a collision wall crossing the middle of the surveyed ramp.
// Cut exactly the part between its handrails from a walking-only copy. Vehicle
// physics keeps the uninterrupted quay barrier and the input world stays immutable.
export function museumFootWorld(world) {
  const walls = world.walls;
  if (!walls) return world;
  const [cx, , cz] = worldPoint(gang(0.5, 0, 0)),
    segments = walls.segments.slice(),
    mapping = new Map();
  function rampCoords(x, z) {
    const dx = x - xCenter,
      dz = z - zCenter,
      w = dx * forwardZ - dz * forwardX,
      s = dx * forwardX + dz * forwardZ;
    const u = (w - quay[0]) / (deckEnd[0] - quay[0]);
    return [u, s - mix(quay[2], deckEnd[2], u)];
  }
  for (const i of wallsNear(walls, cx, cz, 9)) {
    const wall = walls.segments[i];
    if (wall.kind !== 'shore') continue;
    const p = rampCoords(wall.ax, wall.az),
      q = rampCoords(wall.bx, wall.bz);
    let lo = 0,
      hi = 1;
    for (const [axis, min, max] of [
      [0, 0, 1],
      [1, -0.94, 0.94],
    ]) {
      const d = q[axis] - p[axis];
      if (Math.abs(d) < 1e-10) {
        if (p[axis] < min || p[axis] > max) hi = -1;
        continue;
      }
      const one = (min - p[axis]) / d,
        two = (max - p[axis]) / d;
      lo = Math.max(lo, Math.min(one, two));
      hi = Math.min(hi, Math.max(one, two));
    }
    if (lo >= hi) continue;
    const ids = [];
    for (const [a, b] of [
      [0, lo],
      [hi, 1],
    ]) {
      if (b - a < 1e-8) continue;
      const j = ids.length ? segments.length : i;
      segments[j] = {
        ...wall,
        ax: mix(wall.ax, wall.bx, a),
        az: mix(wall.az, wall.bz, a),
        bx: mix(wall.ax, wall.bx, b),
        bz: mix(wall.az, wall.bz, b),
        len: wall.len * (b - a),
        reachA: a === 0 ? wall.reachA : 0,
        reachB: b === 1 ? wall.reachB : 0,
      };
      ids.push(j);
    }
    mapping.set(i, ids);
  }
  if (!mapping.size) return world;
  const cells = new Map(walls.cells);
  for (const [key, ids] of cells)
    if (ids.some((i) => mapping.has(i)))
      cells.set(
        key,
        ids.flatMap((i) => mapping.get(i) ?? [i]),
      );
  return { ...world, walls: { ...walls, segments, cells } };
}

// The same colour atlas feeds both distances. Its plate, aperture and deck
// patterns use full-hull coordinates, preserving the markings across the switch.
const plain = [2041 / 2048, 1 - 805 / 1024];
function museumGeometry(near) {
  const b = new Builder(),
    mapped = [];
  const patch = (points, color, facing, uv) => {
    const first = b.p.length / 3;
    b.quadFacing(...points, color, facing);
    if (uv) {
      const coords = b.p.slice(first * 3);
      for (let i = 0; i < 6; i++) {
        const k = points.findIndex((q) => q.every((n, j) => n === coords[i * 3 + j]));
        mapped.push([first + i, uv[k]]);
      }
    }
  };
  // UV in artwork pixels; the file's first row is the top of the image.
  const ink = (x, y) => [x / 2048, 1 - y / 1024];
  const quadUV = (rect, ua, ub, va = 0, vb = 1) => {
    const [x0, y0, x1, y1] = rect;
    return [
      [ua, va],
      [ub, va],
      [ub, vb],
      [ua, vb],
    ].map(([u, v]) => ink(mix(x0, x1, u), mix(y1, y0, v)));
  };
  const flank = [2, 2, 2044, 311],
    saddle = [2, 821, 2001, 1013],
    planks = [2, 339, 2044, 546];
  const ts = near ? stations.map((a) => a[0]) : [0, 0.07, 0.19, 0.39, 0.6, 0.79, 0.94, 1];
  function sideRing(t, side) {
    const [, beam, dw, deck, join] = upper(t);
    // The lower casing swells above the water then draws in at the deck sides.
    // Aft-raked lower stem follows the berth-side photo, top tip stays surveyed.
    const rake = 2.2 * clamp((t - 0.8) / 0.2, 0, 1) ** 2;
    const p = (w, h, stem) => [side * w, h, z(t) - rake * stem];
    return [
      p(0.61 * beam, -1.35, 1),
      p(0.91 * beam, 0.15, 0.87),
      p(beam, 0.77, 0.67),
      p(0.92 * beam, join + 0.1, 0.63),
      p(dw, join + 0.37, 0.49),
      p(dw + 0.015, deck - 0.16, 0.03),
      p(0.974 * dw, deck, 0),
    ];
  }
  for (let i = 1; i < ts.length; i++) {
    const t = ts[i - 1],
      u = ts[i],
      a = upper(t),
      c = upper(u);
    for (const side of [-1, 1]) {
      const s = sideRing(t, side),
        f = sideRing(u, side);
      for (let k = 0; k < s.length - 1; k++) {
        const rect = k < 4 ? saddle : flank;
        const lo = k < 4 ? k / 4 : k === 4 ? 0 : 0.94,
          hi = k < 4 ? (k + 1) / 4 : k === 4 ? 0.94 : 1;
        patch([s[k], f[k], f[k + 1], s[k + 1]], white, [side, 0, 0], quadUV(rect, t, u, lo, hi));
      }
    }
    for (const side of [-1, 1]) {
      const shipEdge = (t, height, scale) => [side * upper(t)[2] * scale, lineY(t) + height, z(t)];
      patch(
        [shipEdge(t, -0.18, 1.015), shipEdge(u, -0.18, 1.015), shipEdge(u, -0.055, 1.015), shipEdge(t, -0.055, 1.015)],
        edge,
        [side, 0.12, 0],
      );
      patch(
        [shipEdge(t, -0.055, 1.015), shipEdge(u, -0.055, 1.015), shipEdge(u, 0.024, 0.944), shipEdge(t, 0.024, 0.944)],
        dark,
        [side, 1, 0],
      );
    }
    const sL = sideRing(t, -1)[6],
      sR = sideRing(t, 1)[6],
      fL = sideRing(u, -1)[6],
      fR = sideRing(u, 1)[6];
    patch(
      [sL, fL, fR, sR],
      white,
      [0, 1, 0],
      [
        ink(mix(planks[0], planks[2], t), mix(443, 339, a[2] / 2.55)),
        ink(mix(planks[0], planks[2], u), mix(443, 339, c[2] / 2.55)),
        ink(mix(planks[0], planks[2], u), mix(443, 546, c[2] / 2.55)),
        ink(mix(planks[0], planks[2], t), mix(443, 546, a[2] / 2.55)),
      ],
    );
  }
  const body = (rows, col, top = col) => {
    for (let j = 1; j < rows.length; j++) {
      const [t0, w0, h0, base0] = rows[j - 1],
        [t1, w1, h1, base1] = rows[j];
      for (const side of [-1, 1])
        patch(
          [
            [side * w0, base0, z(t0)],
            [side * w1, base1, z(t1)],
            [side * w1, h1, z(t1)],
            [side * w0, h0, z(t0)],
          ],
          col,
          [side, 0, 0],
        );
      patch(
        [
          [-w0, h0, z(t0)],
          [-w1, h1, z(t1)],
          [w1, h1, z(t1)],
          [w0, h0, z(t0)],
        ],
        top,
        [0, 1, 0],
      );
    }
  };
  // The raised open sail bends around the forward edge and fades into the low
  // after deck. Its white hull number is visible from across the basin.
  body(sail, silver, dark);
  for (const side of [-1, 1]) {
    const a = 0.535,
      c = 0.587,
      xx = side * 1.657,
      y = 4.7,
      h = 1.84;
    // The number reads bow-to-stern on the water-facing side.
    patch(
      [
        [xx, y, z(a)],
        [xx, y, z(c)],
        [xx, y + h, z(c)],
        [xx, y + h, z(a)],
      ],
      white,
      [side, 0, 0],
      quadUV([4, 583, 535, 785], side > 0 ? 1 : 0, side > 0 ? 0 : 1),
    );
  }
  function rail(points, height, radius, col, levels = 2, step = 2.65) {
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i],
        at = (t, y) => [mix(p[0], q[0], t), mix(p[1], q[1], t) + y, mix(p[2], q[2], t)];
      for (let k = 1; k <= levels; k++) b.rod(at(0, (height * k) / levels), at(1, (height * k) / levels), radius, col, 4);
      const n = near ? Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) / step) : 1;
      for (let k = 0; k < n; k++) b.rod(at(k / n, 0), at(k / n, height), radius, col, 4);
      if (i === points.length - 1) b.rod(at(1, 0), at(1, height), radius, col, 4);
    }
  }
  function smallDeck(t, aft, fore, hw, platformY) {
    const ring = [
      [-hw * 0.52, z(t) - aft],
      [-hw, z(t) - aft * 0.45],
      [-hw, z(t) + fore * 0.5],
      [-hw * 0.6, z(t) + fore],
      [hw * 0.6, z(t) + fore],
      [hw, z(t) + fore * 0.5],
      [hw, z(t) - aft * 0.45],
      [hw * 0.52, z(t) - aft],
    ];
    b.prism(ring, platformY - 0.135, platformY, dark, { top: dark });
    rail(
      [...ring, ring[0]].map(([x, q]) => [x, platformY, q]),
      1.04,
      near ? 0.025 : 0.069,
      silver,
      near ? 2 : 1,
    );
  }
  smallDeck(0.482, 1.7, 1.8, 1.57, 4.94);
  smallDeck(0.601, 1.1, 1.57, 1.68, 6.03);
  const wheelhouse = [
    [0.516, 0.035, 7.58, 6.46],
    [0.523, 0.86, 7.59, 6.47],
    [0.54, 1.03, 7.65, 6.47],
    [0.582, 1.01, 7.75, 6.47],
    [0.589, 0.79, 7.77, 6.47],
    [0.597, 0.035, 7.76, 6.48],
  ];
  body(wheelhouse, silver, edge);
  for (const side of [-1, 1])
    rail(
      [
        [side * 0.91, 7.6, z(0.53)],
        [side * 1.0, 7.68, z(0.55)],
        [side * 0.91, 7.72, z(0.584)],
      ],
      0.6,
      0.038,
      silver,
      near ? 2 : 1,
    );
  // Distant visitors see slim verticals and painted public-museum railings.
  b.rod([-0.27, 7.54, z(0.544)], [-0.27, 12.03, z(0.544)], 0.22, silver, near ? 10 : 6);
  b.rod([-0.27, 12.03, z(0.544)], [-0.26, 12.88, z(0.544)], 0.092, edge, near ? 8 : 5);
  b.rod([0.27, 7.6, z(0.556)], [0.27, 11.73, z(0.556)], 0.18, silver, near ? 10 : 6);
  b.rod([0, 7.58, z(0.57)], [0, 13.32, z(0.57)], 0.14, silver, near ? 8 : 5);
  if (near) {
    // Lightweight outer rail and a small hanging flag give the upper silhouette
    // the open outline visible from the public dockside photographs.
    b.cylinder(-0.27, 11.88, z(0.544), 0.37, 0.15, dark, 10);
    b.rod([-0.86, 11.27, z(0.54)], [-0.24, 11.79, z(0.544)], 0.045, edge, 5);
    b.rod([-0.85, 11.27, z(0.54)], [-0.24, 11.24, z(0.548)], 0.043, edge, 5);
    b.rod([0.36, 10.82, z(0.557)], [0.43, 11.1, z(0.572)], 0.043, dark, 5);
    b.rod([0, 12.88, z(0.57)], [0, 13.37, z(0.57) - 0.09], 0.053, edge, 5);
    const flag = (u, v) => [0.3 + 0.16 * Math.sin(u * 7), 11.35 - 0.3 * u - v * (0.03 + 0.72 * u), z(0.556) + 1.46 * u];
    for (let j = 0; j < 4; j++) {
      const a = j / 4,
        c = (j + 1) / 4;
      const points = [flag(a, 1), flag(c, 1), flag(c, 0), flag(a, 0)],
        uv = quadUV([610, 742, 735, 804], a, c);
      patch(points, white, [1, 0, 0], uv);
      patch(points, white, [-1, 0, 0], uv);
    }
    b.rod([0, 12.75, z(0.564)], [0, 12.75, z(0.579)], 0.052, dark, 5);
    b.box(0, 12.81, z(0.556), 0.84, 0.45, 0.28, 0, dark);
    b.cylinder(-0.25, 11.5, z(0.544), 0.41, 0.12, dark, 12);
    for (const run of visitorRails) rail(run, 0.79, 0.023, silver, 2, 3.2);
  }
  // The narrow ramp and twin white entrance boards are fixed by their two
  // orthophoto landings. The 1.55 m quay datum is the playable Pier 45 deck.
  patch([gang(0, -0.91, 0), gang(1, -0.91, 0), gang(1, 0.91, 0), gang(0, 0.91, 0)], timber, [0, 1, 0]);
  for (const side of [-1, 1]) {
    const w = side * 0.93;
    rail([gang(0, w, 0), gang(1, w, 0)], 1.25, 0.042, safety, near ? 2 : 1, 1.44);
    const span = [gang(0.06, w, 0.69), gang(0.95, w, 0.69), gang(0.95, w, 1.27), gang(0.06, w, 1.27)];
    patch(span, white, [0, 0, side], quadUV([583, 587, 1963, 722], side > 0 ? 0 : 1, side > 0 ? 1 : 0));
    patch([gang(0, w, -0.16), gang(1, w, -0.16), gang(1, w, 0), gang(0, w, 0)], silver, [0, 0, side]);
  }
  if (near) {
    const moor = (from, to, droop, radius, col) => {
      let previous = from;
      const n = 8;
      for (let j = 1; j <= n; j++) {
        const t = j / n,
          p = [mix(from[0], to[0], t), mix(from[1], to[1], t) - 4 * droop * t * (1 - t), mix(from[2], to[2], t)];
        b.rod(previous, p, radius, col, 5);
        previous = p;
      }
    };
    for (const [at, landing, quayWidth] of [
      [0.06, 0.014, 11.1],
      [0.15, 0.21, 10.6],
      [0.38, 0.21, 10.6],
      [0.66, 0.69, 10.1],
      [0.84, 0.77, 10.1],
      [0.93, 0.85, 10.1],
      [0.996, 0.969, 9.6],
    ]) {
      b.cylinder(-quayWidth, 1.55, z(landing), 0.22, 0.33, edge, 8);
      b.cylinder(-quayWidth, 1.83, z(landing), 0.29, 0.16, dark, 8);
      moor([-upper(at)[2] * 0.85, lineY(at) - 0.15, z(at)], [-quayWidth, 1.86, z(landing)], 0.82, 0.044, cable);
    }
    const chain = rgb(0x6a5344);
    for (let i = 0; i < 22; i++) {
      const u = i / 21,
        cy = mix(lineY(1) - 0.12, -0.03, u),
        cz = z(1) + 0.05 - 1.77 * u;
      const p = (angle, outer) => {
        const a = Math.cos(angle) * (outer ? 0.09 : 0.049),
          up = Math.sin(angle) * (outer ? 0.163 : 0.111);
        return [(i % 2 ? 0.44 : 1) * a, cy + up, cz + 0.34 * up + (i % 2 ? 0.9 : 0.12) * a];
      };
      for (let j = 0; j < 10; j++) {
        const a = (j * Math.PI) / 5,
          beta = ((j + 1) * Math.PI) / 5;
        b.panel(p(a, true), p(beta, true), p(beta, false), p(a, false), chain);
      }
    }
    for (const t of [0.187, 0.295, 0.38, 0.665, 0.755, 0.862, 0.933]) {
      const w = upper(t)[2] * 0.66;
      for (const side of [-1, 1]) b.cylinder(side * w, lineY(t), z(t), 0.11, 0.25, dark, 6);
    }
    b.rod([0, lineY(0.837), z(0.837)], [0, 6.51, z(0.837)], 0.038, edge, 5);
    const mastZ = z(0.837);
    patch(
      [
        [0, 6.42, mastZ],
        [0.02, 6.12, mastZ - 0.94],
        [0.02, 5.99, mastZ - 0.92],
        [0, 5.7, mastZ],
      ],
      rgb(0x47587c),
      [0, 0, 1],
    );
  }
  const geo = b.geometry(),
    uv = new Float32Array(geo.attributes.position.count * 2);
  for (let i = 0; i < uv.length; i += 2) {
    uv[i] = plain[0];
    uv[i + 1] = plain[1];
  }
  for (const [index, p] of mapped) {
    uv[index * 2] = p[0];
    uv[index * 2 + 1] = p[1];
  }
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return geo;
}

export function addPier45Museum(scene, waterY = 0) {
  const ship = new T.LOD(),
    mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.07, alphaTest: 0.28 });
  if (typeof document !== 'undefined') {
    const texture = new T.TextureLoader().load(new URL('./museum-paint.webp', import.meta.url).href);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = roleAnisotropy('facade',4);
    mat.map = texture;
    mat.addEventListener('dispose', () => texture.dispose());
  }
  ship.name = 'USS Pampanito museum';
  ship.position.set((stern[0] + bow[0]) / 2, waterY, (stern[1] + bow[1]) / 2);
  ship.rotation.y = Math.atan2(bow[0] - stern[0], bow[1] - stern[1]);
  for (const [near, range] of [
    [true, 0],
    [false, 290],
  ]) {
    const mesh = new T.Mesh(museumGeometry(near), mat);
    mesh.name = ship.name + (near ? ' close' : ' distant');
    mesh.receiveShadow = near;
    ship.addLevel(mesh, range, 0.12);
  }
  ship.addLevel(new T.Group(), 2800, 0.1);
  scene.add(ship);
  return ship;
}
