// Buildings made of few flat walls, as plain numbers: windows, arches, columns and stone joints are drawn by the
// shader in fronts.js from metres along and up each wall. No three.js here, so it is tested in node.

import { palmReplaced } from './palm-shape.mjs';

/** What a wall shows. The numbers are read by fronts.js. */
export const LOOK = Object.freeze({ plain: 0, wing: 1, hall: 2, shaft: 3, colonnade: 4, frieze: 5, pier: 6, portal: 7, roof: 8, ledge: 9, side: 10, tower: 11, block: 12 });

export function createWalls() {
  const position = [], normal = [], wall = [], kind = [];
  /** One flat four-cornered face. w: per corner [along, up]; size: [length, height]. */
  function face(points, n, w, size, look, tint) {
    const [a, b, c] = points, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const out = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2] > 0;
    for (const i of out ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { position.push(...points[i]); normal.push(...n); wall.push(...w[i], ...size); kind.push(look, ...tint); }
  }
  /** An upright wall from a to b (x, z), outward normal n (x, z), between heights y0 and y1; up is counted from `foot`. */
  function upright(a, b, n, y0, y1, look, tint, foot = y0) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // along runs to the right for someone in front of the wall
    if ((b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] < 0) [a, b] = [b, a];
    face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [n[0], 0, n[1]], [[0, y0 - foot], [l, y0 - foot], [l, y1 - foot], [0, y1 - foot]], [l, y1 - foot], look, tint);
  }
  /** Walls round a closed ring of points, with a flat top and, when it hangs over something, an underside. */
  function ring(points, y0, y1, look, tint, { foot = y0, top = LOOK.roof, under = false, topTint = tint, skip = () => false } = {}) {
    const cx = points.reduce((s, p) => s + p[0], 0) / points.length, cz = points.reduce((s, p) => s + p[1], 0) / points.length;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
      if (n[0] * (a[0] - cx) + n[1] * (a[1] - cz) < 0) n = [-n[0], -n[1]];
      if (!skip(i)) upright(a, b, n, y0, y1, typeof look === 'function' ? look(i) : look, tint, foot);
    });
    for (const [y, n] of under ? [[y1, 1], [y0, -1]] : [[y1, 1]]) for (let i = 1; i + 1 < points.length; i += 2) {
      const q = [points[0], points[i], points[i + 1], points[Math.min(i + 2, points.length - 1)]].map((p) => [p[0], y, p[1]]);
      face(q, [0, n, 0], q.map((p) => [p[0], p[2]]), [1, 1], n > 0 ? top : LOOK.ledge, n > 0 ? topTint : tint);
    }
  }
  return { position, normal, wall, kind, face, upright, ring, get triangles() { return position.length / 9; } };
}

/** A building's own axes: point(u, d) -> [x, z]; box(u0, u1, d0, d1) -> ring. */
export function frame(origin, along, out) {
  const point = (u, d) => [origin[0] + along[0] * u + out[0] * d, origin[1] + along[1] * u + out[1] * d];
  return { point, box: (u0, u1, d0, d1) => [point(u0, d0), point(u1, d0), point(u1, d1), point(u0, d1)], round: (u, d, r, n) => Array.from({ length: n }, (_, i) => point(u + r * Math.cos((i + .5) / n * 2 * Math.PI), d + r * Math.sin((i + .5) / n * 2 * Math.PI))) };
}

/**
 * The Ferry Building. Plan from the survey's footprint; heights and openings measured on "San Francisco Ferry Building
 * during sunset 2016" (Dllu, CC BY-SA 4.0), with the tower's 75 m as the measure.
 * The survey puts the tower 15 m farther back; its width and its height in that photo both put it here, behind the hall.
 */
