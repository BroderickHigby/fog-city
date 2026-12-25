// Collision shapes use the same body dimensions as the renderer.
// Curb weights are representative of the five vehicle classes.
import { EV_BASES } from './fleet-tiers.mjs';
import { streetId, topOf } from './car-finish/car-number.mjs';
import { bodyAfter, spinKick, CAR } from '../src/sim/car.ts';
import specs from '../src/render/vehicle-models.json' with { type: 'json' };
import sportsFamilies from './sports-families.json' with { type: 'json' };

const curbMassKg = {
  'compact-hatch': 1130,
  sedan: 1480,
  'utility-suv': 2050,
  'short-pickup': 1940,
  'cargo-van': 2270,
};
const equippedModels = [
  {id:'surf-wagon', base:'utility-suv', heightM:1.77, mass:2075},
  {id:'service-van', base:'cargo-van', heightM:2.349, mass:2310},
].map(({id,base,heightM,mass})=>{
  const body=specs.find(model=>model.id===base);
  return {...body,id,heightM,mass,url:'models/waterfront-fleet/'+id+'.glb'};
});
const withBody = (model) => ({
  ...model,
  mass: model.mass ?? curbMassKg[model.id],
  dimensions: {
    halfLength: model.lengthM / 2,
    halfWidth: model.bodyWidthM / 2,
    bodyHeight: model.heightM,
  },
});
export const streetVehicles = [...specs,...equippedModels].map(withBody);

// Keep the original seven-slot cycle. Swap the body only after picking a
// parking space or traffic route, preserving its handling and collision shape.
export const electricVehicles = [...EV_BASES].map(([id, base]) => ({
  ...streetVehicles.find(model => model.id === base), id, url: 'models/waterfront-fleet/' + id + '.glb',
}));
// A remote driver can be in any family, including variants outside the traffic cycle.
export function streetModel(id) {
  return streetVehicles.find(model => model.id === id) ?? electricVehicles.find(model => model.id === id);
}
const electricByBase = new Map(electricVehicles.map(model => [EV_BASES.get(model.id), model]));
export function streetVariant(model, cycle) {
  return cycle % 3 === 0 ? electricByBase.get(model.id) ?? model : model;
}

// Two open two-seat sports cars (waterfront/sports-cars.mjs). They are kept out of
// streetVehicles, so the `% length` picks of traffic and the other parked sets stay as
// they are: only createParked chooses them, rarely, and the player can drive them.
export const sportsVehicles = sportsFamilies.map((model) => withBody({ ...model, sports: true }));

// A cab's lower bumper can pass above a parked or moving roof after a ramp launch.
export function overlapsVehicleHeight(vehicle, cab) {
  const roof = vehicle.state.y + topOf(vehicle.model, streetId(vehicle)); // (with the boards of a wagon that carries them)
  return !(cab.y > roof + .08 || vehicle.state.y > cab.y + CAR.bodyHeight + .08);
}

export function vehicleCircles(vehicle) {
  const { x, z, heading } = vehicle.state;
  const { halfLength, halfWidth: r } = vehicle.model.dimensions;
  const along = halfLength - r,
    s = Math.sin(heading),
    c = Math.cos(heading);
  return [-along, 0, along].map((a) => ({ x: x + a * s, z: z - a * c, r, person: false }));
}

export function vehicleBody(vehicle) {
  const c = vehicle.state,
    s = Math.sin(c.heading),
    co = Math.cos(c.heading),
    d = vehicle.model.dimensions;
  return {
    key: vehicle.id,
    mass: vehicle.model.mass,
    x: c.x,
    z: c.z,
    vx: s * c.speed + co * c.lateral,
    vz: -co * c.speed + s * c.lateral,
    box: { heading: c.heading, hl: d.halfLength, hw: d.halfWidth },
    // (for a walker standing on it or holding on: waterfront/foot-moves)
    y: c.y ?? 0,
    kind: vehicle.model.sports ? 'sports' : vehicle.model.id,
    height: topOf(vehicle.model, streetId(vehicle)),
  };
}

