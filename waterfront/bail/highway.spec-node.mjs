// Out of a moving car where the highway goes through a hill or over another road (../highway): the driver tumbles and
// stands up on that road, not on the hill over the tunnel and not on the street under the bridge.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DT } from '../../src/sim/contract.ts';
import { circleBlockedBand, meshGroundHeight, surfaceHeight } from '../../src/sim/world.ts';
import { DECK, TUNNEL, highwayLevel, highwayLines } from '../highway/index.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { createDive, throwWay, velocityOf } from './bail.mjs';
import { J } from './points.mjs';
import { floorUnder } from './things.mjs';

const { world } = await loadRaceCity(), ground = (x, z) => meshGroundHeight(world, x, z);
const height = floorUnder({ walk: (x, z, y) => surfaceHeight(world, x, z, y), ground, tires: () => 0, level: highwayLevel });
const wall = (x, z, y) => circleBlockedBand(world, x, z, 0.25, y + 0.6, y + 1.6); // (as ../on-foot.js has it)
// (stations are 5 m apart: room for the longest tumble before the tunnel or the bridge ends)
const AHEAD = 20, EVERY = 6;

for (const [kind, name] of [[TUNNEL, 'a tunnel'], [DECK, 'a bridge']]) test(`out of a moving car in or on ${name}: the driver tumbles and stands on the road`, () => {
  let places = 0;
  const off = [];
  for (const { id, at } of highwayLines()) for (let i = 1; i + AHEAD < at.length; i += EVERY) {
    if (!at.slice(i - 1, i + AHEAD).every((p) => p[8] === kind)) continue;
    const [x, z, y] = at[i], [nx, nz] = at[i + 1], heading = Math.atan2(nx - x, -(nz - z));
    // (only where another height is there to be mistaken for the road)
    if (Math.abs(ground(x, z) - y) < 3) continue;
    places++;
    for (const mph of [20, 60]) for (const how of ['dive', 'throw']) {
      const car = { x, y, z, heading, speed: mph / 2.237, lateral: 0, vy: 0, grounded: true };
      const dive = createDive(car, { height, wall, things: () => [] }, { how, fly: how === 'throw' ? throwWay(car, velocityOf(car), () => true) : null });
      const road = (px, pz) => at.reduce((best, p) => (Math.hypot(p[0] - px, p[1] - pz) < Math.hypot(best[0] - px, best[1] - pz) ? p : best))[2];
      let high = 0;
      for (let n = 0; dive.phase !== 'done' && n < 900; n++) { dive.step(DT); const hip = dive.joints()[J.hipL]; high = Math.max(high, Math.abs(hip[1] - road(hip[0], hip[2]))); }
      const end = dive.at(), inHill = kind === TUNNEL;
      // (from a bridge at speed he can go over the rail: then he stands on the ground below)
      const wrong = Math.min(Math.abs(end.y - road(end.x, end.z)), inHill ? Infinity : Math.abs(end.y - ground(end.x, end.z)));
      if (dive.phase !== 'done' || wrong > 0.6 || inHill && high > 4) off.push(`${id} ${i * 5} m, ${how} at ${mph} mph: ends ${wrong.toFixed(1)} m off the road, ${high.toFixed(1)} m on the way`);
    }
  }
  assert.ok(places >= 3, places + ' places');
  assert.deepEqual(off, []);
});