export function ferryBuilding(k, { ground = 3 } = {}) {
  const along = [.5918, .8061], out = [-.8061, .5918], at = frame([0, 0], along, out), G = ground, L = LOOK;
  const stone = [.545, .545, .525], light = [.60, .60, .58], roof = [.25, .26, .27];
  const ledge = (points, y0, y1) => k.ring(points, y0, y1, L.ledge, light, { under: true });
  const [NW, SE, HALL0, HALL1, BACK] = [-91.2, 111.4, -12.4, 32.7, -47.6];
  // the two long wings
  k.ring(at.box(NW, SE, 1, BACK), G - 2, G + 13.6, L.wing, stone, { foot: G, topTint: roof });
  ledge(at.box(NW - .7, SE + .7, 1.7, BACK - .7), G + 13.6, G + 14.5);
  k.ring(at.box(NW + .6, SE - .6, .4, BACK + .6), G + 14.5, G + 15.2, L.plain, stone, { topTint: roof });
  for (const [a, b] of [[NW + 12, HALL0 - 9], [HALL1 + 9, SE - 12]]) k.ring(at.box(a, b, -14, -24), G + 15.2, G + 18, L.side, [.3, .32, .33], { topTint: roof });
  // the hall in the middle, in front of them
  k.ring(at.box(HALL0, HALL1, 10, -10), G - 2, G + 12.3, (i) => (i === 0 ? L.hall : L.wing), stone, { foot: G });
  ledge(at.box(HALL0 - .5, HALL1 + .5, 10.5, -10), G + 12.3, G + 12.9);
  k.ring(at.box(HALL0, HALL1, 10, -10), G + 12.9, G + 13.9, L.plain, stone);
  ledge(at.box(HALL0 - 1, HALL1 + 1, 11, -10), G + 13.9, G + 14.7);
  k.ring(at.box(HALL0 + .3, HALL1 - .3, 9.7, -10), G + 14.7, G + 17, L.plain, stone, { topTint: roof });
  // the tower
  const U = 10.1, D = -7, square = (h) => at.box(U - h, U + h, D + h, D - h);
  k.ring(square(6.1), G + 12, G + 46.7, L.shaft, stone, { foot: G });
  k.ring(square(6.25), G + 46.7, G + 48.5, L.frieze, stone);
  ledge(square(6.8), G + 48.5, G + 49.2); ledge(square(7.2), G + 49.2, G + 50);
  k.ring(square(5.9), G + 50, G + 57, L.colonnade, stone);
  ledge(square(6.5), G + 57, G + 57.7); ledge(square(6.9), G + 57.7, G + 58.4);
  k.ring(square(5.5), G + 58.4, G + 59.4, L.plain, light); k.ring(square(4.7), G + 59.4, G + 60.4, L.plain, light);
  k.ring(square(3.7), G + 60.4, G + 66, L.colonnade, stone);
  ledge(square(4.3), G + 66, G + 66.8);
  k.ring(at.round(U, D, 2.9, 12), G + 66.8, G + 67.5, L.plain, light);
  k.ring(at.round(U, D, 2.2, 12), G + 67.5, G + 70.4, L.colonnade, stone);
  ledge(at.round(U, D, 2.75, 12), G + 70.4, G + 71);
  k.ring(at.round(U, D, 1.45, 10), G + 71, G + 73.3, L.colonnade, stone);
  for (const [r0, r1, y0, y1] of [[1.85, 1.35, 73.3, 74.3], [1.35, .1, 74.3, 75.4]]) for (let i = 0; i < 10; i++) {
    const [a, b] = [at.round(U, D, r0, 10), at.round(U, D, r1, 10)], j = (i + 1) % 10, c = at.point(U, D), m = [(a[i][0] + a[j][0]) / 2 - c[0], (a[i][1] + a[j][1]) / 2 - c[1]], l = Math.hypot(...m) * 1.35;
    k.face([[a[i][0], G + y0, a[i][1]], [a[j][0], G + y0, a[j][1]], [b[j][0], G + y1, b[j][1]], [b[i][0], G + y1, b[i][1]]], [m[0] / l, .67, m[1] / l], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1], L.ledge, stone);
  }
  k.ring(at.box(U - .08, U + .08, D + .08, D - .08), G + 75, G + 84, L.plain, [.7, .7, .7]);
  // flags along the front
  const cloth = [[.62, .20, .10], [.70, .55, .08], [.06, .16, .50], [.66, .66, .66]];
  [-80, -58, -36, -6, 26, 56, 78, 100].forEach((u, i) => {
    const d = u > HALL0 && u < HALL1 ? 9 : -.6, a = at.point(u + .1, d), b = at.point(u + 2.1, d - .5);
    k.ring(at.box(u - .05, u + .05, d + .05, d - .05), G + 14.5, G + 25, L.plain, [.72, .72, .72]);
    for (const n of [1, -1]) k.face([[a[0], G + 23.5, a[1]], [b[0], G + 23.2, b[1]], [b[0], G + 24.5, b[1]], [a[0], G + 24.8, a[1]]], [out[0] * n, 0, out[1] * n], [[0, 0], [2, 0], [2, 1.3], [0, 1.3]], [2, 1.3], L.ledge, cloth[i % 4]);
  });
  return at;
}

