import {pedestrianSpeedLimit} from './promenade/crosswalks.mjs';
import {
  streetVehicles,
  vehicleCircles,
  overlapsVehicleHeight,
  vehicleBody,
  receiveVehicleImpulse,
  kickRock,
  stepRock,
  keepClearOf,
} from './street-vehicles.mjs';
import { makeCar } from '../src/sim/car.ts';
import { meshGroundHeight } from '../src/sim/world.ts';
import { advanceCab, tourInput, DT } from './journey.mjs';
import { drivingRule } from './intersections.mjs';
import { makeRoute } from './route.mjs';

const spacing = [64, 305, 703.27, 1237.65, 1697.65, 2307.65, 3057.65, 3807.65, 4777.65, 5277.65, 5777.65];
const neutral = { throttle: 0, steer: 0, brake: 0, actions: 0 };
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

// For similarly directed cars, reserve both bumpers, a stopped gap, reaction
// distance and the distance needed to match the leading car's speed.
export function followingSpeed(car, vehicles, requested = 17) {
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
      // Crossing vehicles are relevant only while their bodies are still on a
      // collision course. A car that has cleared our lane can carry on.
      const right = dx*cos+dz*sin;
      const lateralRate = Math.sin(other.heading-car.heading)*other.speed;
      if (along<0 || along>Math.max(30,car.speed*3.4+6) || Math.abs(lateralRate)<.75 || right*lateralRate>=0) continue;
      const arrival = -right/lateralRate;
      const leadAlong = Math.cos(other.heading-car.heading)*other.speed;
      const gapAtCrossing = along + leadAlong*arrival;
      const half = v.model.totalWidthM/2 + Math.abs(Math.sin(other.heading-car.heading))*v.model.lengthM/2+2.36;
      if (arrival>0 && Math.abs(gapAtCrossing-car.speed*arrival)<half+3.5) {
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
// Traffic is drawn within 310 m of the player (traffic-view.js) and simulated within ACTIVE_RANGE: past the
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
// leaves the street and joins a street again out of sight.
export const STUCK_PROGRESS_M = 3;
export const STUCK_PUSH_SECONDS = 2;
export const PUSH_SECONDS = 4;
export const STUCK_LEAVE_SECONDS = 8;
export const STUCK_CREEP_SECONDS = 14;
/** A junction's box, for keeping it clear: this far each way from where two streets of a car's way meet, and the room a car needs past it. */
export const BOX_HALF_M = 9;
export const BOX_ROOM_M = 9;
/** The longest a car waits at one light or stop line before it counts as stuck. */
export const HELD_SECONDS = 75;
// The streets round the player keep some traffic wherever in the city they are: a car with nothing to do
// (left out of range, or gone from the street) joins a street just past the drawn range that leads toward
// the player, while fewer than AMBIENT_CARS are in range. It then drives through and carries on.
export const AMBIENT_CARS = 12;
/** Where a car that has left the street is kept: far off the map (not simulated, drawn or met). */
const LIMBO = 4e5;
const DRIVABLE = ['residential', 'collector', 'arterial'];

// Every street a traffic car may carry on along: the directed exits of each node.
function streetExits(roads) {
  const exits = new Map(), byId = new Map();
  const add = (edge, reverse) => {
    const from = reverse ? edge.b : edge.a;
    if (!exits.has(from)) exits.set(from, []);
    const points = reverse ? edge.points.slice().reverse() : edge.points;
    exits.get(from).push({ edge, to: reverse ? edge.a : edge.b, points, bearing: Math.atan2(points[1][1] - points[0][1], points[1][0] - points[0][0]) });
  };
  for (const edge of roads.edges) {
    byId.set(edge.id, edge);
    if (!edge.name || !DRIVABLE.includes(edge.kind) || edge.points.length < 2) continue;
    add(edge, false);
    if (!edge.oneway) add(edge, true);
  }
  // The nodes by 200 m cell: [id, x, z].
  const nodes = new Map();
  for (const [id, list] of exits) {
    const [x, z] = list[0].points[0], key = Math.floor(x / 200) + ',' + Math.floor(z / 200);
    if (!nodes.has(key)) nodes.set(key, []);
    nodes.get(key).push([id, x, z]);
  }
  return { exits, byId, nodes };
}
// The exits that lead nowhere: onto a blocked street, or to a node with no way on but back (a cul-de-sac, the
// edge of the map), and every exit that leads only to those.
function deadExits(exits, blocked) {
  const dead = new Set();
  for (let changed = true; changed; ) {
    changed = false;
    for (const list of exits.values()) for (const exit of list) {
      if (dead.has(exit)) continue;
      if (!blocked.has(exit.edge.id) && (exits.get(exit.to) ?? []).some((on) => on.edge !== exit.edge && !dead.has(on))) continue;
      dead.add(exit);
      changed = true;
    }
  }
  return dead;
}
const hash = (n) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };

export function createTraffic(world, route, roads, intersections) {
  const vehicles = [],
    plans = [...sideRoutes(route, roads), ...waterfrontRoutes(route, roads), ...neighborhoodRoutes(roads)];
  const { exits, byId, nodes } = streetExits(roads);
  // Streets a car could not get along (something stands in the road there: learned when a car is stuck with
  // nothing ahead of it), and with them every exit that leads nowhere. No car is sent that way again.
  const blocked = new Set();
  let dead = deadExits(exits, blocked);
  const startPose = (path, s, speed) => {
    const p = path.at(s, path.lane(s));
    const state = makeCar(p.x, p.z, p.heading, meshGroundHeight(world, p.x, p.z));
    state.speed = speed;
    return state;
  };
  const rulesFor = (path) => intersections?.forRoute(path) ?? [];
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
        if (used.has(exit.edge.id) || seen.has(exit.to) || dead.has(exit)) continue;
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
    dead = deadExits(exits, blocked);
    for (const v of vehicles) {
      if (v.taken || v.gone || offMap(v)) continue;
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
  function reset() {
    vehicles.length = 0;
    plans.forEach(({ path, s, kind = 'side street', cruise: limit }, i) => {
      const cruise = limit ?? 8.5 + (i % 4);
      const state = startPose(path, s, i === 0 ? 5 : cruise);
      vehicles.push({
        id: 'traffic-' + i,
        index: i,
        kind,
        braking: false,
        model: streetVehicles[i % streetVehicles.length],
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
    });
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
      for (const circle of vehicleCircles(v)) circles.push({ ...circle, body: v.body });
    }
    return circles;
  }
  const place = (v, path, s) => {
    const fresh = startPose(path, s, v.cruise);
    if (path !== v.home.path) v.homeRules = null;
    Object.assign(v, { state: fresh, path, home: { path, s, x: fresh.x, z: fresh.z }, rules: v.homeRules ??= rulesFor(path), s, ruleState: {}, deadEnd: false, gone: false,
      away: 0, stuck: 0, anchor: { x: fresh.x, z: fresh.z }, wait: null, held: 0, push: 0, giving: false, blocker: null, hitTime: 0, braking: false, active: false, body: null, rock: null });
  };
  const free = (v, x, z) => !vehicles.some((o) => o !== v && !o.taken && !o.gone && Math.hypot(o.state.x - x, o.state.z - z) < 22);
  const hiddenFrom = (player, x, z) => { const d = Math.hypot(player.x - x, player.z - z); return d > RESPAWN_HIDDEN && d <= SPAWN_REACH; };
  // A point of the car's first streets just past the drawn range, on the player's upstream side.
  function upstream(v, player) {
    const { path } = v.origin, near = path.nearest(player.x, player.z);
    if (v.origin.bad || near.dist >= SPAWN_REACH) return null;
    let best = null;
    for (let s = 30; s < Math.min(near.s, path.length - 120); s += 40) {
      const p = path.at(s, path.lane(s));
      if (hiddenFrom(player, p.x, p.z) && free(v, p.x, p.z) && !(best?.s > s)) best = { path, s };
    }
    return best;
  }
  // A street that starts just past the drawn range and leads toward the player (any street of the city).
  function ambient(v, player, tick) {
    let inRange = 0;
    for (const o of vehicles) if (!o.taken && !o.gone && Math.hypot(o.state.x - player.x, o.state.z - player.z) < ACTIVE_RANGE) inRange++;
    if (inRange >= AMBIENT_CARS) return null;
    const candidates = [];
    const i0 = Math.floor((player.x - SPAWN_REACH) / 200), i1 = Math.floor((player.x + SPAWN_REACH) / 200), j0 = Math.floor((player.z - SPAWN_REACH) / 200), j1 = Math.floor((player.z + SPAWN_REACH) / 200);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const [id, x, z] of nodes.get(i + ',' + j) ?? []) {
      const d = Math.hypot(player.x - x, player.z - z);
      if (d <= RESPAWN_HIDDEN + 25 || d > SPAWN_REACH) continue;
      for (const exit of exits.get(id)) {
        const end = exit.points.at(-1), length = Math.hypot(end[0] - x, end[1] - z);
        // (long enough to start clear of the junction, and heading in: its far end is nearer the player)
        if (dead.has(exit) || length < 60 || d - Math.hypot(player.x - end[0], player.z - end[1]) < length * 0.6) continue;
        candidates.push({ exit, from: id });
      }
    }
    if (!candidates.length) return null;
    const { exit, from } = candidates[hash(tick * 64 + v.index) % candidates.length];
    const { route: path } = streetsAhead(exit.edge, exit.points, from, exit.to, player);
    const s = 24, p = path.at(s, path.lane(s));
    return hiddenFrom(player, p.x, p.z) && free(v, p.x, p.z) ? { path, s } : null;
  }
  // Onto a street again, never where the player can see it appear. False: nowhere yet.
  function rejoin(v, player, tick) {
    const first = v.origin.path.at(v.origin.s, v.origin.path.lane(v.origin.s));
    const at = upstream(v, player) ?? ambient(v, player, tick)
      ?? (!v.origin.bad && Math.hypot(player.x - first.x, player.z - first.z) > SPAWN_REACH && free(v, first.x, first.z) ? v.origin : null);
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
      if (there.dist < 3.2 && there.s > at - BOX_HALF_M && there.s < at + BOX_HALF_M + BOX_ROOM_M) {
        const s = at - BOX_HALF_M - 3;
        return { ...v.path.at(s, v.path.lane(s)), kind: 'box' };
      }
    }
    return null;
  }
  // Is the car held up by a queue with a reason to stand? Follow the cars it gives way to: the queue's head is
  // moving, waiting for something (a light, people, the player) or standing on its own (it leaves by itself).
  // A ring of cars each giving way to the next has no head: a deadlock.
  function queued(v) {
    const seen = new Set([v]);
    for (let o = v.blocker; o; o = o.blocker) {
      if (seen.has(o) || seen.size > 12) return false;
      seen.add(o);
      if (Math.abs(o.state.speed) >= 0.3 || (o.wait && o.wait !== 'queue')) return true;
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
  // `others`: more cars it gives way to as to the player (a race's cars: race/race-traffic.mjs).
  // `people(point)`: the people near a point (circles with `person`); a car coasting from a hit stops short of them.
  function update(contacts, player, tick = 0, pedestrians = [], others = [], people = () => []) {
    for (const v of vehicles) {
      if (v.taken) continue;
      if (v.gone) {
        // (a few cars look for a place each tick: the search reads the streets round the player)
        if ((tick + v.index * 7) % 30 === 0) rejoin(v, player, tick);
        continue;
      }
      // (a car another part of the game has put off the map, a race's closed course: left alone)
      if (offMap(v)) continue;
      if (!v.active) {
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
        v.rock = kickRock(v.rock, v.state, c);
        v.hitTime = 2.2;
      }
      v.rock = stepRock(v.rock, DT);
      let pos = v.path.nearest(c.x, c.z);
      if (!v.deadEnd && pos.s > v.path.length - 110 && pos.dist < 12) {
        const next = carryOn(v);
        if (next) {
          v.path = next; v.rules = rulesFor(next); v.ruleState = {};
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
      const cruise=pedestrianSpeedLimit(c,pedestrians,v.cruise,v.model.lengthM/2);
      // Finish moving across the lane before reaching the parking point.
      // Steering directly at the curb until stopped leaves a rear corner in traffic.
      let lane = v.path.lane(pos.s);
      if (layby && target === layby) {
        const curbLane = v.path.nearest(layby.x, layby.z).d;
        const fraction = Math.max(0, Math.min(1, (65 - (end - pos.s)) / 38));
        lane += (curbLane - lane) * fraction;
      }
      let inputs = v.hitTime ? neutral : tourInput(v.path, c, pos, target, cruise, lane);
      const sx = Math.sin(c.heading),
        co = Math.cos(c.heading);
      const yieldTo = (other) => {
        const dx = other.x - c.x,
          dz = other.z - c.z,
          forward = dx * sx - dz * co,
          across = dx * co + dz * sx;
        return forward > 0 && forward < 4.6 + Math.max(0, c.speed) * 1.05 && Math.abs(across) < 2.05;
      };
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
        const ahead = yieldTo(player) || others.some(yieldTo) ? 'player'
          : pushing ? null : vehicles.find((other) => other !== v && other.active && !other.taken && yieldTo(other.state));
        if (ahead) {
          inputs = { ...inputs, throttle: 0, brake: 0.95 };
          if (ahead === 'player') wait = 'player';
          else {
            v.giving = true;
            // Behind a car that is moving, waiting for something itself, or stuck on its own (it will leave):
            // a queue. Behind a car that is in turn giving way to a car with no such reason: a deadlock.
            v.blocker = ahead;
            if (queued(v)) wait ??= 'queue';
          }
        } else if (pushing) inputs = { ...inputs, throttle: Math.min(inputs.throttle, 0.35) };
      }
      v.braking = inputs.brake > 0.12;
      v.state = advanceCab(world, c, inputs, v.hitTime ? keepClearOf(people(c)) : [], [], 1, v.model.dimensions);
      v.wait = wait;
      if (wait || Math.hypot(v.state.x - v.anchor.x, v.state.z - v.anchor.z) > STUCK_PROGRESS_M) {
        v.stuck = 0;
        v.anchor = { x: v.state.x, z: v.state.z };
      } else if ((v.stuck += DT) >= (Math.abs(v.state.speed) < 0.3 ? STUCK_LEAVE_SECONDS : STUCK_CREEP_SECONDS)) {
        // (nothing ahead of it and not knocked there: the street itself is blocked, or ends)
        if (!v.blocker && v.sinceHit > 30) avoid(v.path.street(pos.s).id);
        if (v.path === v.origin.path) v.origin.bad = true;
        if (!rejoin(v, player, tick)) leave(v);
      }
    }
  }
  reset();
  return { vehicles, reset, nearby, update };
}
