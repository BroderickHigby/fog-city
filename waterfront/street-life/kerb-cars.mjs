// The kerb cars of the generic city (street-life) as bodies the cab can shove (owner, 2026-12-03: "if
// you hit a car you flip ... and the car should move too"). Before, each kerb car was three fixed
// circles: a wall the cab stopped dead against, hard enough to roll it, and the car never moved.
// Now each has its body's mass (the fleet's curb weights, street-vehicles.mjs) and the cab meets it
// as it meets a parked car (parked.mjs): momentum is shared, the struck car slides with its
// parking brake on, turns with the blow, rocks on its springs (street-vehicles.mjs kickRock) and can
// shove the next car along the kerb. Pure and deterministic: no three.js, no DOM, no clock.
// A record from plan.mjs planKerb ({ x, y, z, angle, half, r, type }) is moved in place: angle turns the
// car's nose to (sin a, cos a), so its sim heading is PI - angle.
//
// Kerb cars the player can use (kerb-cars): a planned kerb car (plan.mjs planKerb) as a vehicle
// the walker can drive or jump onto. Pure helpers, no three.js or DOM.
//   kerbCar(c)   the car as { key, id, x, y, z, heading, speed, state, modelId, model, color, body }, made once per car
//                and kept at the car's current pose (a shoved car moves);
//   KERB_REACH_M how far kerbCarsNear() (index.js) may be asked to look.
// The kit car's nose is +z turned by `angle` about y; the game's heading is a compass bearing
// (clockwise from north, north is -z), so heading = pi - angle.
// Two names for one car, on purpose: 'kerb:<plan id>' is the car the player uses (take, the stray it becomes,
// the walker's body); 'kerb-N' (createKerbCars) is the body the cab's collisions name, for as long as its tile is loaded.
import { bodyOverlap } from '../traffic.mjs';
import { CAR, makeCar, stepCar, bodyAfter, spinKick } from '../../src/sim/car.ts';
import { FOOT } from '../../src/sim/foot.ts';
import { boxContact } from '../../src/sim/vehicle-contacts.ts';
import { circleInBoxes } from '../../src/sim/collide.ts';
import { SIM_VERSION } from '../../src/sim/contract.ts';
import { propsNear } from '../../src/sim/props.ts';
import { topOf } from '../car-finish/car-number.mjs';
import { fleetDrawLift } from '../vehicle-ground.mjs';
import { streetVehicles, kickRock, stepRock, keepClearOf } from '../street-vehicles.mjs';

/** Kit body type -> fleet model id (the model real-cars.js draws and the one the player drives). */
export const REAL_CAR_MODELS = Object.freeze({
  sedan: 'sedan', hatch: 'compact-hatch', suv: 'utility-suv', pickup: 'short-pickup', van: 'cargo-van', wagon: 'surf-wagon',
});
/** The farthest kerbCarsNear() looks (m): the lookup stays a few grid cells. */
export const KERB_REACH_M = 30;

const models = new Map(streetVehicles.map((m) => [m.id, m]));
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The compass heading of a kit car turned by `angle`. */
export const kerbHeading = (angle) => turn(Math.PI - angle);

/**
 * A planned kerb car as a usable vehicle, or null when no fleet model matches its type.
 * `body` is the walker's vehicle body (waterfront/on-foot.js: a box with a top to stand on).
 * The result is kept on the car, so a car asked for every frame is made once; a car the cab has
 * shoved since (createKerbCars().step moves the record in place) has the same object brought up to
 * where it now stands, so whoever holds it never reads the old kerb. `speed` (m/s) is how fast it
 * is sliding now, 0 at rest.
 */
