// node waterfront/city-surfaces/bake-road-bench.mjs
// Rebuild road-bench.json: the streets in STREETS on their own profile (see road-bench.mjs).
import fs from 'node:fs';
import { meshGroundHeight, groundWater } from '../../src/sim/world.ts';
import { arcLengths, project, pointAt, smoothstep } from '../marine-drive/corridor.mjs';
import { polygonDistance } from '../marine-drive/field.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { benchDelta, BENCH_M } from './road-bench.mjs';
import { FILL, STREETS } from './road-bench-streets.mjs';
import { useStations } from '../road-level/index.mjs';

const WALK = 4.9;      // level past the lanes: the 2.35 m sidewalk and one lattice cell
const BANK = 0.9;      // steepest cut or fill behind the sidewalk
const REACH = [18, 26]; // the bank has met the old ground by here, metres past the sidewalk
const TILT = 0.05;     // steepest crossfall away from a junction
const SIGMA = 9;       // smoothing along the street, metres
const ROUND = 4;       // rounds the corners of the centreline, metres
const STEP = 1;

useStations(''); // (the survey: the level streets of ../road-level are laid on top of this, and must not come back in here)
const { world, roads } = await loadRaceCity();
const base = (x, z) => meshGroundHeight(world, x, z) - benchDelta(x, z);
const drivable = roads.edges.filter(e => !e.pedestrian && !e.tunnel && !e.bridge && !e.gradeSeparated);
const byId = new Map(drivable.map(e => [e.id, e]));
const listed = new Set(STREETS);
for (const id of listed) if (!byId.has(id)) throw Error('No such street: ' + id);
const atNode = new Map();
for (const e of drivable) for (const n of new Set([e.a, e.b])) atNode.set(n, [...atNode.get(n) ?? [], e]);

// A street that joins a listed one takes the new height at the junction and hands back to the
// survey at its far end.
const edges = [];
for (const e of drivable) {
  const a = listed.has(e.id) || (atNode.get(e.a).some(o => listed.has(o.id)));
  const b = listed.has(e.id) || (atNode.get(e.b).some(o => listed.has(o.id)));
  if (!a && !b) continue;
  const cum = arcLengths(e.points);
  edges.push({ e, half: e.widthM / 2, cum, len: cum.at(-1), own: listed.has(e.id), a, b });
}

