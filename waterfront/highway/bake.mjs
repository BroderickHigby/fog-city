// node waterfront/highway/bake.mjs
// Turns plan.mjs and the street data into the stations the game uses (lines.mjs): for each line, every
// 5 m, where it is, how high, how wide on each side, what carries it, and where its barriers stand.
// Run it again after a change to plan.mjs, to the ground or to the street data near the highway.
import fs from 'node:fs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { PLAN, CROSSINGS, DIPS, DECK_M } from './plan.mjs';
import { heading, joined, lengths, nearest, profileAt, resample, rounded, smooth, STEP } from './geometry.mjs';
import { openEdges } from './check.mjs';
import { useLines } from './index.mjs';

useLines([]);
const { loadRaceCity } = await import('../race/field-table.mjs');
const { world, roads } = await loadRaceCity(), old = (x, z) => meshGroundHeight(world, x, z);
const edges = new Map(roads.edges.map(e => [e.id, e])), done = new Map();

const sub = (points, from, to) => { const s = lengths(points); return points.filter((_, i) => s[i] >= from && s[i] <= to); };
for (const plan of PLAN) {
  let raw = joined(edges, plan.edges), skip = plan.from ?? 0;
  if (plan.points) {
    const main = rounded(joined(edges, PLAN.find(l => l.id === plan.points.with).edges));
    raw = [...sub(main, plan.points.from, plan.points.to), ...plan.points.then];
  }
  // Metres along the line are counted from its true start, also where only a part is used.
  let points = rounded(raw, plan.ground ? 6 : 20);
  const scale = lengths(raw).at(-1) / lengths(points).at(-1);
  if (plan.from || plan.to) points = sub(points, plan.from ?? 0, plan.to ?? Infinity);
  points = resample(points);
  const along = lengths(points).map(s => (skip + s) * (plan.points ? 1 : scale));
  const line = { ...plan, points, s: along, y: [], left: [], right: [], drawLeft: [], drawRight: [], lanes: [], kind: [], wallLeft: [], wallRight: [] };
  points.forEach((p, i) => {
    const s = along[i];
    line.y.push(plan.pvi ? profileAt(plan.pvi, s) : old(...p));
    line.left.push(plan.left);
    line.right.push(plan.right + (plan.aux ? plan.aux.width * smooth((s - plan.aux.from) / 60) * (1 - smooth((s - plan.aux.to) / 60)) : 0));
    line.lanes.push(plan.wide && s >= plan.wide.from ? plan.wide.lanes : plan.lanes);
  });
  done.set(plan.id, line);
}
const at = (line, i, t, key) => line[key][i] + (line[key][Math.min(i + 1, line[key].length - 1)] - line[key][i]) * t;

// Two carriageways side by side share the room between them.
for (const [a, b] of [['south', 'north'], ['one-south', 'one-north']]) for (const [p, q] of [[a, b], [b, a]]) {
  const A = done.get(p), B = done.get(q);
  A.points.forEach((pt, i) => { const n = nearest(B.points, ...pt); if (!n.end || n.d < 12) A.left[i] = Math.min(A.left[i], Math.max(3.2, n.d / 2 - .25)); });
}
// Where lines overlap, one takes the other's height, and leaves it as they part.
for (const plan of PLAN) for (const [other, where, reach = 260] of plan.follow ?? []) {
  const A = done.get(plan.id), B = done.get(other), total = A.s.at(-1) - A.s[0];
  A.points.forEach((p, i) => {
    const s = A.s[i] - A.s[0];
    if (where === 'start' && s > Math.min(reach, total * .75) || where === 'end' && s < Math.max(total - reach, total * .25)) return;
    const n = nearest(B.points, ...p);
    if (n.end && n.d > 3) return;
    const room = where === 'beside' ? 14 - n.d : at(B, n.i, n.t, n.side > 0 ? 'right' : 'left') + (n.side > 0 ? A.left[i] : A.right[i]) - n.d;
    const w = where === 'beside' ? smooth(room / 3) : smooth(1 + (room + 2) / 8); // 1 while they overlap
    A.y[i] += (at(B, n.i, n.t, 'y') - A.y[i]) * w;
  });
}
// The end on a street of its own height.
for (const plan of PLAN) if (plan.street) {
  const A = done.get(plan.id), end = plan.street === 'end' ? A.points.length - 1 : 0, target = old(...A.points[end]);
  const off = target - A.y[end], reach = Math.min(60, A.s.at(-1) * .6);
  A.y = A.y.map((y, i) => y + off * smooth(1 - Math.abs(A.s[i] - A.s[end]) / reach));
}
// (a last light smoothing over the joins)
for (const A of done.values()) for (let k = 0; k < 2; k++) { const y = A.y; A.y = y.map((_, i) => { const r = Math.min(4, i, y.length - 1 - i); let t = 0; for (let k = -r; k <= r; k++) t += y[i + k]; return t / (2 * r + 1); }); }

