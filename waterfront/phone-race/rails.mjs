// The two sides of the course: one smooth rail along each side of the street, all the way, at the curb. A car that drives into
// it slides along and goes on. It cannot get stuck at a house or a lamp post, or get lost in a side street, and a driver who
// brakes too late for a corner is led round its outside. Where the street is open (cross streets, the outside of the corners)
// race barriers stand along the rail (looks/barriers.js, from `places`), so the player sees it.
// Beside parked cars (looks/parked.json) the rail runs along their doors. Pure: no three.js, no DOM.
import { buildWorld, circleBlocked } from '../../src/sim/world.ts';
import { finder } from './looks/road-shape.mjs';

export const RAIL = Object.freeze({
  step: 2,        // metres between the places where its distance from the middle is worked out
  curb: .15,      // how far past the curb's face a car's side can go (the tire is at the curb then)
  row: 2.25,      // how far a row of parked cars reaches from the curb
  open: 6.6,      // where the asphalt is wide open for `wide` metres and more, at least this far from the middle
  wide: 60,
  slope: .06,     // how fast it comes toward the road, metres per metre: at 120 mph a car meets it at 3 m/s and slides along (at .18 it rolled over)
  bend: .3,       // a turn of the street sharper than this (radians) gets an arc
  room: .7,       // from the race line to the arc on the outside: this share of the street's half width
  radius: 22,     // the largest arc
  inner: 5,       // the radius on the inside
  push: 2.4,      // on the way into a corner the outside is so much wider
  facet: .09,     // radians between two points of an arc
  thick: 3, piece: 14, // of a wall: metres deep, and how many points long
  barrier: 1.95,  // metres between two barriers
});

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The sharp turns of the route: [{ a, b, h1, h2, turn }]: from metre a to b the heading goes from h1 to h2 (turn above 0: to the right). */
export function bends(route) {
  const heading = (s) => route.at(s).heading, out = [];
  for (let s = 6, last = null; s < route.length - 6; s++) {
    if (Math.abs(wrap(heading(s + 1) - heading(s))) < .06) continue;
    if (last && s - last.b < 22) last.b = s; else out.push(last = { a: s, b: s });
  }
  return out.map(({ a, b }) => ({ a: a - 1, b: b + 2 })).map(({ a, b }) => ({ a, b, h1: heading(a), h2: heading(b), turn: wrap(heading(b) - heading(a)) })).filter((it) => Math.abs(it.turn) > RAIL.bend);
}

/** The gaps in the curb of each side, [left, right]: cross streets, as [from, to] in metres of the race. */
export function openings({ race, curbs }) {
  const n = Math.ceil(race.length) + 1, has = [new Uint8Array(n), new Uint8Array(n)], near = finder(race);
  for (const it of curbs.segments) {
    const a = near(it.a.x, it.a.z), b = near(it.b.x, it.b.z);
    if (!a || !b || Math.abs(a.s - b.s) > 30) continue;
    for (let s = Math.floor(Math.min(a.s, b.s)); s <= Math.max(a.s, b.s) && s < n; s++) has[a.lat > 0 ? 1 : 0][s] = 1;
  }
  return has.map((side) => { const out = []; let open = -1; side.forEach((on, s) => { if (!on) { if (open < 0) open = s; } else { if (open >= 0 && s - open >= 6) out.push([open, s]); open = -1; } }); return out; });
}

/**
 * The rails of the course. data: readPhoneRace(); route: the race's route; parked: the rows of parked cars.
 * Returns { sides: [left, right] as [{ x, z, s, arc }], buildings, places } (places: where the race barriers stand).
 */
