// node --test waterfront/look/gate-fog.spec-node.mjs
// The fog bank in the Golden Gate and the cloud shadows: where they are, in which weathers, and that the bridge
// stays above the bank. What they look like needs a GPU.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GATE, GATE_FOG_GLSL, nearGate } from './gate-fog.js';
import { lookSettings, weatherLook } from './settings.js';
import { WEATHER_IDS } from '../art/presets.js';

const s = lookSettings('high');

test('the bank covers the strait and stops short of the piers', () => {
  assert.ok(GATE.west < GATE.bridge && GATE.bridge < GATE.east);
  assert.ok(GATE.north < GATE.axis && GATE.axis < GATE.south);
  assert.ok(GATE.east < -4000, 'the Marina and the Embarcadero stay clear');
});

test('it is drawn near the Gate only', () => {
  assert.equal(nearGate({ x: -6790, z: -1500 }), true);
  assert.equal(nearGate({ x: 0, z: 0 }), true, 'seen from the Ferry Building');
  assert.equal(nearGate({ x: 9000, z: 4000 }), false);
});

test('sunny weathers have it, and its puffs stay low against the 227 m towers', () => {
  for (const id of WEATHER_IDS) {
    const { gate, clouds } = weatherLook(s, id);
    if (gate) assert.ok(gate.amount > 0 && gate.amount <= 1 && gate.top * 1.2 < 100, id);
    if (clouds) assert.ok(clouds.strength > 0 && clouds.strength <= 1, id);
  }
  assert.ok(weatherLook(s, 'clear').gate && weatherLook(s, 'morning').gate && weatherLook(s, 'dusk').gate);
  assert.ok(!weatherLook(s, 'night').clouds, 'no sun, no cloud shadows');
  assert.ok(!weatherLook(s, 'fog').gate, 'the whole city is in the fog');
});

test('the shader leaves early when the ray misses the bank', () => {
  assert.match(GATE_FOG_GLSL, /if \(t1 <= t0\) return lin;/);
  assert.ok(!/undefined|NaN/.test(GATE_FOG_GLSL));
});
