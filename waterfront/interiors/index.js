// Every building the player can walk into: one object for main.js. A house is its numbers (houses.mjs) and its look here.
import { academyLook } from '../academy-inside/look.js';
import { cityHallLook } from '../city-hall-inside/look.js';
import { cliffHouseLook } from '../cliff-inside/look.js';
import { conservatoryLook } from '../conservatory/look.js';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { cameraRig, STREET_RIG } from './camera.mjs';
import { graceLook } from '../grace-inside/look.js';
import { palaceLook } from '../palace-inside/look.js';
import { deYoungLook } from '../de-young/look.js';
import { ferrySign } from './ferry-sign.mjs';
import { HOUSES } from './houses.mjs';
import { createInside } from './inside.js';
import { createLifts } from './lift.mjs';
import { createMarker, houseSign } from './marker.js';
import { createRoomLight } from './room-light.js';
import { fcUniforms } from '../../src/render/materials.ts';

const LOOKS = { conservatory: conservatoryLook, 'de-young': deYoungLook, 'cliff-house': cliffHouseLook, 'city-hall': cityHallLook, academy: academyLook, 'grace-cathedral': graceLook, palace: palaceLook };

export function createInteriors(scene, world, { low = false } = {}) {
  const all = HOUSES.map((house) => createInside(scene, house, LOOKS[house.id], { low, base: house.ground ?? meshGroundHeight(world, house.at.x, house.at.z) })), floors = HOUSES.map((house) => house.floor(world));
  const holds = HOUSES.map((house) => house.holds(world)), within = (p) => HOUSES[holds.findIndex((has) => has(p.x, p.y, p.z))] ?? null;
  const signs = [...HOUSES.flatMap((house) => (house.signs ?? [0]).map((k) => houseSign(house, world, k))), ferrySign(world)].map((sign) => createMarker(scene, sign)), lifts = createLifts(HOUSES.filter((house) => house.lift), world);
  const shade = { level: 0, node: null }, bodyLight = createRoomLight();
  return {
    /** The height of a house's floor or steps, or null. */
    floor(x, z, feet) { for (const floor of floors) { const y = floor(x, z, feet); if (y !== null) return y; } return null; },
    /** Door leaves a walker can touch. */
    nearby: (point) => all.flatMap((one) => one.doors.nearby(point)),
    step(dt, people) { for (const one of all) one.doors.step(dt, people); },
    /** The house a walker is in, or null. */
    within,
    /** The light of the room on the player's body, each picture. */
    lightBody: (body, player, dt) => bodyLight.update(body, Boolean(player && within(player)), fcUniforms.fcNight.value, dt),
    /** The camera behind a walker, each picture. */
    camera(rig, player, dt) { cameraRig(rig, STREET_RIG, within(player), dt); },
    /** One tick for a walker by a lift: null, or { dark: 0 to 1, foot?: where the ride puts them }. */
    ride: (dt, walker) => lifts.step(dt, walker),
    /** The dark of a lift on its way, over the picture and under the buttons. */
    dark(level) {
      if (level === shade.level) return;
      if (!shade.node) { shade.node = document.createElement('div'); shade.node.style.cssText = 'position:fixed;inset:0;background:#0b0907;pointer-events:none;z-index:1'; document.body.append(shade.node); }
      shade.level = level; shade.node.style.opacity = level; shade.node.hidden = level === 0;
    },
    update(eye) { const here = within(eye); for (const one of all) one.update(eye); for (const one of signs) one.update(eye, here); },
    within,
  };
}
