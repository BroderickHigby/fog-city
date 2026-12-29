// The houses of the crooked block, on their real footprints (the city's own records, so walls and colliders
// agree). Each front follows the photographs as far as they show it (SOURCES.md): the colour, the number of
// storeys, the bays, the window type, the cornice and the roof. 1040 Lombard is the blue half-timbered house under
// the bougainvillea; 1050 the ochre house with the slate mansard; 1001 the grey-green apartment house at the
// Leavenworth corner; 1000 the white house behind the cypresses. Sides and backs are modelled plainly for the air.
import * as T from 'three';
import { PAT } from './materials.js';
import { rgb, tone, hash } from './mesher.js';
import { toUV, fromUV, ALONG, NORTH, ROAD_LIFT } from './site.mjs';

/** A vertical face: origin (ox, oz), unit direction (tx, tz) along it, outward normal (nx, nz). a along, y up, d outward. */
class Face {
  constructor(m, ox, oz, tx, tz, nx, nz, length) { Object.assign(this, { m, ox, oz, tx, tz, nx, nz, length }); }
  pt(a, y, d = 0) { return [this.ox + this.tx * a + this.nx * d, y, this.oz + this.tz * a + this.nz * d]; }
  get out() { return [this.nx, 0, this.nz]; }
  rect(key, a0, a1, y0, y1, d, col, pat = PAT.plain, light = 0) {
    if (a1 - a0 < 1e-3 || y1 - y0 < 1e-3) return;
    this.m[key].quadFacing(this.pt(a0, y0, d), this.pt(a1, y0, d), this.pt(a1, y1, d), this.pt(a0, y1, d), col, this.out, pat, [[a0, y0], [a1, y0], [a1, y1], [a0, y1]], light);
  }
  /** A box standing out from the wall (d0 to d1); skip: 'left', 'right', 'top', 'bottom', 'front'. */
  box(key, a0, a1, y0, y1, d0, d1, col, pat = PAT.plain, skip = '', topCol = col) {
    if (a1 - a0 < 1e-3 || y1 - y0 < 1e-3 || d1 - d0 < 1e-3) return;
    const m = this.m[key], p = (a, y, d) => this.pt(a, y, d), t = [this.tx, 0, this.tz];
    if (!skip.includes('front')) this.rect(key, a0, a1, y0, y1, d1, col, pat);
    if (!skip.includes('left')) m.quadFacing(p(a0, y0, d0), p(a0, y0, d1), p(a0, y1, d1), p(a0, y1, d0), tone(col, 0.9), [-t[0], 0, -t[2]], pat);
    if (!skip.includes('right')) m.quadFacing(p(a1, y0, d0), p(a1, y0, d1), p(a1, y1, d1), p(a1, y1, d0), tone(col, 0.9), t, pat);
    if (!skip.includes('top')) m.quadFacing(p(a0, y1, d0), p(a1, y1, d0), p(a1, y1, d1), p(a0, y1, d1), topCol, [0, 1, 0], pat);
    if (!skip.includes('bottom')) m.quadFacing(p(a0, y0, d0), p(a1, y0, d0), p(a1, y0, d1), p(a0, y0, d1), tone(col, 0.7), [0, -1, 0], pat);
  }
  /** The wall a0..a1, y0..y1 with rectangular holes [a0, a1, y0, y1], merged into horizontal runs. */
  wall(a0, a1, y0, y1, holes, col, pat, key = 'wall') {
    const xs = new Set([a0, a1]), ys = new Set([y0, y1]);
    for (const h of holes) { for (const x of [h[0], h[1]]) xs.add(Math.max(a0, Math.min(a1, x))); for (const y of [h[2], h[3]]) ys.add(Math.max(y0, Math.min(y1, y))); }
    const X = [...xs].sort((p, q) => p - q), Y = [...ys].sort((p, q) => p - q);
    for (let j = 0; j < Y.length - 1; j++) {
      const cy = (Y[j] + Y[j + 1]) / 2;
      let start = null;
      for (let i = 0; i <= X.length - 1; i++) {
        const open = i < X.length - 1 && !holes.some((h) => (X[i] + X[i + 1]) / 2 > h[0] && (X[i] + X[i + 1]) / 2 < h[1] && cy > h[2] && cy < h[3]);
        if (open && start === null) start = X[i];
        if (!open && start !== null) { this.rect(key, start, X[i], Y[j], Y[j + 1], 0, col, pat); start = null; }
      }
    }
  }
}

