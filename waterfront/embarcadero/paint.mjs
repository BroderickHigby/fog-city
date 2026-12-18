// Junction paint for the two corrected Embarcadero junctions: the asphalt patch over each
// junction box, the crosswalks and the stop bars, in the street-markings.json record format
// (pipeline/build-street-detail.ts encodeJunction, src/render/street-markings.ts decodeJunction).
//
// Why not the pipeline's buildMarkings: it starts every leg at the node. With a divided street
// on one median node that puts the northbound leg's paint on its jog (the shipped records), and
// with the jog removed it ties the two carriageways' legs and orders them wrongly. Here each
// carriageway leg is the straight DataSF line the paint lies on, offset from the node (the
// record's o), as the format allows. The patch outline follows the pipeline's rules: kerbs out
// to each leg's mouth, a kerb return (radius CORNER_RADIUS_M, a quadratic Bezier) at each street
// corner, a straight nose across the median between the two carriageways, and a straight kerb
// where a carriageway runs on past the junction.
//
// Where the paint is: measured on the USDA NAIP orthophoto (0.6 m), resampled along each
// carriageway (README.md, "Measurements"). PHOTO keeps the profile frame of each measurement
// and the band edges as read; the edges are pulled in by PHOTO_BLUR_M for the 0.6 m pixel.
// No stop bar shows on the Washington St approach; it gets the pipeline's STOP_BAR_GAP_M.
import { embarcaderoCorrection } from './junctions.mjs';

/** pipeline/lib/street-markings.ts constants. */
export const CORNER_RADIUS_M = 3.5, STOP_BAR_M = 0.45, STOP_BAR_GAP_M = 1.2, GUTTER_M = 0.4;
const MAX_TANGENT_M = 9, ARC_STEPS = 4;
/** Half a NAIP pixel: a painted edge reads up to this far outside the paint. */
export const PHOTO_BLUR_M = 0.3;
/** Two carriageways this close to parallel are one divided street; this close to opposite, one kerb. */
const PARALLEL_DEG = 20, OPPOSITE_DEG = 15;

/**
 * The photo measurements. A frame is [origin, toward]: the profile ran along that line. Bands
 * are metres along the frame; `stop` is the centre of the stop bar.
 */
export const PHOTO = Object.freeze({
  n24572000: Object.freeze({
    frames: Object.freeze({
      nb: [[-128.33, -126], [-146.26, -150.43]],
      sb: [[-163.79, -131.65], [-121.46, -74.52]],
      cross: [[-150.19, -131.29], [-188.69, -116.73]],
    }),
    legs: Object.freeze({
      c12553201: { frame: 'nb', crosswalk: [2.25, 9.25], stop: -0.75 },
      c12554201: { frame: 'nb', crosswalk: [38.25, 45.25] },
      c12554101: { frame: 'sb', crosswalk: [-20.0, -12.5], stop: -23.25 },
      c12553103: { frame: 'sb', crosswalk: [14.5, 23.0] },
      c13403000: { frame: 'cross', crosswalk: [21.75, 30.75] },
    }),
  }),
  n24570000: Object.freeze({
    frames: Object.freeze({
      nb: [[-332.39, -410.56], [-424.9, -542.17]],
      sb: [[-367.16, -418.15], [-309.84, -335.9]],
      cross: [[-349.66, -414.5], [-382.56, -391.34]],
    }),
    legs: Object.freeze({
      c12554201: { frame: 'nb', crosswalk: [-2.25, 4.25], stop: -5.25 },
      c12555202: { frame: 'nb', crosswalk: [25.25, 31.25] },
      c12555102: { frame: 'sb', crosswalk: [-5.0, 1.5], stop: -8.5 },
      c12554101: { frame: 'sb', crosswalk: [21.75, 28.75] },
      c3142000: { frame: 'cross', crosswalk: [18.25, 25.5], stop: 28.75 },
    }),
  }),
});

const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const unit = (dx, dz) => { const l = Math.hypot(dx, dz); return [dx / l, dz / l]; };
/** Compass bearing (pipeline/lib/geom.ts bearing). */
const bearing = (dx, dz) => { const h = Math.atan2(dx, -dz); return h < 0 ? h + 2 * Math.PI : h; };
const angleGap = (a, b) => { let g = ((b - a) * 180) / Math.PI; while (g <= 0) g += 360; while (g > 360) g -= 360; return g; };

/** A leg line: node + o + t u, r = (-uz, ux) its clockwise side. */
function lineThrough(node, point, u, half) {
  const k = (node[0] - point[0]) * u[0] + (node[1] - point[1]) * u[1];
  return { ox: point[0] + u[0] * k - node[0], oz: point[1] + u[1] * k - node[1], ux: u[0], uz: u[1], half, angle: bearing(u[0], u[1]) };
}
const pointOn = (n, l, t, v) => [n[0] + l.ox + l.ux * t - l.uz * v, n[1] + l.oz + l.uz * t + l.ux * v];
const tOf = (n, l, [x, z]) => (x - n[0] - l.ox) * l.ux + (z - n[1] - l.oz) * l.uz;

