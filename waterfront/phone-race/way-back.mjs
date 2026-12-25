// The way back: the same street driven from the Marina to the Ferry Building, toward its clock tower, downtown and the Bay
// Bridge. The street needs nothing for it: what one sees from a place was worked out for every direction, and the rails are
// the same walls. A course counts its own metres from where it begins; the street's metres count from the Ferry Building.
// The way back begins at metre `backStart` of the street, or where the way there ends, and ends at metre `back` (route.json). Pure: no
// three.js, no DOM.
import { pathPoint, projectOnPath } from '../../src/sim/roads.ts';
import { COURSE_RULES } from '../race/courses.mjs';

/** `route` (easy-line.mjs) from its end to its beginning: its metre s is the street's metre length - s, and to the right is still to the right. */
export function turnedRoute(route) {
  const { path, length } = route, n = path.xs.length, turned = (of) => Array.from({ length: n }, (_, i) => of(n - 1 - i));
  const way = { xs: turned((i) => path.xs[i]), zs: turned((i) => path.zs[i]), cum: turned((i) => length - path.cum[i]), len: path.len };
  return {
    path: way, length,
    at(s, offset = 0) { const p = pathPoint(way, s); return { x: p.x - p.tz * offset, z: p.z + p.tx * offset, heading: Math.atan2(p.tx, -p.tz), s: Math.max(0, Math.min(length, s)) }; },
    street: (s) => route.street(length - s), lane: (s) => route.lane(length - s),
    nearest: (x, z) => projectOnPath(way, x, z),
  };
}

/** The rows of parked cars in the metres of the way back. */
export const turnedRows = (rows, length) => rows.map((row) => ({ ...row, side: -row.side, from: length - row.to, to: length - row.from }));

/** Where the way back begins and ends, in its own metres, with its gates. race: route.json; length: the street's. */
export function backCourse(race, length) {
  const start = length - (race.backStart ?? race.finish.s), finish = length - race.back, gates = [];
  for (let s = start + COURSE_RULES.gateFirst; s < finish - 100; s += COURSE_RULES.gateEvery) gates.push(Math.round(s));
  return { start, finish, gates };
}

/** The place of its finish line, or of another one across the street at metre `s`, as route.json has the other ones: { s, x, z, y, heading, left, right }. */
export function backFinish({ points, step, back }, s = back) {
  const [x, z, y, heading, left, right] = points[Math.round(s / step)];
  return { s, x, z, y, heading: Math.atan2(-Math.sin(heading), -Math.cos(heading)), left: right, right: left };
}