// What carries each station: a tunnel, a deck (over another road, or high over the ground), or the ground.
const crossed = roads.edges.filter(e => !['stairs', 'path'].includes(e.kind) && !e.pedestrian && !PLAN.some(l => l.edges.includes(e.id)) && e.points.some(([x, z]) => x > -7500 && x < -4500 && z > -1500 && z < 1100));
const streetPoints = crossed.map(e => ({ id: e.id, name: e.name, half: e.widthM / 2, points: resample(e.points, 4) }));
const report = [];
for (const A of done.values()) {
  A.kind = A.points.map((p, i) => {
    const s = A.s[i], y = A.y[i];
    for (const B of done.values()) if (B.tunnels && B !== A) { const n = nearest(B.points, ...p); if (n.d < 11 && B.tunnels.some(([a, b]) => at(B, n.i, n.t, 's') >= a && at(B, n.i, n.t, 's') <= b) && Math.abs(at(B, n.i, n.t, 'y') - y) < 1) return 2; }
    if (A.tunnels?.some(([a, b]) => s >= a && s <= b)) return 2;
    const [dx, dz] = heading(A.points, i), wide = [-A.left[i], 0, A.right[i]].map(v => [p[0] - dz * v, p[1] + dx * v]);
    if (Math.min(...wide.map(q => y - old(...q))) > 3.2) return 1;
    for (const B of done.values()) if (B !== A) for (const q of wide) { const n = nearest(B.points, ...q); if (n.d < Math.max(B.left[n.i], B.right[n.i]) + 3 && !n.end && y - at(B, n.i, n.t, 'y') > 3) return 1; }
    for (const e of streetPoints) for (const q of wide) { const n = nearest(e.points, ...q); if (n.d < e.half + 3) { const dip = DIPS.find(d => d[0] === e.id), h = dip ? dip[1] : old(...q); if (y - h > 2.6 && !n.end) return 1; } }
    return 0;
  });
  // Short bits of ground between two decks are deck too.
  for (let i = 0; i < A.kind.length;) { let j = i; while (j < A.kind.length && A.kind[j] === A.kind[i]) j++; if (A.kind[i] === 0 && i > 0 && j < A.kind.length && A.kind[i - 1] === 1 && A.kind[j] === 1 && j - i < 6) A.kind.fill(1, i, j); i = j; }
}
// A ramp that ends on a larger road, a little off its middle: the larger road is as wide there as the two together.
for (const B of done.values()) for (const e of [0, B.points.length - 1]) {
  if (B.ground || (B.street || B.join) && e === ((B.street ?? B.join) === 'end' ? B.points.length - 1 : 0)) continue;
  for (const A of done.values()) if (A !== B) {
    const n = nearest(A.points, ...B.points[e]), [dx, dz] = heading(B.points, e), [ax, az] = heading(A.points, n.i);
    if (n.end || n.d > 2 || Math.abs(at(A, n.i, n.t, 'y') - B.y[e]) > 1 || dx * ax + dz * az < .9) continue;
    for (const [side, width] of [[-1, 'left'], [1, 'right']]) {
      const more = B[width][e] + n.d * (n.side > 0 === side > 0 ? 1 : -1) - at(A, n.i, n.t, width);
      if (more > .3) A[width] = A[width].map((w, i) => w + more * smooth(1.4 - Math.abs(A.s[i] - at(A, n.i, n.t, 's')) / 25));
    }
  }
}
// Where one line lies on another, the smaller one is drawn only beside it, and no barrier stands between them.
const order = PLAN.map(l => l.id);
for (const A of done.values()) A.points.forEach((p, i) => {
  const [dx, dz] = heading(A.points, i);
  for (const side of [-1, 1]) {
    const mine = side < 0 ? A.left[i] : A.right[i]; let draw = mine, wall = 1;
    for (const B of done.values()) if (B !== A) {
      const n = nearest(B.points, ...p); if (n.end && n.d > 1.5 && (n.i === 0 ? n.t === 0 : true) && Math.abs((p[0] - B.points[n.i + Math.round(n.t)][0]) * heading(B.points, n.i)[0] + (p[1] - B.points[n.i + Math.round(n.t)][1]) * heading(B.points, n.i)[1]) > 1.5) continue;
      if (Math.abs(at(B, n.i, n.t, 'y') - A.y[i]) > 1.6) continue;
      const q = [p[0] - dz * side * mine, p[1] + dx * side * mine], e = nearest(B.points, ...q), theirs = e.side > 0 ? B.right[e.i] : B.left[e.i];
      if (e.d < theirs + (A.main && B.main || /^one-(south|north)$/.test(A.id) && /^one-(south|north)$/.test(B.id) ? -9 : order.indexOf(A.id) < order.indexOf(B.id) && !B.ground ? -.3 : n.d < theirs ? 0 : .3)) wall = 0; // (where both outer edges are one, the larger road keeps the barrier)
      if (order.indexOf(B.id) < order.indexOf(A.id)) {
        // room on this side up to the other line's edge
        const toward = n.side > 0 ? -1 : 1; // A lies to the right of B: B is on A's left (same direction of travel)
        const same = heading(B.points, n.i)[0] * dx + heading(B.points, n.i)[1] * dz > 0 ? 1 : -1;
        if (toward * same === side) {
          // (0.15 m under the other's edge, and out to it where a sliver of grass would lie between them)
          const gap = n.d - (n.side > 0 ? at(B, n.i, n.t, 'right') : at(B, n.i, n.t, 'left')) + .15;
          draw = draw >= mine && gap < mine + 1.2 && Math.abs(at(B, n.i, n.t, 'y') - A.y[i]) < .5 ? gap : Math.min(draw, gap);
        }
        else if (n.d + mine < (n.side > 0 ? B.right[n.i] : B.left[n.i])) draw = Math.min(draw, -99);
      }
    }
    (side < 0 ? A.drawLeft : A.drawRight).push(+Math.max(-20, draw).toFixed(2));
    (side < 0 ? A.wallLeft : A.wallRight).push(wall);
  }
});
for (const A of done.values()) if (A.street) { const e = A.street === 'end' ? A.points.length - 1 : 0; for (const w of [A.wallLeft, A.wallRight]) for (let k = 0; k < 5; k++) w[e ? e - k : k] = 0; }

