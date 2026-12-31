// harbor-grade's model: where the Marina harbor promenades, walkways, sea walls and lots are, how
// high each surface stands, and the one grade every consumer reads (drawn mesh, tyre contact,
// walkers, collision railing, the harbor's boats and the sim's own ground). Pure and
// deterministic: no three.js, DOM, network, clock or Math.random.
//
// Heights, in the conventions of curbs.mjs (all relative to the collider ground, meshGroundHeight):
//  - a deck (promenade or walkway) stands DECK_LIFT (0.385 m) above the ground, like the top of the
//    route's raised sidewalk strip: tyre contact on it is CURB_HEIGHT (0.16 m), the same as a curb;
//  - a lot stands LOT_LIFT (0.20 m) above the ground, the road ribbon's height: contact 0;
//  - a deck never sags below its land edge's level K: deckTop = max(ground, K) + DECK_LIFT. K is the
//    ground where the deck meets the street kerb or the lot edge, smoothed along the wall, so the
//    deck is flat to the wall even where the ground lattice slopes down into the water;
//  - in front of a wall the drawn bank is pushed down to WATER_FLOOR, so the water meets the wall.
import {pierCut,pierFloor} from './scott-pier.mjs';
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { meshGroundHeight, meshGroundReader, pointInPolygon, heightOnField, groundWater, setHeight, cellKey as worldCellKey } from '../../src/sim/world.ts';
import { TILE_SIZE_M } from '../../src/geo/project.ts';
import { CURB_HEIGHT, CURB_BASE_LIFT, CURB_WIDTH } from '../curbs.mjs';
import { runSteps } from '../air-perf/steps.mjs';
import { GANGWAYS } from '../harbor/layout.mjs';
import { SITES, LOTS } from './sites.mjs';
import coastal from '../landscape/surfaces.json' with { type: 'json' };

/** Lawns the grade never reshapes (the coastal ground's meadows, Little Marina Green among them). */
const KEEP = coastal.flatMap((site) => site.areas.filter((a) => a.kind === 'meadow').map((a) => a.ring));

/** Deck top above the collider ground: the raised sidewalk's top (curbs.mjs). */
export const DECK_LIFT = CURB_BASE_LIFT + CURB_HEIGHT;
/** Lot top above the collider ground: the road ribbon's height. */
export const LOT_LIFT = 0.2;
/** The drawn ground in front of a wall is pushed to at most this height (below the water at 0). */
export const WATER_FLOOR = -1.4;
/** The wall face runs down to this height, well under the water plane. */
export const WALL_FOOT = -2.4;
/** How far in front of a wall the drawn bank is lowered, metres (covers one 10 m lattice cell diagonal). */
export const BANK_BAND = 15;
/** Station spacing along a wall, metres. */
export const STATION_M = 1;
/** Coping: width on the deck and the nose overhang past the wall face, metres. */
export const COPING = Object.freeze({ width: 0.5, nose: 0.06, rise: 0.035, depth: 0.28 });
/** Railing: centre line inset from the wall face, post spacing, height; collision circles. */
export const RAIL = Object.freeze({ inset: 0.32, postSpacing: 1.9, height: 1.07, radius: 0.22, circleSpacing: 0.42, gate: 1.7 });
/** Painted stalls: divider spacing, length, line width (metres). */
export const STALL = Object.freeze({ pitch: 2.7, depth: 5.0, line: 0.1 });
/** Gangway landings: added where a photographed gangway top lies less than `needed` m inside the wall. */
export const LANDING = Object.freeze({ width: 2.2, needed: 0.3, reach: 0.9, minDepth: 0.6, thickness: 0.35 });
/** Spatial index cell, metres. */
const CELL = 20;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cellKey = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
// (air-perf 3: the wall index's cells by number, not by string: project() runs some 10^5 times while the
// Marina harbor is planned, and the string key was most of its cost)
const segKey = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);
const NO_SEGS = [];

/** Resample a polyline every `step` metres (keeps both ends). */
export function resample(points, step) {
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  const path = makePath(xs, zs), n = Math.max(1, Math.round(path.len / step)), out = [];
  for (let i = 0; i <= n; i++) { const p = pathPoint(path, (path.len * i) / n); out.push([p.x, p.z]); }
  return { points: out, length: path.len };
}

function segHit(ox, oz, dx, dz, ax, az, bx, bz) {
  // Ray (o + s d, s >= 0) against segment a-b: the ray distance s or Infinity.
  const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-9) return Infinity;
  const s = ((ax - ox) * ez - (az - oz) * ex) / den, u = ((ax - ox) * dz - (az - oz) * dx) / den;
  return s >= 0 && u >= -1e-6 && u <= 1 + 1e-6 ? s : Infinity;
}

