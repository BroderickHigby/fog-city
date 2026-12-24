// The street-life kit: San Francisco facade pieces and parked cars as plain arrays (node specs run
// it; waterfront/street-life/index.js turns each piece into one geometry of a batched mesh).
//
// Facade pieces are built in metres at a nominal size, in a wall frame: x along the wall (to the
// right as seen from the street), y up, z out of the wall into the street. An instance scales a
// piece by (actual / nominal). Cars are built in metres in a car frame: x across, y up, z forward.
//
// Every vertex carries: position, normal, colour (linear), `paint` (1: tinted by the instance's
// colour: body paint, awning cloth, door), `glow` (1: glass that can show a lit room at night) and `pane`
// (glass with a room behind it: place on the pane and its size, metres; zero elsewhere).
// Read from Wikimedia Commons street photographs of Pacific Heights, the Marina, Russian Hill and
// the Mission (SOURCES.md): angled Italianate bays with a bracketed cornice, square Edwardian bays,
// roll-up garage doors under the bay, front stairs of six to twelve steps beside it, Mission Revival
// red tile pent roofs on Marina houses, and fabric awnings over corner shops.

export const lin = (hex) => {
  const c = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
};
const WHITE = [1, 1, 1];
const TRIM = lin(0xeee8dc);
const GLASS = lin(0x2c3438);
const SASH = lin(0xd9d3c6);
const SHADOW = lin(0x5a5752);
const STONE = lin(0xb9b3a8);
const STEP = lin(0xa9a49a);
const IRON = lin(0x2b2e2f);
const TILE = lin(0xa2543a);
const TILE_DARK = lin(0x7a3a28);
const STUCCO = lin(0xe7ddc9);
const TYRE = lin(0x1c1d1e);
const HUB = lin(0x8d9295);
const CAR_GLASS = lin(0x1d2428);
const HEAD = lin(0xe8e6dc);
const TAIL = lin(0x8c1a16);
const PLASTIC = lin(0x2a2b2c);
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

export class Geo {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.paint = []; this.glow = []; this.pane = []; this.idx = []; }
  get vertexCount() { return this.pos.length / 3; }
  get triangles() { return this.idx.length / 3; }
  v(p, n, c, paint = 0, glow = 0) {
    this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.col.push(c[0], c[1], c[2]);
    this.paint.push(paint); this.glow.push(glow); this.pane.push(0, 0, 0, 0);
    return this.vertexCount - 1;
  }
  /** A planar polygon, counter-clockwise as seen from its front: a fan, so it must be convex. */
  poly(pts, c, paint = 0, glow = 0) {
    const a = pts[0], b = pts[1], d = pts[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const ids = pts.map((p) => this.v(p, [nx, ny, nz], c, paint, glow));
    for (let i = 1; i + 1 < ids.length; i++) this.idx.push(ids[0], ids[i], ids[i + 1]);
  }
  quad(a, b, c, d, col, paint = 0, glow = 0) { this.poly([a, b, c, d], col, paint, glow); }
  /**
   * A pane of glass (corners as quad()) with a room behind it: every vertex carries its place on the pane and
   * the pane's size in metres; a shop window's height is negative (street-life/index.js draws the rooms).
   */
  glass(a, b, c, d, shop = false) {
    const first = this.vertexCount, w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    this.quad(a, b, c, d, GLASS, 0, 1);
    [[0, 0], [w, 0], [w, h], [0, h]].forEach(([u, v], i) => this.pane.splice((first + i) * 4, 4, u, v, w, shop ? -h : h));
  }
  /** An axis-aligned box from (x0, y0, z0) to (x1, y1, z1); `skip` names faces to leave out. */
  box(x0, y0, z0, x1, y1, z1, c, paint = 0, skip = '') {
    if (!skip.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], c, paint);
    if (!skip.includes('b')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], scale(c, 0.7), paint);
    if (!skip.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c, paint);
    if (!skip.includes('k')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c, paint);
    if (!skip.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], scale(c, 0.88), paint);
    if (!skip.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], scale(c, 0.88), paint);
  }
}

/**
 * A vertical face from plan point P0 to P1 (left to right seen from outside), y from y0 to y1, with
 * window openings. wins: [[u0, u1]] fractions along the face; v0, v1 the opening's height share.
 * Body strips are paint; openings get a sash reveal, recessed glass, a sill and a head.
 */
