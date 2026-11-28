import { ContactShadows } from '../src/render/contact-shadows.ts';
import { PlayerBodies } from '../src/render/player-body.ts';
import { carBox } from '../src/sim/car.ts';
import { FOOT, canEnterCar, exitSpot, jumpFoot, makeFoot, stepFoot } from '../src/sim/foot.ts';
import { resolveCircleAll } from '../src/sim/collide.ts';
import { segmentCrossesWall } from '../src/sim/boundary.ts';
import { ROOF_STEP_M, circleBlockedBand, segmentBlocked, surfaceHeight } from '../src/sim/world.ts';
import { createPassengerHandoff } from './boarding/handoff.mjs';
import { DRIVER_ID } from './driver-door/script.mjs';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { DRIVER_FILE } from './occupants/index.js';

export function createOnFoot(scene, world, shadows, obstaclesAt, pavement, supportHeight) {
  let walker = null;
  const contact = new ContactShadows(1);
  scene.add(contact.mesh);
  let bodies = null;
  let loading = false;
  // The walking body starts in the pose the driver left the car in, and the driver getting in
  // starts from the walking body's last drawn pose (waterfront/driver-door).
  const handoff = createPassengerHandoff();
  const bytes = async path => {
    const response = await fetch(CITY_ASSET_ROOT + path);
    if (!response.ok) throw Error('Unable to load ' + path);
    return new Uint8Array(await response.arrayBuffer());
  };
  function loadBody() {
    if (bodies || loading) return;
    loading = true;
    PlayerBodies.load(bytes, shadows, DRIVER_FILE, { compactCrowd: true }).then(result => {
      bodies = result;
      // Preserve an airborne stride or fall. On a planted stance query the same floor
      // as the simulation at each shoe instead of assuming the body root is a flat plane.
      bodies.setSupportHeight((x,y,z)=>walker?.grounded ? supportHeight(x,z,y) : undefined);
      scene.add(bodies.group);
    }).catch(error => console.warn('Walking avatar unavailable', error)).finally(() => { loading = false; });
  }
  function obstacles(point, car) {
    const circles = [];
    const boxes = new Map();
    for (const circle of obstaclesAt(point)) {
      const body = circle.body;
      if (body?.box) boxes.set(body.key, { x: body.x, z: body.z, ...body.box });
      else circles.push(circle);
    }
    return { boxes: [carBox(car), ...boxes.values()], circles };
  }
  // The test src/sim/foot.ts exitSpot() runs for each of its four spots, for one circle of
  // radius r at a world point beside `car`: the ground there is at the car's level, no building
  // or wall is in the way from the car to it, and no vehicle, prop or person overlaps it.
  // `ownCar`: the car's own body counts too. Returns the ground's height, or null when blocked.
  function freeAt(car, x, z, r, ownCar) {
    pavement.prepare(car.x, car.z);
    const terrain = surfaceHeight(world, x, z, car.y), deck = supportHeight?.(x, z, car.y);
    const height = deck != null && deck <= car.y + ROOF_STEP_M ? Math.max(terrain, deck) : terrain;
    if (Math.abs(car.y - height) > FOOT.height * .65) return null;
    const band = { bottom: height + ROOF_STEP_M, top: height + FOOT.height };
    if (circleBlockedBand(world, x, z, r, band.bottom, band.top)) return null;
    if (segmentBlocked(world, car.x, car.z, x, z, band)) return null;
    if (segmentCrossesWall(world.walls, car.x, car.z, x, z)) return null;
    const { boxes, circles } = obstacles({ x, z }, car);
    if (resolveCircleAll(world, x, z, r, ownCar ? boxes : boxes.slice(1), circles, x, z, band).hit) return null;
    return height;
  }
  return {
    get player() { return walker; },
    /** The walking body has loaded (it loads on the first exit). */
    get ready() { return Boolean(bodies); },
    handoff,
    preload: loadBody,
    /** waterfront/driver-door: is a circle at a world point beside the parked `car` free of buildings, vehicles and people? */
    clearAt(car, x, z, r) { return freeAt(car, x, z, r, false) !== null; },
    /** A walker's state at a world point beside `car`, or null when it cannot stand there. */
    standAt(car, x, z, heading) {
      const y = freeAt(car, x, z, FOOT.radius, true);
      return y === null ? null : makeFoot(x, y, z, heading);
    },
    /** Walking begins at `foot` (a walker's state): the end of the driver's door sequence. */
    begin(foot) { walker = { ...foot }; loadBody(); },
    get visible() { return Boolean(walker && bodies); },
    canEnter(car) { return walker && canEnterCar(world, car, walker.x, walker.z, walker.y); },
    leave(car) {
      if (!car.grounded || Math.hypot(car.speed, car.lateral) > 0.4) return false;
      const { boxes, circles } = obstacles(car, car);
      pavement.prepare(car.x,car.z);
      walker = exitSpot(world, car, boxes, circles, null, supportHeight);
      if (walker) loadBody();
      return Boolean(walker);
    },
    enter() { walker = null; },
    jump() { if (walker) walker = jumpFoot(walker); },
    step(input, car, pace) {
      pavement.prepare(walker.x,walker.z);
      const { boxes, circles } = obstacles(walker, car);
      // The shared pedestrian simulation defaults to a jog. Use a strolling pace to explore the street.
      // (`pace`: the walk to the driver's door sets its own share of the jog.)
      const cadence = pace ?? (input.brake > .5 ? .78 : .52);
      walker = stepFoot(world, walker, { ...input, throttle:input.throttle * cadence }, boxes, circles, supportHeight);
    },
    draw(dt) {
      if (!bodies) return;
      bodies.begin();
      contact.begin();
      if (walker) {
        const { x, y, z, heading, speed } = walker;
        bodies.add('taxi-driver', x, y, z, heading, speed, dt);
        // Optional: a body set without rootOf (a test stub) skips the pose handoff.
        handoff.walker(DRIVER_ID, bodies.rootOf?.('taxi-driver'), dt);
        if(walker.grounded)contact.add(x,y,z,heading,.65,.47);
      }
      bodies.end();
      contact.end();
    },
  };
}
