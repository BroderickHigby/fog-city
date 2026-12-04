// The Marina small craft harbors as placed things: deck pieces, gangways, guide piles and moored
// boats, from the photo-traced layout (traced.mjs) checked against the game's own drawn world.
//
// Pure and deterministic: no three.js, clock or Math.random. planHarbor() keeps only what can
// physically be there in Fog City's world:
//  - a boat only where its hull and a 0.6 m margin sit on drawn bay water (the drawn ground at or
//    below the water plane, and the ground's water mask agrees), clear of every other hull,
//    every deck and every street;
//  - a deck only where it floats clear above the drawn ground; walkways and arms that run onto
//    the coarser game bank are trimmed back to the water;
//  - a gangway only from a kept walkway up to drawn land.
// Coordinates: metres, +x east, +z south (north is -z), y up; headings are compass bearings
// (radians clockwise from north). The water plane is y = waterY (0 in Fog City).
import { TRACED } from './traced.mjs';
import { GANGWAYS, BREAKWATERS, PHOTO } from './layout.mjs';
import { harborSurfaces } from '../harbor-grade/grade.mjs';
import { meshGroundHeight, groundWater } from '../../src/sim/world.ts';

/** Floating deck top above the water, metres (concrete marina floats ride about 0.4 m high). */
export const DECK_TOP = 0.42;
/** Arms (fingers) sit a little lower than the walkways they hang from. */
export const FINGER_TOP = 0.38;
/** A deck must float at least this far above the drawn ground under it. */
export const DECK_CLEARANCE = 0.14;
/** Hull clearance to drawn land, metres. */
export const HULL_MARGIN = 0.6;
/** Hull clearance to a street's edge, metres. */
export const STREET_MARGIN = 6;
/** Guide piles stand this high above the water. */
export const PILE_TOP = 3.4;
/**
 * The game's bank is traced from a coarser shore than the photo, and along a sea wall its toe can
 * reach under a photographed row. Such a row (walkway, arms and hulls together) may move up to
 * this far away from the wall, toward open drawn water; the smallest move that keeps the row's
 * hulls afloat is used and reported in plan.stats.nudged.
 */
export const MAX_NUDGE = 2.5;

const TAU = Math.PI * 2;

/** Small deterministic hash in [0, 1) from a string. */
export function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Corners [[x, z] x4] of a rectangle centred at (x, z), long axis along `heading`. */
export function rectCorners(x, z, heading, length, width) {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  const l = length / 2, w = width / 2;
  return [
    [x + fx * l + rx * w, z + fz * l + rz * w],
    [x + fx * l - rx * w, z + fz * l - rz * w],
    [x - fx * l - rx * w, z - fz * l - rz * w],
    [x - fx * l + rx * w, z - fz * l + rz * w],
  ];
}

/** Separating-axis overlap of two convex quads, with an extra gap. */
export function quadsOverlap(a, b, gap = 0) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length];
      const len = Math.hypot(x1 - x0, z1 - z0) || 1;
      const nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (const [x, z] of a) { const p = x * nx + z * nz; amin = Math.min(amin, p); amax = Math.max(amax, p); }
      for (const [x, z] of b) { const p = x * nx + z * nz; bmin = Math.min(bmin, p); bmax = Math.max(bmax, p); }
      if (amax + gap <= bmin || bmax + gap <= amin) return false;
    }
  }
  return true;
}

/** Sample points over a quad (and `pad` metres around it) every `step` metres. */
export function quadSamples(corners, pad = 0, step = 0.75) {
  const [p0, p1, , p3] = corners;
  const ux = p1[0] - p0[0], uz = p1[1] - p0[1], vx = p3[0] - p0[0], vz = p3[1] - p0[1];
  const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
  const out = [];
  const nu = Math.max(1, Math.ceil((lu + 2 * pad) / step)), nv = Math.max(1, Math.ceil((lv + 2 * pad) / step));
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) {
    const a = -pad + ((lu + 2 * pad) * i) / nu, b = -pad + ((lv + 2 * pad) * k) / nv;
    out.push([p0[0] + (ux / lu) * a + (vx / lv) * b, p0[1] + (uz / lu) * a + (vz / lv) * b]);
  }
  return out;
}

