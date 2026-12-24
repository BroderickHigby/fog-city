// Every building the player can walk into: one object for main.js. A house is its numbers (houses.mjs) and its look here.
import { conservatoryLook } from '../conservatory/look.js';
import { cameraRig, STREET_RIG } from './camera.mjs';
import { HOUSES } from './houses.mjs';
import { createInside } from './inside.js';

const LOOKS = { conservatory: conservatoryLook };

export function createInteriors(scene, world, { low = false } = {}) {
  const all = HOUSES.map((house) => createInside(scene, house, LOOKS[house.id], { low })), floors = HOUSES.map((house) => house.floor(world));
  const within = (p) => HOUSES.find((house) => house.near(p.x, p.z) && house.inside(...house.toPlan(p.x, p.z))) ?? null;
  return {
    /** The height of a house's floor or steps, or null. */
    floor(x, z, feet) { for (const floor of floors) { const y = floor(x, z, feet); if (y !== null) return y; } return null; },
    /** Door leaves a walker can touch. */
    nearby: (point) => all.flatMap((one) => one.doors.nearby(point)),
    step(dt, people) { for (const one of all) one.doors.step(dt, people); },
    /** The camera behind a walker, each picture. */
    camera(rig, player, dt) { cameraRig(rig, STREET_RIG, within(player), dt); },
    update(eye) { for (const one of all) one.update(eye); },
    within,
  };
}