for (const A of done.values()) if (A.join) { const e = A.join === 'end' ? A.points.length - 1 : 0; for (const w of [A.wallLeft, A.wallRight]) for (let k = 0; k < 9; k++) w[e ? e - k : k] = 0; }

// No barrier on the short ramps at the toll plaza, and none shorter than 20 m.
for (const A of done.values()) for (const w of [A.wallLeft, A.wallRight]) for (let i = 0, j; i < w.length; i = j) {
  for (j = i + 1; j < w.length && w[j] === w[i];) j++;
  if (w[i] && (A.ground || j - i < 4)) w.fill(0, i, j);
}
const r = (v, d = 2) => +v.toFixed(d);
const out = [...done.values()].map(A => ({ id: A.id, name: A.name, main: A.main ? 1 : 0,
  at: A.points.map((p, i) => [r(p[0]), r(p[1]), r(A.y[i]), r(A.left[i], 1), r(A.right[i], 1), r(A.drawLeft[i], 1), r(A.drawRight[i], 1), A.lanes[i], A.kind[i], A.wallLeft[i] + 2 * A.wallRight[i]]) }));
// A piece of edge that is still open (where one road's barrier takes over from the other's, or a ramp's end crosses the
// larger road a little) gets the ramp's barrier: it is the outer one.
for (let k = 0, open; k < 40 && (open = openEdges(out, new Map(PLAN.map(l => [l.id, l])))).length; k++) {
  const { line, i, side } = open.sort((a, b) => order.indexOf(b.line) - order.indexOf(a.line))[0], at = out.find(l => l.id === line).at;
  for (const n of [i, i + 1]) at[n][9] |= side < 0 ? 1 : 2;
}
const dips = DIPS.map(([id, y, from, to]) => { const e = edges.get(id), pts = resample(e.points), s = lengths(pts); return { id, half: e.widthM / 2, at: pts.map((p, i) => [r(p[0]), r(p[1]), r(old(...p) + (Math.min(y, old(...p)) - old(...p)) * smooth((s[i] - from + 30) / 30) * smooth((to + 30 - s[i]) / 30))]).filter((_, i) => s[i] > from - 34 && s[i] < to + 34) }; });
// Columns: every 30 m under a deck that stands clear of the ground, never in a road below.
const posts = [];
for (const A of done.values()) for (let i = 3; i < A.points.length - 3; i += 6) {
  if (![-3, 0, 3].every(k => A.kind[i + k] === 1)) continue;
  // (moved a few metres along where a road is in the way)
  for (const k of [0, 1, -1, 2, -2]) {
    const p = A.points[i + k], [dx, dz] = heading(A.points, i + k), y = A.y[i + k], mid = (A.right[i + k] - A.left[i + k]) / 2;
    const two = A.left[i + k] + A.right[i + k] > 9 ? [-3.6, 3.6] : [0], spots = two.map(v => [p[0] - dz * (v + mid), p[1] + dx * (v + mid)]);
    if (y - Math.max(...spots.map(q => old(...q))) < 4) break;
    const free = spots.every(q => streetPoints.every(e => nearest(e.points, ...q).d > e.half + 2)
      && [...done.values()].every(B => { if (B === A) return true; const n = nearest(B.points, ...q); return n.d > (n.side > 0 ? B.right[n.i] : B.left[n.i]) + 1.6 || at(B, n.i, n.t, 'y') > y - 2; }));
    if (!free) continue;
    for (const q of spots) posts.push([+q[0].toFixed(1), +q[1].toFixed(1), +(y - DECK_M - .3).toFixed(1), +Math.atan2(dz, dx).toFixed(3)]);
    break;
  }
}
// Streets beside the highway: the cut or bank for the highway stops at them (a retaining wall there).
const beside = streetPoints.filter(e => ![...DIPS, ...CROSSINGS].some(d => d[0] === e.id) && e.points.some(p => [...done.values()].some(A => nearest(A.points, ...p).d < 45)))
  .map(e => [e.half, ...edges.get(e.id).points.map(p => [+p[0].toFixed(1), +p[1].toFixed(1)])]);
fs.writeFileSync(new URL('./lines.mjs', import.meta.url), '// Written by bake.mjs: [x, z, height, left, right, drawn left, drawn right, lanes, kind (0 ground, 1 deck, 2 tunnel), barriers (1 left, 2 right)].\nexport const LINES = ' + JSON.stringify(out).replaceAll('{"id"', '\n{"id"') + ';\nexport const DIPPED = ' + JSON.stringify(dips) + ';\nexport const PILLARS = ' + JSON.stringify(posts) + ';\nexport const CROSSED = ' + JSON.stringify(CROSSINGS.map(c => c.slice(1))) + ';\nexport const BESIDE = ' + JSON.stringify(beside) + ';\n');
for (const A of out) { let t = '', last = -1; A.at.forEach((p, i) => { if (p[8] !== last) { t += ` ${Math.round(done.get(A.id).s[i])}:${'gdT'[p[8]]}`; last = p[8]; } }); console.log(A.id, A.at.length, t); }
