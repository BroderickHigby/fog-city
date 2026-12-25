import * as T from 'three';
import { circleBlockedBand, meshGroundHeight } from '../src/sim/world.ts';
import { boomRoom } from './chase-room.mjs';

/** How fast the view follows the player's own look (mouse, finger, right stick), per second: 90 % of it in a tenth of a second. */
const OWN_LOOK_RATE = 24;
/** The view that shows what is on the car (follow.near): so long a boom (m), so narrow a view (degrees), at any speed. */
const NEAR = Object.freeze({ boom: 4.7, fov: 52 });
/** The view with cars all round the player's (follow.high): so far back and so high (m), also when the car stands (at speed the camera trails
 *  by itself), and at least `road` over the road under it, on a street that goes down too. It stands over a car on the bumper; only one whose
 *  roof comes closer than `clear` to its height (a truck, a streetcar, a car in the air) still brings it in. */
const HIGH = Object.freeze({ boom: 8, rise: 3, road: 2.9, clear: 0.6 });

export function createChase(camera, world) {
  const aim = new T.Vector3(),
    wanted = new T.Vector3(),
    focus = new T.Vector3();
  let yaw = 0,
    eyeHeight = 0,
    ready = false,
    orbitYaw = 0,
    orbitPitch = 0,
    room = Infinity,
    withCar = 0; // (0 to 1: how much of the car's own way the camera goes along with at once)
  const carAt = { x: 0, z: 0 };
  // Boom length and height scales and the aim height over the car: a low sports car sets a lower rig.
  const rig = { boom: 1, rise: 1, aim: 1.43 };
  let shut = false; // (follow.beside: something stands in the view from the side)
  /** The boom at `speed`, looked round by `pitch`: how far back it reaches and how high it ends over the car's feet. */
  function boomFor(speed, pitch, on = 0, kick = 0) {
    // (a race spreads the FOV and boom range over 0 to 54 m/s; a boost adds 0.6 m of boom)
    const t = Math.min(1, Math.abs(speed) / (43 + 11 * on));
    const upright = Math.max(0, 1.35 - camera.aspect) * 2.65, far = (5.3 + 2.45 * t + upright) * rig.boom + 0.6 * kick, rise = (2.06 + t * 0.50 * (1 - follow.near)) * rig.rise;
    const boom = far + (Math.min(far, NEAR.boom) - far) * follow.near + Math.max(0, HIGH.boom + upright - Math.abs(speed) / 12 - far) * follow.high;
    return { t, back: boom * Math.cos(pitch), rise: rise + Math.max(0, HIGH.rise + upright * .3 - rise) * follow.high + boom * Math.sin(pitch) };
  }
  /**
   * Its point r metres from the car's middle, on the far side of the compass bearing `bearing`. Close in it goes up, over the car's own
   * roof and over what its long tail carries: with a rival on the bumper it stood among the rockets on the rear deck, 2 m back and 1.3 m up.
   */
  const boomPoint = (car, bearing, { back, rise }, r) => {
    const long = Math.abs(Math.cos(bearing - car.heading)), over = Math.min(1.04, Math.max(0, 1.8 + 1.2 * long - r) * 0.8);
    return { x: car.x - Math.sin(bearing) * r, z: car.z + Math.cos(bearing) * r, y: eyeHeight + 1.25 + ((rise - 1.25) * r) / back + over };
  };
  /** The first of its points (m) that is in a wall, or Infinity. */
  function wallOn(at, back) {
    for (let r = 0.65; r < back; r += 0.45) { const p = at(r); if (circleBlockedBand(world, p.x, p.z, 0.22, p.y - 0.2, p.y + 0.2)) return r; }
    return Infinity;
  }
  function follow(car, dt, reset = false, bodyLift = 0, look) {
    if (reset || !ready) {
      yaw = car.heading;
      eyeHeight = car.y;
      orbitYaw = 0;
      orbitPitch = 0;
      room = Infinity;
      ready = false;
    }
    // Race Dax (waterfront/race/fx.js sets follow.race in a race): a blend `on`, the boost kick,
    // the drift follow and a small shake. Render time only; null outside a race.
    const race = follow.race;
    const on = race?.on ?? 0, drifting = (race?.drift ?? 0) * on;
    // At speed the view follows a little of the direction of travel during
    // a slide, leaving the player enough road to choose the recovery line.
    // (in a race drift: 0.6 of it, up to 0.45 rad)
    const drift =
      car.speed > 4 ? T.MathUtils.clamp(Math.atan2(car.lateral ?? 0, car.speed) * (0.32 + 0.28 * drifting), -0.22 - 0.23 * drifting, 0.22 + 0.23 * drifting) : 0;
    // (a long race drift: the camera follows the velocity a little more, race.swing rad: drift-visuals/camera.mjs)
    const targetYaw = car.heading + drift + (race?.swing ?? 0) * on;
    const delta = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
    yaw += delta * (1 - Math.exp(-dt * (car.speed < 0 ? 3.6 : 6.4)));
    eyeHeight = T.MathUtils.damp(eyeHeight, car.y + bodyLift * 0.62, 7, dt);
    // (the player's own look has one short delay: the camera goes round the car with it at once, not a second time behind it)
    const own = Boolean(look?.userLooking) && !look.subject, lookRate = own ? OWN_LOOK_RATE : 14;
    const yawWas = orbitYaw, pitchWas = orbitPitch, orbitDelta = (look?.yaw ?? 0) - orbitYaw;
    orbitYaw += Math.atan2(Math.sin(orbitDelta), Math.cos(orbitDelta)) * -Math.expm1(-dt * lookRate);
    orbitPitch = T.MathUtils.damp(orbitPitch, look?.pitch ?? 0, lookRate, dt);
    // (follow.kick: the same kick outside a race, when a mission pushes the car)
    const kick = ((race?.kick ?? 0) * on + (follow.kick ?? 0)) * (race?.reduced ? 0.5 : 1);
    const boom = boomFor(car.speed, orbitPitch, on, kick), { t, back } = boom;
    const fx = Math.sin(yaw + orbitYaw),
      fz = -Math.cos(yaw + orbitYaw);
    if (follow.high > 0.01) boom.rise += Math.max(0, meshGroundHeight(world, car.x - fx * back, car.z - fz * back) + HIGH.road - eyeHeight - boom.rise) * follow.high;
    const rise = boom.rise;
    const at = (r) => boomPoint(car, yaw + orbitYaw, boom, r);
    wanted.set(car.x - fx * back, eyeHeight + rise, car.z - fz * back);
    // (a race drift slides the camera a little to the outside of the turn: race.slide metres right)
    if (race?.slide) { wanted.x += -fz * race.slide; wanted.z += fx * race.slide; }
    // Pull the boom in before a wall can sit between the camera and the cab.
    const wall = wallOn(at, back);
    if (wall < back) wanted.copy(at(Math.max(0.5, wall - 0.48)));
    // The same for a car behind (chase-room.mjs): in at once, and out again at 3 m/s, because traffic comes and goes.
    // (at speed the camera trails its place by a twelfth of the speed, 2 m at 55 mph, and that put it into the rival on the
    // bumper: the boom is looked at as far back as the camera trails, and while a car is there it moves with the player's car)
    const cars = follow.high > 0.5 ? follow.cars.filter((c) => c.y + c.height > eyeHeight + rise - HIGH.clear) : follow.cars;
    const trails = Math.abs(car.speed) / 12, free = boomRoom(cars, (r) => (r > back ? { ...at(r), y: at(back).y } : at(r)), back + trails);
    room = Math.min(free, room + 3 * dt);
    if (room < Math.min(wall - 0.48, back)) wanted.copy(at(room));
    withCar = reset || !ready ? 0 : T.MathUtils.damp(withCar, free < back + trails ? 1 : 0, free < back + trails ? 14 : 3, dt);
    wanted.y = Math.max(wanted.y, meshGroundHeight(world, wanted.x, wanted.z) + 0.55);
    const aheadFor = (pitch) => (10.5 + on * 0.2 * Math.abs(car.speed)) * Math.max(0.25, Math.cos(pitch * 1.6));
    if (look?.subject) {
      const [right, height, rear] = look.subject;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      focus.set(car.x + right * cos - rear * sin, eyeHeight + height, car.z + right * sin + rear * cos);
    } else {
      // (a race looks further ahead: 10.5 m + 0.2 s of travel)
      const ahead = aheadFor(orbitPitch);
      focus.set(car.x + fx * ahead, eyeHeight + rig.aim, car.z + fz * ahead);
    }
    if (!ready) {
      camera.position.copy(wanted);
      aim.copy(focus);
      ready = true;
    } else {
      if (own && wall >= back && room >= back) {
        const was = boomFor(car.speed, pitchWas, on, kick), wx = Math.sin(yaw + yawWas), wz = -Math.cos(yaw + yawWas);
        camera.position.x += wx * was.back - fx * back; camera.position.z += wz * was.back - fz * back;
        camera.position.y += rise - was.rise;
        const aheadWas = aheadFor(pitchWas), aheadIs = aheadFor(orbitPitch);
        aim.x += fx * aheadIs - wx * aheadWas; aim.z += fz * aheadIs - wz * aheadWas;
      }
      if (withCar > 1e-3) { camera.position.x += (car.x - carAt.x) * withCar; camera.position.z += (car.z - carAt.z) * withCar; }
      camera.position.lerp(wanted, -Math.expm1(-dt * 12));
      aim.lerp(focus, -Math.expm1(-dt * 11));
    }
    carAt.x = car.x; carAt.z = car.z;
    const wide = 56 + t * 11 + 7 * kick + (race?.fov ?? 0) * on, fov = wide + (NEAR.fov - wide) * follow.near;
    if (Math.abs(fov - camera.fov) > 0.03) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(aim);
    if (race?.shake) {
      // (an angle, in degrees: 0.15 above 40 m/s, 0.3 on a boost)
      const a = (race.shake * Math.PI) / 180, s = race.seconds ?? 0;
      camera.rotateZ(a * Math.sin(s * 37.1) * 0.7);
      camera.rotateX(a * Math.sin(s * 29.3 + 1.7) * 0.5);
    }
  }
  follow.rig = rig;
  /** 0 to 1: how far the camera has come up to the car, to show what is on it. Still from behind, and the road stays in view (main.js sets it). */
  follow.near = 0;
  /** 0 to 1: how far it has gone up and back, to show the cars that are all round the player's own (a chase; main.js sets it too). */
  follow.high = 0;
  // The cars near the player's own (chase-room.mjs carsAmong): main.js sets them each tick.
  follow.cars = [];
  /**
   * The view from the side (`hint`: { yaw, pitch }) on a rider who gets in or out, or null where a car at the curb or a
   * wall leaves the camera under 3.5 m: then the view stays behind the car until that rider is done (`hint` null).
   */
  follow.beside = (car, hint) => {
    if (!hint) { shut = false; return null; }
    const boom = boomFor(car.speed, hint.pitch), at = (r) => boomPoint(car, car.heading + hint.yaw, boom, r);
    shut ||= Math.min(boomRoom(follow.cars, at, boom.back), wallOn(at, boom.back) - 0.48) < 3.5;
    return shut ? null : hint;
  };
  return follow;
}
