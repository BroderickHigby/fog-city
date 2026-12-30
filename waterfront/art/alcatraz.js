// Alcatraz Island for the far-land mesh: the island's outline, its cliffs and terraces, and the
// buildings that make its skyline from the city shore (cellhouse, lighthouse, water tower, the
// dock barracks, the two industries buildings, the power house chimney and the roofless ruins).
//
// Everything is authored in an island frame: u runs along the island toward the north-west tip
// (bearing 300 degrees), v runs across it toward the dock (north-east). Heights are metres above
// the water plane. The geometry joins the landforms' single draw call (position, normal, albedo),
// so haze, fog, Earth curvature and distance compression treat it like every other shore.
// About 36,000 triangles. No image files: the landform shader adds the scanned rock and scrub to
// the ground and the foliage. Each vertex packs a surface kind into its shade (shade + 2 * kind:
// 0 ground, 1 built, 2 foliage, 3 lamp), so walls stay smooth painted concrete and the light glows at night.
import { toLocal } from '../../src/geo/project.ts';
import { fbm2 } from './noise.js';
import { hexToLinear } from './tonemap.js';

const C = toLocal(37.8268, -122.4229);
/** Island centre (local x, z): the landform shader lifts the island's night shade around it. */
export const ALCATRAZ_CENTRE = [C.x, C.z];
const B = 300 * Math.PI / 180;
const AX = Math.sin(B), AZ = -Math.cos(B);   // u axis in world x, z
const PX = -AZ, PZ = AX;                      // v axis in world x, z
const toIsland = (x, z) => { const dx = x - C.x, dz = z - C.z; return [dx * AX + dz * AZ, dx * PX + dz * PZ]; };
const toWorld = (u, v) => [C.x + AX * u + PX * v, C.z + AZ * u + PZ * v];
/** The island frame for detail layers (waterfront/alcatraz-close): world x, z from u, v and back. */
export const ALCATRAZ_FRAME = Object.freeze({ toWorld, toIsland, axis: [AX, AZ], across: [PX, PZ] });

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

// Its sides: from, along, and the length by itself.
const SIDES = Float64Array.from(SHORE.flatMap((b, i) => {
  const a = SHORE.at(i - 1), ex = b[0] - a[0], ey = b[1] - a[1];
  return [a[0], a[1], b[1], ex, ey, ex * ex + ey * ey || 1];
}));

