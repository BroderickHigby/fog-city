// Race Dax M6: the chase route (race plan 2.2, "the chase rule"). The north route itself from the
// Marina Green line on past the Presidio Marina Gate along Mason St by Crissy Field, then the Presidio
// roads the game's route builder finds to Marine Dr and along it to the Fort Point gate below the
// bridge. One route, so its metres up to Crissy Field are the north route's own metres.
// Pure: no three.js, no DOM.
import { buildItinerary, makeRoute } from '../route.mjs';
import { extendItinerary, CRISSY_STOP } from '../presidio/mason.mjs';
import { windowedRoute } from './courses.mjs';

/** The Presidio stops after Crissy Field: Marine Dr's east end, then Fort Point (pinned node ids). */
export const CHASE_STOPS = Object.freeze([CRISSY_STOP, ['n51484000', 'Marine Dr'], ['n51483000', 'Fort Point']]);
export const CHASE_COURSE = Object.freeze({
  /** The staged start: the runner this far past the race's finish metre, the hunter at the line. */
  after: 0,
  /** The Fort Point gate: this far short of the route's end, so a car through it at race speed can pull up before the barrier. */
  short: 95,
  bounds: Object.freeze([-8000, 450, -2200, 420]),
  /** Places on the way that get a line (route metres are looked up by district name). */
  lines: Object.freeze({ 'Presidio · Marina Gate': 'chasePresidio', 'Marine Dr': 'chaseMarine' }),
  /** The barrier across Marine Dr past the Fort Point gate (so no car coasts on onto the rocks below the fort):
   * `after` m past the gate, bollards `step` m apart of radius `r`, `over` m past each kerb. */
  barrier: Object.freeze({ after: 68, step: .55, r: .3, over: 1.2 }),
});

/** The chase-end barrier: { s, posts: [{ x, z, r }], left, right (its two ends), heading }. */
export function chaseBarrier(course) {
  const B = CHASE_COURSE.barrier, r = course.route, s = course.endS + B.after;
  const half = r.street(s).width / 2 + B.over, posts = [];
  for (let d = -half; d <= half + 1e-6; d += B.step) { const p = r.at(s, d); posts.push({ x: p.x, z: p.z, r: B.r }); }
  return { s, posts, left: r.at(s, -half), right: r.at(s, half), heading: r.at(s).heading };
}

/**
 * The chase route on `roads` (world.mjs's corrected road graph): { route (windowed nearest),
 * startS (the race finish metre), endS (the Fort Point gate), length, places: [{ s, trigger }] }.
 */
export function buildChaseCourse(roads, finishS) {
  const north = extendItinerary(buildItinerary(roads), roads);
  const west = buildItinerary(roads, CHASE_STOPS, CHASE_COURSE.bounds);
  const L = north.districts.at(-1).s;
  const it = { edges: [...north.edges, ...west.edges], districts: [...north.districts, ...west.districts.slice(1).map((d) => ({ ...d, s: d.s + L }))], attribution: north.attribution };
  const base = makeRoute(it);
  const route = windowedRoute(base);
  const endS = base.length - CHASE_COURSE.short;
  const places = it.districts.filter((d) => CHASE_COURSE.lines[d.name] && d.s > finishS).map((d) => ({ s: d.s, trigger: CHASE_COURSE.lines[d.name] }));
  return { route, startS: finishS + CHASE_COURSE.after, endS, length: endS - finishS, places, districts: it.districts, edges: it.edges.map((e) => e.id) };
}