/** A line in runs of RUN pieces, in their order, each with the box of the points that lie at most `reach` metres from it. */
const RUN = 16;
export function runsOf({ kind, points }, reach) {
  const out = [], room = reach + 0.1;
  for (let from = 1; from < points.length; from += RUN) {
    const to = Math.min(points.length, from + RUN), box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let j = from - 1; j < to; j++) {
      const [x, z] = points[j];
      box[0] = Math.min(box[0], x - room); box[1] = Math.min(box[1], z - room); box[2] = Math.max(box[2], x + room); box[3] = Math.max(box[3], z + room);
    }
    out.push({ kind, points, from, to, box });
  }
  return out;
}

/** The kerb lines (curb strip's road edge) of roads.json edges on one side, as polylines. */
export function kerbLines(roads, ids, side) {
  const byId = new Map(), wanted = new Set(ids), lines = [];
  for (const e of roads.edges) if (wanted.has(e.id)) byId.set(e.id, e);
  for (const id of ids) {
    const e = byId.get(id);
    if (!e) continue;
    const path = makePath(e.points.map((p) => p[0]), e.points.map((p) => p[1])), half = (e.widthM ?? 8) / 2, pts = [];
    // The same chord normal over s-4..s+4 as curbs.mjs curbSample, so the deck meets the strip.
    for (let s = 0; s <= path.len + 1e-6; s += 1) {
      const ss = Math.min(s, path.len), p = pathPoint(path, ss), a = pathPoint(path, Math.max(0, ss - 4)), b = pathPoint(path, Math.min(path.len, ss + 4));
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = (-(b.z - a.z) / L) * side, nz = ((b.x - a.x) / L) * side;
      pts.push([p.x + nx * half, p.z + nz * half]);
    }
    lines.push({ id, points: pts });
  }
  return lines;
}

function smoothArray(values, radius) {
  return values.map((_, i) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(values.length - 1, i + radius); k++) { s += values[k]; n++; }
    return s / n;
  });
}

/** Signed area (positive = counter-clockwise in x,z with +z south as drawn on a map). */
function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; }

/**
 * Build one site: wall stations with tangent, inward normal, deck width, land kind and level K.
 * `ground(x,z)`: the collider ground before grading.
 */
