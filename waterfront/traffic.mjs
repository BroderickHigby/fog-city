import {pedestrianSpeedLimit} from './promenade/crosswalks.mjs';
import {
  streetVehicles, streetVariant,
  vehicleCircles,
  overlapsVehicleHeight,
  vehicleBody,
  receiveVehicleImpulse,
  kickRock,
  stepRock,
  keepClearOf,
  lying,
} from './street-vehicles.mjs';
import { makeCar } from '../src/sim/car.ts';
import { circleBlockedBand, meshGroundHeight } from '../src/sim/world.ts';
import { advanceCab, tourInput, DT } from './journey.mjs';
import { CAR_FREE_EDGES } from './car-free.mjs';
import { drivingRule } from './intersections.mjs';
import { runSteps } from './air-perf/steps.mjs';
import { makeRoute } from './route.mjs';

const spacing = [64, 305, 703.27, 1237.65, 1697.65, 2307.65, 3057.65, 3807.65, 4777.65, 5277.65, 5777.65];
const neutral = { throttle: 0, steer: 0, brake: 0, actions: 0 };
const braking = { throttle: 0, steer: 0, brake: 1, actions: 0 };
/** A car on its roof scrapes to a stop; it goes, for another to come, once the player is this far off, m. */
const scraping = { throttle: 0, steer: 0, brake: 0.55, actions: 0 }, WRECK_LEAVES_M = 170;
// The two directions of a divided road may use separate edges. Walk the legal
// directed exits so cars stay on the same carriageway as they leave a junction.
function alongStreet(available) {
  const byStart = new Map();
  function add(edge, reverse) {
    const from = reverse ? edge.b : edge.a,
      to = reverse ? edge.a : edge.b;
    if (!byStart.has(from)) byStart.set(from, []);
    byStart.get(from).push({ edge, reverse, to });
  }
  for (const edge of available) {
    add(edge, false);
    if (!edge.oneway) add(edge, true);
  }
  return (start, taken) => {
    const parts = [];
    let next = start;
    for (let i = 0; i < 7 && next; i++) {
      const { edge, reverse, to } = next;
      taken.add(edge.id);
      parts.push({
        id: edge.id,
        name: edge.name,
        width: edge.widthM,
        lanes: edge.lanes,
        oneway: edge.oneway,
        points: reverse ? edge.points.slice().reverse() : edge.points,
      });
      next = (byStart.get(to) ?? []).find(
        (h) =>
          h.edge.name === edge.name && !taken.has(h.edge.id) && h.to !== (reverse ? edge.b : edge.a),
      );
    }
    return makeRoute({ edges: parts, districts: [] });
  };
}

function neighborhoodRoutes(roads) {
  const junctions = [
    ['Park Presidio Blvd', 'Geary Blvd'], ['Park Presidio Blvd', 'Fulton St'],
    ['Park Presidio Blvd', 'Clement St'], ['Arguello Blvd','California St'],
    ['Marina Blvd','Scott St'], ['Balboa St','31st Ave'], ['Chestnut St','Divisadero St'],
    ['Castro St','18th St'], ['Mission St','24th St'], ['3rd St','Folsom St'],
  ];
  const names = new Set(junctions.flat());
  const available = roads.edges.filter(e => names.has(e.name) && e.points.length > 1);
  const follow = alongStreet(available);
  const plans = [], locations = [];
  for (const [a,b] of junctions) {
    const aNodes = new Set(available.filter(e => e.name === a).flatMap(e => [e.a,e.b]));
    const intersections = new Set(available.filter(e => e.name === b).flatMap(e => [e.a,e.b]).filter(n => aNodes.has(n)));
    for (const node of intersections) {
      for (const edge of available) {
        if ((edge.name !== a && edge.name !== b) || (edge.a !== node && (edge.oneway || edge.b !== node))) continue;
        const reverse = edge.b === node;
        const path = follow({edge, reverse, to:reverse ? edge.a : edge.b}, new Set());
        if (path.length < 150) continue;
        const s = Math.min(71 + (plans.length * 47) % 120, path.length * .38);
        const place = path.at(s, path.lane(s));
        if (locations.some(p => Math.hypot(p.x-place.x,p.z-place.z)<25)) continue;
        locations.push(place);
        plans.push({path,s,kind:'neighborhood'});
      }
    }
  }
  return plans;
}

function sideRoutes(route, roads) {
  const tourEdges = new Set(route.streets.map((e) => e.id)),
    taken = new Set();
  const available = roads.edges.filter(
    (e) =>
      e.name &&
      !tourEdges.has(e.id) &&
      ['residential', 'collector', 'arterial'].includes(e.kind) &&
      e.points.some(([x, z]) => x > -5800 && x < 450 && z < 450 && z > -1850),
  );
  const follow = alongStreet(available);
  const plans = [];
  for (const distance of spacing) {
    const p = route.at(distance);
    let choice,
      best = Infinity;
    for (const edge of available) {
      if (taken.has(edge.id)) continue;
      for (let i = 1; i < edge.points.length; i++) {
        const [ax, az] = edge.points[i - 1],
          [bx, bz] = edge.points[i],
          dx = bx - ax,
          dz = bz - az,
          l2 = dx * dx + dz * dz;
        if (l2 < 1) continue;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / l2));
        const gap = Math.hypot(ax + t * dx - p.x, az + t * dz - p.z);
        if (gap < 9 || gap > 95) continue;
        // Prefer the other Embarcadero carriageway while it runs alongside us.
        const score = gap + (edge.name === route.street(distance).name ? 0 : 16);
        if (score < best) {
          best = score;
          choice = edge;
        }
      }
    }
    if (!choice) continue;
    const path = follow({edge:choice, reverse:false, to:choice.b}, taken);
    if (path.length < 36) continue;
    plans.push({ path, s: Math.max(8, Math.min(path.length - 28, path.nearest(p.x, p.z).s)) });
  }
  return plans;
}
// The opposing lanes of Bay Street and Mason Street share asphalt with the
// player. Reverse the actual directed guide edges only on
// blocks the street file permits to be driven in both directions.
function waterfrontRoutes(route, roads) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  const byStreet = route.streets.map((seg) => {
    const edge = byId.get(seg.id),
      start = route.at(seg.s),
      a = edge.points[0];
    const forward = Math.hypot(start.x - a[0], start.z - a[1]) < 1;
    return {
      ...seg,
      points: forward ? edge.points : edge.points.slice().reverse(),
      end: forward ? edge.b : edge.a,
    };
  });
  const path = (edges) => makeRoute({ edges, districts: [] });
  const plans = [];
  let block = [];
  function addOncoming() {
    if (!block.length) return;
    const opposing = block
      .slice()
      .reverse()
      .map((e) => ({ ...e, points: e.points.slice().reverse() }));
    const length = path(opposing).length;
    if (length > 350) {
      const visited = new Set(opposing.map((e) => e.id));
      let end = byId.get(opposing.at(-1).id);
      let node = end.a === block[0].end ? end.b : end.a;
      // Continue through the last intersection so a returning car can leave
      // the turn mouth clear. Use legal exits from the same city graph.
      let beyond = 0;
      while (beyond < 320) {
        const last = opposing.at(-1),
          line = last.points,
          points = line.at(-1),
          previous = line.at(-2);
        const bearing = Math.atan2(points[1] - previous[1], points[0] - previous[0]);
        let best = null;
        for (const candidate of roads.edges) {
          if (
            visited.has(candidate.id) ||
            !['residential', 'collector', 'arterial'].includes(candidate.kind)
          )
            continue;
          if (candidate.a !== node && (candidate.oneway || candidate.b !== node)) continue;
          const forward = candidate.a === node,
            ps = forward ? candidate.points : candidate.points.slice().reverse();
          const next = Math.atan2(ps[1][1] - ps[0][1], ps[1][0] - ps[0][0]);
          const turn = Math.abs(Math.atan2(Math.sin(next - bearing), Math.cos(next - bearing)));
          if (turn > 2.05) continue;
          const cost = turn + (candidate.name === last.name ? 0 : 1);
          if (!best || cost < best.cost) best = { candidate, ps, forward, cost };
        }
        if (!best) break;
        const { candidate, ps, forward } = best;
        visited.add(candidate.id);
        node = forward ? candidate.b : candidate.a;
        opposing.push({
          id: candidate.id,
          name: candidate.name,
          width: candidate.widthM,
          oneway: candidate.oneway,
          lanes: candidate.lanes,
          points: ps,
        });
        for (let i = 1; i < ps.length; i++)
          beyond += Math.hypot(ps[i][0] - ps[i - 1][0], ps[i][1] - ps[i - 1][1]);
      }
      const reverse = path(opposing);
      for (let s = 35; s < length - 55; s += 475) plans.push({ path: reverse, s, kind: 'oncoming' });
    }
    block = [];
  }
  for (const edge of byStreet) {
    if (edge.oneway || block[0]?.name !== edge.name) addOncoming();
    if (!edge.oneway) block.push(edge);
  }
  addOncoming();
  // A northbound car shares the departure lane, then exits onto Broadway.
  const exit = roads.edges.find(
    (e) =>
      e.name === 'Broadway' &&
      byStreet.some(
        (b) => b.name === 'The Embarcadero' && (e.a === b.end || (!e.oneway && e.b === b.end)),
      ),
  );
  if (exit) {
    const i = byStreet.findIndex(
      (b) => b.name === 'The Embarcadero' && (exit.a === b.end || (!exit.oneway && exit.b === b.end)),
    );
    const points = exit.a === byStreet[i].end ? exit.points : exit.points.slice().reverse();
    const edges = [
      ...byStreet.slice(0, i + 1),
      {
        id: exit.id,
        name: exit.name,
        width: exit.widthM,
        lanes: exit.lanes,
        oneway: exit.oneway,
        points,
      },
    ];
    plans.push({ path: path(edges), s: 88, kind: 'lead', cruise: 12.2 });
  }
  return plans;
}

