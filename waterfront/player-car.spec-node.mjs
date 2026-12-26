// The player's own car (player-car.mjs) and the model of the Foschia Spider that the game's parts read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CAR_KEY, chooseCar, DEFAULT_CAR, playerCar } from './player-car.mjs';

const store = (start = {}) => { const data = new Map(Object.entries(start)); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };
const params = text => new URLSearchParams(text);

test('the saved car is the player\'s car, and ?cab= overrides it', () => {
  assert.equal(DEFAULT_CAR, 'foschia-spider');
  assert.equal(playerCar(params(''), store()), DEFAULT_CAR);
  assert.equal(playerCar(params(''), null), DEFAULT_CAR);
  assert.equal(playerCar(params(''), store({ [CAR_KEY]: 'batmobile' })), DEFAULT_CAR);
  const saved = store({ [CAR_KEY]: 'foschia-spider' });
  assert.equal(playerCar(params(''), store({ [CAR_KEY]: 'taxi' })), 'taxi');
  assert.equal(playerCar(params(''), saved), 'foschia-spider');
  assert.equal(playerCar(params('cab=taxi'), saved), 'taxi');
  assert.equal(playerCar(params('cab=sedan'), saved), 'taxi');
  assert.equal(playerCar(params('cab=riptide-spider'), saved), 'taxi');
  assert.equal(playerCar(params('cab=foschia-spider'), store()), 'foschia-spider');
});

test('a choice is kept and starts the page again without the override', () => {
  const s = store();
  assert.equal(chooseCar('foschia-spider', 'https://x.test/play/?cab=taxi&weather=fog', s), 'https://x.test/play/?weather=fog');
  assert.equal(playerCar(params(''), s), 'foschia-spider');
  assert.equal(chooseCar('batmobile', 'https://x.test/', s), null);
  const full = { getItem: () => null, setItem() { throw Error('full'); } };
  assert.equal(chooseCar('foschia-spider', 'https://x.test/', full), 'https://x.test/?cab=foschia-spider');
});

const glb = name => {
  const bytes = readFileSync(new URL('./assets/cab/' + name + '.glb', import.meta.url));
  return { bytes, json: JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12))) };
};
const triangles = json => json.meshes.flatMap(m => m.primitives).reduce((sum, p) => sum + json.accessors[p.indices].count / 3, 0);

test('the Foschia Spider carries what fares, doors, wheels and lamps need, and is lighter than the taxi', () => {
  const { bytes, json } = glb('foschia-spider'), taxi = glb('cab-cross-open-web');
  const nodes = new Map(json.nodes.map(n => [n.name, n]));
  for (const name of ['body', 'steering_wheel', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) assert.ok(nodes.has(name), name);
  for (const [name, side] of [['door_FL', -1], ['door_FR', 1]]) {
    const { extras } = nodes.get(name);
    assert.deepEqual(extras.hingeAxis, [0, 1, 0]);
    assert.ok(extras.openAngle * side > 1 && extras.openAngle * side < 1.3);
    assert.equal(extras.seatPoint.length, 3);
    assert.ok(extras.sillY > .1 && extras.sillY < .4);
  }
  const { cabin } = nodes.get('cab').extras;
  assert.equal(cabin.bodyStyle, 'convertible');
  assert.ok(cabin.driver && cabin.frontRight.hip);
  const materials = json.materials.map(m => m.name);
  for (const name of ['paint', 'glass', 'light_headlight', 'light_taillight', 'light_stop_centre', 'light_reverse']) assert.ok(materials.includes(name), name);
  assert.equal(json.materials.find(m => m.name === 'paint').extras.ownPaint, true);
  assert.ok(bytes.length < taxi.bytes.length / 2);
  assert.ok(triangles(json) < triangles(taxi.json));
});