function windowFace(G, P0, P1, y0, y1, wins, v0, v1, inset = 0.09) {
  const tx = P1[0] - P0[0], tz = P1[1] - P0[1], len = Math.hypot(tx, tz);
  const ux = tx / len, uz = tz / len, nx = -uz, nz = ux;
  const at = (u, y, d = 0) => [P0[0] + tx * u + nx * d, y, P0[1] + tz * u + nz * d];
  const wy0 = y0 + (y1 - y0) * v0, wy1 = y0 + (y1 - y0) * v1;
  const rect = (ua, ub, ya, yb, c, paint, d = 0, glow = 0) => G.quad(at(ua, ya, d), at(ub, ya, d), at(ub, yb, d), at(ua, yb, d), c, paint, glow);
  rect(0, 1, y0, wy0, WHITE, 1);
  rect(0, 1, wy1, y1, WHITE, 1);
  let u = 0;
  for (const [a, b] of wins) { if (a > u) rect(u, a, wy0, wy1, WHITE, 1); u = b; }
  if (u < 1) rect(u, 1, wy0, wy1, WHITE, 1);
  const d = -inset, sw = 0.05 / len; // sash bar width as a share of the face
  for (const [a, b] of wins) {
    G.glass(at(a, wy0, d), at(b, wy0, d), at(b, wy1, d), at(a, wy1, d));
    // Reveals: top, bottom, left, right (facing into the opening).
    G.quad(at(a, wy1, 0), at(b, wy1, 0), at(b, wy1, d), at(a, wy1, d), scale(SASH, 0.7));
    G.quad(at(a, wy0, d), at(b, wy0, d), at(b, wy0, 0), at(a, wy0, 0), SASH);
    G.quad(at(a, wy0, d), at(a, wy0, 0), at(a, wy1, 0), at(a, wy1, d), scale(SASH, 0.85));
    G.quad(at(b, wy0, 0), at(b, wy0, d), at(b, wy1, d), at(b, wy1, 0), scale(SASH, 0.85));
    // Meeting rail and centre mullion of a double-hung pair, just proud of the glass.
    const m = (a + b) / 2, my = (wy0 + wy1) / 2 + (wy1 - wy0) * 0.06;
    rect(m - sw / 2, m + sw / 2, wy0, wy1, SASH, 0, d + 0.012);
    rect(a, b, my - 0.035, my + 0.035, SASH, 0, d + 0.012);
    // Sill (front and top) and a head moulding (front and underside).
    rect(a - sw, b + sw, wy0 - 0.07, wy0, TRIM, 0, 0.05);
    G.quad(at(a - sw, wy0, 0.05), at(b + sw, wy0, 0.05), at(b + sw, wy0, 0), at(a - sw, wy0, 0), TRIM);
    rect(a - sw * 1.6, b + sw * 1.6, wy1 + 0.02, wy1 + 0.16, TRIM, 0, 0.045);
    G.quad(at(a - sw * 1.6, wy1 + 0.02, 0), at(b + sw * 1.6, wy1 + 0.02, 0), at(b + sw * 1.6, wy1 + 0.02, 0.045), at(a - sw * 1.6, wy1 + 0.02, 0.045), scale(TRIM, 0.6));
  }
}

// ---------------------------------------------------------------- bays
/** Nominal bay: 2.8 m wide at the wall, 0.75 m deep; storeys of 3.1 m; corbel 0.45 m; cap 0.5 m. */
export const BAY = Object.freeze({ width: 2.8, depth: 0.75, storey: 3.1, base: 0.45, cap: 0.5 });
export const bayHeight = (n) => BAY.base + BAY.storey * n + BAY.cap;

/** Plan outline of a bay at the wall (z = 0) to its front: angled (45-degree splay) or square. */
function bayOutline(angled, grow = 0) {
  const w = BAY.width / 2 + grow, d = BAY.depth + grow, f = angled ? w - BAY.depth : w;
  return [[-w, 0], [-f, d], [f, d], [w, 0]];
}

/** An angled (Italianate, Queen Anne) or square (Edwardian) bay of n storeys, corbel and cap included. */
export function bayPiece(angled, n) {
  const G = new Geo();
  const o = bayOutline(angled);
  // Corbel: the bay's floor slopes back to the wall, with a moulded lip.
  const yb = BAY.base;
  const foot = [[-BAY.width / 2 + 0.25, 0], [-(BAY.width / 2 - 0.25) * 0.9, 0.12], [(BAY.width / 2 - 0.25) * 0.9, 0.12], [BAY.width / 2 - 0.25, 0]];
  for (let i = 0; i < 3; i++) {
    const a = o[i], b = o[i + 1], fa = foot[i], fb = foot[i + 1];
    G.quad([fa[0], 0, fa[1]], [fb[0], 0, fb[1]], [b[0], yb - 0.12, b[1]], [a[0], yb - 0.12, a[1]], scale(WHITE, 0.62), 1);
    G.quad([a[0], yb - 0.12, a[1]], [b[0], yb - 0.12, b[1]], [b[0], yb, b[1]], [a[0], yb, a[1]], TRIM);
  }
  // Storeys.
  for (let s = 0; s < n; s++) {
    const y0 = yb + s * BAY.storey, y1 = y0 + BAY.storey;
    if (angled) for (let i = 0; i < 3; i++) windowFace(G, o[i], o[i + 1], y0, y1, [[0.2, 0.8]], 0.2, 0.86, i === 1 ? 0.09 : 0.07);
    else {
      windowFace(G, o[0], o[1], y0, y1, [], 0, 1);
      windowFace(G, o[1], o[2], y0, y1, [[0.08, 0.47], [0.53, 0.92]], 0.2, 0.86);
      windowFace(G, o[2], o[3], y0, y1, [], 0, 1);
    }
    // A thin band between storeys.
    if (s > 0) for (let i = 0; i < 3; i++) {
      const g = bayOutline(angled, 0.03), a = g[i], b = g[i + 1];
      G.quad([a[0], y0 - 0.06, a[1]], [b[0], y0 - 0.06, b[1]], [b[0], y0 + 0.06, b[1]], [a[0], y0 + 0.06, a[1]], TRIM);
    }
  }
  // Cap: a frieze, an overhanging cornice with its soffit, three brackets, and a lid.
  const yc = yb + n * BAY.storey, yt = yc + BAY.cap;
  const lo = bayOutline(angled, 0.02), hi = bayOutline(angled, 0.16);
  for (let i = 0; i < 3; i++) {
    const a = lo[i], b = lo[i + 1], A = hi[i], B = hi[i + 1];
    G.quad([a[0], yc, a[1]], [b[0], yc, b[1]], [b[0], yc + 0.22, b[1]], [a[0], yc + 0.22, a[1]], WHITE, 1);
    G.quad([A[0], yc + 0.22, A[1]], [B[0], yc + 0.22, B[1]], [b[0], yc + 0.22, b[1]], [a[0], yc + 0.22, a[1]], scale(TRIM, 0.55));
    G.quad([A[0], yc + 0.22, A[1]], [B[0], yc + 0.22, B[1]], [B[0], yt, B[1]], [A[0], yt, A[1]], TRIM);
  }
  G.poly([[hi[0][0], yt, hi[0][1]], [hi[3][0], yt, hi[3][1]], [hi[2][0], yt, hi[2][1]], [hi[1][0], yt, hi[1][1]]], scale(TRIM, 0.8));
  for (const k of [1, 2]) {
    const p = lo[k], q = [p[0] * 0.97, p[1] - 0.01];
    G.box(q[0] - 0.07, yc - 0.2, q[1] - 0.22, q[0] + 0.07, yc + 0.22, q[1] + 0.02, TRIM, 0, 'k');
  }
  return G;
}

