// The kerb cars of the generic city (street-life) as bodies the cab can shove (owner, 2026-12-03: "if
// you hit a car you flip ... and the car should move too"). Before, each kerb car was three fixed
// circles: a wall the cab stopped dead against, hard enough to roll it, and the car never moved.
// Now each has its body's mass (the fleet's curb weights, street-vehicles.mjs) and the cab meets it
// as it meets a parked car (parked.mjs): momentum is shared, the struck car slides with its
// parking brake on, turns with the blow, rocks on its springs (street-vehicles.mjs kickRock) and can
// shove the next car along the kerb. Pure and deterministic: no three.js, no DOM, no clock.
// A record from plan.mjs planKerb ({ x, y, z, angle, half, r, type }) is moved in place: angle turns the
// car's nose to (sin a, cos a), so its sim heading is PI - angle.
import { makeCar, stepCar, bodyAfter, spinKick } from '../../src/sim/car.ts';
import { SIM_VERSION } from '../../src/sim/contract.ts';
import { propsNear } from '../../src/sim/props.ts';
import { kickRock, stepRock, keepClearOf } from '../street-vehicles.mjs';

/** Curb weights (kg) by kit type; the fleet's (street-vehicles.mjs). */
export const KERB_MASS = Object.freeze({ sedan: 1480, hatch: 1130, suv: 2050, pickup: 1940, van: 2270, wagon: 2075 });
const PARKING_BRAKE = Object.freeze({ throttle: 0, brake: 0.78, steer: 0, actions: 0 });
const AWAKE = 0.025; // m/s and rad/s summed: under this, and rung down, the car sleeps again

export function createKerbCars() {
  let next = 0;
  const byKey = new Map(), awake = new Set();
  const keyOf = (c) => { if (!c.key) { c.key = 'kerb-' + next++; } byKey.set(c.key, c); return c.key; };
  const dims = (c) => ({ halfLength: c.half, halfWidth: c.r, bodyHeight: 1.5 });
  const state = (c) => c.sim ?? { ...makeCar(c.x, c.z, Math.PI - c.angle, c.y), y: c.y };
  /** The body the cab meets (src/sim/car.ts ImpactBody). */
  function body(c) {
    const s = state(c), sin = Math.sin(s.heading), cos = Math.cos(s.heading);
    return { key: keyOf(c), mass: KERB_MASS[c.type] ?? 1480, x: c.x, z: c.z,
      vx: sin * s.speed + cos * s.lateral, vz: -cos * s.speed + sin * s.lateral,
      box: { heading: s.heading, hl: c.half, hw: c.r }, y: c.y, kind: c.type, height: 1.5 };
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
      c.rock = kickRock(c.rock, before, moved);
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
      moved.push(c);
      if (Math.abs(s.speed) + Math.abs(s.lateral) + Math.abs(s.yawRate) < AWAKE && !c.rock) awake.delete(c);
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