export function kerbCar(c) {
  if (c.use === undefined) {
    const modelId = REAL_CAR_MODELS[c.type], model = models.get(modelId);
    if (!model) return (c.use = null);
    const key = 'kerb:' + c.id, d = model.dimensions;
    c.use = {
      key, id: key, planId: c.id, x: NaN, y: 0, z: 0, heading: 0, speed: 0, modelId, model, color: c.color,
      // (the shape main.js reads a parked car by: bodyDistance, the door ring)
      state: { x: 0, y: 0, z: 0, heading: 0 },
      body: { key, x: 0, z: 0, y: 0, kind: modelId, height: topOf(model, c.id), box: { heading: 0, hl: c.half, hw: d.halfWidth } },
      angle: NaN,
    };
  }
  const u = c.use;
  if (!u) return u;
  if (u.x !== c.x || u.z !== c.z || u.y !== c.y || u.angle !== c.angle) {
    const heading = kerbHeading(c.angle);
    u.x = u.state.x = u.body.x = c.x; u.y = u.state.y = c.y; u.z = u.state.z = u.body.z = c.z;
    // Feet and grips share the drawn base. Keep the driving and impact states on terrain.
    u.body.y = c.y + fleetDrawLift(c.x, c.z);
    u.angle = c.angle; u.heading = u.state.heading = heading;
    u.body.box = { heading, hl: c.half, hw: u.model.dimensions.halfWidth };
  }
  u.speed = c.sim ? Math.hypot(c.sim.speed, c.sim.lateral) : 0;
  return u;
}

// A streamed lot can finish loading after the player reaches the bays.
// Test the actual angled footprints, including a taxi left behind on foot.
export function playerInBay(c, { vehicle, dimensions, taxi, walker, parked, strays, staged } = {}) {
  const bay = { x: c.x, z: c.z, heading: Math.PI - c.angle, hl: c.half, hw: c.r };
  if (walker && circleInBoxes(walker.x, walker.z, FOOT.radius, [bay])) return true;
  function overlaps({ x, z, heading }, { halfLength: hl, halfWidth: hw } = CAR) {
    const reach = bay.hl + bay.hw + hl + hw;
    return Math.abs(x - bay.x) < reach && Math.abs(z - bay.z) < reach &&
      !!boxContact({ x, z, heading, hl, hw }, bay);
  }
  if (taxi && overlaps(taxi)) return true;
  if (vehicle && overlaps(vehicle, dimensions)) return true;
  // A staged car is still at its door even though the parked copy is marked taken.
  if (staged && overlaps(staged.car, staged.record.model.dimensions)) return true;
  const standing = v => !v.taken && overlaps(v.state, v.model.dimensions);
  return !!(parked?.some(standing) || strays?.some(({ record }) => standing(record)));
}

/**
 * The planned cars that stand clear of the ones other tiles have planned: each tile picks the looks of a street's row for
 * itself, so at a tile's edge the row of one and the row of the next can put two cars in one place. `near(c)`: those there.
 */
export function clearOfOthers(cars, near) {
  const size = (c) => ({ lengthM: c.half * 2, totalWidthM: c.r * 2 }), pose = (c) => ({ x: c.x, z: c.z, heading: Math.PI - c.angle });
  return cars.filter((c) => !near(c).some((o) => bodyOverlap(pose(c), size(c), pose(o), size(o)) > 0.05));
}

/** The taken set as the plan's filter: the cars still at the kerb. */
export function withoutTaken(cars, taken) {
  return taken.size ? cars.filter((c) => !taken.has(c.id)) : cars;
}

/** Curb weights (kg) by kit type; the fleet's (street-vehicles.mjs). */
export const KERB_MASS = Object.freeze({ sedan: 1480, hatch: 1130, suv: 2050, pickup: 1940, van: 2270, wagon: 2075 });
const PARKING_BRAKE = Object.freeze({ throttle: 0, brake: 0.78, steer: 0, actions: 0 });
const AWAKE = 0.025; // m/s and rad/s summed: under this, and rung down, the car sleeps again