// A stopped cab at the curb must find a gap in the travel lane. Use the road
// tangent because the cab can still be pointing toward the sidewalk after boarding.
export function curbMergeBlocked(route, pos, car, lane, stop, vehicles) {
  if (Math.abs(car.speed) > 3 || Math.abs(pos.d - lane) < 2.1) return false;
  if (stop && !stop.kind && stop.s - pos.s < 34) return false;
  const centre = route.at(pos.s, lane);
  const sin = Math.sin(centre.heading), cos = Math.cos(centre.heading);
  return vehicles.some(({ state: other, model }) => {
    const dx = other.x - centre.x, dz = other.z - centre.z;
    const alignment = Math.cos(other.heading - centre.heading);
    if (alignment < 0.7 || Math.abs(dx * cos + dz * sin) > model.totalWidthM / 2 + 1.1) return false;
    const ahead = dx * sin - dz * cos;
    const clearance = 2.36 + model.lengthM / 2 + 1.2;
    return ahead < clearance + 2 && ahead > -clearance - Math.max(0, other.speed * alignment) * 2;
  });
}

// A traffic car gives way to what is right in front of it: this far ahead for its speed, and within its
// own width and a margin each side of its line.
const YIELD_SIDE_M = 2.05;
const yieldReach = (c) => 4.6 + Math.max(0, c.speed) * 1.05;
function inFront(c, x, z) {
  const sin = Math.sin(c.heading),
    cos = Math.cos(c.heading),
    dx = x - c.x,
    dz = z - c.z,
    forward = dx * sin - dz * cos;
  return forward > 0 && forward < yieldReach(c) && Math.abs(dx * cos + dz * sin) < YIELD_SIDE_M;
}
/** From a car's middle to the middle of its nose and of its tail, less a little: the three points that stand for its body. */
const BODY_REACH_M = 2.36 - 0.5;
const bodyPoints = (player) => {
  if (!Number.isFinite(player.heading)) return [player];
  const fx = Math.sin(player.heading) * BODY_REACH_M,
    fz = -Math.cos(player.heading) * BODY_REACH_M;
  return [player, { x: player.x + fx, z: player.z + fz }, { x: player.x - fx, z: player.z - fz }];
};
/**
 * Does the traffic car `c` give way to the player's car? It does when any of the player's body is right in
 * front of it: its middle, its nose or its tail. (By its middle alone a cab already in a junction was not in
 * front of a car turning in beside it until the car's nose was at the cab's side.) A player given as a bare
 * point (no heading) is that point.
 */
export function givesWay(c, player) {
  return bodyPoints(player).some((p) => inFront(c, p.x, p.z));
}

/** How long a traffic car stands facing the standing player's car, which is not in its lane, before it backs off. */
export const STANDOFF_SECONDS = 2;
/** How far it backs off, at most, each time it meets the player's car so. */
export const BACK_OFF_M = 5;
const BACK_OFF_HOLD_S = 12;
/** A player's car headed this nearly the traffic car's way (the cosine) is the head of its queue, not a standoff. */
const QUEUE_ALIGNMENT = 0.7;
/** How long a car standing off with the player's car may not give way to it, and the standoff still go on. */
const FACING_GAP_S = 0.5;
/**
 * Is the player's car clear of the way the traffic car's own `path` (a route, in its lane) runs on ahead of
 * it, with room for the car's body?
 */
export function clearOfPath(c, player, path) {
  const pos = path.nearest(c.x, c.z);
  const points = bodyPoints(player);
  for (let ahead = 0; ahead <= yieldReach(c) + 4; ahead += 1) {
    const s = Math.min(pos.s + ahead, path.length), on = path.at(s, path.lane(s));
    if (points.some((p) => Math.hypot(p.x - on.x, p.z - on.z) < YIELD_SIDE_M + 0.4)) return false;
    if (s >= path.length) break;
  }
  return true;
}
// Is `o` just behind the car at `c` (in the way of its backing off)?
function behind(c, o) {
  const sin = Math.sin(c.heading),
    cos = Math.cos(c.heading),
    dx = o.x - c.x,
    dz = o.z - c.z,
    forward = dx * sin - dz * cos;
  return forward < 0 && forward > -(4.7 + BACK_OFF_M + 1.5) && Math.abs(dx * cos + dz * sin) < 2.4;
}
/**
 * Does the traffic car `v` (at `c`) back off from the player's car this step: 'back' (reverse), 'hold'
 * (stand, backed off) or false? A car that swings wide on a corner can stand facing the player's car in
 * the other lane, giving way to it by its heading, while the player's car (the guided cab) stands short of
 * the car's nose in its lane, and neither would ever move (Scott St and Beach St, 2026-12-04). Where the
 * player's car stands clear of the car's own lane ahead, the car backs straight off a few metres and waits
 * there until the player's car has gone by. So it does where the player's car stands in its way crosswise or
 * head-on (not headed its way, as the head of a queue would be): the two stand nose to nose or nose to side,
 * each in the other's way, and the car is the one that gives. (Marina Blvd at Avila St, a car on Marina Blvd
 * facing the cab turning into Avila St; Prado St at Scott St, a car coming up Scott St across the nose of
 * the cab turning out of Prado St: 9 of 241 start timings of the first Ride Along fare from the Marina start.)
 */
export function backsOff(v, c, player, dt) {
  if (v.backOff) {
    // (until the player's car has gone, or for a while at most: a player that stops there stays)
    if ((v.backOff.t += dt) > BACK_OFF_HOLD_S || Math.hypot(player.x - c.x, player.z - c.z) > 16) { v.backOff = null; v.facing = 0; return false; }
    if (v.backOff.m < BACK_OFF_M && Math.abs(player.speed ?? 0) < 0.3) {
      v.backOff.m += Math.abs(c.speed) * dt + 0.002;
      return 'back';
    }
    return 'hold';
  }
  const still = Math.abs(player.speed ?? 0) < 0.3 && Math.abs(c.speed) < 0.3;
  const across = still && v.path && (clearOfPath(c, player, v.path) || Math.cos(player.heading - c.heading) < QUEUE_ALIGNMENT);
  // (a car inching up on the player's car gives way to it only every other step, at the edge of the room it
  // keeps ahead: the standoff goes on through that, and ends once it has not given way for FACING_GAP_S.
  // Marina Blvd at Avila St, 2026-12-04: the guided cab stood 10 s while a car inched at 0.07 m/s.)
  if (across && givesWay(c, player)) { v.facing = (v.facing ?? 0) + dt; v.facingGap = 0; }
  else if (across && (v.facing ?? 0) > 0 && (v.facingGap = (v.facingGap ?? 0) + dt) < FACING_GAP_S) v.facing += dt;
  else v.facing = 0;
  if (v.facing <= STANDOFF_SECONDS) return false;
  v.backOff = { m: 0, t: 0 };
  return 'back';
}

