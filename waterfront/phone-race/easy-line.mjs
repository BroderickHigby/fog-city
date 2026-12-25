// The line the cars drive: the middle of the street with its small bends drawn out. The map's street turns ten degrees from one
// metre to the next at metre 1,740, and at the crossing at 1,861 it moves five metres to the side within sixteen. Nobody sees a
// corner there, but at 110 mph it was one: the car braked by itself for no reason, and who did not follow hit the rail hard.
// The real corners stay as they are. Metres stay the street's metres. Pure: no three.js, no DOM.
import { pathPoint, projectOnPath } from '../../src/sim/roads.ts';

export const EASE = Object.freeze({
  step: 4,      // metres between two points of the line
  reach: 22,    // a bend is spread over so many metres each way, twice
  corner: .3,   // radians: a turn sharper than this is a corner of the race
  gentle: 70,   // metres: a bend with a larger radius is no corner. Cars, help and rails follow the street there
  clear: 6,     // metres before and after a corner that stay the street's own
  close: .01,   // metres between the line and the straight pieces it is made of
});

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The sharp turns of a route: [{ a, b, h1, h2, turn }]: from metre a to b the heading goes from h1 to h2 (turn above 0: to the right).
 * Turns less than 22 m apart are one corner, and so is one with a small turn the other way right after it. A street that turns
 * hard to the left and then to the right again has two corners.
 */
export function bends(route, sharp = EASE.corner, gentle = EASE.gentle) {
  const heading = (s) => route.at(s).heading, runs = [];
  for (let s = 6; s < route.length - 6; s++) {
    const turn = wrap(heading(s + 1) - heading(s)), last = runs.at(-1);
    if (Math.abs(turn) < .06) continue;
    if (last && s - last.b < 22 && turn * last.turn > 0) { last.b = s; last.turn += turn; } else runs.push({ a: s, b: s, turn });
  }
  const corners = [];
  for (const run of runs) {
    const last = corners.at(-1), other = last && run.turn * last.turn < 0;
    if (last && run.a - last.b < (other ? 18 : 22) && !(other && Math.min(Math.abs(run.turn), Math.abs(last.turn)) > .5)) { last.b = run.b; last.turn += run.turn; } else corners.push({ ...run });
  }
  return corners.map(({ a, b }) => ({ a: a - 1, b: b + 2 })).map(({ a, b }) => ({ a, b, h1: heading(a), h2: heading(b), turn: wrap(heading(b) - heading(a)) })).filter((it) => Math.abs(it.turn) > sharp && it.b - it.a < Math.abs(it.turn) * gentle);
}

/** The mean of `values` (one a metre) over `w(i)` metres each way. */
function spread(values, w) {
  const n = values.length, sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + values[i];
  return values.map((v, i) => { const r = Math.min(Math.round(w(i)), i, n - 1 - i); return r > 0 ? (sum[i + r + 1] - sum[i - r]) / (2 * r + 1) : v; });
}

/**
 * `route` (route.mjs makeRoute) with the easy line in place of the street's middle. straight: [[from, to], ...] (route.json): there
 * the line goes straight from metre to metre, and only then the bends are spread: across a crossing where the street moves aside.
 * New: shift(s): how many metres the line is to the right of the middle, and street(s).width is less by twice that, so nobody
 * leaves the street on the near side.
 */
export function easyLine(route, straight = [], E = EASE) {
  const n = Math.floor(route.length) + 1, corners = bends(route, E.corner).filter((c) => !straight.some(([a, b]) => c.b > a && c.a < b));
  const free = (s) => corners.reduce((least, c) => Math.min(least, Math.max(c.a - E.clear - s, s - c.b - E.clear, 0)), Infinity), reach = Float64Array.from({ length: n }, (_, s) => Math.min(E.reach, free(s) / 2));
  const raw = Array.from({ length: n }, (_, s) => {
    const cut = straight.find(([a, b]) => s > a && s < b);
    if (!cut) return route.at(s);
    const p = route.at(cut[0]), q = route.at(cut[1]), t = (s - cut[0]) / (cut[1] - cut[0]);
    return { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t };
  });
  const twice = (values) => spread(spread(Float64Array.from(values), (i) => reach[i]), (i) => reach[i]), X = twice(raw.map((p) => p.x)), Z = twice(raw.map((p) => p.z));
  // the points of the line: the street's own in its corners, and elsewhere as few as keep it within a centimetre
  const own = route.path.cum.map((s, i) => ({ s, x: route.path.xs[i], z: route.path.zs[i] })).filter((p) => free(p.s) === 0), end = route.at(route.length);
  const all = [...own, ...Array.from({ length: Math.ceil(n / E.step) }, (_, i) => i * E.step).filter((s) => free(s) > 0).map((s) => ({ s, x: X[s], z: Z[s] })), { s: route.length, x: end.x, z: end.z }].sort((a, b) => a.s - b.s).filter((p, i, list) => !i || p.s - list[i - 1].s > .5);
  const beside = (p, a, b) => Math.abs((p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x)) / Math.hypot(b.x - a.x, b.z - a.z), kept = [all[0]];
  for (let i = 0; i < all.length - 1;) { let j = i + 1; while (j + 1 < all.length && all.slice(i + 1, j + 1).every((p) => beside(p, all[i], all[j + 1]) < E.close)) j++; kept.push(all[j]); i = j; }
  const xs = kept.map((p) => p.x), zs = kept.map((p) => p.z), cum = kept.map((p) => p.s), aside = (s) => { const p = pathPoint(path, s), m = route.at(s); return (p.x - m.x) * Math.cos(m.heading) + (p.z - m.z) * Math.sin(m.heading); };
  const path = { xs, zs, cum, len: route.length }, places = Math.ceil(n / E.step) + 1, shifts = Float64Array.from({ length: places }, (_, i) => aside(Math.min(route.length, i * E.step)));
  const shift = (s) => { const t = clamp(s / E.step, 0, places - 1.001), i = Math.floor(t); return shifts[i] + (shifts[i + 1] - shifts[i]) * (t - i); };
  const streets = Array.from(shifts, (d, i) => { const street = route.street(Math.min(route.length, i * E.step)); return Math.abs(d) > .05 ? Object.freeze({ ...street, width: street.width - 2 * Math.abs(d) }) : null; });
  return {
    ...route, path, shift,
    at(s, offset = 0) { const p = pathPoint(path, s); return { x: p.x - p.tz * offset, z: p.z + p.tx * offset, heading: Math.atan2(p.tx, -p.tz), s: clamp(s, 0, route.length) }; },
    street: (s) => streets[clamp(Math.round(s / E.step), 0, places - 1)] ?? route.street(s),
    nearest: (x, z) => projectOnPath(path, x, z),
  };
}