// The street's height and crossfall every metre. Of the two halves of the carriageway the one
// that lies flatter is the pavement, the other has the hill (or the drop) on it.
function measure(r) {
  const n = Math.max(2, Math.ceil(r.len / STEP) + 1), c = [], m = [];
  for (let i = 0; i < n; i++) {
    const p = pointAt(r.e.points, r.cum, r.len * i / (n - 1));
    const h = d => base(p.x + p.dz * d, p.z - p.dx * d), w = r.half - .3;
    const sides = [-1, 1].map(s => {
      const slope = (h(s * w) - h(0)) / (s * w), mid = (h(s * w * .2) + h(s * w * .5)) / 2;
      const tilt = Math.max(-TILT, Math.min(TILT, slope));
      return { weight: 1 / (Math.abs(slope) + .03) ** 2, centre: mid - s * w * .35 * tilt, tilt };
    });
    const sum = sides[0].weight + sides[1].weight;
    c.push(sides.reduce((v, s) => v + s.weight * s.centre, 0) / sum);
    m.push(sides.reduce((v, s) => v + s.weight * s.tilt, 0) / sum);
  }
  const blur = a => a.map((_, i) => {
    let w = 0, v = 0;
    for (let j = Math.max(0, i - 27); j <= Math.min(n - 1, i + 27); j++) {
      const g = Math.exp(-((i - j) ** 2) / (2 * SIGMA * SIGMA));
      w += g; v += g * a[j];
    }
    return v / w;
  });
  r.n = n; r.c = blur(c); r.m = blur(m);
}
const blurAlong = (a, step, sigma) => a.map((_, i) => {
  let w = 0, v = 0;
  const reach = Math.ceil(3 * sigma / step);
  for (let j = Math.max(0, i - reach); j <= Math.min(a.length - 1, i + reach); j++) {
    const g = Math.exp(-(((i - j) * step) ** 2) / (2 * sigma * sigma));
    w += g; v += g * a[j];
  }
  return v / w;
});
const read = (a, r, s) => { const f = Math.min(r.n - 1.001, Math.max(0, s / r.len * (r.n - 1))), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
edges.forEach(measure);
// The streets of one FILL group lie at one height across all of their lanes (see road-bench-streets.mjs). The group's
// spine takes the mean of the group's other streets beside it (its own survey lies in the cutting); each of them then
// takes the spine's height where it is beside it.
const grouped = edges.filter(r => r.own && FILL[r.e.id]), measured = new Map();
for (const spine of grouped.filter(r => FILL[r.e.id].spine === r.e.id)) {
  const { group, reach, outside } = FILL[spine.e.id], members = grouped.filter(o => FILL[o.e.id].group === group);
  // (the survey's lines of the streets beside it run on the slopes of the cutting: each is measured `outside` metres
  // past its curb, on its far side from the spine, where the survey has the street's real pavement)
  for (const o of members) measured.set(o, blurAlong(o.c.map((_, i) => {
    const p = pointAt(o.e.points, o.cum, o.len * i / (o.n - 1)), d = o.half + outside;
    const sides = [-1, 1].map(k => ({ x: p.x + p.dz * d * k, z: p.z - p.dx * d * k }));
    const far = sides.map(q => project(spine.e.points, spine.cum, q.x, q.z).dist);
    const q = sides[far[0] > far[1] ? 0 : 1];
    return base(q.x, q.z);
  }), o.len / (o.n - 1), SIGMA));
  const mean = spine.c.map((_, i) => {
    const p = pointAt(spine.e.points, spine.cum, spine.len * i / (spine.n - 1));
    let sum = 0, weight = 0;
    for (const o of members) {
      const q = project(o.e.points, o.cum, p.x, p.z);
      if (o === spine || q.beyond > 4 || q.dist > reach) continue;
      sum += read(measured.get(o), o, q.s); weight++;
    }
    return weight ? sum / weight : spine.c[i];
  });
  spine.c = blurAlong(mean, spine.len / (spine.n - 1), FILL[spine.e.id].sigma);
  for (const r of members) {
    if (r === spine) continue;
    r.c = r.c.map((own, i) => {
      const p = pointAt(r.e.points, r.cum, r.len * i / (r.n - 1)), q = project(spine.e.points, spine.cum, p.x, p.z);
      return q.beyond > 4 || q.dist > reach ? own : read(spine.c, spine, q.s);
    });
  }
  for (const r of members) r.m = r.m.map(() => 0);
}

// One height and one plane per junction, shared by every street that meets there.
const nodes = new Map();
for (const r of edges) for (const end of ['a', 'b']) {
  const i = end === 'a' ? 0 : r.n - 1, k = Math.min(r.n - 1, 12), j = end === 'a' ? k : r.n - 1 - k;
  const p = pointAt(r.e.points, r.cum, end === 'a' ? 0 : r.len);
  const along = (r.c[Math.max(i, j)] - r.c[Math.min(i, j)]) / (k * r.len / (r.n - 1));
  const node = nodes.get(r.e[end]) ?? { sum: 0, w: 0, xx: 0, xz: 0, zz: 0, x: 0, z: 0 };
  const put = (x, z, slope, w) => { node.xx += w * x * x; node.xz += w * x * z; node.zz += w * z * z; node.x += w * x * slope; node.z += w * z * slope; };
  node.sum += r.c[i]; node.w++;
  put(p.dx, p.dz, along, 1);
  put(p.dz, -p.dx, r.m[i], .15);
  nodes.set(r.e[end], node);
}
for (const node of nodes.values()) {
  const det = node.xx * node.zz - node.xz ** 2;
  node.y = node.sum / node.w;
  node.gx = (node.x * node.zz - node.z * node.xz) / det;
  node.gz = (node.z * node.xx - node.x * node.xz) / det;
}
// A corner of a FILL group lies at the height of its spine there, so the streets that cross it meet the group's level.
for (const r of grouped) {
  const spine = grouped.find(o => o.e.id === FILL[r.e.id].spine);
  for (const end of ['a', 'b']) {
    const [x, z] = r.e.points.at(end === 'a' ? 0 : -1), q = project(spine.e.points, spine.cum, x, z);
    if (q.beyond <= 4 && q.dist <= FILL[r.e.id].reach) nodes.get(r.e[end]).y = read(spine.c, spine, q.s);
  }
}
for (const r of edges) {
  const A = nodes.get(r.e.a), B = nodes.get(r.e.b), da = A.y - r.c[0], db = B.y - r.c.at(-1);
  const p0 = pointAt(r.e.points, r.cum, 0), p1 = pointAt(r.e.points, r.cum, r.len);
  const ma = A.gx * p0.dz - A.gz * p0.dx, mb = B.gx * p1.dz - B.gz * p1.dx;
  const ease = Math.min(40, r.len / 2), turn = Math.min(26, r.len / 2);
  for (let i = 0; i < r.n; i++) {
    const s = r.len * i / (r.n - 1);
    r.c[i] += da * (1 - smoothstep(0, ease, s)) + db * smoothstep(r.len - ease, r.len, s);
    const u = 1 - smoothstep(turn * .35, turn, s), v = smoothstep(r.len - turn, r.len - turn * .35, s);
    r.m[i] += (ma - r.m[i]) * u + (mb - r.m[i]) * v;
  }
}

// Everything that can reach a lattice node, by 50 m cell.
const cells = new Map(), key = (x, z) => Math.floor(x / 50) + ',' + Math.floor(z / 50);
const into = (x0, z0, x1, z1, kind, item) => {
  for (let x = Math.floor(x0 / 50); x <= Math.floor(x1 / 50); x++) for (let z = Math.floor(z0 / 50); z <= Math.floor(z1 / 50); z++) {
    const k = x + ',' + z;
    if (!cells.has(k)) cells.set(k, { roads: new Set(), other: new Set(), buildings: new Set() });
    cells.get(k)[kind].add(item);
  }
};
const box = (points, pad) => [Math.min(...points.map(p => p[0])) - pad, Math.min(...points.map(p => p[1])) - pad, Math.max(...points.map(p => p[0])) + pad, Math.max(...points.map(p => p[1])) + pad];
const nodesToAsk = new Map();
for (const r of edges) {
  const pad = r.half + WALK + REACH[1];
  for (let i = 1; i < r.e.points.length; i++) {
    const [x0, z0, x1, z1] = box(r.e.points.slice(i - 1, i + 1), pad);
    into(x0, z0, x1, z1, 'roads', r);
    for (let x = Math.ceil(x0 / BENCH_M) * BENCH_M; x <= x1; x += BENCH_M) for (let z = Math.ceil(z0 / BENCH_M) * BENCH_M; z <= z1; z += BENCH_M) nodesToAsk.set(x + ',' + z, [x, z]);
  }
}
const included = new Set(edges.map(r => r.e.id));
for (const e of roads.edges) if (!included.has(e.id) && !e.pedestrian && !e.tunnel) {
  const r = { points: e.points, cum: arcLengths(e.points), half: e.widthM / 2 };
  for (let i = 1; i < e.points.length; i++) into(...box(e.points.slice(i - 1, i + 1), r.half + 6), 'other', r);
}
for (const tile of world.tiles) for (const b of tile.buildings) into(...box(b.footprint, 5), 'buildings', b.footprint);

// The street's own surface at a point. The centreline is a polyline: inside a bend the nearest
// point on it jumps from one leg to the next, metres of hill at once, so the surface is averaged
// over a small round patch (which leaves a plane as it is).
const PATCH = [];
for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (i * i + j * j <= 10) PATCH.push([i * ROUND / 1.5, j * ROUND / 1.5, Math.exp(-(i * i + j * j) / 4.5)]);
function surface(r, x, z) {
  let sum = 0, weight = 0;
  for (const [dx, dz, w] of PATCH) {
    const p = project(r.e.points, r.cum, x + dx, z + dz), most = r.half + WALK + 2 * ROUND;
    const reach = v => Math.max(-most, Math.min(most, v));
    if (p.beyond) { // past the end of a street its junction's plane carries on
      const node = nodes.get(p.s ? r.e.b : r.e.a), end = r.e.points.at(p.s ? -1 : 0);
      sum += w * (node.y + node.gx * reach(x + dx - end[0]) + node.gz * reach(z + dz - end[1]));
    } else sum += w * (read(r.c, r, p.s) + reach(p.d) * read(r.m, r, p.s));
    weight += w;
  }
  return sum / weight;
}

function graded(x, z) {
  const near = cells.get(key(x, z)), old = base(x, z);
  if (!near || groundWater(world, x, z)) return old;
  let sum = 0, weight = 0, level = Infinity, lane = false;
  for (const r of near.roads) {
    const p = project(r.e.points, r.cum, x, z), edge = p.dist - r.half, past = Math.max(0, edge - WALK);
    if (past > REACH[1]) continue;
    const road = surface(r, x, z);
    const limit = BANK * past;
    let y = road + Math.max(-limit, Math.min(limit, old - road));
    let hold = 1 - smoothstep(...REACH, past);
    if (!r.own) {
      // a joining street: from the junction back to the survey
      const s = p.s / r.len;
      if (!r.a) hold *= smoothstep(.1, .85, s);
      if (!r.b) hold *= 1 - smoothstep(.15, .9, s);
    }
    y = old + hold * (y - old);
    const share = 1 / (.4 + Math.max(0, edge + 1)) ** 3;
    sum += share * y; weight += share; level = Math.min(level, edge); lane ||= edge < 3.6; // (a lattice cell across)
  }
  if (!weight) return old;
  let keep = 1;
  for (const r of near.other) keep = Math.min(keep, smoothstep(r.half + 1, r.half + 6, project(r.points, r.cum, x, z).dist));
  // A building keeps the ground it stands on; the lanes never give way to it.
  if (!lane) for (const f of near.buildings) keep = Math.min(keep, smoothstep(.5, 4, polygonDistance(f, x, z)));
  return old + keep * (sum / weight - old);
}

const tiles = {};
for (const [x, z] of nodesToAsk.values()) {
  const cm = Math.round(100 * (graded(x, z) - base(x, z)));
  if (Math.abs(cm) < 2) continue;
  // A node on a tile's border belongs to both tiles.
  const owners = v => v % 500 === 0 ? [v / 500 - 1, v / 500] : [Math.floor(v / 500)];
  for (const tx of owners(x)) for (const tz of owners(z)) {
    const id = 't' + tx + '_' + tz;
    if (!world.tiles.some(t => t.tileId === id && t.ground)) continue;
    (tiles[id] ??= []).push([(z - tz * 500) / BENCH_M * 201 + (x - tx * 500) / BENCH_M, cm]);
  }
}
const out = {};
for (const id of Object.keys(tiles).sort()) {
  const runs = [];
  for (const [index, cm] of tiles[id].sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last && index === last[0] + last.length - 1 && index % 201) last.push(cm); else runs.push([index, cm]);
  }
  out[id] = runs;
}
fs.writeFileSync(new URL('./road-bench.json', import.meta.url), '{\n' + Object.entries(out).map(([id, runs]) => JSON.stringify(id) + ':' + JSON.stringify(runs)).join(',\n') + '\n}\n');
console.log(STREETS.length, 'streets,', edges.length - STREETS.length, 'joining,', Object.keys(out).length, 'tiles,', Object.values(tiles).flat().length, 'nodes');
