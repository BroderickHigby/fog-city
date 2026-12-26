import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeRoute } from './route.mjs';
import { prepareWorld } from './world.mjs';
import { realTurns } from './turn-ahead.mjs';

const tile = (name) => fs.readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(tile(name));

test('Marina Boulevard goes straight on: its jogs and its new names are no turns; the corners before it are', () => {
  const { route } = prepareWorld(tile('world.colliders.bin'), json('roads.json'), json('boundary.json'));
  const on = realTurns(route);
  assert.deepEqual(on.map((t) => [t.name, t.side]), [['Mason St', -1], ['Bay St', 1], ['Laguna St', 1], ['Marina Blvd', -1]]);
});

test('a corner into another street is a turn, a bend of the same street is not', () => {
  const road = (names, end) => makeRoute({ edges: [{ name: names[0], width: 12, lanes: 2, points: [[0, 0], [0, -100]] }, { name: names[1], width: 12, lanes: 2, points: [[0, -100], end] }] });
  assert.deepEqual(realTurns(road(['A', 'B'], [100, -100])).map((t) => [Math.round(t.s), t.side, t.name]), [[100, 1, 'B']]);
  assert.deepEqual(realTurns(road(['A', 'A'], [-100, -100])).map((t) => t.side), [-1]);
  assert.equal(realTurns(road(['A', 'A'], [80, -160])).length, 0); // (53 degrees, the same street)
  assert.equal(realTurns(road(['A', 'B'], [80, -160])).length, 1);
  assert.equal(realTurns(road(['A', 'B'], [10, -200])).length, 0); // (a new name, straight on)
});
