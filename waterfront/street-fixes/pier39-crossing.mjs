// The Embarcadero west of the Pier 39 garage footbridge: the crossing and the lane lines.
//
// The fault. DataSF draws this stretch as two one-way carriageways of one lane each (c12562201
// westbound on the north, c12562101 eastbound on the south) and has no junction at the Pier 39
// crossing, so the game paints no crosswalk and no lane line here: the asphalt meets the streetcar
// setts (pier39/site.js) as one plain strip.
//
// The references. The 2013 street photograph from the footbridge (Patrick Nouhailler, CC BY-SA 3.0)
// and the 2024 SF Public Works aerial show two white transverse crossing lines that run up to the
// paved streetcar tracks, a double yellow centre line, and lane lines on both carriageways. The
// line positions are read from the City and County of San Francisco 2025 8 cm orthophoto, which
// registers to the game frame here within about 1 m: the crossing lines cross the south kerb at
// x = -1514.0 and -1509.5 (z = -1420.0) and run square across the road. No reference is shipped.
//
// What is painted, and nothing else (all of it off the setts: paint stops at the paved track bed,
// so the rails and the setts between them stay as drawn):
//  - two 0.30 m crossing lines, square to the road, kerb to kerb;
//  - a double yellow centre line between the carriageways;
//  - a dashed lane line down the eastbound carriageway (two lanes);
//  - a solid white line along the road side of the westbound track bed.
// From the footbridge (x = -1482) west to the end of the track bed (x = -1575).
import grounds from '../pier39/grounds.json' with { type: 'json' };

export const PIER39_CROSSING = Object.freeze({
  westbound: 'c12562201', eastbound: 'c12562101',
  /** The paint runs between these x (the footbridge, the end of the track bed). */
  east: -1482, west: -1575,
  /** Crossing lines: where each crosses the south kerb, and their width. */
  bars: Object.freeze([[-1514.0, -1420.0], [-1509.5, -1420.0]]), bar: 0.30,
  /** Lane lines: width, dash and gap (SF 10 ft dashes on 30 ft centres), yellow pair spacing. */
  line: 0.10, edgeLine: 0.15, dash: 3.05, gap: 9.15, pair: 0.20,
  /** Paint keeps this far off the setts and the crossing lines. */
  clear: 0.08, crossingClear: 0.6,
  /** Paint sits this far above the road ground (above the setts at 0.234, the asphalt at 0.20). */
  lift: 0.245,
});

const unit = (dx, dz) => { const l = Math.hypot(dx, dz); return [dx / l, dz / l]; };

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function distanceToRing(x, z, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
/** Is (x, z) on the paved track bed or within `margin` of it? */
export function onTrackBed(x, z, margin = PIER39_CROSSING.clear, bed = grounds.trackBed) {
  return pointInRing(x, z, bed) || distanceToRing(x, z, bed) < margin;
}

/** A north-pointing unit normal of direction d. */
const northOf = ([dx, dz]) => (dx >= 0 ? [dz, -dx] : [-dz, dx]);
/** The straight of a carriageway (its longest segment) as {o, d, n, half}: n points north (-z). */
function straight(edge) {
  let best = null;
  for (let i = 1; i < edge.points.length; i++) {
    const [ax, az] = edge.points[i - 1], [bx, bz] = edge.points[i], l = Math.hypot(bx - ax, bz - az);
    if (!best || l > best.l) best = { a: [ax, az], b: [bx, bz], l };
  }
  const d = unit(best.b[0] - best.a[0], best.b[1] - best.a[1]);
  return { o: best.a, d, n: northOf(d), half: edge.widthM / 2 };
}
/** The point at x on a line, moved `off` along its north normal. */
function at(line, x, off = 0) {
  const t = (x - line.o[0]) / line.d[0];
  return [line.o[0] + line.d[0] * t + line.n[0] * off, line.o[1] + line.d[1] * t + line.n[1] * off];
}
/** Where the ray q + t p meets a line moved `off` along its normal. */
function meet(q, p, line, off) {
  const o = [line.o[0] + line.n[0] * off, line.o[1] + line.n[1] * off];
  const t = ((o[0] - q[0]) * line.d[1] - (o[1] - q[1]) * line.d[0]) / (p[0] * line.d[1] - p[1] * line.d[0]);
  return [q[0] + p[0] * t, q[1] + p[1] * t];
}

/** Pieces of the segment a -> b that keep off the setts and `skip`, as [[from, to], ...]. */
function keepRuns(a, b, skip = () => false, step = 0.05) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(len / step)), out = [];
  const point = (i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
  let start = null;
  for (let i = 0; i <= n; i++) {
    const [x, z] = point(i), ok = !onTrackBed(x, z) && !skip(x, z);
    if (ok && start === null) start = [x, z];
    if ((!ok || i === n) && start !== null) {
      const end = ok ? [x, z] : point(i - 1);
      if (Math.hypot(end[0] - start[0], end[1] - start[1]) > 0.15) out.push([start, end]);
      start = null;
    }
  }
  return out;
}