/** Far bay: the outline prism with a dark window band per storey (seen from 250 to 700 m). */
export function bayFarPiece(angled, n) {
  const G = new Geo();
  const o = bayOutline(angled), H = bayHeight(n);
  for (let i = 0; i < 3; i++) {
    const a = o[i], b = o[i + 1];
    for (let s = 0; s < n; s++) {
      const y0 = BAY.base + s * BAY.storey;
      G.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y0 + 0.7, b[1]], [a[0], y0 + 0.7, a[1]], WHITE, 1);
      G.quad([a[0], y0 + 0.7, a[1]], [b[0], y0 + 0.7, b[1]], [b[0], y0 + 2.6, b[1]], [a[0], y0 + 2.6, a[1]], GLASS, 0, 1);
      G.quad([a[0], y0 + 2.6, a[1]], [b[0], y0 + 2.6, b[1]], [b[0], y0 + BAY.storey, b[1]], [a[0], y0 + BAY.storey, a[1]], WHITE, 1);
    }
    G.quad([a[0], 0, 0], [b[0], 0, b[1] * 0.2], [b[0], BAY.base, b[1]], [a[0], BAY.base, a[1]], scale(WHITE, 0.6), 1);
    G.quad([a[0], H - BAY.cap, a[1]], [b[0], H - BAY.cap, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], TRIM);
  }
  G.poly([[o[0][0], H, o[0][1]], [o[3][0], H, o[3][1]], [o[2][0], H, o[2][1]], [o[1][0], H, o[1][1]]], TRIM);
  return G;
}

// ---------------------------------------------------------------- wall pieces
/** Nominal bracketed cornice: one 7.5 m lot, 0.62 m tall, 0.55 m deep, a bracket every 1.25 m. */
export const CORNICE = Object.freeze({ width: 7.5, height: 0.62, depth: 0.55 });
export function cornicePiece() {
  const G = new Geo();
  const w = CORNICE.width / 2, h = CORNICE.height, d = CORNICE.depth;
  // Frieze board, then the crown: a soffit and a sloped crown moulding.
  G.quad([-w, 0, 0.06], [w, 0, 0.06], [w, h * 0.45, 0.06], [-w, h * 0.45, 0.06], WHITE, 1);
  G.quad([-w, 0, 0], [w, 0, 0], [w, 0, 0.06], [-w, 0, 0.06], scale(WHITE, 0.55), 1);
  G.quad([-w, h * 0.45, d], [w, h * 0.45, d], [w, h * 0.45, 0.06], [-w, h * 0.45, 0.06], scale(TRIM, 0.5));
  G.quad([-w, h * 0.45, d], [w, h * 0.45, d], [w, h * 0.62, d], [-w, h * 0.62, d], TRIM);
  G.quad([-w, h * 0.62, d], [w, h * 0.62, d], [w, h, d * 0.72], [-w, h, d * 0.72], scale(TRIM, 1.05));
  G.quad([-w, h, d * 0.72], [w, h, d * 0.72], [w, h, 0], [-w, h, 0], scale(TRIM, 0.9));
  // Dentils as a dark-light band, and the brackets.
  G.quad([-w, h * 0.3, 0.085], [w, h * 0.3, 0.085], [w, h * 0.42, 0.085], [-w, h * 0.42, 0.085], TRIM);
  for (let x = -w + 0.62; x < w - 0.3; x += 1.25) G.box(x - 0.08, -0.12, 0.06, x + 0.08, h * 0.45, d - 0.06, TRIM, 0, 'kt');
  return G;
}
export function corniceFarPiece() {
  const G = new Geo();
  const w = CORNICE.width / 2, h = CORNICE.height, d = CORNICE.depth;
  G.quad([-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], TRIM);
  G.quad([-w, 0, 0], [w, 0, 0], [w, 0, d], [-w, 0, d], SHADOW);
  G.quad([-w, h, d], [w, h, d], [w, h, 0], [-w, h, 0], TRIM);
  return G;
}