function pathFrame(line) {
  const segs = [];
  let t = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i];
    const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
    segs.push({ ax, az, ux, uz, lx: uz, lz: -ux, len, t0: t });
    t += len;
  }
  const seg = (tt) => segs.find((s) => tt <= s.t0 + s.len + 1e-9) ?? segs.at(-1);
  return {
    length: t, segs,
    at(tt, d = 0) { const s = seg(tt), u = tt - s.t0; return [s.ax + s.ux * u + s.lx * d, s.az + s.uz * u + s.lz * d]; },
    dir(tt) { const s = seg(tt); return [s.ux, s.uz]; },
  };
}
const headingOf = (dx, dz) => Math.atan2(dx, -dz);

/** Distance from (x, z) to segment a-b. */
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

/**
 * Streets near the harbors as segments with half widths (roads.json edges), for the street test.
 * Exported so tests can measure the same clearance.
 */
const STREET_CELL = 40;
function finish(iterator) {
  let step;
  do { step = iterator.next(); } while (!step.done);
  return step.value;
}

export function streetSegments(...args) { return finish(streetSegmentSteps(...args)); }
function* streetSegmentSteps(roads, box = PHOTO.bounds, pad = 60) {
  const out = [];
  if (!roads?.edges) return out;
  const [x0, z0, x1, z1] = box;
  let edges = 0;
  for (const e of roads.edges) {
    if (++edges % 128 === 0) yield;
    const p = e.points;
    if (!p || p.length < 2) continue;
    for (let i = 1; i < p.length; i++) {
      const [ax, az] = p[i - 1], [bx, bz] = p[i];
      if (Math.max(ax, bx) < x0 - pad || Math.min(ax, bx) > x1 + pad || Math.max(az, bz) < z0 - pad || Math.min(az, bz) > z1 + pad) continue;
      out.push({ ax, az, bx, bz, half: (e.widthM ?? 8) / 2, id: e.id });
    }
  }
  // A coarse grid: each segment in every cell its box (grown by its half width) touches.
  out.grid = new Map();
  out.reach = out.reduce((m, s) => Math.max(m, s.half), 0);
  out.forEach((s, i) => {
    const r = s.half;
    for (let cx = Math.floor((Math.min(s.ax, s.bx) - r) / STREET_CELL); cx <= Math.floor((Math.max(s.ax, s.bx) + r) / STREET_CELL); cx++)
      for (let cz = Math.floor((Math.min(s.az, s.bz) - r) / STREET_CELL); cz <= Math.floor((Math.max(s.az, s.bz) + r) / STREET_CELL); cz++) {
        const k = cx * 100003 + cz;
        if (!out.grid.has(k)) out.grid.set(k, []);
        out.grid.get(k).push(i);
      }
  });
  return out;
}
/**
 * Clearance from (x, z) to the nearest street edge (negative inside a street). Exact within
 * STREET_CELL metres of a street; farther away it reports at least STREET_CELL - widest half width.
 */
export function streetClearance(streets, x, z) {
  let best = Infinity;
  if (!streets.grid) { for (const s of streets) best = Math.min(best, segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.half); return best; }
  const cx = Math.floor(x / STREET_CELL), cz = Math.floor(z / STREET_CELL);
  for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
    for (const j of streets.grid.get((cx + i) * 100003 + cz + k) ?? []) {
      const s = streets[j];
      best = Math.min(best, segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.half);
    }
  }
  return Math.min(best, Infinity) === Infinity ? STREET_CELL - streets.reach : best;
}

// Hull colours (paint) and canvas (sail covers, dodgers, bimini tops): plain marine colours, no marks.
export const HULL_COLORS = [0xf2f1ec, 0xf4f3ef, 0xeeede6, 0xf0efe9, 0xe9e6db, 0x1d2b45, 0x22392f, 0x7a1f22, 0xd8cfb4, 0x2b2d31, 0x3b5b7a];
const HULL_WEIGHTS = [26, 22, 18, 14, 6, 4, 3, 2, 2, 2, 1];
export const CANVAS_COLORS = [0x1e3554, 0x24496b, 0x2d3b4c, 0x6b5a3e, 0x6b2a2e, 0x2c4a3a, 0x8a8f94, 0x14202e];
function pickWeighted(u, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (let i = 0; i < weights.length; i++) { acc += weights[i] / total; if (u < acc) return i; }
  return weights.length - 1;
}

