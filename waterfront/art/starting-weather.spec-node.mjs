// LC_ALL=C node --test waterfront/art/starting-weather.spec-node.mjs
// The weather a page opens in (presets.js startingWeatherFor). Owner, 2026-12-03: "make the race start in the
// daytime"; since 2026-12-24 in golden hour. A first visit has no weather in its link and opens in it at any hour; a link's own
// weather is kept; `?weather=auto` follows San Francisco's clock.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { OPENING_WEATHER, WEATHER_CHOICES, PRESETS, sanFranciscoTimePreset, startingWeatherFor } from './presets.js';
import { startLook } from '../menu-starts/pick.mjs';

const q = (s) => new URLSearchParams(s);
/** An instant at `hour`:30 on San Francisco's clock, in winter (PST, UTC-8) or summer (PDT, UTC-7). */
const sf = (hour, summer = false) => new Date(Date.UTC(2026, summer ? 6 : 11, 4, hour + (summer ? 7 : 8), 30));

test('no weather in the link: golden hour at every hour of the day and night, winter and summer', () => {
  assert.equal(OPENING_WEATHER, 'golden');
  for (const summer of [false, true]) for (let hour = 0; hour < 24; hour++) {
    assert.equal(startingWeatherFor(q(''), sf(hour, summer)), 'golden', hour + ' h');
    assert.equal(startingWeatherFor(q('opening=1&quality=low'), sf(hour, summer)), 'golden');
  }
  // (the look it opens in is a day one: the sun is up and the street lamps are off)
  assert.equal(WEATHER_CHOICES[OPENING_WEATHER].lamps, 'clear');
  assert.ok(PRESETS[OPENING_WEATHER], 'a look of its own');
  assert.equal(startLook(OPENING_WEATHER), 'golden', 'the loading picture is its own');
});

test('a weather the link names is kept, whatever the hour', () => {
  for (const id of Object.keys(WEATHER_CHOICES)) for (const hour of [3, 12, 22]) assert.equal(startingWeatherFor(q('weather=' + id), sf(hour)), id);
});

test('?weather=auto follows San Francisco\'s clock, with daylight saving', () => {
  const want = (h) => (h < 6 || h >= 20 ? 'night' : h < 10 ? 'morning' : h < 18 ? 'clear' : 'blue-hour');
  for (const summer of [false, true]) for (let hour = 0; hour < 24; hour++) {
    assert.equal(sanFranciscoTimePreset(sf(hour, summer)), want(hour), 'the clock at ' + hour + ' h');
    assert.equal(startingWeatherFor(q('weather=auto'), sf(hour, summer)), want(hour), hour + ' h');
  }
  assert.equal(startingWeatherFor(q('weather=auto'), sf(23)), 'night');
});

test('a weather the game does not know, an empty one, or no parameters at all: golden hour', () => {
  for (const bad of ['weather=', 'weather=storm', 'weather=Night', 'weather=__proto__', 'weather=constructor', 'weather=toString', 'weather=AUTO']) {
    assert.equal(startingWeatherFor(q(bad), sf(23)), 'golden', bad);
  }
  assert.equal(startingWeatherFor(null, sf(23)), 'golden');
  assert.equal(startingWeatherFor(undefined, sf(2)), 'golden');
  // (the first of two is the one a URL gives)
  assert.equal(startingWeatherFor(q('weather=fog&weather=night'), sf(12)), 'fog');
});

test('the game and its loading picture ask the same function, and neither reads the clock on its own', () => {
  for (const file of ['../main.js', '../menu-starts/index.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(src.includes('startingWeatherFor(params)'), file + ' uses startingWeatherFor');
    assert.ok(!src.includes('sanFranciscoTimePreset'), file + ' does not pick the hour\'s weather itself');
  }
});
