import assert from 'node:assert/strict';
import test from 'node:test';
import { plateCorners, plateLetters } from './plate-letters.mjs';

test('a plate is read the right way round, whatever the order of its corners', () => {
  const plate = [[-.15, .2, 2], [.15, .2, 2], [.15, .35, 1.9], [-.15, .35, 1.9]], normal = [0, .1 / .18028, .15 / .18028];
  for (const order of [[0, 1, 2, 3], [1, 0, 3, 2], [2, 3, 0, 1], [3, 1, 0, 2]]) plateCorners(order.map((i) => plate[i]), normal).forEach((corner, i) => corner.forEach((v, d) => assert.ok(Math.abs(v - plate[i][d]) < 1e-6, `${corner} ${plate[i]}`)));
});

test('the letters lie flat before the plate, inside its edges, from left to right', () => {
  const plate = [[-.15, .2, 2], [.15, .2, 2], [.15, .35, 1.9], [-.15, .35, 1.9]], { position, normal, index } = plateLetters(plate);
  assert.equal(position.length, normal.length); assert.equal(position.length / 3 * 6 / 4, index.length);
  assert.ok(index.length / 3 < 60, `${index.length / 3} triangles`);
  for (let i = 0; i < position.length; i += 3) {
    const [x, y, z] = position.subarray(i, i + 3), on = 2 - (y - .2) * 2 / 3; // (the plate leans)
    assert.ok(Math.abs(x) < .14 && y > .21 && y < .34);
    assert.ok(z > on && z < on + .008, `${z - on} m before the plate`);
    assert.ok(normal[i + 2] > .8 && normal[i + 1] > 0);
  }
  assert.ok(position[0] < -.1, 'F stands on the left'); assert.ok(position.at(-9) > .08, 'and Y on the right');
});