/** Where traced hull `i` of a walkway side lies, with its look (pure function of the trace). */
function hullPose(d, path, hw, side, b, i) {
  const sign = side.side === 'left' ? 1 : -1;
  const key = `${d.id}:${side.side}:${i}`;
  const [dx, dz] = path.dir(b.t);
  let x, z, heading;
  const length = b.length, beam = Math.min(b.beam, length * 0.42);
  const tie = side.mode === 'tie';
  if (tie) {
    const off = hw + Math.max(0.35, b.d0) + beam / 2;
    [x, z] = path.at(b.t, sign * off);
    heading = headingOf(dx, dz) + (hash01(key) < 0.5 ? 0 : Math.PI);
  } else {
    const off = hw + Math.min(1.5, Math.max(0.45, b.d0)) + length / 2;
    [x, z] = path.at(b.t, sign * off);
    heading = headingOf(sign * dz, sign * -dx); // the side's outward normal
  }
  // Long hulls in the Marina are mostly motor yachts; the rest mostly sloops.
  const kind = hash01(key + 'k') < (length >= 14 ? 0.62 : length < 8 ? 0.2 : 0.3) ? 'motor' : 'sail';
  // In a slip: bow toward the walkway (sloops mostly) or stern-to (motor boats mostly).
  if (!tie && hash01(key + 'b') < (kind === 'sail' ? 0.7 : 0.35)) heading += Math.PI;
  heading = ((heading % TAU) + TAU) % TAU;
  return {
    id: key, dock: d.id, harbor: d.harbor, side: side.side, kind, x, z, heading, length, beam,
    corners: rectCorners(x, z, heading, length, beam),
    hull: pickWeighted(hash01(key + 'h'), HULL_WEIGHTS), canvas: Math.floor(hash01(key + 'c') * CANVAS_COLORS.length),
    phase: hash01(key + 'p') * TAU, flybridge: kind === 'motor' && length >= 12.5 && hash01(key + 'f') < 0.6,
  };
}

/**
 * Plan the harbors against a world. Options:
 *   world  - the sim world (buildWorld), for the drawn ground and its water mask (required)
 *   ground - (x, z) => drawn ground height; default meshGroundHeight(world, x, z)
 *   roads  - roads.json (optional): streets the boats and decks must keep clear of
 *   waterY - the drawn water plane (0)
 *   traced - the traced layout (default: traced.mjs)
 */
