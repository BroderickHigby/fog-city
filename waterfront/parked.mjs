// Park only on block faces with a mapped public parking rule. Occupancy and
// paint are seeded scene dressing. A struck car has mass and a parking brake.
import {
  streetVehicles as specs,
  sportsVehicles,
  vehicleCircles,
  overlapsVehicleHeight,
  vehicleBody,
  receiveVehicleImpulse,
  kickRock,
  stepRock,
  keepClearOf,
} from './street-vehicles.mjs';
import { makeCar, stepCar } from '../src/sim/car.ts';
import { SIM_VERSION, DT } from '../src/sim/contract.ts';
import { makePath, pathPoint } from '../src/sim/roads.ts';
import { circleBlockedBand, meshGroundHeight } from '../src/sim/world.ts';
import { propsNear } from '../src/sim/props.ts';
import { parkedModel } from './sports-cars.mjs';
import { carFree } from './car-free.mjs';
import { carLook, keepsParked, CURB_SHARE, OPEN_APART_M, OPEN_STREETS } from './parked-share.mjs';
import { keepOutLookup } from './street-life/keep-out.mjs';
import { sharedRoadIndex, insideAnotherRoad, bothKerbsReserved } from './street-life/plan.mjs';

const brake = { throttle: 0, brake: 0.78, steer: 0, actions: 0 };
function hash(text) {
  let value = 2166136261;
  for (const c of text) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
  return value >>> 0;
}
/** `level` (0 to 1): the part of the planned cars that stands; the game passes parkedLevel() (parked-share.mjs), none today. */
export function createParked(world, roads, route, parking, level = 1) {
  const permissions = new Map(),
    cars = [];
  for (const rule of parking.rules) {
    const key = rule.edge + '/' + rule.side;
    if (!permissions.has(key)) permissions.set(key, new Set());
    permissions.get(key).add(rule.kind);
  }
  // Include nearby side streets so a turn off the main drive retains the block's character.
  const stations = [];
  for (let s = 0; s <= route.length; s += 90) stations.push(route.at(s));
  const sx = stations.map((p) => p.x),
    sz = stations.map((p) => p.z);
  const loX = Math.min(...sx) - 210,
    hiX = Math.max(...sx) + 210,
    loZ = Math.min(...sz) - 210,
    hiZ = Math.max(...sz) + 210;
  const relevant = ([x, z]) =>
    x >= loX &&
    x <= hiX &&
    z >= loZ &&
    z <= hiZ &&
    stations.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 180 ** 2);
  const avenues = new Set(['Geary Blvd', 'Fulton St', 'Park Presidio Blvd', 'Clement St', 'Arguello Blvd', 'Castro St']);
  // (no car where the kerb offset lands in another road's lanes: a junction's mouth, a slip road; street-life/plan.mjs)
  const lanes = sharedRoadIndex(roads);
  for (let ei = 0; level > 0 && ei < roads.edges.length; ei++) {
    const edge = roads.edges[ei];
    if (
      edge.widthM < 9.5 || bothKerbsReserved(edge) || carFree(edge) ||
      !['arterial', 'residential', 'collector'].includes(edge.kind) ||
      (!avenues.has(edge.name) && !edge.points.some(relevant))
    )
      continue;
    const path = makePath(
      edge.points.map((p) => p[0]),
      edge.points.map((p) => p[1]),
    );
    for (const [side, direction] of [
      ['R', 1],
      ['L', -1],
    ]) {
      const kinds = permissions.get(edge.id + '/' + side);
      if (
        !kinds ||
        ![...kinds].some((k) => k === 'time-limited' || k === 'pay-or-permit') ||
        [...kinds].some((k) =>
          ['no-parking-any-time', 'no-stopping', 'government-permit', 'limited-no-parking'].includes(k),
        )
      )
        continue;
      const seed = hash(edge.id + side), share = .6 * CURB_SHARE;
      const open = OPEN_STREETS.has(edge.name);
      let last = null, lastS = -Infinity;
      for (let s = 23 + (seed % 19), slot = 0; s < path.len - 21; s += 21 + (seed % 11), slot++) {
        const id = 'parked:' + edge.id + ':' + side + ':' + slot,
          h = hash(id);
        if ((h % 1000) / 1000 >= share || (open && s - lastS < OPEN_APART_M)) continue;
        let model = parkedModel(h, specs, sportsVehicles);
        // (never the same look as the car before it, and no van in its stead: vans are rare)
        if (carLook(model.id) === last) {
          const others = specs.filter((m) => carLook(m.id) !== last && carLook(m.id) !== 'van');
          model = others[(h >>> 5) % others.length];
        }
        const p = pathPoint(path, s);
        const offset = (edge.widthM / 2 - model.totalWidthM / 2 - 0.22) * direction;
        const x = p.x - p.tz * offset,
          z = p.z + p.tx * offset;
        if (insideAnotherRoad(lanes, ei, x, z)) continue;
        const heading = Math.atan2(p.tx, -p.tz) + (edge.oneway || direction > 0 ? 0 : Math.PI);
        const y = meshGroundHeight(world, x, z),
          state = makeCar(x, z, heading, y);
        const v = { id, model, mass: model.mass, home: state, state, seed: h, awake: false };
        const blocked = vehicleCircles(v).some(
          (c) =>
            circleBlockedBand(world, c.x, c.z, c.r + 0.12, y + 0.3, y + 1.5) ||
            propsNear(world, c.x, c.z, c.r + 0.6).some(
              (o) => Math.hypot(o.x - c.x, o.z - c.z) < c.r + o.r + 0.1,
            ),
        );
        if (!blocked) { if (keepsParked(id, level)) cars.push(v); last = carLook(model.id); lastS = s; }
      }
    }
  }
  // The renderer, driving physics and door interactions all skip vehicles taken
  // out of the parked fleet. Hold only mapped slots, never a player's ride.
  const mapped = cars.slice(), held = new Set();
  function keepOut(zones) {
    for (const v of held) v.taken = false;
    held.clear();
    const inside = keepOutLookup(zones);
    // (and the rows of cars added later that stand in a roadway, `standing`: lombard/queue.mjs)
    for (const v of [...mapped, ...cars.filter((c) => c.standing)]) {
      if (v.taken || !inside(v.state)) continue;
      v.taken = true;
      held.add(v);
    }
  }
  function nearby(car) {
    const out = [];
    for (const v of cars) {
      const c = v.state;
      // A taken sports car is the player's vehicle until it is parked again.
      if (v.taken || Math.abs(c.x - car.x) > 11 || Math.abs(c.z - car.z) > 11) continue;
      if (!overlapsVehicleHeight(v, car)) continue;
      v.body = vehicleBody(v);
      for (const circle of vehicleCircles(v)) out.push({ ...circle, body: v.body });
    }
    return out;
  }
  /** `people(point)`: the people near a point (circles with `person`); a shoved car stops short of them. */
  function update(contacts, people = () => []) {
    for (const v of cars) {
      const hit = contacts.find((h) => h.key === v.id);
      if (!v.awake && !hit && (!v.rock || v.rock.air?.still)) continue;
      const c = hit && v.body ? receiveVehicleImpulse(v, hit) : v.state;
      if (c !== v.state) v.rock = kickRock(v.rock, v.state, c, v.model.dimensions);
      v.rock = stepRock(v.rock, DT);
      const fixed = [...keepClearOf(people(c)), ...propsNear(world, c.x, c.z, 9).map((p) => ({
        x: p.x,
        z: p.z,
        r: p.r,
        person: false,
      }))];
      v.state = stepCar(world, c, brake, fixed, 1, [], v.model.dimensions, SIM_VERSION, undefined, v.rideSurface);
      v.awake = Math.abs(v.state.speed) + Math.abs(v.state.lateral) + Math.abs(v.state.yawRate) > 0.025 || Boolean(v.rock && !v.rock.air?.still);
    }
  }
  function open(x, z, clearance = 4.8) {
    return !cars.some(
      (v) =>
        !v.taken &&
        Math.abs(v.state.x - x) < clearance &&
        Math.abs(v.state.z - z) < clearance &&
        Math.hypot(v.state.x - x, v.state.z - z) < clearance,
    );
  }
  /** The looks (parked-share.mjs) of the cars planned within `reach` m of a place (a car shoved away still counts, so a row is planned the same twice). */
  function looks(x, z, reach = 11) {
    const out = new Set();
    for (const v of cars) if (Math.abs(v.home.x - x) < reach && Math.abs(v.home.z - z) < reach) out.add(carLook(v.model.id));
    return out;
  }
  /**
   * Take out the mapped cars whose ids `keep` refuses, for good (the full world after a start-area world:
   * load-time/start-area.mjs). The renderer keeps its batches; a taken car is not drawn.
   */
  function retire(keep) {
    for (const list of [cars, mapped]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const v = list[i];
        if (!v.id.startsWith('parked:') || keep(v.id)) continue;
        list.splice(i, 1);
        held.delete(v);
        v.taken = true;
      }
    }
  }
  return {
    cars,
    keepOut,
    retire,
    nearby,
    update,
    open,
    looks,
    reset() {
      for (const v of cars) {
        v.state = v.home;
        v.rock = null;
        v.awake = false;
        v.body = null;
      }
    },
  };
}