// WALL: the footprint walls are whole surfaces with no openings cut in them, so nothing set behind z = 0
// is ever seen: until 2026-12-23 every door, garage and shopfront in the city showed as an empty white
// frame on a blank wall. The panels stand just proud of the wall and the surround stands out past them.

/** Roll-up or panel garage door, 2.6 x 2.3 m, 0.12 m deep in a trimmed surround. */
export const GARAGE = Object.freeze({ width: 2.6, height: 2.3 });
export function garagePiece() {
  const G = new Geo();
  const w = GARAGE.width / 2, h = GARAGE.height, r = 0.05, f = 0.17; // (see WALL above)
  // Reveals and the door's horizontal panels (paint = the door's colour).
  G.quad([-w, h, f], [w, h, f], [w, h, r], [-w, h, r], scale(SHADOW, 0.8));
  G.quad([-w, 0, r], [-w, 0, f], [-w, h, f], [-w, h, r], SHADOW);
  G.quad([w, 0, f], [w, 0, r], [w, h, r], [w, h, f], SHADOW);
  for (let k = 0; k < 4; k++) {
    const y0 = (h / 4) * k, y1 = y0 + h / 4;
    G.quad([-w, y0 + 0.03, r], [w, y0 + 0.03, r], [w, y1 - 0.03, r], [-w, y1 - 0.03, r], WHITE, 1);
    G.quad([-w, y0, r - 0.02], [w, y0, r - 0.02], [w, y0 + 0.03, r], [-w, y0 + 0.03, r], scale(WHITE, 0.6), 1);
  }
  // Trim surround and a small lintel.
  for (const [x0, x1] of [[-w - 0.16, -w], [w, w + 0.16]]) G.box(x0, 0, 0, x1, h, f, TRIM, 0, 'kb');
  G.box(-w - 0.2, h, 0, w + 0.2, h + 0.22, f + 0.05, TRIM, 0, 'k');
  // A darker band of the driveway apron inside the opening (stops the door floating).
  G.quad([-w, 0.01, f], [w, 0.01, f], [w, 0.01, r], [-w, 0.01, r], SHADOW);
  return G;
}

/** A recessed entry door (1.1 x 2.4 m) with a transom light and a hood (Victorian and Edwardian). */
export const DOOR = Object.freeze({ width: 1.1, height: 2.4 });
export function doorPiece() {
  const G = new Geo();
  const w = DOOR.width / 2, h = DOOR.height, r = 0.05, f = 0.3; // (see WALL above)
  G.quad([-w, 0, r], [w, 0, r], [w, h - 0.55, r], [-w, h - 0.55, r], WHITE, 1);
  G.quad([-w + 0.18, h - 1.4, r + 0.01], [w - 0.18, h - 1.4, r + 0.01], [w - 0.18, h - 0.75, r + 0.01], [-w + 0.18, h - 0.75, r + 0.01], GLASS, 0, 1);
  G.quad([-w, h - 0.5, r], [w, h - 0.5, r], [w, h, r], [-w, h, r], GLASS, 0, 1);
  G.quad([-w, h, f], [w, h, f], [w, h, r], [-w, h, r], scale(SHADOW, 0.7));
  G.quad([-w, 0, r], [-w, 0, f], [-w, h, f], [-w, h, r], scale(WHITE, 0.7), 1);
  G.quad([w, 0, f], [w, 0, r], [w, h, r], [w, h, f], scale(WHITE, 0.7), 1);
  G.quad([-w, 0, f], [w, 0, f], [w, 0, r], [-w, 0, r], STONE);
  for (const [x0, x1] of [[-w - 0.22, -w], [w, w + 0.22]]) G.box(x0, 0, 0, x1, h, f, TRIM, 0, 'kb');
  // Hood on two brackets.
  G.box(-w - 0.35, h + 0.1, 0, w + 0.35, h + 0.32, 0.62, TRIM, 0, 'k');
  for (const x of [-w - 0.18, w + 0.18]) G.box(x - 0.06, h - 0.25, f, x + 0.06, h + 0.1, 0.55, TRIM, 0, 'kt');
  return G;
}

