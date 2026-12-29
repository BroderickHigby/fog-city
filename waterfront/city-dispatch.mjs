// A booking begins on the street the cab occupies. Search connected, directed
// surface streets for a different destination and reserve both loading places.
import { makePath, pathPoint, projectOnPath } from '../src/sim/roads.ts';
import { boxBlocked } from '../src/sim/collide.ts';
import { ODOUL_EDGES, onOdoulDeck, roadGround } from './crossings/streets.mjs';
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
// gives a width of 11 m, and a few lines that run through a building. No way of a fare or of Today's shift goes through one (issue 681).
// Somebody who stands in one still gets a rider, and the car still drives itself to a place in one, where its own lane is free.
const houses = new Set(houseInLane);
export const isDispatchStreet = (edge) => isSurfaceStreet(edge) && !houses.has(edge.id);
/** A named street on the ground that cars use, also one where a house stands in the lane. */
export function isSurfaceStreet(edge) {
  return !(
    !edge.name ||
    !surfaceKinds.has(edge.kind) ||
    edge.pedestrian ||
    edge.gradeSeparated ||
    (edge.bridge && !ODOUL_EDGES.includes(edge.id)) ||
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
    if (groundWater(world, p.x, p.z) && !onOdoulDeck(p.x,p.z)) return false;
    const y = roadGround(world, p.x, p.z);
    const box = { x: p.x, z: p.z, heading: p.heading, hl: CAR.halfLength, hw: CAR.halfWidth + 0.12 };
    const obstacles = includeParked && parked ? parked.nearby({ ...p, y }) : [];
    return !boxBlocked(world, box, y + 0.22, obstacles, y + CAR.bodyHeight);
  }
  const cells = new Map(),
    exits = new Map(), // (the streets that a way may take from each crossing)
    alleys = new Map(); // (the ones with a house in the lane, from each crossing: a way may only end in one)
  for (const edge of roads.edges) {
    if (!isSurfaceStreet(edge)) continue;
    const points = edge.points;
    const path = makePath(
      points.map((p) => p[0]),
      points.map((p) => p[1])
    );
    if (path.len < 2) continue;
    const street = { edge, path, alley: !isDispatchStreet(edge) }, from = street.alley ? alleys : exits;
    for (const forward of edge.oneway ? [true] : [true, false]) {
      const start = forward ? edge.a : edge.b,
        end = forward ? edge.b : edge.a;
      const line = forward ? points : points.slice().reverse();
      const dir = {
        street,
        start,
        end,
        line,
        enter: heading(line[0], line[1]),
        leave: heading(line.at(-2), line.at(-1)),
        forward,
      };
      if (!from.has(start)) from.set(start, []);
      from.get(start).push(dir);
      if (forward) street.forward = dir;
      else street.reverse = dir;
    }
    const slots = new Set();
    for (let m = 0; m < path.len + 70; m += 70) {
      const p = pathPoint(path, Math.min(path.len, m));
      slots.add(key(p.x, p.z));
    }
    for (const slot of slots) {
      if (!cells.has(slot)) cells.set(slot, []);
      cells.get(slot).push(street);
    }
  }
  /** The street that the car stands on, its direction and how far along. `through`: only one that ways go through. */
  function locate(car, through = false) {
    let best = null,
      score = Infinity;
    const candidates = new Set();
    for (const dx of [-200, 0, 200])
      for (const dz of [-200, 0, 200])
        for (const street of cells.get(key(car.x + dx, car.z + dz)) ?? []) candidates.add(street);
    for (const street of candidates) {
      if (through && street.alley) continue;
      const p = projectOnPath(street.path, car.x, car.z);
      if (p.dist > 46) continue;
      const t = pathPoint(street.path, p.s),
        bearing = Math.atan2(t.tx, -t.tz);
      for (const dir of [street.forward, street.reverse]) {
        if (!dir) continue;
        const cost = p.dist + 8 * (1 - Math.cos(car.heading - bearing - (dir.forward ? 0 : Math.PI)));
        if (cost < score) {
          score = cost;
          best = { dir, s: dir.forward ? p.s : street.path.len - p.s };
        }
      }
    }
    return best;
  }
  function junctionGap(from, to) {
    if (from.street === to.street || angle(from.leave, to.enter) > 2.2) return Infinity;
    return Math.hypot(from.line.at(-1)[0] - to.line[0][0], from.line.at(-1)[1] - to.line[0][1]);
  }
  function canContinue(dir, remaining = 180, seen = new Set()) {
    if (remaining <= 0) return true;
    if (seen.has(dir.end)) return false;
    const visited = new Set(seen).add(dir.end);
    return (exits.get(dir.end) ?? []).some(
      (next) => junctionGap(dir, next) <= 18 && canContinue(next, remaining - next.street.path.len, visited)
    );
  }
  // Regular and destination-specific fares need the same standing room and approach.
  function loadingAt(route, car, canStop, manual) {
    return (p) => {
      if (onOdoulDeck(p.x,p.z) || !guidedCurb(route, p) || !canStop(p)) return false;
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
    // (in an alley with a house in the lane ahead: the player finds the way out, and the ride begins in the street beside it)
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
    const round = back && { dir: back, s: origin.dir.street.path.len - origin.s };
    for (const far of manual ? [false, true] : [false]) for (const from of far ? [origin, round] : [round]) {
      const trip = from && bookFrom(from, car, sequence, canStop, hail, manual, previousNames, row, far);
      if (trip) return trip;
    }
    return null;
  }
  function bookFrom(origin, car, sequence, canStop, hail, manual, previousNames, row, far = false) {
    const ride = manual ? (far ? LONGEST_M : rideMetres(row)) : null;
    const desired = ride ? PICKUP_AHEAD_M + ride : firstFareMetres(sequence) ?? 650 + lottery(origin.dir.street.edge.id, sequence) * 950;
    const first = { dir: origin.dir, prev: null, cost: 0, metres: origin.dir.street.path.len - origin.s };
    const open = [first],
      best = new Map(),
      candidates = [];
    while (open.length) {
      open.sort((a, b) => b.cost - a.cost);
      const cur = open.pop();
      if (cur.metres > desired + 850) continue;
      for (const dir of exits.get(cur.dir.end) ?? []) {
        const delta = angle(cur.dir.leave, dir.enter);
        if (dir.street === origin.dir.street) continue;
        const gap = junctionGap(cur.dir, dir);
        if (gap > 18) continue;
        const length = dir.street.path.len,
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
      const last = route.streets.at(-1).s, length = node.dir.street.path.len;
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
    for (const dx of [-200, 0, 200])
      for (const dz of [-200, 0, 200])
        for (const street of cells.get(key(target.x + dx, target.z + dz)) ?? []) {
          const p = projectOnPath(street.path, target.x, target.z);
          if (p.dist > 60) continue;
          for (const dir of [street.forward, street.reverse])
            if (dir) goals.set(dir, { at: dir.forward ? p.s : street.path.len - p.s, off: p.dist });
        }
    if (!goals.size) return { error: 'no-street' };
    // The stop lands a few metres in from either end of its block, clear of the junction.
    const stopAt = (dir, at) => Math.min(Math.max(at, 6), dir.street.path.len - 4);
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
    push({ dir: origin.dir, prev: null, cost: origin.dir.street.path.len - origin.s });
    while (heap.length) {
      const cur = pop();
      // (every block costs its full length, so once the cheapest open one costs more than the best way found, stop)
      if (found && cur.cost >= found.cost) break;
      if (cur.cost > (best.get(cur.dir) ?? Infinity)) continue;
      const ends = (alleys.get(cur.dir.end) ?? []).filter((dir) => goals.has(dir)), next = exits.get(cur.dir.end) ?? [];
      for (const dir of ends.length ? [...next, ...ends] : next) {
        const gap = junctionGap(cur.dir, dir);
        if (gap > 18 || banned.has(dir) || avoid?.(dir.street.edge)) continue;
        const length = dir.street.path.len, cost = cur.cost + gap + length + 14 * angle(cur.dir.leave, dir.enter);
        if (cost >= (best.get(dir) ?? Infinity)) continue;
        best.set(dir, cost);
        const node = { dir, prev: cur, cost };
        const goal = goals.get(dir);
        if (goal) {
          const at = stopAt(dir, goal.at), total = cost - length + at;
          if (!found || total < found.cost) found = { node, at, cost: total };
        }
        if (!dir.street.alley) push(node);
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
  return { booking, routeTo, loadingAt };
}
