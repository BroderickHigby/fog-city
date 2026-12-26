// For the specs of waterfront/streets-driven (Node only, not part of the game): the real road graph as the game
// has it, a small grid city, and a made-up car that drives along a line of points and counts as the game does.
//
//   const city = await loadCity();   // the real city: world.mjs prepareWorld (it moves a few streets of roads.json),
//                                    // the districts and the blocks, built once per spec file (about 6 s)
//   const roads = gridRoads();       // a grid city of 100 m blocks, in no time
import { readFileSync } from 'node:fs';
import { createBlocks } from './blocks.mjs';
import { CLOSED } from './closed.mjs';
import { createDetector, DETECT } from './detect.mjs';
import { createTally } from './tally.mjs';

const tile = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));

let city = null;
/** { roads, world, districts, blocks (built, with the closed list), edge(id) }: loaded once. */
export async function loadCity() {
  if (city) return city;
  const { prepareWorld } = await import('../world.mjs');
  const { roads, world } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
  const districts = JSON.parse(tile('districts.json'));
  const blocks = createBlocks(roads, districts, { closed: CLOSED }).finish();
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  city = { roads, world, districts, blocks, edge: (id) => byId.get(id) };
  return city;
}

/** A small grid city: `nx` by `nz` nodes `block` m apart; streets "EW <j>" (west to east) and "NS <i>" (north to south). */
export function gridRoads({ nx = 4, nz = 4, block = 100, widthM = 10 } = {}) {
  const nodes = [], edges = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) nodes.push({ id: `n${i}_${j}`, x: i * block, z: j * block });
  let id = 1000;
  for (let j = 0; j < nz; j++) for (let i = 0; i + 1 < nx; i++) edges.push({ id: 'c' + id++, a: `n${i}_${j}`, b: `n${i + 1}_${j}`, kind: 'residential', name: 'EW ' + j, widthM, oneway: false, points: [[i * block, j * block], [(i + 1) * block, j * block]] });
  for (let i = 0; i < nx; i++) for (let j = 0; j + 1 < nz; j++) edges.push({ id: 'c' + id++, a: `n${i}_${j}`, b: `n${i}_${j + 1}`, kind: 'residential', name: 'NS ' + i, widthM, oneway: false, points: [[i * block, j * block], [i * block, (j + 1) * block]] });
  return { nodes, edges };
}

/** Districts for a grid city: a list of [id, x0, z0, x1, z1] boxes as districts.json has them. */
export function boxDistricts(boxes) {
  return {
    districts: boxes.map(([id, x0, z0, x1, z1]) => ({
      id, name: id[0].toUpperCase() + id.slice(1), bbox: [x0, z0, x1, z1],
      polygons: [[[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]]],
    })),
  };
}

/** The car's place on every sim tick along a line of points, `side` m to the right of travel, at `speed` m/s. */
export function* along(points, speed = 15, side = 2) {
  const step = speed / 60;
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], d = Math.hypot(bx - ax, bz - az);
    if (!(d > 0)) continue;
    const ux = (bx - ax) / d, uz = (bz - az) / d;
    let s = carry;
    for (; s < d; s += step) yield [ax + ux * s - uz * side, az + uz * s + ux * side];
    carry = s - d;
  }
}

/**
 * Drive a made-up car along `points` and count as the game does. o: { speed (m/s), side (m right of the line),
 * ticks (sim ticks a frame), detector (to go on with one), rules }. Returns the news of every block counted.
 */
export function drive(blocks, tally, points, { speed = 15, side = 2, ticks = 1, detector = null, rules = DETECT } = {}) {
  const det = detector ?? createDetector(blocks, tally.flags, rules);
  const got = [];
  let n = 0;
  for (const [x, z] of along(points, speed, side)) {
    if (++n % ticks) continue;
    const found = det.step(ticks, true, x, z, speed);
    for (let k = 0; k < found; k++) { const news = tally.add(det.hit(k)); if (news) got.push(news); }
  }
  return got;
}

/** The line of one edge from `lead` m before its first point to `lead` m after its last (turned round with `back`). */
export function throughLine(edge, { back = false, lead = 25 } = {}) {
  const p = back ? edge.points.slice().reverse() : edge.points, a = p[0], b = p.at(-1);
  const d0 = Math.hypot(p[1][0] - a[0], p[1][1] - a[1]) || 1, d1 = Math.hypot(b[0] - p.at(-2)[0], b[1] - p.at(-2)[1]) || 1;
  return [[a[0] - ((p[1][0] - a[0]) / d0) * lead, a[1] - ((p[1][1] - a[1]) / d0) * lead], ...p, [b[0] + ((b[0] - p.at(-2)[0]) / d1) * lead, b[1] + ((b[1] - p.at(-2)[1]) / d1) * lead]];
}

/** The points of a run of edges driven one after the other: each edge is turned so that it starts where the last one ended. */
export function linePoints(edges) {
  const out = [];
  for (let k = 0; k < edges.length; k++) {
    const e = edges[k];
    let pts = e.points;
    const from = out.length ? out[out.length - 1] : (edges[k + 1] ? null : pts[0]);
    if (from) { if (Math.hypot(pts.at(-1)[0] - from[0], pts.at(-1)[1] - from[1]) < Math.hypot(pts[0][0] - from[0], pts[0][1] - from[1])) pts = pts.slice().reverse(); }
    else { // (the first edge: turn it so that it ends where the second one begins)
      const nextEdge = edges[k + 1], touch = (p) => Math.min(Math.hypot(p[0] - nextEdge.points[0][0], p[1] - nextEdge.points[0][1]), Math.hypot(p[0] - nextEdge.points.at(-1)[0], p[1] - nextEdge.points.at(-1)[1]));
      if (touch(pts[0]) < touch(pts.at(-1))) pts = pts.slice().reverse();
    }
    out.push(...pts);
  }
  return out;
}

/**
 * A run of blocks of one street name, joined end to end, starting with the edge `startId` and leaving it at its `b`
 * end (or its `a` end with `back`): the edges in driving order. It stops where the name ends or forks.
 */
export function streetRun(roads, startId, { back = false, max = 60 } = {}) {
  const first = roads.edges.find((e) => e.id === startId), out = [first];
  let node = back ? first.a : first.b;
  while (out.length < max) {
    const next = roads.edges.filter((e) => !out.includes(e) && e.name === first.name && (e.a === node || e.b === node));
    if (next.length !== 1) break;
    out.push(next[0]);
    node = next[0].a === node ? next[0].b : next[0].a;
  }
  return out;
}

export { createBlocks, createTally, createDetector };
