// The way of a car that flees through the streets: it goes on for as long as anybody drives it, wide streets first, straight on for a
// few blocks and then round a corner. It is a line of points 1.5 m apart along its own half of the road, with round corners, and it has
// the face that missions/chase/hunter.mjs drives along: at(s), bend(s), car(). Pure: no DOM, no three.js.
export const STEP_M = 1.5;
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const WAY = Object.freeze({
  /** Planned so far ahead (m). So many points on either side of one are taken together: a corner of the map becomes a bend. */
  ahead: 420, round: 7,
  /** It goes round a corner after so many metres on one street, and no corner is sharper than this (rad). */
  straight: [180, 420], sharpest: 1.95,
  /** What a street is worth to it. A narrower one than this (m) only when there is no other. */
  kinds: Object.freeze({ arterial: 3, collector: 2.2, residential: 1 }), narrowM: 8,
  /** Parked cars and the curb take so much of each side (m). */
  edgeM: 2.6,
});
/** Where in the road it drives (m to the right of its middle), by the road's width: its own lane, clear of the parked cars. */
export const laneOf = (edge) => (edge.oneway ? 0 : clamp((edge.widthM ?? 11) / 4 - 0.4, 1.2, 3.4));
/** How far it may leave its lane there: { left (minus), right } in metres. */
export function roomOf(edge) {
  const lane = laneOf(edge), half = Math.max(3.4, (edge.widthM ?? 11) / 2) - WAY.edgeM;
  return { left: Math.max(-4.6, Math.min(0, -half - lane)), right: clamp(half - lane, 0, 3.4) };
}
/** The same street the other way, against its arrow too. */
export const turned = (exit) => ({ edge: exit.edge, from: exit.to, to: exit.from, points: [...exit.points].reverse() });
const headingOut = (e) => Math.atan2(e.points[1][0] - e.points[0][0], -(e.points[1][1] - e.points[0][1]));
const headingIn = (e) => Math.atan2(e.points.at(-1)[0] - e.points.at(-2)[0], -(e.points.at(-1)[1] - e.points.at(-2)[1]));
const lengthOf = (e) => { let m = 0; for (let i = 1; i < e.points.length; i++) m += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]); return m; };
/** The metre of a street nearest to { x, z }. */
function metreOf(exit, { x, z }) {
  let best = 0, least = Infinity, m = 0;
  for (let i = 1; i < exit.points.length; i++) {
    const [ax, az] = exit.points[i - 1], [bx, bz] = exit.points[i], l = Math.hypot(bx - ax, bz - az) || 1, k = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l), 0, 1);
    const d = Math.hypot(ax + (bx - ax) * k - x, az + (bz - az) * k - z);
    if (d < least) { least = d; best = m + k * l; }
    m += l;
  }
  return best;
}

/**
 * streets   traffic.streets ({ exits, into })
 * first     the street it is on (traffic.wayAt), from   { x, z }: where on it
 * back      so many metres of the street behind that place belong to the way (it comes from there)
 * fits(exit, lane) false for a street that it does not take: walls in its lane, a step in the ground
 */
