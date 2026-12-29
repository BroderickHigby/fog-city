import * as T from 'three';
import { circleBlockedBand, meshGroundHeight } from '../src/sim/world.ts';
import { inBlock } from './lombard/rail.mjs';
import { boomOver, boomRoom } from './chase-room.mjs';

/** How fast the view follows the player's own look (mouse, finger, right stick), per second: 90 % of it in a tenth of a second. */
const OWN_LOOK_RATE = 24;
/** The camera stands this much (m) higher than it did until 2026-12-25, for every car: 2 feet, and with FAST.up 5 feet at 100 mph (owner:
 * "the camera needs to be about 2 feet higher ... maybe 5 feet higher when you're going fast"). */
const HIGHER = 0.61;
/** In a drift the camera goes up (m, s up, s down), so the road shows over the car (owner, 2026-12-25). */
const DRIFT_LIFT = Object.freeze({ up: 0.7, inS: 0.5, outS: 0.9 });
/** On the crooked block of Lombard St it goes up this much (m, s up, s down): the next bend lies under the car's nose. */
const BLOCK_LIFT = Object.freeze({ up: 2, inS: 1.4, outS: 1.6 });
/** The faster, the closer and the higher (owner, 2026-12-25: "camera needs to be closer and higher when going faster"): the boom at a stop and
 * what it loses at `top` m/s, the metres it goes up, how far the point it looks at goes down, and the share of the car's own way
 * ahead that the camera goes along with at once: it trailed its place by a twelfth of the speed, 4 m at 100 mph. */
const FAST = Object.freeze({ stop: 6.1, nearer: 2.2, up: 1.1, down: 2.2, top: 60, along: 0.85 });
/**
 * And the wider the view (owner, 2026-12-25: 97 mph felt like 55 to 60): `more` degrees between `from` and `to` m/s (`calm` with less motion
 * asked for), never past `most`. The camera above the car sees the road pass more slowly than a low one; the wider view gives that back and more.
 */
const WIDE = Object.freeze({ from: 9, to: 45, more: 20, calm: 2, most: 90 });
const eased = (x) => x * x * (3 - 2 * x);
/** The view that shows what is on the car (follow.near): so long a boom (m), so narrow a view (degrees), at any speed. */
const NEAR = Object.freeze({ boom: 4.7, fov: 52 });
/** The view with cars all round the player's (follow.high): so far back and at least so high (m), at any speed, and at least `road` over the
 *  road under it, on a street that goes down too. It stands over a car on the bumper; only one whose roof comes closer than `clear` to its
 *  height (a truck, a streetcar, a car in the air: it would hide the player's car) still brings it in. */
const HIGH = Object.freeze({ boom: 9, rise: 3.7, road: 3.6, clear: 1.3 });
/** And so much farther back and higher (m) for a car that stands, less of it up to `v` m/s: the others stand close about it then, and the
 *  nearest one filled a third of the picture. It comes and goes by this much a second. */
