// The visionOS drive: the web game's own car step on an exported slice of the city. This file is
// glue only. Every rule comes from the game's modules: the tyre limits, car step and springs
// (waterfront/race/car-step.mjs over src/sim/car.ts), the ground and collisions (src/sim/world.ts,
// collide.ts), the route and its kerbs (waterfront/route.mjs, curbs.mjs, embarcadero/curbs.mjs),
// the driving surface (waterfront/landscape/driving-surface.mjs), the knock-over props
// (waterfront/breakable-props.mjs), the course progress and put-back (waterfront/race/course.mjs),
// keyboard steering (waterfront/keyboard-steering.mjs), the Ride Along driver (waterfront/journey.mjs
// tourInput) and the body pose (waterfront/driving-pose.mjs).
//
// It runs unchanged in Node (visionos/tests) and, bundled by visionos/tools/build-core.mjs, in
// JavaScriptCore inside the visionOS app (visionos/FogCityVision/DriveCore.swift). Pure: no
// three.js, no DOM, no clock, no Math.random.
import { DT, SIM_VERSION } from '../../src/sim/contract.ts';
import { CAR } from '../../src/sim/car.ts';
import { propsNear } from '../../src/sim/props.ts';
import { makeRoute } from '../../waterfront/route.mjs';
import { makeCurbs, CURB_HEIGHT } from '../../waterfront/curbs.mjs';
import { trimJunctionCurbs } from '../../waterfront/embarcadero/curbs.mjs';
import { createDrivingSurface } from '../../waterfront/landscape/driving-surface.mjs';
import { carLimits, stepCarBody, hitClosing } from '../../waterfront/race/car-step.mjs';
import { restingSuspension, wheelSupports } from '../../waterfront/suspension.mjs';
import { collisionJolt } from '../../waterfront/contact-effects/jolt.mjs';
import { createBreakableProps } from '../../waterfront/breakable-props.mjs';
import { drivingPose, createBodyFilter } from '../../waterfront/driving-pose.mjs';
import { stepPowertrain, powertrainFor } from '../../waterfront/car-sound.mjs';
import { driveMix, CHORD } from '../../waterfront/drive-sound.mjs';
import { vehiclePose } from '../../waterfront/vehicle-ground.mjs';
import { crossingBlend } from '../../waterfront/soma-streets/crossing.mjs';
import { keyboardSteering } from '../../waterfront/keyboard-steering.mjs';
import { tourInput } from '../../waterfront/journey.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { COURSE, createProgress, advanceProgress, wrongWay, respawnPose, rejoinProgress, respawnSpeed, createHelp, stepHelp, upright, RESPAWN } from '../../waterfront/race/course.mjs';
import { crashReset } from '../../waterfront/race/crash-view.js';
import { makeCar } from '../../src/sim/car.ts';
import { restoreWorld, checkSlice } from './slice-world.mjs';

export const CORE_VERSION = 1;

/**
 * The game's own controller and keyboard mapping (waterfront/main.js manualInput), for the
 * standard gamepad layout and the keyboard's digital pedals and steering. Mirrored here because
 * main.js keeps it inline; visionos/tests/drift-guard.spec-node.mjs fails when main.js changes it.
 */
export const MANUAL = Object.freeze({
  /** Left stick dead zone, rescaled to full travel past it. */
  stickDeadZone: 0.1,
  /** A digital pedal ramps to full in 1 / pedalRate seconds. */
  pedalRate: 5.5,
  /** Digital steering is eased: steer * (easeBase + easeGain * |steer|). */
  easeBase: 0.62,
  easeGain: 0.38,
  /** A trigger counts as the hand brake above this (main.js: pad.buttons[5].value > .5). */
  handbrakeOn: 0.5,
});

/**
 * Fields of a packed frame (DriveCore.swift reads them by index; the test checks this list against
 * the Swift file). Angles in radians, compass headings (clockwise from north, -z), metres, m/s.
 */