function buildSite(site, roads, ground, lots = []) {
  const { points: wall, length } = resample(site.wall, STATION_M);
  const n = wall.length;
  // Tangents: chord over +-2 stations; inward (land) normal = left of travel = (tz, -tx).
  const tan = wall.map((_, i) => {
    const a = wall[Math.max(0, i - 2)], b = wall[Math.min(n - 1, i + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  });
  const limits = [];
  for (const land of site.land) {
    if (land.kind === 'kerb') for (const k of kerbLines(roads, land.edges, land.side)) limits.push({ kind: 'kerb', id: k.id, points: k.points });
    else limits.push({ kind: 'line', points: land.points });
  }
  // (a line farther away than the deck can be wide changes nothing: each run of a line's pieces is asked only where it can be reached)
  const runs = limits.flatMap((lim) => runsOf(lim, site.maxWidth));
  const raw = wall.map((p, i) => {
    const [tx, tz] = tan[i], nx = tz, nz = -tx;
    let best = Infinity, kind = 'max';
    for (const { kind: of, points: pts, from, to, box } of runs) {
      if (p[0] < box[0] || p[1] < box[1] || p[0] > box[2] || p[1] > box[3]) continue;
      for (let j = from; j < to; j++) {
        const s = segHit(p[0], p[1], nx, nz, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]);
        if (s < best) { best = s; kind = of; }
      }
    }
    return { width: Math.min(best, site.maxWidth), kind: best <= site.maxWidth ? kind : 'max' };
  });
  // Width: light smoothing, then a cap at the local radius on the land side (concave bends).
  let widths = smoothArray(raw.map((r) => r.width), 1);
  const turn = tan.map((t, i) => {
    const a = tan[Math.max(0, i - 3)], b = tan[Math.min(n - 1, i + 3)];
    const cross = a[0] * b[1] - a[1] * b[0], dot = a[0] * b[0] + a[1] * b[1];
    return Math.atan2(cross, dot) / Math.max(1, Math.min(n - 1, i + 3) - Math.max(0, i - 3));
  });
  widths = widths.map((w, i) => {
    // A turn toward the land (to the left: negative cross in this frame) converges the normals.
    const k = -turn[i];
    return k > 1e-4 ? Math.min(w, 0.8 / k) : w;
  });
  const stations = wall.map((p, i) => {
    const [tx, tz] = tan[i], nx = tz, nz = -tx, w = Math.max(1.2, widths[i]);
    return { t: (length * i) / (n - 1), x: p[0], z: p[1], tx, tz, nx, nz, width: w, kind: raw[i].kind, ix: p[0] + nx * w, iz: p[1] + nz * w };
  });
  // Level: at a kerb, the ground there; elsewhere the highest ground within levelProbe metres
  // inland (the plateau behind the lattice's sloping bank). Smoothed over +-6 m along the wall.
  const probe = site.levelProbe ?? 0, levelLot = site.levelLot ? lots.find((l) => l.id === site.levelLot) : null;
  const rawLevel = stations.map((s) => {
    if (s.kind === 'kerb') return ground(s.ix, s.iz);
    if (levelLot) return levelLot.level;
    if (!probe) return ground(s.ix, s.iz);
    // 1 cm per metre of distance keeps a far rise (a lawn mound) from lifting the deck.
    let h = -Infinity;
    for (let d = 0; d <= probe + 1e-6; d += 1) h = Math.max(h, ground(s.ix + s.nx * d, s.iz + s.nz * d) - 0.01 * d);
    return h;
  });
  // At a kerb the level never rises above the local kerb ground, so the deck meets the strip.
  const level = smoothArray(rawLevel, 6).map((v, i) => (stations[i].kind === 'kerb' ? Math.min(v, rawLevel[i]) : v));
  stations.forEach((s, i) => { s.level = level[i]; });
  const ring = [...stations.map((s) => [s.x, s.z]), ...stations.slice().reverse().map((s) => [s.ix, s.iz])];
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  const bbox = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  // Railing gates where a photographed gangway reaches this wall: centred on the wall point nearest
  // the photographed top (within 4 m), with the foot on the water side.
  const gates = [];
  for (const g of GANGWAYS) {
    let best = null;
    for (let i = 1; i < n; i++) {
      const a = stations[i - 1], b = stations[i], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
      const f = clamp(((g.to[0] - a.x) * ex + (g.to[1] - a.z) * ez) / l2, 0, 1), px = a.x + ex * f, pz = a.z + ez * f;
      const dist = Math.hypot(g.to[0] - px, g.to[1] - pz);
      if (!best || dist < best.dist) best = { a, b, f, px, pz, dist };
    }
    if (!best || best.dist > 4) continue;
    const { a, b, f } = best, lerp = (k) => a[k] + (b[k] - a[k]) * f;
    const st = { t: lerp('t'), x: best.px, z: best.pz, nx: lerp('nx'), nz: lerp('nz'), tx: lerp('tx'), tz: lerp('tz'), level: lerp('level') };
    if ((g.from[0] - st.x) * st.nx + (g.from[1] - st.z) * st.nz > 0) continue; // foot on the land side
    // A photographed top short of the wall gets a cast landing out over the water to reach it.
    const dTo = (g.to[0] - st.x) * st.nx + (g.to[1] - st.z) * st.nz;
    const depth = dTo < LANDING.needed ? Math.max(LANDING.minDepth, LANDING.reach - dTo) : 0;
    const gate = { id: g.id, ...st, t0: st.t - RAIL.gate / 2, t1: st.t + RAIL.gate / 2, depth };
    if (depth > 0) {
      const hw = LANDING.width / 2, ox = -st.nx * depth, oz = -st.nz * depth;
      gate.ring = [[st.x - st.tx * hw, st.z - st.tz * hw], [st.x + st.tx * hw, st.z + st.tz * hw], [st.x + st.tx * hw + ox, st.z + st.tz * hw + oz], [st.x - st.tx * hw + ox, st.z - st.tz * hw + oz]];
    }
    gates.push(gate);
  }
  return { id: site.id, basin: site.basin, label: site.label, ends: site.ends, endRail: site.endRail, length, stations, ring, bbox, gates, area: Math.abs(ringArea(ring)) };
}

/** A lot's plateau: the 70th percentile of the ground on a 2 m grid inside its outline. */
function lotLevel(ring, ground) {
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), h = [];
  for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 2)
    for (let z = Math.min(...zs) + 1; z < Math.max(...zs); z += 2) if (pointInPolygon(x, z, ring)) h.push(ground(x, z));
  h.sort((a, b) => a - b);
  return h.length ? h[Math.floor(h.length * 0.7)] : Math.min(...ring.map((p) => ground(p[0], p[1])));
}

function buildLot(lot, ground) {
  const ring = lot.ring.map((p) => [p[0], p[1]]);
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  // Main direction: the longest edge, for the slab frame.
  let best = 0, angle = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > best) { best = L; angle = Math.atan2(b[1] - a[1], b[0] - a[0]); }
  }
  return {
    id: lot.id, label: lot.label, ring, angle, area: Math.abs(ringArea(ring)),
    bbox: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
    entrances: lot.entrances.map((e) => ({ id: e.id, ring: e.ring.map((p) => [p[0], p[1]]) })),
    stalls: (lot.stalls ?? []).map((r) => ({ line: r.line.map((p) => [p[0], p[1]]), toward: [r.toward[0], r.toward[1]] })),
    level: lotLevel(ring, ground),
  };
}