/**
 * The paint as stripes {a: [x, z], b: [x, z], width, color: 'white' | 'yellow', kind}. roads: the
 * corrected roads.json; returns [] when either carriageway is missing.
 */
export function pier39Paint(roads, options = PIER39_CROSSING) {
  const wb = roads.edges.find((e) => e.id === options.westbound), eb = roads.edges.find((e) => e.id === options.eastbound);
  if (!wb || !eb) return [];
  const W = straight(wb), E = straight(eb);
  // The road axis (pointing west) and its north normal: the mean of the two carriageways.
  const west = (d) => (d[0] < 0 ? d : [-d[0], -d[1]]);
  const u = unit(west(W.d)[0] + west(E.d)[0], west(W.d)[1] + west(E.d)[1]), p = northOf(u);
  const stripes = [];
  // Crossing lines: square to the road, from the south kerb (eastbound outer edge) to the north kerb.
  const bars = options.bars.map((q) => ({ a: meet(q, p, E, -E.half), b: meet(q, p, W, W.half) }));
  for (const bar of bars) for (const [a, b] of keepRuns(bar.a, bar.b)) stripes.push({ a, b, width: options.bar, color: 'white', kind: 'crossing' });
  // Lane lines keep off the crossing: the band between the two lines, plus a margin.
  const along = (x, z) => (x - bars[0].a[0]) * u[0] + (z - bars[0].a[1]) * u[1];
  const span = along(...bars[1].a), lo = Math.min(0, span) - options.crossingClear, hi = Math.max(0, span) + options.crossingClear;
  const offCrossing = (x, z) => { const s = along(x, z); return s > lo && s < hi; };
  const run = (a, b, width, color, kind, dashed) => {
    if (!dashed) { for (const [s, e] of keepRuns(a, b, offCrossing)) stripes.push({ a: s, b: e, width, color, kind }); return; }
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    for (let s = 1.0; s + options.dash <= len; s += options.dash + options.gap) {
      const p0 = [a[0] + dx * s, a[1] + dz * s], p1 = [a[0] + dx * (s + options.dash), a[1] + dz * (s + options.dash)];
      for (const [q0, q1] of keepRuns(p0, p1, offCrossing)) stripes.push({ a: q0, b: q1, width, color, kind });
    }
  };
  // Double yellow centre line: midway between the westbound south edge and the eastbound north edge.
  const mid = (x) => { const s = at(W, x, -W.half), n = at(E, x, E.half); return [(s[0] + n[0]) / 2, (s[1] + n[1]) / 2]; };
  const c0 = mid(options.east), c1 = mid(options.west), cn = northOf(unit(c1[0] - c0[0], c1[1] - c0[1]));
  for (const off of [-options.pair / 2, options.pair / 2]) {
    run([c0[0] + cn[0] * off, c0[1] + cn[1] * off], [c1[0] + cn[0] * off, c1[1] + cn[1] * off], options.line, 'yellow', 'centre', false);
  }
  // Eastbound lane line down its centre (two 3.9 m lanes).
  run(at(E, options.east), at(E, options.west), options.line, 'white', 'lane', true);
  // Westbound: a solid line on the road side of the track bed, following the setts' south edge.
  const steps = 31, pts = [];
  for (let i = 0; i <= steps; i++) {
    const x = options.east + ((options.west - options.east) * i) / steps, s = at(W, x, -W.half);
    for (let k = 0; k <= 200; k++) {
      const q = [s[0] + W.n[0] * k * 0.04, s[1] + W.n[1] * k * 0.04];
      if (!onTrackBed(q[0], q[1], 0)) continue;
      pts.push(at(W, x, -W.half + k * 0.04 - options.clear - options.edgeLine / 2 - 0.02));
      break;
    }
  }
  for (let i = 1; i < pts.length; i++) for (const [s, e] of keepRuns(pts[i - 1], pts[i], offCrossing)) stripes.push({ a: s, b: e, width: options.edgeLine, color: 'white', kind: 'track-edge' });
  return stripes;
}