// The speed from which a car stops in `available` metres: a 0.8 s reaction, then braking at 3.8 m/s²
// down to `lead`, the speed of what is ahead. Solves v*reaction + (v²-lead²)/(2*deceleration) = available.
function stoppingSpeed(available, lead = 0) {
  const a = 3.8,
    t = 0.8;
  return Math.max(0, -a * t + Math.sqrt((a * t) ** 2 + lead ** 2 + 2 * a * Math.max(0, available)));
}
/** Room each side of the guided cab's body that a car standing across its way must leave for the cab to drive by. */
export const ACROSS_CLEARANCE_M = 0.35;
// A car across the guided cab's way (one not going the cab's way, so not a car to follow): a car whose
// body is on the strip the cab is about to drive over, or will be soon. Returns the speed from which the
// cab stops short of it, or Infinity. The strip follows the cab's route (`way`: { route, pos, lane }),
// bends and turns included, and spans the cab's width and a margin each side of the line it steers for,
// from where it is now.
//
// 2026-12-04, the first Ride Along fare from the Marina start: Beach St jogs 19 m along Scott St, and a
// car turning off Beach St onto Scott St stops for its sign at the far end of the jog still part-way
// round, at 64° to Scott St with its tail across the cab's lane. The crossing check below judges a car
// only by where it is driving, so a standing one was nothing to it: about one fare in three the cab
// pulled away from its own sign and drove into the car's tail at 13 m/s.
function bodyAcrossTheWay(car, v, way, reach) {
  const { route, pos, lane } = way;
  const other = v.state;
  const there = route.nearest(other.x, other.z);
  const along0 = there.s - pos.s;
  if (along0 < -12 || along0 > reach + 12) return Infinity;
  // An oncoming car (driving along the road against the cab) counts only where its body is on the cab's
  // own width, over the line: on a narrow street the two pass close. A car standing to give way to the cab
  // (traffic's own rule, givesWay) stays put while the cab drives by, so the cab passes it as close as its
  // own width allows: were it to wait for a car that is waiting for it, neither would move. (A car standing
  // is judged by its body whichever way it faces.)
  const oncoming = other.speed > 1.5 && Math.abs(Math.sin(other.heading - route.at(there.s).heading)) < 0.34;
  const waiting = Math.abs(other.speed) < 0.3 && givesWay(other, car);
  const side = 0.98 + (oncoming ? 0 : waiting ? 0.1 : ACROSS_CLEARANCE_M);
  const from = Math.min(pos.d, lane) - side,
    to = Math.max(pos.d, lane) + side;
  const hl = v.model.lengthM / 2,
    hw = v.model.totalWidthM / 2;
  // Where a body at `p` is on the strip: from `near` to `far` metres along the route from the cab's middle.
  const onStrip = (p) => {
    const sin = Math.sin(p.heading),
      cos = Math.cos(p.heading);
    let near = Infinity,
      far = -Infinity,
      lo = Infinity,
      hi = -Infinity,
      mid = 0,
      counted = 0;
    // (its outline: the corners and the middle of each side, placed on the cab's route)
    for (const [a, b] of [[1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]]) {
      const q = route.nearest(p.x + sin * hl * a + cos * hw * b, p.z - cos * hl * a + sin * hw * b);
      // Past the end of a piece of the route (beyond a corner) the nearest point is the corner, and `d` is the
      // side of that piece's line, however far off the point is: a car standing 60 m down the street the cab
      // turns off came out on the strip at the corner, and the cab held there for it (playthrough hotspot-east,
      // 2026-12-14, 3rd St into Toni Stone Xing). Only a point that is as near the route as its side says, or
      // within the strip's width of it, is placed on it.
      if (q.dist > Math.abs(q.d) + 0.5 && q.dist > to - from) continue;
      counted++;
      lo = Math.min(lo, q.d);
      hi = Math.max(hi, q.d);
      mid += q.s - pos.s;
      if (q.d > from && q.d < to) { near = Math.min(near, q.s - pos.s); far = Math.max(far, q.s - pos.s); }
    }
    mid /= Math.max(1, counted);
    // (a body that spans the whole strip has points on both sides of it and none on it)
    if (near === Infinity && counted && lo < from && hi > to) { near = mid - Math.max(hl, hw); far = mid + Math.max(hl, hw); }
    return { near, far };
  };
  const now = onStrip(other);
  let limit = now.near === Infinity || now.near <= 0 || now.near > reach ? Infinity : stoppingSpeed(now.near - 2.36 - 2.4);
  // A car on the move along its own streets (a traffic car's `path`, from `s`), picking up speed to its
  // cruise: where will its body be over the next few seconds? Where it comes onto the strip ahead before
  // the cab is by, the cab holds short of that place, or comes up to it no sooner than the car has gone.
  // (A car turning out of the side street into the cab's lane, just ahead of the cab or beside it: by its
  // heading it was not crossing the cab's way, and it ran into the cab's side.)
  if (other.speed > 0.3 && v.path && Number.isFinite(v.s) && !oncoming && !givesWay(other, car)) {
    const top = Math.max(other.speed, v.cruise ?? 0),
      cabTop = Math.max(car.speed, 8);
    for (let t = CROSSING_STEP_S; t <= CROSSING_HORIZON_S + 1e-9; t += CROSSING_STEP_S) {
      const ahead = v.s + travelled(other.speed, top, 3, t);
      if (ahead > v.path.length) break;
      const { near, far } = onStrip(v.path.at(ahead, v.path.lane(ahead)));
      if (near === Infinity || far + 2.36 < 0 || near - 2.36 > reach) continue;
      // (already where it will cross: the cab is in its way and drives on out of it)
      if (near - 2.36 < 0) continue;
      // (the cab is by then, with a second in hand)
      if (travelled(Math.max(0, car.speed), cabTop, 2.5, Math.max(0, t - 1)) > far + 2.36 + 1) continue;
      const room = near - 2.36 - 2.4;
      limit = Math.min(limit, Math.max(stoppingSpeed(room), room / (t + 0.5)));
    }
  }
  return limit;
}
/** How far ahead in time the guided cab looks for a car coming into its way, and the step it looks in. */
export const CROSSING_HORIZON_S = 4;
const CROSSING_STEP_S = 0.25;
// How far a car goes in `t` seconds from `speed`, gaining `gain` m/s² up to `top`.
function travelled(speed, top, gain, t) {
  if (speed >= top) return speed * t;
  const rise = (top - speed) / gain;
  return t <= rise ? speed * t + (gain * t * t) / 2 : speed * rise + (gain * rise * rise) / 2 + top * (t - rise);
}

// For similarly directed cars, reserve both bumpers, a stopped gap, reaction
// distance and the distance needed to match the leading car's speed.
// `way` (optional, the guided cab): { route, pos, lane }, its route, its place on it and the lane offset it
// steers for; with it a car across the cab's way, standing or coming, also holds the cab short of it.
export function followingSpeed(car, vehicles, requested = 17, way = null) {
  let limit = requested;
  const sin = Math.sin(car.heading),
    cos = Math.cos(car.heading);
  for (const v of vehicles) {
    const other = v.state,
      alignment = Math.cos(other.heading - car.heading);
    const dx = other.x - car.x,
      dz = other.z - car.z,
      along = dx * sin - dz * cos;
    if (alignment < 0.7) {
      if (way && Math.abs(dx) < 80 && Math.abs(dz) < 80)
        limit = Math.min(limit, bodyAcrossTheWay(car, v, way, Math.max(30, car.speed * 3.4 + 6)));
      // Crossing vehicles are relevant only while their bodies are still on a
      // collision course. A car that has cleared our lane can carry on.
      // And only a car that gets there within CROSSING_HORIZON_S: a cab standing (or slow) is "at" the place
      // where any car still far off down a cross street will cross its line, however long that car takes.
      // (2026-12-04, Scott St at the Beach St jog, a few metres short of the corner: the guided cab stood
      // for cars still 60 to 120 m off along Beach St, one after another, for up to 25 s.)
      const right = dx*cos+dz*sin;
      const lateralRate = Math.sin(other.heading-car.heading)*other.speed;
      if (along<0 || along>Math.max(30,car.speed*3.4+6) || Math.abs(lateralRate)<.75 || right*lateralRate>=0) continue;
      const arrival = -right/lateralRate;
      const leadAlong = Math.cos(other.heading-car.heading)*other.speed;
      const gapAtCrossing = along + leadAlong*arrival;
      const half = v.model.totalWidthM/2 + Math.abs(Math.sin(other.heading-car.heading))*v.model.lengthM/2+2.36;
      if (arrival>0 && arrival<=CROSSING_HORIZON_S && Math.abs(gapAtCrossing-car.speed*arrival)<half+3.5) {
        const clearAfter = arrival+half/Math.abs(lateralRate)+.45;
        limit=Math.min(limit,Math.sqrt(2*3.8*Math.max(0,gapAtCrossing-4))+Math.max(0,leadAlong));
        if (clearAfter<.1) continue;
      }
      continue;
    }
    if (along <= 0 || along > Math.max(64,car.speed*3.4+12) || Math.abs(dx * cos + dz * sin) > 1.9) continue;
    const lead = Math.max(0, other.speed * alignment);
    const available = Math.max(0, along - 2.36 - v.model.lengthM / 2 - 2.4);
    // Solve v*reaction + (v²-lead²)/(2*deceleration) = available.
    const a = 3.8,
      t = 0.8;
    limit = Math.min(
      limit,
      Math.max(0, -a * t + Math.sqrt((a * t) ** 2 + lead ** 2 + 2 * a * available)),
    );
  }
  return limit;
}
// Traffic is drawn within 328 m of the player (traffic-view.js, DRAWN_M) and simulated within ACTIVE_RANGE: past the
// drawn range, so a car that joins its street out of sight (RESPAWN_HIDDEN to SPAWN_REACH away) drives into view.
export const ACTIVE_RANGE = 420;
export const RESPAWN_HIDDEN = 330;
export const SPAWN_REACH = 410;
// A car left out of range this long goes back to its own streets (its start, or a point of its street out of sight).
export const AWAY_SECONDS = 6;
// No car stands in the road with nowhere to go (owner, 2026-12-04: "traffic in the middle of every
// intersection. We need to fix that immediately"). A car is stuck when it has not moved STUCK_PROGRESS_M
// for a while and is not waiting for anything: a red light, a stop line, people crossing, the player's
// own car in front of it, or a queue that is itself waiting or moving. Two cars each giving way to the
// other push on after STUCK_PUSH_SECONDS; a car still standing there after STUCK_LEAVE_SECONDS (wedged after
// a crash, at the end of a dead-end street), or one that has crept about on the spot for STUCK_CREEP_SECONDS,
// leaves the street and joins a street again out of sight: but only while the player cannot see it (inSight). In plain
// view it stands where it is until they look away or have gone by (owner, 2026-12-24: "the cars just disappear").
export const STUCK_PROGRESS_M = 3;
export const STUCK_PUSH_SECONDS = 2;
export const PUSH_SECONDS = 4;
/** A car that pushes on within this distance of the player does not pass through the car it faced, until it has been stuck this long. */
export const PUSH_THROUGH_M = 80, PUSH_THROUGH_SECONDS = 12;
export const STUCK_LEAVE_SECONDS = 8;
export const STUCK_CREEP_SECONDS = 14;
/** A junction's box, for keeping it clear: this far each way from where two streets of a car's way meet, and the room a car needs past it. */
export const BOX_HALF_M = 9;
export const BOX_ROOM_M = 9;
/** A car that comes the other way this far to the side of a car's lane leaves it room. */
const OTHER_LANE_M = 2.2;
/** The longest a car waits at one light or stop line before it counts as stuck. */
export const HELD_SECONDS = 75;
// The streets round the player keep some traffic wherever in the city they are: a car with nothing to do
// (left out of range, or gone from the street) joins a street just past the drawn range that leads toward
// the player, while fewer than AMBIENT_CARS are in range. It then drives through and carries on.
export const AMBIENT_CARS = 12;
// They are for the road ahead (2026-12-24: of the twelve round a driving player most were behind, where nobody looks, and
// the player met two a minute). While the player drives (faster than AHEAD_SPEED, m/s) a car joins ahead of them, and one
// BEHIND_M behind has been met: it no longer counts, so another may join. It drives on like any other for as long as it is
// drawn (a look back, a turn round), and past RESPAWN_HIDDEN, out of everyone's sight, it is free to join ahead itself.
export const BEHIND_M = 150, AHEAD_SPEED = 6;
// Every other car joins the player's own street, OWN_GAP_M apart, where they are sure to meet: it comes toward them. A player
// faster than the traffic (CATCH_SPEED, m/s) also comes up on some that go their way. On a one-way street there are no
// others, and from ONE_WAY_SPEED they are met at the lights and the stop signs.
export const OWN_GAP_M = 70, CATCH_SPEED = 13, ONE_WAY_SPEED = 9;
/** The waterfront tour keeps the traffic it was tuned with: this near its line (m) twelve cars at most, joining all round the player. */
export const TOUR_M = 14;
/** A car no further off than this is seen by its shape alone, whichever way the eye looks: it turns in a moment. */
export const CLOSE_BY_M = 25;
const aheadOf = (player, x, z) => (x - player.x) * Math.sin(player.heading) - (z - player.z) * Math.cos(player.heading);
/** Is (x, z) in front of the player, within 60 degrees of the way they drive? */
const inFrontOf = (player, x, z) => aheadOf(player, x, z) > 0.5 * Math.hypot(x - player.x, z - player.z);
/** Where a car that has left the street is kept: far off the map (not simulated, drawn or met). */
const LIMBO = 4e5;
const DRIVABLE = ['residential', 'collector', 'arterial'];