/** Front stairs: 1.5 m wide, eight 0.19 m risers on 0.27 m treads, with solid painted cheek walls. */
export const STAIRS = Object.freeze({ width: 1.5, steps: 8, rise: 0.19, run: 0.27 });
export function stairsPiece() {
  const G = new Geo();
  const w = STAIRS.width / 2, n = STAIRS.steps, H = n * STAIRS.rise, D = n * STAIRS.run;
  for (let i = 0; i < n; i++) {
    // Step i counts down from the top landing (z = 0) toward the street (z = D).
    const yTop = H - i * STAIRS.rise, z0 = i * STAIRS.run, z1 = z0 + STAIRS.run;
    G.quad([-w, yTop, z1], [w, yTop, z1], [w, yTop, z0], [-w, yTop, z0], STEP);
    G.quad([-w, yTop - STAIRS.rise, z1], [w, yTop - STAIRS.rise, z1], [w, yTop, z1], [-w, yTop, z1], scale(STEP, 0.74));
  }
  for (const s of [-1, 1]) {
    const x0 = s * w, x1 = s * (w + 0.16), cap = 0.25;
    const P = (x, y, z) => [x, y, z];
    // Outer face of the cheek wall (a sloped top), its top and its street end.
    const outer = s < 0
      ? [P(x1, 0, D + 0.1), P(x1, 0, 0), P(x1, H + cap, 0), P(x1, cap + 0.25, D + 0.1)]
      : [P(x1, 0, 0), P(x1, 0, D + 0.1), P(x1, cap + 0.25, D + 0.1), P(x1, H + cap, 0)];
    G.quad(...outer, WHITE, 1);
    const inner = s < 0
      ? [P(x0, 0, 0), P(x0, 0, D + 0.1), P(x0, cap + 0.25, D + 0.1), P(x0, H + cap, 0)]
      : [P(x0, 0, D + 0.1), P(x0, 0, 0), P(x0, H + cap, 0), P(x0, cap + 0.25, D + 0.1)];
    G.quad(...inner, scale(WHITE, 0.8), 1);
    const [xa, xb] = s < 0 ? [x1, x0] : [x0, x1];
    G.quad(P(xa, H + cap, 0), P(xa, cap + 0.25, D + 0.1), P(xb, cap + 0.25, D + 0.1), P(xb, H + cap, 0), TRIM);
    G.quad(P(xa, 0, D + 0.1), P(xb, 0, D + 0.1), P(xb, cap + 0.25, D + 0.1), P(xa, cap + 0.25, D + 0.1), scale(WHITE, 0.92), 1);
  }
  return G;
}

/** A shop's fabric awning: 3.0 m wide, 1.25 m out, sloping 0.55 m, with a 0.25 m valance. */
export const AWNING = Object.freeze({ width: 3.0, depth: 1.25, drop: 0.55, valance: 0.25 });
export function awningPiece() {
  const G = new Geo();
  const w = AWNING.width / 2, d = AWNING.depth, top = AWNING.drop + AWNING.valance, low = AWNING.valance, v = AWNING.valance;
  G.quad([-w, low, d], [w, low, d], [w, top, 0], [-w, top, 0], WHITE, 1);
  G.quad([w, low - 0.02, d], [-w, low - 0.02, d], [-w, top - 0.02, 0], [w, top - 0.02, 0], scale(WHITE, 0.45), 1);
  G.quad([-w, low - v, d], [w, low - v, d], [w, low, d], [-w, low, d], scale(WHITE, 0.92), 1);
  G.quad([w, low - v, d - 0.01], [-w, low - v, d - 0.01], [-w, low, d - 0.01], [w, low, d - 0.01], scale(WHITE, 0.5), 1);
  for (const s of [-1, 1]) {
    const x = s * w;
    const tri = s < 0 ? [[x, low - v, d], [x, top, 0], [x, low, d]] : [[x, low - v, d], [x, low, d], [x, top, 0]];
    G.poly(s < 0 ? [[x, low, d], [x, top, 0], [x, low - v * 0.2, 0.6 * d]] : [[x, low, d], [x, low - v * 0.2, 0.6 * d], [x, top, 0]], scale(WHITE, 0.8), 1);
    G.poly(tri, scale(WHITE, 0.8), 1);
  }
  // Iron arms back to the wall.
  for (const x of [-w + 0.1, w - 0.1]) G.box(x - 0.02, low - 0.02, 0, x + 0.02, low + 0.02, d, IRON, 0, 'kb');
  return G;
}

/** A shopfront for a storefront without its own display picture: bulkhead, two lights, door, transom. */
export const SHOP = Object.freeze({ width: 4.2, height: 3.1 });
export function shopfrontPiece() {
  const G = new Geo();
  const w = SHOP.width / 2, r = 0.08, f = 0.24, door = 0.04, bh = 0.5, gh = 2.55, dw = 0.65; // (see WALL above)
  // Bulkheads under the two lights, with the glass and its mullions above; the door sits deepest.
  for (const [a, b] of [[-w, -dw], [dw, w]]) {
    G.quad([a, 0, f - 0.04], [b, 0, f - 0.04], [b, bh, f - 0.04], [a, bh, f - 0.04], WHITE, 1);
    G.quad([a, bh, f - 0.04], [b, bh, f - 0.04], [b, bh, r], [a, bh, r], WHITE, 1);
    G.glass([a, bh, r], [b, bh, r], [b, gh, r], [a, gh, r], true);
    for (let x = a + (b - a) / 3; x < b - 0.1; x += (b - a) / 3) G.box(x - 0.025, bh, r, x + 0.025, gh, r + 0.05, IRON, 0, 'kbt');
  }
  G.glass([-dw, 0, door], [dw, 0, door], [dw, gh, door], [-dw, gh, door], true);
  // Door rails and jambs, and a push bar.
  for (const [x0, x1] of [[-dw, -dw + 0.1], [dw - 0.1, dw]]) G.box(x0, 0, door, x1, gh, f - 0.04, IRON, 0, 'kbt');
  G.box(-dw + 0.1, 0, door, dw - 0.1, 0.22, door + 0.05, IRON, 0, 'kb');
  G.box(-dw + 0.1, 2.12, door, dw - 0.1, 2.24, door + 0.05, IRON, 0, 'k');
  G.box(-0.4, 1.02, door, 0.4, 1.07, door + 0.08, HUB, 0, 'k');
  // Transom over the whole front, behind a painted bar.
  G.quad([-w, gh, r], [w, gh, r], [w, SHOP.height, r], [-w, SHOP.height, r], GLASS, 0, 1);
  G.box(-w, gh - 0.05, r, w, gh + 0.06, f - 0.04, WHITE, 1, 'k');
  for (const [x0, x1] of [[-w - 0.25, -w], [w, w + 0.25]]) G.box(x0, 0, 0, x1, SHOP.height, f, WHITE, 1, 'kb');
  G.box(-w - 0.3, SHOP.height, 0, w + 0.3, SHOP.height + 0.18, f + 0.08, TRIM, 0, 'k');
  return G;
}

