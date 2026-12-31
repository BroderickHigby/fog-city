// A booking begins on the street the cab occupies. Search connected, directed
// surface streets for a different destination and reserve both loading places.
import { makePath, pathPoint, projectOnPath } from '../src/sim/roads.ts';
import { boxBlocked } from '../src/sim/collide.ts';
import { ODOUL_EDGES, onOdoulDeck, roadGround } from './crossings/streets.mjs';
import { FOURTH_EDGES, onFourthDeck } from './crossings/fourth-street.mjs';
import { groundWater } from '../src/sim/world.ts';
import { CAR } from '../src/sim/car.ts';
import { makeRoute } from './route.mjs';
import { guidedCurb, startFare } from './journey.mjs';
import { kerbFree, LANE_SIDE_M } from './fare-kerb.mjs';
import { firstFareMetres } from './sticky/first-fare.mjs'; // (a new player's first fare is short: waterfront/sticky)
import { LONGEST_M, PICKUP_AHEAD_M, PICKUP_FAR_M, rideFits, rideMetres, rideSeconds } from './short-rides.mjs';

// DataSF block IDs put the cab on a legal travel lane near each neighborhood's main street.
import districtStarts from './businesses/district-starts.json' with {type:'json'};
import houseInLane from './house-in-lane.json' with {type:'json'};
export const cityStarts = {
  ...Object.fromEntries(districtStarts.map(d=>['district-'+d.id,[d.name+' · '+d.street,d.edge,d.station]])),
  'chestnut-shops': ['Marina · Chestnut Street restaurants', 'c3980000'],
  'filbert-crest': ['Russian Hill · Filbert Street', 'c5511000', 8],
  'lincoln-boulevard': ['Presidio · Lincoln Boulevard', 'c19445000'],
  mission: ['Mission · Valencia Street', 'c13064000'],
  'hayes-valley': ['Hayes Valley · Hayes Street', 'c6816000'],
  'north-beach': ['North Beach · Columbus Avenue', 'c4295000'],
  'pacific-heights': ['Pacific Heights · Fillmore Street', 'c5552000'],
  'inner-richmond': ['Inner Richmond · Clement Street', 'c4155000'],
  castro: ['Castro · Castro Street', 'c3791000'],
  'inner-sunset': ['Inner Sunset · Irving Street', 'c7285000'],
};
export function neighborhoodStart(roads, id) {
  if (!Object.hasOwn(cityStarts, id)) return null;
  const [name, edgeId, station] = cityStarts[id];
  const edge = roads.edges.find((e) => e.id === edgeId);
  if (!edge) return null;
  const route = makeRoute({ edges: [{ ...edge, width: edge.widthM }], districts: [{ s: 0, name }] });
  return { route, s: station ?? route.length * 0.45, name };
}
const surfaceKinds = new Set(['arterial', 'collector', 'residential']);
// The Taylor Street approaches of Macondray and Green include public stairways
// that are still classified as residential centerlines in the city snapshot.
const russianHillSteps = new Set(['c8591000', 'c6459000']);
const key = (x, z) => Math.floor(x / 200) + ',' + Math.floor(z / 200);
const angle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
function lottery(id, sequence) {
  let n = Math.imul(sequence + 1, 2654435761);
  for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  n = Math.imul(n ^ (n >>> 16), 2246822507);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}
// Streets where a car that keeps to its lane meets a house (house-in-lane.mjs measures them): narrow alleys that the street data
// gives a width of 11 m, and a few lines that run through a building. Today's shift keeps out of them (issue 681). A ride may use one
// as far as its lane is free, which bookFrom looks at, and so may a car that drives itself (firstBlocked).
const houses = new Set(houseInLane);
export const isDispatchStreet = (edge) => isSurfaceStreet(edge) && !houses.has(edge.id);
/** A named street on the ground that cars use, also one where a house stands in the lane. */
export function isSurfaceStreet(edge) {
  return !(
    !edge.name ||
    !surfaceKinds.has(edge.kind) ||
    edge.pedestrian ||
    edge.gradeSeparated ||
    (edge.bridge && !ODOUL_EDGES.includes(edge.id) && !FOURTH_EDGES.includes(edge.id)) ||
    /\b(tunl|tunnel)\b/i.test(edge.name) ||
    (!edge.oneway && edge.lanes < 2) ||
    russianHillSteps.has(edge.id) ||
    edge.widthM < 5 ||
    edge.points.length < 2
  );
}

