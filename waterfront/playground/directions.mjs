// Directions to the famous places (issue 716; owner, 2026-12-28: "if I want to navigate to Golden Gate Park ... give me
// directions to get there. Imagine somebody who's not in San Francisco and they want to go see the sights. Like, how do I
// get to Fisherman's Wharf"). The "Where to?" list of the city map, and the turns of a way the waypoint's navigator found.
//
// Only a place picked from that list gets turns. A fare's drop-off and a point clicked on the map keep the one arrow and no
// road (owner, 2026-12-25, ../goal-arrow.mjs). Pure: no DOM, no three.js.
import { toLocal } from '../../src/geo/project.ts';
import { countdownText, distanceText } from '../units.mjs';

/**
 * The famous places a visitor asks for, roughly in the order they are asked for. `at` is a point on a street a car can
 * take beside the place (the entrance, the viewpoint, the corner people meet at), not the middle of the thing: the
 * way ends there. `line` says in a few words what is there.
 */
const FAMOUS = [
  ['golden-gate-bridge', 'Golden Gate Bridge', 'The welcome center and viewpoint at the south end', 37.80761, -122.47480],
  ['fishermans-wharf', "Fisherman's Wharf", 'Jefferson Street: the crab sign, sourdough and the sea lions nearby', 37.80810, -122.41731],
  ['golden-gate-park', 'Golden Gate Park', 'JFK Drive at the Conservatory of Flowers', 37.77145, -122.46000],
  ['pier-39', 'Pier 39', 'The sea lions and the shops on the pier', 37.80860, -122.40980],
  ['lombard-street', 'Lombard Street', 'The top of the crooked block, at Hyde Street', 37.80210, -122.41870],
  ['alcatraz-ferry', 'Alcatraz ferry', 'Pier 33, where the boats to the island leave', 37.80611, -122.40453],
  ['ferry-building', 'Ferry Building', 'The clock tower and the market on the Embarcadero', 37.79540, -122.39370],
  ['coit-tower', 'Coit Tower', 'Up Telegraph Hill to the tower and the view of the bay', 37.80250, -122.40580],
  ['palace-of-fine-arts', 'Palace of Fine Arts', 'The rotunda and its lagoon in the Marina', 37.80328, -122.44691],
  ['painted-ladies', 'Painted Ladies', 'The row of Victorian houses facing Alamo Square', 37.77620, -122.43280],
  ['chinatown', 'Chinatown', 'The Dragon Gate at Grant Avenue and Bush Street', 37.79080, -122.40580],
  ['ghirardelli-square', 'Ghirardelli Square', 'The chocolate sign above the bay', 37.80590, -122.42280],
  ['union-square', 'Union Square', 'The shopping square downtown', 37.78800, -122.40750],
  ['city-hall', 'City Hall', 'The gold dome at Civic Center', 37.77930, -122.41860],
  ['oracle-park', 'Oracle Park', 'The ballpark on the bay', 37.77914, -122.39021],
  ['haight-ashbury', 'Haight-Ashbury', 'The corner of Haight and Ashbury', 37.77000, -122.44690],
  ['twin-peaks', 'Twin Peaks', 'The lookout over the whole city', 37.75440, -122.44770],
  ['mission-dolores', 'Mission Dolores', 'The oldest building in the city, and the park up the street', 37.76405, -122.42641],
  ['the-castro', 'The Castro', 'Castro Street at Market Street', 37.76230, -122.43510],
  ['crissy-field', 'Crissy Field', 'The beach and the meadow facing the bridge', 37.80335, -122.46553],
  ['cliff-house', 'Cliff House and Sutro Baths', 'The ocean cliffs at the end of the city', 37.77850, -122.51400],
  ['ocean-beach', 'Ocean Beach', 'The Great Highway along the Pacific', 37.76500, -122.51000],
  ['transamerica-pyramid', 'Transamerica Pyramid', 'The pointed tower downtown', 37.79520, -122.40280],
];

/** The "Where to?" list: [{ id, name, line, x, z }] in the game's frame (metres, src/geo/project.ts). */
export const PLACES = Object.freeze(FAMOUS.map(([id, name, line, lat, lon]) => Object.freeze({ id, name, line, ...toLocal(lat, lon) })));
export const placeById = (id) => PLACES.find((p) => p.id === id) ?? null;

/** The places, nearest first from `me` { x, z } (as listed when `me` is null), each with `metres` in a straight line. */
export function placesFrom(me) {
  const rows = PLACES.map((p) => ({ ...p, metres: me ? Math.hypot(p.x - me.x, p.z - me.z) : null }));
  return me ? rows.sort((a, b) => a.metres - b.metres) : rows;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
/** A compass heading (rad, clockwise from north) as a word. */
export const compassWord = (heading) => COMPASS[((Math.round(heading / (Math.PI / 4)) % 8) + 8) % 8];

/** The point `s` metres along a route { points, cum }. */
function pointAt(route, s) {
  const { points, cum } = route;
  if (s <= 0) return points[0];
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const t = Math.min(1, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1));
  return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t];
}
/** The heading (rad, clockwise from north; north is −z) from metre s0 to metre s1 of a route. */
function headingAlong(route, s0, s1) {
  const [ax, az] = pointAt(route, s0), [bx, bz] = pointAt(route, s1);
  return Math.atan2(bx - ax, az - bz);
}