/** Distance to the shoreline in metres, positive on land. */
function shoreDistance(u, v) {
  let best = Infinity, near = Infinity, inside = false;
  for (let i = 0; i < SIDES.length; i += 6) {
    const au = SIDES[i], av = SIDES[i + 1], ex = SIDES[i + 3], ey = SIDES[i + 4];
    if ((av > v) !== (SIDES[i + 2] > v) && u < au + ex * (v - av) / ey) inside = !inside;
    const t = Math.min(1, Math.max(0, ((u - au) * ex + (v - av) * ey) / SIDES[i + 5]));
    const du = u - au - ex * t, dv = v - av - ey * t, away = du * du + dv * dv;
    if (away > near) continue; // (farther than the nearest side so far: no root needed)
    const d = Math.hypot(du, dv);
    if (d < best) { best = d; near = away * 1.000001; }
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
const ALONG = [[-264, 6], [-254, 17], [-236, 19.5], [-132, 20], [-110, 33], [-90, 41], [146, 41], [160, 33], [180, 26], [208, 14], [240, 11], [266, 6]];
// Across it: steep south-west cliffs with the west road shelf, then terraces down to the dock.
const ACROSS = [[-104, 2], [-96, 21], [-82, 26], [-64, 29], [-52, 39], [-44, 41], [36, 41], [47, 31], [57, 21], [70, 10], [82, 4.6], [112, 4]];

// How sheer the shore is: the south-west and south-east faces and the north-west tip drop as
// near-vertical greywacke cliffs (Commons: Alcatraz Island from Pier 39); the dock side steps
// down in terraces and retaining walls to the quay.
function cliffAt(u, v, x, z) {
  const steepSide = smooth(10, -30, v) + smooth(-170, -215, u) * .9 + smooth(200, 240, u) * .7;
  const s = Math.min(1, steepSide);
  const n = fbm2(x / 45, z / 45, 2, 17);
  return { height: 5 + s * Math.max(3, 11 + 14 * n), slope: .75 + s * (.7 + .6 * fbm2(x / 30, z / 30, 2, 29)) };
}

function terrain(u, v) {
  const [x, z] = toWorld(u, v);
  const d = shoreDistance(u, v) + 4 * fbm2(x / 34, z / 34, 3, 61);
  if (d <= 0) return Math.max(-6, d * 1.4 - 1.2);
  const top = Math.min(table(ALONG, u), table(ACROSS, v));
  const dock = v > 52 && u > -118 && u < 72;
  const c = cliffAt(u, v, x, z);
  const cliff = dock ? 4.2 : c.height;
  // A sheer face (rising over the first 2 m), then a steep rock slope, broken into ledges.
  let wall = cliff * (1 - Math.exp(-d / 1.6)) + (dock ? .78 : c.slope) * d;
  // Ledges: the slope above the sea cliff steps up in benches where the scrub takes hold.
  if (!dock) wall += 2.6 * Math.sin(wall * .38 + fbm2(x / 23, z / 23, 2, 3) * 4);
  let h = Math.min(top, wall);
  const flat = smooth(1.5, 0, top - h);        // built terraces stay level
  h += (1 - flat * .9) * (2.0 * fbm2(x / 19, z / 19, 3, 5) + 1.4 * fbm2(x / 7, z / 7, 2, 9));
  return Math.max(.4, h);
}

/** Height of the island at local (x, z), metres above the water plane. Buildings are not included. */
/** Island-frame ground height and shore distance (metres; distance positive on land). */
export const alcatrazGround = (u, v) => terrain(u, v);
export const alcatrazShore = (u, v) => shoreDistance(u, v);
export const ALCATRAZ_SHORE = SHORE;

export function alcatrazHeight(x, z) {
  const [u, v] = toIsland(x, z);
  if (Math.abs(u) > 300 || Math.abs(v) > 140) return -6;
  return terrain(u, v);
}

const P = Object.fromEntries(Object.entries({
  rock: '#8b7f68', rockDark: '#5e5246', rockPale: '#a59a82', guano: '#dcd8ca', ochre: '#9a7d58', rust: '#86603f', slate: '#7d7a73', parade: '#bdb7a8', wet: '#3d3a33',
  scrub: '#6b6b45', scrubGreen: '#4e5c3a', dry: '#8c8158', tree: '#2f3d2b', treeLit: '#42543a',
  concrete: '#9a958a', rubble: '#857f73', dock: '#8d897f',
  cell: '#cdbf9f', cellTrim: '#ddd2b8', cellRoof: '#8a857b', pale: '#d6cfbd', wall: '#b3a993', ruin: '#9c9483', shop: '#bfb6a3',
  window: '#2c2f33', bar: '#6c665b', hollow: '#4a463f', rust: '#8e6a50', tank: '#c8cbc8', stack: '#7a6457', lantern: '#22272b',
  hull: '#e9e8e3', navy: '#1f3550', deck: '#9a9893', warm: '#ffc77a', warmDim: '#5c4a33', warmWin: '#5a4630', tower: '#a39f95', towerDark: '#6f6c66', glass: '#f3e2a8', rail: '#3a3c3d',
  steel: '#9b9f9e', tankRoof: '#a9aca8', stain: '#5f5a50', char: '#3b3530', ivy: '#2c3d22', ivyLit: '#4a6234', glassDark: '#2a3642',
  rose: '#c0577a', roseLit: '#e48aa5', poppy: '#c8502c', poppyLit: '#ec8a45', gold: '#c9a238', goldLit: '#ead36a', lilac: '#7d63a3', lilacLit: '#a993cc', bloom: '#d9d4c6', bloomLit: '#f4f1e8',
  cypress: '#26331f', cypressLit: '#3d4d2c', euc: '#4b5838', eucLit: '#6d7550', shrub: '#3c4a2a', shrubLit: '#5d6a3b',
}).map(([k, v]) => [k, hexToLinear(v)]));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function groundAlbedo(u, v, h, ny) {
  const [x, z] = toWorld(u, v);
  const slope = 1 - ny;
  const n1 = fbm2(x / 46, z / 46, 3, 23), n2 = fbm2(x / 15, z / 15, 2, 31);
  // Bare greywacke: ochre and rust beds with grey slabs, banded by height, and white streaks
  // of guano running down the faces under the bird ledges.
  let rock = mix(P.ochre, P.rust, smooth(-.2, .35, n1 + .45 * Math.sin(h * .5 + n2 * 4)));
  rock = mix(rock, P.slate, smooth(-.25, .3, fbm2(x / 24, h / 6, 2, 13)) * .85);
  rock = mix(rock, P.rockDark, smooth(.15, .45, n2) * .35);
  const streak = smooth(.12, .42, fbm2(x / 5 + z / 5, h / 22, 2, 47)) * smooth(.25, .6, fbm2(x / 30, z / 30, 2, 5) + .3);
  rock = mix(rock, P.guano, streak * .75);
  // Scrub (ice plant, coyote brush, dry grass) holds only on the ledges and the sheltered
  // east slope above the dock; the west and south faces stay bare.
  let veg = mix(P.scrub, P.scrubGreen, smooth(-.2, .25, n1));
  veg = mix(veg, P.dry, smooth(.05, .4, n2) * .55);
  const grove = (u < -92 && u > -140 && v > -30) || (v > 30 && v < 64 && u > -70 && u < 150);
  veg = mix(veg, P.tree, (grove ? .7 : .15) * smooth(-.05, .2, fbm2(x / 28, z / 28, 2, 71)));
  const east = smooth(10, 35, v), patchy = smooth(-.1, .25, fbm2(x / 17, z / 17, 2, 83));
  const vegAmount = smooth(.42, .12, slope) * Math.max(east * .95, patchy * .7);
  let c = mix(rock, veg, vegAmount);
  const level = smooth(.12, .03, slope);
  // The parade ground is a flat pale concrete slab with rubble from the demolished quarters.
  if (u > -246 && u < -128 && Math.abs(v) < 70) c = mix(c, mix(P.parade, P.rubble, smooth(.1, .45, n2) * .6), level * .95);
  if (h > 39.4) c = mix(c, mix(P.concrete, P.parade, .5), level * .85);
  if (v > 60 && h < 7 && u > -120 && u < 74) c = mix(c, P.dock, level);
  if (u > 150 && h < 18) c = mix(c, P.concrete, level * .7);
  return mix(P.wet, c, smooth(.6, 2.6, h));
}

const GROUND = 0, BUILT = 1, LEAF = 2, LAMP = 3;

function writer(out) {
  const vert = (x, y, z, n, c, shade = 1, kind = GROUND) => {
    out.positions.push(x, y, z); out.normals.push(n[0], n[1], n[2]); out.albedo.push(c[0], c[1], c[2]); out.shade?.push(shade + 2 * kind);
    return out.positions.length / 3 - 1;
  };
  const toW = (n) => [AX * n[0] + PX * n[2], n[1], AZ * n[0] + PZ * n[2]];
  // A triangle wound so that it faces its world normal n (three.js draws front faces only).
  const tri = (a, b, c, n) => {
    const p = out.positions, A = a * 3, B = b * 3, C = c * 3;
    const e1 = [p[B] - p[A], p[B + 1] - p[A + 1], p[B + 2] - p[A + 2]], e2 = [p[C] - p[A], p[C + 1] - p[A + 1], p[C + 2] - p[A + 2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) out.index.push(a, b, c); else out.index.push(a, c, b);
  };
  // One quad from four island-frame points [u, y, v], facing island-frame normal [nu, ny, nv].
  // `foot` darkens the first two points: walls meet the ground in shade.
  const quad = (a, b, c, d, n, colour, foot = 1, kind = BUILT) => {
    const nw = toW(n);
    const ids = [a, b, c, d].map(([u, y, v], k) => { const [x, z] = toWorld(u, v); return vert(x, y, z, nw, colour, k < 2 ? foot : 1, kind); });
    tri(ids[0], ids[1], ids[2], nw);
    if (c[0] !== d[0] || c[1] !== d[1] || c[2] !== d[2]) tri(ids[0], ids[2], ids[3], nw);   // a cone's tip is one point
  };
  return { vert, quad, tri, toW };
}

/**
 * A building: centre (u, v), length along `turn` degrees from the island axis, depth, height above
 * `base`. `windows` puts dark openings on the two long sides; `open` leaves a roofless shell.
 */
function block(w, { u, v, len, depth, h, base, turn = 0, wall, roof, windows, open = false, ribs, cornice, parapet, sink = 1.5 }) {
  const t = turn * Math.PI / 180, cu = Math.cos(t), su = Math.sin(t);
  const at = (a, b, y) => [u + a * cu - b * su, y, v + a * su + b * cu];
  const dir = (a, b) => [a * cu - b * su, 0, a * su + b * cu];
  const hl = len / 2, hd = depth / 2, y0 = base - sink, y1 = base + h;
  const sides = [
    { n: dir(0, -1), p: (s, y, off = 0) => at(s, -hd - off, y), run: len },
    { n: dir(0, 1), p: (s, y, off = 0) => at(-s, hd + off, y), run: len },
    { n: dir(1, 0), p: (s, y, off = 0) => at(hl + off, s, y), run: depth },
    { n: dir(-1, 0), p: (s, y, off = 0) => at(-hl - off, -s, y), run: depth },
  ];
  for (const side of sides) {
    const r = side.run / 2;
    w.quad(side.p(-r, y0), side.p(r, y0), side.p(r, y1), side.p(-r, y1), side.n, wall, .72);
    // A projecting cornice band under the roof line and a parapet above it.
    if (cornice) w.quad(side.p(-r - .35, y1 - cornice, .35), side.p(r + .35, y1 - cornice, .35), side.p(r + .35, y1, .35), side.p(-r - .35, y1, .35), side.n, P.cellTrim, .85);
    if (parapet) w.quad(side.p(-r, y1), side.p(r, y1), side.p(r, y1 + parapet), side.p(-r, y1 + parapet), side.n, wall, .9);
    if (!windows) continue;
    const cols = Math.max(1, Math.round(side.run / windows.pitch));
    const pitch = side.run / cols;
    // Pilasters between the bays: the cellhouse wall reads as a grid of piers, not a flat box.
    if (ribs) for (let col = 0; col <= cols; col++) {
      const s = -r + col * pitch, rw = ribs / 2;
      w.quad(side.p(s - rw, y0, .3), side.p(s + rw, y0, .3), side.p(s + rw, y1 - (cornice ?? 0), .3), side.p(s - rw, y1 - (cornice ?? 0), .3), side.n, P.cellTrim, .8);
    }
    for (let row = 0; row < windows.rows; row++) for (let col = 0; col < cols; col++) {
      const s = -r + (col + .5) * pitch, y = base + windows.sill + row * windows.storey;
      const ww = windows.w / 2;
      w.quad(side.p(s - ww, y, .22), side.p(s + ww, y, .22), side.p(s + ww, y + windows.h, .22), side.p(s - ww, y + windows.h, .22), side.n, windows.colour ?? P.window);
      // Steel sash bars across the glazing (the tall cell-block windows have several).
      for (let b = 1; b <= (windows.bars ?? 0); b++) {
        const yb = y + windows.h * b / ((windows.bars ?? 0) + 1);
        w.quad(side.p(s - ww, yb - .09, .25), side.p(s + ww, yb - .09, .25), side.p(s + ww, yb + .09, .25), side.p(s - ww, yb + .09, .25), side.n, P.bar);
      }
      if (windows.sillBand) w.quad(side.p(s - ww - .25, y - .3, .28), side.p(s + ww + .25, y - .3, .28), side.p(s + ww + .25, y, .28), side.p(s - ww - .25, y, .28), side.n, P.cellTrim, .9);
    }
  }
  const top = open ? y1 - Math.min(2.5, h * .45) : y1;
  w.quad(at(-hl, -hd, top), at(hl, -hd, top), at(hl, hd, top), at(-hl, hd, top), [0, 1, 0], open ? P.hollow : roof ?? wall);
}

/** A round or polygonal shaft between two heights; r1 = 0 makes a cone. */
function shaft(w, u, v, r0, r1, y0, y1, sides, colour, cap = true, kind = BUILT, phase = 0) {
  const ring = (r, y, k) => { const a = (k + phase) / sides * Math.PI * 2; return [u + r * Math.cos(a), y, v + r * Math.sin(a)]; };
  const lean = (r0 - r1) / Math.max(.01, y1 - y0);
  for (let k = 0; k < sides; k++) {
    const a = (k + .5 + phase) / sides * Math.PI * 2, len = Math.hypot(1, lean);
    w.quad(ring(r0, y0, k), ring(r0, y0, k + 1), ring(r1, y1, k + 1), ring(r1, y1, k), [Math.cos(a) / len, lean / len, Math.sin(a) / len], colour, 1, kind);
  }
  if (cap && r1 > .05) for (let k = 1; k < sides - 1; k += 2)
    w.quad(ring(r1, y1, 0), ring(r1, y1, k), ring(r1, y1, k + 1), ring(r1, y1, Math.min(sides - 1, k + 2)), [0, 1, 0], colour, 1, kind);
}

/**
 * A lumpy crown: a squashed ellipsoid with jittered radii and smooth normals, darker on its
 * underside. Several overlap to make one cypress, eucalyptus or shrub mass.
 */
function lump(w, u, v, y, rx, ry, tone, lit, rnd, seg = 7, rings = 4) {
  const ids = [];
  const jit = Array.from({ length: seg }, () => .82 + .36 * rnd());
  for (let j = 0; j <= rings; j++) {
    const phi = -Math.PI / 2 + Math.PI * j / rings, cy = Math.sin(phi), cr = Math.cos(phi);
    const row = [];
    for (let k = 0; k < seg; k++) {
      const a = (k + (j % 2) * .5) / seg * Math.PI * 2, rj = j === 0 || j === rings ? 1 : jit[k];
      const nu = cr * Math.cos(a), nv = cr * Math.sin(a);
      const pu = u + rx * rj * nu, pv = v + rx * rj * nv, py = y + ry * cy * (j === 0 ? .55 : 1);
      const [x, z] = toWorld(pu, pv), n = w.toW([nu / rx, cy / ry * .8, nv / rx]), l = Math.hypot(...n);
      const colour = mix(tone, lit, Math.max(0, cy) * .8 + .1 * rnd());
      row.push(w.vert(x, py, z, [n[0] / l, n[1] / l, n[2] / l], colour, .7 + .3 * (cy * .5 + .5), LEAF));
    }
    ids.push(row);
  }
  for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) {
    const a = ids[j][k], b = ids[j][(k + 1) % seg], c = ids[j + 1][(k + 1) % seg], d = ids[j + 1][k];
    const mid = (j + .5) / rings * Math.PI - Math.PI / 2, am = (k + .5) / seg * Math.PI * 2;
    const nn = w.toW([Math.cos(mid) * Math.cos(am), Math.sin(mid), Math.cos(mid) * Math.sin(am)]);
    if (j > 0) w.tri(a, b, c, nn);
    if (j < rings - 1) w.tri(a, c, d, nn);
  }
}

// ---- Detail builders (alcatraz-3): ruins with real openings, the 1940 water tower, the
// recreation yard, the gardens and a shaped ferry hull. All in the island frame [u, y, v].
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** A straight member (leg, brace, rail) between island points a and b: a square tube of half-width r. */
function bar(w, a, b, r, colour, kind = BUILT) {
  const t = unit(sub(b, a));
  const s = unit(cross(t, Math.abs(t[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), q = unit(cross(t, s));
  for (const [e, f] of [[s, q], [q, s], [s.map((x) => -x), q], [q.map((x) => -x), s]]) {
    const o = e.map((x) => x * r), m = f.map((x) => x * r);
    w.quad(add(add(a, o), m, -1), add(add(a, o), m), add(add(b, o), m), add(add(b, o), m, -1), e, colour, 1, kind);
  }
}

/** One triangle from island points, facing island normal n. */
function tri3(w, a, b, c, n, colour, kind = BUILT) {
  const nw = w.toW(n);
  const ids = [a, b, c].map(([u, y, v]) => { const [x, z] = toWorld(u, v); return w.vert(x, y, z, nw, colour, 1, kind); });
  w.tri(ids[0], ids[1], ids[2], nw);
}

/**
 * A wall from island point a = [u, v] to b, between heights y0 and y1, thickness t, drawn on both
 * faces with real openings: holes [{ s0, s1, b, top, arch }] measured along the wall from a (arch:
 * a round head springing at `top`). Openings get reveals, so the light shows through the ruins.
 * `gable` is a profile [[s, rise], ...] standing on the wall top (the Mission Revival parapets).
 * Concrete is stained cell by cell: darker low down, streaked under each opening.
 */
function wallOpen(w, { a, b, y0, y1, t = .45, holes = [], colour, gable, kind = BUILT }) {
  const du = b[0] - a[0], dv = b[1] - a[1], L = Math.hypot(du, dv), eu = du / L, ev = dv / L, nu = -ev, nv = eu;
  const Q = (s, y, side) => [a[0] + eu * s + nu * side * t / 2, y, a[1] + ev * s + nv * side * t / 2];
  const N = (side) => [nu * side, 0, nv * side];
  const shade = (s, y) => {
    const [x, z] = toWorld(a[0] + eu * s, a[1] + ev * s);
    const n = fbm2(x / 6 + y / 9, z / 6, 2, 91), streak = fbm2(x * 1.3 + z * 1.3, y / 14, 2, 37);
    let c = mix(colour, P.rubble, smooth(.0, .5, n) * .55);
    c = mix(c, P.stain, smooth(.1, .45, streak) * .5 + smooth(y0 + 3, y0, y) * .35);
    return c;
  };
  const sb = new Set([0, L]), yb = new Set([y0, y1]);
  for (const h of holes) { sb.add(h.s0); sb.add(h.s1); yb.add(h.b); yb.add(h.top); if (h.arch) yb.add(h.top + (h.s1 - h.s0) / 2); }
  const S = [...sb].filter((s) => s >= 0 && s <= L).sort((p, q) => p - q), Y = [...yb].filter((y) => y >= y0 && y <= y1).sort((p, q) => p - q);
  for (let i = 0; i < S.length - 1; i++) for (let j = 0; j < Y.length - 1; j++) {
    const s0 = S[i], s1 = S[i + 1], ya = Y[j], yc = Y[j + 1], sm = (s0 + s1) / 2, ym = (ya + yc) / 2;
    const h = holes.find((o) => sm > o.s0 && sm < o.s1 && ym > o.b && ym < o.top + (o.arch ? (o.s1 - o.s0) / 2 : 0));
    const c = shade(sm, ym);
    if (!h) { for (const side of [1, -1]) w.quad(Q(s0, ya, side), Q(s1, ya, side), Q(s1, yc, side), Q(s0, yc, side), N(side), c, 1, kind); continue; }
    if (ym < h.top) continue;
    // The round head: fill between the arch and the cell's top corners, both faces.
    const r = (h.s1 - h.s0) / 2, cs = h.s0 + r, seg = 6;
    const arc = (k) => { const q = Math.PI * (1 - k / seg); return [cs + r * Math.cos(q), h.top + r * Math.sin(q)]; };
    for (const side of [1, -1]) for (let k = 0; k < seg; k++) {
      const [sA, yA] = arc(k), [sB, yB] = arc(k + 1), corner = k < seg / 2 ? h.s0 : h.s1;
      tri3(w, Q(sA, yA, side), Q(sB, yB, side), Q(corner, yc, side), N(side), c, kind);
    }
  }
  for (const h of holes) {
    const c = mix(colour, P.stain, .35);
    const rev = (s0, y0r, s1, y1r, n) => w.quad(Q(s0, y0r, 1), Q(s1, y1r, 1), Q(s1, y1r, -1), Q(s0, y0r, -1), n, c, 1, kind);
    rev(h.s0, h.b, h.s0, h.top, [eu, 0, ev]);
    rev(h.s1, h.top, h.s1, h.b, [-eu, 0, -ev]);
    rev(h.s1, h.b, h.s0, h.b, [0, 1, 0]);
    if (!h.arch) { rev(h.s0, h.top, h.s1, h.top, [0, -1, 0]); continue; }
    const r = (h.s1 - h.s0) / 2, cs = h.s0 + r, seg = 6;
    for (let k = 0; k < seg; k++) {
      const q0 = Math.PI * (1 - k / seg), q1 = Math.PI * (1 - (k + 1) / seg), qm = (q0 + q1) / 2;
      rev(cs + r * Math.cos(q0), h.top + r * Math.sin(q0), cs + r * Math.cos(q1), h.top + r * Math.sin(q1), [-Math.cos(qm) * eu, -Math.sin(qm), -Math.cos(qm) * ev]);
    }
  }
  // Wall top and ends.
  w.quad(Q(0, y1, 1), Q(L, y1, 1), Q(L, y1, -1), Q(0, y1, -1), [0, 1, 0], mix(colour, P.stain, .25), 1, kind);
  w.quad(Q(0, y0, 1), Q(0, y1, 1), Q(0, y1, -1), Q(0, y0, -1), [-eu, 0, -ev], colour, 1, kind);
  w.quad(Q(L, y0, -1), Q(L, y1, -1), Q(L, y1, 1), Q(L, y0, 1), [eu, 0, ev], colour, 1, kind);
  if (!gable) return;
  for (let k = 0; k < gable.length - 1; k++) {
    const [sA, hA] = gable[k], [sB, hB] = gable[k + 1];
    if (hA <= 0 && hB <= 0) continue;
    const c = shade((sA + sB) / 2, y1 + 1);
    for (const side of [1, -1]) w.quad(Q(sA, y1, side), Q(sB, y1, side), Q(sB, y1 + hB, side), Q(sA, y1 + hA, side), N(side), c, 1, kind);
    const up = unit([-(hB - hA) * eu, sB - sA, -(hB - hA) * ev]);
    w.quad(Q(sA, y1 + hA, 1), Q(sB, y1 + hB, 1), Q(sB, y1 + hB, -1), Q(sA, y1 + hA, -1), up, mix(colour, P.stain, .2), 1, kind);
  }
}

/** Ivy and creeper on a ruin wall: flat clumps of dark leaves (Commons: Warden's House 2022). */
function ivy(w, a, b, y0, y1, count, rnd) {
  const du = b[0] - a[0], dv = b[1] - a[1], L = Math.hypot(du, dv);
  for (let k = 0; k < count; k++) {
    const s = L * (.08 + .84 * rnd()), y = y0 + (y1 - y0) * (.15 + .75 * rnd()), r = .8 + 1.3 * rnd();
    const out = (rnd() < .5 ? 1 : -1) * .5;
    lump(w, a[0] + du * s / L - dv / L * out, a[1] + dv * s / L + du / L * out, y, r * .6, r, P.ivy, P.ivyLit, rnd, 6, 3);
  }
}

/** Holes for one storey band: `n` openings of width ww, evenly spaced along a wall of length L. */
function row(L, n, ww, b, top, arch = false, margin = 1.2) {
  const pitch = (L - 2 * margin) / n;
  return Array.from({ length: n }, (_, k) => { const c = margin + pitch * (k + .5); return { s0: c - ww / 2, s1: c + ww / 2, b, top, arch }; });
}

// The Warden's House (1921, burnt 1970): a three-storey concrete shell beside the lighthouse, its
// roof and floors gone, Mission Revival shaped gables on the ends and on the bay front, ivy in
// the window openings (Commons: Warden's House 2022, 3152, 3166, 3179).
function wardensHouse(w, rnd) {
  const cu = -103, cv = -21, hl = 10, hd = 7, base = terrain(cu, cv), y0 = base - 2, y1 = base + 11.2;
  const c = [[cu - hl, cv - hd], [cu + hl, cv - hd], [cu + hl, cv + hd], [cu - hl, cv + hd]];
  const storeys = (L, n, ww) => [...row(L, n, ww, base + 1, base + 2.9), ...row(L, n, ww, base + 4.6, base + 6.5), ...row(L, n, ww, base + 8.2, base + 10.1)];
  const gEnd = [[0, 0], [1.6, 0], [2.4, .9], [3.6, 1.5], [4.4, 1.5], [5.2, 2.8], [8.8, 2.8], [9.6, 1.5], [10.4, 1.5], [11.6, .9], [12.4, 0], [14, 0]];
  const gFront = [[0, 0], [6.4, 0], [7.2, 1.1], [8.4, 1.6], [8.9, 2.9], [11.1, 2.9], [11.6, 1.6], [12.8, 1.1], [13.6, 0], [20, 0]];
  wallOpen(w, { a: c[0], b: c[1], y0, y1, holes: storeys(20, 6, 1.5), colour: P.ruin, gable: gFront });
  wallOpen(w, { a: c[2], b: c[3], y0, y1, holes: storeys(20, 6, 1.5), colour: P.ruin, gable: gFront });
  wallOpen(w, { a: c[1], b: c[2], y0, y1, holes: storeys(14, 4, 1.4), colour: P.ruin, gable: gEnd });
  wallOpen(w, { a: c[3], b: c[0], y0, y1, holes: storeys(14, 4, 1.4), colour: P.ruin, gable: gEnd });
  // The cross wall inside, with door openings, and the two tall chimneys.
  wallOpen(w, { a: [cu + 2, cv - hd], b: [cu + 2, cv + hd], y0, y1: y1 - 1.5, t: .35, holes: [{ s0: 3, s1: 4.4, b: base, top: base + 2.4 }, { s0: 8.5, s1: 9.9, b: base + 3.6, top: base + 6 }], colour: P.ruin });
  for (const s of [-1, 1]) block(w, { u: cu + s * 6.2, v: cv + hd - .6, len: 1.6, depth: 1.2, h: 4.5, base: y1 - .5, sink: 0, wall: P.ruin, roof: P.stack });
  for (const [a, b] of [[c[0], c[1]], [c[2], c[3]], [c[1], c[2]], [c[3], c[0]]]) ivy(w, a, b, base, y1, 6, rnd);
}

// The Officers' Club (Post Exchange, 1910, burnt 1970) above the dock: a roofless one-storey shell
// with tall round-headed windows and a shaped gable over its door (Commons: Officers' Club 2022).
function officersClub(w, rnd) {
  const cu = 38, cv = 74, hl = 15, hd = 8.5, base = terrain(cu, cv), y0 = base - 1.5, y1 = base + 7;
  const c = [[cu - hl, cv - hd], [cu + hl, cv - hd], [cu + hl, cv + hd], [cu - hl, cv + hd]];
  const front = row(30, 7, 2.1, base + 1, base + 4.1, true);
  front[3] = { s0: 13.8, s1: 16.2, b: base, top: base + 3.8, arch: true };
  const gable = [[0, 0], [10.5, 0], [11.4, 1.2], [12.6, 1.2], [13.4, 2.6], [16.6, 2.6], [17.4, 1.2], [18.6, 1.2], [19.5, 0], [30, 0]];
  wallOpen(w, { a: c[2], b: c[3], y0, y1, holes: front, colour: P.ruin, gable });
  wallOpen(w, { a: c[0], b: c[1], y0, y1, holes: row(30, 7, 2.1, base + 1, base + 4.1, true), colour: P.ruin });
  wallOpen(w, { a: c[1], b: c[2], y0, y1, holes: row(17, 3, 2.1, base + 1, base + 4.1, true), colour: P.ruin, gable: [[0, 0], [6, 0], [8.5, 1.8], [11, 0], [17, 0]] });
  wallOpen(w, { a: c[3], b: c[0], y0, y1, holes: row(17, 3, 2.1, base + 1, base + 4.1, true), colour: P.ruin });
  // Charred timber posts that held the floor, standing in rows inside the shell.
  for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) {
    const pu = cu + i * 5.5, pv = cv + s * 3.2, top = base + 3 + 3 * rnd();
    bar(w, [pu, base - .5, pv], [pu, top, pv], .16, P.char);
  }
  w.quad([cu - hl, base + .05, cv - hd], [cu + hl, base + .05, cv - hd], [cu + hl, base + .05, cv + hd], [cu - hl, base + .05, cv + hd], [0, 1, 0], P.rubble, 1, GROUND);
  for (const [a, b] of [[c[0], c[1]], [c[2], c[3]]]) ivy(w, a, b, base, y1, 4, rnd);
}

// The recreation yard north-west of the cellhouse: a walled concrete yard, the bleacher steps
// down from the cellhouse door, the gun walk on top of the wall (Commons: Recreation yard 2019).
function recreationYard(w) {
  const cu = 126, cv = -16, hl = 17, hd = 26, base = 40.2, y1 = base + 6.4;
  const c = [[cu - hl, cv - hd], [cu + hl, cv - hd], [cu + hl, cv + hd], [cu - hl, cv + hd]];
  for (const [a, b] of [[c[0], c[1]], [c[1], c[2]], [c[2], c[3]], [c[3], c[0]]]) {
    wallOpen(w, { a, b, y0: base - 6, y1, t: 1.1, colour: P.wall });
    // Gun-walk railing posts and rail along the top of the wall.
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), eu = (b[0] - a[0]) / L, ev = (b[1] - a[1]) / L;
    for (let s = 0; s <= L; s += 3.4) bar(w, [a[0] + eu * s, y1, a[1] + ev * s], [a[0] + eu * s, y1 + 1.1, a[1] + ev * s], .05, P.rail);
    bar(w, [a[0], y1 + 1.1, a[1]], [b[0], y1 + 1.1, b[1]], .05, P.rail);
  }
  w.quad([c[0][0], base, c[0][1]], [c[1][0], base, c[1][1]], [c[2][0], base, c[2][1]], [c[3][0], base, c[3][1]], [0, 1, 0], P.parade, 1, GROUND);
  // Bleachers: concrete steps rising from the yard to the cellhouse end, the full yard width.
  for (let k = 0; k < 9; k++) {
    const y = base + .45 * (k + 1), u0 = cu - hl + .6 + (8 - k) * .75;
    block(w, { u: (u0 + cu - hl + .55) / 2, v: cv, len: u0 - (cu - hl + .55), depth: hd * 2 - 1.2, h: .45, base: y - .45, sink: 0, wall: P.parade, roof: k % 2 ? P.concrete : P.parade });
  }
  // The guard tower on the yard's far corner.
  const tu = cu + hl - 1.5, tv = cv - hd + 1.5;
  block(w, { u: tu, v: tv, len: 3.6, depth: 3.6, h: 2.6, base: y1 + 1.2, sink: 0, wall: P.pale, roof: P.cellRoof,
    windows: { pitch: 3.6, rows: 1, sill: 1, storey: 0, w: 2.8, h: 1.2 } });
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bar(w, [tu + a * 1.5, y1 - 1, tv + b * 1.5], [tu + a * 1.5, y1 + 1.3, tv + b * 1.5], .12, P.towerDark);
}

// The 1940 water tower: four lattice legs braced in three tiers, a centre riser, a round-bottomed
// tank with a walkway and railing, a low conical roof. Painted pale grey; the 1969 occupation
// lettering is drawn by waterfront/alcatraz-close (Commons: Water Tower 2022, 3101 to 3136).
export const WATER_TOWER = Object.freeze({ u: 152, v: 40, tank: 5.6, band: [25.4, 31.4] });
function waterTower(w) {
  const { u: wu, v: wv, tank } = WATER_TOWER, wb = terrain(wu, wv);
  block(w, { u: wu, v: wv, len: 15, depth: 15, h: 1.6, base: wb, sink: 4, wall: P.concrete, roof: P.concrete });
  const y0 = wb + 1.6, legs = [0, 1, 2, 3].map((k) => (k + .5) / 4 * Math.PI * 2);
  const at = (a, y) => { const r = 6.8 - (y - y0) * .075; return [wu + r * Math.cos(a), y, wv + r * Math.sin(a)]; };
  const tiers = [y0, wb + 8.6, wb + 15.6, wb + 23.4];
  for (const a of legs) bar(w, at(a, y0 - .2), at(a, tiers[3]), .32, P.steel);
  for (let k = 0; k < 4; k++) {
    const a = legs[k], b = legs[(k + 1) % 4];
    for (let t = 0; t < 3; t++) {
      bar(w, at(a, tiers[t]), at(b, tiers[t + 1]), .09, P.steel);
      bar(w, at(b, tiers[t]), at(a, tiers[t + 1]), .09, P.steel);
      if (t) bar(w, at(a, tiers[t]), at(b, tiers[t]), .13, P.steel);
    }
  }
  shaft(w, wu, wv, .75, .75, y0, wb + 23, 8, P.steel, false);
  const [b0, b1] = WATER_TOWER.band;
  const rings = [[22.6, 1.1], [23.3, 3.3], [24.2, 4.7], [25.0, 5.4], [b0, tank]];
  for (let k = 0; k < rings.length - 1; k++) shaft(w, wu, wv, rings[k][1], rings[k + 1][1], wb + rings[k][0], wb + rings[k + 1][0], 20, mix(P.tank, P.stain, .12), false);
  shaft(w, wu, wv, tank, tank, wb + b0, wb + b1, 20, P.tank, false);
  shaft(w, wu, wv, tank + .1, tank * .12, wb + b1, wb + b1 + 1.4, 20, P.tankRoof, false);
  shaft(w, wu, wv, .35, .1, wb + b1 + 1.4, wb + b1 + 2.1, 6, P.steel, false);
  // Walkway round the tank's waist, with posts and a top rail.
  shaft(w, wu, wv, tank + 1.1, tank + 1.1, wb + 24.9, wb + 25.1, 20, P.steel, false);
  w.quad([wu - tank - 1.1, wb + 25.1, wv], [wu, wb + 25.1, wv - tank - 1.1], [wu + tank + 1.1, wb + 25.1, wv], [wu, wb + 25.1, wv + tank + 1.1], [0, 1, 0], P.steel);
  for (let k = 0; k < 20; k++) {
    const a = k / 20 * Math.PI * 2, b = (k + 1) / 20 * Math.PI * 2, r = tank + 1.05;
    bar(w, [wu + r * Math.cos(a), wb + 25.1, wv + r * Math.sin(a)], [wu + r * Math.cos(a), wb + 26.2, wv + r * Math.sin(a)], .04, P.steel);
    bar(w, [wu + r * Math.cos(a), wb + 26.2, wv + r * Math.sin(a)], [wu + r * Math.cos(b), wb + 26.2, wv + r * Math.sin(b)], .04, P.steel);
  }
}

// The island ferry at the quay: a white hull with a raked bow and a blue band at the rubbing
// strake, two passenger decks with window bands, an open top deck with rails, the wheelhouse.
function ferry(w, fu, fv) {
  const L = 38, B = 10, hb = B / 2;
  const plan = [[-L / 2, -hb], [L / 2 - 9, -hb], [L / 2 - 4, -hb * .72], [L / 2, -hb * .1], [L / 2, hb * .1], [L / 2 - 4, hb * .72], [L / 2 - 9, hb], [-L / 2, hb]];
  const at = ([a, b], y, out = 0) => [fu + a, y, fv + b];
  for (let k = 0; k < plan.length; k++) {
    const p = plan[k], q = plan[(k + 1) % plan.length];
    const n = unit([q[1] - p[1], 0, -(q[0] - p[0])]);
    const o = (pt, y, d) => [fu + pt[0] + n[0] * d, y, fv + pt[1] + n[2] * d];
    w.quad(o(p, -.8, 0), o(q, -.8, 0), o(q, 2.6, 0), o(p, 2.6, 0), n, P.hull);
    w.quad(o(p, .5, .04), o(q, .5, .04), o(q, 1.2, .04), o(p, 1.2, .04), n, P.navy);
    w.quad(o(p, 2.6, 0), o(q, 2.6, 0), o(q, 3.5, 0), o(p, 3.5, 0), n, P.hull);
  }
  for (let k = 1; k < plan.length - 1; k++) tri3(w, at(plan[0], 2.6), at(plan[k], 2.6), at(plan[k + 1], 2.6), [0, 1, 0], P.deck);
  block(w, { u: fu - 2.5, v: fv, len: 27, depth: 9, h: 2.5, base: 2.6, sink: 0, wall: P.hull, roof: P.deck,
    windows: { pitch: 1.8, rows: 1, sill: .7, storey: 0, w: 1.4, h: 1.3, colour: P.glassDark } });
  block(w, { u: fu - 3, v: fv, len: 19, depth: 8.2, h: 2.4, base: 5.1, sink: 0, wall: P.hull, roof: P.deck,
    windows: { pitch: 1.9, rows: 1, sill: .7, storey: 0, w: 1.5, h: 1.2, colour: P.glassDark } });
  block(w, { u: fu + 4.5, v: fv, len: 4.5, depth: 5, h: 2.1, base: 7.5, sink: 0, wall: P.hull, roof: P.navy,
    windows: { pitch: 2.2, rows: 1, sill: .8, storey: 0, w: 1.9, h: .9, colour: P.glassDark } });
  // Rails round the top deck.
  for (const s of [-1, 1]) bar(w, [fu - 12.5, 8.5, fv + s * 4.05], [fu + 6.5, 8.5, fv + s * 4.05], .04, P.rail);
  bar(w, [fu - 12.5, 8.5, fv - 4.05], [fu - 12.5, 8.5, fv + 4.05], .04, P.rail);
  for (let s = -12.5; s <= 6.5; s += 2.4) for (const t of [-1, 1]) bar(w, [fu + s, 7.5, fv + t * 4.05], [fu + s, 8.5, fv + t * 4.05], .04, P.rail);
}

function buildings(w) {
  const g = (u, v) => terrain(u, v);
  let seed0 = 11;
  const rnd0 = () => { seed0 = (Math.imul(seed0, 1664525) + 1013904223) >>> 0; return seed0 / 4294967296; };
  // Cellhouse: 150 m of pale concrete with tall barred windows, roof monitors and the lower
  // kitchen wing at the north-west end. The recreation yard walls stand beyond it.
  // Cream painted concrete, pilasters between the bays, a cornice and parapet, and tall cell-block
  // windows with steel sash bars. The administration end toward the lighthouse has three storeys
  // of small windows (Commons: Alcatraz_Cellhouse.jpg, Alcatraz recreation yard).
  block(w, { u: 18, v: 0, len: 134, depth: 46, h: 13.5, base: 41, wall: P.cell, roof: P.cellRoof, ribs: 1.1, cornice: 1.1, parapet: .9,
    windows: { pitch: 5.6, rows: 1, sill: 2.6, storey: 0, w: 2.6, h: 8.4, bars: 4 } });
  block(w, { u: -57, v: 0, len: 16, depth: 46, h: 14.5, base: 41, wall: P.cell, roof: P.cellRoof, ribs: .9, cornice: 1.1, parapet: .9,
    windows: { pitch: 3.6, rows: 3, sill: 1.6, storey: 4.2, w: 1.5, h: 2.4, bars: 1, sillBand: true } });
  // Roof monitors: long clerestories with dark glazing strips on both sides.
  for (const v of [-13, 0, 13]) block(w, { u: 16, v, len: 118, depth: 5.5, h: 2.3, base: 54.5, wall: P.pale, roof: P.cellRoof,
    windows: { pitch: 2.4, rows: 1, sill: .45, storey: 0, w: 1.9, h: 1.3 } });
  block(w, { u: 99, v: 2, len: 30, depth: 34, h: 9.5, base: 41, wall: P.cell, roof: P.cellRoof, ribs: .9, cornice: .8,
    windows: { pitch: 5, rows: 1, sill: 2.5, storey: 0, w: 1.8, h: 4.5, bars: 2 } });
  recreationYard(w);
  // Lighthouse and the roofless warden's house beside it.
  // The 1909 light: a tapering grey concrete octagon with a darker plinth, slit windows up the
  // shaft, a projecting gallery with its railing, and the lantern (lit at night).
  const lh = g(-86, -4);
  block(w, { u: -86, v: -4, len: 9, depth: 9, h: 5, base: lh, wall: P.tower, roof: P.cellRoof, cornice: .5 });
  shaft(w, -86, -4, 3.0, 2.85, lh + 4.6, lh + 6.2, 8, P.towerDark, false, BUILT, .5);
  shaft(w, -86, -4, 2.75, 1.8, lh + 6.2, lh + 22.3, 8, P.tower, false, BUILT, .5);
  for (const k of [0, 4]) for (const y of [9.5, 14, 18.5]) {
    const a = (k + 1) / 8 * Math.PI * 2, r = 2.75 - (y - 6.2) / 16.1 * .95 + .06, nu = Math.cos(a), nv = Math.sin(a);
    const tu = -nv * .35, tv = nu * .35, cu = -86 + nu * r, cv = -4 + nv * r;
    w.quad([cu - tu, lh + y, cv - tv], [cu + tu, lh + y, cv + tv], [cu + tu, lh + y + 1.4, cv + tv], [cu - tu, lh + y + 1.4, cv - tv], [nu, 0, nv], P.window);
  }
  shaft(w, -86, -4, 1.85, 2.55, lh + 21.9, lh + 22.6, 8, P.tower, false, BUILT, .5);   // corbelled gallery
  shaft(w, -86, -4, 2.55, 2.55, lh + 22.6, lh + 22.9, 8, P.towerDark, true, BUILT, .5);
  shaft(w, -86, -4, 2.5, 2.5, lh + 22.9, lh + 23.9, 16, P.rail, false);
  shaft(w, -86, -4, 1.5, 1.5, lh + 22.9, lh + 23.5, 8, P.towerDark, false);
  shaft(w, -86, -4, 1.4, 1.4, lh + 23.5, lh + 25.4, 8, P.glass, false, LAMP);
  shaft(w, -86, -4, 1.6, 0, lh + 25.4, lh + 26.9, 8, P.rail, false);
  shaft(w, -86, -4, .12, .12, lh + 26.9, lh + 27.8, 4, P.rail, false);
  wardensHouse(w, rnd0);
  waterTower(w);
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
  // Building 64, the 1905 barracks at the dock: four storeys of cream concrete with long
  // galleries on the water side (Commons: Alcatraz Island 2012).
  block(w, { u: -24, v: 74, len: 92, depth: 16, h: 17, base: 4.6, wall: P.cell, roof: P.cellRoof, cornice: .7, parapet: .8,
    windows: { pitch: 3.8, rows: 4, sill: 1.4, storey: 3.7, w: 1.6, h: 2.2 } });
  for (let k = 1; k <= 3; k++) {
    const y = 4.6 + k * 3.7 + .2;
    block(w, { u: -24, v: 83.6, len: 90, depth: 2.6, h: .35, base: y, sink: .1, wall: P.cellTrim, roof: P.cellTrim });
    // Pipe railings in pale paint, posts every 3 m (they read as railings, not as a black band).
    for (const ry of [y + .75, y + 1.35]) bar(w, [-69, ry, 84.75], [21, ry, 84.75], .045, P.cellTrim);
    for (let pu = -69; pu <= 21; pu += 3) bar(w, [pu, y + .35, 84.75], [pu, y + 1.35, 84.75], .05, P.cellTrim);
  }
  // Square columns carry the galleries down to the dock apron.
  for (let pu = -68; pu <= 20; pu += 8) bar(w, [pu, 4.2, 84.6], [pu, 4.6 + 3 * 3.7 + .2, 84.6], .22, P.cellTrim);
  // The quay: a concrete apron on piles in front of the barracks, its face dark at the tide line.
  block(w, { u: -36, v: 101.5, len: 118, depth: 9, h: 1.2, base: 2.6, sink: 3.5, wall: P.wet, roof: P.dock });
  ferry(w, -40, 112.5);
  // Night: warm lamps on the quay, a few lit barracks windows and the cellhouse security lights.
  const lampAt = (u, v, y, s = .55) => {
    w.quad([u - s, y, v - s], [u + s, y, v - s], [u + s, y, v + s], [u - s, y, v + s], [0, 1, 0], P.warm, 1, LAMP);
    for (const [nu, nv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tu = nv * s, tv = -nu * s;
      w.quad([u + nu * s - tu, y - 2 * s, v + nv * s - tv], [u + nu * s + tu, y - 2 * s, v + nv * s + tv], [u + nu * s + tu, y, v + nv * s + tv], [u + nu * s - tu, y, v + nv * s - tv], [nu, 0, nv], P.warm, 1, LAMP);
    }
  };
  for (let k = 0; k < 6; k++) {
    const u = -90 + k * 20;
    shaft(w, u, 104.5, .12, .1, 3.8, 9, 4, P.rail, false);
    lampAt(u, 104.5, 9.6, .45);
  }
  for (const [u, row] of [[-58, 1], [-46, 2], [-31, 0], [-12, 2], [4, 1], [19, 3], [-2, 3]]) {
    const y = 4.6 + 1.4 + row * 3.7;
    w.quad([u - .8, y, 82.32], [u + .8, y, 82.32], [u + .8, y + 2.2, 82.32], [u - .8, y + 2.2, 82.32], [0, 0, 1], P.warmWin, 1, LAMP);
  }
  for (const [u, v] of [[-50, 23.5], [86, 23.5], [-50, -23.5], [86, -23.5], [-64.6, 0], [18, 23.5]]) lampAt(u, v, 54.6, .5);
  // A few cellhouse windows glow behind their bars on both long sides.
  for (const [u, side] of [[-37, -1], [-20, -1], [4, -1], [26, -1], [51, -1], [73, -1], [-31, 1], [-9, 1], [40, 1], [62, 1]]) {
    const v = side * 23.235, y = 41 + 3.2;
    w.quad([u - 1.1, y, v], [u + 1.1, y, v], [u + 1.1, y + 6.5, v], [u - 1.1, y + 6.5, v], [0, 0, side], P.warmDim, 1, LAMP);
  }
  officersClub(w, rnd0);
  block(w, { u: -48, v: 49, len: 20, depth: 11, h: 10.5, base: g(-48, 49), wall: P.pale, roof: P.cellRoof, windows: { pitch: 4, rows: 2, sill: 1.5, storey: 4, w: 1.3, h: 2.4 } });
  const tb = 4.6;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) shaft(w, -84 + a * 1.6, 92 + b * 1.6, .32, .32, tb, tb + 9.5, 4, P.stack, false);
  block(w, { u: -84, v: 92, len: 4.4, depth: 4.4, h: 3, base: tb + 11, wall: P.pale, roof: P.stack, windows: { pitch: 4.4, rows: 1, sill: 1, storey: 0, w: 3.4, h: 1.3 } });
  // Vegetation from the photographs: dark wind-shaped cypress groves, taller pale eucalyptus, and
  // dense rounded shrub masses on the slopes (each a cluster of lumpy crowns, not one big blob).
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const zones = [
    // u0, u1, v0, v1, count, kind (0 cypress, 1 eucalyptus, 2 shrub)
    [-140, -96, -48, 52, 14, 0], [-70, 100, -72, -47, 12, 0], [-70, 130, 43, 60, 12, 1], [-236, -150, 60, 74, 5, 0],
    [150, 200, -44, 8, 6, 1], [-140, -96, -48, 52, 40, 2], [-70, 120, -86, -46, 60, 2], [-110, 140, 38, 64, 44, 2],
    [170, 250, -54, 34, 30, 2], [-250, -150, -80, 80, 34, 2], [-150, 150, -98, -60, 30, 2],
  ];
  for (const [u0, u1, v0, v1, count, kind] of zones) for (let k = 0; k < count; k++) {
    const u = u0 + (u1 - u0) * rnd(), v = v0 + (v1 - v0) * rnd();
    if (shoreDistance(u, v) < (kind === 2 ? 3 : 8)) continue;
    if (kind === 2 && terrain(u, v) > 39.4 && Math.abs(v) < 30 && u > -70 && u < 140) continue;   // not on the cellhouse plateau
    const y = g(u, v);
    if (kind === 0) {                      // Monterey cypress: broad, flat-topped, leaning away from the west wind
      const r = 3.2 + 2.6 * rnd(), top = 6 + 5 * rnd(), lean = 1.5 + rnd();
      for (let b = 0; b < 4; b++) {
        const a = rnd() * Math.PI * 2, d = r * (.35 + .45 * rnd());
        lump(w, u + Math.cos(a) * d + lean * b * .4, v + Math.sin(a) * d, y + top * (.45 + .4 * rnd()), r * (.55 + .3 * rnd()), top * (.22 + .12 * rnd()), P.cypress, P.cypressLit, rnd);
      }
    } else if (kind === 1) {               // blue gum: a pale trunk and loose stacked crowns
      // A short pale trunk forking under a broad, ragged crown of several heads (no bare pole).
      const top = 12 + 8 * rnd();
      shaft(w, u, v, .45, .25, y - .5, y + top * .45, 5, P.pale, false, LEAF);
      for (let b = 0; b < 6; b++) {
        const a = rnd() * Math.PI * 2, d = 1.2 + 3.2 * rnd();
        lump(w, u + Math.cos(a) * d, v + Math.sin(a) * d, y + top * (.48 + .4 * rnd()), 2.4 + 1.8 * rnd(), 1.6 + 1.4 * rnd(), P.euc, P.eucLit, rnd, 6, 3);
      }
    } else {                               // shrub mass (coyote brush, ivy, ice plant hummocks)
      for (let b = 0; b < 3; b++) {
        const a = rnd() * Math.PI * 2, d = 2.4 * rnd(), r = 1.8 + 2.2 * rnd();
        lump(w, u + Math.cos(a) * d, v + Math.sin(a) * d, g(u + Math.cos(a) * d, v + Math.sin(a) * d) + r * .25, r, r * (.45 + .2 * rnd()), P.shrub, P.shrubLit, rnd, 6, 3);
      }
    }
  }
}

// The gardens the Garden Conservancy keeps: roses and pelargoniums on the Officers' Row terraces,
// the rose terrace by the Warden's House, and the west-side slope gardens below the cellhouse
// (Commons: Alcatraz gardens, "Burst of color"). Small clumps of colour among the shrubs.
export const GARDENS = Object.freeze([
  // u0, u1, v0, v1, clumps
  [-132, -112, 2, 30, 26], [-150, -96, 40, 66, 34], [-44, 70, -60, -46, 40], [-6, 70, 44, 58, 24], [-90, -72, -38, -20, 14],
]);
function gardens(w) {
  let seed = 23;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const hues = [[P.rose, P.roseLit], [P.poppy, P.poppyLit], [P.gold, P.goldLit], [P.lilac, P.lilacLit], [P.bloom, P.bloomLit], [P.rose, P.roseLit]];
  for (const [u0, u1, v0, v1, count] of GARDENS) for (let k = 0; k < count; k++) {
    const u = u0 + (u1 - u0) * rnd(), v = v0 + (v1 - v0) * rnd();
    if (shoreDistance(u, v) < 6) continue;
    // A low green bed with flowers set into it: colour in spots, foliage between.
    const [tone, lit] = hues[Math.floor(rnd() * hues.length)], r = 1.2 + 1.2 * rnd();
    lump(w, u, v, terrain(u, v) + r * .12, r * 1.3, r * .32, P.shrub, P.shrubLit, rnd, 7, 3);
    for (let b = 0; b < 3; b++) {
      const du = (rnd() - .5) * r * 1.6, dv = (rnd() - .5) * r * 1.6, fr = .35 + .35 * rnd();
      lump(w, u + du, v + dv, terrain(u, v) + r * .3, fr, fr * .5, mix(tone, P.shrub, .25), lit, rnd, 5, 2);
    }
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
  gardens(w);
}