/** Mission Revival pent roof of red barrel tiles along a wall top: 6 m long, 0.7 m out, 0.45 m fall. */
export const TILE_ROOF = Object.freeze({ width: 6, depth: 0.7, fall: 0.45, pitch: 0.3 });
export function tileRoofPiece() {
  const G = new Geo();
  const w = TILE_ROOF.width / 2, d = TILE_ROOF.depth, f = TILE_ROOF.fall, p = TILE_ROOF.pitch, lip = 0.06;
  // Base slope (the pans), the soffit and a stucco fascia under it.
  G.quad([-w, 0, d], [w, 0, d], [w, f, 0], [-w, f, 0], TILE_DARK);
  G.quad([w, -0.05, d], [-w, -0.05, d], [-w, f - 0.05, 0], [w, f - 0.05, 0], scale(STUCCO, 0.5));
  // Barrel covers: a ridge of two faces every `pitch`, and their round ends at the eave.
  for (let x = -w + p / 2; x < w; x += p) {
    const a = x - p * 0.42, b = x + p * 0.42, hTop = 0.09;
    const k = 0.92 + 0.16 * Math.abs(Math.sin(x * 12.9));
    G.quad([a, 0, d], [x, hTop, d + 0.01], [x, f + hTop, 0], [a, f, 0], scale(TILE, k * 0.92));
    G.quad([x, hTop, d + 0.01], [b, 0, d], [b, f, 0], [x, f + hTop, 0], scale(TILE, k * 1.06));
    G.poly([[a, 0, d], [b, 0, d], [x, hTop, d + 0.01]], scale(TILE_DARK, 0.8));
  }
  G.quad([-w, f, 0], [w, f, 0], [w, f + lip + 0.1, -0.05], [-w, f + lip + 0.1, -0.05], TILE);
  return G;
}

// ---------------------------------------------------------------- cars
/**
 * Body types (metres): length, width, the belt and roof heights, and the cabin's span along the car
 * from the back (r0..r3: rear glass foot, roof back, roof front, windscreen foot), as shares of length.
 */
export const CAR_TYPES = Object.freeze([
  { id: 'sedan', L: 4.75, W: 1.82, belt: 0.92, roof: 1.48, cab: [0.16, 0.30, 0.60, 0.70], nose: 0.1, tail: 0.08 },
  { id: 'hatch', L: 4.15, W: 1.76, belt: 0.92, roof: 1.49, cab: [0.04, 0.10, 0.56, 0.68], nose: 0.12, tail: 0.04 },
  { id: 'suv', L: 4.75, W: 1.90, belt: 1.05, roof: 1.77, cab: [0.04, 0.08, 0.62, 0.72], nose: 0.08, tail: 0.03 },
  { id: 'pickup', L: 5.35, W: 2.0, belt: 1.12, roof: 1.72, cab: [0.40, 0.42, 0.62, 0.70], nose: 0.06, tail: 0.0, bed: true },
  { id: 'van', L: 5.0, W: 1.98, belt: 1.05, roof: 2.06, cab: [0.02, 0.03, 0.80, 0.88], nose: 0.06, tail: 0.02 },
  { id: 'wagon', L: 4.6, W: 1.8, belt: 1.05, roof: 2.033, rack: 1.77, cab: [0.05, 0.10, 0.60, 0.70], nose: 0.1, tail: 0.04 },
]);

/** A wheel: an octagonal tyre with a hub face, axis along x, centre (cx, r, cz). */
function wheel(G, cx, cz, r, wdt, side) {
  const n = 8, ring = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ring.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const xo = cx + side * wdt / 2, xi = cx - side * wdt / 2;
  for (let i = 0; i < n; i++) {
    const [ya, za] = ring[i], [yb, zb] = ring[(i + 1) % n];
    const q = side > 0
      ? [[xi, r + ya, cz + za], [xi, r + yb, cz + zb], [xo, r + yb, cz + zb], [xo, r + ya, cz + za]]
      : [[xo, r + ya, cz + za], [xo, r + yb, cz + zb], [xi, r + yb, cz + zb], [xi, r + ya, cz + za]];
    G.poly(q, TYRE);
  }
  const hub = ring.map(([y, z]) => [xo, r + y * 0.62, cz + z * 0.62]);
  G.poly(side > 0 ? hub : [...hub].reverse(), HUB);
  const rim = ring.map(([y, z]) => [xo, r + y, cz + z]);
  // The tyre's sidewall ring between rim and hub as one dark octagon behind the hub.
  G.poly(side > 0 ? rim.map(([x, y, z]) => [x - side * 0.005, y, z]) : [...rim].reverse().map(([x, y, z]) => [x - side * 0.005, y, z]), TYRE);
}