const HIGH_STILL = Object.freeze({ boom: 1, rise: 1.2, v: 9, rate: 1.4 });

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
    lift = 0, // (0 to 1: how far up it is for a drift)
    block = 0, // (and for the crooked block)
    climb = 0, // (how fast the car goes up a hill, m/s, eased)
    still = 0, // (0 to 1: how much of the view over a car that stands)
    withCar = 0; // (0 to 1: how much of the car's own way the camera goes along with at once)
  const carAt = { x: 0, y: 0, z: 0 };
  // Boom length and height scales and the aim height over the car: a low sports car sets a lower rig.
  // `fast`: closer and higher with the speed and higher in a drift (the big game's cars); without it the view of the person on foot and of the
  // phone race, which has distances of its own (phone-race/main.js), as it was until 2026-12-25.
  const rig = { boom: 1, rise: 1, aim: 1.43, fast: true };
  let shut = false; // (follow.beside: something stands in the view from the side)
  /** The boom at `speed`, looked round by `pitch`: how far back it reaches and how high it ends over the car's feet. */
  function boomFor(speed, pitch, on = 0, kick = 0, up = 0) {
    // (a driven car spreads the FOV over 0 to 62 m/s, and a boost opens it more. Owner, 2026-12-24:
    // "it just doesn't look like I'm really going fast enough": the boom used to grow with the speed, which slowed the street down as
    // much as the wider view sped it up.)
    const v = Math.abs(speed), t = Math.min(1, v / (43 + 19 * on)), fast = Math.min(1, v / FAST.top);
    const narrow = Math.max(0, 1.35 - camera.aspect) * 2.65;
    if (!rig.fast) {
      const boom = (5.3 + (2.45 - 1.65 * on) * t + narrow) * rig.boom + 1.1 * kick;
      return { t, fast: 0, back: boom * Math.cos(pitch), rise: (2.06 + t * (0.50 - 0.62 * on)) * rig.rise + boom * Math.sin(pitch) };
    }
    const far = (FAST.stop - FAST.nearer * fast + narrow) * rig.boom, over = 2.06 * rig.rise + HIGHER * (1 - follow.near) + FAST.up * fast + up;
    const high = HIGH.boom + HIGH_STILL.boom * still + narrow, above = HIGH.rise + HIGH_STILL.rise * still + narrow * .3;
    const boom = far + (Math.min(far, NEAR.boom) - far) * follow.near + Math.max(0, high - far) * follow.high;
    return { t, fast, back: boom * Math.cos(pitch), rise: over + Math.max(0, above - over) * follow.high + boom * Math.sin(pitch) };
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
    // (one height that is no number would stay in the view for good, and the sound of a footstep beside it stopped the game: it starts anew)
    if (reset || !ready || !Number.isFinite(eyeHeight + yaw + camera.position.x + camera.position.y + camera.position.z)) {
      yaw = car.heading;
      eyeHeight = car.y;
      orbitYaw = 0;
      orbitPitch = 0;
      room = Infinity;
      lift = 0;
      block = 0;
      climb = 0;
      still = 0;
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
    // (uphill the eye trailed its height by a quarter of a second: 1.5 m too low at 100 mph on a 15 % street, down behind the car. It now goes
    // up with the car; over the crest and downhill it is as it was, so it stands high there. A car in the air does not count.)
    const rises = rig.fast && ready && !reset && dt > 0 && car.grounded !== false ? Math.min(14, Math.max(0, (car.y - carAt.y) / dt)) : 0;
    climb = T.MathUtils.damp(climb, rises, 5, dt);
    eyeHeight = T.MathUtils.damp(eyeHeight, car.y + bodyLift * 0.62 + climb / 7, 7, dt);
    // (the player's own look has one short delay: the camera goes round the car with it at once, not a second time behind it)
    const own = Boolean(look?.userLooking) && !look.subject, lookRate = own ? OWN_LOOK_RATE : 14;
    const yawWas = orbitYaw, pitchWas = orbitPitch, orbitDelta = (look?.yaw ?? 0) - orbitYaw;
    orbitYaw += Math.atan2(Math.sin(orbitDelta), Math.cos(orbitDelta)) * -Math.expm1(-dt * lookRate);
    orbitPitch = T.MathUtils.damp(orbitPitch, look?.pitch ?? 0, lookRate, dt);
    // (follow.kick: the same kick outside a race, when a mission pushes the car)
    const kick = ((race?.kick ?? 0) * on + (follow.kick ?? 0)) * (race?.reduced ? 0.5 : 1);
    lift = Math.min(1, Math.max(0, lift + (rig.fast && drifting > 0.5 ? dt / DRIFT_LIFT.inS : -dt / DRIFT_LIFT.outS)));
    block = Math.min(1, Math.max(0, block + (rig.fast && inBlock(car.x, car.z) ? dt / BLOCK_LIFT.inS : -dt / BLOCK_LIFT.outS)));
    const stands = follow.high > 0.01 ? Math.max(0, 1 - Math.abs(car.speed) / HIGH_STILL.v) : 0;
    still += Math.max(-HIGH_STILL.rate * dt, Math.min(HIGH_STILL.rate * dt, stands - still));
    const stood = HIGH_STILL.rise * still;
    const up = DRIFT_LIFT.up * eased(lift) + BLOCK_LIFT.up * eased(block);
    const boom = boomFor(car.speed, orbitPitch, on, kick, up), { t, fast, back } = boom;
    const fx = Math.sin(yaw + orbitYaw),
      fz = -Math.cos(yaw + orbitYaw);
    if (follow.high > 0.01) boom.rise += Math.max(0, meshGroundHeight(world, car.x - fx * back, car.z - fz * back) + HIGH.road + stood - eyeHeight - boom.rise) * follow.high;
    const rise = boom.rise, at = (r) => boomPoint(car, yaw + orbitYaw, boom, r), carried = rig.fast ? FAST.along : 0;
    wanted.set(car.x - fx * back, eyeHeight + rise, car.z - fz * back);
    // (a race drift slides the camera a little to the outside of the turn: race.slide metres right)
    if (race?.slide) { wanted.x += -fz * race.slide; wanted.z += fx * race.slide; }
    // Pull the boom in before a wall can sit between the camera and the cab.
    const wall = wallOn(at, back);
    if (wall < back) wanted.copy(at(Math.max(0.5, wall - 0.48)));
    // The same for a car behind (chase-room.mjs): in at once, and out again at 3 m/s, because traffic comes and goes.
    // (at speed the camera trailed its place by a twelfth of the speed, 2 m at 55 mph, and that put it into the rival on the
    // bumper: the boom is looked at as far back as the camera trails, and while a car is there it moves with the player's car)
    const cars = follow.high > 0.5 ? follow.cars.filter((c) => c.y + c.height > eyeHeight + rise - stood - HIGH.clear) : follow.cars;
    const trails = (Math.abs(car.speed) * (1 - carried)) / 12, reach = back + trails, along = (r) => (r > back ? { ...at(r), y: at(back).y } : at(r)), free = boomRoom(cars, along, reach);
    // (over a car's roof it stands in no metal: it comes in at 9 m/s, not at once)
    const over = boomOver(cars, along, reach), close = Math.min(free, over) < reach;
    room = Math.min(free, over < room ? Math.max(over, Math.min(room, back) - 9 * dt) : room + 3 * dt);
    if (room < Math.min(wall - 0.48, back)) wanted.copy(at(room));
    withCar = reset || !ready ? 0 : T.MathUtils.damp(withCar, close ? 1 : 0, close ? 14 : 3, dt);
    // (in a tunnel the camera stays under the hill, and on a viaduct over the deck: World.level)
    const under = meshGroundHeight(world, wanted.x, wanted.z);
    wanted.y = Math.max(wanted.y, (world.level?.(wanted.x, wanted.z, car.y + 2, under) ?? under) + 0.55);
    const aheadFor = (pitch) => (10.5 + on * (rig.fast ? 0.06 : 0.2) * Math.abs(car.speed)) * Math.max(0.25, Math.cos(pitch * 1.6));
    if (look?.subject) {
      const [right, height, rear] = look.subject;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      focus.set(car.x + right * cos - rear * sin, eyeHeight + height, car.z + right * sin + rear * cos);
    } else {
      // (a race looks further ahead; the faster, the lower it looks, so the car stays in the picture under a higher camera)
      const ahead = aheadFor(orbitPitch);
      focus.set(car.x + fx * ahead, eyeHeight + rig.aim - FAST.down * fast, car.z + fz * ahead);
    }
    if (ready) { wanted.y += climb / 12; focus.y += climb / 11; }
    if (!ready) {
      camera.position.copy(wanted);
      aim.copy(focus);
      ready = true;
    } else {
      if (own && wall >= back && room >= back) {
        const was = boomFor(car.speed, pitchWas, on, kick, up), wx = Math.sin(yaw + yawWas), wz = -Math.cos(yaw + yawWas);
        camera.position.x += wx * was.back - fx * back; camera.position.z += wz * was.back - fz * back;
        camera.position.y += rise - was.rise;
        const aheadWas = aheadFor(pitchWas), aheadIs = aheadFor(orbitPitch);
        aim.x += fx * aheadIs - wx * aheadWas; aim.z += fz * aheadIs - wz * aheadWas;
      }
      // (ahead along the view it goes with the car; to the sides it still trails, so a turn and a drift look as they did)
      const gone = ((car.x - carAt.x) * fx + (car.z - carAt.z) * fz) * carried;
      if (gone > 0 && gone < 16) {
        aim.x += fx * gone; aim.z += fz * gone;
        camera.position.x += fx * gone * (1 - withCar); camera.position.z += fz * gone * (1 - withCar);
      }
      if (withCar > 1e-3) { camera.position.x += (car.x - carAt.x) * withCar; camera.position.z += (car.z - carAt.z) * withCar; }
      camera.position.lerp(wanted, -Math.expm1(-dt * 12));
      aim.lerp(focus, -Math.expm1(-dt * 11));
    }
    carAt.x = car.x; carAt.y = car.y; carAt.z = car.z;
    // (up to 19 degrees wider at full speed, 9 with less motion asked for; a boost opens it 9 more)
    const plain = 56 + t * (11 + (race?.reduced ? -2 : 8) * on) + 9 * kick + (race?.fov ?? 0) * on;
    const wide = Math.min(1, Math.max(0, (Math.abs(car.speed) - WIDE.from) / (WIDE.to - WIDE.from)));
    const seen = rig.fast ? Math.min(WIDE.most, plain + (race?.reduced ? WIDE.calm : WIDE.more) * wide) : plain, fov = seen + (NEAR.fov - seen) * follow.near;
    if (Math.abs(fov - camera.fov) > 0.03) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(aim);
    // (a heavy step near the car, 0 to 1: waterfront/wild)
    if (follow.jolt > 0.01) {
      const a = follow.jolt * 0.02, s = (follow.joltT = (follow.joltT ?? 0) + dt);
      camera.rotateX(a * Math.sin(s * 47)); camera.rotateZ(a * 0.6 * Math.sin(s * 39 + 1));
      follow.jolt *= Math.exp(-dt * 7);
    } else if (follow.jolt) follow.jolt = 0;
    if (race?.shake) {
      // (an angle, in degrees: fx.js cue.shake)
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