// rad/s: how fast a hit can turn a struck car (the player's own car keeps car.ts maxSpinKick). At 2.5 a hard side hit at 45 mph gave
// it half of a real car's spin. (Not a scrape, closing under 8 m/s: a parked car's tail would swing out in front of him.)
const SPIN_MOST = 6, SPIN_SHARE = .83;

export function receiveVehicleImpulse(vehicle, hit) {
  const c = vehicle.state,
    body = vehicle.body,
    after = bodyAfter(body, hit),
    s = Math.sin(c.heading),
    co = Math.cos(c.heading);
  const jx = (after.vx - body.vx) * body.mass,
    jz = (after.vz - body.vz) * body.mass;
  const inertia = (vehicle.model.lengthM ** 2 + vehicle.model.bodyWidthM ** 2) / 12;
  return {
    ...c,
    speed: s * after.vx - co * after.vz,
    lateral: co * after.vx + s * after.vz,
    yawRate: c.yawRate + SPIN_SHARE * spinKick(body.mass, inertia, hit.x - c.x, hit.z - c.z, jx, jz, hit.speed > 8 ? SPIN_MOST : undefined),
  };
}

// A struck car's body rocks on its springs (owner, 2026-12-03: "the car should move too"): the change
// in its velocity from a hit, across and along the car, kicks a roll and a pitch that ring down on a
// damped spring (ROCK.hz, ROCK.damping). As the taxi's own crash (suspension.mjs hitTumble), the top
// goes the way of the push: hit on its left, pushed right, it leans right; shunted forward, the nose
// lifts. About 6 degrees of lean for a 10 m/s shove across, 3 of pitch along; up to ROCK.most rad. Drawn on top of the ground's pitch and roll (traffic-view.js, parked-view.js).
export const ROCK = Object.freeze({ roll: 0.016, pitch: 0.009, hz: 1.6, damping: 0.7, most: 0.2, rest: 0.002 }); // roll, pitch: rad of kick per m/s

// A shoved car never runs into anyone (CLAUDE.md: vehicles never hurt people). The people near it are
// circles grown by KEEP_CLEAR m that it stops against without a blow (src/sim/car.ts: a circle marked
// `person` stops a car and gives nothing back), so it halts short of them.
export const KEEP_CLEAR = 0.6;
/** The people (circles with `person`) as stops a shoved car halts short of. */
export const keepClearOf = (people = []) => people.filter((o) => o.person).map((o) => ({ x: o.x, z: o.z, r: (o.r ?? 0.3) + KEEP_CLEAR, person: true }));

// A hard blow throws the struck car: it leaves the ground, and a harder one rolls it, half a turn onto its roof or a full
// turn back onto its wheels. `hop`, `half`, `whole`: the change of its speed that does it, m/s. It comes down on what it
// rolled to, bounces once or twice and rocks there; on its roof it stays (`lying`).
export const THROW = Object.freeze({ hop: 11, half: 19, whole: 28, lift: .3, most: 5, bounce: .28, settle: 1.1, damping: .45 });
/** How far a rolled car's body has to be lifted so that it lies on the road and not in it, m: its lowest corner. */
export function rockLift(rock) {
  if (!rock?.air) return 0;
  const s = Math.sin(rock.roll), c = Math.cos(rock.roll), { wide, high } = rock.air;
  return rock.air.y + Math.max(0, Math.abs(s) * wide, Math.abs(s) * wide - c * high, -c * high);
}
/** True once a thrown car lies still on its roof: it drives nowhere. */
export const lying = (rock) => Boolean(rock?.air && Math.abs(Math.round(rock.air.to / Math.PI)) % 2 === 1);