/** Extrude a convex side profile [[z, y]] (counter-clockwise seen from +x) across x0..x1. */
function prismX(G, prof, x0, x1, faceCol, sideCol, paintSides, paintFaces, glassFaces = []) {
  const n = prof.length;
  G.poly(prof.map(([z, y]) => [x1, y, z]), sideCol, paintSides);
  G.poly([...prof].reverse().map(([z, y]) => [x0, y, z]), sideCol, paintSides);
  // The far cabin's underside coincides with the painted body underneath it.
  for (let i = glassFaces.length ? 1 : 0; i < n; i++) {
    const [za, ya] = prof[i], [zb, yb] = prof[(i + 1) % n];
    const glass = glassFaces.includes(i);
    G.quad([x0, ya, za], [x0, yb, zb], [x1, yb, zb], [x1, ya, za], glass ? CAR_GLASS : faceCol, glass ? 0 : paintFaces);
  }
}

const axleOffset = t => t.L / 2 - Math.max(0.8, t.L * 0.17);

/** A near car (about 150 triangles): body, glasshouse, wheels, lights. Paint = body. */
export function carPiece(t) {
  const G = new Geo();
  const L = t.L, W = t.W, hl = L / 2, hw = W / 2, sill = 0.36, belt = t.belt, roof = t.rack ?? t.roof;
  const z = (s) => -hl + s * L;
  // Lower body side profile (counter-clockwise from +x, z forward): sill, nose, hood, deck, tail.
  // Lower body to the shoulder line at full width, its bumper ends chamfered; then the upper body
  // tapers in 7 cm to the belt, sloping down to the nose and the tail (hood and boot lids).
  const sh = belt - 0.22, inset = 0.07;
  prismX(G, [[-hl + 0.06, sill - 0.04], [hl - 0.06, sill - 0.04], [hl, sill + 0.1], [hl, sh], [-hl, sh], [-hl, sill + 0.1]], -hw, hw, WHITE, WHITE, 1, 1);
  const zb = t.bed ? z(t.cab[0]) - 0.04 : -hl, zf = hl - 0.02;
  const tb = t.bed ? zb : -hl + Math.max(0.12, t.tail * L), tf = hl - Math.max(0.15, t.nose * L);
  const lo = (x, zz) => [x, sh, zz], hi = (x, zz) => [x, belt, zz];
  for (const sx of [-1, 1]) {
    const a = sx * hw, b = sx * (hw - inset);
    const side = [lo(a, zb), lo(a, zf), hi(b, tf), hi(b, tb)];
    G.poly(sx > 0 ? side : [...side].reverse(), WHITE, 1);
  }
  G.quad(lo(-hw, zf), lo(hw, zf), hi(hw - inset, tf), hi(-hw + inset, tf), scale(WHITE, 0.97), 1);
  G.quad(lo(hw, zb), lo(-hw, zb), hi(-hw + inset, tb), hi(hw - inset, tb), scale(WHITE, 0.9), 1);
  G.quad(hi(-hw + inset, tb), hi(-hw + inset, tf), hi(hw - inset, tf), hi(hw - inset, tb), WHITE, 1);
  if (t.bed) G.box(-hw, sh, -hl, hw, belt, zb, WHITE, 1, 't');
  // Glasshouse: narrower at the roof than at the belt (tumblehome).
  const [c0, c1, c2, c3] = t.cab, ib = 0.07, ir = 0.2;
  const cab = [[z(c0), belt], [z(c3), belt], [z(c2), roof], [z(c1), roof]];
  const cx = (y) => (y > belt + 0.01 ? hw - ir : hw - ib);
  G.poly(cab.map(([zz, y]) => [cx(y), y, zz]), CAR_GLASS);
  G.poly([...cab].reverse().map(([zz, y]) => [-cx(y), y, zz]), CAR_GLASS);
  for (let i = 1; i < 4; i++) {
    const [za, ya] = cab[i], [zb, yb] = cab[(i + 1) % 4];
    const glass = i !== 2;
    G.quad([-cx(ya), ya, za], [-cx(yb), yb, zb], [cx(yb), yb, zb], [cx(ya), ya, za], glass ? CAR_GLASS : WHITE, glass ? 0 : 1);
  }
  // Window frames: a thin body-coloured line at the roof edge, and a dark rocker band along the sills.
  for (const sx of [-1, 1]) {
    const x = sx * (hw + 0.004);
    const q = [[x, sill, -hl + 0.3], [x, sill, hl - 0.3], [x, sill + 0.13, hl - 0.3], [x, sill + 0.13, -hl + 0.3]];
    G.poly(sx > 0 ? q : [...q].reverse(), PLASTIC);
  }
  if (t.rack) {
    // The surf wagon has an SUV cabin, two crossbars and two surfboards.
    for (const z of [-1.14, -.08])
      G.quad([-.72,roof,z], [.72,roof,z], [.72,t.roof-.08,z], [-.72,t.roof-.08,z], PLASTIC);
    for (const [x, a, b, color] of [[-.62, -1.81, .55, STUCCO], [.65, -1.98, .86, lin(0x6fd3cb)]]) {
      G.quad([0,t.roof,b], [x,t.roof,b], [x,t.roof,a], [0,t.roof,a], color);
      G.quad([x,t.roof,b], [x,t.roof-.1,b-.16], [x,t.roof-.1,a+.16], [x,t.roof,a], color);
    }
  }
  // Pickup bed walls.
  if (t.bed) {
    const zb0 = -hl + 0.05, zb1 = z(c0) - 0.05;
    G.quad([-hw + 0.08, belt, zb0], [-hw + 0.08, belt, zb1], [hw - 0.08, belt, zb1], [hw - 0.08, belt, zb0], PLASTIC);
  }
  // Bumpers, lights, plates.
  G.box(-hw + 0.05, sill - 0.08, hl - 0.02, hw - 0.05, sill + 0.14, hl + 0.06, PLASTIC, 0, 'k');
  G.box(-hw + 0.05, sill - 0.08, -hl - 0.06, hw - 0.05, sill + 0.14, -hl + 0.02, PLASTIC, 0, 'f');
  for (const s of [-1, 1]) {
    G.quad([s > 0 ? hw - 0.42 : -hw + 0.08, belt - 0.32, hl + 0.003], [s > 0 ? hw - 0.08 : -hw + 0.42, belt - 0.32, hl + 0.003], [s > 0 ? hw - 0.08 : -hw + 0.42, belt - 0.2, hl + 0.003], [s > 0 ? hw - 0.42 : -hw + 0.08, belt - 0.2, hl + 0.003], HEAD);
    G.quad([s > 0 ? hw - 0.08 : -hw + 0.38, belt - 0.3, -hl - 0.003], [s > 0 ? hw - 0.38 : -hw + 0.08, belt - 0.3, -hl - 0.003], [s > 0 ? hw - 0.38 : -hw + 0.08, belt - 0.16, -hl - 0.003], [s > 0 ? hw - 0.08 : -hw + 0.38, belt - 0.16, -hl - 0.003], TAIL);
  }
  const r = 0.34, wz = axleOffset(t);
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) wheel(G, sx * (hw - 0.08), sz * wz, r, 0.2, sx);
  // A soft dark patch on the road under the car.
  G.quad([-hw, 0.015, hl], [hw, 0.015, hl], [hw, 0.015, -hl], [-hw, 0.015, -hl], scale(TYRE, 0.9));
  return G;
}

