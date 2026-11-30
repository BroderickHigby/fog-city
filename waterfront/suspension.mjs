// Displacements are measured from the cab's static ride height on the local
// road plane. Axle coordinates are in body space, with +z toward the rear.
import { CAR } from '../src/sim/car.ts';

export const wheelOffsets = [
  [-0.82, -1.33],
  [0.82, -1.33],
  [-0.82, 1.33],
  [0.82, 1.33],
];
const gravity = 9.81;
const hubMass = 38;
const sprungMass = CAR.mass - 4 * hubMass;
const springRate = 29500,
  damperRate = 2350;
const tireRate = 188000,
  tireDamping = 900;
const staticSpring = (sprungMass * gravity) / 4;
const staticTire = (CAR.mass * gravity) / 4;
const rollInertia = 720,
  pitchInertia = 2240;
const roadTires = [0, 0, 0, 0];
// Effective distances from the sprung centre of mass to the roll and pitch axes.
const rollArm = 0.45,
  pitchArm = 0.5;
const limitAcceleration = (value) => Math.max(-1.6 * gravity, Math.min(1.6 * gravity, value));
const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

// The cab's road plane (car.y, pitch and roll from src/sim/car.ts) follows the
// 10 m terrain lattice rigidly. Its vertical, pitch and roll rates change in
// one tick at every facet edge, which at 50 mph is a 4-30 Hz shake. The
// lattice cannot hold road shape shorter than about 20 m, so the body follows
// the plane through a type-2 low-pass filter, C/P = (3ws + w^3) / (s + w)^3.
// It follows a steady grade with no lag. Rates are right-side-up and nose-up,
// like the body. Rates beyond what rolling over the lattice gives (a
// placement or a roof step) stay rigid, as before.
const planeLimit = [4, 2, 2];
const follow = 2 * Math.PI * 3.5;
const settled = [0, 0, 0, 0, 0, 0, 0, 0, 0];
function planeRate(car, before, dt) {
  if (!before || !(dt > 0) || !car.grounded || !before.grounded) return null;
  return [
    clamp((car.y - before.y) / dt, planeLimit[0]),
    clamp((car.pitch - before.pitch) / dt, planeLimit[1]),
    clamp((before.roll - car.roll) / dt, planeLimit[2]),
  ];
}
// The body's lag behind the plane for one axis, from its filter state [x, x', x''].
const terrainLag = (t, k) => -(t[3 * k + 1] + 3 * follow * t[3 * k]);
// A change of plane rate enters each axis of the filter as a step in x''. The
// body keeps its world velocity through it, then settles back onto the plane.
function followTerrain(previous, rate, dt) {
  const last = previous.planeRate ?? null,
    t = [...(previous.terrain ?? settled)];
  if (rate && last) for (let k = 0; k < 3; k++) t[3 * k + 2] += rate[k] - last[k];
  if (t.every((v) => Math.abs(v) < 1e-7)) return [...settled];
  const steps = Math.max(1, Math.ceil(dt * 240)),
    h = dt / steps;
  for (let sub = 0; sub < steps; sub++)
    for (let j = 0; j < 9; j += 3) {
      t[j + 2] -= (3 * follow * t[j + 2] + 3 * follow ** 2 * t[j + 1] + follow ** 3 * t[j]) * h;
      t[j + 1] += t[j + 2] * h;
      t[j] += t[j + 1] * h;
    }
  return t;
}

function wheelPosition(car, i, sin, cos) {
  const [right, rear] = wheelOffsets[i];
  return [car.x + cos * right - sin * rear, car.z + sin * right + cos * rear];
}

// No wheel stands more than SUPPORT_SPAN above the car's lowest wheel (drive notes 2026-11-29,
// item 1). A kerb (0.16 m), a deck edge or a beach step is well inside it; a surface higher than that
// beside the car (a seating row, a wall top) is something the wheel runs into, not onto: before,
// the Aquatic Park seating lifted one side 3 m and the springs rolled the car 96 degrees.
export const SUPPORT_SPAN = 0.6;
export function wheelSupports(car, contact) {
  const sin = Math.sin(car.heading),
    cos = Math.cos(car.heading);
  const raw = wheelOffsets.map((_, i) => contact(...wheelPosition(car, i, sin, cos)));
  const top = Math.min(...raw) + SUPPORT_SPAN;
  return raw.map((h) => Math.min(h, top));
}
// A car never stays on its side or its roof: past RIGHTING.from (34 degrees) of roll or pitch the
// springs are set back to rest on the wheels' supports and the body's extra tilt (`tip`) dies away at
// RIGHTING.rate per second: from 90 degrees back under 34 in 0.25 s and upright within 1 s, with no
// swing the other way. The springs then carry on as usual.
export const RIGHTING = Object.freeze({ from: 0.6, rate: 4 });
function righted(s, dt) {
  let tip = s.tip ?? null;
  if (!tip && (Math.abs(s.roll) > RIGHTING.from || Math.abs(s.pitch) > RIGHTING.from)) {
    const rest = restingSuspension(s.supports);
    tip = { roll: s.roll - rest.roll, pitch: s.pitch - rest.pitch };
    s = { ...s, offset: rest.offset, roll: rest.roll, pitch: rest.pitch, spring: [rest.offset, rest.pitch, rest.roll],
      wheels: rest.wheels, wheelVelocity: rest.wheelVelocity, velocity: 0, rollRate: 0, pitchRate: 0, terrain: rest.terrain, atRest: false };
  }
  if (!tip) return s;
  const k = Math.exp(-RIGHTING.rate * dt);
  tip = { roll: tip.roll * k, pitch: tip.pitch * k };
  if (Math.abs(tip.roll) + Math.abs(tip.pitch) < 0.004) return { ...s, tip: null };
  return { ...s, roll: s.roll + tip.roll, pitch: s.pitch + tip.pitch, tip };
}