/** The rock a hit gives a struck car: `before` and `after` are its states either side of the impulse. */
export function kickRock(rock, before, after, dimensions = null) {
  const s = Math.sin(before.heading), co = Math.cos(before.heading);
  const vx = (c) => s * c.speed + co * (c.lateral ?? 0), vz = (c) => -co * c.speed + s * (c.lateral ?? 0);
  const dx = vx(after) - vx(before), dz = vz(after) - vz(before);
  const forward = dx * s - dz * co, right = dx * co + dz * s;
  const r = rock ?? { roll: 0, pitch: 0, rollRate: 0, pitchRate: 0 };
  const w = 2 * Math.PI * ROCK.hz, dv = Math.hypot(dx, dz);
  if (dv > THROW.hop) {
    const vy = Math.min(THROW.most, THROW.lift * (dv - THROW.hop) + 1.2), turns = dv > THROW.whole ? 2 : dv > THROW.half ? 1 : 0;
    // (it goes over the way it is pushed: struck on its left, over its right side)
    const way = right < 0 ? 1 : -1, from = r.roll, to = (Math.round(from / Math.PI) + way * turns) * Math.PI;
    const seconds = 2 * vy / 9.81 + .15;
    return { ...r, rollRate: turns ? (to - from) / seconds : r.rollRate - w * ROCK.roll * right, pitchRate: r.pitchRate + w * ROCK.pitch * forward,
      air: { y: r.air?.y ?? 0, vy, up: true, to, still: false, wide: dimensions?.halfWidth ?? .92, high: dimensions?.bodyHeight ?? 1.5 } };
  }
  return { ...r, ...(r.air ? { air: { ...r.air, still: false } } : null), rollRate: r.rollRate - w * ROCK.roll * right, pitchRate: r.pitchRate + w * ROCK.pitch * forward };
}

/** One tick of a thrown car: it flies and turns, comes down, and rocks where it lies. Null once it is back on its wheels and still. */
function stepThrown(rock, dt) {
  if (rock.air.still) return rock;
  const { to } = rock.air, w = 2 * Math.PI * ROCK.hz;
  let { roll, rollRate, pitch, pitchRate } = rock, { y, vy, up } = rock.air;
  vy -= 9.81 * dt; y += vy * dt;
  if (y <= 0) { y = 0; vy = vy < -1.2 ? -vy * THROW.bounce : 0; up = false; }
  if (up && Math.abs(to - roll) > .02 && (to - roll) * rollRate > 0) {
    roll = Math.abs(rollRate * dt) > Math.abs(to - roll) ? to : roll + rollRate * dt; // (in the air it turns freely)
  } else {
    const u = 2 * Math.PI * THROW.settle, over = Math.max(-6, Math.min(6, to - roll));
    rollRate += (u * u * over - 2 * THROW.damping * u * rollRate) * dt;
    rollRate = Math.max(-9, Math.min(9, rollRate));
    roll += rollRate * dt;
  }
  pitchRate += (-w * w * pitch - 2 * ROCK.damping * w * pitchRate) * dt;
  pitch = Math.max(-ROCK.most, Math.min(ROCK.most, pitch + pitchRate * dt));
  const rest = !y && !vy && Math.abs(to - roll) + Math.abs(pitch) < .01 && Math.abs(rollRate) + Math.abs(pitchRate) < .05;
  const next = { roll: rest ? to : roll, pitch: rest ? 0 : pitch, rollRate: rest ? 0 : rollRate, pitchRate: rest ? 0 : pitchRate, air: { ...rock.air, y, vy, up, still: rest } };
  return rest && !lying(next) ? null : next;
}

/** One tick of a struck car's rock; null once it has rung down. */
export function stepRock(rock, dt) {
  if (!rock) return null;
  if (rock.air) return stepThrown(rock, dt);
  const w = 2 * Math.PI * ROCK.hz, z = ROCK.damping;
  const axis = (a, v) => {
    v += (-w * w * a - 2 * z * w * v) * dt;
    a = Math.max(-ROCK.most, Math.min(ROCK.most, a + v * dt));
    return [a, v];
  };
  const [roll, rollRate] = axis(rock.roll, rock.rollRate), [pitch, pitchRate] = axis(rock.pitch, rock.pitchRate);
  if (Math.abs(roll) + Math.abs(pitch) < ROCK.rest && Math.abs(rollRate) + Math.abs(pitchRate) < ROCK.rest * w) return null;
  return { roll, pitch, rollRate, pitchRate };
}
