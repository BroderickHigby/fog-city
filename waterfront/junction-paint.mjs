// The paint a driver reads on the way into a junction, on arterials and collectors: a limit line before
// the crosswalk where the pipeline drew none, turn arrows in the approach lanes, and dotted lane guides
// through a junction too wide to see across. Pure: street records in, quads out. markings.js adds the
// quads to its lane stripe batches, so there is no extra draw.
import { decodeJunction } from '../src/render/street-markings.ts';
import { junctionLegs } from './junction-legs.mjs';

const LIMIT_M = 0.45, LIMIT_GAP_M = 1.2, GUTTER_M = 0.4;
/** Arrow length and how far its tail lies behind the limit line, meters. The second set is for long blocks. */
const ARROW_M = 3.6, ARROW_BACK_M = [5, 24];
/** Straight on: the exit street turns less than this. */
const STRAIGHT = 32 * Math.PI / 180, BACK = 150 * Math.PI / 180;
/** A junction belongs to the end of an edge that is this near. */
const END_M = 16;
const GUIDE = { dash: 1, pitch: 2.4, half: 0.075, min: 14, max: 75 };

/** Lanes that arrive at a junction, and the carriageway width they share. */
export function approachLanes(edge) {
  const lanes = Math.max(edge.oneway ? 1 : 2, edge.lanes ?? 2);
  if (edge.oneway) return { count: lanes, width: edge.widthM };
  return { count: lanes % 2 ? 1 : lanes / 2, width: edge.widthM / 2 };
}

/** What each approach lane allows, rightmost first: strings of 'l', 's' and 'r'. */
export function laneArrows(count, exits) {
  const { left, straight, right } = exits;
  if (count < 2 || !(left || right)) return [];
  const mid = straight ? 's' : left ? 'l' : 'r';
  return Array.from({ length: count }, (_, i) => {
    if (i === 0 && right) return straight ? 'sr' : 'r';
    if (i === count - 1 && left) return straight && count < 3 ? 'sl' : 'l';
    return mid;
  });
}

/** Unit direction from the junction to the point REACH_M out along the street: the last meters of an edge often bend. */
const REACH_M = 90;
function heading(points) {
  let left = REACH_M;
  const [ox, oz] = points[0];
  let x = ox, z = oz;
  for (let i = 1; i < points.length && left > 0; i++) {
    const dx = points[i][0] - points[i - 1][0], dz = points[i][1] - points[i - 1][1], m = Math.hypot(dx, dz) || 1, k = Math.min(1, left / m);
    x = points[i - 1][0] + dx * k; z = points[i - 1][1] + dz * k; left -= m;
  }
  const m = Math.hypot(x - ox, z - oz) || 1;
  return [(x - ox) / m, (z - oz) / m];
}

const along = (points) => {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return at;
};

/** Points of an edge from the junction outward. */
const outward = (edge, j) => {
  const a = edge.points[0], b = edge.points.at(-1);
  const fromEnd = Math.hypot(b[0] - j.x, b[1] - j.z) < Math.hypot(a[0] - j.x, a[1] - j.z);
  return { points: fromEnd ? [...edge.points].reverse() : edge.points, inbound: !edge.oneway || fromEnd, outbound: !edge.oneway || !fromEnd };
};

/** A rectangle, or a triangle as a quad with its last corner doubled. `v` right of travel, `t` ahead. */
function shape(quads, frame, corners, half = null) {
  const c = corners.map(([v, t]) => frame(v, t));
  // Straight strips wear at their edges; arrow heads and bends keep a clean edge.
  const [v0, t0] = corners[0], [v2, t2] = corners[2], cv = (v0 + v2) / 2, ct = (t0 + t2) / 2;
  quads.push({ corners: c, uv: half ? corners.map(([v, t]) => [v - cv, t - ct]) : corners.map(() => [0, 0]), half: half ?? [1, 1] });
}
const strip = (quads, frame, v, t0, t1, halfWidth) =>
  shape(quads, frame, [[v - halfWidth, t0], [v + halfWidth, t0], [v + halfWidth, t1], [v - halfWidth, t1]], [halfWidth, (t1 - t0) / 2]);

/** One lane arrow, tail at t = 0. */
function arrow(quads, frame, v, kinds) {
  const head = (tip, a, b) => shape(quads, frame, [a, b, tip, tip]);
  if (kinds.includes('s')) {
    strip(quads, frame, v, 0, ARROW_M - 1.3, 0.09);
    head([v, ARROW_M], [v - 0.38, ARROW_M - 1.3], [v + 0.38, ARROW_M - 1.3]);
  } else strip(quads, frame, v, 0, ARROW_M - 1.5, 0.09);
  for (const [kind, side] of [['l', -1], ['r', 1]]) {
    if (!kinds.includes(kind)) continue;
    const y = kinds.includes('s') ? 0.9 : ARROW_M - 1.6;
    // The stem leans over to the side it turns to, then the head points across the lane.
    shape(quads, frame, [[v - 0.09, y - 0.12], [v + 0.09, y - 0.12], [v + side * 0.48, y + 0.92], [v + side * 0.48, y + 0.62]]);
    head([v + side * 1.02, y + 0.77], [v + side * 0.45, y + 0.2], [v + side * 0.45, y + 1.34]);
  }
}

