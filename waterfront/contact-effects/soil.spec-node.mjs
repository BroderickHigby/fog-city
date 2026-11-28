import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../../src/sim/car.ts';
import { restingSuspension } from '../suspension.mjs';
import { tireFeedback } from '../tire-feedback.mjs';
import { tireContactLimits } from '../landscape/driving-surface.mjs';
import { createSoil, soilEmission } from './soil.mjs';

const ground = () => 0;
const meadow = ['meadow', 'meadow', 'meadow', 'meadow'];
const rest = restingSuspension();
function drive(car, suspension, surfaces, input, ticks = 60) {
  const soil = createSoil(ground);
  const limits = tireContactLimits(car, suspension, surfaces, 0);
  for (let t = 0; t < ticks; t++)
    soil.tick(tireFeedback(car, suspension, input.brake ?? 0, 0, surfaces, { ...limits, ...input }), 1 / 60);
  return soil;
}

test('turf under a rolling tyre lifts clippings and blades, and the tyre needs load and travel', () => {
  const rolling = drive({ ...makeCar(0, 0, 0), speed: 8 }, rest, meadow, { throttle: 0 });
  const info = rolling.info();
  assert(info.clippings > 10 && info.blades > 5, JSON.stringify(info));
  for (const [car, susp, surfaces] of [
    [{ ...makeCar(0, 0, 0), speed: 0 }, rest, meadow],
    [{ ...makeCar(0, 0, 0), speed: 8, grounded: false }, rest, meadow],
    [{ ...makeCar(0, 0, 0), speed: 8 }, rest, ['pavement', 'pavement', 'pavement', 'pavement']],
  ])
    assert.equal(drive(car, susp, surfaces, { throttle: 1 }).info().emitted, 0);
});

test('earth comes from a tyre that shears the turf: hard drive, a slide or a locked wheel', () => {
  const car = { ...makeCar(0, 0, 0), speed: 6 };
  const cruise = drive(car, rest, meadow, { throttle: 0 }).info().earth;
  const kickdown = drive(car, rest, meadow, { throttle: 1, kickdown: true }).info().earth;
  const slide = drive({ ...car, lateral: 3.5 }, rest, meadow, { throttle: 0 }).info().earth;
  assert(cruise < 3, 'a rolling tyre leaves the soil: ' + cruise);
  assert(kickdown > 20, 'wheelspin throws earth: ' + kickdown);
  assert(slide > 20, 'a sideways slide throws earth: ' + slide);
  // Sand and marsh give earth-coloured grains, never grass.
  const sand = drive({ ...car, lateral: 3.5 }, rest, ['sand', 'sand', 'sand', 'sand'], { throttle: 0 }).info();
  assert(sand.earth > 20 && sand.blades === 0 && sand.clippings === 0);
});

test('each wheel throws only from its own measured contact', () => {
  // Left wheels on turf, right on pavement; the rear right lifted off the ground.
  const surfaces = ['meadow', 'pavement', 'meadow', 'pavement'];
  const susp = { ...rest, normalLoad: [1, 1, 0, 1] };
  const soil = drive({ ...makeCar(0, 0, 0), speed: 6, lateral: 3 }, susp, surfaces, { throttle: 1, kickdown: true });
  const wheels = new Set(soil.particles.filter(Boolean).map((p) => p.wheel));
  assert.deepEqual([...wheels], [0]);
});

test('wheelspin throws earth back from the tyre, a slide throws it the way the tread slides', () => {
  // Heading north (-z): driving forward pushes the soil south (+z).
  // The tread carries soil with the cab and flings it back off the rear of the tyre.
  const spin = drive({ ...makeCar(0, 0, 0), speed: 2 }, rest, meadow, { throttle: 1, kickdown: true }, 6);
  const earth = spin.particles.filter((p) => p?.kind === 'earth' && !p.resting);
  assert(earth.length > 0);
  assert(earth.every((p) => p.vz > -2), 'slower forward than the cab');
  assert(earth.reduce((sum, p) => sum + p.vz, 0) / earth.length > 0.3, 'a rooster tail goes back over the ground');
  const slide = drive({ ...makeCar(0, 0, 0), speed: 3, lateral: 4 }, rest, meadow, { throttle: 0 }, 6);
  const sideways = slide.particles.filter((p) => p?.kind === 'earth' && !p.resting);
  assert(sideways.length && sideways.every((p) => p.vx > 0), 'a slide to the right throws soil right (east)');
});

test('debris falls, lands on the ground, rests, then fades; the pool is deterministic and bounded', () => {
  const patches = tireFeedback({ ...makeCar(0, 0, 0), speed: 9, lateral: 3 }, rest, 0, 0, meadow);
  const run = () => {
    const soil = createSoil(ground, { capacity: 200 });
    for (let t = 0; t < 120; t++) soil.tick(patches, 1 / 60);
    return soil;
  };
  const a = run(),
    b = run();
  assert.deepEqual(
    a.particles.map((p) => p && [p.x, p.y, p.z]),
    b.particles.map((p) => p && [p.x, p.y, p.z]),
  );
  assert(a.particles.filter(Boolean).length <= 200);
  assert(a.particles.some((p) => p?.resting && Math.abs(p.y) < 0.03));
  for (let t = 0; t < 60 * 14; t++) a.tick([], 1 / 60);
  assert.equal(a.particles.filter(Boolean).length, 0);
  assert.deepEqual(soilEmission({ ...patches[0], vx: 0, vz: 0 }), { clippings: 0, blades: 0, earth: 0, rolling: 0 });
});
