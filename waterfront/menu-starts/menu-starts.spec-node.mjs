// The start is picked as the page opens, and the loading picture is that street (pick.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cityStarts } from '../city-dispatch.mjs';
import { PLAYER_CARS } from '../player-car.mjs';
import { DEFAULT_START, OPENING_START, NEIGHBORHOOD_STARTS, OWN_START, STILL_STARTS, WATERFRONT_STARTS, pickStart, startLook, startName, startStill } from './pick.mjs';

const q = (s) => new URLSearchParams(s);

test('a page with no chosen start begins on the first race\'s grid, and at Marina Green when the opening race is off', () => {
  assert.equal(DEFAULT_START, 'marina');
  for (let i = 0; i < 5; i++) assert.deepEqual(pickStart(q('')), { id: OPENING_START, chosen: false, opening: true });
  assert.deepEqual(pickStart(q('weather=night')), { id: OPENING_START, chosen: false, opening: true });
  assert.deepEqual(pickStart(q('opening=0')), { id: 'marina', chosen: false });
  assert.deepEqual(pickStart(q('perf=1')), { id: 'marina', chosen: false });
  assert.deepEqual(pickStart(q('perf=1&opening=1')), { id: OPENING_START, chosen: false, opening: true });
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

test('the loading picture: day or night for the default start, none for any other start', () => {
  assert.equal(startLook('night'), 'night'); assert.equal(startLook('blue-hour'), 'night');
  for (const w of ['clear', 'morning', 'dusk', 'fog']) assert.equal(startLook(w), 'day');
  assert.equal(startStill('marina', 'night'), 'marina-night.webp');
  assert.equal(startStill(OPENING_START, 'clear'), 'race-grid-day.webp');
  assert.equal(startStill('castro', 'night'), null);
  assert.equal(startStill('district-excelsior', 'clear'), null);
  const dir = fileURLToPath(new URL('./stills/', import.meta.url));
  const page = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  for (const car of PLAYER_CARS) for (const id of STILL_STARTS) for (const w of ['clear', 'night']) {
    const file = startStill(id, w, car);
    assert.ok(existsSync(dir + file), file);
    assert.ok(page.includes(`./stills/${file}`), file + ' is shipped');
  }
  assert.match(page, /startStill\(startPick\.id, weather, playerCar\(params\)\)/, 'the picture shows the car the player drives');
});

test('the page sets the picture before the game loads, and no longer shows Marina Boulevard for every start', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/id="loading-view"[^>]*src=/.test(html), 'no fixed picture');
  assert.ok(html.indexOf('./menu-starts/index.js') > 0 && html.indexOf('./menu-starts/index.js') < html.indexOf('./main.js'));
});
