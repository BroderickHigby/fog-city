import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createRaceLamps, flareLevels } from './race-lamps.js';
import { raceBeams } from '../night-lights/race-beams.mjs';
import { setLampWeather } from '../taxi-lighting/conditions.mjs';

const car = (key, over = {}) => { const body = new T.Group(); body.position.set(100, 2, 50); return { key, model: 'sedan', body, braking: false, speed: 20, ...over }; };
const levels = (scene) => { const g = scene.getObjectByName('race-lamps').geometry; return Array.from(g.attributes.lampLevel.array.slice(0, g.drawRange.count)); };

test('at night a rival shows two red lamps and two white ones, and lights the road ahead', () => {
  setLampWeather('night');
  const scene = new T.Scene(), lamps = createRaceLamps({ scene, on: true });
  lamps.frame(1 / 60, [car('race:a'), car('race:b')]);
  assert.deepEqual(lamps.info(), { glows: 8, beams: 2 });
  assert.ok(raceBeams[0].d.z < -.99 && Math.abs(raceBeams[0].p.x - 100) < .01 && raceBeams[0].p.z < 50);
  assert.equal(scene.children.length, 1); // (one draw for the field)
  lamps.hide();
  assert.equal(raceBeams.length, 0);
  assert.equal(scene.getObjectByName('race-lamps').visible, false);
});

test('the red lamps get brighter with the brakes, also by day', () => {
  setLampWeather('night');
  assert.ok(flareLevels({ tail: 1.7, brake: 1 }).tail > 1.5 * flareLevels({ tail: 1.7, brake: 0 }).tail);
  setLampWeather('clear');
  const scene = new T.Scene(), lamps = createRaceLamps({ scene, on: true });
  lamps.frame(1 / 60, [car('race:a')]);
  const before = Math.max(...levels(scene));
  for (let i = 0; i < 30; i++) lamps.frame(1 / 60, [car('race:a', { braking: true })]);
  assert.ok(Math.max(...levels(scene)) > .9 && before < .2);
  setLampWeather('dusk');
});

test('a car with lamps of its own adds only its light on the road, and a phone on Low draws none', () => {
  setLampWeather('night');
  const lamps = createRaceLamps({ scene: new T.Scene(), on: true });
  lamps.frame(1 / 60, [car('race:dax', { own: true })]);
  assert.deepEqual(lamps.info(), { glows: 0, beams: 1 });
  lamps.hide();
  const low = createRaceLamps({ scene: new T.Scene(), on: false });
  low.frame(1 / 60, [car('race:a')]);
  assert.equal(low.info().glows, 0);
  setLampWeather('dusk');
});
