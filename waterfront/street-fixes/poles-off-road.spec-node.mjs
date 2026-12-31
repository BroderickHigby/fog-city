// node --test waterfront/street-fixes/poles-off-road.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRaceCity } from '../race/field-table.mjs';
import { prepareStreetDetail } from '../world.mjs';
import { clearPolesOffRoad, createIslandCheck, createPoleCheck, poleCheckSteps } from './poles-off-road.mjs';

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

test('the streets go into the grid a thousand at a time, and the check answers as one that was made at once (issue 507)', () => {
  // (a street tells its width each time that a piece of it is laid)
  let laid = 0;
  const edges = Array.from({ length: 3500 }, (_, i) => Object.defineProperty(street('S' + i, [[i * 30, 0], [i * 30, 40]]), 'widthM', { get: () => { laid++; return 10; } }));
  const steps = poleCheckSteps({ edges }), each = [];
  let step;
  do { const before = laid; step = steps.next(); each.push(laid - before); } while (!step.done);
  assert.deepEqual(each, [1000, 1000, 1000, 500]);
  const atOnce = createPoleCheck({ edges });
  for (let i = 0; i < 3500; i += 7) for (const x of [i * 30, i * 30 + 4, i * 30 + 15]) assert.deepEqual(step.value(x, 20), atOnce(x, 20));
  assert.equal(step.value(3000 * 30, 20)?.why, 'street');
});

test('no signal pole, stop sign or street-name post stands in the road on Market Street (issue 733)', async () => {
  const { roads } = await loadRaceCity(), J = (f) => JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url), 'utf8'));
  const detail = prepareStreetDetail({ markings: J('street-markings.json'), furniture: J('street-furniture.json'), signs: J('street-signs.json') });
  const cleared = clearPolesOffRoad(detail, roads, ['Market St']), check = createPoleCheck(roads), names = new Set(['Market St']);
  const ids = cleared.removed.map((r) => r.id);
  // (2026-12-28: the Duboce Avenue pole stood on the asphalt where Duboce runs into Market by Dolores Street, and stopped a car)
  assert.ok(ids.includes('sig:n30758000:c4984000'), 'the pole by Dolores Street');
  assert.ok(ids.length >= 20 && ids.length <= 30, 'poles taken off Market ' + ids.length);
  const left = [...cleared.furniture.signals, ...cleared.furniture.stopSigns, ...cleared.signs.corners].filter((p) => check(p.x, p.z)?.streets.some((n) => names.has(n)));
  assert.deepEqual(left.map((p) => p.id), []);
  // only those: every other pole of the city stays as it was
  const before = detail.furniture.signals.length + detail.furniture.stopSigns.length + detail.signs.corners.length;
  assert.equal(cleared.furniture.signals.length + cleared.furniture.stopSigns.length + cleared.signs.corners.length, before - ids.length);
});

test('no pole or post stands on the asphalt anywhere in the city, but those on a built island stay (issue 753)', async () => {
  const { roads } = await loadRaceCity(), J = (f) => JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url), 'utf8'));
  const detail = prepareStreetDetail({ markings: J('street-markings.json'), furniture: J('street-furniture.json'), signs: J('street-signs.json') });
  const cleared = clearPolesOffRoad(detail, roads), check = createPoleCheck(roads), island = createIslandCheck();
  const all = (d) => [...d.furniture.signals, ...d.furniture.stopSigns, ...d.signs.corners];
  // (2026-12-29: 740 of 23,990 poles and posts stood in a street or on a paved strip between two; none on an island)
  assert.ok(cleared.removed.length >= 700 && cleared.removed.length <= 780, 'taken out ' + cleared.removed.length);
  assert.ok(cleared.removed.some((r) => r.id === 'sig:n30758000:c4984000'), 'Market Street at Dolores is among them');
  assert.deepEqual(all(cleared).filter((p) => check(p.x, p.z) && !island(p.x, p.z)).map((p) => p.id), []);
  assert.equal(all(cleared).length, all(detail).length - cleared.removed.length);
  // every pole away from a road stays where it was
  const kept = new Set(all(cleared).map((p) => p.id));
  assert.deepEqual(all(detail).filter((p) => !check(p.x, p.z) && !kept.has(p.id)).map((p) => p.id), []);
  // a pole on Marina Boulevard's island is kept even though the check would find it between the two carriageways
  const [b] = (await import('../marina-boulevard/median.mjs')).medianBlocks().filter((m) => m.island);
  assert.ok(island(...b.at(b.length / 2, 0)), 'the middle of an island block');
});

test('the game takes them out of what it draws and of what a car hits', () => {
  const world = readFileSync(new URL('../world.mjs', import.meta.url), 'utf8');
  assert.match(world, /\{ furniture, signs \} = yield\* clearPolesSteps\(detail, roads\)/);
  const hits = world.indexOf('packedPropsSteps({ furniture'); // (what a car can hit is packed from the furniture and the signs that are left)
  assert.ok(hits > 0 && world.indexOf('clearPolesSteps(detail, roads)') < hits);
  assert.match(world.slice(hits, world.indexOf('\n', hits)), /signs \}\)/);
});

test('the renderer fills in no signal head for a pole that was taken out of the road', async () => {
  const { supplementalSignals } = await import('../../src/render/signal-placement.ts');
  const roads = { nodes: [{ id: 'n0', x: 0, z: 0 }, { id: 'n1', x: -200, z: 0 }],
    edges: [{ id: 'a', a: 'n1', b: 'n0', name: 'Market St', kind: 'arterial', widthM: 14, lanes: 3, oneway: true, points: [[-200, 0], [0, 0]] }] };
  const controls = new Map([['n0', { node: 'n0', approaches: new Map([['a', 0]]) }]]);
  assert.equal(supplementalSignals([], { roads, controls, ground: () => 5 }).signals.length, 1, 'a missing head is filled in');
  assert.equal(supplementalSignals([], { roads, controls, ground: () => 5, takenOut: new Set(['sig:n0:a']) }).signals.length, 0, 'but not for one taken out');
  // (its first try stood the new head beside the old place: on the same asphalt, where the junction is paved past the curb lines)
  const city = readFileSync(new URL('../city.js', import.meta.url), 'utf8');
  assert.match(city, /takenOut:TAKEN_OUT/);
});