/** A street's name as a sign shows it: '' for the road file's unnamed ones. */
const streetName = (name) => (!name || /^Unnamed\b/i.test(name) ? '' : name);

/** A name change shorter than this between two streets is no step of its own (a few metres of another name at a corner). */
export const SHORT_LEG = 20;
/** How far before and after a corner the headings are measured: past the corner's own curve, inside the block. */
const LOOK = 25;

/** The kind of a change of heading `d` (rad, + to the right). */
function turnOf(d) {
  const a = Math.abs(d) * 180 / Math.PI, side = d > 0 ? 'right' : 'left';
  if (a < 20) return { turn: 'straight', verb: 'Continue onto', glyph: '↑' };
  if (a < 45) return { turn: 'slight-' + side, verb: `Keep ${side} onto`, glyph: side === 'right' ? '↗' : '↖' };
  if (a < 140) return { turn: side, verb: `Turn ${side} onto`, glyph: side === 'right' ? '↱' : '↰' };
  return { turn: 'sharp-' + side, verb: `Make a sharp ${side} onto`, glyph: side === 'right' ? '↱' : '↰' };
}

/**
 * The steps of a route (waypoint.mjs route(), with its `legs`) to the place named `to`:
 * [{ kind: 'start' | 'turn' | 'arrive', s (metres along the way), text, street, turn, glyph }].
 * The first is where to head, the last is the arrival; between them one step each time the street's name changes.
 */
export function stepsOf(route, to = 'your goal') {
  if (!route?.points?.length) return [];
  const length = route.length;
  // the streets, with a name change shorter than SHORT_LEG folded into its neighbour, and stretches of one name joined
  // (a street the road file has no name for, "Unnamed 77", goes on the street before it: there is no sign to read)
  let legs = (route.legs?.length ? route.legs : [{ name: route.streets?.[0] ?? '', s: 0 }]).map((l) => ({ ...l, name: streetName(l.name) }));
  legs = legs.filter((l, i) => i === 0 || l.name);
  const ends = () => legs.map((l, i) => (i + 1 < legs.length ? legs[i + 1].s : length));
  for (let changed = true; changed && legs.length > 2;) {
    changed = false;
    const e = ends();
    for (let i = 1; i < legs.length - 1; i++) if (e[i] - legs[i].s < SHORT_LEG) { legs.splice(i, 1); changed = true; break; }
  }
  legs = legs.filter((l, i) => i === 0 || l.name !== legs[i - 1].name);
  // (the last street, when it is only the few metres to the place itself, is no turn either)
  if (legs.length > 1 && length - legs[legs.length - 1].s < SHORT_LEG / 2) legs.pop();
  const steps = [];
  const first = legs[0], e0 = legs.length > 1 ? legs[1].s : length;
  const h0 = headingAlong(route, 0, Math.min(Math.max(e0, 5), 60));
  steps.push({ kind: 'start', s: 0, street: first.name, turn: 'straight', glyph: '↑', text: `Head ${compassWord(h0)}` + (first.name ? ` on ${first.name}` : '') });
  for (let i = 1; i < legs.length; i++) {
    const at = legs[i].s, before = at - legs[i - 1].s, after = (i + 1 < legs.length ? legs[i + 1].s : length) - at;
    const back = Math.max(2, Math.min(LOOK, before * 0.8)), ahead = Math.max(2, Math.min(LOOK, after * 0.8));
    const d = wrap(headingAlong(route, at, at + ahead) - headingAlong(route, at - back, at));
    const t = turnOf(d), name = legs[i].name || 'the road';
    steps.push({ kind: 'turn', s: at, street: legs[i].name, turn: t.turn, glyph: t.glyph, text: `${t.verb} ${name}` });
  }
  // (straight on through a stretch of another name and back to the first street, "Mason St, Old Mason St, Mason St": no step)
  for (let i = 1; i + 1 < steps.length; i++) {
    const a = steps[i], b = steps[i + 1];
    if (a.turn === 'straight' && b.turn === 'straight' && b.street && b.street === steps[i - 1].street) { steps.splice(i, 2); i--; }
  }
  steps.push({ kind: 'arrive', s: length, street: streetName(route.street), turn: 'arrive', glyph: '⚑', text: `Arrive at ${to}` });
  return steps;
}

/** Under this many metres a turn is said without its distance: it is the next corner. */
export const NOW_M = 60;

/**
 * The next step for a car `s` metres along the way: { step, metres, text, index } or null when the steps are done.
 * text: "In 600 ft, turn left onto Bay St", or "Turn left onto Bay St" once the corner is near.
 */
export function nextStep(steps, s) {
  for (let i = 1; i < steps.length; i++) {
    const step = steps[i], metres = step.s - s;
    if (metres < (step.kind === 'arrive' ? -Infinity : -4)) continue;
    const near = metres < NOW_M;
    const text = near ? step.text : `In ${countdownText(metres)}, ${step.text[0].toLowerCase()}${step.text.slice(1)}`;
    return { step, metres: Math.max(0, metres), text, index: i };
  }
  return null;
}

/** The steps as lines for a list: "Turn left onto Bay St · 0.3 mi" (the distance is the stretch after the step). */
export function stepLines(steps) {
  return steps.map((step, i) => {
    const next = steps[i + 1];
    return { glyph: step.glyph, text: step.text, after: next ? distanceText(next.s - step.s) : '' };
  });
}
