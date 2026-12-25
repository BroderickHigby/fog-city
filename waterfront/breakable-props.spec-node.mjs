// LC_ALL=C node --test waterfront/breakable-props.spec-node.mjs
// Street furniture the cab can knock down (breakable-props.mjs). First-race polish 2026-12-03: a signal pole at
// the kerb of the opening race's first corner stopped the taxi dead from 40 mph. A signal pole now breaks like a
// tree, a sign or a lamp, at its own speed; slower than that it is still a post.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBreakableProps } from './breakable-props.mjs';

const view = () => { const calls = []; return { calls, topple(prop, nx, nz) { calls.push({ id: prop.id, nx, nz }); return true; }, reset() { calls.push('reset'); } }; };
const signal = { id: 'signal-1', kind: 'signal', x: 10, z: -20, r: .22, mass: 320, breakSpeed: 7 };
const car = (speed, lateral = 0) => ({ speed, lateral });

test('a signal pole below its breaking speed is a rigid post', () => {
  const props = createBreakableProps(view()); props.attach(view()); props.begin();
  const o = props.obstacle(signal, car(6.9));
  assert.deepEqual(o, { x: 10, z: -20, r: .22, person: false });
  assert.equal(o.body, undefined);
});

test('at its breaking speed and above a signal pole is a body the cab can knock down', () => {
  const props = createBreakableProps(view()); props.attach(view()); props.begin();
  for (const c of [car(7), car(18), car(-9), car(5, 5), car(0, 7.5)]) {
    const o = props.obstacle(signal, c);
    assert.ok(o.body, 'a body at ' + JSON.stringify(c));
    assert.deepEqual(o.body, { key: 'signal-1', x: 10, z: -20, vx: 0, vz: 0, mass: 320, breakSpeed: 7 });
    assert.equal(o.person, false);
  }
});

test('a hard enough hit topples the pole through the street renderer, away from the cab, once', () => {
  const lamps = view(), street = view(), props = createBreakableProps(lamps); props.attach(street);
  props.begin();
  props.obstacle(signal, car(15));
  props.update([{ key: 'signal-1', speed: 12, nx: .6, nz: -.8 }]);
  assert.deepEqual(street.calls, [{ id: 'signal-1', nx: -.6, nz: .8 }]);
  assert.deepEqual(lamps.calls, [], 'a signal is the street renderer\'s, not the route lamps\'');
  assert.equal(props.count(), 1);
  // (down: no obstacle any more, and a second contact does nothing)
  props.begin();
  assert.equal(props.obstacle(signal, car(15)), null);
  props.update([{ key: 'signal-1', speed: 12, nx: 1, nz: 0 }]);
  assert.equal(street.calls.length, 1);
  assert.equal(props.count(), 1);
});

test('a glancing contact slower than the breaking speed leaves the pole standing', () => {
  const street = view(), props = createBreakableProps(view()); props.attach(street);
  props.begin();
  props.obstacle(signal, car(15));
  props.update([{ key: 'signal-1', speed: 6.9, nx: 1, nz: 0 }]);
  assert.deepEqual(street.calls, []);
  assert.equal(props.count(), 0);
  props.begin();
  assert.ok(props.obstacle(signal, car(15)).body, 'still a pole');
});

test('a contact with a prop the cab was too slow to break this step is ignored', () => {
  const street = view(), props = createBreakableProps(view()); props.attach(street);
  props.begin();
  props.obstacle(signal, car(3));
  props.update([{ key: 'signal-1', speed: 30, nx: 1, nz: 0 }]);
  assert.deepEqual(street.calls, []);
  // (begin() forgets last step's candidates)
  props.begin(); props.obstacle(signal, car(15)); props.begin();
  props.update([{ key: 'signal-1', speed: 30, nx: 1, nz: 0 }]);
  assert.deepEqual(street.calls, []);
});

test('if the renderer cannot draw the fall, the pole stays up', () => {
  const street = { topple: () => false, reset() {} }, props = createBreakableProps(view()); props.attach(street);
  props.begin(); props.obstacle(signal, car(15));
  props.update([{ key: 'signal-1', speed: 12, nx: 1, nz: 0 }]);
  assert.equal(props.count(), 0);
  props.begin();
  assert.ok(props.obstacle(signal, car(15)));
});

test('before the street renderer is attached a signal pole is rigid at any speed', () => {
  const props = createBreakableProps(view()); props.begin();
  assert.equal(props.obstacle(signal, car(30)).body, undefined);
});

test('trees, signs and lamps break as before; a lamp falls through the route lamps; other kinds never break', () => {
  const lamps = view(), street = view(), props = createBreakableProps(lamps); props.attach(street);
  props.begin();
  const tree = { id: 't', kind: 'tree', x: 0, z: 0, r: .3, mass: 400 }, sign = { id: 's', kind: 'sign', x: 5, z: 0, r: .1, mass: 30, breakSpeed: .5 }, lamp = { id: 'l', kind: 'lamp', x: 9, z: 0, r: .2, mass: 200, breakSpeed: 9 };
  // (no breaking speed of its own: 8.5 m/s; one under 1.5 m/s is raised to it)
  assert.equal(props.obstacle(tree, car(8.4)).body, undefined);
  assert.equal(props.obstacle(tree, car(8.5)).body.breakSpeed, 8.5);
  assert.equal(props.obstacle(sign, car(1.4)).body, undefined);
  assert.equal(props.obstacle(sign, car(1.5)).body.breakSpeed, 1.5);
  assert.ok(props.obstacle(lamp, car(9)).body);
  props.update([{ key: 'l', speed: 10, nx: 0, nz: 1 }, { key: 't', speed: 14, nx: 1, nz: 0 }]);
  assert.deepEqual(lamps.calls, [{ id: 'l', nx: -0, nz: -1 }]);
  assert.deepEqual(street.calls, [{ id: 't', nx: -1, nz: -0 }]);
  for (const kind of ['hydrant', 'bollard', 'building', 'bench', undefined]) {
    assert.equal(props.obstacle({ id: 'x', kind, x: 0, z: 0, r: 1, mass: 50, breakSpeed: 2 }, car(40)).body, undefined, String(kind));
  }
});

test('reset stands every pole up again, in both renderers', () => {
  const lamps = view(), street = view(), props = createBreakableProps(lamps); props.attach(street);
  props.begin(); props.obstacle(signal, car(15)); props.update([{ key: 'signal-1', speed: 12, nx: 1, nz: 0 }]);
  assert.equal(props.count(), 1);
  props.reset();
  assert.equal(props.count(), 0);
  assert.equal(lamps.calls.at(-1), 'reset'); assert.equal(street.calls.at(-1), 'reset');
  props.begin();
  assert.ok(props.obstacle(signal, car(15)).body);
});
