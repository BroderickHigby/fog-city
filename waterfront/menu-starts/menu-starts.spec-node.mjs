// The start is picked as the page opens, and the loading picture is that street (pick.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cityStarts } from '../city-dispatch.mjs';
import { PLAYER_CARS } from '../player-car.mjs';
import { DEFAULT_START, OPENING_START, NEIGHBORHOOD_STARTS, OWN_START, STILL_LOOKS, STILL_STARTS, WATERFRONT_STARTS, loadingStill, pickStart, startLook, startName, startStill, stillSize } from './pick.mjs';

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

test('the loading picture: day, night or golden hour for the default starts, none for any other start', () => {
  assert.equal(startLook('night'), 'night'); assert.equal(startLook('blue-hour'), 'night');
  for (const w of ['clear', 'morning', 'dusk', 'fog']) assert.equal(startLook(w), 'day');
  assert.equal(startLook('golden'), 'golden');
  for (const w of ['clear', 'night', 'golden']) assert.ok(STILL_LOOKS.includes(startLook(w)));
  assert.equal(startStill('marina', 'night'), 'marina-night.webp');
  assert.equal(startStill(OPENING_START, 'clear'), 'race-grid-day.webp');
  assert.equal(startStill(OPENING_START, 'clear', 'phone'), 'race-grid-day.phone.webp');
  assert.equal(startStill('castro', 'night'), null);
  assert.equal(startStill('district-excelsior', 'clear', 'phone'), null);
  const dir = fileURLToPath(new URL('./stills/', import.meta.url));
  const page = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  for (const car of PLAYER_CARS) for (const id of STILL_STARTS) for (const w of ['clear', 'night', 'golden']) for (const size of ['wide', 'phone']) {
    const file = startStill(id, w, size, car);
    assert.ok(existsSync(dir + file), file);
    assert.ok(page.includes(`./stills/${file}`), file + ' is shipped');
  }
  assert.equal(startStill(OPENING_START, 'clear', 'phone', 'foschia-spider'), 'race-grid-foschia-spider-day.phone.webp');
  assert.match(page, /\(startPick\.id, weather, stillSize\(.*\), playerCar\(params\)\)/, 'the picture shows the car the player drives');
});

test('every start of the menu loads behind a picture: its own, or the first race’s street in the same light', () => {
  const dir = fileURLToPath(new URL('./stills/', import.meta.url)), starts = [OPENING_START, ...Object.keys(WATERFRONT_STARTS), ...Object.keys(NEIGHBORHOOD_STARTS), 'district-excelsior'];
  assert.ok(starts.length > 18);
  for (const id of starts) for (const w of ['clear', 'night', 'golden']) for (const size of ['wide', 'phone']) for (const car of PLAYER_CARS) {
    const file = loadingStill(id, w, size, car);
    assert.equal(file, startStill(STILL_STARTS.includes(id) ? id : OPENING_START, w, size, car), id);
    assert.ok(existsSync(dir + file), file);
  }
  // (only where the picture stands alone: a menu that names Castro Street never stands on another street)
  const page = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(page, /const alone = params\.get\('loadingPhoto'\) !== '0' && doc\.getElementById\('play-assets'\);/);
  assert.match(page, /\(alone \? loadingStill : startStill\)\(startPick\.id/);
});

test('phones get the smaller picture, held either way; tablets, laptops and a screen that names no size the wide one', () => {
  const size = (w, h) => stillSize(Math.min(w, h));
  for (const [w, h] of [[402, 874], [874, 402], [375, 667], [440, 956], [412, 915]]) assert.equal(size(w, h), 'phone');
  for (const [w, h] of [[744, 1133], [1024, 1366], [1440, 900], [2560, 1440], [0, 0]]) assert.equal(size(w, h), 'wide');
});

test('the page sets the picture before the game loads, and no longer shows Marina Boulevard for every start', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/id="loading-view"[^>]*src=/.test(html), 'no fixed picture');
  assert.ok(html.indexOf('./menu-starts/index.js') > 0 && html.indexOf('./menu-starts/index.js') < html.indexOf('./main.js'));
});
