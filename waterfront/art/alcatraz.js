// Alcatraz Island for the far-land mesh: the island's outline, its cliffs and terraces, and the
// buildings that make its skyline from the city shore (cellhouse, lighthouse, water tower, the
// dock barracks, the two industries buildings, the power house chimney and the roofless ruins).
//
// Everything is authored in an island frame: u runs along the island toward the north-west tip
// (bearing 300 degrees), v runs across it toward the dock (north-east). Heights are metres above
// the water plane. The geometry joins the landforms' single draw call (position, normal, albedo),
// so haze, fog, Earth curvature and distance compression treat it like every other shore.
// About 12,000 triangles. No image files: the landform shader adds the scanned rock and scrub.
import { toLocal } from '../../src/geo/project.ts';
import { fbm2 } from './noise.js';
import { hexToLinear } from './tonemap.js';

const C = toLocal(37.8268, -122.4229);
const B = 300 * Math.PI / 180;
const AX = Math.sin(B), AZ = -Math.cos(B);   // u axis in world x, z
const PX = -AZ, PZ = AX;                      // v axis in world x, z
const toIsland = (x, z) => { const dx = x - C.x, dz = z - C.z; return [dx * AX + dz * AZ, dx * PX + dz * PZ]; };
const toWorld = (u, v) => [C.x + AX * u + PX * v, C.z + AZ * u + PZ * v];

// Shoreline, clockwise from the south-east tip: blunt parade-ground end, the straight dock on
// the north-east side, the narrow north-west tip, then the bulging south-west cliffs.
const SHORE_POINTS = [
  [-258, -8], [-250, 30], [-226, 62], [-186, 82], [-140, 88], [-104, 99], [-60, 103], [-10, 102], [38, 100],
  [62, 88], [104, 84], [150, 76], [196, 62], [232, 44], [256, 24], [266, 4], [258, -18], [232, -40],
  [192, -56], [150, -66], [108, -80], [66, -90], [24, -96], [-18, -92], [-58, -82], [-96, -86],
  [-140, -90], [-184, -84], [-222, -64], [-248, -38],
];
function chaikin(points) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    out.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]);
  }
  return out;
}
const SHORE = chaikin(chaikin(SHORE_POINTS));

