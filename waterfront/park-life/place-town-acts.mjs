// Finds places for the small groups of town-acts.mjs on the main streets of the city and writes town-acts.json:
//   node waterfront/park-life/place-town-acts.mjs
// A place is a strip of open sidewalk behind the walkers' lane: clear of buildings, street props, roads and the other
// groups, on a street that is nearly level there. Run it again when the streets or the street props change.
import fs from 'node:fs';
import { loadWorld } from '../world.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { sidewalkRuns } from '../street-furniture-plan.mjs';
import { solidAt } from '../promenade/places.mjs';
import { circleBlockedBand } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { TOWN_ACT } from './town-acts.mjs';
import { PLAN, placeGroups } from './places.mjs';
import { MAIN_STREETS } from '../promenade/main-streets.mjs';

const tiles = new URL('../../public/tiles/sf/', import.meta.url), network = globalThis.fetch;
globalThis.fetch = async (url) => new Response(fs.readFileSync(new URL(String(url).split('/').at(-1), tiles)));
const game = await loadWorld();
game.markings = await game.streetJson('street-markings.json');
globalThis.fetch = network;
const { world, roads, route, markings } = game, stream = createNeighborhoodCurbs(roads, world, { route, markings });

/** How far apart along a street (m), the lane the walkers keep (m from the curb), and the steepest street (rise per m). */
const EVERY = 95, LANE = 2.25, STEEP = 0.065;
/** Streets with few open places: closer together. */
const CLOSE = new Map([['Powell St', 60], ['Grant Ave', 60], ['Columbus Ave', 60], ['Castro St', 70], ['Stockton St', 60]]);
const ORDER = ['town-player', 'town-friends', 'town-line', 'town-photo', 'town-dancers', 'town-friends', 'town-line'];
const edges = roads.edges.filter((e) => MAIN_STREETS.has(e.name)), nameOf = new Map(edges.map((e) => [e.id, e.name])), chunks = new Set();
for (const e of edges) for (let i = 1; i < e.points.length; i++) {
  const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 16);
  for (let k = 0; k <= n; k++) for (const dx of [-14, 14]) for (const dz of [-14, 14]) chunks.add(Math.floor((ax + (bx - ax) * k / n + dx) / 64) + ',' + Math.floor((az + (bz - az) * k / n + dz) / 64));
}
const taken = placeGroups(PLAN.filter((p) => !p.town)).filter((g) => !g.path), out = [], lines = roads.edges.filter((e) => !e.tunnel);
const cells = new Map(), CELL = 40;
for (const e of lines) for (let i = 1; i < e.points.length; i++) {
  const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], line = [ax, az, bx, bz, roadHalfWidth(e)];
  for (let i = Math.floor((Math.min(ax, bx) - 15) / CELL); i <= Math.floor((Math.max(ax, bx) + 15) / CELL); i++)
    for (let j = Math.floor((Math.min(az, bz) - 15) / CELL); j <= Math.floor((Math.max(az, bz) + 15) / CELL); j++) { const key = i + ',' + j; cells.get(key)?.push(line) ?? cells.set(key, [line]); }
}
function roadGap(x, z) {
  let best = Infinity;
  for (const [ax, az, bx, bz, half] of cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
    const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * k - x, az + dz * k - z) - half);
  }
  return best;
}
/** Free for a group in the middle of `seg`, its near side at the walkers' lane? */
function open(p, q, u) {
  const len = Math.hypot(q.x - p.x, q.z - p.z), tx = (q.x - p.x) / len, tz = (q.z - p.z) / len, mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2, y = (p.y + q.y) / 2;
  if (Math.abs(q.y - p.y) / len > STEEP) return null;
  const x = mx + p.nx * u, z = mz + p.nz * u;
  if (taken.some((g) => Math.hypot(g.x - x, g.z - z) < g.radius + 8) || out.some((g) => Math.hypot(g.x - x, g.z - z) < 40)) return null;
  for (const a of [-1, -0.5, 0, 0.5, 1]) for (const b of [-1, 0, 1]) {
    const px = x + tx * a * TOWN_ACT.half + p.nx * b * TOWN_ACT.deep, pz = z + tz * a * TOWN_ACT.half + p.nz * b * TOWN_ACT.deep;
    if (solidAt(world, px, pz, 0.3) || circleBlockedBand(world, px, pz, 0.3, y + 0.15, y + 1.9) || roadGap(px, pz) < 0.6) return null;
    if (propsNear(world, px, pz, 2).some((o) => Math.hypot(o.x - px, o.z - pz) < o.r + 0.4)) return null;
  }
  return { x, z, heading: Math.atan2(-p.nx, p.nz) };
}
let k = 0;
const last = new Map();
for (const key of [...chunks].sort()) {
  const [cx, cz] = key.split(',').map(Number);
  for (const run of sidewalkRuns(stream.inspectChunk(cx, cz).segments)) {
    if (!nameOf.has(run.edge)) continue;
    for (const { seg } of run.parts) {
      const id = nameOf.get(run.edge), before = last.get(id) ?? [];
      if (before.some((g) => Math.hypot(g.x - seg.a.x, g.z - seg.a.z) < (CLOSE.get(id) ?? EVERY))) continue;
      let at = null;
      for (let u = LANE + TOWN_ACT.deep; u < LANE + TOWN_ACT.deep + 2 && !at; u += 0.35) at = open(seg.a, seg.b, u);
      if (!at) continue;
      const g = { activity: ORDER[k++ % ORDER.length], x: +at.x.toFixed(2), z: +at.z.toFixed(2), heading: +at.heading.toFixed(3) };
      out.push(g); last.set(id, [...before, g]);
    }
  }
}
fs.writeFileSync(new URL('./town-acts.json', import.meta.url), '[\n' + out.map((g) => '  ' + JSON.stringify(g)).join(',\n') + '\n]\n');
console.log(out.length, 'groups;', [...last].map(([name, list]) => name + ' ' + list.length).join(', '));