function heading(a, b) {
  return Math.atan2(b[0] - a[0], a[1] - b[1]);
}

const pathOf = ({ points }) => makePath(points.map((p) => p[0]), points.map((p) => p[1]));

/** One way along a street of the dispatch: the two ends of its line, and the headings there. */
class Direction {
  constructor(street, number, headings) {
    const { points } = street.edge;
    this.street = street;
    this.number = number;
    this.forward = !(number & 1);
    this.first = this.forward ? points[0] : points[points.length - 1];
    this.last = this.forward ? points[points.length - 1] : points[0];
    this.enter = headings[2 * number];
    this.leave = headings[2 * number + 1];
  }
  /** The points of the street in this direction. */
  get line() {
    const { points } = this.street.edge;
    return this.forward ? points : points.slice().reverse();
  }
  /** The junctions it comes from and goes to. */
  get start() {
    const { a, b } = this.street.edge;
    return this.forward ? a : b;
  }
  get end() {
    const { a, b } = this.street.edge;
    return this.forward ? b : a;
  }
}
/** A street that a cab may be sent along, with its one or two directions. */
class Street {
  #path = null;
  constructor(edge, number, len, headings) {
    this.edge = edge;
    this.len = len;
    this.alley = houses.has(edge.id); // (a house stands in the lane: such a street is no dispatch street)
    this.forward = new Direction(this, 2 * number, headings);
    this.reverse = edge.oneway ? null : new Direction(this, 2 * number + 1, headings);
  }
  get path() {
    return (this.#path ??= pathOf(this.edge));
  }
}
/** So many streets stay made after a question to the dispatch. */
const KEEP_STREETS = 2000;
/**
 * The streets of the dispatch. The city has 11,000, and a drive asks for some hundreds: so all of them are numbers
 * (direction 2n is street n along its points, 2n + 1 against them), and a street becomes an object when somebody asks
 * for it. While one question is answered it is the same object each time: a search knows by it where it has been.
 */
class DispatchStreets {
  #edges = [];
  #lens;
  #headings; // (where direction d enters its street and leaves it: 2d, 2d + 1)
  #cells = new Map(); // (which streets are near a place: a square's streets by its key)
  #ends; // (the junction at the end of a direction)
  #starts; // (the directions that leave junction j are #leaving[#starts[j]] to #leaving[#starts[j + 1] - 1])
  #leaving;
  #made; // (the streets made so far, by number, and the directions that follow a direction)
  #ways;
  #many;
  constructor(edges) {
    const lens = [], headings = [], from = [], junctions = new Map();
    const junction = (id) => junctions.get(id) ?? (junctions.set(id, junctions.size), junctions.size - 1);
    for (const edge of edges) {
      if (!isSurfaceStreet(edge)) continue;
      const path = pathOf(edge);
      if (path.len < 2) continue;
      const number = this.#edges.length;
      this.#edges.push(edge);
      lens.push(path.len);
      const { points } = edge, end = points.length - 1;
      headings.push(heading(points[0], points[1]), heading(points[end - 1], points[end]), heading(points[end], points[end - 1]), heading(points[1], points[0]));
      from.push(junction(edge.a), junction(edge.b));
      const slots = new Set();
      for (let m = 0; m < path.len + 70; m += 70) {
        const p = pathPoint(path, Math.min(path.len, m));
        slots.add(key(p.x, p.z));
      }
      for (const slot of slots) {
        const cell = this.#cells.get(slot);
        if (cell) cell.push(number);
        else this.#cells.set(slot, [number]);
      }
    }
    this.#lens = Float64Array.from(lens);
    this.#headings = Float64Array.from(headings);
    this.#ends = Uint32Array.from(from, (_, d) => from[d ^ 1]);
    const legal = (d) => !(d & 1) || !this.#edges[d >> 1].oneway;
    this.#starts = new Uint32Array(junctions.size + 1);
    for (let d = 0; d < from.length; d++) if (legal(d)) this.#starts[from[d] + 1]++;
    for (let j = 0; j < junctions.size; j++) this.#starts[j + 1] += this.#starts[j];
    const next = this.#starts.slice();
    this.#leaving = new Uint32Array(next[junctions.size]);
    for (let d = 0; d < from.length; d++) if (legal(d)) this.#leaving[next[from[d]]++] = d;
    this.#forget();
  }
  #forget() {
    this.#made = new Array(this.#lens.length).fill(null);
    this.#ways = new Array(this.#ends.length).fill(null);
    this.#many = 0;
  }
  /** After a question: of a search through the whole city nothing stays made. */
  rest() {
    if (this.#many > KEEP_STREETS) this.#forget();
  }
  get made() {
    return this.#many;
  }
  #street(number) {
    const made = this.#made[number];
    if (made) return made;
    this.#many++;
    return (this.#made[number] = new Street(this.#edges[number], number, this.#lens[number], this.#headings));
  }
  /** The streets within 200 m of a place, and some farther ones, each once. */
  near(x, z) {
    const numbers = new Set();
    for (const dx of [-200, 0, 200])
      for (const dz of [-200, 0, 200])
        for (const number of this.#cells.get(key(x + dx, z + dz)) ?? []) numbers.add(number);
    return Array.from(numbers, (number) => this.#street(number));
  }
  /** The junction at the end of a direction. */
  end(dir) {
    return this.#ends[dir.number];
  }
  /** The directions that begin where this one ends. */
  waysOn(dir) {
    const known = this.#ways[dir.number];
    if (known) return known;
    const end = this.end(dir), start = this.#starts[end], ways = new Array(this.#starts[end + 1] - start);
    for (let k = 0; k < ways.length; k++) {
      const d = this.#leaving[start + k], street = this.#street(d >> 1);
      ways[k] = d & 1 ? street.reverse : street.forward;
    }
    return (this.#ways[dir.number] = ways);
  }
}

/**
 * `kerb` (optional): the city's kerb-parked cars, { standing(box) -> the cars planned in or near a box
 * [x0, z0, x1, z1] (street-life standingCars), settled?(box, car) -> false for a kerb not planned yet that
 * would be planned in sight of the cab }. No stop is booked where one of them reaches into the
 * cab's way in, its standing room or its way out (fare-kerb.mjs): the stop goes in a gap of the parked
 * row or beside the row, and no car is moved for it.
 */
export function createCityDispatch(roads, world, parked, kerb = null) {
  function cabFits(p, includeParked = false) {
    if (!world) return true;
    if (groundWater(world, p.x, p.z) && !onOdoulDeck(p.x,p.z) && !onFourthDeck(p.x,p.z)) return false;
    const y = roadGround(world, p.x, p.z);
    const box = { x: p.x, z: p.z, heading: p.heading, hl: CAR.halfLength, hw: CAR.halfWidth + 0.12 };
    const obstacles = includeParked && parked ? parked.nearby({ ...p, y }) : [];
    return !boxBlocked(world, box, y + 0.22, obstacles, y + CAR.bodyHeight);
  }
  const streets = new DispatchStreets(roads.edges);
  /** The street that the car stands on, its direction and how far along. `open`: only one without a house in the lane. */
  function locate(car, open = false) {
    let best = null,
      score = Infinity;
    for (const street of streets.near(car.x, car.z)) {
      if (open && street.alley) continue;
      const p = projectOnPath(street.path, car.x, car.z);
      if (p.dist > 46) continue;
      const t = pathPoint(street.path, p.s),
        bearing = Math.atan2(t.tx, -t.tz);
      for (const dir of [street.forward, street.reverse]) {
        if (!dir) continue;
        const cost = p.dist + 8 * (1 - Math.cos(car.heading - bearing - (dir.forward ? 0 : Math.PI)));
        if (cost < score) {
          score = cost;
          best = { dir, s: dir.forward ? p.s : street.len - p.s };
        }
      }
    }
    return best;
  }
  function junctionGap(from, to) {
    if (from.street === to.street || angle(from.leave, to.enter) > 2.2) return Infinity;
    return Math.hypot(from.last[0] - to.first[0], from.last[1] - to.first[1]);
  }
  function canContinue(dir, remaining = 180, seen = new Set()) {
    if (remaining <= 0) return true;
    const end = streets.end(dir);
    if (seen.has(end)) return false;
    const visited = new Set(seen).add(end);
    return streets.waysOn(dir).some(
      (next) => junctionGap(dir, next) <= 18 && canContinue(next, remaining - next.street.len, visited)
    );
  }
  // Regular and destination-specific fares need the same standing room and approach.
  function loadingAt(route, car, canStop, manual) {
    return (p) => {
      if (onOdoulDeck(p.x,p.z) || onFourthDeck(p.x,p.z) || !guidedCurb(route, p) || !canStop(p)) return false;
      if (kerb && !kerbFree(route, p, kerb.standing, kerb.settled ? (box) => kerb.settled(box, car) : null)) return false;
      // Reserve a short length of unobstructed curb for the turn in and pull-out.
      const sin = Math.sin(p.heading),
        cos = Math.cos(p.heading);
      if (![-7, -3, 0, 3, 7].every(d => cabFits({ ...p, x: p.x + sin * d, z: p.z - cos * d }, true))) return false;
      if (!parked || manual) return true;
      // A free boarding position can still have a parked car in the diagonal approach.
      const curb = route.nearest(p.x, p.z);
      for (let along = -34; along <= 16; along += 2) {
        const at = curb.s + along;
        const lane = route.lane(at);
        const blend = along < 0 ? 1 + along / 34 : 1 - along / 16;
        if (!cabFits(route.at(at, lane + (curb.d - lane) * blend), true)) return false;
      }
      return true;
    };
  }
  /** `row`: the rides in a row behind the player (short-rides.mjs: a ride the player drives is short). */
  function booking(car, sequence, canStop, hail, manual, previousNames = [], row = 0) {
    const origin = locate(car), trip = origin && bookOn(origin, car, sequence, canStop, hail, manual, previousNames, row);
    if (trip || !manual || !origin?.dir.street.alley) return trip;
    // (a house stands in the lane, and no ride begins here: the player finds the way out, and the ride begins in the street beside it)
    const beside = locate(car, true);
    return beside && bookOn(beside, car, sequence, canStop, hail, manual, previousNames, row);
  }
  function bookOn(origin, car, sequence, canStop, hail, manual, previousNames, row) {
    const ahead = bookFrom(origin, car, sequence, canStop, hail, manual, previousNames, row);
    if (ahead || (!manual && canContinue(origin.dir))) return ahead;
    // A cab that faces a dead end (Fort Point, at the end of Marine Dr) has no fare ahead of it: the fare is
    // booked the other way along its street, and the arrows turn it round (playthrough bots, starts, Dec 14).
    // The player who drives gets one on every street: the other way, or a longer ride where the streets are long
    // and few (the park roads, the Great Highway; whole-game robot, Dec 25: 90 s without a word).
    const back = origin.dir.forward ? origin.dir.street.reverse : origin.dir.street.forward;
    const round = back && { dir: back, s: origin.dir.street.len - origin.s };
    for (const far of manual ? [false, true] : [false]) for (const from of far ? [origin, round] : [round]) {
      const trip = from && bookFrom(from, car, sequence, canStop, hail, manual, previousNames, row, far);
      if (trip) return trip;
    }
    return null;
  }
  function bookFrom(origin, car, sequence, canStop, hail, manual, previousNames, row, far = false) {
    const ride = manual ? (far ? LONGEST_M : rideMetres(row)) : null;
    const desired = ride ? PICKUP_AHEAD_M + ride : firstFareMetres(sequence) ?? 650 + lottery(origin.dir.street.edge.id, sequence) * 950;
    const first = { dir: origin.dir, prev: null, cost: 0, metres: origin.dir.street.len - origin.s };
    const open = [first],
      best = new Map(),
      candidates = [];
    while (open.length) {
      open.sort((a, b) => b.cost - a.cost);
      const cur = open.pop();
      if (cur.metres > desired + 850) continue;
      for (const dir of streets.waysOn(cur.dir)) {
        const delta = angle(cur.dir.leave, dir.enter);
        if (dir.street === origin.dir.street) continue;
        const gap = junctionGap(cur.dir, dir);
        if (gap > 18) continue;
        const length = dir.street.len,
          metres = cur.metres + gap + length;
        const cost = cur.cost + gap + length + 14 * delta;
        if (cost >= (best.get(dir) ?? Infinity)) continue;
        best.set(dir, cost);
        const node = { dir, prev: cur, metres, cost };
        open.push(node);
        if (length < 50 || metres - length * 0.5 < 320) continue;
        const name = dir.street.edge.name;
        // (a short ride: how far the wanted drop-off lies from this block, and less weight on the draw)
        const off = ride ? Math.max(0, metres - length + 20 - desired, desired - metres + 20) * 3 : Math.abs(metres - length * 0.5 - desired) * 0.45;
        const score =
          off +
          lottery(dir.street.edge.id, sequence) * 420 +
          (name === origin.dir.street.edge.name ? 260 : 0) +
          (previousNames.includes(name) ? 450 : 0);
        candidates.push({ node, score });
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    // (a block of two miles without a crossing, the Great Highway: the ride stays on it when no other block is within reach)
    if (ride && first.metres > desired + 40) candidates.push({ node: first });
    let spare = null; // (the best ride of another length, for a place whose streets give no better one)
    let spareRank = -1;
    for (const { node } of candidates.slice(0, 48)) {
      if (!canContinue(node.dir)) continue;
      const segments = [];
      for (let p = node; p; p = p.prev) {
        const { street, line } = p.dir,
          e = street.edge;
        segments.push({
          id: e.id,
          name: e.name,
          width: e.widthM,
          lanes: e.lanes,
          oneway: e.oneway,
          points: line,
        });
      }
      segments.reverse();
      // (no block twice, one way or the other: the cab's place on the route is its nearest point, so on the second
      // pass the cab is put back on the first, and the arrows and the guided driver go round again)
      if (new Set(segments.map((g) => g.id)).size < segments.length) continue;
      const route = makeRoute({ edges: segments, districts: [{ s: 0, name: node.dir.street.edge.name }] });
      const pos = route.nearest(car.x, car.z);
      // Check the travel lane against the rendered city's collision geometry before assigning it.
      let clear = true;
      for (let at = pos.s; at < route.length; at += 4) {
        if (!cabFits(route.at(at, route.lane(at)))) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      const loading = loadingAt(route, car, canStop, manual);
      let rider = null;
      if (hail) {
        const p = route.nearest(hail.stop.x, hail.stop.z);
        if (
          p.s < pos.s - (manual ? 12 : 0) ||
          p.dist > route.street(p.s).width / 2 + 0.6 ||
          angle(route.at(p.s).heading, hail.stop.heading) > 0.75
        )
          continue;
        let stop = hail.stop;
        if (!loading(stop)) {
          // Someone hailing from behind a parked row is picked up beside it (journey.mjs openCurb).
          const out = Math.max(1, route.street(p.s).width / 2 - LANE_SIDE_M);
          if (!kerb || !(p.d > 0) || out > p.d - 1) continue;
          const beside = route.at(p.s, out);
          stop = { ...stop, x: beside.x, z: beside.z, curb: { x: stop.x, z: stop.z, heading: stop.heading, s: p.s } };
          if (!loading(stop)) continue;
        }
        rider = { ...hail, stop: { ...stop, s: p.s, side: 1 } };
      }
      const last = route.streets.at(-1).s, length = node.dir.street.len;
      const destination = ride ? Math.min(Math.max(pos.s + desired, last + Math.min(20, length * 0.3)), last + length - 20) : last + length * 0.55;
      const fare = startFare(route, pos.s, loading, rider, manual, sequence, destination, !!kerb);
      if (!fare || route.street(fare.drop.s).id !== node.dir.street.edge.id) continue;
      if (!ride) return { route, fare };
      const metres = fare.drop.s - fare.pickup.s, trip = { route, fare: { ...fare, allowance: Math.max(fare.allowance, rideSeconds(metres)) } };
      const near = fare.pickup.s - pos.s <= PICKUP_FAR_M, fits = rideFits(metres, ride);
      if (near && fits) return trip;
      const rank = (fits ? 2 : 0) + (near ? 1 : 0);
      if ((rideFits(metres, ride, true) || (far && metres >= 240)) && rank > spareRank) [spare, spareRank] = [trip, rank];
    }
    return spare;
  }
  /** The streets the cab can drive itself along to `target` {x, z} (the map's waypoint, owner 2026-12-04: "clicking
   * the map could make the car drive itself there"): the shortest legal way over the same street graph the fares use,
   * from the block the cab is on, one-way streets the right way, no U-turn at a junction. Returns { route, stop, metres }
   * (`stop`: the point in the travel lane where the cab stops, with its route metre `s`), or { error } when there is none. */
  function routeTo(car, target, avoid = null) {
    const located = locate(car);
    if (!located) return { error: 'off-street' };
    const origin = { ...located, car };
    // The blocks the waypoint can be on: dispatch streets within 60 m of it, each direction a candidate.
    const goals = new Map();
    for (const street of streets.near(target.x, target.z)) {
      const p = projectOnPath(street.path, target.x, target.z);
      if (p.dist > 60) continue;
      for (const dir of [street.forward, street.reverse])
        if (dir) goals.set(dir, { at: dir.forward ? p.s : street.len - p.s, off: p.dist });
    }
    if (!goals.size) return { error: 'no-street' };
    // The stop lands a few metres in from either end of its block, clear of the junction.
    const stopAt = (dir, at) => Math.min(Math.max(at, 6), dir.street.len - 4);
    // The way is checked against the city's collision geometry in its travel lane, as a fare's is: a block the cab
    // would not fit along (a kiosk, a closed-off stretch) is left out and the way found again.
    const banned = new Set();
    for (let attempt = 0; attempt < 8; attempt++) {
      const way = search(origin, goals, stopAt, banned, avoid);
      if (!way) return { error: 'no-way' };
      const blocked = firstBlocked(way.route, way.start, way.stop.s);
      if (blocked === null) return way;
      // Every route starts on this block. Banning it cannot produce a detour.
      if (blocked.dir === origin.dir) return { error: 'no-way' };
      banned.add(blocked.dir);
    }
    return { error: 'no-way' };
  }
  function search(origin, goals, stopAt, banned, avoid) {
    const car = origin.car;
    let found = null;
    const own = goals.get(origin.dir);
    if (own && stopAt(origin.dir, own.at) > origin.s + 8) found = { node: { dir: origin.dir, prev: null }, at: stopAt(origin.dir, own.at), cost: 0 };
    // Dijkstra over directed blocks (a turn costs a little, so the way keeps to straight runs where it can).
    const heap = [], best = new Map();
    const push = (node) => {
      heap.push(node);
      for (let i = heap.length - 1; i > 0; ) { const p = (i - 1) >> 1; if (heap[p].cost <= heap[i].cost) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].cost < heap[c].cost) c++; if (heap[i].cost <= heap[c].cost) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; }
      }
      return top;
    };
    push({ dir: origin.dir, prev: null, cost: origin.dir.street.len - origin.s });
    while (heap.length) {
      const cur = pop();
      // (every block costs its full length, so once the cheapest open one costs more than the best way found, stop)
      if (found && cur.cost >= found.cost) break;
      if (cur.cost > (best.get(cur.dir.number) ?? Infinity)) continue;
      for (const dir of streets.waysOn(cur.dir)) {
        const gap = junctionGap(cur.dir, dir);
        if (gap > 18 || banned.has(dir) || avoid?.(dir.street.edge)) continue;
        const length = dir.street.len, cost = cur.cost + gap + length + 14 * angle(cur.dir.leave, dir.enter);
        if (cost >= (best.get(dir.number) ?? Infinity)) continue;
        best.set(dir.number, cost);
        const node = { dir, prev: cur, cost };
        const goal = goals.get(dir);
        if (goal) {
          const at = stopAt(dir, goal.at), total = cost - length + at;
          if (!found || total < found.cost) found = { node, at, cost: total };
        }
        push(node);
      }
    }
    if (!found) return null;
    const segments = [], dirs = [];
    for (let p = found.node; p; p = p.prev) {
      const e = p.dir.street.edge;
      segments.push({ id: e.id, name: e.name, width: e.widthM, lanes: e.lanes, oneway: e.oneway, points: p.dir.line });
      dirs.push(p.dir);
    }
    segments.reverse();
    dirs.reverse();
    const route = makeRoute({ edges: segments, districts: [{ s: 0, name: found.node.dir.street.edge.name }] });
    route.dirs = dirs;
    const s = route.streets.at(-1).s + found.at, start = route.nearest(car.x, car.z).s;
    return { route, stop: route.at(s, route.lane(s)), metres: s - start, start };
  }
  /** The first block of a way where the cab does not fit in its travel lane: { dir } or null. */
  function firstBlocked(route, from, to) {
    for (let at = from; at < to; at += 4)
      if (!cabFits(route.at(at, route.lane(at)))) return { dir: route.dirs[route.streets.indexOf(route.street(at))] };
    return null;
  }
  const question = (ask) => (...about) => { try { return ask(...about); } finally { streets.rest(); } };
  return { booking: question(booking), routeTo: question(routeTo), loadingAt, streetsMade: () => streets.made };
}