/** The dark contact patch under a real-model parked car (real-cars.js): two triangles. */
export function carPatchPiece(t) {
  const G = new Geo();
  const hl = t.L / 2 + 0.05, hw = t.W / 2 + 0.04;
  G.quad([-hw, 0.015, hl], [hw, 0.015, hl], [hw, 0.015, -hl], [-hw, 0.015, -hl], scale(TYRE, 0.9));
  return G;
}

/** A far car: two wheel bands at the near model’s axles, with the same road datum. */
export function carFarPiece(t) {
  const G = new Geo();
  const hl = t.L / 2, hw = t.W / 2, z = (s) => -hl + s * t.L;
  for (const side of [-1, 1]) {
    const axle = side * axleOffset(t);
    G.box(-hw, 0, axle - .31, hw, .36, axle + .31, TYRE, 0, t.rack ? 'tbkf' : side > 0 ? 'tbk' : 'tbf');
  }
  G.quad([-hw, .015, hl], [hw, .015, hl], [hw, .015, -hl], [-hw, .015, -hl], scale(TYRE, .9));
  prismX(G, [[-hl, 0.36], [hl, 0.36], [hl - t.nose * t.L, t.belt], [-hl, t.belt]], -hw, hw, WHITE, WHITE, 1, 1);
  const roof = t.rack ?? t.roof;
  const cab = [[z(t.cab[0]), t.belt], [z(t.cab[3]), t.belt], [z(t.cab[2]), roof], [z(t.cab[1]), roof]];
  prismX(G, cab, -hw + 0.1, hw - 0.1, WHITE, CAR_GLASS, 0, 1, [1, 3]);
  if (t.rack) G.box(-.62, roof, -1.98, .65, t.roof, .86, STUCCO, 0, 'bfk');
  return G;
}

/** All pieces by name: the index.js batched mesh adds them in this order. */
export function buildKit() {
  const kit = {};
  for (const angled of [true, false]) for (const n of [1, 2, 3]) {
    kit[`bay-${angled ? 'a' : 's'}${n}`] = bayPiece(angled, n);
    kit[`bayfar-${angled ? 'a' : 's'}${n}`] = bayFarPiece(angled, n);
  }
  kit.cornice = cornicePiece();
  kit['cornice-far'] = corniceFarPiece();
  kit.garage = garagePiece();
  kit.door = doorPiece();
  kit.stairs = stairsPiece();
  kit.awning = awningPiece();
  kit.shopfront = shopfrontPiece();
  kit['tile-roof'] = tileRoofPiece();
  for (const t of CAR_TYPES) { kit[`car-${t.id}`] = carPiece(t); kit[`carfar-${t.id}`] = carFarPiece(t); kit[`carpatch-${t.id}`] = carPatchPiece(t); }
  return kit;
}