/**
 * The grade model. Options: roads (roads.json, corrected as loadWorld serves it), ground ((x,z) =>
 * collider ground BEFORE gradeHarborWorld; used for the land levels), sites, lots.
 */
export function buildGradeModel(options) { return runSteps(gradeModelSteps(options)); }
/** The same, with a pause after each lot and each wall: the rest of the city comes while one drives (air-perf/steps.mjs). */
export function* gradeModelSteps({ roads, ground, sites = SITES, lots = LOTS }) {
  if (!roads || typeof ground !== 'function') throw TypeError('buildGradeModel needs roads and ground');
  const L = [], S = [];
  for (const lot of lots) { L.push(buildLot(lot, ground)); yield; }
  for (const site of sites) { S.push(buildSite(site, roads, ground, L)); yield; }
  return modelOf(S, L);
}
function modelOf(S, L) {
  // Spatial index of wall segments (for projection) by 20 m cells, padded by the bank band.
  const segs = new Map();
  S.forEach((site, si) => {
    const st = site.stations;
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1], b = st[i], pad = Math.max(BANK_BAND, site.stations[i].width) + 2;
      for (let cx = Math.floor((Math.min(a.x, b.x) - pad) / CELL); cx <= Math.floor((Math.max(a.x, b.x) + pad) / CELL); cx++)
        for (let cz = Math.floor((Math.min(a.z, b.z) - pad) / CELL); cz <= Math.floor((Math.max(a.z, b.z) + pad) / CELL); cz++) {
          const k = segKey(cx, cz);
          if (!segs.has(k)) segs.set(k, []);
          segs.get(k).push([si, i]);
        }
    }
  });
  /**
   * Nearest wall position: {site, i (segment end index), f, t (metres along), d (inland +), level,
   * width, station}. Null when no wall is within the index padding.
   */
  // (air-perf 2: the last answer is kept: drawnGround asks deckAt and then bankAt for the same point,
  // both project it; the start calls it some million times)
  let lastX = NaN, lastZ = NaN, lastP = null;
  function project(x, z) {
    if (x === lastX && z === lastZ) return lastP;
    lastP = projectOnce(x, z); lastX = x; lastZ = z;
    return lastP;
  }
  function projectOnce(x, z) {
    // (air-perf 2026-12-03: the nearest segment kept in scalars, not a new object per candidate;
    // the car and the crowd ask the ground here thousands of times a frame near the Marina harbor)
    let bd = Infinity, bsi = -1, bi = 0, bf = 0, bpx = 0, bpz = 0;
    for (const [si, i] of segs.get(segKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NO_SEGS) {
      const st = S[si].stations, a = st[i - 1], b = st[i];
      const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
      const f = clamp(((x - a.x) * ex + (z - a.z) * ez) / l2, 0, 1);
      const px = a.x + ex * f, pz = a.z + ez * f, dist = Math.hypot(x - px, z - pz);
      if (dist < bd) { bd = dist; bsi = si; bi = i; bf = f; bpx = px; bpz = pz; }
    }
    if (bsi < 0) return null;
    const site = S[bsi], a = site.stations[bi - 1], b = site.stations[bi], f = bf;
    const nx = a.nx + (b.nx - a.nx) * f, nz = a.nz + (b.nz - a.nz) * f;
    const d = (x - bpx) * nx + (z - bpz) * nz;
    const sideSign = d >= 0 ? 1 : -1;
    return {
      site, i: bi, f, t: a.t + (b.t - a.t) * f, d: sideSign * bd,
      level: a.level + (b.level - a.level) * f, width: a.width + (b.width - a.width) * f,
      atEnd: (bi === 1 && f === 0) || (bi === site.stations.length - 1 && f === 1),
    };
  }
  const inBox = (b, x, z, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && z >= b[1] - pad && z <= b[3] + pad;
  /**
   * The site whose deck covers (x,z), with its projection; null elsewhere. The deck is the ribbon
   * from each wall station inland by its width: inside when the nearest wall point is not an end
   * and 0 <= d <= width there; past either end the ribbon's outline decides.
   */
  const landings = S.flatMap((site) => site.gates.filter((g) => g.ring).map((g) => ({ site, gate: g })));
  function deckAt(x, z) {
    const p = project(x, z);
    if (!p) return null;
    if (p.d < 0 && p.d > -LANDING.reach - 3) for (const { site, gate } of landings)
      if (site === p.site && Math.abs(p.t - gate.t) < LANDING.width && pointInPolygon(x, z, gate.ring)) return { ...p, level: gate.level, landing: gate };
    if (!p.atEnd) return p.d >= 0 && p.d <= p.width ? p : null;
    const site = p.site;
    return pointInPolygon(x, z, site.ring) ? { ...p, level: nearestLevel(site, x, z) } : null;
  }
  function nearestLevel(site, x, z) {
    let bd = Infinity, lv = 0;
    for (const s of site.stations) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; lv = s.level; } }
    return lv;
  }
  function lotAt(x, z) {
    for (const lot of L) if (inBox(lot.bbox, x, z) && pointInPolygon(x, z, lot.ring)) return lot;
    return null;
  }
  /** In front of a wall (water side) within the bank band, along the wall's length. */
  function bankAt(x, z) {
    const p = project(x, z);
    if (!p || p.d >= 0 || -p.d > BANK_BAND || p.atEnd) return null;
    return p;
  }
  /** Lot top level at (x,z) for a lot (flat at its plateau where the lattice sags). */
  return { sites: S, lots: L, landings, project, deckAt, lotAt, bankAt };
}