export function planHarbor(options) { return finish(planHarborSteps(options)); }
/** The identical survey and ground tests, with safe points between bounded groups of samples. */
export function* planHarborSteps({ world, ground = null, roads = null, waterY = 0, traced = TRACED, surveyedFuelDock = false } = {}) {
  if (!world && !ground) throw TypeError('planHarbor needs a world or a ground function');
  const groundAt = ground ?? (world.harborGrade ? harborSurfaces(world.harborGrade.model, world).drawnGround : (x, z) => meshGroundHeight(world, x, z));
  const maskWet = world ? (x, z) => groundWater(world, x, z) : () => true;
  const streets = yield* streetSegmentSteps(roads);
  const wet = (x, z) => groundAt(x, z) <= waterY + 0.01 && maskWet(x, z);
  const floats = (x, z, top) => groundAt(x, z) <= waterY + top - DECK_CLEARANCE;
  const clearOfStreets = (pts, margin) => !streets.length || pts.every(([x, z]) => streetClearance(streets, x, z) > margin);

  // The full game draws the irregular surveyed fuel dock in place of the E-8 proxy.
  const rows = surveyedFuelDock ? traced.docks.filter(d => d.id !== 'E-8') : traced.docks;
  const decks = [], boats = [], piles = [], gangways = [], rejected = [];
  const stats = { traced: { docks: 0, fingers: 0, boats: 0 }, nudged: {}, dropped: { hullOnLand: 0, hullOnStreet: 0, hullOverlap: 0, deckOnLand: 0, fingerOverlap: 0, gangway: 0 } };
  const walkwayQuads = [];
  const hullAfloat = (corners) => quadSamples(corners, HULL_MARGIN, 0.5).every(([px, pz]) => wet(px, pz));

  // 0. Rows along a sea wall: the smallest move off the wall that keeps their hulls afloat.
  const lines = new Map();
  for (const d of rows) {
    let line = d.line;
    if (d.nudge && d.sides.length) {
      const [ax, az] = d.line[0], [bx, bz] = d.line.at(-1), len = Math.hypot(bx - ax, bz - az);
      const s = d.nudge === 'left' ? 1 : -1, nx = (s * (bz - az)) / len, nz = (s * -(bx - ax)) / len;
      let best = -1, bestShift = 0;
      for (let k = 0; k * 0.25 <= MAX_NUDGE + 1e-9; k++) {
        const shift = k * 0.25, moved = d.line.map(([x, z]) => [x + nx * shift, z + nz * shift]);
        const path = pathFrame(moved), hw = d.width / 2;
        let afloat = 0;
        for (const side of d.sides) for (const [i, b] of side.boats.entries()) {
          if (i % 4 === 0) yield;
          if (hullAfloat(hullPose(d, path, hw, side, b, i).corners)) afloat++;
        }
        if (afloat > best) { best = afloat; bestShift = shift; }
      }
      if (bestShift > 0) {
        line = d.line.map(([x, z]) => [x + nx * bestShift, z + nz * bestShift]);
        stats.nudged[d.id] = bestShift;
      }
    }
    lines.set(d.id, line);
  }

  // 1. Walkways, trimmed to where they float.
  const paths = new Map();
  for (const d of rows) {
    stats.traced.docks++;
    const path = pathFrame(lines.get(d.id)), hw = d.width / 2;
    paths.set(d.id, { path, hw, dock: d });
    // Walk the centreline; keep the longest run whose cross-section floats.
    const step = 0.25, ok = [];
    const across = [-hw, -hw / 2, 0, hw / 2, hw];
    for (let t = 0; t <= path.length + 1e-6; t += step) {
      if (ok.length % 48 === 0) yield;
      const tt = Math.min(t, path.length);
      ok.push(across.every((o) => { const [x, z] = path.at(tt, o); return floats(x, z, DECK_TOP) && maskWet(x, z); }));
    }
    const runs = [];
    for (let i = 0, s = -1; i <= ok.length; i++) {
      if (i < ok.length && ok[i]) { if (s < 0) s = i; } else if (s >= 0) {
        // A run that stops at the bank keeps 0.3 m clear of it.
        const a = s * step + (s > 0 ? 0.3 : 0), b = Math.min(path.length, (i - 1) * step) - (i < ok.length ? 0.3 : 0);
        if (b - a >= 3) runs.push([a, b]);
        s = -1;
      }
    }
    if (ok.some((v) => !v)) stats.dropped.deckOnLand++;
    const kept = [];
    for (const [t0, t1] of runs) {
      for (const s of path.segs) {
        yield;
        const a = Math.max(t0, s.t0), b = Math.min(t1, s.t0 + s.len);
        if (b - a < 0.2) continue;
        // Overlap the next segment slightly so bends leave no gap.
        const ext = b < t1 - 1e-6 ? Math.min(hw * 0.6, t1 - b) : 0;
        const [ax, az] = path.at(a), [bx, bz] = path.at(Math.min(t1, b + ext));
        const heading = headingOf(s.ux, s.uz), len = Math.hypot(bx - ax, bz - az);
        const corners = rectCorners((ax + bx) / 2, (az + bz) / 2, heading, len, d.width);
        const top = waterY + DECK_TOP + (decks.length % 2) * 0.004;
        if (!quadSamples(corners, 0, 0.5).every(([x, z]) => groundAt(x, z) <= top - DECK_CLEARANCE)) { stats.dropped.deckOnLand++; continue; }
        const piece = { kind: 'walkway', dock: d.id, harbor: d.harbor, x: (ax + bx) / 2, z: (az + bz) / 2, heading, length: len, width: d.width, top, corners };
        decks.push(piece);
        walkwayQuads.push(piece);
      }
      kept.push([t0, t1]);
    }
    paths.get(d.id).runs = kept;
  }
  const onKeptWalkway = (id, t) => (paths.get(id).runs ?? []).some(([a, b]) => t >= a - 0.2 && t <= b + 0.2);

  // 2. Photographed hulls beside each walkway side.
  for (const d of rows) {
    const { path, hw } = paths.get(d.id);
    for (const side of d.sides) {
      const sign = side.side === 'left' ? 1 : -1;
      for (const [i, b] of side.boats.entries()) {
        if (i % 4 === 0) yield;
        stats.traced.boats++;
        const boat = hullPose(d, path, hw, side, b, i);
        const { corners } = boat;
        const pts = quadSamples(corners, HULL_MARGIN, 0.8);
        if (!hullAfloat(corners)) { stats.dropped.hullOnLand++; rejected.push({ ...boat, why: 'land' }); continue; }
        if (!clearOfStreets(pts, STREET_MARGIN)) { stats.dropped.hullOnStreet++; rejected.push({ ...boat, why: 'street' }); continue; }
        if (walkwayQuads.some((w) => quadsOverlap(w.corners, corners, 0.15)) || boats.some((o) => quadsOverlap(o.corners, corners, 0.2))) {
          stats.dropped.hullOverlap++; rejected.push({ ...boat, why: 'overlap' }); continue;
        }
        boats.push(boat);
      }
    }
  }

  // 3. Arms (fingers): trimmed to floating water, never through a hull or another walkway.
  for (const d of rows) {
    const { path, hw } = paths.get(d.id);
    for (const side of d.sides) {
      if (side.mode === 'tie') continue;
      const sign = side.side === 'left' ? 1 : -1, fw = side.fingerWidth ?? 1;
      for (const [i, t] of side.fingers.entries()) {
        if (i % 4 === 0) yield;
        stats.traced.fingers++;
        if (!onKeptWalkway(d.id, t)) continue;
        const [dx, dz] = path.dir(t), awayX = sign * dz, awayZ = sign * -dx, heading = headingOf(awayX, awayZ);
        let reach = 0;
        for (let r = 0.5; r <= side.length + 1e-6; r += 0.5) {
          const pts = [-fw / 2, fw / 2].map((o) => { const [x, z] = path.at(t + o, sign * (hw + r)); return [x, z]; });
          if (pts.every(([x, z]) => floats(x, z, FINGER_TOP) && maskWet(x, z))) reach = r; else break;
        }
        const armAt = (r) => { const [x, z] = path.at(t, sign * (hw - 0.05 + r / 2)); return { x, z, corners: rectCorners(x, z, heading, r + 0.1, fw) }; };
        while (reach >= 3 && !quadSamples(armAt(reach).corners, 0, 0.4).every(([x, z]) => groundAt(x, z) <= waterY + FINGER_TOP - DECK_CLEARANCE)) reach -= 0.5;
        if (reach < 3) { stats.dropped.deckOnLand++; continue; }
        const { x: cx, z: cz, corners } = armAt(reach);
        const tip = rectCorners(...path.at(t, sign * (hw + 0.8 + (reach - 0.8) / 2)), heading, reach - 0.8, fw);
        if (boats.some((b) => quadsOverlap(b.corners, corners, 0.05)) || walkwayQuads.some((w) => w.dock !== d.id && quadsOverlap(w.corners, tip, 0.1))) {
          stats.dropped.fingerOverlap++; continue;
        }
        decks.push({ kind: 'finger', dock: d.id, harbor: d.harbor, x: cx, z: cz, heading, length: reach + 0.1, width: fw, top: waterY + FINGER_TOP, corners });
        // A guide pile at the tip of every second arm.
        if (i % 2 === 0) {
          const [px, pz] = path.at(t + (fw / 2 + 0.25) * (i % 4 === 0 ? 1 : -1), sign * (hw + reach - 0.35));
          if (wet(px, pz)) piles.push({ x: px, z: pz, top: waterY + PILE_TOP, dock: d.id });
        }
      }
    }
  }

  // A trimmed finger may no longer reach its berth. Keep boats with a nearby tie-up.
  for (let i = boats.length - 1; i >= 0; i--) {
    if (i % 12 === 0) yield;
    const b = boats[i];
    const tieUp = rectCorners(b.x, b.z, b.heading, b.length + 3.2, b.beam + 3.2);
    if (decks.some(d => d.dock === b.dock && Math.hypot(b.x - d.x, b.z - d.z) < b.length + d.length / 2 && quadsOverlap(tieUp, d.corners))) continue;
    rejected.push({ ...b, why: 'berth' });
    boats.splice(i, 1);
  }

  // 4. Guide piles along each kept walkway, alternating sides, every 13 m.
  for (const d of rows) {
    const { path, hw, runs = [] } = paths.get(d.id);
    for (const [t0, t1] of runs) {
      let k = 0;
      for (let t = t0 + 2; t <= t1 - 1; t += 13, k++) {
        if (k % 4 === 0) yield;
        const [px, pz] = path.at(t, (k % 2 ? 1 : -1) * (hw + 0.3));
        if (wet(px, pz) && !decks.some((p) => p.kind === 'finger' && quadsOverlap(p.corners, rectCorners(px, pz, 0, 0.5, 0.5)))
          && !boats.some((b) => quadsOverlap(b.corners, rectCorners(px, pz, 0, 0.5, 0.5), 0.1))) {
          piles.push({ x: px, z: pz, top: waterY + PILE_TOP, dock: d.id });
        }
      }
    }
  }

  // 5. Gangways: from a kept walkway up to drawn land.
  for (const g of GANGWAYS) {
    yield;
    const p = paths.get(g.dock);
    if (!p) continue;
    // The foot sits on the walkway's edge nearest the photographed foot (after any nudge).
    // Only on a kept stretch of the walkway: a foot on a trimmed end moves to the kept end.
    let bestT = -1, bestD = Infinity;
    for (const [t0, t1] of p.runs ?? []) for (let t = t0 + 0.6; t <= t1 - 0.6; t += 0.25) {
      const [x, z] = p.path.at(t);
      const dd = Math.hypot(x - g.from[0], z - g.from[1]);
      if (dd < bestD) { bestD = dd; bestT = t; }
    }
    if (bestT < 0 || bestD > 12) { stats.dropped.gangway++; continue; }
    const [cx, cz] = p.path.at(bestT), [lx, lz] = p.path.at(bestT, 1);
    const side = (g.to[0] - cx) * (lx - cx) + (g.to[1] - cz) * (lz - cz) > 0 ? 1 : -1;
    const [ax, az] = p.path.at(bestT, side * (p.hw - 0.1)), ay = waterY + DECK_TOP;
    // The ramp runs toward the photographed top and lands where it first meets the drawn bank.
    let [bx, bz] = g.to, by = groundAt(bx, bz) + 0.03;
    const full = Math.hypot(bx - ax, bz - az);
    for (let s = 0.5; s < full; s += 0.25) {
      const x = ax + ((bx - ax) * s) / full, z = az + ((bz - az) * s) / full, y = ay + ((by - ay) * s) / full;
      if (groundAt(x, z) + 0.03 >= y) {
        // On a vertical quay the drawn floor jumps several metres. Land at its lip.
        let lo = Math.max(0, s - 0.25), hi = s;
        const dx = (bx - ax) / full, dz = (bz - az) / full, dy = (by - ay) / full;
        for (let i = 0; i < 10; i++) {
          const m = (lo + hi) * 0.5;
          if (groundAt(ax + dx * m, az + dz * m) + 0.03 >= ay + dy * m) hi = m;
          else lo = m;
        }
        bx = ax + dx * hi; bz = az + dz * hi; by = groundAt(bx, bz) + 0.03; break;
      }
    }
    const len = Math.hypot(bx - ax, bz - az), rise = by - ay;
    if (len < 3 || by < waterY + 0.6 || rise / len > 0.42 || !floats(ax, az, DECK_TOP)) { stats.dropped.gangway++; continue; }
    gangways.push({ id: g.id, dock: g.dock, harbor: p.dock.harbor, a: [ax, ay, az], b: [bx, by, bz], width: g.width ?? 1.4, heading: headingOf(bx - ax, bz - az), length: len, slope: rise / len });
  }

  // 6. Breakwaters that the game's coarse shore leaves as open water.
  const breakwaters = [];
  for (const b of BREAKWATERS) {
    const pts = b.line;
    const keep = pts.every(([x, z]) => groundAt(x, z) <= waterY + 0.5);
    if (keep) breakwaters.push(b);
  }

  boats.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { decks, gangways, piles, boats, breakwaters, rejected, stats, waterY };
}

/** A short digest of a plan, for determinism tests. */
export function planDigest(plan) {
  let s = '';
  for (const b of plan.boats) s += `${b.id}|${b.x.toFixed(2)}|${b.z.toFixed(2)}|${b.heading.toFixed(3)}|${b.kind};`;
  for (const d of plan.decks) s += `${d.kind}|${d.x.toFixed(2)}|${d.z.toFixed(2)};`;
  return hash01(s).toString(36).slice(2, 10) + ':' + plan.boats.length + ':' + plan.decks.length;
}