export function createRails(data, route, { parked = [] } = {}) {
  const { race, world } = data, n = Math.floor(route.length / RAIL.step), corners = bends(route), gaps = openings(data), sides = [], places = [], buildings = [];
  const width = (s, side) => race.points[clamp(Math.round(s / race.step), 0, race.points.length - 1)][side < 0 ? 4 : 5];
  for (const side of [-1, 1]) {
    // how far from the middle, every `step` metres: the curb, a house that stands farther out than it, parked cars
    const out = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const s = i * RAIL.step, open = gaps[side < 0 ? 0 : 1].some(([from, to]) => to - from >= RAIL.wide && s > from && s < to), curb = Math.max(width(s, side) + RAIL.curb, open ? RAIL.open : 0); out[i] = curb;
      for (let d = curb - 2.4; d <= curb; d += .2) { const p = route.at(s, side * (d + .1)); if (circleBlocked(world, p.x, p.z, .12)) { out[i] = d; break; } }
    }
    for (const row of parked) if (row.side === side) for (let i = Math.floor(row.from / RAIL.step); i <= Math.ceil(row.to / RAIL.step); i++) out[i] = Math.min(out[i], width(i * RAIL.step, side) - RAIL.row);
    for (let i = 1; i <= n; i++) out[i] = Math.min(out[i], out[i - 1] + RAIL.slope * RAIL.step);
    for (let i = n - 1; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] + RAIL.slope * RAIL.step);
    const at = (s) => { const t = clamp(s / RAIL.step, 0, n - 1e-6), i = Math.floor(t); return out[i] + (out[i + 1] - out[i]) * (t - i); };
    // the corners: an arc from one line to the next
    const arcs = corners.map((c) => arcOf(route, c, side, at)), line = [];
    for (let s = 0; s <= route.length; s += RAIL.step * 2) {
      const arc = arcs.find((a) => s > a.from - 1 && s < a.to + 1);
      if (arc) { if (!arc.done) { arc.done = true; line.push(...arc.points.map(([x, z], i, all) => ({ x, z, s: arc.from + (arc.to - arc.from) * i / (all.length - 1), arc: arc.outer ? arc.turn : 0 }))); } continue; }
      // (before a corner its outside gets wider)
      const next = arcs.find((a) => a.outer && s <= a.from && s > a.from - 14), p = route.at(s, side * (at(s) + (next ? next.push * (1 - (next.from - s) / 14) : 0)));
      line.push({ x: p.x, z: p.z, s, arc: 0 });
    }
    smooth(line); sides.push(line); buildings.push(...walls(line, side));
    places.push(...barriers(line, side, gaps[side < 0 ? 0 : 1]));
  }
  return { sides, buildings, places };
}

/** One corner on one side: { from, to } in metres of the race, and the points of the arc between the two lines. */
function arcOf(route, { a, b, h1, h2, turn }, side, at) {
  const outer = Math.sign(turn) !== side, A = route.at(a), B = route.at(b), half = Math.abs(turn) / 2, push = outer ? RAIL.push * Math.min(1, Math.abs(turn) / 1.2) : 0;
  const t1 = [Math.sin(h1), -Math.cos(h1)], t2 = [Math.sin(h2), -Math.cos(h2)], cross = t1[0] * t2[1] - t1[1] * t2[0], race = [];
  for (let s = a - 24; s <= b + 24; s++) race.push(route.at(s));
  const mid = [t2[0] - t1[0], t2[1] - t1[1]], l = Math.hypot(...mid); // (from the corner to the middle of its arc)
  let from = a, to = b, R, C;
  for (let k = 0; k < 5; k++) {
    // the two lines beside the street before and after the corner, and where they meet: O
    const d1 = side * (at(from) + push), d2 = side * at(to), P = [A.x - t1[1] * d1, A.z + t1[0] * d1], Q = [B.x - t2[1] * d2, B.z + t2[0] * d2];
    const u = ((Q[0] - P[0]) * t2[1] - (Q[1] - P[1]) * t2[0]) / cross, O = [P[0] + t1[0] * u, P[1] + t1[1] * u], v = (O[0] - Q[0]) * t2[0] + (O[1] - Q[1]) * t2[1];
    const centre = (r) => [O[0] + mid[0] / l * r / Math.cos(half), O[1] + mid[1] / l * r / Math.cos(half)], room = RAIL.room * Math.min(Math.abs(d1), Math.abs(d2));
    R = outer ? RAIL.radius : RAIL.inner;
    // (the race line across from the arc keeps its distance from it)
    const near = (r, [x, z]) => race.some((p) => { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); return -(dx * mid[0] + dz * mid[1]) >= l * d * Math.cos(half) && r - d < room; });
    if (outer) while (R > 6 && near(R, centre(R))) R -= .5;
    const T = R * Math.tan(half);
    from = a + u - T; to = b + v + T; C = centre(R);
  }
  const points = [], count = Math.max(2, Math.ceil(Math.abs(turn) / RAIL.facet)), sign = Math.sign(turn);
  for (let i = 0; i <= count; i++) { const h = h1 + turn * i / count; points.push([C[0] - Math.cos(h) * R * sign, C[1] - Math.sin(h) * R * sign]); }
  // (the street's own small bends between a and b are not followed)
  return { from: Math.min(from, a), to: Math.max(to, b), outer, push, turn: sign, points };
}