export function restingSuspension(heights = roadTires) {
  return {
    supports: [...heights],
    wheels: [...heights],
    wheelVelocity: [0, 0, 0, 0],
    offset: heights.reduce((a, b) => a + b, 0) / 4,
    velocity: 0,
    roll: (heights[1] + heights[3] - heights[0] - heights[2]) / 3.28,
    rollRate: 0,
    pitch: (heights[0] + heights[1] - heights[2] - heights[3]) / 5.32,
    pitchRate: 0,
    normalLoad: [1, 1, 1, 1],
    groundedWheels: 4,
    traction: 1,
    impact: 0,
    atRest: heights.every((h) => h === heights[0]),
    planeRate: null,
    terrain: [...settled],
  };
}

// The pose callers see is the spring travel plus the terrain lag. The springs,
// tire loads, traction and curb pushes step exactly as they do without it.
export function stepCurb(car, previous, contact, dt, before) {
  const [offset, pitch, roll] = previous.spring ?? [previous.offset, previous.pitch, previous.roll];
  const result = stepSprings(car, { ...previous, offset, pitch, roll }, contact, dt, before);
  const rate = planeRate(car, before, dt),
    terrain = followTerrain(previous, rate, dt),
    s = result.suspension;
  return {
    car: result.car,
    suspension: righted({
      ...s,
      spring: [s.offset, s.pitch, s.roll],
      offset: s.offset + terrainLag(terrain, 0),
      pitch: s.pitch + terrainLag(terrain, 1),
      roll: s.roll + terrainLag(terrain, 2),
      planeRate: rate,
      terrain,
    }, dt),
  };
}