/**
 * What the new buildings stand in for. The packed street leaves out every shape that lies wholly inside one of these
 * areas: { u: [from, to], d: [from, to] } in the building's own axes, y: [from, to] in metres.
 */
export const REPLACED = Object.freeze([{ name: 'Ferry Building', along: [.5918, .8061], out: [-.8061, .5918], u: [-94.5, 115], d: [-52, 14], y: [-6, 120] }]);
/** Is this point of the packed street replaced? kind: its class of shapes. */
export const replaced = (x, y, z, kind) => (/^(leaf|solid)/.test(kind) && palmReplaced(x, y, z, kind)) || REPLACED.some(({ along, out, u, d, y: h }) => {
  const a = x * along[0] + z * along[1], b = x * out[0] + z * out[1];
  return a > u[0] && a < u[1] && b > d[0] && b < d[1] && y > h[0] && y < h[1];
});

/** Facades over the blank walls of the packed street. walls: blank-walls.json rows [x0, z0, x1, z1, foot, top at 0, top at 1, r, g, b, metre of the race, metres from it]. */
export function cityWalls(k, walls, ground, { out = .05 } = {}) {
  for (const [x0, z0, x1, z1, y0, ya, yb, r, g, b, s] of walls) {
    const y1 = Math.min(ya, yb);
    const l = Math.hypot(x1 - x0, z1 - z0), n = [-(z1 - z0) / l, (x1 - x0) / l], field = ground((x0 + x1) / 2 + n[0] * 2, (z0 + z1) / 2 + n[1] * 2);
    const foot = Number.isFinite(field) && field > y0 && field < y1 - 4 ? field : y0, high = y1 - foot;
    const look = high > 27 ? LOOK.tower : high < 18 && l > 32 && s < 2000 ? LOOK.side : LOOK.block, m = (r + g + b) / 3;
    // the pack's colors are shades of one gray: pull each building toward a stone, brick or concrete tone of its own
    const pick = Math.abs(Math.sin(r * 12.9 + g * 78.2 + b * 37.7 + Math.round(y1) * 4.1) * 43758.5) % 1, tone = [[.50, .47, .41], [.42, .41, .39], [.33, .23, .17], [.55, .53, .49], [.30, .29, .28], [.46, .38, .29]][Math.floor(pick * 6)], bright = m / 140;
    const tint = [r, g, b].map((v, i) => Math.min(1, v / 255 * .45 + tone[i] * .55 * bright));
    const at = [[x0, z0], [x1, z1]].map((p) => [p[0] + n[0] * out, p[1] + n[1] * out]);
    const right = (x1 - x0) * n[1] - (z1 - z0) * n[0] > 0, u = right ? [0, l] : [l, 0]; // metres along run to the right for someone in front
    k.face([[at[0][0], y0, at[0][1]], [at[1][0], y0, at[1][1]], [at[1][0], yb, at[1][1]], [at[0][0], ya, at[0][1]]], [n[0], 0, n[1]], [[u[0], y0 - foot], [u[1], y0 - foot], [u[1], yb - foot], [u[0], ya - foot]], [l, high], look, tint);
  }
}
