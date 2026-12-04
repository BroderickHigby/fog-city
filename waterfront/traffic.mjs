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
// Traffic is simulated within ACTIVE_RANGE of the player and drawn within 310 m (traffic-view.js): the
// simulated range covers the drawn one, so no drawn car stands frozen at the edge of the simulation.
export const ACTIVE_RANGE = 320;
// A car parks at the end of its street. Once it has stood still PARKED_SECONDS and neither it nor its
// starting point is within RESPAWN_HIDDEN of the player (out of drawing range), it starts its street
// again: the streets never fill up with cars that have nowhere left to go.
export const PARKED_SECONDS = 20;
export const RESPAWN_HIDDEN = 330;
export function createTraffic(world, route, roads, intersections) {
  const vehicles = [],
    plans = [...sideRoutes(route, roads), ...waterfrontRoutes(route, roads), ...neighborhoodRoutes(roads)];
  const startPose = (path, s, speed) => {
    const p = path.at(s, path.lane(s));
    const state = makeCar(p.x, p.z, p.heading, meshGroundHeight(world, p.x, p.z));
    state.speed = speed;
    return state;
  };
  function reset() {
    vehicles.length = 0;
    plans.forEach(({ path, s, kind = 'side street', cruise: limit }, i) => {
      const cruise = limit ?? 8.5 + (i % 4);
      const state = startPose(path, s, i === 0 ? 5 : cruise);
      vehicles.push({
        id: 'traffic-' + i,
        kind,
        braking: false,
        model: streetVehicles[i % streetVehicles.length],
        path,
        state,
        s,
        start: s,
        parked: 0,
        cruise,
        hitTime: 0,
        active: false,
        body: null,
        rules: intersections?.forRoute(path) ?? [],
        ruleState: {},
      });
    });
  }
  function nearby(player) {
    const circles = [];
    for (const v of vehicles) {
      const c = v.state;
      // A taken car (waterfront/any-car) is the player's: it leaves the traffic for good.
      v.active = !v.taken && Math.hypot(player.x - c.x, player.z - c.z) < ACTIVE_RANGE;
      if (!v.active || Math.hypot(player.x - c.x, player.z - c.z) > 12) continue;
      if (!overlapsVehicleHeight(v, player)) continue;
      v.body = vehicleBody(v);
      for (const circle of vehicleCircles(v)) circles.push({ ...circle, body: v.body });
    }
    return circles;
  }
  // `others`: more cars it gives way to as to the player (a race's cars: race/race-traffic.mjs).
  // A car parked at the end of its street, unseen, starts the street again (when its start is free and unseen too).
  function recycle(v, player) {
    if (v.parked < PARKED_SECONDS) return false;
    const far = (x, z) => Math.hypot(player.x - x, player.z - z) > RESPAWN_HIDDEN;
    if (!far(v.state.x, v.state.z)) return false;
    const fresh = startPose(v.path, v.start, v.cruise);
    if (!far(fresh.x, fresh.z)) return false;
    if (vehicles.some((o) => o !== v && !o.taken && Math.hypot(o.state.x - fresh.x, o.state.z - fresh.z) < 14)) return false;
    Object.assign(v, { state: fresh, s: v.start, parked: 0, hitTime: 0, braking: false, ruleState: {}, active: false, body: null, rock: null });
    return true;
  }
  // `people(point)`: the people near a point (circles with `person`); a car coasting from a hit stops short of them.
  function update(contacts, player, tick = 0, pedestrians = [], others = [], people = () => []) {
    for (const v of vehicles) {
      if (v.taken) continue;
      // (a car left standing when the player drove off keeps counting: out of range it does not move)
      if (!v.active && Math.abs(v.state.speed) < 0.3) v.parked += DT;
      if (recycle(v, player) || !v.active) continue;
      let c = v.state;
      const hit = contacts.find((h) => h.key === v.id);
      if (hit && v.body) {
        c = receiveVehicleImpulse(v, hit);
        v.rock = kickRock(v.rock, v.state, c);
        v.hitTime = 2.2;
      }
      v.rock = stepRock(v.rock, DT);
      const pos = v.path.nearest(c.x, c.z);
      v.s = pos.s;
      v.hitTime = Math.max(0, v.hitTime - DT);
      const stop = drivingRule(v.rules, v.ruleState, intersections?.controls, pos.s, c.speed, tick);
      const end = v.path.length - 17;
      const layby =
        pos.s > end - 75
          ? v.path.at(end, Math.max(1, v.path.street(end).width / 2 - v.model.totalWidthM / 2 - 0.45))
          : null;
      const target = stop && (!layby || stop.s < layby.s) ? stop : layby;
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
      if (
        !v.hitTime &&
        (yieldTo(player) || others.some(yieldTo) ||
          vehicles.some((other) => other !== v && other.active && yieldTo(other.state)))
      )
        inputs = { ...inputs, throttle: 0, brake: 0.95 };
      v.braking = inputs.brake > 0.12;
      v.state = advanceCab(world, c, inputs, v.hitTime ? keepClearOf(people(c)) : [], [], 1, v.model.dimensions);
      // (standing still, parked at the end of its street or held up behind a car that is: counted toward
      // starting the street again; a car held at a red light restarts only when unseen, so no one notices)
      v.parked = Math.abs(v.state.speed) < 0.3 ? v.parked + DT : 0;
    }
  }
  reset();
  return { vehicles, reset, nearby, update };
}