/** The model's ground with a margin past every deck, bank and lattice cell that is asked about: [x0, z0, x1, z1]. */
export function harborBox(model, margin = 60) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { bbox } of [...model.sites, ...model.lots]) { b[0] = Math.min(b[0], bbox[0]); b[1] = Math.min(b[1], bbox[1]); b[2] = Math.max(b[2], bbox[2]); b[3] = Math.max(b[3], bbox[3]); }
  return [b[0] - margin, b[1] - margin, b[2] + margin, b[3] + margin];
}

/**
 * Is (x, z) on any street's pavement (within the half width less 0.3 m of a roads.json edge)? With a box
 * [x0, z0, x1, z1] only for points inside it: the index then holds the few streets there, not the whole city's.
 */
export function streetTest(roads, box = null) {
  // Flat storage: 5 floats per segment (ax, az, dx, dz, hw) and a dense 20 m cell grid in CSR form
  // (start offsets per cell into one Int32Array of segment indices). Same answers as one object per
  // segment in string-keyed arrays, which held about 55 MB for the whole city; this holds about 6 MB.
  const c0 = box ? [Math.floor(box[0] / CELL), Math.floor(box[1] / CELL), Math.floor(box[2] / CELL), Math.floor(box[3] / CELL)] : null;
  const rows = [];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const e of roads.edges) {
    const pts = e.points, hw = (e.widthM ?? 8) / 2;
    for (let j = 1; j < pts.length; j++) {
      const a = pts[j - 1], b = pts[j], ax = a[0], az = a[1], bx = b[0], bz = b[1];
      const sx0 = Math.floor((Math.min(ax, bx) - hw) / CELL), sx1 = Math.floor((Math.max(ax, bx) + hw) / CELL);
      const sz0 = Math.floor((Math.min(az, bz) - hw) / CELL), sz1 = Math.floor((Math.max(az, bz) + hw) / CELL);
      if (c0 && (sx1 < c0[0] || sx0 > c0[2] || sz1 < c0[1] || sz0 > c0[3])) continue;
      rows.push(ax, az, bx - ax, bz - az, hw);
      x0 = Math.min(x0, sx0); x1 = Math.max(x1, sx1); z0 = Math.min(z0, sz0); z1 = Math.max(z1, sz1);
    }
  }
  const seg = Float64Array.from(rows), n = seg.length / 5;
  const W = n ? x1 - x0 + 1 : 0, H = n ? z1 - z0 + 1 : 0;
  const start = new Int32Array(W * H + 1);
  const visit = (k, fn) => {
    const o = k * 5, ax = seg[o], az = seg[o + 1], bx = ax + seg[o + 2], bz = az + seg[o + 3], hw = seg[o + 4];
    for (let cx = Math.floor((Math.min(ax, bx) - hw) / CELL); cx <= Math.floor((Math.max(ax, bx) + hw) / CELL); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - hw) / CELL); cz <= Math.floor((Math.max(az, bz) + hw) / CELL); cz++)
        fn((cz - z0) * W + (cx - x0));
  };
  for (let k = 0; k < n; k++) visit(k, (c) => start[c + 1]++);
  for (let c = 0; c < W * H; c++) start[c + 1] += start[c];
  const fill = start.slice(0, W * H), list = new Int32Array(start[W * H]);
  for (let k = 0; k < n; k++) visit(k, (c) => { list[fill[c]++] = k; });
  return (x, z, margin = -0.3) => {
    const cx = Math.floor(x / CELL) - x0, cz = Math.floor(z / CELL) - z0;
    if (cx < 0 || cz < 0 || cx >= W || cz >= H) return false;
    const c = cz * W + cx;
    for (let m = start[c], end = start[c + 1]; m < end; m++) {
      const o = list[m] * 5, ax = seg[o], az = seg[o + 1], dx = seg[o + 2], dz = seg[o + 3], hw = seg[o + 4];
      const l2 = dx * dx + dz * dz || 1, t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < (hw + margin) ** 2) return true;
    }
    return false;
  };
}

