// The robot that jumps out of a moving car on the highway (scenarios/highway.mjs): which tunnels and bridges it takes, and what is a fault.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DECK, TUNNEL, highwayLines } from '../../../../waterfront/highway/index.mjs';
import { falls, overturned, stretches, tilt } from './scenarios/highway.mjs';

test('the stretches of one kind are found, the last one of a line too, and short ones are left out', () => {
  const at = (kinds) => [...kinds].map((k, i) => [i * 5, 0, 0, 7, 7, 7, 7, 3, Number(k)]);
  const lines = [{ id: 'a', at: at('0022200222222') }, { id: 'b', at: at('1111') }];
  assert.deepEqual(stretches(lines, 2, 5), [{ line: 'a', from: 2, to: 4 }, { line: 'a', from: 7, to: 12 }]);
  assert.deepEqual(stretches(lines, 2, 20), [{ line: 'a', from: 7, to: 12 }]);
  assert.deepEqual(stretches(lines, 1, 20), [{ line: 'b', from: 0, to: 3 }]);
});

test('the robot goes through every tunnel of the city, and over bridges of both highways', () => {
  const tunnels = stretches(highwayLines(), TUNNEL, 0), bridges = stretches(highwayLines(), DECK, 300);
  assert.ok(tunnels.length >= 6, `${tunnels.length} tunnels`);
  assert.deepEqual(stretches(highwayLines(), TUNNEL, 150), tunnels);
  assert.ok(new Set(bridges.map((b) => b.line)).size >= 3, JSON.stringify(bridges));
});

test('a driver who rolls and stands on the road is right; one on the hill, under the road or still in the car is not', () => {
  assert.deepEqual(falls([[0, .7], [.5, .3], [2, 0], [5, -.05]]), []);
  assert.deepEqual(falls([]), ['the driver did not come out of the car']);
  // (what the robot saw on December 30: the hill over the first tunnel)
  assert.deepEqual(falls([[0, .7], [.4, 9.4], [5, 9.5]]), ['the driver stands 31 feet over the road at the end', 'the driver was 31 feet over the road']);
  assert.deepEqual(falls([[0, .7], [1, -5], [5, -5]]), ['the driver stands 16 feet under the road at the end', 'the driver was 16 feet under the road']);
  assert.deepEqual(falls([[0, .7], [1, 6], [5, 0]]), ['the driver was 20 feet over the road']);
});

test('an empty car that turned over on a bridge is right when it stands on its wheels on the road again', () => {
  assert.equal(tilt(1), 0);
  assert.ok(Math.abs(tilt(-1) - Math.PI) < 1e-9 && Math.abs(tilt(0) - Math.PI / 2) < 1e-9);
  assert.equal(tilt(1.0000001), 0, 'a rounding error over 1 is upright');
  assert.deepEqual(overturned([[0, 0, 0], [.5, .1, 1.6], [1, .1, 3], [4, 0, 0]]), []);
  assert.equal(overturned([[0, 0, 0], [.5, 0, .4], [4, 0, 0]]), null, 'it stayed on its wheels: nothing was tried');
  assert.deepEqual(overturned([[0, 0, 0], [1, 0, 3], [12, 0, 3]]), ['the car does not stand on its wheels at the end (172 degrees)']);
  // (what the game did before December 30: set back on the ground under the bridge)
  assert.deepEqual(overturned([[0, 0, 0], [1, 0, 3], [4, -12, 0]]), ['the car stands 39 feet under the road at the end', 'the car was 39 feet under the road']);
});