/** Distance to the shoreline in metres, positive on land. */
function shoreDistance(u, v) {
  let best = Infinity, inside = false;
  for (let i = 0, j = SHORE.length - 1; i < SHORE.length; j = i++) {
    const a = SHORE[j], b = SHORE[i];
    if ((a[1] > v) !== (b[1] > v) && u < a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1])) inside = !inside;
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const t = Math.min(1, Math.max(0, ((u - a[0]) * ex + (v - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    const d = Math.hypot(u - a[0] - ex * t, v - a[1] - ey * t);
    if (d < best) best = d;
  }
  return inside ? best : -best;
}

function table(points, t) {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (t > points[i][0]) continue;
    const a = points[i - 1], b = points[i], k = (t - a[0]) / (b[0] - a[0]);
    return a[1] + (b[1] - a[1]) * (k * k * (3 - 2 * k));
  }
  return points[points.length - 1][1];
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Terraces along the island: parade ground (19 m), the 41 m summit plateau under the cellhouse,
// the industries shelf at the north-west tip.
const ALONG = [[-262, 3], [-242, 13], [-212, 19], [-132, 20], [-110, 33], [-90, 41], [146, 41], [160, 33], [180, 26], [208, 14], [240, 11], [266, 6]];
// Across it: steep south-west cliffs with the west road shelf, then terraces down to the dock.
const ACROSS = [[-104, 0], [-90, 14], [-76, 23], [-62, 27], [-50, 38], [-40, 41], [36, 41], [47, 31], [57, 21], [70, 10], [82, 4.6], [112, 4]];

function terrain(u, v) {
  const [x, z] = toWorld(u, v);
  const d = shoreDistance(u, v) + 5 * fbm2(x / 34, z / 34, 3, 61);
  if (d <= 0) return Math.max(-6, d * .8 - 1.2);
  const top = Math.min(table(ALONG, u), table(ACROSS, v));
  const dock = v > 52 && u > -118 && u < 72;
  const cliff = dock ? 4.2 : Math.max(4, 10 + 9 * fbm2(x / 70, z / 70, 2, 17));
  const wall = cliff * (1 - Math.exp(-d / 3)) + .78 * d;
  let h = Math.min(top, wall);
  const flat = smooth(1.5, 0, top - h);        // built terraces stay level
  h += (1 - flat * .85) * (2.4 * fbm2(x / 19, z / 19, 3, 5) + 1.6 * fbm2(x / 7, z / 7, 2, 9));
  return Math.max(.4, h);
}

/** Height of the island at local (x, z), metres above the water plane. Buildings are not included. */
export function alcatrazHeight(x, z) {
  const [u, v] = toIsland(x, z);
  if (Math.abs(u) > 300 || Math.abs(v) > 140) return -6;
  return terrain(u, v);
}

const P = Object.fromEntries(Object.entries({
  rock: '#8b7f68', rockDark: '#675f51', rockPale: '#a59a82', guano: '#c9c5b6', wet: '#3d3a33',
  scrub: '#6b6b45', scrubGreen: '#4e5c3a', dry: '#8c8158', tree: '#2f3d2b', treeLit: '#42543a',
  concrete: '#9a958a', rubble: '#857f73', dock: '#8d897f',
  cell: '#b9b1a0', cellRoof: '#8a857b', pale: '#c9c3b4', wall: '#aaa292', ruin: '#9c9483', shop: '#b0a898',
  window: '#33363a', hollow: '#4a463f', rust: '#8e6a50', tank: '#bfb19a', stack: '#5f5851', lantern: '#22272b',
}).map(([k, v]) => [k, hexToLinear(v)]));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function groundAlbedo(u, v, h, ny) {
  const [x, z] = toWorld(u, v);
  const slope = 1 - ny;
  const n1 = fbm2(x / 46, z / 46, 3, 23), n2 = fbm2(x / 15, z / 15, 2, 31);
  // Greywacke cliffs: buff rock with darker beds and pale streaks below the bird ledges.
  let rock = mix(P.rock, P.rockDark, smooth(-.15, .3, n1 + .5 * Math.sin(h * .55 + n2 * 4)));
  rock = mix(rock, P.rockPale, smooth(.1, .4, n2) * .6);
  rock = mix(rock, P.guano, smooth(.05, .35, fbm2(x / 9, h / 3, 2, 47)) * smooth(110, 190, Math.abs(u)) * .7);
  // Level ground: ice plant and dry grass, dark cypress and eucalyptus on the sheltered slopes.
  let veg = mix(P.scrub, P.scrubGreen, smooth(-.2, .25, n1));
  veg = mix(veg, P.dry, smooth(.05, .4, n2) * .55);
  const grove = (u < -92 && u > -140) || (v < -44 && u > -80 && u < 110) || (v > 42 && v < 64 && u > -70 && u < 140);
  veg = mix(veg, P.tree, (grove ? .8 : .25) * smooth(-.05, .2, fbm2(x / 28, z / 28, 2, 71)));
  let c = mix(veg, rock, smooth(.14, .34, slope));
  const level = smooth(.1, .03, slope);
  if (u > -240 && u < -128 && Math.abs(v) < 66) c = mix(c, mix(P.concrete, P.rubble, smooth(-.1, .3, n2)), level * .9);
  if (h > 39.4) c = mix(c, P.concrete, level * .85);
  if (v > 60 && h < 7 && u > -120 && u < 74) c = mix(c, P.dock, level);
  if (u > 150 && h < 18) c = mix(c, P.concrete, level * .7);
  return mix(P.wet, c, smooth(.6, 2.6, h));
}

function writer(out) {
  const vert = (x, y, z, n, c, shade = 1) => {
    out.positions.push(x, y, z); out.normals.push(n[0], n[1], n[2]); out.albedo.push(c[0], c[1], c[2]); out.shade?.push(shade);
    return out.positions.length / 3 - 1;
  };
  // One quad from four island-frame points [u, y, v], facing island-frame normal [nu, ny, nv].
  // `foot` darkens the first two points: walls meet the ground in shade.
  const quad = (a, b, c, d, n, colour, foot = 1) => {
    const nw = [AX * n[0] + PX * n[2], n[1], AZ * n[0] + PZ * n[2]];
    const ids = [a, b, c, d].map(([u, y, v], k) => { const [x, z] = toWorld(u, v); return vert(x, y, z, nw, colour, k < 2 ? foot : 1); });
    out.index.push(ids[0], ids[2], ids[1]);
    if (c[0] !== d[0] || c[1] !== d[1] || c[2] !== d[2]) out.index.push(ids[0], ids[3], ids[2]);   // a cone's tip is one point
  };
  return { vert, quad };
}

/**
 * A building: centre (u, v), length along `turn` degrees from the island axis, depth, height above
 * `base`. `windows` puts dark openings on the two long sides; `open` leaves a roofless shell.
 */
function block(w, { u, v, len, depth, h, base, turn = 0, wall, roof, windows, open = false }) {
  const t = turn * Math.PI / 180, cu = Math.cos(t), su = Math.sin(t);
  const at = (a, b, y) => [u + a * cu - b * su, y, v + a * su + b * cu];
  const dir = (a, b) => [a * cu - b * su, 0, a * su + b * cu];
  const hl = len / 2, hd = depth / 2, y0 = base - 1.5, y1 = base + h;
  const sides = [
    { n: dir(0, -1), p: (s, y, off = 0) => at(s, -hd - off, y), run: len },
    { n: dir(0, 1), p: (s, y, off = 0) => at(-s, hd + off, y), run: len },
    { n: dir(1, 0), p: (s, y, off = 0) => at(hl + off, s, y), run: depth },
    { n: dir(-1, 0), p: (s, y, off = 0) => at(-hl - off, -s, y), run: depth },
  ];
  for (const side of sides) {
    const r = side.run / 2;
    w.quad(side.p(-r, y0), side.p(r, y0), side.p(r, y1), side.p(-r, y1), side.n, wall, .72);
    if (!windows) continue;
    const cols = Math.max(1, Math.round(side.run / windows.pitch));
    const pitch = side.run / cols;
    for (let row = 0; row < windows.rows; row++) for (let col = 0; col < cols; col++) {
      const s = -r + (col + .5) * pitch, y = base + windows.sill + row * windows.storey;
      const ww = windows.w / 2;
      w.quad(side.p(s - ww, y, .22), side.p(s + ww, y, .22), side.p(s + ww, y + windows.h, .22), side.p(s - ww, y + windows.h, .22), side.n, windows.colour ?? P.window);
    }
  }
  const top = open ? y1 - Math.min(2.5, h * .45) : y1;
  w.quad(at(-hl, -hd, top), at(hl, -hd, top), at(hl, hd, top), at(-hl, hd, top), [0, 1, 0], open ? P.hollow : roof ?? wall);
}

/** A round or polygonal shaft between two heights; r1 = 0 makes a cone. */
function shaft(w, u, v, r0, r1, y0, y1, sides, colour, cap = true) {
  const ring = (r, y, k) => { const a = k / sides * Math.PI * 2; return [u + r * Math.cos(a), y, v + r * Math.sin(a)]; };
  const lean = (r0 - r1) / Math.max(.01, y1 - y0);
  for (let k = 0; k < sides; k++) {
    const a = (k + .5) / sides * Math.PI * 2, len = Math.hypot(1, lean);
    w.quad(ring(r0, y0, k), ring(r0, y0, k + 1), ring(r1, y1, k + 1), ring(r1, y1, k), [Math.cos(a) / len, lean / len, Math.sin(a) / len], colour);
  }
  if (cap && r1 > .05) for (let k = 1; k < sides - 1; k += 2)
    w.quad(ring(r1, y1, 0), ring(r1, y1, k), ring(r1, y1, k + 1), ring(r1, y1, Math.min(sides - 1, k + 2)), [0, 1, 0], colour);
}

function buildings(w) {
  const g = (u, v) => terrain(u, v);
  // Cellhouse: 150 m of pale concrete with tall barred windows, roof monitors and the lower
  // kitchen wing at the north-west end. The recreation yard walls stand beyond it.
  block(w, { u: 10, v: 0, len: 150, depth: 46, h: 13.5, base: 41, wall: P.cell, roof: P.cellRoof,
    windows: { pitch: 6.4, rows: 1, sill: 3.2, storey: 0, w: 2.3, h: 7.6 } });
  for (const v of [-13, 0, 13]) block(w, { u: 8, v, len: 124, depth: 5.5, h: 2.3, base: 54.5, wall: P.pale, roof: P.cellRoof });
  block(w, { u: 99, v: 2, len: 30, depth: 34, h: 9.5, base: 41, wall: P.cell, roof: P.cellRoof, windows: { pitch: 5, rows: 1, sill: 2.5, storey: 0, w: 1.8, h: 4.5 } });
  block(w, { u: 126, v: -16, len: 34, depth: 52, h: 6.2, base: 40, wall: P.wall, open: true });
  // Lighthouse and the roofless warden's house beside it.
  const lh = g(-86, -4);
  block(w, { u: -86, v: -4, len: 9, depth: 9, h: 5, base: lh, wall: P.pale, roof: P.cellRoof });
  shaft(w, -86, -4, 2.7, 1.75, lh + 5, lh + 22.5, 8, P.pale, false);
  shaft(w, -86, -4, 2.7, 2.7, lh + 22.5, lh + 23.2, 8, P.lantern);
  shaft(w, -86, -4, 1.7, 1.7, lh + 23.2, lh + 25.6, 8, P.lantern, false);
  shaft(w, -86, -4, 2.1, 0, lh + 25.6, lh + 27.4, 8, P.lantern, false);
  block(w, { u: -101, v: -20, len: 17, depth: 13, h: 9.5, base: g(-101, -20), wall: P.ruin, open: true,
    windows: { pitch: 4.2, rows: 2, sill: 1.4, storey: 4.2, w: 1.5, h: 2.5, colour: P.hollow } });
  // Water tower: six battered legs, ring girders, riser, tank with a conical roof.
  const wu = 152, wv = 40, wb = g(wu, wv);
  for (let k = 0; k < 6; k++) {
    const a = (k + .5) / 6 * Math.PI * 2;
    const foot = [wu + 6.2 * Math.cos(a), wv + 6.2 * Math.sin(a)], head = [wu + 4.4 * Math.cos(a), wv + 4.4 * Math.sin(a)];
    const side = [-Math.sin(a) * .42, Math.cos(a) * .42], out = [Math.cos(a) * .42, Math.sin(a) * .42];
    const y0 = wb - 1, y1 = wb + 19.5;
    const corner = (p, s, o, y) => [p[0] + side[0] * s + out[0] * o, y, p[1] + side[1] * s + out[1] * o];
    w.quad(corner(foot, -1, 1, y0), corner(foot, 1, 1, y0), corner(head, 1, 1, y1), corner(head, -1, 1, y1), [Math.cos(a), 0, Math.sin(a)], P.rust);
    w.quad(corner(foot, 1, -1, y0), corner(foot, -1, -1, y0), corner(head, -1, -1, y1), corner(head, 1, -1, y1), [-Math.cos(a), 0, -Math.sin(a)], P.rust);
    w.quad(corner(foot, 1, 1, y0), corner(foot, 1, -1, y0), corner(head, 1, -1, y1), corner(head, 1, 1, y1), [-Math.sin(a), 0, Math.cos(a)], P.rust);
    w.quad(corner(foot, -1, -1, y0), corner(foot, -1, 1, y0), corner(head, -1, 1, y1), corner(head, -1, -1, y1), [Math.sin(a), 0, -Math.cos(a)], P.rust);
  }
  for (const [y, r] of [[6.5, 5.8], [13, 5.2]]) shaft(w, wu, wv, r, r - .06, wb + y, wb + y + .55, 12, P.rust, false);
  shaft(w, wu, wv, .8, .8, wb, wb + 17, 6, P.rust, false);
  shaft(w, wu, wv, 1.4, 4.9, wb + 16.4, wb + 19.6, 14, P.tank, false);
  shaft(w, wu, wv, 4.9, 4.9, wb + 19.6, wb + 26.4, 14, P.tank, false);
  shaft(w, wu, wv, 5.1, 0, wb + 26.4, wb + 28.6, 14, P.rust, false);
  // North-west shelf: the two industries buildings.
  block(w, { u: 236, v: 3, len: 56, depth: 17, h: 11.5, base: g(236, 3), turn: -4, wall: P.ruin, roof: P.cellRoof,
    windows: { pitch: 5.6, rows: 3, sill: 1.6, storey: 3.5, w: 2.4, h: 1.8, colour: P.hollow } });
  block(w, { u: 206, v: 36, len: 78, depth: 16, h: 9, base: g(206, 36), turn: -9, wall: P.shop, roof: P.cellRoof,
    windows: { pitch: 4.4, rows: 2, sill: 1.6, storey: 4, w: 2.8, h: 2.5 } });
  // North shore: power house with its tall stack, the quartermaster warehouse.
  block(w, { u: 118, v: 64, len: 28, depth: 17, h: 11, base: g(118, 64), wall: P.wall, roof: P.cellRoof, windows: { pitch: 5, rows: 2, sill: 2, storey: 4.5, w: 2, h: 2.6 } });
  shaft(w, 131, 70, 1.9, 1.25, g(131, 70) - 1, g(131, 70) + 33, 10, P.stack);
  block(w, { u: 84, v: 61, len: 30, depth: 15, h: 12, base: g(84, 61), wall: P.shop, roof: P.cellRoof, windows: { pitch: 5, rows: 3, sill: 1.6, storey: 3.6, w: 1.6, h: 2 } });
  // Dock: the long barracks block, the roofless officers' club, the chapel above the sally port,
  // and the dock guard tower.
  block(w, { u: -22, v: 73, len: 88, depth: 15, h: 15.5, base: 4.6, wall: P.cell, roof: P.cellRoof,
    windows: { pitch: 4.2, rows: 3, sill: 5, storey: 3.4, w: 1.5, h: 2.1 } });
  block(w, { u: 38, v: 74, len: 30, depth: 17, h: 9.5, base: g(38, 74), wall: P.ruin, open: true,
    windows: { pitch: 5, rows: 1, sill: 2.4, storey: 0, w: 2.2, h: 4.2, colour: P.hollow } });
  block(w, { u: -48, v: 49, len: 20, depth: 11, h: 10.5, base: g(-48, 49), wall: P.pale, roof: P.cellRoof, windows: { pitch: 4, rows: 2, sill: 1.5, storey: 4, w: 1.3, h: 2.4 } });
  const tb = 4.6;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) shaft(w, -84 + a * 1.6, 92 + b * 1.6, .32, .32, tb, tb + 9.5, 4, P.stack, false);
  block(w, { u: -84, v: 92, len: 4.4, depth: 4.4, h: 3, base: tb + 11, wall: P.pale, roof: P.stack, windows: { pitch: 4.4, rows: 1, sill: 1, storey: 0, w: 3.4, h: 1.3 } });
  // Cypress and eucalyptus crowns: they break the skyline between the lighthouse and the parade ground.
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const zones = [[-140, -96, -48, 52, 16], [-70, 100, -72, -47, 16], [-70, 130, 43, 60, 14], [-236, -150, 60, 74, 6], [150, 200, -44, 8, 6]];
  for (const [u0, u1, v0, v1, count] of zones) for (let k = 0; k < count; k++) {
    const u = u0 + (u1 - u0) * rnd(), v = v0 + (v1 - v0) * rnd(), r = 4 + 4.5 * rnd(), top = 7 + 8 * rnd();
    if (shoreDistance(u, v) < 8) continue;
    const y = g(u, v), tone = mix(P.tree, P.treeLit, rnd());
    shaft(w, u, v, r * .7, r, y - 1, y + top * .45, 7, tone, false);
    shaft(w, u, v, r, r * .55, y + top * .45, y + top * .85, 7, tone, false);
    shaft(w, u, v, r * .55, 0, y + top * .85, y + top, 7, mix(tone, P.treeLit, .5), false);
  }
}

/** Append the island and its buildings to the landforms' shared arrays. */
export function pushAlcatraz(out, step = 4) {
  const u0 = -288, v0 = -128, nu = Math.round(576 / step) + 1, nv = Math.round(264 / step) + 1;
  const H = new Float32Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) H[j * nu + i] = terrain(u0 + i * step, v0 + j * step);
  const at = (i, j) => H[Math.min(nv - 1, Math.max(0, j)) * nu + Math.min(nu - 1, Math.max(0, i))];
  const id = new Int32Array(nu * nv).fill(-1);
  const w = writer(out);
  const use = (i, j) => {
    const k = j * nu + i;
    if (id[k] >= 0) return id[k];
    const u = u0 + i * step, v = v0 + j * step, h = at(i, j);
    const gu = (at(i + 1, j) - at(i - 1, j)) / (2 * step), gv = (at(i, j + 1) - at(i, j - 1)) / (2 * step);
    const len = Math.hypot(gu, 1, gv);
    const [x, z] = toWorld(u, v);
    const n = [(-gu * AX - gv * PX) / len, 1 / len, (-gu * AZ - gv * PZ) / len];
    const hollow = ((at(i + 2, j) + at(i - 2, j) + at(i, j + 2) + at(i, j - 2)) / 4 - h) / (2 * step);
    return (id[k] = w.vert(x, h, z, n, groundAlbedo(u, v, h, 1 / len), Math.min(1.1, Math.max(.66, 1 - hollow * .45))));
  };
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
    if (Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) < -1.5) continue;
    const a = use(i, j), b = use(i + 1, j), c = use(i, j + 1), d = use(i + 1, j + 1);
    out.index.push(a, c, b, b, c, d);
  }
  buildings(w);
}
