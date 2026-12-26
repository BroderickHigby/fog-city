import assert from 'node:assert/strict';
import test from 'node:test';
import { arcLengths } from '../marine-drive/corridor.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { driveStreet } from './road-drive.mjs';
import { onGround } from './road-level.mjs';

const city = await loadRaceCity();

test('a car that stops on any street gets away again under its own power, both ways', () => {
  const held = [], walls = [];
  let runs = 0;
  for (const e of city.roads.edges) {
    const length = arcLengths(e.points).at(-1);
    if (!onGround(e) || length < 12) continue;
    for (const back of e.oneway ? [false] : [false, true]) {
      const r = driveStreet(city, e, { back, from: length / 2, start: 0, stop: 15, ticks: 480 });
      runs++;
      if (r.whole || r.away > 8) continue;
      // (in an alley no wider than the car's turn the test driver, who never backs up, can press on a house wall)
      (r.walls ? walls : held).push(`${e.name} ${e.id} ${back ? 'back' : ''} at (${Math.round(r.x)}, ${Math.round(r.z)}): ${r.away.toFixed(1)} m`);
    }
  }
  assert.ok(runs > 25000, 'runs ' + runs);
  assert.deepEqual(held, [], 'held by the road');
  assert.ok(walls.length <= 185, `${walls.length} held by a wall:\n${walls.join('\n')}`);
});
