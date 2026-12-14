import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {CAR, makeCar, stepCar} from '../../src/sim/car.ts';
import {DT, SIM_VERSION} from '../../src/sim/contract.ts';
import {createStreetLife} from '../street-life/index.js';
import {sportsVehicles, streetModel} from '../street-vehicles.mjs';
import {fleetDrawLift} from '../vehicle-ground.mjs';
import {addCoitPlaza, parkedInStalls, stalls, TOWER} from './plaza.js';
import {roadGround} from '../crossings/streets.mjs';
import {prepareWorld} from '../world.mjs';
import {readFileSync} from 'node:fs';

const tile = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const {world} = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
const ground = (x, z) => roadGround(world, x, z);
const eye = {x: TOWER[0], y: ground(...TOWER), z: TOWER[1]};
const parked = parkedInStalls();
const part = name => new T.Mesh(new T.BoxGeometry().translate(0, .5, 0), new T.MeshStandardMaterial({name}));

async function lot(t, {failed, player, stoneTop} = {}) {
  const scene = new T.Scene(), life = createStreetLife(scene, {ground});
  t.after(() => life.dispose());
  const state = addCoitPlaza(scene, ground, {
    stoneTop,
    registerLot: (cars, changed) => life.registerLot(cars, changed, player),
    loadVehicle: async id => {
      if (id === failed) throw new Error('model unavailable');
      return new T.Group().add(part('paint'), part('glass'));
    },
    loadVehicleFar: async () => part('distant'),
  });
  const at = index => life.kerbCarsNear(stalls()[index], 1).find(c => c.planId === 'coit-' + index);
  state.update(eye);
  assert.equal(at(10), undefined, 'no invisible body while models stream');
  await state.carsReady;
  state.update(eye);
  const count = suffix => state.cars.children.reduce((n, m) => n + (m.visible && m.name.endsWith(suffix) ? m.count : 0), 0);
  return {life, state, at, count};
}

test('only loaded, unoccupied bays acquire a matching car, door, roof and shadow', async t => {
  const {life, state, at, count} = await lot(t, {
    failed: 'compact-hatch',
    player: {vehicle: stalls()[2], walker: stalls()[4], taxi: stalls()[5]},
  });
  const visible = parked.filter(c => c.model !== 'compact-hatch' && ![2, 4, 5].includes(c.index));
  for (const stall of stalls()) {
    const k = at(stall.index);
    const car = visible.find(c => c.index === stall.index);
    if (!car) {
      assert.equal(k, undefined, 'empty, blocked or unavailable bay ' + stall.index);
      continue;
    }
    assert.equal(k.modelId, car.model);
    assert.deepEqual(k.color, new T.Color(car.colour).toArray());
    assert.ok(Math.abs(k.x - car.x - Math.sin(car.heading) * car.nudge) < 1e-8);
    assert.ok(Math.abs(k.z - car.z + Math.cos(car.heading) * car.nudge) < 1e-8);
    const hits = life.nearby(k).filter(o => o.body.x === k.x && o.body.z === k.z);
    assert.equal(hits.length, 3);
    assert.equal(hits[0].body.height, k.model.dimensions.bodyHeight);
    assert.equal(hits[0].body.box.hl, k.model.dimensions.halfLength);
    assert.equal(life.nearby({...k, y: k.y + 4}).length, 0, 'clear above the roof');
    assert.equal(life.nearby(k, {onFoot: true}).filter(o => o.body === k.body).length, 3);
    assert.equal(k.body.y, k.y + fleetDrawLift(k.x, k.z));
  }
  assert.equal(count(':paint'), visible.length);
  assert.equal(count(':contact'), visible.length);
  const sedan = at(10);
  life.keepOut([{x: sedan.x, z: sedan.z, r: 1}]);
  state.update(eye);
  assert.equal(count(':paint'), visible.length - 1);
  assert.equal(count(':contact'), visible.length - 1);
  assert.equal(at(10), undefined);
  life.keepOut([]);
  state.update(eye);
  assert.equal(sedan, at(10));
  assert.ok(life.take(sedan.key));
  assert.equal(life.take(sedan.key), false);
  for (const height of [200, 800, 200, 0]) {
    state.update({...eye, y: eye.y + height});
    if (height < 800) assert.equal(count(height ? ':far' : ':paint'), visible.length - 1);
    assert.equal(at(10), undefined);
  }
  assert.equal(count(':contact'), visible.length - 1);
  assert.ok(!life.nearby(sedan).some(h => h.body.x === sedan.x && h.body.z === sedan.z));
});

