// The boost's two flames stand at the tail of the player's car, and never beside a car that a rocket throws over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createRaceFx } from './fx.js';

test('a boosting car shows its flames on its wheels, none while it is thrown over, and again after', () => {
  const fx = createRaceFx(new T.Scene(), new T.PerspectiveCamera(), () => 0, { surface: () => 'pavement' });
  const car = { x: 40, y: 2, z: -30, heading: 1, speed: 20, lateral: 0, pitch: 0, roll: 0 }, dt = 1 / 60;
  const drift = { phase: 'grip', level: 0, side: 0 }, springs = { roll: 0, pitch: 0, offset: 0, wheels: [0, 0, 0, 0] };
  const flames = (susp, boost) => {
    fx.lean(susp, drift, dt);
    fx.update(dt, { racing: true, car, drift, boost, dax: null, daxBoost: 0, daxDrift: null, others: [], wet: 0, tires: null, hit: null });
    return fx.flames.player.group.visible;
  };
  assert.equal(flames(springs, 0), false, 'no boost, no flames');
  assert.equal(flames(springs, 2), true, 'on its wheels');
  assert.equal(flames({ ...springs, roll: 1.4, offset: .8, tumble: true }, 2), false, 'thrown over');
  assert.equal(flames(springs, 1), true, 'on its wheels again');
});
