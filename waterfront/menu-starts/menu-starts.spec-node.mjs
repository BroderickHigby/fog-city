// The start is picked as the page opens, and one poster stands in front of all of them (pick.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cityStarts } from '../city-dispatch.mjs';
import { DEFAULT_START, OPENING_START, NEIGHBORHOOD_STARTS, OWN_START, WATERFRONT_STARTS, pickStart, posterSize, startName } from './pick.mjs';

const q = (s) => new URLSearchParams(s);

test('a page with no chosen start begins on the first race\'s grid, and at Marina Green when the opening race is off', () => {
  assert.equal(DEFAULT_START, 'marina');
  for (let i = 0; i < 5; i++) assert.deepEqual(pickStart(q('')), { id: OPENING_START, chosen: false, opening: true, race: 'ferry' });
  assert.deepEqual(pickStart(q('weather=night')), { id: OPENING_START, chosen: false, opening: true, race: 'ferry' });
  assert.deepEqual(pickStart(q('opening=0')), { id: 'marina', chosen: false });
  assert.deepEqual(pickStart(q('perf=1')), { id: 'marina', chosen: false });
  assert.deepEqual(pickStart(q('perf=1&opening=1')), { id: OPENING_START, chosen: false, opening: true, race: 'ferry' });
  assert.ok(startName(OPENING_START));
});

test('a chosen start is kept, and a sight, photo or race-feel URL picks nothing', () => {
  assert.deepEqual(pickStart(q('view=castro')), { id: 'castro', chosen: true });
  assert.deepEqual(pickStart(q('view=district-excelsior')), { id: 'district-excelsior', chosen: true });
  for (const key of OWN_START) assert.equal(pickStart(q(key + '=x')), null);
});

test('the neighborhood names are the dispatch planner\'s, and the menu\'s starts have names', () => {
  for (const [id, name] of Object.entries(NEIGHBORHOOD_STARTS)) assert.equal(cityStarts[id]?.[0], name, id);
  assert.equal(startName(DEFAULT_START), 'Marina Green');
  assert.equal(startName('fort-point'), WATERFRONT_STARTS['fort-point']);
  assert.equal(startName('district-excelsior'), null);
});

test('phones get the smaller poster, held either way; tablets, laptops and a screen that names no size the wide one', () => {
  const size = (w, h) => posterSize(Math.min(w, h));
  for (const [w, h] of [[402, 874], [874, 402], [375, 667], [440, 956], [412, 915]]) assert.equal(size(w, h), 'phone');
  for (const [w, h] of [[744, 1133], [1024, 1366], [1440, 900], [2560, 1440], [0, 0]]) assert.equal(size(w, h), 'wide');
});

test('the page sets the poster before the game loads', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('./menu-starts/index.js') > 0 && html.indexOf('./menu-starts/index.js') < html.indexOf('./main.js'));
});