export function createKerbCars() {
  let next = 0;
  const byKey = new Map(), awake = new Set();
  const keyOf = (c) => { if (!c.key) { c.key = 'kerb-' + next++; } byKey.set(c.key, c); return c.key; };
  const dims = (c) => ({ halfLength: c.half, halfWidth: c.r, bodyHeight: c.height ?? 1.5 });
  const state = (c) => c.sim ?? { ...makeCar(c.x, c.z, Math.PI - c.angle, c.y), y: c.y };
  /** The body the cab meets (src/sim/car.ts ImpactBody). */
  function body(c) {
    const s = state(c), sin = Math.sin(s.heading), cos = Math.cos(s.heading);
    return { key: keyOf(c), mass: KERB_MASS[c.type] ?? 1480, x: c.x, z: c.z,
      vx: sin * s.speed + cos * s.lateral, vz: -cos * s.speed + sin * s.lateral,
      box: { heading: s.heading, hl: c.half, hw: c.r }, y: c.y, kind: c.type, height: c.height ?? 1.5 };
  }
  /** Take the blows this tick's contacts dealt kerb cars (their keys); returns the cars hit. */
  function hit(contacts) {
    const out = [];
    for (const k of contacts) {
      const c = byKey.get(k.key);
      if (!c) continue;
      const b = body(c), before = state(c), after = bodyAfter(b, k);
      const sin = Math.sin(before.heading), cos = Math.cos(before.heading);
      const jx = (after.vx - b.vx) * b.mass, jz = (after.vz - b.vz) * b.mass;
      const k2 = ((2 * c.half) ** 2 + (2 * c.r) ** 2) / 12;
      const moved = { ...before, speed: sin * after.vx - cos * after.vz, lateral: cos * after.vx + sin * after.vz,
        yawRate: before.yawRate + spinKick(b.mass, k2, k.x - c.x, k.z - c.z, jx, jz) };
      c.rock = kickRock(c.rock, before, moved, dims(c));
      c.sim = moved;
      awake.add(c);
      out.push(c);
    }
    return out;
  }
  /**
   * One tick for every car still moving: it slides on its parking brake and stops against walls and
   * props; `others(c)` lists the kerb cars near it, which it shoves in turn; `people(c)` the people near
   * it (circles with `person`), which it stops short of and never touches. Returns the cars that moved.
   */
  function step(world, dt, others = () => [], people = () => []) {
    const moved = [], struck = [];
    for (const c of awake) {
      const contacts = []; // (each car's own: one car's exchange never stands in for another's)
      const obstacles = [...keepClearOf(people(c)), ...propsNear(world, c.x, c.z, 9).map((p) => ({ x: p.x, z: p.z, r: p.r, person: false }))];
      for (const o of others(c)) if (o !== c) {
        const b = body(o), fx = Math.sin(o.angle), fz = Math.cos(o.angle), along = o.half - o.r;
        for (const a of [-along, 0, along]) obstacles.push({ x: o.x + fx * a, z: o.z + fz * a, r: o.r, person: false, body: b });
      }
      const s = stepCar(world, c.sim, PARKING_BRAKE, obstacles, 1, contacts, dims(c), SIM_VERSION);
      c.sim = s;
      // (the drawn height keeps the plan's offset over the sim's ground, taken on the first tick it moves)
      c.yOffset ??= c.y - s.y;
      c.x = s.x; c.z = s.z; c.angle = Math.PI - s.heading;
      c.y = s.y + c.yOffset;
      // (the ground's slope under it where it now stands; the kit's frame has the nose at +z, so pitch turns the other way)
      c.pitch = -s.pitch; c.roll = s.roll;
      struck.push(...contacts);
      c.rock = stepRock(c.rock, dt);
      if (c.use) kerbCar(c); // a walker may still hold this body
      moved.push(c);
      if (Math.abs(s.speed) + Math.abs(s.lateral) + Math.abs(s.yawRate) < AWAKE && (!c.rock || c.rock.air?.still)) awake.delete(c);
    }
    // (a car this one ran into takes the blow next tick, as a struck car does)
    hit(struck);
    return moved;
  }
  return {
    body, hit, step,
    /** True while any kerb car is still moving or rocking. */
    moving: () => awake.size > 0,
    /** Forget a car (its tile unloaded). */
    drop(c) { awake.delete(c); if (c.key) byKey.delete(c.key); },
  };
}
