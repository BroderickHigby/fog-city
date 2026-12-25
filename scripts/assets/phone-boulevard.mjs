// A divided street as one street, for the small race. The city's map has the two halves of Marina Boulevard as one-way streets
// that meet at every crossing: who follows one of them swings six metres to the side there, and has half of the street. The race
// has all of it: its middle lies between the halves, and it is as wide as both with what is between them.
import { makePath, pathPoint, projectOnPath } from '../../src/sim/roads.ts';

export const HALVES = Object.freeze({ step: 6, far: 25, close: .04, ease: 60 }); // m between the places that are looked at; how far the other half can be; how near the line stays to them; how long it takes to where the street is one again

const pathOf = (points) => makePath(points.map((p) => p[0]), points.map((p) => p[1])), cm = (v) => Math.round(v * 100) / 100;

/** As few of the points as keep the line within `close` metres of them all. */
function fewer(points, close) {
  const kept = [points[0]], beside = (p, a, b) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
  for (let i = 0; i < points.length - 1;) { let j = i + 1; while (j + 1 < points.length && points.slice(i + 1, j + 1).every((p) => beside(p, points[i], points[j + 1]) < close)) j++; kept.push(points[j]); i = j; }
  return kept;
}

/**
 * The road graph with the divided street `name` in one: of its halves those that lead `toward` (x, z of a direction) stay, as
 * two-way streets with the middle of both and the width of all, and the others go.
 */
export function oneStreet(roads, name, toward) {
  const half = roads.edges.filter((e) => e.name === name && e.oneway), along = ({ points: p }) => (p.at(-1)[0] - p[0][0]) * toward[0] + (p.at(-1)[1] - p[0][1]) * toward[1] > 0;
  const others = half.filter((e) => !along(e)).map((e) => pathOf(e.points)), gone = new Set(half.filter((e) => !along(e)).map((e) => e.id));
  const whole = new Set(roads.edges.filter((e) => e.name === name && !e.oneway).flatMap((e) => [e.a, e.b])); // (the crossings where it goes on as one street)
  const joined = new Map(half.filter(along).map((edge) => {
    const path = pathOf(edge.points), n = Math.max(2, Math.ceil(path.len / HALVES.step)), gaps = [], points = [];
    for (let i = 0; i <= n; i++) {
      const p = pathPoint(path, path.len * i / n), near = others.map((other) => { const { s } = projectOnPath(other, p.x, p.z), q = pathPoint(other, s); return { ...q, gap: Math.hypot(q.x - p.x, q.z - p.z) }; }).sort((a, b) => a.gap - b.gap)[0];
      if (!near || near.gap > HALVES.far) return [edge.id, edge]; // (it has no other half)
      const m = path.len * i / n, share = .5 * Math.min(1, whole.has(edge.a) ? m / HALVES.ease : 1, whole.has(edge.b) ? (path.len - m) / HALVES.ease : 1);
      points.push([cm(p.x + (near.x - p.x) * share), cm(p.z + (near.z - p.z) * share)]); gaps.push(near.gap);
    }
    const between = gaps.sort((a, b) => a - b)[gaps.length >> 1];
    return [edge.id, { ...edge, oneway: false, lanes: 4, widthM: cm(edge.widthM + between), points: fewer(points, HALVES.close) }];
  }));
  return { ...roads, edges: roads.edges.filter((e) => !gone.has(e.id)).map((e) => joined.get(e.id) ?? e) };
}

/**
 * The road graph with the streets `ids`, one after the other, on the straight line between the two ends of the whole.
 * (Where the boulevard ends, the map's middle line jumps to and fro between the two halves and Mason Street: five metres each way.)
 */
export function straightened(roads, ids) {
  const edges = ids.map((id) => roads.edges.find((e) => e.id === id)), outer = (e, next) => ([next.a, next.b].includes(e.b) ? e.points[0] : e.points.at(-1));
  const [ax, az] = outer(edges[0], edges[1]), [bx, bz] = outer(edges.at(-1), edges.at(-2)), dx = bx - ax, dz = bz - az;
  const onto = ([x, z]) => { const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz); return [cm(ax + dx * t), cm(az + dz * t)]; };
  return { ...roads, edges: roads.edges.map((e) => (ids.includes(e.id) ? { ...e, points: [onto(e.points[0]), onto(e.points.at(-1))] } : e)) };
}
