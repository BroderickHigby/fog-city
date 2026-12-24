// The two sides of the course: one smooth rail along each side of the street, all the way, at the curb. A car that drives into
// it slides along and goes on. It cannot get stuck at a house or a lamp post, or get lost in a side street, and a driver who
// brakes too late for a corner is led round its outside. Where the street is open (cross streets, the outside of the corners)
// race barriers stand along the rail (looks/barriers.js, from `places`), so the player sees it.
// Beside parked cars (looks/parked.json) the rail runs along their doors. Pure: no three.js, no DOM.
import { buildWorld, circleBlocked } from '../../src/sim/world.ts';
import { bends } from './easy-line.mjs';
import { finder } from './looks/road-shape.mjs';

export { bends };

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
  off: .9,        // where the rail is so far from the curb it gets barriers (not at the ends of a row of parked cars: there it is on its way to them)
  near: .4,       // and on both sides of such a place up to here
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The curbs of each side, [left, right]: [{ a, b, from, to }], from metre to metre of the race. */
function curbsOf({ race, curbs }) {
  const near = finder(race), out = [[], []];
  for (const { a, b } of curbs.segments) {
    const p = near(a.x, a.z), q = near(b.x, b.z);
    if (p && q && Math.abs(p.s - q.s) <= 30) out[p.lat > 0 ? 1 : 0].push({ a, b, from: Math.floor(Math.min(p.s, q.s)), to: Math.max(p.s, q.s) });
  }
  return out;
}

/** The gaps in the curb of each side, [left, right]: cross streets, as [from, to] in metres of the race. */
export function openings(data, curbs = curbsOf(data)) {
  const n = Math.ceil(data.race.length) + 1;
  return curbs.map((side) => {
    const has = new Uint8Array(n), out = []; let open = -1;
    for (const { from, to } of side) for (let s = from; s <= to && s < n; s++) has[s] = 1;
    has.forEach((on, s) => { if (!on) { if (open < 0) open = s; } else { if (open >= 0 && s - open >= 6) out.push([open, s]); open = -1; } });
    return out;
  });
}