export const FRAME_FIELDS = Object.freeze([
  'tick', 'x', 'y', 'z', 'heading', 'pitch', 'roll', 'speed', 'lateral', 'yawRate', 'steer',
  'grounded', 'hits', 'impactSpeed', 'bodyOffset', 'bodyPitch', 'bodyRoll',
  'wheel0', 'wheel1', 'wheel2', 'wheel3',
  'routeS', 'routeD', 'routeDist', 'best', 'finished', 'wrongWay', 'offer', 'rejoinIn', 'recoveries',
  'toppled', 'hitSpeed', 'kerb', 'soft', 'tumble', 'throttle', 'steerInput',
  'torque', 'humHz', 'humGain', 'tyreGain', 'tyreCutoff', 'toneCutoff',
]);

/** The drive hum's chord (waterfront/drive-sound.mjs): [frequency ratio, level] over humHz. */
export const HUM_CHORD = CHORD;

/**
 * Fields of a packed render pose (renderPacked), as waterfront/vehicle.js places the cab: the chassis
 * at (x, y, z) turned YXZ by (pitch, -heading, -roll), the sprung body inside it raised by
 * springOffset and turned XYZ by (springPitch, 0, springRoll). wheel0..3: hub travel (m, FL FR RL RR).
 */
export const POSE_FIELDS = Object.freeze([
  'x', 'y', 'z', 'heading', 'pitch', 'roll', 'springOffset', 'springPitch', 'springRoll',
  'steer', 'speed', 'grounded', 'wheel0', 'wheel1', 'wheel2', 'wheel3', 'tumble',
]);
const OFFERS = { off: 1, stuck: 2 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

/**
 * `source`: a slice (object or JSON text). `options.context` ({ world, roads, route, lawns, curbs }),
 * for tests: drive the same slice's course on the game's whole loaded city instead.
 */
export function createDriveCore(source, options = {}) {
  const slice = checkSlice(typeof source === 'string' ? JSON.parse(source) : source);
  const def = slice.drive;
  const context = options.context ?? null;
  const world = context?.world ?? restoreWorld(slice);
  const roads = context?.roads ?? slice.roads;
  const route = context?.route ?? makeRoute(slice.itinerary);
  // The route's kerbs as the game builds them (world.mjs waterfrontCurbs: makeCurbs, then the
  // Embarcadero's junction trims).
  const curbs = context?.curbs ?? trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
  const surface = createDrivingSurface(roads, context?.lawns ?? slice.lawns);
  // The tyre's height over the ground (main.js tireHeight, its street branch): a kerb, else the surface.
  const tireHeight = (x, z) => curbs.contact(x, z) || surface.height(x, z);
  const wetness = finite(options.wetness, 0);

  // Knock-over props: the game's rules; the app draws the fall (events).
  let events = [];
  let toppled = 0;
  const fallView = {
    topple(prop, nx, nz) {
      toppled++;
      events.push({ type: 'topple', id: prop.id, kind: prop.kind, x: prop.x, z: prop.z, nx, nz });
      return true;
    },
    reset() {},
  };
  const breakables = createBreakableProps(fallView);
  breakables.attach(fallView);
  function obstaclesNear(car) {
    // (roadside.js nearby: the props within 9 m, each as the breakable-props obstacle)
    breakables.begin();
    const out = [];
    for (const prop of propsNear(world, car.x, car.z, 9)) {
      const obstacle = breakables.obstacle(prop, car);
      if (obstacle) out.push(obstacle);
    }
    return out;
  }

  // The opening race's grid slot (exported from waterfront/sticky openingGrid), else the course's start lane.
  const startPose = () => def.grid ?? route.at(def.start, route.lane(def.start) + def.slot);
  // (the assisted driver pulls up at the kerb a few metres past the finish line)
  const finishStop = (() => {
    const p = route.at(def.finish + 5, route.lane(def.finish + 5) + 1.6);
    return { x: p.x, z: p.z, s: p.s, heading: p.heading };
  })();

  let car, previousCar, suspension, previousSuspension, progress, help, tick, recoveries, keySteer, keyPedal;
  let lastInput = { throttle: 0, steer: 0, brake: 0, actions: 0 };
  let engine = null, hum = driveMix(0, 0);
  let speedHistory = [];
  let hitSpeed = 0;
  const bodyFilter = createBodyFilter();

  function place(pose, speed = 0) {
    // (main.js: makeCar on the road's ground, journey.mjs spawnCab and roadGround)
    car = { ...makeCar(pose.x, pose.z, pose.heading, roadGround(world, pose.x, pose.z)), speed };
    previousCar = car;
    suspension = restingSuspension(wheelSupports(car, tireHeight));
    previousSuspension = suspension;
    bodyFilter.reset();
  }

  function reset() {
    tick = 0;
    recoveries = 0;
    keySteer = 0;
    keyPedal = 0;
    speedHistory = [];
    events = [];
    toppled = 0;
    breakables.reset();
    progress = createProgress(def.start);
    help = createHelp();
    engine = null;
    hum = driveMix(0, 0);
    place(startPose());
    hitSpeed = 0;
  }

  /** Put the car back on the course (the race's R: course.mjs respawnPose), rolling. */
  function recover(rolling = true) {
    const pose = respawnPose(route, progress);
    const speed = rolling ? respawnSpeed(speedHistory[0] ?? car.speed) : 0;
    place(pose, Math.min(speed, 12));
    progress = rejoinProgress(progress, pose);
    help = createHelp();
    recoveries++;
    speedHistory = [];
    events.push({ type: 'recover', x: car.x, z: car.z, heading: car.heading, s: pose.s });
  }

  /** One sim tick (DT) with the game's manual controls: throttle -1..1 (below 0 brakes, then reverses), steer -1..1, handbrake 0..1. */
  function step(raw = {}) {
    const handbrake = clamp(finite(raw.handbrake), 0, 1);
    const input = {
      throttle: clamp(finite(raw.throttle), -1, 1),
      steer: clamp(finite(raw.steer), -1, 1),
      brake: handbrake,
      actions: 0,
      ...(raw.kickdown ? { kickdown: true } : {}),
    };
    lastInput = input;
    const before = car;
    previousCar = car;
    previousSuspension = suspension;
    // (main.js step: the road feel, the tyre limits, the car body, the collision jolt)
    const roadFeel = surface.sample(car, suspension, curbs.contact);
    const limits = carLimits(car, suspension, roadFeel.wheels, wetness, {
      manual: true, handbrake: handbrake > MANUAL.handbrakeOn, kickdown: Boolean(input.kickdown),
    });
    const contacts = [];
    const obstacles = obstaclesNear(car);
    const result = stepCarBody({ world, car, input, obstacles, contacts, suspension, limits, roadFeel, tireHeight, dt: DT, player: true });
    car = result.car;
    suspension = collisionJolt(result.suspension, before, result.advanced, contacts, DT);
    breakables.update(contacts);
    // (main.js step: the powertrain the drive sound follows; the taxi is electric, drive-sound.mjs hums with it)
    const braking = input.brake > 0.03 || (Math.abs(before.speed) >= 0.05 && before.speed * input.throttle < 0);
    engine = stepPowertrain(engine, powertrainFor(null), car.speed, braking ? 0 : input.throttle, DT, {
      wetness, soft: roadFeel.soft,
      load: car.grounded ? (suspension.normalLoad ?? [1, 1, 1, 1]).reduce((sum, n) => sum + Math.min(1, n), 0) / 4 : 0,
      boost: limits.race?.thrust > 0 ? 1 : 0, drift: limits.race?.drift && !limits.race.drift.exit ? 1 : 0,
    }, Boolean(limits.kickdown));
    hum = driveMix(engine.speed, engine.torque ?? engine.throttle ?? 0);
    hitSpeed = hitClosing(before, result.advanced, contacts);
    if (hitSpeed > 0.5) events.push({ type: 'hit', speed: hitSpeed, x: car.x, z: car.z, wall: contacts.length === 0 });
    if (result.advanced.grounded && before.grounded === false && (result.advanced.landingSpeed ?? 0) > 2)
      events.push({ type: 'land', speed: result.advanced.landingSpeed });
    tick++;
    speedHistory.push(car.speed);
    if (speedHistory.length > 60) speedHistory.shift();
    // The course: progress, then the race's help: put back after 3 s off the course, or 3.5 s on
    // its side or roof. (A free drive is never put back for standing still: the race's "stuck"
    // counts only a car that is not upright here.)
    const near = route.nearest(car.x, car.z);
    progress = advanceProgress(progress, near, []);
    const up = upright(suspension);
    help = stepHelp(help, { speed: up ? Infinity : 0, dist: near.dist, upright: up }, DT);
    // (the slice holds the city only `buffer` m either side of the route: never let the car reach its edge)
    if (help.auto || crashReset(suspension) || near.dist > def.buffer * 0.7 || near.s > def.to - 20) recover(true);
    return frame();
  }

  /** The keyboard's digital controls (main.js manualInput): gas, reverse, left, right as booleans. */
  function stepDigital(keys = {}) {
    const turn = Number(Boolean(keys.right)) - Number(Boolean(keys.left));
    keySteer = keyboardSteering(keySteer, turn, car.speed, DT);
    const pedalTarget = keys.reverse ? -1 : Number(Boolean(keys.gas));
    if (keyPedal * pedalTarget < 0 || pedalTarget === 0) keyPedal = 0;
    keyPedal += Math.sign(pedalTarget - keyPedal) * Math.min(Math.abs(pedalTarget - keyPedal), DT * MANUAL.pedalRate);
    const steer = keySteer * (MANUAL.easeBase + MANUAL.easeGain * Math.abs(keySteer));
    return step({ throttle: pedalTarget ? keyPedal : 0, steer, handbrake: keys.handbrake ? 1 : 0, kickdown: keys.kickdown });
  }

  /**
   * A controller in the standard gamepad layout (main.js manualInput): stickX is axes[0], rt and lt
   * buttons[7] and [6], rb buttons[5] (the hand brake), rs buttons[11] (kickdown).
   */
  function stepPad(pad = {}) {
    const axis = finite(pad.stickX);
    const wheel = Math.abs(axis) > MANUAL.stickDeadZone ? (Math.sign(axis) * (Math.abs(axis) - MANUAL.stickDeadZone)) / (1 - MANUAL.stickDeadZone) : 0;
    return step({ throttle: finite(pad.rt) - finite(pad.lt), steer: wheel, handbrake: finite(pad.rb), kickdown: Boolean(pad.rs) });
  }

  /**
   * Assisted driving (accessibility): Ride Along's driver (journey.mjs tourInput) holds the lane and
   * takes corners; the player sets the pace. `cruise` m/s when cruising, else `gas` 0..1 lets the
   * driver go as fast as the road allows and `brake` 0..1 slows. `lane` shifts the lane (m, + right).
   */
  function assistInput({ cruise = 0, gas = 0, brake = 0, lane = 0 } = {}) {
    const near = route.nearest(car.x, car.z);
    const width = route.street(near.s).width;
    const offset = clamp(route.lane(near.s) + finite(lane), -width / 2 + 1.4, width / 2 - 1.4);
    const pace = finite(cruise) > 0 ? finite(cruise) : 17 * clamp(finite(gas), 0, 1);
    const drive = tourInput(route, car, near, finishStop, pace, offset);
    const slow = clamp(finite(brake), 0, 1);
    return {
      throttle: slow > 0 ? (car.speed > 0.5 ? -slow : 0) : pace > 0 ? drive.throttle - drive.brake : (car.speed > 0.5 ? -0.35 : 0),
      steer: drive.steer,
      handbrake: 0,
    };
  }
  const stepAssist = (options) => step(assistInput(options));

  /** The car and springs between the last two ticks, alpha 0..1, through the game's body filter (render frame `dt`). */
  function renderPose(alpha = 1, dt = DT) {
    const a = clamp(finite(alpha, 1), 0, 1);
    const p = drivingPose(previousCar, car, previousSuspension, suspension, a, null);
    const body = bodyFilter.apply(p.car, p.suspension, clamp(finite(dt, DT), 0, 0.1));
    return { car: p.car, suspension: body };
  }

  /** renderPose as the cab is drawn (vehicle.js update: placeVehicle with the crossing drop), in POSE_FIELDS order. */
  function renderPacked(alpha = 1, dt = DT) {
    const { car: c, suspension: springs } = renderPose(alpha, dt);
    const lift = 0.205 - 0.172 * crossingBlend(c.x, c.z);
    const p = vehiclePose(c, springs, null, lift);
    const s = p.springs ?? springs;
    return [c.x, p.y, c.z, c.heading, p.pitch, p.roll, s.offset ?? 0, s.pitch ?? 0, s.roll ?? 0,
      c.steer ?? 0, c.speed ?? 0, c.grounded === false ? 0 : 1,
      s.wheels?.[0] ?? 0, s.wheels?.[1] ?? 0, s.wheels?.[2] ?? 0, s.wheels?.[3] ?? 0, s.tumble ? 1 : 0].map((v) => finite(v));
  }

  function frame() {
    const near = route.nearest(car.x, car.z);
    const kerb = [0, 1, 2, 3].some((i) => (suspension.wheels?.[i] ?? 0) > CURB_HEIGHT * 0.5);
    const roadFeel = surface.sample(car, suspension, curbs.contact);
    return {
      tick, x: car.x, y: car.y, z: car.z, heading: car.heading, pitch: car.pitch, roll: car.roll,
      speed: car.speed, lateral: car.lateral, yawRate: car.yawRate, steer: car.steer,
      grounded: car.grounded ? 1 : 0, hits: car.hits, impactSpeed: car.impactSpeed,
      bodyOffset: suspension.offset, bodyPitch: suspension.pitch, bodyRoll: suspension.roll,
      wheel0: suspension.wheels[0], wheel1: suspension.wheels[1], wheel2: suspension.wheels[2], wheel3: suspension.wheels[3],
      routeS: near.s, routeD: near.d, routeDist: near.dist, best: progress.best,
      finished: progress.best >= def.finish ? 1 : 0, wrongWay: wrongWay(progress) ? 1 : 0,
      offer: OFFERS[help.offer] ?? 0, rejoinIn: help.rejoinIn ?? -1, recoveries,
      toppled, hitSpeed, kerb: kerb ? 1 : 0, soft: roadFeel.soft, tumble: suspension.tumble ? 1 : 0,
      throttle: lastInput.throttle, steerInput: lastInput.steer,
      torque: engine?.torque ?? 0, humHz: hum.rootHz, humGain: hum.tone, tyreGain: hum.tyre,
      tyreCutoff: hum.tyreCutoff, toneCutoff: hum.toneCutoff,
    };
  }

  /** A frame as numbers in FRAME_FIELDS order (cheap to read from Swift). */
  function packed() {
    const f = frame();
    return FRAME_FIELDS.map((k) => finite(f[k]));
  }

  function takeEvents() {
    const out = events;
    events = [];
    return out;
  }

  reset();
  return {
    info: () => ({
      coreVersion: CORE_VERSION, simVersion: SIM_VERSION, dt: DT, slice: slice.sliceId, sliceVersion: slice.sliceVersion,
      name: def.name, start: def.start, finish: def.finish, finishName: def.finishName, to: def.to,
      grace: RESPAWN.graceTicks, onRoute: COURSE.onRoute, maxSpeed: CAR.maxSpeed, source: slice.source,
    }),
    world, route, curbs, surface, tireHeight,
    reset, recover, step, stepDigital, stepPad, stepAssist, assistInput, renderPose, renderPacked, frame, packed, takeEvents,
    get car() { return car; },
    get suspension() { return suspension; },
    get progress() { return progress; },
    // (a car placed by a test: the same pose as spawnCab would give, or any CarState)
    placeCar(state) { car = { ...makeCar(state.x, state.z, state.heading, state.y ?? 0), ...state }; previousCar = car; suspension = restingSuspension(wheelSupports(car, tireHeight)); previousSuspension = suspension; },
  };
}