/** A window in a hole of a face: reveals, glass set back, a frame, a sill and glazing bars by type. */
function windowUnit(f, a0, a1, y0, y1, c, type, lit, depth = 0.14) {
  const m = f.m.wall, P = (a, y, d) => f.pt(a, y, d), t = [f.tx, 0, f.tz];
  m.quadFacing(P(a0, y0, 0), P(a0, y0, -depth), P(a0, y1, -depth), P(a0, y1, 0), c.reveal, t, PAT.plain);
  m.quadFacing(P(a1, y0, 0), P(a1, y0, -depth), P(a1, y1, -depth), P(a1, y1, 0), c.reveal, [-t[0], 0, -t[2]], PAT.plain);
  m.quadFacing(P(a0, y1, 0), P(a1, y1, 0), P(a1, y1, -depth), P(a0, y1, -depth), tone(c.reveal, 0.8), [0, -1, 0], PAT.plain);
  f.rect('glass', a0, a1, y0, y1, -depth, lit ? c.blind : c.pane, PAT.plain, lit);
  const s = 0.05, d = -depth + 0.035, w = a1 - a0, h = y1 - y0;
  // frame
  f.rect('wall', a0, a0 + s, y0, y1, d, c.sash); f.rect('wall', a1 - s, a1, y0, y1, d, c.sash);
  f.rect('wall', a0 + s, a1 - s, y1 - s, y1, d, c.sash); f.rect('wall', a0 + s, a1 - s, y0, y0 + s, d, c.sash);
  if (type === 'sash') {
    f.rect('wall', a0 + s, a1 - s, y0 + h * 0.5 - 0.025, y0 + h * 0.5 + 0.025, d + 0.01, c.sash);
    if (w > 1.5) for (let k = 1; k < 3; k++) f.rect('wall', a0 + w * k / 3 - 0.03, a0 + w * k / 3 + 0.03, y0, y1, d, c.sash);
  } else if (type === 'ribbon') {
    const n = Math.max(2, Math.round(w / 0.95));
    for (let k = 1; k < n; k++) f.rect('wall', a0 + w * k / n - 0.022, a0 + w * k / n + 0.022, y0, y1, d, c.sash);
  } else if (type === 'multi') {
    const n = Math.max(2, Math.round(w / 0.5)), r = Math.max(2, Math.round(h / 0.55));
    for (let k = 1; k < n; k++) f.rect('wall', a0 + w * k / n - 0.014, a0 + w * k / n + 0.014, y0, y1, d, c.sash);
    for (let k = 1; k < r; k++) f.rect('wall', a0, a1, y0 + h * k / r - 0.014, y0 + h * k / r + 0.014, d, c.sash);
  } else if (type === 'french') {
    f.rect('wall', (a0 + a1) / 2 - 0.03, (a0 + a1) / 2 + 0.03, y0, y1, d, c.sash);
    for (let k = 1; k < 4; k++) f.rect('wall', a0, a1, y0 + h * k / 4 - 0.012, y0 + h * k / 4 + 0.012, d, c.sash);
  }
  // sill, and a head moulding over all but the strip windows
  f.box('wall', a0 - 0.06, a1 + 0.06, y0 - 0.07, y0, -depth, 0.06, c.trim, PAT.plain, 'bottom');
  if (type !== 'ribbon' && type !== 'plain') f.box('wall', a0 - 0.1, a1 + 0.1, y1, y1 + 0.11, 0, 0.05, c.trim, PAT.plain, 'bottom');
}

/** Paint sets (sRGB). pane: glass by day; blind: a lit room's blind by day. */
const paint = (o) => { const c = {}; for (const [k, v] of Object.entries(o)) c[k] = rgb(v); c.reveal = tone(c.wall, 0.78); c.pane = rgb('#3d4a55'); c.blind = rgb('#8e949a'); c.rail = rgb('#1b1d1f'); c.door = c.door ?? rgb('#5a4130'); c.garage = c.garage ?? tone(c.trim, 0.86); return c; };

/**
 * The houses: id, address, side (+1 north), and how the front is built.
 * pat wall pattern; win window type; col metres per window column; bay 'angled' | 'box' | null; roof 'flat' | 'mansard'
 * | 'tile' | 'slate'; balcony floors with a balcony; cornice depth; belt courses; awn awning roofs over the bays.
 */