function rectTouchesRing(x0, z0, x1, z1, ring) {
  for (const [x, z] of ring) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) if (pointInPolygon(x, z, ring)) return true;
  const edges = [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i];
    for (const [cx, cz, dx, dz] of edges) {
      const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
      const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    }
  }
  return false;
}

/**
 * Grade the sim world's ground lattice under the harbor decks, in place: every lattice sample whose
 * cells touch a deck, and that lies on the deck, in front of its wall or just past a wall end (not
 * under a street or on a lawn), rises to the deck's land level K (never lowered, so the deck meets
 * the route's raised strip exactly); lot samples rise to their lot's plateau. The cab's road plane and its gravity then
 * stay flat on the promenade right up to the railing. Call once, right after buildWorld, before
 * any curbs, props or harbor are built from the ground. Returns {model, changed, maxRaise, maxDrop}.
 */
const SURVEY_M = 10; // the cells of the surveyed ground
export function gradeHarborWorld(world, roads, options) { return runSteps(harborGradeSteps(world, roads, options)); }
/** Rows of samples that are decided between two pauses. */
const ROWS_A_STEP = 16;
/** The same in small steps, for the rest of the city, which comes while one drives. Nobody else may hold the world yet. */
export function* harborGradeSteps(world, roads, options = {}) {
  const original = meshGroundReader(world); // (the heights are written after the last question)
  const model = options.model ?? (yield* gradeModelSteps({ roads, ground: original, ...options }));
  yield;
  const onStreet = streetTest(roads, harborBox(model));
  yield;
  // (the wall station next to the sample is a corner of its deck's outline: where it lies in the box, the long way round the outline is spared)
  const touches = (p, x, z, c) => { const s = p.site.stations[p.i]; return (s.x >= x - c && s.x <= x + c && s.z >= z - c && s.z <= z + c) || rectTouchesRing(x - c, z - c, x + c, z + c, p.site.ring); };
  const decide = (x, z, c) => {
    if (onStreet(x, z)) return null;
    const p = model.project(x, z);
    // Past a wall end only samples whose cells touch the deck move, so the road plane stays flat to
    // the end return; lawns keep their shape.
    const nearEnd = p?.atEnd && Math.hypot(x - (p.i === 1 ? p.site.stations[0].x : p.site.stations.at(-1).x), z - (p.i === 1 ? p.site.stations[0].z : p.site.stations.at(-1).z)) < p.site.stations[p.i === 1 ? 0 : p.site.stations.length - 1].width + 2 * c;
    if (p && (!p.atEnd || nearEnd) && p.d <= p.width + 0.5 && p.d >= -BANK_BAND && touches(p, x, z, c) && !KEEP.some((r) => pointInPolygon(x, z, r))) return Math.max(original(x, z), p.level);
    const lot = model.lotAt(x, z);
    if (lot) return Math.max(original(x, z), lot.level);
    return null;
  };
  const edits = [];
  const seen = new Map(); // by z, then x
  // The decks are laid on the survey's 10 m cells. A tile with a finer lattice (road-level/) takes its height
  // from the corners of the 10 m cell around the sample, so its road plane is the same plane.
  const corners = new Map();
  const corner = (x, z) => {
    const key = x + ',' + z;
    if (!corners.has(key)) corners.set(key, decide(x, z, SURVEY_M));
    return corners.get(key);
  };
  const decideFine = (x, z) => {
    if (onStreet(x, z)) return null;
    const x0 = Math.floor(x / SURVEY_M) * SURVEY_M, z0 = Math.floor(z / SURVEY_M) * SURVEY_M, u = (x - x0) / SURVEY_M, v = (z - z0) / SURVEY_M;
    const near = u + v <= 1, p = near ? u : 1 - u, q = near ? v : 1 - v, a = near ? 0 : SURVEY_M, b = SURVEY_M - a;
    const on = [[x0 + a, z0 + a, 1 - p - q], [x0 + b, z0 + a, p], [x0 + a, z0 + b, q]].filter(c => c[2] > 1e-9);
    if (on.every(c => corner(c[0], c[1]) === null)) return null;
    return Math.max(original(x, z), on.reduce((y, c) => y + c[2] * (corner(c[0], c[1]) ?? original(c[0], c[1])), 0));
  };
  const boxes = [...model.sites.map((s) => s.bbox), ...model.lots.map((l) => l.bbox)];
  // Decide every sample first (on the ungraded ground), then write: neighbouring tiles repeat
  // their border samples, and both copies must get the same value.
  const writes = [];
  // (a row is a function of its own: a loop inside of a function that pauses runs only half as fast)
  const decideRow = (g, iz, ix0, ix1) => {
    const step = g.cellSizeM, z = g.z0 + iz * step;
    if (!seen.has(z)) seen.set(z, new Map());
    const row = seen.get(z);
    for (let ix = ix0; ix <= ix1; ix++) {
      const x = g.x0 + ix * step;
      let value = row.get(x);
      if (value === undefined) row.set(x, value = step < SURVEY_M ? decideFine(x, z) : decide(x, z, step));
      if (value !== null) writes.push([g, iz * g.nx + ix, value]);
    }
  };
  let rows = 0;
  for (const tile of world.tiles) {
    const g = tile.ground;
    if (!g) continue;
    const step = g.cellSizeM, c = Math.max(step, SURVEY_M), gx1 = g.x0 + (g.nx - 1) * step, gz1 = g.z0 + (g.nz - 1) * step;
    for (const b of boxes) {
      if (b[2] + c < g.x0 || b[0] - c > gx1 || b[3] + c < g.z0 || b[1] - c > gz1) continue;
      const ix0 = Math.max(0, Math.floor((b[0] - c - g.x0) / step)), ix1 = Math.min(g.nx - 1, Math.ceil((b[2] + c - g.x0) / step));
      const iz0 = Math.max(0, Math.floor((b[1] - c - g.z0) / step)), iz1 = Math.min(g.nz - 1, Math.ceil((b[3] + c - g.z0) / step));
      for (let iz = iz0; iz <= iz1; iz++) {
        decideRow(g, iz, ix0, ix1);
        if (++rows % ROWS_A_STEP === 0) yield;
      }
    }
  }
  yield;
  const undo = [], copies = new Map();
  for (const [g, k, value] of writes) {
    const before = g.heights[k];
    if (before === value) continue;
    if (!copies.has(g)) copies.set(g, { ...g, heights: g.heights.slice() });
    edits.push(value - before); undo.push([g, k, before]); setHeight(g, k, value);
  }
  const result = { model, changed: edits.length, maxRaise: Math.max(0, ...edits), maxDrop: Math.min(0, ...edits), undo, original: copies };
  // createHarborGrade reuses this model: its levels were measured on the ground before grading.
  Object.defineProperty(world, 'harborGrade', { value: result, configurable: true, enumerable: false, writable: true });
  return result;
}