/** Small kinks of the street become soft bends. (The arcs stay.) */
function smooth(line) {
  for (let round = 0; round < 2; round++) {
    let bx = line[0].x, bz = line[0].z;
    for (let i = 1; i < line.length - 1; i++) { const p = line[i], c = line[i + 1], { x, z } = p; if (!p.arc && !line[i - 1].arc && !c.arc) { p.x = (bx + 2 * x + c.x) / 4; p.z = (bz + 2 * z + c.z) / 4; } bx = x; bz = z; }
  }
}

/** The rail as walls of `piece` points. Each begins and ends behind its neighbor, so a car slides over the joint. */
function walls(line, side) {
  const out = [], normal = (i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [-(b.z - a.z) / l * side, (b.x - a.x) / l * side]; };
  for (let from = 0; from < line.length - 1; from += RAIL.piece) {
    const a = Math.max(0, from - 1), b = Math.min(line.length - 1, from + RAIL.piece + 1), front = [], back = [];
    for (let i = a; i <= b; i++) { const [nx, nz] = normal(i), { x, z } = line[i], d = i === a || i === b ? .6 : 0; front.push([x + nx * d, z + nz * d]); back.unshift([x + nx * RAIL.thick, z + nz * RAIL.thick]); }
    out.push({ id: `rail:${side}:${from}`, footprint: [...front, ...back], baseY: -100, topY: 400 });
  }
  return out;
}

/** Where the race barriers stand: along the arcs on the outside of the corners, and across the cross streets. `side`: 1 when the road is on the right of `heading`. */
function barriers(line, side, gaps) {
  const out = [];
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], l = Math.hypot(b.x - a.x, b.z - a.z), corner = a.arc && b.arc, open = corner || gaps.some(([from, to]) => a.s >= from - 3 && b.s <= to + 3);
    if (!open) { left = 0; continue; }
    for (left = left || RAIL.barrier / 2; left <= l; left += RAIL.barrier) { const t = left / l; out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: Math.atan2(b.x - a.x, -(b.z - a.z)), side: -side, corner: Boolean(corner), turn: corner ? b.arc : 0 }); }
    left -= l;
  }
  return out;
}

/** The world the race drives in: the ground of `world`, and the rails in place of its houses and shore. */
export function railedWorld(world, buildings) {
  const { cells, cellBoxes } = buildWorld([{ tileId: 'rails', buildings }]);
  return { ...world, cells, cellBoxes, walls: null };
}

/** The same route with less street beside parked cars: the rivals keep their distance from them as from a curb. */
export function besideRows(route, rows) {
  const spans = rows.map((row) => [row.from - RAIL.row / RAIL.slope, row.to + RAIL.row / RAIL.slope]), less = new Map(route.streets.map((street) => [street, Object.freeze({ ...street, width: street.width - 2 * RAIL.row })]));
  return { ...route, street(s) { const street = route.street(s); return spans.some(([a, b]) => s > a && s < b) ? less.get(street) : street; } };
}