export const HOUSES = Object.freeze([
  { id: '201006.0009299', addr: 1090, side: 1, paint: { wall: '#d6d3c9', trim: '#f1efe8', sash: '#f3f1ea', base: '#b3aea2', roof: '#8c8a84' }, pat: PAT.stucco, win: 'ribbon', col: 4.2, winW: 3.0, cornice: 0.25, belt: true, deck: true },
  { id: '201006.0016872', addr: 1070, side: 1, paint: { wall: '#aeb0ad', trim: '#d9d9d4', sash: '#e9e9e4', base: '#8f8a80', roof: '#77766f' }, pat: PAT.stucco, win: 'ribbon', col: 4.6, winW: 3.4, cornice: 0.5, brickBase: true },
  { id: '201006.0038369', addr: 1050, side: 1, paint: { wall: '#b89f55', trim: '#e9dfbf', sash: '#2a2b2a', base: '#a08a4a', roof: '#3b3d42' }, pat: PAT.stucco, win: 'french', col: 2.6, winW: 1.15, roof: 'mansard', shutters: '#2f3330', cornice: 0.3 },
  { id: '201006.0032105', addr: 1040, side: 1, paint: { wall: '#7fa6de', trim: '#27457f', sash: '#f1f1f4', base: '#6d95cf', roof: '#5a6068', garage: '#dfe6f2' }, pat: PAT.timber, win: 'multi', col: 3.3, winW: 2.3, cornice: 0.2, bougainvillea: true, conservatory: true },
  { id: '201006.0017533', addr: 1032, side: 1, paint: { wall: '#e4dac0', trim: '#f4eedd', sash: '#ffffff', base: '#cbbf9f', roof: '#8d8a80' }, pat: PAT.stucco, win: 'sash', col: 3.4, winW: 1.5, balcony: [1], cornice: 0.3, belt: true },
  { id: '201006.0093585', addr: 1028, side: 1, paint: { wall: '#d9b98c', trim: '#f0e3c8', sash: '#5a3a28', base: '#c2a47a', roof: '#a8563a' }, pat: PAT.stucco, win: 'sash', col: 3.0, winW: 1.3, roof: 'tile' },
  { id: '201006.0020805', addr: 1018, side: 1, paint: { wall: '#5d4a3a', trim: '#efe9da', sash: '#f4f0e6', base: '#4c3d31', roof: '#44464b' }, pat: PAT.shingle, win: 'sash', col: 3.2, winW: 1.5, roof: 'slate', bay: 'box' },
  { id: '201006.0031502', addr: 1000, side: 1, paint: { wall: '#ece6d6', trim: '#ffffff', sash: '#ffffff', base: '#d5cfbf', roof: '#55585e' }, pat: PAT.stucco, win: 'french', col: 2.8, winW: 1.3, roof: 'slate', shutters: '#39443c', cornice: 0.35 },
  { id: '201006.0067998', addr: 1099, side: -1, paint: { wall: '#e6e3dc', trim: '#f7f5ef', sash: '#ffffff', base: '#c4beb1', roof: '#84827c' }, pat: PAT.siding, win: 'sash', col: 4.0, winW: 1.2, bay: 'angled', cornice: 0.55, belt: true },
  { id: '201006.0046886', addr: 1083, side: -1, paint: { wall: '#c5d1da', trim: '#f2f4f5', sash: '#ffffff', base: '#a9b3ba', roof: '#6d6f73' }, pat: PAT.siding, win: 'sash', col: 3.3, winW: 1.3, bay: 'box', cornice: 0.45 },
  { id: '201006.0021655', addr: 1075, side: -1, paint: { wall: '#d8c8a6', trim: '#f1e8d2', sash: '#f6f1e4', base: '#b9a987', roof: '#3f4145' }, pat: PAT.stucco, win: 'sash', col: 3.4, winW: 1.5, cornice: 0.4, belt: true },
  { id: '201006.0157808', addr: 1069, side: -1, paint: { wall: '#bdb8ab', trim: '#dcd8cc', sash: '#f1efe8', base: '#a5a093', roof: '#9a8a70' }, pat: PAT.stucco, win: 'sash', col: 3.2, winW: 1.4, garageOnly: true, deck: true },
  { id: '201006.0150617', addr: 1067, side: -1, paint: { wall: '#cdc6b5', trim: '#ece7d9', sash: '#2e3134', base: '#aca594', roof: '#7b7a74' }, pat: PAT.stucco, win: 'ribbon', col: 4.4, winW: 3.2, cornice: 0.5 },
  { id: '201006.0020610', addr: 1055, side: -1, paint: { wall: '#dfa28c', trim: '#f3dccf', sash: '#fbf6ee', base: '#c58b76', roof: '#8d6a58' }, pat: PAT.stucco, win: 'ribbon', col: 4.6, winW: 3.3, balcony: [2], deck: true, cornice: 0.3 },
  { id: '201006.0033339', addr: 1045, side: -1, paint: { wall: '#b4b7b9', trim: '#e3e4e2', sash: '#f4f4f1', base: '#96999a', roof: '#6f7072' }, pat: PAT.stucco, win: 'multi', col: 3.5, winW: 2.2, bay: 'angled', cornice: 0.4 },
  { id: '201006.0080952', addr: 1037, side: -1, paint: { wall: '#eeeeea', trim: '#ffffff', sash: '#30363b', base: '#cfcfca', roof: '#8a8a86' }, pat: PAT.stucco, win: 'ribbon', col: 4.8, winW: 3.6, cornice: 0.3, balcony: [3] },
  { id: '201006.0015325', addr: 1027, side: -1, paint: { wall: '#e3b4a8', trim: '#f6e3db', sash: '#ffffff', base: '#c79a8e', roof: '#7d7b77' }, pat: PAT.stucco, win: 'ribbon', col: 4.6, winW: 3.5, cornice: 0.25, belt: true },
  { id: '201006.0042184', addr: 1015, side: -1, paint: { wall: '#a59c78', trim: '#d9d2b4', sash: '#f1eedf', base: '#8a8263', roof: '#6c6a62', awn: '#8a4a36' }, pat: PAT.stucco, win: 'sash', col: 3.7, winW: 1.7, bay: 'box', awn: true, balcony: [1, 2, 3], cornice: 0.3 },
  { id: '201006.0078342', addr: 1001, side: -1, paint: { wall: '#a9b3a4', trim: '#cfd6c9', sash: '#e9ece4', base: '#8e9889', roof: '#74766f' }, pat: PAT.stucco, win: 'multi', col: 4.1, winW: 2.6, balcony: [1, 2, 3], cornice: 0.2, belt: true },
]);