/** pipeline corner(): where i's clockwise kerb meets j's anticlockwise kerb, and the return's tangent. */
function corner(i, j, gap) {
  const cx = j.ox - j.half * -j.uz - (i.ox + i.half * -i.uz);
  const cz = j.oz - j.half * j.ux - (i.oz + i.half * i.ux);
  const det = i.ux * -j.uz - i.uz * -j.ux;
  return {
    ti: (cx * -j.uz - cz * -j.ux) / det,
    sj: (i.ux * cz - i.uz * cx) / det,
    tangent: Math.min(MAX_TANGENT_M, CORNER_RADIUS_M / Math.tan((gap * Math.PI) / 360)),
    kind: 'corner',
  };
}
/** pipeline returnArc(): the kerb return from line i at t = a to line j at s = b. */
function returnArc(n, i, j, c, a, b) {
  const p0 = pointOn(n, i, a, i.half), p1 = pointOn(n, j, b, -j.half), ctl = pointOn(n, i, c.ti, i.half), out = [];
  for (let k = 0; k <= ARC_STEPS; k++) {
    const t = k / ARC_STEPS, w0 = (1 - t) * (1 - t), w1 = 2 * (1 - t) * t, w2 = t * t;
    out.push([w0 * p0[0] + w1 * ctl[0] + w2 * p1[0], w0 * p0[1] + w1 * ctl[1] + w2 * p1[1]]);
  }
  return out;
}

/**
 * The legs of one corrected junction, before paint: each carriageway leg on the straight it
 * runs along beyond the junction, the cross street on its own first segment from the node.
 */
export function junctionLegs(id, roads) {
  const j = embarcaderoCorrection().junctions[id];
  const edge = (eid) => roads.edges.find((e) => e.id === eid);
  const legs = [];
  for (const side of ['nb', 'sb']) {
    const c = j[side];
    const into = lineThrough(j.node, c.from, [-c.inDir[0], -c.inDir[1]], edge(c.into).widthM / 2);
    const out = lineThrough(j.node, c.to, c.outDir, edge(c.out).widthM / 2);
    // `straight`: where the leg's DataSF straight ends at the junction (t on its own line).
    legs.push({ edge: c.into, inbound: true, outbound: false, line: into, straight: tOf(j.node, into, c.from) });
    legs.push({ edge: c.out, inbound: false, outbound: true, line: out, straight: tOf(j.node, out, c.to) });
  }
  // (one cross street at Washington St and Broadway; one or two at the median jogs, some one-way)
  for (const crossId of [].concat(j.cross)) {
    const cross = edge(crossId), first = cross.a === id ? cross.points[1] : cross.points.at(-2);
    const u = unit(first[0] - j.node[0], first[1] - j.node[1]);
    legs.push({ edge: crossId, inbound: !cross.oneway || cross.b === id, outbound: !cross.oneway || cross.a === id, line: { ox: 0, oz: 0, ux: r4(u[0]), uz: r4(u[1]), half: cross.widthM / 2, angle: bearing(u[0], u[1]) } });
  }
  return { node: j.node, kind: 'arterial', legs };
}

/** pipeline crosswalk width (m) for the median jogs, where no photo was measured. */
export const RULE_CROSSWALK_M = 3;
/**
 * Crosswalk and stop bar of a leg where no photo was measured (the five median jogs): the
 * pipeline's rule, the crosswalk from where the kerb return (or the DataSF straight) ends, 3 m
 * wide; at a signal a stop bar STOP_BAR_GAP_M before it on an approach.
 */
function rulePaint(leg, reach, signalled) {
  const from = r2(reach), crosswalk = { style: 'continental', from, to: r2(from + RULE_CROSSWALK_M) };
  const stop = leg.inbound && signalled
    ? { at: r2(crosswalk.to + STOP_BAR_GAP_M), v0: r2(-leg.line.half + GUTTER_M), v1: r2(leg.outbound ? -0.15 : leg.line.half - GUTTER_M) } : null;
  return { crosswalk, stop, end: stop ? stop.at + STOP_BAR_M : crosswalk.to };
}

