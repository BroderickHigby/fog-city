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

test('the two opening motion requests start together, are shared and can retry a missed clip', async () => {
  const { promenadeBytes } = await import('./warm-people.mjs');
  const { MIXAMO_DODGE_FILE } = await import('../../src/render/player-body.ts');
  const requested = [];
  const bytes = promenadeBytes(async path => {
    requested.push(path);
    if (path === MIXAMO_DODGE_FILE && requested.length === 2) throw new Error('offline');
    return new Uint8Array([9]);
  });
  const first = bytes(PLAYER_DODGE_FILE);
  const failed = bytes(MIXAMO_DODGE_FILE);
  assert.deepEqual(requested, [PLAYER_DODGE_FILE, MIXAMO_DODGE_FILE]);
  assert.equal(bytes(PLAYER_DODGE_FILE), first);
  assert.equal(bytes(MIXAMO_DODGE_FILE), failed);
  await assert.rejects(failed, /offline/);
  assert.equal((await bytes(MIXAMO_DODGE_FILE))[0], 9);
  assert.equal(requested.length, 3);
  assert.notEqual(bytes('other.glb'), bytes('other.glb'));
});

test('only the two on-screen bodies are given time before the first draw, with a hard fallback', async () => {
  const { firstPeople } = await import('./warm-people.mjs');
  const state = createCrowd(route, world, curbs);
  const pending = [];
  const humans = {preload: () => new Promise(resolve => pending.push(resolve))};
  const { ids, ready } = warmPeople(state, car, humans, 64, desktop);
  assert.deepEqual(ids, [61,60]);
  assert.equal(pending.length, 2);
  let shown = false;
  const showing = firstPeople(ready, 1000).then(() => { shown = true; });
  pending[1]();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(shown, false);
  pending[0]();
  await showing;
  assert.equal(shown, true);
  await firstPeople(new Promise(() => {}), 1);
  await firstPeople(undefined);
});
