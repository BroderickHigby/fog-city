// Search & park, in Node only (the spec and the one-off script that wrote the challenges): a block's
// painted bays and rules worked out from the city's own data, so the committed challenges can be checked
// against it. Not imported by the game.
//
// The bays are the curb gaps the kerb cars leave. street-life/plan.mjs planKerb picks each kerb car from its
// street's id, side and length alone, then drops some (a hydrant, a garage, a building, a taken spot): in
// Node, without garages and buildings, it gives every car the game can put there and maybe a few more, so a
// gap here is a gap in the game. Corners (7.5 m at a junction, the kerb cars' own gap) get no bay.
import { planKerb, pointGrid } from '../../street-life/plan.mjs';
import { park } from './park.mjs';

const R = park.rules;
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** The city's data a derivation reads: `{ roads (prepared), world, ground, parking, cleaning, hydrants, signs }`. */
export function deriveContext({ roads, ground, water, parking, cleaning, hydrants, signs }) {
  const rules = new Map();
  for (const r of parking.rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  return {
    roads, ground, water, degree, kinds: rules, parking, cleaning,
    hydrantList: hydrants.hydrants,
    hydrants: pointGrid(hydrants.hydrants.map((h) => [h.x, h.z])),
    noPark: pointGrid(signs.curb.filter((s) => s.kind === 'noParking' || s.kind === 'tow').map((s) => [s.x, s.z])),
  };
}

/** A block's records, by side, in the challenge's shape (parking.json's and street-cleaning.json's fields). */
export function blockRules(ctx, edgeId) {
  const rules = { L: [], R: [] }, cleaning = { L: [], R: [] };
  for (const r of ctx.parking.rules) if (r.edge === edgeId) rules[r.side].push({ kind: r.kind, days: r.days, from: r.from, to: r.to, hourLimit: r.hourLimit });
  for (const c of ctx.cleaning.rules) if (c.edge === edgeId) cleaning[c.side].push({ day: c.day, fromHour: c.fromHour, toHour: c.toHour, weeks: c.weeks });
  return { rules, cleaning };
}

/**
 * The bays of a straight block `edgeId`: [{ side, s, why? }], `s` m from the edge's `a` to the bay's middle.
 * A side with no posted rule gets none. `why: 'hydrant'` when a hydrant is within 15 feet of the bay.
 */
export function deriveBays(ctx, edgeId) {
  const e = ctx.roads.edges.find((x) => x.id === edgeId);
  if (!e || e.points.length !== 2) throw new Error(`${edgeId}: not a straight block`);
  const [[ax, az], [bx, bz]] = e.points, len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len;
  const pad = 20, box = [Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad];
  const { cars } = planKerb(box, { roads: ctx.roads, rules: ctx.kinds, degree: ctx.degree, ground: ctx.ground, hydrants: ctx.hydrants, noPark: ctx.noPark,
    garages: pointGrid([]), trees: null, occupied: null, district: null, buildings: [], water: ctx.water });
  const corner = (n) => ((ctx.degree.get(n) ?? 0) >= 3 ? 7.5 : 1.5);
  const bays = [];
  for (const side of ['L', 'R']) {
    if (!ctx.kinds.has(edgeId + '/' + side)) continue;
    const sign = side === 'R' ? 1 : -1, taken = [];
    for (const c of cars) {
      const dx = c.x - ax, dz = c.z - az, s = dx * tx + dz * tz, o = -dx * tz + dz * tx;
      if (o * sign <= 0 || Math.abs(o) > e.widthM / 2 + 1 || s < -10 || s > len + 10) continue;
      taken.push([s - c.half, s + c.half]);
    }
    taken.sort((p, q) => p[0] - q[0]);
    // the free stretches between the corners and the cars, a little clear of each car
    let from = corner(e.a);
    const gaps = [];
    for (const [s0, s1] of [...taken, [len - corner(e.b), Infinity]]) {
      if (s0 - 0.2 > from) gaps.push([from, s0 - 0.2]);
      from = Math.max(from, s1 + 0.2);
    }
    for (const [g0, g1] of gaps) {
      const n = Math.floor((g1 - g0) / R.bayLength);
      const first = (g0 + g1) / 2 - (n - 1) * R.bayLength / 2;
      for (let i = 0; i < n; i++) {
        const s = first + i * R.bayLength, o = (e.widthM / 2) * sign;
        const cx = ax + tx * s - tz * o, cz = az + tz * s + tx * o;
        const near = ctx.hydrantList.some((h) => {
          const dx = h.x - cx, dz = h.z - cz, a = dx * tx + dz * tz, b = -dx * tz + dz * tx;
          return Math.abs(a) < R.bayLength / 2 + R.hydrant && b * sign > -1 && Math.abs(b) < 5;
        });
        bays.push(near ? { side, s: round(s), why: 'hydrant' } : { side, s: round(s) });
      }
    }
  }
  return { edge: { id: e.id, a: [ax, az], b: [bx, bz], width: e.widthM, oneway: Boolean(e.oneway) }, name: e.name, bays };
}

/**
 * A start a block before `edgeId`'s `a` (or `b`) end, on the street that leads into it (same name), `back` m from the
 * corner, in the lane that drives toward it: { x, z, heading }.
 */
export function deriveStart(ctx, edgeId, back = 60, end = 'a') {
  const found = ctx.roads.edges.find((x) => x.id === edgeId);
  // (from the `b` end: the same block turned round)
  const e = end === 'a' ? found : { ...found, a: found.b, b: found.a, points: [...found.points].reverse() };
  // (the street's own block before it; else the drivable street into the corner that runs most nearly its way)
  const [[ax, az], [bx, bz]] = e.points, el = Math.hypot(bx - ax, bz - az);
  const into = ctx.roads.edges.filter((x) => x.id !== e.id && x.points.length >= 2 && x.kind !== 'service' && (x.b === e.a || (!x.oneway && x.a === e.a)));
  const lined = (x) => { const p = x.b === e.a ? x.points : [...x.points].reverse(), [px, pz] = p[p.length - 2], [qx, qz] = p[p.length - 1];
    return ((qx - px) * (bx - ax) + (qz - pz) * (bz - az)) / (Math.hypot(qx - px, qz - pz) * el); };
  const prev = into.find((x) => x.name === e.name) ?? into.filter((x) => lined(x) > 0.9).sort((p, q) => lined(q) - lined(p))[0];
  if (!prev) throw new Error(`${edgeId}: no block before it`);
  const pts = prev.b === e.a ? prev.points : [...prev.points].reverse();
  // walk back from the corner along the polyline
  let i = pts.length - 1, left = back, x = pts[i][0], z = pts[i][1];
  while (i > 0) {
    const [px, pz] = pts[i - 1], l = Math.hypot(x - px, z - pz);
    if (l >= left) { x += (px - x) * left / l; z += (pz - z) * left / l; break; }
    left -= l; x = px; z = pz; i--;
  }
  const [cx, cz] = pts[pts.length - 1], d = Math.hypot(cx - x, cz - z), tx = (cx - x) / d, tz = (cz - z) / d;
  const lane = prev.oneway ? 0 : prev.widthM / 4 - 0.4; // (the right-hand lane of a two-way street)
  return { x: round(x - tz * lane), z: round(z + tx * lane), heading: round(Math.atan2(tx, -tz), 4) };
}