function stepSprings(car, previous, contact, dt, before) {
  if (car.grounded === false) {
    // The car simulation already integrates the airborne chassis under gravity. Its hubs
    // unload toward full droop in that frame, independently of the pavement below them.
    const decay = Math.exp(-10 * dt);
    const offset = previous.offset * decay, pitch = previous.pitch * decay, roll = previous.roll * decay;
    const wheels = wheelOffsets.map(([right, rear], i) => {
      const stop = offset + right * roll - rear * pitch - 0.115;
      return stop + (previous.wheels[i] - stop) * decay;
    });
    return { car, suspension: { ...previous, offset, pitch, roll, wheels,
      velocity: -10 * offset, pitchRate: -10 * pitch, rollRate: -10 * roll,
      wheelVelocity: wheels.map((y, i) => dt > 0 ? (y - previous.wheels[i]) / dt : 0),
      groundedWheels: 0, normalLoad: [0, 0, 0, 0], traction: 0, atRest: false,
      impact: previous.impact * decay, supports: wheelSupports(car, contact) } };
  }
  // Project the previous world velocity into the new body frame. A heading
  // change at constant speed still produces lateral acceleration.
  let acceleration = 0,
    cornering = 0;
  if (before && car.grounded && dt > 0) {
    const change = car.heading - before.heading,
      sin = Math.sin(change),
      cos = Math.cos(change);
    acceleration = limitAcceleration(
      (car.speed - before.speed * cos - before.lateral * sin) / dt + gravity * Math.sin(car.pitch),
    );
    cornering = limitAcceleration(
      (car.lateral + before.speed * sin - before.lateral * cos) / dt - gravity * Math.sin(car.roll),
    );
  }
  const loaded = Math.abs(acceleration) + Math.abs(cornering) > 0.015;
  const supports = wheelSupports(car, contact);
  if (!loaded && previous.atRest && supports.every((h, i) => h === previous.supports[i]))
    return { car, suspension: previous };
  const s = {
    ...previous,
    atRest: false,
    supports,
    normalLoad: [0, 0, 0, 0],
    wheels: [...previous.wheels],
    wheelVelocity: [...previous.wheelVelocity],
  };
  const steps = Math.max(1, Math.ceil(dt * 240)),
    h = dt / steps;
  const normalImpulse = [0, 0, 0, 0];
  let peak = 0;
  for (let sub = 1; sub <= steps; sub++) {
    let up = -sprungMass * gravity,
      totalTire = 0,
      grounded = 0;
    let rollMoment = sprungMass * cornering * rollArm;
    let pitchMoment = sprungMass * acceleration * pitchArm;
    for (let i = 0; i < 4; i++) {
      const [right, rear] = wheelOffsets[i];
      const armF = -rear;
      const bodyAtWheel = s.offset + right * s.roll + armF * s.pitch;
      const bodySpeed = s.velocity + right * s.rollRate + armF * s.pitchRate;
      const travel = s.wheels[i] - bodyAtWheel;
      // At full bump or droop the stops progressively carry the additional load.
      const stop = Math.max(0, travel - 0.115) * 135000 + Math.min(0, travel + 0.15) * 95000;
      const spring =
        staticSpring + springRate * travel + damperRate * (s.wheelVelocity[i] - bodySpeed) + stop;
      const road = previous.supports[i] + ((supports[i] - previous.supports[i]) * sub) / steps;
      const compression = road - s.wheels[i] + staticTire / tireRate;
      const tire =
        compression > 0 ? Math.max(0, tireRate * compression - tireDamping * s.wheelVelocity[i]) : 0;
      // The spring pushes equally on hub and body. A road can push a tyre up
      // but cannot pull it back down after contact is lost.
      s.wheelVelocity[i] += ((tire - spring - hubMass * gravity) * h) / hubMass;
      s.wheels[i] += s.wheelVelocity[i] * h;
      up += spring;
      rollMoment += right * spring;
      pitchMoment += armF * spring;
      normalImpulse[i] += tire * h;
      totalTire += tire;
      s.normalLoad[i] = tire / staticTire;
      if (tire > 30) grounded++;
      peak = Math.max(peak, (tire / staticTire - 1) / 5);
    }
    s.velocity += (up * h) / sprungMass;
    s.rollRate += (rollMoment * h) / rollInertia;
    s.pitchRate += (pitchMoment * h) / pitchInertia;
    s.offset += s.velocity * h;
    s.roll += s.rollRate * h;
    s.pitch += s.pitchRate * h;
    s.groundedWheels = grounded;
    s.traction = Math.max(0.012, Math.min(1, totalTire / (4 * staticTire), grounded / 4));
  }
  s.impact = Math.min(1, Math.max(peak, previous.impact * Math.exp(-12 * dt)));

  const sin = Math.sin(car.heading),
    cos = Math.cos(car.heading);
  let vx = sin * car.speed + cos * car.lateral,
    vz = -cos * car.speed + sin * car.lateral,
    yaw = car.yawRate;
  for (let i = 0; i < 4; i++) {
    if (supports[i] <= previous.supports[i] || normalImpulse[i] === 0) continue;
    const [x, z] = wheelPosition(car, i, sin, cos);
    // Sample across the rolling contact patch halfway through its swept path.
    const mx = x - (vx * dt) / 2,
      mz = z - (vz * dt) / 2,
      r = 0.21;
    const gx = (contact(mx + r, mz) - contact(mx - r, mz)) / (2 * r);
    const gz = (contact(mx, mz + r) - contact(mx, mz - r)) / (2 * r);
    const slope = Math.hypot(gx, gz);
    if (slope < 1e-5) continue;
    const nx = gx / slope,
      nz = gz / slope,
      into = vx * nx + vz * nz;
    if (into <= 0) continue;
    const dv = Math.min(into, (normalImpulse[i] * slope) / CAR.mass);
    const dx = -dv * nx,
      dz = -dv * nz;
    vx += dx;
    vz += dz;
    yaw += (-(z - car.z) * dx + (x - car.x) * dz) / CAR.yawK2;
  }
  const resultCar =
    vx === sin * car.speed + cos * car.lateral && vz === -cos * car.speed + sin * car.lateral
      ? car
      : { ...car, speed: vx * sin - vz * cos, lateral: vx * cos + vz * sin, yawRate: yaw };
  if (
    !loaded &&
    supports.every((h) => h === supports[0]) &&
    s.wheels.every(
      (v, i) => Math.abs(v - supports[i]) < 0.00012 && Math.abs(s.wheelVelocity[i]) < 0.001,
    ) &&
    Math.abs(s.offset - supports[0]) < 0.00012 &&
    Math.abs(s.roll) + Math.abs(s.pitch) < 0.0002 &&
    Math.abs(s.velocity) + Math.abs(s.rollRate) + Math.abs(s.pitchRate) < 0.001 &&
    s.impact < 0.003
  ) {
    return { car: resultCar, suspension: restingSuspension(supports) };
  }
  return { car: resultCar, suspension: s };
}
