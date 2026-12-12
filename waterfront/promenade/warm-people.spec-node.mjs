import assert from 'node:assert/strict';
import test from 'node:test';
import { CrowdHumans } from '../../src/render/crowd-humans.ts';
import { PLAYER_DODGE_FILE } from '../../src/render/player-body.ts';
import { makeCurbs } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { openingRigFiles } from '../load-time/opening-rigs.mjs';
import { RIDER_FILES, riderFileFor } from '../occupants/index.js';
import { loadRaceCity } from '../race/field-table.mjs';
import { openingGrid } from '../sticky/index.js';
import { createCrowd } from './crowd.mjs';
import { warmPeople } from './warm-people.mjs';

const { world, roads, route, ground } = await loadRaceCity();
const curbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
const grid = openingGrid(roads);
const car = { ...grid, speed: 0, y: ground(grid.x, grid.z) };
const desktop = 1420 / 860, portrait = 390 / 844;

test('the first Ferry view advances only the two visible rigs, sharing ordinary pending preloads', () => {
  const state = createCrowd(route, world, curbs);
  const requests = [];
  const humans = new CrowdHumans(file => {
    requests.push([file, openingRigFiles.has(file)]);
    return new Promise(() => {});
  }, false, RIDER_FILES, { stream: true });
  warmPeople(state, car, humans, 64, desktop);
  // IDs 0 and 1 are closer to the taxi but outside the picture.
  assert.deepEqual(requests, [[riderFileFor(61), true], [riderFileFor(60), true]]);
  assert.ok(openingRigFiles.has(PLAYER_DODGE_FILE));
  for (const w of state.people) {
    if (!w.jog && Math.hypot(w.x - car.x, w.z - car.z) < 93) humans.preload(w.id);
  }
  assert.equal(requests.length, new Set(requests.map(([file]) => file)).size);
  assert.equal(requests.filter(([, early]) => early).length, 2);
  assert.ok(requests.length > 2);
  humans.dispose();
});

test('portrait and Low select their own visible people and leave unseen rigs queued', () => {
  const high = createCrowd(route, world, curbs);
  const low = createCrowd(route, world, curbs, { density: .62 });
  function picks(state, near, aspect) {
    const ids = [];
    warmPeople(state, car, { preload: id => ids.push(id) }, near, aspect);
    return ids;
  }
  assert.equal(riderFileFor(21), riderFileFor(32));
  assert.deepEqual(picks(high, 64, portrait), [21, 31]);
  assert.deepEqual(picks(low, 43, desktop), [43]);
  assert.deepEqual(picks(low, 43, portrait), []);
  assert.equal(openingRigFiles.size, 0);
});
