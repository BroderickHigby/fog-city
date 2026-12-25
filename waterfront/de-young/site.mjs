// What the museum's own tests ask about it (inside.spec-node.mjs), read from its plan.
import plan from './plan.json' with { type: 'json' };
import { meshGroundHeight } from '../../src/sim/world.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { deYoung, WAYS } from './house.mjs';

const { world } = await loadRaceCity();
export const { toWorld, toPlan } = deYoung, deYoungWorld = deYoung.footWorld;
export const OUTLINE = plan.skin, OUTLINE_UP = plan.skinUp, WINDOWS = plan.windows, TOUR = plan.tour, APPROACH = [[-14.3, -52], [-14.3, -40]];
export const DOOR = { at: plan.door.at, floorY: meshGroundHeight(world, deYoung.at.x, deYoung.at.z) };
export const STAIR = { foot: [plan.stair.from[0] - 1, plan.stair.from[1]], head: [plan.stair.to[0] + 1, plan.stair.to[1]], bottom: plan.stair.from[2], top: plan.stair.to[2] };
export const LIFT = { stops: plan.lift };
export const ROOMS = [
  ...plan.rooms.map((r) => ({ id: r.id, outline: r.ring, floor: r.floor, ceiling: r.ceiling, middle: r.middle, byLift: Boolean(r.lift) })),
  ...WAYS.map((w, i) => ({ id: w.id, outline: plan.ways[i].between[0] === 'door' ? plan.ways[i].ring.map(([u, v]) => [u, v < -24.5 ? v - .05 : v]) : w.ring, floor: w.floor, ceiling: w.floor + w.height, way: true })),
];