/**
 * paint(edge): the white quads on the edge's two junction ends. paint.mouth(edge, x, z): how far from the
 * end at (x, z) the lane stripes start, so that none lies in a junction box or over a crosswalk.
 * paint.refresh(): the table has more records now (the whole city is in); returns the streets that they touch.
 */
export function createJunctionPaint(roads, markings) {
  const edges = new Map(roads.edges.map(e => [e.id, e])), records = junctionLegs(markings);
  function paint(edge) {
    const quads = [];
    for (const raw of records.of(edge.id)) {
      const j = decodeJunction(raw), leg = j?.legs.find(l => l.edge === edge.id);
      if (!leg || !(leg.to > leg.from)) continue;
      const own = outward(edge, j);
      if (!own.inbound) continue;
      const { count, width } = approachLanes(edge), laneM = width / count, half = edge.widthM / 2;
      const at = (l, t, v) => [j.x + l.ox + l.ux * t - l.uz * v, j.z + l.oz + l.uz * t + l.ux * v];
      const stop = leg.stopAt > 0 ? leg.stopAt : leg.to + LIMIT_GAP_M;
      // Lateral positions grow to the driver's right, from the leg's middle line.
      const frame = (right, ahead) => at(leg, stop - ahead, -right);
      if (!(leg.stopAt > 0)) {
        const v0 = edge.oneway ? -half + GUTTER_M : 0.15, v1 = half - GUTTER_M;
        shape(quads, frame, [[v0, -LIMIT_M], [v1, -LIMIT_M], [v1, 0], [v0, 0]], [(v1 - v0) / 2, LIMIT_M / 2]);
      }
      // Where the other legs lead, seen by this driver.
      const exits = { left: false, straight: null, right: false }, [ox, oz] = heading(own.points), hx = -ox, hz = -oz;
      let turn = STRAIGHT;
      for (const other of j.legs) {
        const e = edges.get(other.edge);
        if (other === leg || !e) continue;
        const away = outward(e, j);
        if (!away.outbound) continue;
        const [ux, uz] = heading(away.points), angle = Math.atan2(hx * uz - hz * ux, hx * ux + hz * uz);
        if (Math.abs(angle) < turn) { turn = Math.abs(angle); exits.straight = { leg: other, edge: e }; }
        else if (Math.abs(angle) >= STRAIGHT && Math.abs(angle) < BACK) exits[angle < 0 ? 'left' : 'right'] = true;
      }
      const stations = along(own.points), length = stations.at(-1);
      const place = (d) => {
        let i = 1;
        while (i < stations.length - 1 && stations[i] < d) i++;
        const [ax, az] = own.points[i - 1], [bx, bz] = own.points[i], m = stations[i] - stations[i - 1] || 1, k = (d - stations[i - 1]) / m;
        return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, ux: (bx - ax) / m, uz: (bz - az) / m };
      };
      const kinds = laneArrows(count, exits);
      ARROW_BACK_M.forEach((back, set) => {
        const tail = stop + back + ARROW_M;
        if (!kinds.length || tail + (set ? 30 : 10) > length) return;
        const p = place(tail);
        const lane = (right, ahead) => [p.x - p.ux * ahead + p.uz * right, p.z - p.uz * ahead - p.ux * right];
        kinds.forEach((kind, i) => arrow(quads, lane, half - laneM * (i + 0.5), kind));
      });
      // Dotted guides carry the lane lines over the open asphalt to the same street's far side.
      const through = exits.straight;
      if (!through || through.edge.name !== edge.name) continue;
      // Lanes are matched from the median: the far side may have one lane more or less by the curb.
      const beyond = approachLanes(through.edge), far = through.leg, farHalf = through.edge.widthM / 2;
      const farLaneM = beyond.width / beyond.count, median = edge.oneway ? -half : 0, farMedian = through.edge.oneway ? -farHalf : 0;
      for (let i = 1; i < Math.min(count, beyond.count); i++) {
        const a = at(leg, leg.from - 0.4, -(median + laneM * i)), b = at(far, far.from - 0.4, farMedian + farLaneM * i);
        const dx = b[0] - a[0], dz = b[1] - a[1], span = Math.hypot(dx, dz);
        if (span < GUIDE.min || span > GUIDE.max || (dx * hx + dz * hz) / span < 0.8) continue;
        const ux = dx / span, uz = dz / span, guide = (right, ahead) => [a[0] + ux * ahead - uz * right, a[1] + uz * ahead + ux * right];
        for (let s = GUIDE.pitch / 2; s + GUIDE.dash < span; s += GUIDE.pitch) strip(quads, guide, 0, s, s + GUIDE.dash, GUIDE.half);
      }
    }
    return quads;
  }
  paint.mouth = (edge, x, z) => {
    let mouth = 0;
    for (const raw of records.of(edge.id)) {
      const j = decodeJunction(raw), leg = j?.legs.find(l => l.edge === edge.id);
      if (!leg || Math.hypot(j.x - x, j.z - z) > END_M) continue;
      // Measured from the edge's own end, which a corrected street has beside the node.
      const inset = (x - j.x - leg.ox) * leg.ux + (z - j.z - leg.oz) * leg.uz;
      mouth = Math.max(mouth, (leg.stopAt > 0 ? leg.stopAt : leg.to + LIMIT_GAP_M) + LIMIT_M - inset);
    }
    return mouth;
  };
  paint.refresh = records.refresh;
  return paint;
}