const inRing = (x, z, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };

/**
 * One house into the meshers m = { wall, roof, glass, metal, planting }. rec: the city record { footprint, topY };
 * others: the neighbouring records (a wall against one gets no windows).
 */
export function buildHouse(m, spec, rec, ground, others = []) {
  const c = paint(spec.paint), ring = rec.footprint, n = ring.length;
  const seedBase = Number(spec.addr);
  const g = (x, z) => ground(x, z) + ROAD_LIFT;
  // (spec.street: a unit vector [x, z] from the house to its street, for a house off this block: Culebra Terrace)
  const streetward = spec.street ?? [-spec.side * NORTH[0], -spec.side * NORTH[1]];
  // the storeys are level through the house: the first floor is half a metre over the highest ground at the front
  let frontHigh = -Infinity, low = Infinity;
  const edges = ring.map((a, i) => {
    const b = ring[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
    let nx = tz, nz = -tx;
    if (inRing((a[0] + b[0]) / 2 + nx * 0.2, (a[1] + b[1]) / 2 + nz * 0.2, ring)) { nx = -nx; nz = -nz; }
    const facing = nx * streetward[0] + nz * streetward[1];
    const [mu] = toUV((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    // a corner house also fronts the cross street
    const cross = !spec.street && ((mu < 12 && nx * ALONG[0] + nz * ALONG[1] < -0.8) || (mu > 132 && nx * ALONG[0] + nz * ALONG[1] > 0.8));
    const mx = (a[0] + b[0]) / 2 + nx * 0.9, mz = (a[1] + b[1]) / 2 + nz * 0.9;
    const party = others.some((o) => inRing(mx, mz, o.footprint));
    const gs = [0, 0.25, 0.5, 0.75, 1].map((t) => g(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    low = Math.min(low, ...gs);
    const corner = (spec.alsoFront ?? []).some(([vx, vz]) => nx * vx + nz * vz > 0.75);   // (a Culebra Terrace house at a cross street)
    return { a, b, L, tx, tz, nx, nz, front: facing > 0.75 || cross || corner, party, gs, gMin: Math.min(...gs), gMax: Math.max(...gs) };
  });
  for (const e of edges) if (e.front && e.nx * streetward[0] + e.nz * streetward[1] > 0.75) frontHigh = Math.max(frontHigh, e.gMax);
  if (!Number.isFinite(frontHigh)) frontHigh = Math.max(...edges.map((e) => e.gMax));
  const top = rec.topY + ROAD_LIFT, mans = spec.roof === 'mansard' ? 2.9 : 0, pitched = spec.roof === 'tile' || spec.roof === 'slate';
  const R = top - (pitched ? 2.0 : 0.5) - mans;                // top of the walls' storeys
  const F0 = Math.min(frontHigh + 0.55, R - 2.9);
  const nF = spec.garageOnly ? 1 : Math.max(1, Math.round((R - F0) / 3.05)), fh = (R - F0) / nF;
  const wallTop = pitched || mans ? R : top;
  const yb = low - 1.2;
  const groundAt = (e, a) => { const t = Math.max(0, Math.min(1, a / e.L)) * 4, i = Math.min(3, Math.floor(t)); return e.gs[i] + (e.gs[i + 1] - e.gs[i]) * (t - i); };
  const lit = (k) => { const h = hash(seedBase, k); return h < 0.36 ? 1 + hash(seedBase, k, 9) * 0.99 : 0; };
  let winId = 0, doorDone = false;

  edges.forEach((e, ei) => {
    const f = new Face(m, e.a[0], e.a[1], e.tx, e.tz, e.nx, e.nz, e.L);
    const holes = [], units = [];
    if (e.front && e.L >= 1.5) {
      const cols = Math.max(1, Math.round(e.L / spec.col)), cw = e.L / cols;
      const ww = Math.min(spec.winW, cw - 0.7);
      for (let ci = 0; ci < cols; ci++) {
        const ca = cw * (ci + 0.5), base = F0 - groundAt(e, ca);
        const bayHere = spec.bay && e.L >= 4.4 && cw >= 3;
        // the storey under the first floor: a garage door where it is tall enough, a small window otherwise
        if (base > 2.45 && cw > 3.0) {
          const g0 = groundAt(e, ca) + 0.04, gw = Math.min(2.7, cw - 0.6);
          holes.push([ca - gw / 2, ca + gw / 2, yb, g0 + 2.15]);
          f.rect('wall', ca - gw / 2, ca + gw / 2, yb, g0 + 2.15, -0.22, c.garage, PAT.panel);
          f.box('wall', ca - gw / 2 - 0.1, ca + gw / 2 + 0.1, g0 + 2.15, g0 + 2.3, -0.22, 0.05, c.trim, PAT.plain);
        } else if (base > 1.9) {
          const y0 = F0 - 1.45; holes.push([ca - 0.5, ca + 0.5, y0, y0 + 0.8]); units.push([ca - 0.5, ca + 0.5, y0, y0 + 0.8, 'sash']);
        }
        for (let fl = 0; fl < nF; fl++) {
          const y0 = F0 + fl * fh;
          // the door: on the widest front at its uphill end; at the walk where the first floor stands high over it
          if (!doorDone && fl === 0 && e.L > 4 && !spec.garageOnly && ((e.gs[0] > e.gs[4]) ? ci === 0 : ci === cols - 1) && !bayHere) {
            doorDone = true;
            const drop = y0 - groundAt(e, ca), d0 = drop > 0.75 ? groundAt(e, ca) + 0.12 : y0;
            holes.push([ca - 0.6, ca + 0.6, d0, d0 + 2.3]);
            f.rect('wall', ca - 0.6, ca + 0.6, d0, d0 + 2.3, -0.25, c.door, PAT.panel);
            f.rect('glass', ca - 0.36, ca + 0.36, d0 + 1.3, d0 + 2.0, -0.23, c.pane, PAT.plain, lit(900 + ei));
            f.box('wall', ca - 0.78, ca + 0.78, d0 + 2.3, d0 + 2.48, -0.25, 0.14, c.trim, PAT.plain);
            f.box('wall', ca - 0.9, ca + 0.9, d0 - 0.5, d0, 0, 0.9, c.base, PAT.concrete, 'bottom');
            if (drop > 0.75) {
              if (drop < 1.9) continue;             // the door reaches into this storey: no window over it
            } else continue;
          }
          if (bayHere && fl >= (spec.bayFrom ?? 0)) continue;   // the bay carries this column's windows
          const sill = spec.win === 'french' ? 0.25 : spec.win === 'ribbon' ? 0.95 : 0.8, head = fh - (spec.win === 'french' ? 0.5 : 0.42);
          holes.push([ca - ww / 2, ca + ww / 2, y0 + sill, y0 + head]);
          units.push([ca - ww / 2, ca + ww / 2, y0 + sill, y0 + head, spec.win]);
          if (spec.shutters) for (const s of [-1, 1]) f.box('wall', ca + s * (ww / 2 + 0.05) - (s < 0 ? 0.42 : 0), ca + s * (ww / 2 + 0.05) + (s > 0 ? 0.42 : 0), y0 + sill, y0 + head, 0, 0.04, rgb(spec.shutters), PAT.siding, 'bottom');
          if (spec.balcony?.includes(fl) && ci === (e.gs[0] > e.gs[4] ? cols - 1 : 0)) {
            const b0 = ca - cw / 2 + 0.25, b1 = ca + cw / 2 - 0.25;
            f.box('wall', b0, b1, y0 - 0.12, y0 + 0.05, 0, 1.15, c.trim, PAT.stucco);
            f.box('metal', b0, b1, y0 + 1.0, y0 + 1.05, 1.08, 1.14, c.rail, 0, 'bottom');
            for (let a = b0 + 0.05; a < b1; a += 0.3) f.box('metal', a - 0.014, a + 0.014, y0 + 0.05, y0 + 1.0, 1.09, 1.12, c.rail, 0, 'top bottom');
            for (const a of [b0, b1 - 0.04]) f.box('metal', a, a + 0.04, y0 + 0.05, y0 + 1.05, 0, 1.14, c.rail, 0, 'bottom');
          }
        }
        if (bayHere) bay(f, ca, cw, c, spec, F0 + (spec.bayFrom ?? 0) * fh, R - 0.25, fh, nF - (spec.bayFrom ?? 0), () => lit(winId++));
      }
      // the base storey in its own colour, belt courses and the cornice
      f.box('wall', 0, e.L, yb, F0 - 0.05, 0, 0.05, c.base, spec.brickBase ? PAT.brick : PAT.stucco, 'bottom');
      // strip windows sit between two bands that run the width of the front
      if (spec.win === 'ribbon') for (let fl = 0; fl < nF; fl++) { f.box('wall', 0, e.L, F0 + fl * fh + 0.80, F0 + fl * fh + 0.95, 0, 0.07, c.trim, PAT.plain); f.box('wall', 0, e.L, F0 + fl * fh + fh - 0.42, F0 + fl * fh + fh - 0.30, 0, 0.09, c.trim, PAT.plain); }
      if (spec.belt) for (let fl = 0; fl <= nF; fl += Math.max(1, nF - 1)) f.box('wall', 0, e.L, F0 + fl * fh - 0.12, F0 + fl * fh + 0.04, 0, 0.07, c.trim, PAT.plain, 'bottom');
      if (spec.cornice && !pitched && !mans) {
        f.box('wall', -0.05, e.L + 0.05, R - 0.1, R + 0.12, 0, spec.cornice, c.trim, PAT.plain);
        f.box('wall', -0.05, e.L + 0.05, R - 0.42, R - 0.1, 0, spec.cornice * 0.45, tone(c.trim, 0.94), PAT.plain, 'top');
      }
    } else if (!e.party && e.L >= 3.2) {
      // sides and backs that stand free: plain windows for the air and the side streets
      const cols = Math.max(1, Math.floor(e.L / 4.2)), cw = e.L / cols;
      for (let ci = 0; ci < cols; ci++) for (let fl = 0; fl < nF; fl++) {
        if (hash(seedBase, ei, ci, fl) < 0.3) continue;
        const ca = cw * (ci + 0.5), y0 = F0 + fl * fh + 0.9, y1 = F0 + fl * fh + fh - 0.5;
        holes.push([ca - 0.6, ca + 0.6, y0, y1]); units.push([ca - 0.6, ca + 0.6, y0, y1, spec.street ? 'sash' : 'plain']);   // (seen up close from Culebra Terrace: framed)
      }
    }
    f.wall(0, e.L, yb, wallTop, holes, c.wall, spec.pat);
    for (const [a0, a1, y0, y1, type] of units) {
      if (type === 'plain') { f.rect('glass', a0, a1, y0, y1, -0.1, c.pane, PAT.plain, lit(winId++)); f.box('wall', a0 - 0.05, a1 + 0.05, y0 - 0.06, y0, -0.1, 0.04, c.trim, PAT.plain, 'bottom'); }
      else windowUnit(f, a0, a1, y0, y1, c, type, lit(winId++));
    }
  });

  roof(m, spec, c, ring, edges, { top, R, mans, pitched, seedBase });
  if (spec.bougainvillea) bougainvillea(m, edges.filter((e) => e.front && e.L > 4)[0], F0, R, seedBase);
  return { F0, R, nF, top };
}

/** A bay standing 0.75 m out of a front: its own windows on the front and the cheeks, a cap, and an awning roof if asked. */
function bay(f, ca, cw, c, spec, y0, y1, fh, floors, lit) {
  const w = Math.min(3.2, cw - 0.8), d = 0.75, cut = spec.bay === 'angled' ? 0.62 : 0;
  const a0 = ca - w / 2, a1 = ca + w / 2;
  const sub = (p, q) => { const L = Math.hypot(q[0] - p[0], q[2] - p[2]), tx = (q[0] - p[0]) / L, tz = (q[2] - p[2]) / L; return new Face(f.m, p[0], p[2], tx, tz, tz, -tx, L); };
  const pts = [f.pt(a0, 0, 0), f.pt(a0 + cut, 0, d), f.pt(a1 - cut, 0, d), f.pt(a1, 0, 0)];
  const faces = [sub(pts[0], pts[1]), sub(pts[1], pts[2]), sub(pts[2], pts[3])];
  // cheeks face outward from the bay's middle
  const mid = f.pt(ca, 0, d / 2);
  for (const s of faces) { const cx = s.ox + s.tx * s.length / 2, cz = s.oz + s.tz * s.length / 2; if ((cx - mid[0]) * s.nx + (cz - mid[2]) * s.nz < 0) { s.nx = -s.nx; s.nz = -s.nz; } }
  faces.forEach((s, k) => {
    const holes = [], units = [];
    for (let fl = 0; fl < floors; fl++) {
      const b = y0 + fl * fh + 0.75, t = y0 + fl * fh + fh - 0.42;
      if (k === 1) { const ww = Math.min(spec.winW, s.length - 0.35); holes.push([s.length / 2 - ww / 2, s.length / 2 + ww / 2, b, t]); units.push([s.length / 2 - ww / 2, s.length / 2 + ww / 2, b, t]); }
      else if (s.length > 0.8) { holes.push([0.14, s.length - 0.14, b, t]); units.push([0.14, s.length - 0.14, b, t]); }
    }
    s.wall(0, s.length, y0, y1, holes, c.wall, spec.pat);
    for (const [u0, u1, b, t] of units) windowUnit(s, u0, u1, b, t, c, k === 1 ? spec.win : 'sash', lit(), 0.1);
    for (let fl = 0; fl <= floors; fl++) s.box('wall', 0, s.length, y0 + fl * fh - 0.08, y0 + fl * fh + 0.06, 0, 0.05, c.trim, PAT.plain, 'bottom left right');
  });
  // floor and cap
  const P = (i, y) => [pts[i][0], y, pts[i][2]];
  f.m.wall.quadFacing(P(0, y0), P(1, y0), P(2, y0), P(3, y0), tone(c.trim, 0.8), [0, -1, 0]);
  if (spec.awn) {
    const ac = rgb(spec.paint.awn), ridge = (i) => { const q = f.pt(i === 0 ? a0 : a1, y1 + 0.55, 0); return q; };
    f.m.roof.quadFacing(P(1, y1), P(2, y1), ridge(1), ridge(0), ac, [f.nx, 0.6, f.nz], PAT.shingle);
    f.m.roof.tri(P(0, y1), P(1, y1), ridge(0), ac, PAT.shingle); f.m.roof.tri(P(2, y1), P(3, y1), ridge(1), ac, PAT.shingle);
    f.m.roof.tri(P(1, y1), P(0, y1), ridge(0), ac, PAT.shingle); f.m.roof.tri(P(3, y1), P(2, y1), ridge(1), ac, PAT.shingle);
  } else f.m.wall.quadFacing(P(0, y1), P(1, y1), P(2, y1), P(3, y1), c.trim, [0, 1, 0]);
}

/** Ring moved toward its middle by a factor (roof slopes), at height y. */
const shrink = (ring, k, y) => { const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length; return ring.map(([x, z]) => [cx + (x - cx) * k, y, cz + (z - cz) * k]); };
/** A level cap over a ring of [x, y, z] points (any outline), facing up. */
const fanCap = (mesher, pts, col, pat) => {
  const tris = T.ShapeUtils.triangulateShape(pts.map((p) => new T.Vector2(p[0], p[2])), []);
  for (const [i, j, k] of tris) mesher.quadFacing(pts[i], pts[j], pts[k], pts[k], col, [0, 1, 0], pat, [[pts[i][0], pts[i][2]], [pts[j][0], pts[j][2]], [pts[k][0], pts[k][2]], [pts[k][0], pts[k][2]]]);
};

function roof(m, spec, c, ring, edges, { top, R, mans, pitched, seedBase }) {
  const at = (y) => ring.map(([x, z]) => [x, y, z]);
  const slopes = (lo, hi, col, pat) => { for (let i = 0; i < lo.length; i++) { const j = (i + 1) % lo.length, e = edges[i]; m.roof.quadFacing(lo[i], lo[j], hi[j], hi[i], col, [e.nx, 0.7, e.nz], pat); } };
  if (mans) {
    // the mansard: slate slopes up from a moulded eave to a flat top, with arched dormers on the fronts
    const eave = at(R), topRing = shrink(ring, 0.86, R + mans);
    edges.forEach((e, i) => { const f = new Face(m, e.a[0], e.a[1], e.tx, e.tz, e.nx, e.nz, e.L); f.box('wall', -0.2, e.L + 0.2, R - 0.25, R + 0.1, 0, 0.35, c.trim, PAT.plain); });
    slopes(eave, topRing, c.roof, PAT.slate);
    fanCap(m.roof, topRing, tone(c.roof, 0.9), PAT.gravel);
    for (const e of edges) {
      if (!e.front || e.L < 3) continue;
      const f = new Face(m, e.a[0], e.a[1], e.tx, e.tz, e.nx, e.nz, e.L), cols = Math.max(1, Math.round(e.L / spec.col)), cw = e.L / cols;
      for (let ci = 0; ci < cols; ci++) {
        const ca = cw * (ci + 0.5), y0 = R + 0.45, y1 = R + 2.05;
        f.box('wall', ca - 0.62, ca + 0.62, y0 - 0.1, y1 + 0.18, -0.6, 0.12, c.trim, PAT.plain, 'bottom', c.roof);
        f.rect('glass', ca - 0.45, ca + 0.45, y0 + 0.1, y1, 0.13, c.pane, PAT.plain, hash(seedBase, ci, 77) < 0.4 ? 1.4 : 0);
        f.rect('wall', ca - 0.03, ca + 0.03, y0 + 0.1, y1, 0.14, c.sash);
      }
    }
  } else if (pitched) {
    // a hipped roof over a small eave: clay barrel tile or slate
    const eave = shrink(ring, 1.06, R), ridge = shrink(ring, 0.3, R + 2.0), pat = spec.roof === 'tile' ? PAT.tile : PAT.slate;
    slopes(eave, ridge, c.roof, pat);
    fanCap(m.roof, ridge, tone(c.roof, 0.92), pat);
    const under = at(R - 0.02); for (let i = 0; i < under.length; i++) { const j = (i + 1) % under.length; m.wall.quadFacing(eave[i], eave[j], under[j], under[i], c.trim, [0, -1, 0]); }
  } else {
    // flat: gravel behind a parapet with a coping, and what stands on such roofs (a stair house, vents, a deck)
    const cap = shrink(ring, 1, top - 0.45), inner = shrink(ring, 0.95, top), innerLow = shrink(ring, 0.95, top - 0.45), outer = at(top);
    fanCap(m.roof, cap, c.roof, PAT.gravel);
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length, e = edges[i];
      m.wall.quadFacing(outer[i], outer[j], inner[j], inner[i], c.trim, [0, 1, 0]);
      m.wall.quadFacing(inner[i], inner[j], innerLow[j], innerLow[i], tone(c.wall, 0.85), [-e.nx, 0, -e.nz], PAT.stucco);
    }
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const put = (dx, dz, w, d, h, col, key = 'wall', pat = PAT.stucco) => { const x = cx + dx, z = cz + dz; if (inRing(x - w / 2, z - d / 2, ring) && inRing(x + w / 2, z + d / 2, ring) && inRing(x - w / 2, z + d / 2, ring) && inRing(x + w / 2, z - d / 2, ring)) m[key].box(x - w / 2, x + w / 2, top - 0.45, top - 0.45 + h, z - d / 2, z + d / 2, col, pat, 'bottom', tone(col, 0.9)); };
    const r = (k) => hash(seedBase, k, 31) - 0.5;
    put(r(1) * 4, r(2) * 5, 2.6, 3.2, 2.4, tone(c.wall, 0.95));
    put(r(3) * 6, r(4) * 8, 1.1, 1.1, 0.5, rgb('#9aa3a8'), 'metal', 0);
    put(r(5) * 6, r(6) * 8, 0.7, 0.7, 1.3, rgb('#7d5a4a'), 'wall', PAT.brick);
    if (spec.deck) put(r(7) * 3, r(8) * 3 + spec.side * 3, 5.2, 4.2, 0.12, rgb('#9a7b58'), 'wall', PAT.siding);
    if (spec.conservatory) {
      // 1040's roof room: a glazed frame in the house's blue
      const w = 4.6, d = 3.6, y = top - 0.45, x0 = cx - w / 2, z0 = cz - d / 2 - spec.side * NORTH[1] * 3.5, frame = rgb('#27457f');
      if (inRing(x0, z0, ring) && inRing(x0 + w, z0 + d, ring)) {
        m.glass.box(x0, x0 + w, y, y + 2.5, z0, z0 + d, rgb('#6f8fb5'), PAT.plain, 'bottom');
        for (const [bx0, bx1, bz0, bz1] of [[x0, x0 + 0.1, z0, z0 + 0.1], [x0 + w - 0.1, x0 + w, z0, z0 + 0.1], [x0, x0 + 0.1, z0 + d - 0.1, z0 + d], [x0 + w - 0.1, x0 + w, z0 + d - 0.1, z0 + d]]) m.wall.box(bx0 - 0.02, bx1 + 0.02, y, y + 2.55, bz0 - 0.02, bz1 + 0.02, frame);
        m.wall.box(x0 - 0.05, x0 + w + 0.05, y + 2.45, y + 2.58, z0 - 0.05, z0 + d + 0.05, frame);
        for (let k = 1; k < 4; k++) m.wall.box(x0 + w * k / 4 - 0.04, x0 + w * k / 4 + 0.04, y, y + 2.5, z0 - 0.03, z0 + d + 0.03, frame);
      }
    }
  }
}

/** The bougainvillea over 1040's front: masses of magenta bracts climbing from the door to the roof. */
function bougainvillea(m, e, F0, R, seed) {
  if (!e) return;
  const f = new Face(m, e.a[0], e.a[1], e.tx, e.tz, e.nx, e.nz, e.L);
  const col = ['#c8328f', '#d94aa6', '#b6297f', '#dc5cae'];
  // the vine starts at the uphill end, thickens over the middle storeys and spills along the eaves
  const up = e.gs[0] > e.gs[4] ? 0 : 1, at = (t) => (up ? 1 - t : t) * e.L;
  // a continuous mass: thick over the upper storeys at the uphill end, a band under the eaves, a spill down the wall
  const H = R - F0, mass = (t, h) => {
    const column = Math.exp(-Math.pow((t - 0.14) / 0.13, 2)) * (h > 0.16 ? 1 : 0), eaves = Math.exp(-Math.pow((h - 0.93) / 0.11, 2)) * (t < 0.9 ? 1 : 0);
    const spill = Math.exp(-Math.pow((t - 0.2 - (1 - h) * 0.55) / 0.14, 2)) * (h > 0.4 ? 1 : 0);
    return Math.max(column, eaves, spill);
  };
  for (let i = 0; i <= Math.ceil(e.L / 0.62); i++) for (let j = 0; j <= Math.ceil(H / 0.62); j++) {
    const t = Math.min(1, (i + (hash(seed, i, j, 1) - 0.5) * 0.6) * 0.62 / e.L), h = Math.min(1.04, (j + (hash(seed, i, j, 2) - 0.5) * 0.6) * 0.62 / H), k = mass(t, h);
    if (k < 0.42 + 0.25 * hash(seed, i, j, 3)) continue;
    const r = 0.46 + 0.3 * k * hash(seed, i, j, 4) + 0.14 * k;
    (m.blobs ??= []).push({ p: f.pt(at(t), F0 + H * h, 0.12 + 0.3 * k + 0.12 * hash(seed, i, j, 5)), s: [r * 1.3, r * 1.0, r * 0.52], c: col[(i * 3 + j) % col.length], k: 0.9 + 0.2 * hash(seed, i, j, 6) });
  }
  // the trunk
  m.wall.tube(f.pt(at(0.06), F0 - 2.2, 0.25), f.pt(at(0.14), F0 + (R - F0) * 0.3, 0.3), 0.09, rgb('#5a4a3c'), 5, PAT.bark);
}

/** The far tier of a house: its outline as a block with its wall and roof colours. */
export function buildHouseFar(far, spec, rec, ground) {
  const c = paint(spec.paint), ring = rec.footprint, n = ring.length;
  const low = Math.min(...ring.map(([x, z]) => ground(x, z))) - 1, top = rec.topY;
  for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; let nx = b[1] - a[1], nz = -(b[0] - a[0]); if (inRing((a[0] + b[0]) / 2 + nx * 0.01, (a[1] + b[1]) / 2 + nz * 0.01, ring)) { nx = -nx; nz = -nz; } far.quadFacing([a[0], low, a[1]], [b[0], low, b[1]], [b[0], top, b[1]], [a[0], top, a[1]], tone(c.wall, 0.92), [nx, 0, nz]); }
  fanCap(far, ring.map(([x, z]) => [x, top, z]), c.roof, 0);
}