/** How far a spot near metre `s` is from the next curb of `side` (curbsOf): metres, at most 9. */
function toCurb(side) {
  const bins = new Map(), M = 16;
  for (const it of side) for (let k = Math.floor((it.from - 9) / M); k <= Math.floor((it.to + 9) / M); k++) { if (!bins.has(k)) bins.set(k, []); bins.get(k).push(it); }
  return (p, s) => (bins.get(Math.floor(s / M)) ?? []).reduce((least, { a, b }) => {
    const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return Math.min(least, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
  }, 9);
}

/**
 * The rails of the course. data: readPhoneRace(); route: the line the cars drive (easy-line.mjs); parked: the rows of parked cars.
 * Returns { sides: [left, right] as [{ x, z, s, arc, off (metres to the curb) }], buildings, places } (places: where the race barriers stand).
 */
export function createRails(data, route, { parked = [] } = {}) {
  const { race, world, route: street } = data, n = Math.floor(route.length / RAIL.step), corners = bends(route, RAIL.bend), stones = curbsOf(data), gaps = openings(data, stones), sides = [], places = [], buildings = [];
  const width = (s, side) => race.points[clamp(Math.round(s / race.step), 0, race.points.length - 1)][side < 0 ? 4 : 5], shift = (s) => route.shift?.(s) ?? 0;
  for (const side of [-1, 1]) {
    const rows = parked.filter((row) => row.side === side), stone = toCurb(stones[side < 0 ? 0 : 1]), holes = gaps[side < 0 ? 0 : 1].filter(([from, to]) => to - from >= RAIL.wide);
    // how far a car may go from the street's middle at metre s: to the curb, or to the parked cars
    const curbed = (s) => Math.max(width(s, side) + RAIL.curb, holes.some(([from, to]) => s > from && s < to) ? RAIL.open : 0);
    const inRow = (s) => rows.some((row) => s >= Math.floor(row.from / RAIL.step) * RAIL.step && s <= Math.ceil(row.to / RAIL.step) * RAIL.step), limit = (s) => (inRow(s) ? Math.min(curbed(s), width(s, side) - RAIL.row) : curbed(s));
    // and the same from the line the cars drive, which is not the middle everywhere
    const across = (s, far) => {
      if (Math.abs(shift(s - 6)) + Math.abs(shift(s)) + Math.abs(shift(s + 6)) < .02) return far(s);
      const p = route.at(s), sin = Math.sin(p.heading), cos = Math.cos(p.heading); let least = Infinity;
      for (let k = Math.max(0, s - 12); k <= Math.min(street.length, s + 12); k++) { const q = street.at(k, side * far(k)), dx = q.x - p.x, dz = q.z - p.z; if (Math.abs(dx * sin - dz * cos) < 1.5) least = Math.min(least, side * (dx * cos + dz * sin)); }
      return Number.isFinite(least) ? least : far(s) + side * -shift(s);
    };
    // how far from the line, every `step` metres: the curb, a house that stands farther out than it, parked cars
    const out = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const s = i * RAIL.step, curb = across(s, curbed); out[i] = curb;
      for (let d = curb - 2.4; d <= curb; d += .2) { const p = route.at(s, side * (d + .1)); if (circleBlocked(world, p.x, p.z, .12)) { out[i] = d; break; } }
      out[i] = Math.min(out[i], across(s, limit));
    }
    for (let i = 1; i <= n; i++) out[i] = Math.min(out[i], out[i - 1] + RAIL.slope * RAIL.step);
    for (let i = n - 1; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] + RAIL.slope * RAIL.step);
    const at = (s) => { const t = clamp(s / RAIL.step, 0, n - 1e-6), i = Math.floor(t); return out[i] + (out[i + 1] - out[i]) * (t - i); };
    const beside = (s) => rows.some((row) => s > row.from - RAIL.row / RAIL.slope - 2 && s < row.to + RAIL.row / RAIL.slope + 2);
    // the corners: an arc from one line to the next
    const arcs = corners.map((c) => arcOf(route, c, side, at)), line = [];
    for (let s = 0; s <= route.length; s += RAIL.step * 2) {
      const arc = arcs.find((a) => s > a.from - 1 && s < a.to + 1);
      if (arc) { if (!arc.done) { arc.done = true; line.push(...arc.points.map(([x, z], i, all) => { const m = arc.from + (arc.to - arc.from) * i / (all.length - 1); return { x, z, s: m, arc: arc.outer ? arc.turn : 0, off: arc.outer || m > race.finish.s ? 0 : stone({ x, z }, m) }; })); } continue; }
      // (before a corner its outside gets wider)
      const next = arcs.find((a) => a.outer && s <= a.from && s > a.from - 14), p = route.at(s, side * (at(s) + (next ? next.push * (1 - (next.from - s) / 14) : 0)));
      line.push({ x: p.x, z: p.z, s, arc: 0, off: beside(s) || s > race.finish.s ? 0 : stone(p, s) });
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

/** Where the race barriers stand: along the arcs on the outside of the corners, across the cross streets, and where the rail leaves the curb. `side`: 1 when the road is on the right of `heading`. */
function barriers(line, side, gaps) {
  const out = [], away = line.map((p) => p.arc !== 0 || p.off > RAIL.off), grow = (i, from) => { if (away[from] && line[i].off > RAIL.near) away[i] = true; };
  for (let i = 1; i < line.length; i++) grow(i, i - 1);
  for (let i = line.length - 2; i >= 0; i--) grow(i, i + 1);
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], l = Math.hypot(b.x - a.x, b.z - a.z), corner = a.arc && b.arc, open = (away[i - 1] && away[i]) || gaps.some(([from, to]) => a.s >= from - 3 && b.s <= to + 3);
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

/**
 * The same route with less street beside parked cars: the rivals keep their distance from them as from a curb. `width` is
 * narrower on both sides, so that they stay about the middle; `left` and `right` say how far from the middle the street is free.
 */
export function besideRows(route, rows) {
  const spans = rows.map((row) => ({ left: row.side < 0, a: row.from - RAIL.row / RAIL.slope, b: row.to + RAIL.row / RAIL.slope })), less = new Map();
  const narrow = (street, left, right) => {
    const kept = less.get(street) ?? less.set(street, new Map()).get(street), key = left + 2 * right, half = street.width / 2;
    if (!kept.has(key)) kept.set(key, Object.freeze({ ...street, width: street.width - 2 * RAIL.row, left: half - left * RAIL.row, right: half - right * RAIL.row }));
    return kept.get(key);
  };
  return { ...route, street(s) {
    const street = route.street(s); let left = 0, right = 0;
    for (const it of spans) if (s > it.a && s < it.b) { if (it.left) left = 1; else right = 1; }
    return left || right ? narrow(street, left, right) : street;
  } };
}