test('a late lot leaves space for rides parked or staged while the models load', async t => {
  const bays = stalls();
  const hatch = {...bays[12]};
  // 1.77 m to the next compact. Two hatches fit here, a taxi-width box would overlap.
  hatch.x -= .83 * Math.cos(hatch.heading);
  hatch.z -= .83 * Math.sin(hatch.heading);
  const staged = {model: sportsVehicles[0], state: bays[19], taken: true};
  const {at, count} = await lot(t, {player: {
    vehicle: {...eye, heading: 0}, walker: eye,
    parked: [{model: streetModel('sedan'), state: bays[10], taken: false},
      {model: streetModel('sedan'), state: bays[14], taken: true}, staged],
    strays: [{record: {model: streetModel('compact-hatch'), state: hatch, taken: false}}],
    staged: {record: staged, car: bays[19]},
  }});
  for (const i of [10, 12, 19]) assert.equal(at(i), undefined, 'occupied bay ' + i);
  for (const i of [13, 14, 20]) assert.ok(at(i), 'adjacent or vacated bay ' + i);
  assert.equal(count(':paint'), parked.length - 3);
  assert.equal(count(':contact'), parked.length - 3);
});

test('a taxi shoves the Coit sedan, with both tiers, roof and shadow following the same car', async t => {
  const bay = stalls()[10], dx = Math.sin(bay.heading), dz = -Math.cos(bay.heading);
  const stoneTop = (x, z) => (x - bay.x) * dx + (z - bay.z) * dz > 2.5 ? ground(x, z) + .38 : null;
  const {life, state, at} = await lot(t, {stoneTop});
  const k = at(10), {x, y, z, heading} = k;
  const sedan = life.standingCars([x, z, x, z]).find(c => c.id === k.planId);
  let cab = makeCar(x - dx * 6.25, z - dz * 6.25, heading, y);
  const start = {x, z};
  let struck = false;
  for (let i = 0; i < 130; i++) {
    const contacts = [];
    cab = stepCar(world, cab, {throttle: i < 98 ? 1 : 0, brake: i < 98 ? 0 : 1, steer: 0, actions: 0},
      life.nearby(cab), 1, contacts, CAR, SIM_VERSION);
    struck ||= contacts.some(h => h.key.startsWith('kerb-'));
    life.step(contacts, world, DT);
    // Check the body a walker already holds before another proximity query can refresh it.
    assert.equal(k.body.y, sedan.y + fleetDrawLift(sedan.x, sedan.z), 'walker height at tick ' + i);
  }
  assert.ok(struck);
  assert.ok(Math.hypot(k.x - start.x, k.z - start.z) > .3, 'struck sedan moved');
  assert.ok(Math.hypot(k.x - cab.x, k.z - cab.z) > 4, 'cab stays outside the sedan');
  assert.ok(k.y > ground(k.x, k.z) + .05, 'front wheels climb the kerb');
  assert.equal(life.kerbCarsNear(k, .1)[0], k);
  assert.equal(k.body.x, k.x);
  const check = (name, list) => {
    const m = new T.Matrix4();
    state.cars.getObjectByName(name).getMatrixAt(list.findIndex(c => c.index === 10), m);
    assert.ok(Math.hypot(m.elements[12] - k.x, m.elements[14] - k.z) < .005, name);
  };
  const sedans = parked.filter(c => c.model === 'sedan');
  state.update(eye);
  check('marina:car:sedan:paint', sedans);
  check('marina:car:sedan:rest', sedans);
  check('parked:contact', parked);
  state.update({...eye, y: eye.y + 200});
  check('marina:car:sedan:far', sedans);
});
