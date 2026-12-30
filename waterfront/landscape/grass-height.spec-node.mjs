// On grass the wheels sit on the drawn turf (drive notes 2026-11-29, item 2): measured in the game
// before the fix, a wheel on grass sat 0.22 to 0.27 m under the drawn lawn at Marina Green, Fort Mason,
// the Panhandle, Alamo Square and Golden Gate Park (meadow was -0.174 m).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../../src/sim/car.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { createDrivingSurface, rollingResistance, surfaceHeight, GRASS_RIPPLE } from './driving-surface.mjs';
import { roadDistance } from '../wet-pavement/road-distance.js';

// The lifts of the drawn lawns over the ground, read from the game (raycasts, drive-fixes grass probe):
// street lawns (src/render/grass.ts) +0.02, the coastal turf (landscape/ground.js) +0.045, the Alamo
// Square ground +0.07, the Panhandle lawn and Golden Gate Park +0.075.
const DRAWN = { street: 0.02, coastal: 0.045, alamo: 0.07, panhandle: 0.075 };
const lawn = createDrivingSurface({ edges: [] }, { grass: [{ id: 'lawn', kind: 'lawn', rings: [[0, 0, 60, 0, 60, 60, 0, 60]] }] });

test('a wheel on grass is within 5 cm of every drawn lawn, never under the ground, and only a little below the taller turf', () => {
  let lo = Infinity, hi = -Infinity;
  for (let x = 1; x < 59; x += 0.37) for (let z = 1; z < 59; z += 0.41) {
    assert.equal(lawn.kind(x, z), 'meadow');
    const h = lawn.height(x, z);
    lo = Math.min(lo, h); hi = Math.max(hi, h);
  }
  assert.ok(lo >= 0, 'never under the ground: ' + lo);
  for (const [name, lift] of Object.entries(DRAWN)) assert.ok(Math.abs(GRASS_RIPPLE.height - lift) <= 0.05, name);
  assert.ok(hi - lo <= 2 * GRASS_RIPPLE.amplitude + 1e-9 && hi - lo > GRASS_RIPPLE.amplitude, 'a low ripple: ' + (hi - lo));
  assert.equal(surfaceHeight('pavement', 3, 4), 0);
});

test('the car on grass rides the turf: the springs carry it up to the lawn, the soft-ground grip and drag stay', () => {
  const car = { ...makeCar(30, 30, 0, 0), speed: 15 };
  const supports = wheelSupports(car, lawn.height);
  for (const h of supports) assert.ok(h > 0 && h < 0.075, 'wheel at ' + h);
  const turf = lawn.sample(car, restingSuspension(supports), () => 0);
  assert.ok(turf.grip > 0.6 && turf.grip < 0.75 && turf.soft === 1 && turf.drag > 0.4);
  assert.ok(rollingResistance(car, turf, 1 / 60).speed < car.speed, 'grass still slows the car');
});

test("the tires' list of the streets tells the people where a carriageway is, as the road graph does", () => {
  const roads = { edges: [{ points: [[0, 0], [100, 0]], widthM: 10 }, { points: [[50, 0], [50, 80]], widthM: 7 }] };
  const { onRoad } = createDrivingSurface(roads, { grass: [] }), distance = roadDistance(roads, 1);
  for (let x = -20; x <= 120; x += 1.7) for (let z = -20; z <= 100; z += 1.3) assert.equal(onRoad(x, z), distance(x, z) === 0, `at ${x}, ${z}`);
  assert.ok(onRoad(20, 4.9) && !onRoad(20, 5.1) && onRoad(53.4, 60) && !onRoad(53.6, 60));
});