/**
 * The collider ground as it was before gradeHarborWorld (the same drawn-mesh triangles as
 * meshGroundHeight); the ground itself when the world was not graded.
 */
export function originalGround(world) {
  const r = world.harborGrade;
  if (!r?.original?.size || !world.tileGround) return (x, z) => meshGroundHeight(world, x, z);
  return (x, z) => {
    const g = world.tileGround.get(worldCellKey(Math.floor(x / TILE_SIZE_M), Math.floor(z / TILE_SIZE_M)));
    const o = g && r.original.get(g);
    return o ? heightOnField(o, x, z) : meshGroundHeight(world, x, z);
  };
}

/** Restore the lattice samples gradeHarborWorld changed (tests and before/after comparisons). */
export function ungradeHarborWorld(world) {
  const r = world.harborGrade;
  if (!r) return 0;
  for (let i = r.undo.length - 1; i >= 0; i--) { const [g, k, before] = r.undo[i]; setHeight(g, k, before); }
  delete world.harborGrade;
  return r.undo.length;
}

/**
 * The grade's surfaces and tests over a world (graded or not). `ground(x,z)`: the world's collider
 * ground now (default meshGroundHeight(world, ...)).
 */
export function harborSurfaces(model, world, ground = (x, z) => meshGroundHeight(world, x, z)) {
  /** Deck top at (x,z) inside a deck (flat at the land level K where the lattice sags). */
  const deckTop = (x, z, p = model.deckAt(x, z)) => Math.max(ground(x, z), p.level) + DECK_LIFT;
  /** Lot top at (x,z) inside a lot (flat at its plateau where the lattice sags). */
  const lotTop = (x, z, lot = model.lotAt(x, z)) => Math.max(ground(x, z), lot.level) + LOT_LIFT;
  const before = originalGround(world);
  /**
   * Height of the drawn surface: deck, lot, the lowered bank in front of a wall, else the ground,
   * never above the ground before grading (the sim's flattened samples in front of a wall reach
   * up to a lattice cell past the bank band; the drawn water does not rise with them).
   */
  function drawnGround(x, z) {
    const p = model.deckAt(x, z);
    if (p) return deckTop(x, z, p);
    const lot = model.lotAt(x, z);
    if (lot) return lotTop(x, z, lot);
    if (model.bankAt(x, z)) return WATER_FLOOR;
    if (pierCut(x,z))return pierFloor(x,z)??WATER_FLOOR;
    return Math.min(ground(x, z), before(x, z));
  }
  /**
   * Open water as drawn: the lowered bank in front of a wall, else the world's water mask, and the
   * drawn ground at or under the water plane (for placing hulls against a wall).
   */
  function drawnWater(x, z) {
    if (model.deckAt(x, z) || model.lotAt(x, z)) return false;
    return !!model.bankAt(x, z) || (groundWater(world, x, z) && drawnGround(x, z) <= 0.01);
  }
  /**
   * Where a ramp from (ax, az) on the water toward (bx, bz) first reaches a deck (a wall top or a
   * gangway landing), to a millimetre: {x, z, y: deck top, f: fraction of the way}; null if never.
   */
  function landing(ax, az, bx, bz) {
    const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1));
    let lo = -1;
    for (let i = 0; i <= n; i++) if (model.deckAt(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) { lo = i; break; }
    if (lo <= 0) return null;
    let a = (lo - 1) / n, b = lo / n;
    for (let k = 0; k < 20; k++) { const m = (a + b) / 2; if (model.deckAt(ax + (bx - ax) * m, az + (bz - az) * m)) b = m; else a = m; }
    const x = ax + (bx - ax) * b, z = az + (bz - az) * b;
    return { x, z, y: deckTop(x, z), f: b };
  }
  /** Tyre and walker contact above the road plane (ground + CURB_BASE_LIFT): 0.16 on a deck, 0 elsewhere. */
  function contact(x, z) {
    const p = model.deckAt(x, z);
    return p ? deckTop(x, z, p) - ground(x, z) - CURB_BASE_LIFT : 0;
  }
  return { deckTop, lotTop, drawnGround, drawnWater, landing, contact };
}

