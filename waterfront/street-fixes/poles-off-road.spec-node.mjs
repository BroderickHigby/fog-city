// node --test waterfront/street-fixes/poles-off-road.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRaceCity } from '../race/field-table.mjs';
import { prepareStreetDetail } from '../world.mjs';
import { CLEARED_STREETS, clearPolesOffRoad, createPoleCheck } from './poles-off-road.mjs';

const street = (name, points, widthM = 10) => ({ name, widthM, kind: 'residential', points });

test('a pole in a street or on a strip between two streets stands in the road; one on a corner does not', () => {
  // A and B cross at (0, 0); C runs beside A 11.5 m further south, so the strip between their curbs is 1.5 m wide.
  const check = createPoleCheck({ edges: [street('A', [[-100, 0], [100, 0]]), street('B', [[0, -100], [0, 100]]), street('C', [[20, 11.5], [100, 11.5]])] });
  assert.equal(check(50, 3)?.why, 'street');
  assert.equal(check(50, 5.75)?.why, 'sliver');
  assert.deepEqual(check(50, 5.75)?.streets.sort(), ['A', 'C']);
  assert.equal(check(5.5, 5.5), null, 'the corner of A and B is a sidewalk');
  assert.equal(check(-50, 6), null, 'beside A with nothing past it');
});

test('no signal pole, stop sign or street-name post stands in the road on Market Street (issue 733)', async () => {
  const { roads } = await loadRaceCity(), J = (f) => JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url), 'utf8'));
  const detail = prepareStreetDetail({ markings: J('street-markings.json'), furniture: J('street-furniture.json'), signs: J('street-signs.json') });
  const cleared = clearPolesOffRoad(detail, roads), check = createPoleCheck(roads), names = new Set(CLEARED_STREETS);
  const ids = cleared.removed.map((r) => r.id);
  // (2026-12-28: the Duboce Avenue pole stood on the asphalt where Duboce runs into Market by Dolores Street, and stopped a car)
  assert.ok(ids.includes('sig:n30758000:c4984000'), 'the pole by Dolores Street');
  assert.ok(ids.length >= 15 && ids.length <= 25, 'poles taken off Market ' + ids.length);
  const left = [...cleared.furniture.signals, ...cleared.furniture.stopSigns, ...cleared.signs.corners].filter((p) => check(p.x, p.z)?.streets.some((n) => names.has(n)));
  assert.deepEqual(left.map((p) => p.id), []);
  // only those: every other pole of the city stays as it was
  const before = detail.furniture.signals.length + detail.furniture.stopSigns.length + detail.signs.corners.length;
  assert.equal(cleared.furniture.signals.length + cleared.furniture.stopSigns.length + cleared.signs.corners.length, before - ids.length);
});

test('the game takes them out of what it draws and of what a car hits', () => {
  const world = readFileSync(new URL('../world.mjs', import.meta.url), 'utf8');
  assert.match(world, /\{ furniture, signs \} = clearPolesOffRoad\(detail, roads\)/);
  assert.ok(world.indexOf('clearPolesOffRoad(detail, roads)') < world.indexOf('propsFromStreetDetail({ furniture'));
});
