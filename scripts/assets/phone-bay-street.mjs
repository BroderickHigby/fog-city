// Gives Bay Street its left sidewalk back in the small phone race. The street data draws it 18 m wide around a line that lies
// 1.75 m left of the middle, so the left curb fell inside the houses and their doors opened on the road. The survey's houses
// stand 21 m apart (68 feet 9 inches): 14.5 m of road between two sidewalks. The right curb is where it belongs; the left one, its signals,
// signs and bins move 3.5 m in, and the race line moves to the middle of the road.
// phone-route.mjs (the race line, the curbs, the signs) and phone-street-things.mjs (masts, bins) call this; phone-level.mjs sets
// the houses on their sidewalks. After them come phone-parked.mjs and phone-people-places.mjs.
import { finder } from '../../waterfront/phone-race/looks/road-shape.mjs';
import { makeRoute } from '../../waterfront/route.mjs';

export const WRONG_M = 18, WIDE_M = 14.5, IN_M = WRONG_M - WIDE_M, LINE_M = IN_M / 2;
const round = (v, places) => Number(v.toFixed(places)) || 0;

/** How far something `lat` metres right of the old line moves to the right: all of it from the old curb to the walls, less in the side streets. */
export const inward = (lat) => (lat > -9.4 && lat < -8.5 ? IN_M : lat >= -8.5 ? 0 : IN_M * Math.max(0, Math.min(1, (lat + 15) / 4.5)));

/** The edges with the race line in the middle of the road: every end of a wide piece moves to the right, and the ends of its neighbors with it. */
export function middleLine(edges) {
  const wide = (e) => e?.name === 'Bay St' && e.width === WRONG_M, right = (e, i) => { const a = e.points[Math.max(0, i - 1)], b = e.points[Math.max(1, i)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l * LINE_M, (b[0] - a[0]) / l * LINE_M]; };
  const add = (p, q) => [round(p[0] + q[0], 2), round(p[1] + q[1], 2)];
  return edges.map((e, k) => {
    const last = e.points.length - 1, before = edges[k - 1], after = edges[k + 1], by = e.points.map((_, i) => (wide(e) ? right(e, i) : [0, 0]));
    if (wide(before)) by[0] = right(before, before.points.length - 1); else if (!wide(e) && wide(after)) by[last] = right(after, 0);
    return wide(e) || wide(before) || wide(after) ? { ...e, width: wide(e) ? WIDE_M : e.width, points: e.points.map((p, i) => add(p, by[i])) } : e;
  });
}

/** (x, z, how) -> where a thing beside the old Bay Street goes, or null when it stays. race: route.json; line: metres from its line to the old one. */
function mover(race, line, width) {
  const near = finder(race);
  let from = Infinity, to = 0, m = 0;
  for (const e of race.itinerary.edges) {
    const l = e.points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - e.points[i][0], p[1] - e.points[i][1]), 0);
    if (e.name === 'Bay St' && e.width === width) { from = Math.min(from, m); to = m + l; }
    m += l;
  }
  return (x, z, how = inward) => {
    const at = near(x, z), by = at && at.s > from - .5 && at.s < to + .5 ? how(at.lat - line) : 0;
    if (!by) return null;
    const h = race.points[Math.min(race.points.length - 1, Math.round(at.s / race.step))][3];
    return { x: x + Math.cos(h) * by, z: z + Math.sin(h) * by };
  };
}

/** The race and its street with the right Bay Street. race, street: what route.json and street.json hold; ground(x, z): the height a car stands on. */
export function bayStreet({ race, street, ground }) {
  const moved = mover(race, 0, WRONG_M), stone = (lat) => (lat < -8.5 && lat > -9.4 ? IN_M : 0);
  // The stone moves in; its walk ends on top of the old curb, where the walk of the packed street begins.
  const curbs = street.curbs.map((line) => {
    const points = line.points.map(([x, z, nx, nz, y]) => { const to = moved(x, z, stone); return to && [round(to.x, 3), round(to.z, 3), nx, nz, round(y + ground(to.x, to.z) - ground(x, z), 3), round(y, 3)]; });
    if (points.every((p) => !p)) return line;
    if (points.some((p) => !p)) throw new Error('a curb of Bay Street is only partly on its left side');
    return { ...line, width: IN_M + .05, points };
  });
  const props = street.props.map((p) => { const to = p.kind === 'tree' ? null : moved(p.x, p.z); return to ? { ...p, x: round(to.x, 2), z: round(to.z, 2) } : p; });
  const itinerary = { ...race.itinerary, edges: middleLine(race.itinerary.edges) }, route = makeRoute(itinerary), s = race.finish.s + route.length - race.length;
  const pose = (at) => { const p = route.at(at); return { x: round(p.x, 3), z: round(p.z, 3), y: round(ground(p.x, p.z), 3), heading: round(p.heading, 5) }; }, half = (at) => round(route.street(at).width / 2, 2);
  const metres = []; for (let at = 0; at < route.length; at += race.step) metres.push(at); metres.push(route.length);
  const points = metres.map((at) => { const p = pose(at); return [p.x, p.z, p.y, p.heading, half(at), half(at), round(route.lane(at), 2)]; });
  return { street: { ...street, curbs, props }, race: { ...race, length: route.length, finish: { ...race.finish, s, ...pose(s) }, raceMetres: s - race.start.s, itinerary, points } };
}

/** street.json with walks as level as phone-level.mjs makes them. walk: levelWalk(); ground(x, z): the map's height. */
export function levelCurbs(street, walk, ground) {
  return { ...street, curbs: street.curbs.map((line) => ({ ...line, points: line.points.map((p) => {
    const [x, z, nx, nz, y] = p, ox = x + nx * line.width, oz = z + nz * line.width, by = walk.lift(ox, oz);
    return by ? [x, z, nx, nz, y, round(y + ground(ox, oz) + by - ground(x, z), 3)] : p;
  }) })) };
}

/** The masts, signs and bins of looks/things.json at their new curb. rows: [kind, x, y, z, ...]; race: the route.json of bayStreet(); ground(x, z): the height there, with level walks. */
export function bayThings(rows, race, ground) {
  const moved = mover(race, -LINE_M, WIDE_M);
  return rows.map(([kind, x, y, z, ...rest]) => { // (the lights over the road hang on an arm of a mast: they go with it)
    const to = moved(x, z, (lat) => (kind === 'head' && lat > -2.2 && lat < -1.2 ? IN_M : inward(lat)));
    return to ? [kind, round(to.x, 2), round(y + ground(to.x, to.z) - ground(x, z), 2), round(to.z, 2), ...rest] : [kind, x, y, z, ...rest];
  });
}