/** The wall point and inward normal at `t` metres along a site's wall. */
export function stationAt(site, t) {
  const st = site.stations;
  let lo = 1, hi = st.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (st[mid].t < t) lo = mid + 1; else hi = mid; }
  const a = st[lo - 1], b = st[lo], f = clamp((t - a.t) / ((b.t - a.t) || 1), 0, 1);
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, nx: a.nx + (b.nx - a.nx) * f, nz: a.nz + (b.nz - a.nz) * f, tx: a.tx + (b.tx - a.tx) * f, tz: a.tz + (b.tz - a.tz) * f, level: a.level + (b.level - a.level) * f, width: a.width + (b.width - a.width) * f };
}

/** How far from the wall the railing across an end return reaches (m). */
export const endRailReach = (site, end) => Math.min(site.stations.at(end === 'start' ? 0 : -1).width - 0.3, site.endRail?.[end] ?? Infinity);

/** Railing collision circles along every wall (and the end returns), skipping gangway gates. */
export function railingCircles(model) {
  const out = [];
  for (const site of model.sites) {
    const st = site.stations, L = site.length;
    // Evenly along the wall, plus one at each gate post, so a gate opens only RAIL.gate - 2r.
    const ts = [];
    for (let t = 0.2; t <= L - 0.2; t += RAIL.circleSpacing) if (!site.gates.some((g) => t > g.t0 && t < g.t1)) ts.push(t);
    for (const g of site.gates) ts.push(g.t0, g.t1);
    for (const t of ts.sort((a, b) => a - b)) {
      const p = stationAt(site, t);
      out.push({ x: p.x + p.nx * RAIL.inset, z: p.z + p.nz * RAIL.inset, r: RAIL.radius, person: false, harbor: site.id });
    }
    for (const [end, s] of [['start', st[0]], ['end', st.at(-1)]]) {
      if (site.ends?.[end] !== 'return') continue;
      const sx = end === 'start' ? s.tx : -s.tx, sz = end === 'start' ? s.tz : -s.tz;
      for (let d = RAIL.inset; d <= endRailReach(site, end); d += RAIL.circleSpacing)
        out.push({ x: s.x + s.nx * d + sx * RAIL.inset, z: s.z + s.nz * d + sz * RAIL.inset, r: RAIL.radius, person: false, harbor: site.id });
    }
  }
  return out;
}

/** A grid of circles for nearby(x, z, r) queries. */
export function circleIndex(circles) {
  const grid = new Map();
  for (const c of circles) {
    const k = cellKey(c.x, c.z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(c);
  }
  return (x, z, r) => {
    const out = [];
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++)
        for (const c of grid.get(cx + ',' + cz) ?? []) if ((c.x - x) ** 2 + (c.z - z) ** 2 <= (r + c.r) ** 2) out.push(c);
    return out;
  };
}

/** Does a curb strip quad (x0,z0,...) lie in a lot entrance? For the curb builders' cut test. */
export function entranceTest(lots = LOTS) {
  const rings = lots.flatMap((l) => l.entrances.map((e) => e.ring));
  return (x, z) => rings.some((r) => pointInPolygon(x, z, r));
}

export { CURB_WIDTH };
