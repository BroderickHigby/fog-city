import * as T from 'three';
import { circleBlockedBand, meshGroundHeight } from '../src/sim/world.ts';

export function createChase(camera, world) {
  const aim = new T.Vector3(),
    wanted = new T.Vector3(),
    focus = new T.Vector3();
  let yaw = 0,
    eyeHeight = 0,
    ready = false,
    orbitYaw = 0,
    orbitPitch = 0;
  // Boom length and height scales and the aim height over the car: a low sports car sets a lower rig.
  const rig = { boom: 1, rise: 1, aim: 1.43 };
  function follow(car, dt, reset = false, bodyLift = 0, look) {
    if (reset || !ready) {
      yaw = car.heading;
      eyeHeight = car.y;
      orbitYaw = 0;
      orbitPitch = 0;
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
    const orbitDelta = (look?.yaw ?? 0) - orbitYaw;
    orbitYaw += Math.atan2(Math.sin(orbitDelta), Math.cos(orbitDelta)) * -Math.expm1(-dt * 14);
    orbitPitch = T.MathUtils.damp(orbitPitch, look?.pitch ?? 0, 14, dt);
    // (a race spreads the FOV and boom range over 0 to 54 m/s; a boost adds 0.6 m of boom)
    const t = Math.min(1, Math.abs(car.speed) / (43 + 11 * on));
    const kick = (race?.kick ?? 0) * on * (race?.reduced ? 0.5 : 1);
    const boom = (5.3 + 2.45 * t + Math.max(0, 1.35 - camera.aspect) * 2.65) * rig.boom + 0.6 * kick;
    const back = boom * Math.cos(orbitPitch),
      rise = (2.06 + t * 0.50) * rig.rise + boom * Math.sin(orbitPitch);
    const fx = Math.sin(yaw + orbitYaw),
      fz = -Math.cos(yaw + orbitYaw);
    wanted.set(car.x - fx * back, eyeHeight + rise, car.z - fz * back);
    // (a race drift slides the camera a little to the outside of the turn: race.slide metres right)
    if (race?.slide) { wanted.x += -fz * race.slide; wanted.z += fx * race.slide; }
    // Pull the boom in before a wall can sit between the camera and the cab.
    for (let r = 0.65; r < back; r += 0.45) {
      const x = car.x - fx * r,
        z = car.z - fz * r,
        y = eyeHeight + 1.25 + ((rise - 1.25) * r) / back;
      if (circleBlockedBand(world, x, z, 0.22, y - 0.2, y + 0.2)) {
        wanted.set(car.x - fx * Math.max(0.5, r - 0.48), y, car.z - fz * Math.max(0.5, r - 0.48));
        break;
      }
    }
    wanted.y = Math.max(wanted.y, meshGroundHeight(world, wanted.x, wanted.z) + 0.55);
    if (look?.subject) {
      const [right, height, rear] = look.subject;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      focus.set(car.x + right * cos - rear * sin, eyeHeight + height, car.z + right * sin + rear * cos);
    } else {
      // (a race looks further ahead: 10.5 m + 0.2 s of travel)
      const ahead = (10.5 + on * 0.2 * Math.abs(car.speed)) * Math.max(0.25, Math.cos(orbitPitch * 1.6));
      focus.set(car.x + fx * ahead, eyeHeight + rig.aim, car.z + fz * ahead);
    }
    if (!ready) {
      camera.position.copy(wanted);
      aim.copy(focus);
      ready = true;
    } else {
      camera.position.lerp(wanted, -Math.expm1(-dt * 12));
      aim.lerp(focus, -Math.expm1(-dt * 11));
    }
    const fov = 56 + t * 11 + 7 * kick + (race?.fov ?? 0) * on;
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
  return follow;
}