/** Crosswalk band and stop bar of a leg, in its own t, from the photo measurement. */
function legPaint(id, node, leg) {
  const m = PHOTO[id].legs[leg.edge], [[ox, oz], [tx, tz]] = PHOTO[id].frames[m.frame];
  const [dx, dz] = unit(tx - ox, tz - oz), at = (a) => tOf(node, leg.line, [ox + dx * a, oz + dz * a]);
  const band = m.crosswalk.map(at).sort((p, q) => p - q);
  const crosswalk = { style: 'continental', from: r2(band[0] + PHOTO_BLUR_M), to: r2(band[1] - PHOTO_BLUR_M) };
  let stop = null;
  if (leg.inbound) {
    const at0 = m.stop !== undefined ? at(m.stop) - STOP_BAR_M / 2 : crosswalk.to + STOP_BAR_GAP_M;
    stop = { at: r2(at0), v0: r2(-leg.line.half + GUTTER_M), v1: r2(leg.outbound ? -0.15 : leg.line.half - GUTTER_M) };
  }
  return { crosswalk, stop, end: stop ? stop.at + STOP_BAR_M : crosswalk.to };
}

/**
 * One corrected junction as a street-markings.json record. `roads` are the corrected roads
 * (junctions.mjs correctEmbarcaderoRoads); only the cross street's own first segment and the
 * widths are read from them.
 */
export function junctionRecord(id, roads, { signalled = false } = {}) {
  const { node, kind, legs: raw } = junctionLegs(id, roads);
  const aroundAt = (l, t) => { const mid = pointOn(node, l.line, t, 0); return { ...l, around: bearing(mid[0] - node[0], mid[1] - node[1]) }; };
  const joinsOf = (list) => list.map((l, k) => {
    const next = list[(k + 1) % list.length].line, gap = angleGap(l.line.angle, next.angle);
    if (gap < PARALLEL_DEG || gap > 360 - PARALLEL_DEG) return { kind: 'median' };
    if (Math.abs(gap - 180) < OPPOSITE_DEG) return { kind: 'kerb' };
    return corner(l.line, next, gap);
  });
  let legs;
  if (PHOTO[id]) {
    // Clockwise on the map, by where each leg's paint lies around the node.
    legs = raw.map((l) => ({ ...l, paint: legPaint(id, node, l) }))
      .map((l) => aroundAt(l, (l.paint.crosswalk.from + l.paint.crosswalk.to) / 2))
      .sort((p, q) => p.around - q.around);
  } else {
    // (no photo: clockwise by the leg 12 m out, then the rule's paint past each kerb return)
    legs = raw.map((l) => aroundAt(l, Math.max(12, l.straight ?? 0))).sort((p, q) => p.around - q.around);
    const first = joinsOf(legs), n = legs.length;
    legs = legs.map((l, k) => {
      const cw = first[k], acw = first[(k + n - 1) % n];
      const reach = Math.max(cw.kind === 'corner' ? cw.ti + cw.tangent : 0, acw.kind === 'corner' ? acw.sj + acw.tangent : 0, l.straight ?? 0);
      return { ...l, paint: rulePaint(l, reach, signalled) };
    });
  }
  const m = legs.length;
  const joins = joinsOf(legs);
  const mouths = legs.map((l, k) => {
    const cw = joins[k], acw = joins[(k + m - 1) % m];
    return Math.max(l.paint.end, cw.kind === 'corner' ? cw.ti + cw.tangent : 0, acw.kind === 'corner' ? acw.sj + acw.tangent : 0);
  });
  const ring = [];
  for (let k = 0; k < m; k++) {
    const li = legs[k].line, lj = legs[(k + 1) % m].line, mi = mouths[k], mj = mouths[(k + 1) % m], c = joins[k];
    ring.push(pointOn(node, li, mi, -li.half), pointOn(node, li, mi, li.half));
    // A median nose: straight across from this mouth to the next.
    if (c.kind === 'median') continue;
    // The far kerb of a carriageway running on past the junction: along each straight to where
    // it ends, then straight across the join (at Broadway the drawn kerbs are 2 m apart).
    if (c.kind === 'kerb') { ring.push(pointOn(node, li, Math.min(mi, legs[k].straight), li.half), pointOn(node, lj, Math.min(mj, legs[(k + 1) % m].straight), -lj.half)); continue; }
    ring.push(...returnArc(node, li, lj, c, Math.max(c.ti, Math.min(mi, c.ti + c.tangent)), Math.max(c.sj, Math.min(mj, c.sj + c.tangent))));
  }
  const rel = [];
  for (const [x, z] of ring) {
    const q = [r2(x - node[0]), r2(z - node[1])], last = rel.at(-1);
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.05) rel.push(q);
  }
  return {
    id, x: node[0], z: node[1], k: kind,
    ring: rel.flat(),
    legs: legs.map((l, k) => [
      l.edge, r4(l.line.ux), r4(l.line.uz), r2(l.line.ox), r2(l.line.oz), r2(l.line.half), r2(mouths[k]),
      'c', l.paint.crosswalk.from, l.paint.crosswalk.to, l.paint.stop?.at ?? 0, l.paint.stop?.v0 ?? 0, l.paint.stop?.v1 ?? 0,
    ]),
  };
}

export const PAINTED_JUNCTIONS = Object.freeze(Object.keys(PHOTO));
