// LC_ALL=C node --test waterfront/look/day.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solarPosition, parseClock } from './sun.js';
import { applyDay, timeFromParams } from './day.js';
import { patchWaterShader, patchLandShader } from './air.js';
import { lookSettings, airLook } from './settings.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('the sun over San Francisco matches the dusk preset and noon', () => {
  // the dusk preset: compass 296, 2.4 degrees up, a late-spring evening (day 150, about 20:10 PDT)
  const dusk = solarPosition({ day: 150, hours: 20.2 });
  near(dusk.azimuth, 296, 2, 'dusk azimuth'); near(dusk.elevation, 1.5, 1.5, 'dusk elevation');
  // summer solstice, solar noon (about 13:10 PDT): due south, 90 - 37.8 + 23.44 degrees up
  const noon = solarPosition({ day: 172, hours: 13 + 10 / 60 });
  near(noon.azimuth, 180, 4, 'noon azimuth'); near(noon.elevation, 75.6, 1, 'noon elevation');
  const morning = solarPosition({ day: 150, hours: 9.5 });
  assert.ok(morning.azimuth > 80 && morning.azimuth < 110, 'a 9:30 sun stands in the east');
});

test('clock times parse', () => {
  assert.equal(parseClock('16:30'), 16.5);
  assert.equal(parseClock('9'), 9);
  assert.equal(parseClock('9.25'), 9.25);
  assert.equal(parseClock('25:00'), null);
  assert.equal(parseClock('noon'), null);
  assert.equal(timeFromParams(new URLSearchParams('time=10:00')), '10:00');
  assert.equal(timeFromParams(new URLSearchParams('time=x')), null);
});

test('applyDay moves only the clear sun, from the table or the page', () => {
  const presets = JSON.parse(JSON.stringify({
    clear: { sun: { azimuth: 232, elevation: 36, color: '#fff1df', intensity: 3.4 }, water: { deep: '#000000', haze: 1 }, land: { visibility: 1 } },
    dusk: { sun: { azimuth: 296, elevation: 2.4, color: '#ffae74', intensity: 3 } },
  }));
  const { day } = lookSettings('high');
  const out = applyDay(presets, day);
  assert.equal(out.clear.time, day.clear.time);
  assert.ok(presets.clear.sun.azimuth > 250 && presets.clear.sun.azimuth < 285, 'afternoon sun in the west');
  assert.ok(presets.clear.sun.elevation > 25 && presets.clear.sun.elevation < 55);
  assert.equal(presets.dusk.sun.azimuth, 296, 'dusk keeps its sun');
  assert.equal(presets.clear.water.deep, day.clear.water.deep);
  const again = applyDay(presets, day, { time: '09:30' });
  assert.ok(presets.clear.sun.azimuth < 120, 'a page time moves the clear sun to the morning');
  assert.equal(presets.clear.sun.color, '#fff1df', 'a high sun keeps the preset colour');
  assert.equal(again.clear.time, '09:30');
});

test('the shader patches find their anchors in the atmosphere shaders', async () => {
  const water = readFileSync(new URL('../art/water.js', import.meta.url), 'utf8');
  const land = readFileSync(new URL('../art/landforms.js', import.meta.url), 'utf8');
  // the shaders are template strings in those files: the anchors must be in the source text
  assert.ok(patchWaterShader(water), 'water anchors');
  assert.ok(patchLandShader(land), 'land anchors');
  assert.equal(patchWaterShader('void main(){}'), null, 'a missing anchor leaves the shader alone');
});

test('air settings are neutral where the weather is not a day weather', () => {
  const s = lookSettings('high');
  assert.equal(airLook(s, 'night').town, 0);
  assert.equal(airLook(s, 'fog').fresnelFar, 1);
  assert.equal(airLook(s, 'nope').town, 0);
  assert.ok(airLook(s, 'clear').fresnelFar < 1);
});