// Every street a traffic car may carry on along: the directed exits of each node (`into`: those that lead to it).
export function streetExits(roads) {
  const exits = new Map(), into = new Map(), byId = new Map(), far = new Map();
  const add = (edge, reverse, long) => {
    const from = reverse ? edge.b : edge.a, to = reverse ? edge.a : edge.b;
    if (!exits.has(from)) exits.set(from, []);
    if (!into.has(to)) into.set(to, []);
    const points = reverse ? edge.points.slice().reverse() : edge.points;
    const exit = { edge, from, to, points, bearing: Math.atan2(points[1][1] - points[0][1], points[1][0] - points[0][0]) };
    exits.get(from).push(exit);
    into.get(to).push(exit);
    if (long) for (const key of cellsAlong(points)) { if (!far.has(key)) far.set(key, []); far.get(key).push(exit); }
  };
  for (const edge of roads.edges) {
    byId.set(edge.id, edge);
    if (!edge.name || !DRIVABLE.includes(edge.kind) || edge.points.length < 2) continue;
    const [x, z] = edge.points[0], long = edge.points.some((p) => Math.abs(p[0] - x) > FAR_M || Math.abs(p[1] - z) > FAR_M);
    add(edge, false, long);
    if (!edge.oneway) add(edge, true, long);
  }
  // The nodes by 200 m cell: [id, x, z]. (`far`: the 206 streets that go on further than the nodes looked at around a car. In the
  // middle of the Great Highway, half a mile without a corner, the player stood on no street.)
  const nodes = new Map();
  for (const [id, list] of exits) {
    const [x, z] = list[0].points[0], key = Math.floor(x / 200) + ',' + Math.floor(z / 200);
    if (!nodes.has(key)) nodes.set(key, []);
    nodes.get(key).push([id, x, z]);
  }
  return { exits, into, byId, nodes, far };
}
const FAR_M = 370;
/** The 200 m cells that a line passes. */
function cellsAlong(points) {
  const keys = new Set();
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1], [bx, bz] = points[k], i1 = Math.floor(Math.max(ax, bx) / 200), j1 = Math.floor(Math.max(az, bz) / 200);
    for (let i = Math.floor(Math.min(ax, bx) / 200); i <= i1; i++) for (let j = Math.floor(Math.min(az, bz) / 200); j <= j1; j++) keys.add(i + ',' + j);
  }
  return keys;
}
const leadsOn = (exits, exit, dead) => (exits.get(exit.to) ?? []).some((on) => on.edge !== exit.edge && !dead.has(on));
// The exits that lead nowhere: onto a blocked street, or to a node with no way on but back (a cul-de-sac, the
// edge of the map), and every exit that leads only to those.
export function deadExits(exits, blocked) {
  const dead = new Set(), into = new Map(), ask = [];
  // An exit is asked about once, and again only when a way on from its far end has turned out dead.
  const add = (exit) => { dead.add(exit); ask.push(exit); };
  for (const list of exits.values()) for (const exit of list) {
    if (!into.has(exit.to)) into.set(exit.to, []);
    into.get(exit.to).push(exit);
    if (blocked.has(exit.edge.id) || !leadsOn(exits, exit, dead)) add(exit);
  }
  while (ask.length) for (const exit of into.get(ask.pop().from) ?? []) if (!dead.has(exit) && !leadsOn(exits, exit, dead)) add(exit);
  return dead;
}
/**
 * The same after one more street is blocked, added to `dead`: only the streets that lead to it are looked at. (The whole
 * graph once more took 20 to 40 ms: the picture hung for two frames each time a car found its street blocked.)
 */
export function alsoDead({ exits, into }, dead, edge) {
  const nodes = [];
  const add = (exit) => { if (!dead.has(exit)) { dead.add(exit); nodes.push(exit.from); } };
  for (const node of [edge.a, edge.b]) for (const exit of exits.get(node) ?? []) if (exit.edge === edge) add(exit);
  while (nodes.length) for (const exit of into.get(nodes.pop()) ?? []) if (!leadsOn(exits, exit, dead)) add(exit);
}
/**
 * How far (m) the bodies of two cars reach into each other: 0 when they are clear. `slim`: the share of their width that
 * counts, so two cars may squeeze by each other mirror to mirror.
 */
export function bodyOverlap(a, ma, b, mb, slim = 0.96) {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(dx) + Math.abs(dz) > 14) return 0;
  // (the least overlap along the four sides' directions: separating axes)
  let least = Infinity;
  for (const h of [a.heading, a.heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2]) {
    const x = Math.sin(h), z = -Math.cos(h);
    const reach = (c, m) => Math.abs(Math.sin(c.heading) * x - Math.cos(c.heading) * z) * m.lengthM / 2 + Math.abs(Math.cos(c.heading) * x + Math.sin(c.heading) * z) * slim * m.totalWidthM / 2;
    least = Math.min(least, reach(a, ma) + reach(b, mb) - Math.abs(dx * x + dz * z));
    if (least <= 0) return 0;
  }
  return least;
}
const hash = (n) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };

/** `ambientCars`: how many cars to keep round the player (off the tour and out of a race). Each one drawn costs the graphics chip: a phone keeps the default. */
export const createTraffic = (...args) => runSteps(trafficSteps(...args));
/** The same in steps, for a start that rests between them (air-perf/steps.mjs): the routes, the streets' exits, each car. */
export function* trafficSteps(world, route, roads, intersections, { ambientCars = AMBIENT_CARS } = {}) {
  const vehicles = [], plans = [];
  for (const routes of [() => sideRoutes(route, roads), () => waterfrontRoutes(route, roads), () => neighborhoodRoutes(roads)]) { plans.push(...routes()); yield; }
  const streets = streetExits(roads), { exits, byId, nodes, far } = streets;
  yield;
  // Streets a car could not get along (something stands in the road there: learned when a car is stuck with
  // nothing ahead of it), and with them every exit that leads nowhere. No car is sent that way again.
  // The car-free streets count as such from the start (car-free.mjs): cars still cross them where an open street does.
  const blocked = new Set(CAR_FREE_EDGES);
  const dead = deadExits(exits, blocked);
  // (what scene() was told: something goes on in the road there, and the traffic stops short of it)
  const scenes = [];
  const startPose = (path, s, speed) => {
    const p = path.at(s, path.lane(s));
    const state = makeCar(p.x, p.z, p.heading, meshGroundHeight(world, p.x, p.z));
    state.speed = speed;
    return state;
  };
  const rulesFor = (path) => intersections?.forRoute(path) ?? [];
  // The streets closed for now (close()): their edge ids. No car joins there or turns into one.
  let shut = new Set();
  const closedTo = (exit) => dead.has(exit) || shut.has(exit.edge.id);
  const leadsToShut = (path, from = 0) => shut.size > 0 && path.streets.some((street, i) => shut.has(street.id) && (path.streets[i + 1]?.s ?? path.length) > from);
  // A car nearing the end of its streets carries on: straight ahead where the street continues, else by the
  // gentlest legal turn, and back toward its own streets once it has strayed (so each area keeps its cars).
  // Null at a dead end: the car pulls in to the kerb there and, standing, leaves (STUCK_LEAVE_SECONDS).
  const part = (e, pts) => ({ id: e.id, name: e.name, width: e.widthM, lanes: e.lanes, oneway: e.oneway, points: pts });
  // The streets ahead of a car on `edge` (driven along `points`, from node `from` to node `node`): up to six more.
  function streetsAhead(edge, points, from, node, home) {
    const parts = [part(edge, points)], seen = new Set([from, node]), used = new Set([edge.id]);
    let name = edge.name, added = 0;
    for (let hop = 0; hop < 6 && added < 900; hop++) {
      const before = points.at(-2), at = points.at(-1), bearing = Math.atan2(at[1] - before[1], at[0] - before[0]);
      const homeNow = Math.hypot(at[0] - home.x, at[1] - home.z);
      let best = null;
      for (const exit of exits.get(node) ?? []) {
        if (used.has(exit.edge.id) || seen.has(exit.to) || closedTo(exit)) continue;
        const turn = Math.abs(Math.atan2(Math.sin(exit.bearing - bearing), Math.cos(exit.bearing - bearing)));
        if (turn > 2.05) continue;
        const end = exit.points.at(-1), homeThen = Math.hypot(end[0] - home.x, end[1] - home.z);
        const stray = homeNow > 450 ? (homeThen - homeNow) / 60 : 0;
        const cost = turn + (exit.edge.name === name ? 0 : 1) + stray;
        if (!best || cost < best.cost) best = { exit, cost };
      }
      if (!best) break;
      const { exit } = best;
      parts.push(part(exit.edge, exit.points));
      used.add(exit.edge.id); seen.add(exit.to);
      for (let i = 1; i < exit.points.length; i++) added += Math.hypot(exit.points[i][0] - exit.points[i - 1][0], exit.points[i][1] - exit.points[i - 1][1]);
      points = exit.points; node = exit.to; name = exit.edge.name;
    }
    return { route: makeRoute({ edges: parts, districts: [] }), added };
  }
  // The streets ahead of a car from the street it is on now (after a street ahead of it was found blocked).
  function reroute(v) {
    const now = v.path.street(v.s), edge = byId.get(now.id);
    if (!edge) return;
    const along = v.path.at(Math.min(v.path.length, now.s + 1)).heading, a = edge.points[0], b = edge.points[1];
    const forward = Math.cos(Math.atan2(b[0] - a[0], -(b[1] - a[1])) - along) > 0;
    const { route: next, added } = streetsAhead(edge, forward ? edge.points : edge.points.slice().reverse(), forward ? edge.a : edge.b, forward ? edge.b : edge.a, v.home);
    if (added <= 40) return;
    Object.assign(v, { path: next, rules: rulesFor(next), ruleState: {}, deadEnd: false, s: next.nearest(v.state.x, v.state.z).s });
  }
  function avoid(street) {
    if (blocked.has(street)) return;
    blocked.add(street);
    if (byId.has(street)) alsoDead(streets, dead, byId.get(street));
    for (const v of vehicles) {
      if (v.taken || v.gone || v.lent || offMap(v)) continue;
      const here = v.path.street(v.s);
      if (here.id !== street && v.path.streets.some((part) => part.id === street && part.s > here.s)) reroute(v);
    }
  }
  function carryOn(v) {
    const last = v.path.streets.at(-1), edge = byId.get(last.id);
    if (!edge) return null;
    const tail = v.path.at(v.path.length), a = edge.points[0], b = edge.points.at(-1);
    const forward = Math.hypot(tail.x - b[0], tail.z - b[1]) <= Math.hypot(tail.x - a[0], tail.z - a[1]);
    const { route: next, added } = streetsAhead(edge, forward ? edge.points : edge.points.slice().reverse(), forward ? edge.a : edge.b, forward ? edge.b : edge.a, v.home);
    return added > 40 ? next : null;
  }
  const reset = () => runSteps(refill());
  function* refill() {
    vehicles.length = 0;
    for (const [i, { path, s, kind = 'side street', cruise: limit }] of plans.entries()) {
      const cruise = limit ?? 8.5 + (i % 4);
      const state = startPose(path, s, i === 0 ? 5 : cruise);
      vehicles.push({
        id: 'traffic-' + i,
        index: i,
        kind,
        braking: false,
        model: streetVariant(streetVehicles[i % streetVehicles.length], Math.floor(i / streetVehicles.length)),
        path,
        state,
        s,
        start: s,
        // Its own streets: where it starts, and where it joins again after leaving.
        home: { path, s, x: state.x, z: state.z },
        origin: { path, s, x: state.x, z: state.z },
        deadEnd: false,
        away: 0,
        stuck: 0,
        push: 0,
        anchor: { x: state.x, z: state.z },
        wait: null,
        giving: false,
        gone: false,
        cruise,
        hitTime: 0,
        active: false,
        body: null,
        rules: rulesFor(path),
        ruleState: {},
      });
      yield;
    }
  }
  const offMap = (v) => Math.abs(v.state.x) > 5e4 || Math.abs(v.state.z) > 5e4;
  function nearby(player) {
    const circles = [];
    for (const v of vehicles) {
      const c = v.state;
      // A taken car (waterfront/any-car) is the player's: it leaves the traffic for good.
      v.active = !v.taken && !v.gone && Math.hypot(player.x - c.x, player.z - c.z) < ACTIVE_RANGE;
      if (!v.active || Math.hypot(player.x - c.x, player.z - c.z) > 12) continue;
      if (!overlapsVehicleHeight(v, player)) continue;
      v.body = vehicleBody(v);
      if (v.lent?.mass) v.body.mass = v.lent.mass; // (as heavy as its scene says)
      for (const circle of vehicleCircles(v)) circles.push({ ...circle, body: v.body });
    }
    return circles;
  }
  /** The cars over the player's own that it cannot hit now (thrown in the air, on the way down): what the camera may meet, each as { body }. */
  function overhead(player) {
    return vehicles.filter((v) => v.active && v.state.y > (player.y ?? 0) + 0.5 && Math.hypot(player.x - v.state.x, player.z - v.state.z) < 14 && !overlapsVehicleHeight(v, player)).map((v) => ({ body: vehicleBody(v) }));
  }
  const place = (v, path, s, rules = null) => {
    const fresh = startPose(path, s, v.cruise);
    if (path !== v.home.path) v.homeRules = null;
    Object.assign(v, { state: fresh, path, home: { path, s, x: fresh.x, z: fresh.z }, rules: rules ?? (v.homeRules ??= rulesFor(path)), s, ruleState: {}, deadEnd: false, gone: false,
      away: 0, stuck: 0, anchor: { x: fresh.x, z: fresh.z }, wait: null, held: 0, push: 0, giving: false, blocker: null, hitTime: 0, braking: false, active: false, body: null, rock: null, facing: 0, backOff: null });
  };
  const free = (v, x, z, room = 22) => !vehicles.some((o) => o !== v && !o.taken && !o.gone && Math.hypot(o.state.x - x, o.state.z - z) < room);
  const hiddenFrom = (player, x, z) => { const d = Math.hypot(player.x - x, player.z - z); return d > RESPAWN_HIDDEN && d <= SPAWN_REACH; };
  // Does the player drive, with the street to themself? Then cars join ahead of them. And how many are kept (set at every update).
  let driving = false, kept = ambientCars;
  const met = (player, c) => driving && aheadOf(player, c.x, c.z) < -BEHIND_M;
  // Can the player see a car at `c`? `view`: the camera, { x, z, fx, fz } (without one: the player, looking the way they
  // face). Within the drawn range, in a wide view (75 degrees each side) and with no house or hill between.
  function inSight(player, c, view) {
    const x = view?.x ?? player.x, z = view?.z ?? player.z, dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz);
    if (d < CLOSE_BY_M) return true;
    if (d > RESPAWN_HIDDEN || dx * (view?.fx ?? Math.sin(player.heading)) + dz * (view?.fz ?? -Math.cos(player.heading)) < 0.26 * d) return false;
    const eye = meshGroundHeight(world, x, z) + 2.6, roof = meshGroundHeight(world, c.x, c.z) + 1.4;
    for (let s = 3; s < d - 3; s += 2) {
      const k = s / d, px = x + dx * k, pz = z + dz * k, y = eye + (roof - eye) * k;
      if (meshGroundHeight(world, px, pz) > y || circleBlockedBand(world, px, pz, 0.05, y, y + 0.1)) return false;
    }
    return true;
  }
  // A point of the car's first streets just past the drawn range, on the player's upstream side.
  function upstream(v, player) {
    const { path } = v.origin, near = path.nearest(player.x, player.z);
    if (v.origin.bad || near.dist >= SPAWN_REACH || leadsToShut(path)) return null;
    let best = null;
    for (let s = 30; s < Math.min(near.s, path.length - 120); s += 40) {
      const p = path.at(s, path.lane(s));
      if (hiddenFrom(player, p.x, p.z) && (!driving || inFrontOf(player, p.x, p.z)) && free(v, p.x, p.z) && !(best?.s > s)) best = { path, s };
    }
    return best;
  }
  // The way (a directed street) that passes nearest (x, z), within `reach` metres, going about this heading.
  function wayAt(x, z, heading, reach) {
    const fx = Math.sin(heading), fz = -Math.cos(heading), ci = Math.floor(x / 200), cj = Math.floor(z / 200);
    let way = null, least = reach;
    const look = (exit) => {
      const line = exit.points;
      for (let k = 1; k < line.length; k++) {
        const ax = line[k - 1][0], az = line[k - 1][1], dx = line[k][0] - ax, dz = line[k][1] - az, l2 = dx * dx + dz * dz;
        if (l2 < 1 || dx * fx + dz * fz < 0.8 * Math.sqrt(l2)) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), gap = Math.hypot(ax + t * dx - x, az + t * dz - z);
        if (gap < least) { least = gap; way = exit; }
      }
    };
    for (let i = ci - 2; i <= ci + 2; i++) for (let j = cj - 2; j <= cj + 2; j++) for (const [id] of nodes.get(i + ',' + j) ?? []) for (const exit of exits.get(id)) look(exit);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const exit of far.get(i + ',' + j) ?? []) look(exit);
    return way;
  }
  // The player's own street: the one they are on, followed straight on past the drawn range (looked up each half second).
  let own = null;
  function streetOf(player, tick) {
    if (own && tick >= own.tick && tick - own.tick < 30) return own.route;
    own = { tick, route: null };
    let way = wayAt(player.x, player.z, player.heading, 12);
    if (!way) return null;
    const parts = [part(way.edge, way.points)], used = new Set([way.edge.id]);
    while (parts.length < 16 && Math.hypot(way.points.at(-1)[0] - player.x, way.points.at(-1)[1] - player.z) < SPAWN_REACH) {
      const [ax, az] = way.points.at(-2), [bx, bz] = way.points.at(-1), bearing = Math.atan2(bz - az, bx - ax);
      let next = null, least = 0.9;
      for (const exit of exits.get(way.to) ?? []) {
        if (used.has(exit.edge.id)) continue;
        const turn = Math.abs(Math.atan2(Math.sin(exit.bearing - bearing), Math.cos(exit.bearing - bearing))) + (exit.edge.name === way.edge.name ? 0 : 0.3);
        if (turn < least) { least = turn; next = exit; }
      }
      if (!next) break;
      way = next;
      used.add(way.edge.id);
      parts.push(part(way.edge, way.points));
    }
    return own.route = makeRoute({ edges: parts, districts: [] });
  }
  // A place on the player's own street just past the drawn range, for a car that comes toward them (on a divided street:
  // on its other side) or, one in four and wherever nothing may come toward them, for one that they come up on.
  function ownStreet(v, player, tick) {
    const ahead = streetOf(player, tick);
    if (!ahead) return null;
    let s = ahead.nearest(player.x, player.z).s + 300, p = ahead.at(s);
    while (s < ahead.length && Math.hypot(p.x - player.x, p.z - player.z) <= RESPAWN_HIDDEN + 6) p = ahead.at(s += 8);
    if (s >= ahead.length || !hiddenFrom(player, p.x, p.z) || !free(v, p.x, p.z, OWN_GAP_M)) return null;
    const toward = wayAt(p.x, p.z, p.heading + Math.PI, 30);
    const catches = toward ? player.speed > CATCH_SPEED && hash(tick * 64 + v.index) % 4 === 0 : player.speed > ONE_WAY_SPEED;
    const way = (catches && wayAt(p.x, p.z, p.heading, 12)) || toward;
    if (!way || closedTo(way)) return null;
    const { route: path } = streetsAhead(way.edge, way.points, way.from, way.to, player), at = path.nearest(p.x, p.z).s, q = path.at(at, path.lane(at));
    return hiddenFrom(player, q.x, q.z) ? { path, s: at } : null;
  }
  // A street that starts just past the drawn range and leads toward the player (any street of the city).
  function ambient(v, player, tick) {
    let inRange = 0;
    for (const o of vehicles) if (!o.taken && !o.gone && !o.lent && Math.hypot(o.state.x - player.x, o.state.z - player.z) < ACTIVE_RANGE && !met(player, o.state)) inRange++;
    if (inRange >= kept) return null;
    if (driving && v.index % 2) { const at = ownStreet(v, player, tick); if (at) return at; }
    const candidates = [];
    const i0 = Math.floor((player.x - SPAWN_REACH) / 200), i1 = Math.floor((player.x + SPAWN_REACH) / 200), j0 = Math.floor((player.z - SPAWN_REACH) / 200), j1 = Math.floor((player.z + SPAWN_REACH) / 200);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const [id, x, z] of nodes.get(i + ',' + j) ?? []) {
      const d = Math.hypot(player.x - x, player.z - z);
      if (d <= RESPAWN_HIDDEN + 25 || d > SPAWN_REACH) continue;
      for (const exit of exits.get(id)) {
        const end = exit.points.at(-1), length = Math.hypot(end[0] - x, end[1] - z);
        // (long enough to start clear of the junction, and heading in: its far end is nearer the player)
        if (closedTo(exit) || length < 60 || d - Math.hypot(player.x - end[0], player.z - end[1]) < length * 0.6) continue;
        candidates.push(exit);
      }
    }
    if (!candidates.length) return null;
    // (for a driving player: a street in front of them, where there is one)
    const ahead = driving ? candidates.filter(({ points: [[x, z]] }) => inFrontOf(player, x, z)) : [];
    const list = ahead.length ? ahead : candidates;
    const exit = list[hash(tick * 64 + v.index) % list.length];
    const { route: path } = streetsAhead(exit.edge, exit.points, exit.from, exit.to, player);
    const s = 24, p = path.at(s, path.lane(s));
    return hiddenFrom(player, p.x, p.z) && free(v, p.x, p.z) ? { path, s } : null;
  }
  // Onto a street again, never where the player can see it appear. False: nowhere yet.
  function rejoin(v, player, tick) {
    const first = v.origin.path.at(v.origin.s, v.origin.path.lane(v.origin.s));
    const at = upstream(v, player) ?? ambient(v, player, tick)
      ?? (!v.origin.bad && !leadsToShut(v.origin.path) && Math.hypot(player.x - first.x, player.z - first.z) > SPAWN_REACH && free(v, first.x, first.z) ? v.origin : null);
    if (at) place(v, at.path, at.s);
    return Boolean(at);
  }
  function leave(v) {
    v.gone = true; v.active = false; v.blocker = null; v.body = null; v.rock = null; v.wait = null; v.giving = false; v.braking = false; v.away = 0; v.stuck = 0;
    v.state = { ...v.state, x: LIMBO + v.index * 40, z: LIMBO, speed: 0, lateral: 0, yawRate: 0 };
  }
  // Keep the junction clear: a car does not drive into a junction it cannot drive out of. Where a car stands
  // in the junction ahead, or just past it with no room left behind it, the car holds short of the junction.
  function boxHold(v, pos) {
    const joints = (v.path.joints ??= v.path.streets.slice(1).map((street) => street.s));
    const at = joints.find((s) => s - BOX_HALF_M - 1 > pos.s);
    if (at === undefined || at - pos.s > 45) return null;
    const centre = v.path.at(at);
    for (const o of vehicles) {
      if (o === v || !o.active || o.taken || Math.abs(o.state.speed) >= 1) continue;
      if (Math.hypot(o.state.x - centre.x, o.state.z - centre.z) > BOX_HALF_M + BOX_ROOM_M + 2) continue;
      const there = v.path.nearest(o.state.x, o.state.z);
      // (a car on the other side of the street that waits to come across is not in its way: each held for the other, up to
      // 75 s, wherever two met at a junction, with everyone behind them. 17th St and Noe St, 2026-12-24)
      if (Math.cos(o.state.heading - v.path.at(there.s).heading) < -0.7 && Math.abs(there.d - v.path.lane(there.s)) > OTHER_LANE_M) continue;
      if (there.dist < 3.2 && there.s > at - BOX_HALF_M && there.s < at + BOX_HALF_M + BOX_ROOM_M) {
        const s = at - BOX_HALF_M - 3;
        return { ...v.path.at(s, v.path.lane(s)), kind: 'box' };
      }
    }
    return null;
  }
  // Is the car held up by a queue with a reason to stand? Follow the cars it gives way to: the queue's head is
  // moving, waiting for something (a light, people, the player) or standing on its own (it leaves by itself).
  // A ring of cars each giving way to the next has no head: a deadlock, whatever else its cars wait for. (A car
  // close to its stop line has the sign for a reason, but a car in front of it holds it: that one is asked.)
  function queued(v) {
    const seen = new Set([v]);
    for (let o = v.blocker; o; o = o.blocker) {
      if (seen.has(o) || seen.size > 12) return false;
      seen.add(o);
      if (Math.abs(o.state.speed) >= 0.3 || (o.wait && o.wait !== 'queue' && !o.blocker)) return true;
    }
    return true;
  }
  // In a ring of cars each giving way to the next (as of the last tick), one goes first: the first of them by number.
  function leadsRing(v) {
    let o = v.blocker;
    for (let hops = 0; o && o !== v && hops < 12; hops++) {
      if (o.index < v.index) return false;
      o = o.blocker;
    }
    return o === v;
  }
  // The blows struck cars dealt other traffic last tick: a car thrown into another shoves it too.
  let passedOn = [];
  /** The other cars near a struck one, as bodies it can run into. */
  function inItsWay(v) {
    const out = [];
    for (const o of vehicles) {
      if (o === v || !o.active || o.taken || o.gone || Math.hypot(o.state.x - v.state.x, o.state.z - v.state.z) > 9) continue;
      const body = o.body = vehicleBody(o);
      for (const circle of vehicleCircles(o)) out.push({ ...circle, body });
    }
    return out;
  }
  // `others`: more cars it gives way to as to the player (a race's cars: race/race-traffic.mjs).
  // `people(point)`: the people near a point (circles with `person`); a car coasting from a hit stops short of them.
  // `view`: where the camera is and which way it looks ({ x, z, fx, fz }): no car leaves the street before its eyes.
  function update(blows, player, tick = 0, pedestrians = [], others = [], people = () => [], view = null) {
    const contacts = passedOn.length ? blows.concat(passedOn) : blows;
    passedOn = [];
    // (a race, which gives its cars as `others` or has put cars off the map, and the waterfront tour keep the traffic they
    // were tuned with: twelve cars at most, all round the player)
    lastSeen = { player, view };
    const tuned = others.length > 0 || vehicles.some((v) => !v.taken && !v.gone && offMap(v)) || route.nearest(player.x, player.z).dist <= TOUR_M;
    kept = tuned ? Math.min(ambientCars, AMBIENT_CARS) : ambientCars;
    driving = !tuned && player.speed > AHEAD_SPEED;
    for (const v of vehicles) {
      if (v.taken) continue;
      if (v.gone) {
        // (a few cars look for a place each tick: the search reads the streets round the player)
        if ((tick + v.index * 7) % 30 === 0) rejoin(v, player, tick);
        continue;
      }
      // (a car another part of the game has put off the map, a race's closed course: left alone)
      if (offMap(v)) continue;
      // A car that its scene drives itself (lend's `drive`), in sight and out of it: here is only what a hit does to its springs.
      if (v.lent?.drive) {
        v.away = 0; v.stuck = 0; v.blocker = null; v.giving = false; v.wait = null;
        v.rock = stepRock(v.rock, DT);
        v.lent.drive(v, v.body ? contacts.find((h) => h.key === v.id) ?? null : null, player, tick);
        continue;
      }
      // Met, left behind and out of sight: it joins a street ahead of the player as soon as there is room.
      if (!v.lent && met(player, v.state) && (tick + v.index * 7) % 30 === 0 && Math.hypot(v.state.x - player.x, v.state.z - player.z) > RESPAWN_HIDDEN) {
        const at = upstream(v, player) ?? ambient(v, player, tick);
        if (at) { place(v, at.path, at.s); continue; }
      }
      if (!v.active) {
        if (v.lent) continue; // (it waits where it is: the scene that has it sees that, and gives it back)
        // Out of range: after a while it joins the streets round the player, or goes back to its own.
        if ((v.away += DT) >= AWAY_SECONDS && (tick + v.index * 7) % 30 === 0) {
          const home = v.path === v.origin.path && Math.hypot(v.state.x - v.origin.x, v.state.z - v.origin.z) < 30;
          const at = upstream(v, player) ?? ambient(v, player, tick);
          if (at) place(v, at.path, at.s);
          else if (!home && !rejoin(v, player, tick)) leave(v);
        }
        continue;
      }
      v.away = 0;
      let c = v.state;
      const hit = contacts.find((h) => h.key === v.id);
      if (hit && v.body) {
        c = receiveVehicleImpulse(v, hit);
        v.rock = kickRock(v.rock, v.state, c, v.model.dimensions);
        v.hitTime = 2.2;
      }
      v.rock = stepRock(v.rock, DT);
      if (lying(v.rock)) {
        v.braking = false; v.wait = 'wreck'; v.giving = false; v.blocker = null; v.stuck = 0; v.hitTime = 2.2; v.sinceHit = 0;
        if (Math.hypot(c.x - player.x, c.z - player.z) > WRECK_LEAVES_M) leave(v);
        else v.state = Math.abs(c.speed) + Math.abs(c.lateral) + Math.abs(c.yawRate) < .02 ? c : advanceCab(world, c, scraping, [...keepClearOf(people(c)), ...inItsWay(v)], passedOn, 1, v.model.dimensions);
        continue;
      }
      let pos = v.path.nearest(c.x, c.z);
      if (!v.deadEnd && pos.s > v.path.length - 110 && pos.dist < 12) {
        const next = carryOn(v);
        if (next) {
          v.path = next; v.rules = v.lent ? [] : rulesFor(next); v.ruleState = {};
          pos = next.nearest(c.x, c.z);
        } else v.deadEnd = true;
      }
      v.s = pos.s;
      v.hitTime = Math.max(0, v.hitTime - DT);
      v.sinceHit = v.hitTime ? 0 : (v.sinceHit ?? 60) + DT;
      const stop = drivingRule(v.rules, v.ruleState, intersections?.controls, pos.s, c.speed, tick);
      const end = v.path.length - 17;
      const layby =
        pos.s > end - 75
          ? v.path.at(end, Math.max(1, v.path.street(end).width / 2 - v.model.totalWidthM / 2 - 0.45))
          : null;
      const hold = boxHold(v, pos);
      const first = stop && (!layby || stop.s < layby.s) ? stop : layby;
      const target = hold && (!first || hold.s < first.s) ? hold : first;
      const cruise=pedestrianSpeedLimit(c,scenes.length && !v.lent ? pedestrians.concat(scenes) : pedestrians,v.cruise,v.model.lengthM/2);
      // Finish moving across the lane before reaching the parking point.
      // Steering directly at the curb until stopped leaves a rear corner in traffic.
      let lane = v.path.lane(pos.s);
      if (layby && target === layby) {
        const curbLane = v.path.nearest(layby.x, layby.z).d;
        const fraction = Math.max(0, Math.min(1, (65 - (end - pos.s)) / 38));
        lane += (curbLane - lane) * fraction;
      }
      // (A car that was hit rolls on. But somebody crosses right before it: its driver has a foot on the brake already, and keeps it there.)
      let inputs = v.hitTime ? (cruise < v.cruise && c.speed > cruise ? braking : neutral) : tourInput(v.path, c, pos, target, cruise, lane);
      const yieldTo = (other) => inFront(c, other.x, other.z);
      // What the car is waiting for, if anything (a car with no reason to stand is stuck).
      let wait = cruise < 0.5 ? 'people' : target?.kind && target.s - pos.s < 12 ? target.kind : null;
      // (a car that never gets its turn at a line, stopped short of it or facing a light that never changes, is stuck too)
      v.held = wait === 'signal' || wait === 'stop' || wait === 'box' ? (v.held ?? 0) + DT : 0;
      if (v.held > HELD_SECONDS) wait = null;
      v.giving = false;
      const ringFirst = v.stuck > 1 && leadsRing(v);
      v.blocker = null;
      if (!v.hitTime) {
        // (once it pushes on it keeps on for a few seconds: far enough to be clear of the car it faced)
        if (v.stuck > STUCK_PUSH_SECONDS + (v.index % 4) * 0.4 || ringFirst) v.push = PUSH_SECONDS;
        const pushing = v.push > 0;
        v.push = Math.max(0, v.push - DT);
        let backing = backsOff(v, c, player, DT);
        // (not into a car close behind it, a race's car among them: it stands instead)
        if (backing === 'back' && (vehicles.some((o) => o !== v && o.active && !o.taken && behind(c, o.state)) || others.some((o) => behind(c, o)))) backing = 'hold';
        const ahead = backing || givesWay(c, player) || others.some(yieldTo) ? 'player'
          : pushing ? null : vehicles.find((other) => other !== v && other.active && !other.taken && yieldTo(other.state));
        if (backing === 'back') {
          inputs = { throttle: c.speed > -1.2 ? -0.35 : 0, brake: c.speed > 0.3 ? 0.95 : 0, steer: 0, actions: 0 };
          wait = 'player';
        } else if (ahead) {
          inputs = { ...inputs, throttle: 0, brake: 0.95 };
          if (ahead === 'player') wait = 'player';
          else {
            v.giving = true;
            // Behind a car that is moving, waiting for something itself, or stuck on its own (it will leave):
            // a queue. Behind a car that is in turn giving way to a car with no such reason: a deadlock.
            v.blocker = ahead;
            if (queued(v)) wait ??= 'queue';
            else if (wait !== 'people') wait = null;
          }
        } else if (pushing) inputs = { ...inputs, throttle: Math.min(inputs.throttle, 0.35) };
      }
      v.braking = inputs.brake > 0.12;
      v.state = advanceCab(world, c, inputs, v.hitTime ? [...keepClearOf(people(c)), ...inItsWay(v)] : [], v.hitTime ? passedOn : [], 1, v.model.dimensions);
      // It never drives into another car's body: in a bend the car ahead of it in the queue is not in front of its nose
      // (owner's picture, Great Hwy, 2026-12-24: two cars inside each other). One that pushes on out of a deadlock may, but
      // close to the player only as the last way out.
      if (!v.hitTime && !(v.push > 0 && (v.stuck > PUSH_THROUGH_SECONDS || Math.hypot(c.x - player.x, c.z - player.z) > PUSH_THROUGH_M))) {
        // (one that jumps over the other is not held in the air above it)
        const o = vehicles.find((other) => other !== v && other.active && !other.taken
          && !(v.state.grounded === false && v.state.y > other.state.y + (other.model.heightM ?? 1.6) - 0.2)
          && bodyOverlap(v.state, v.model, other.state, other.model) > bodyOverlap(c, v.model, other.state, other.model) + 1e-6);
        if (o) {
          v.state = { ...c, y: v.state.y, vy: v.state.vy, grounded: v.state.grounded, speed: 0, lateral: 0, yawRate: 0 }; // (it still falls)
          v.giving = v.braking = true;
          v.blocker = o;
          if (queued(v)) wait ??= 'queue';
        }
      }
      v.wait = wait;
      if (wait || Math.hypot(v.state.x - v.anchor.x, v.state.z - v.anchor.z) > STUCK_PROGRESS_M) {
        v.stuck = 0;
        v.anchor = { x: v.state.x, z: v.state.z };
      } else if ((v.stuck += DT) >= (Math.abs(v.state.speed) < 0.3 ? STUCK_LEAVE_SECONDS : STUCK_CREEP_SECONDS)
        && !v.lent && (tick + v.index * 7) % 15 === 0 && !inSight(player, v.state, view)) {
        // (nothing ahead of it and not knocked there: the street itself is blocked, or ends)
        if (!v.blocker && v.sinceHit > 30) avoid(v.path.street(pos.s).id);
        if (v.path === v.origin.path) v.origin.bad = true;
        if (!rejoin(v, player, tick)) leave(v);
      }
    }
  }
  /**
   * Lend a car of the traffic to a scene in the street (street-events/): it drives `path` (a route) from metre `s` on at
   * `cruise` m/s, with no signs or lights of its own, `lane(s)` metres to the right of the line where the scene says so,
   * and nobody sends it elsewhere or takes it off the street until giveBack(). It is drawn, struck, heard and gives way
   * like every other car. Only a car that the player cannot see is taken (`wants(v)`: one that will do). Null: there is none.
   * The scene reads v.state, and v.stuck (s) when it cannot get on; a restart makes new records (`vehicles.includes(v)`), a
   * race may put it off the map, and the player may take its wheel (v.taken): then the scene is over.
   *
   * With `pose` { x, z, heading } and `drive` it stands there, and the scene moves it by itself, each tick: drive(v, hit, player,
   * tick) writes v.state (`hit`: the contact with the player's car in this tick, or null). `mass` (kg): as heavy as this for the player's
   * car, not as its model is; the scene may change v.lent.mass as it goes. (missions/chase: cars that hunt you.)
   */
  function lend(player, { path, s, speed = 0, cruise = 10, lane = null, wants = () => true, pose = null, drive = null, mass = 0 }) {
    const away = (v) => v.gone || (!offMap(v) && Math.hypot(v.state.x - player.x, v.state.z - player.z) > RESPAWN_HIDDEN);
    const v = vehicles.find((o) => !o.taken && !o.lent && wants(o) && away(o));
    if (!v) return null;
    if (drive) {
      v.lent = { cruise: v.cruise, path: null, drive, mass };
      Object.assign(v, { gone: false, rules: [], ruleState: {}, deadEnd: false, away: 0, stuck: 0, wait: null, giving: false, blocker: null, hitTime: 0, braking: false, active: false, body: null, rock: null,
        state: { ...makeCar(pose.x, pose.z, pose.heading, pose.y ?? meshGroundHeight(world, pose.x, pose.z)), speed } });
      return v;
    }
    v.lent = { cruise: v.cruise, path };
    v.cruise = cruise;
    place(v, path, s, []);
    if (lane) v.path = { ...path, lane };
    v.state.speed = speed;
    return v;
  }
  /** The lent car is everyday traffic again: it drives on along the street it is on, by the rules of the road. One that its scene
   * drove finds its street again, or with `gone` (nobody sees it) leaves this one and joins another later, as cars do. */
  function giveBack(v, gone = false) {
    if (!v?.lent) return;
    if (v.lent.drive) {
      const c = v.state, way = gone || v.taken ? null : wayAt(c.x, c.z, c.heading, 14);
      v.cruise = v.lent.cruise; v.lent = null; v.homeRules = null;
      if (v.taken) return;
      if (!way) { leave(v); return; }
      const { route: path } = streetsAhead(way.edge, way.points, way.from, way.to, c);
      Object.assign(v, { path, s: path.nearest(c.x, c.z).s, home: { path, s: 0, x: c.x, z: c.z }, rules: rulesFor(path), ruleState: {}, deadEnd: false, stuck: 0, anchor: { x: c.x, z: c.z } });
      return;
    }
    if (v.path.path === v.lent.path.path) v.path = v.lent.path;
    v.cruise = v.lent.cruise;
    v.lent = null;
    Object.assign(v, { rules: rulesFor(v.path), ruleState: {}, deadEnd: false, stuck: 0, anchor: { x: v.state.x, z: v.state.z } });
  }
  /** Something goes on in the road at these points ([{ x, z }], none: it is over): the traffic stops short of them, as for people. */
  function scene(points) { scenes.splice(0, scenes.length, ...points.map(({ x, z }) => ({ x, z, heading: 0, pace: 0 }))); }
  // For the parts of the game that take a car off the street or put it back (a race's closed course).
  let lastSeen = null;
  /** Could the player see a car at `c` ({ x, z }), as of the last update? */
  const seenAt = (c) => Boolean(lastSeen) && inSight(lastSeen.player, c, lastSeen.view);
  /**
   * Close every street that `on(x, z)` says a point of is on (a race's closed course) and those that end at one: the cars on
   * their way there leave at once, and until open() no other car comes. Call it while nobody looks: the player is on the
   * way to the grid.
   */
  function close(on) {
    shut = new Set(roads.edges.filter((edge) => edge.points.some(([x, z]) => on(x, z))).map((edge) => edge.id));
    for (const v of vehicles) if (!v.taken && !v.gone && !v.lent && !offMap(v) && leadsToShut(v.path, v.s)) leave(v);
  }
  function open() { shut = new Set(); }
  /** Put cars back where they were ([car, state] pairs); one the player would see appear joins a street out of sight instead. */
  function putBack(pairs) {
    for (const [v, c] of pairs) if (!v.taken) { if (seenAt(c)) leave(v); else v.state = c; }
  }
  yield* refill();
  return { vehicles, reset, nearby, overhead, update, lend, giveBack, scene, streets, wayAt, seenAt, putBack, close, open };
}
