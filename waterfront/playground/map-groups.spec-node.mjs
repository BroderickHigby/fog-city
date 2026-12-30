// The city map's four chips: every kind and layer belongs to one, and a chip shows or hides its whole group.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_GROUPS, groupOf, chipOn, toggleGroup } from './map-groups.mjs';
import { KINDS } from './challenges.mjs';

test('four chips, named in a word each', () => {
  assert.deepEqual(MAP_GROUPS.map((g) => g.label), ['Missions', 'Races', 'Jobs', 'Explore']);
  for (const g of MAP_GROUPS) assert.match(g.label, /^\S+$/);
});

test('every kind of the playground has a chip, and a layer nobody named goes to Explore', () => {
  for (const id of Object.keys(KINDS)) assert.ok(MAP_GROUPS.some((g) => g.id === groupOf(id)), id);
  assert.equal(groupOf('mission'), 'missions');
  assert.equal(groupOf('trial'), 'races');
  assert.equal(groupOf('delivery'), 'jobs');
  assert.equal(groupOf('loops-gigs'), 'jobs');
  assert.equal(groupOf('photo'), 'explore');
  assert.equal(groupOf('some-new-layer'), 'explore');
});

test('a chip is on while all of its group is shown; a press turns the whole group off, or all of it on', () => {
  const ids = ['mission', 'trial', 'drift', 'delivery', 'photo'];
  const filter = new Set(ids);
  assert.equal(chipOn('races', filter, ids), true);
  toggleGroup('races', filter, ids);
  assert.deepEqual([...filter].sort(), ['delivery', 'mission', 'photo']);
  assert.equal(chipOn('races', filter, ids), false);
  filter.add('trial'); // (one shown from the key below: the chip is still off, and a press shows the rest)
  assert.equal(chipOn('races', filter, ids), false);
  toggleGroup('races', filter, ids);
  assert.ok(filter.has('trial') && filter.has('drift'));
});

test('a group with nothing on the map has no chip', () => {
  assert.equal(chipOn('jobs', new Set(), ['mission']), null);
});