export function createWay({ exits, into }, first, from, { rand = Math.random, fits = () => true, back = 0 } = {}) {
  const raw = [], pts = [], streets = []; // (raw: its lane, step by step; pts: the same with round corners; streets: [{ s, exit }])
  const next = () => WAY.straight[0] + rand() * (WAY.straight[1] - WAY.straight[0]);
  let street = first, left = 0, on = 0, turnAfter = next(), carS = 0, begin = 0;
  const seen = new Map(), corners = [];

  /** From the end of a street's lane on to where the next one begins: no point stands further from its neighbour than the others. */
  function bridge(x, z, ux, uz) {
    const q = raw.at(-1);
    if (!q) return;
    const dx = x - q.x, dz = z - q.z, n = Math.round(Math.hypot(dx, dz) / STEP_M);
    if (dx * ux + dz * uz < -0.1) return; // (round a corner on its inside the two overlap: made round below)
    for (let k = 1; k < n; k++) raw.push({ x: q.x + (dx * k) / n, z: q.z + (dz * k) / n });
  }
  /** The points of a street from its metre `start` on. */
  function add(exit, start = 0) {
    const lane = laneOf(exit.edge), line = exit.points;
    seen.set(exit.edge.id, (seen.get(exit.edge.id) ?? 0) + 1);
    streets.push({ s: raw.length * STEP_M, exit });
    let m = 0;
    left += start;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i], l = Math.hypot(bx - ax, bz - az);
      if (l < 0.01) continue;
      const ux = (bx - ax) / l, uz = (bz - az) / l;
      if (i === 1) bridge(ax + ux * (left - m) - uz * lane, az + uz * (left - m) + ux * lane, ux, uz);
      // (to the right of the way it goes)
      for (; left < m + l; left += STEP_M) raw.push({ x: ax + ux * (left - m) - uz * lane, z: az + uz * (left - m) + ux * lane });
      m += l;
    }
    left -= m; on += m - start; street = exit;
  }
  /** What comes after the street it is on. */
  function choose() {
    const come = headingIn(street);
    let best = null;
    for (const e of exits.get(street.to) ?? []) {
      if (e.edge === street.edge || !(WAY.kinds[e.edge.kind] > 0)) continue;
      const turn = Math.abs(angle(headingOut(e) - come));
      if (turn > WAY.sharpest || !(exits.get(e.to) ?? []).some((n) => n.edge !== e.edge) || !fits(e, laneOf(e.edge))) continue;
      let w = WAY.kinds[e.edge.kind] * 0.2 ** (seen.get(e.edge.id) ?? 0) * (0.5 + rand()) * ((e.edge.widthM ?? 11) < WAY.narrowM ? 0.05 : 1);
      // (straight on until it has been on this street for a while, then round a corner)
      w *= turn < 0.5 ? (on < turnAfter ? 12 : 0.35) : on < turnAfter ? 0.25 : 3;
      if (!best || w > best.w) best = { e, turn, w };
    }
    return best;
  }
  function plan() {
    while (raw.length * STEP_M < carS + WAY.ahead) {
      const n = choose();
      if (n && n.turn >= 0.5) { corners.push(raw.length * STEP_M); on = 0; turnAfter = next(); }
      // (nowhere on: back the way it came, on the other side of the road)
      add(n?.e ?? turned(street));
    }
    // round corners: each point the middle of its neighbours
    for (let i = pts.length; i < raw.length - WAY.round; i++) {
      let x = 0, z = 0, n = 0;
      const r = Math.min(WAY.round, i);
      for (let k = -r; k <= r; k++) { const w = r + 1 - Math.abs(k), p = raw[i + k]; x += p.x * w; z += p.z * w; n += w; }
      pts.push({ x: x / n, z: z / n });
    }
  }
  {
    // (the street behind the place, round the gentlest corners, as far back as it is to come from)
    const chain = [first], known = new Set([first.edge.id]);
    let m = metreOf(first, from);
    while (m < back) {
      const at = chain[0], out = headingOut(at);
      let best = null, least = 1.6;
      for (const e of into?.get(at.from) ?? []) { const t = Math.abs(angle(headingIn(e) - out)); if (!known.has(e.edge.id) && t < least && fits(e, laneOf(e.edge))) { least = t; best = e; } }
      if (!best) break;
      known.add(best.edge.id); chain.unshift(best); m += lengthOf(best);
    }
    begin = Math.min(back, m);
    chain.forEach((e, i) => add(e, i ? 0 : m - begin));
    on = lengthOf(first) - metreOf(first, from);
    plan();
  }
  const p = (i) => pts[clamp(i, 0, pts.length - 1)], here = { x: 0, z: 0, heading: 0 };
  const heading = (i) => { const a = p(i - 1), b = p(i + 2); return Math.atan2(b.x - a.x, -(b.z - a.z)); };
  const streetAt = (s) => { let i = streets.length - 1; while (i > 0 && streets[i].s > s) i--; return streets[i].exit; };
  return {
    /** The metre of the way beside `from`. */
    begin,
    at(s, out = here) {
      const f = s / STEP_M, i = Math.floor(f), k = f - i, a = p(i), b = p(i + 1), h = heading(i);
      out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k; out.heading = h + angle(heading(i + 1) - h) * k;
      return out;
    },
    /** How sharply it turns there, 1/m (+: to the right). */
    bend: (s) => { const i = Math.round(s / STEP_M); return angle(heading(i + 3) - heading(i - 3)) / (6 * STEP_M); },
    /** The metre the car is at. (hunter.mjs reads it as the place of what a car follows: a car that flees follows nobody) */
    car: () => carS,
    /** The car has come to metre s: the way is planned on. */
    go(s) { carS = Math.max(carS, s); plan(); while (streets.length > 1 && streets[1].s < carS - 60) streets.shift(); },
    /** The corner ahead of metre s, no further than `far` m: { m, side (-1 left, 1 right) } or null. */
    corner(s, far = 90) {
      while (corners.length && corners[0] < s - 5) corners.shift();
      const c = corners[0];
      return c === undefined || c - s > far ? null : { m: Math.max(0, c - s), side: Math.sign(angle(heading(Math.round(c / STEP_M) + 9) - heading(Math.round(c / STEP_M) - 9))) || 1 };
    },
    /** The metre of the way nearest to { x, z } between metre `lo` and `hi`: { s, d (+: right of it), dist }. */
    nearest(x, z, lo = 0, hi = pts.length * STEP_M) {
      let i = -1, dist = Infinity;
      for (let k = Math.max(0, Math.floor(lo / STEP_M)); k < pts.length && k * STEP_M <= hi; k++) { const d = Math.hypot(pts[k].x - x, pts[k].z - z); if (d < dist) { dist = d; i = k; } }
      if (i < 0) return null;
      const h = heading(i), q = p(i), s = Math.sin(h), c = Math.cos(h);
      return { s: i * STEP_M + (x - q.x) * s - (z - q.z) * c, d: (x - q.x) * c + (z - q.z) * s, dist };
    },
    streetAt, room: (s) => roomOf(streetAt(s).edge),
    length: () => pts.length * STEP_M, streets,
  };
}
