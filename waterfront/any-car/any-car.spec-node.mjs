import test from 'node:test';
import assert from 'node:assert/strict';
import { familyDrive, pickTarget, promptFor, footGuide, tramLever, tramSetting, familyName, TAKE_SPEED } from './rules.mjs';
import { streetVehicles } from '../street-vehicles.mjs';

test('every street family gets handling from its mass and size', () => {
  for (const model of streetVehicles) {
    const d = familyDrive(model);
    assert.ok(d.power > 0.5 && d.power <= 1.12, model.id + ' power ' + d.power);
    assert.ok(d.grip >= 0.8 && d.grip <= 1.04, model.id + ' grip ' + d.grip);
    assert.ok(d.chase.boom >= 0.95 && d.eye > 1, model.id);
  }
  const hatch = familyDrive(streetVehicles.find((m) => m.id === 'compact-hatch'));
  const van = familyDrive(streetVehicles.find((m) => m.id === 'cargo-van'));
  assert.ok(hatch.power > van.power && hatch.grip > van.grip, 'the light hatch pulls and grips more than the van');
  assert.ok(van.chase.rise > hatch.chase.rise, 'the tall van sets a higher chase rig');
  assert.equal(familyName('utility-suv'), 'utility SUV');
});

test('F uses the nearest vehicle in reach', () => {
  assert.equal(pickTarget([{ kind: 'taxi', d: 1.8 }, { kind: 'family', d: 0.9 }, { kind: 'tram', d: 3 }]).kind, 'family');
  assert.equal(pickTarget([{ kind: 'tram', d: 3 }]), null);
  assert.equal(pickTarget([]), null);
});

test('the prompt always says what F does now', () => {
  assert.equal(promptFor({ onFoot: true, target: { kind: 'taxi' } }).label, 'F · Get in');
  assert.equal(promptFor({ onFoot: true, target: { kind: 'family', name: 'sedan' } }).label, 'F · Drive the sedan');
  assert.equal(promptFor({ onFoot: true, target: { kind: 'traffic', name: 'sedan' } }).label, 'F · Take this car');
  assert.equal(promptFor({ onFoot: true, target: { kind: 'sports', occupied: true, name: 'X' } }).label, 'F · Take this car');
  assert.equal(promptFor({ onFoot: true, target: { kind: 'tram' } }).label, 'F · Board the streetcar');
  assert.equal(promptFor({ onFoot: true }).action, null);
  assert.equal(promptFor({ onFoot: false, vehicle: 'car', speed: 0.1 }).label, 'F · Get out');
  assert.deepEqual(promptFor({ onFoot: false, vehicle: 'car', speed: 5 }), { label: 'F · Jump out', action: 'jump' });
  assert.equal(promptFor({ onFoot: false, vehicle: 'tram', speed: TAKE_SPEED - 0.1 }).label, 'F · Get off');
  assert.equal(promptFor({ onFoot: false, vehicle: 'tram', speed: 6 }).action, null);
  assert.equal(promptFor({ onFoot: false, busy: true }).action, null);
});

test('on foot with nothing in reach, the guide only names things that work', () => {
  const guide = footGuide({ taxi: 35.2, drivable: { name: 'sedan', d: 18.4 } });
  assert.equal(promptFor({ onFoot: true, guide }).label, guide);
  assert.equal(promptFor({ onFoot: true, guide }).action, null);
  assert.equal(footGuide({ taxi: 35.2 }), '', 'the street card says how far the car is');
  assert.equal(footGuide({ taxi: 35, drivable: { name: 'sedan', d: 18.4 } }), 'Gold ring: a sedan you can drive · 60 ft');
  assert.match(footGuide({ taxi: 35, fare: true, drivable: { name: 'sedan', d: 5 } }), /^Your fare is waiting · walk back to your car · 100 ft/);
  assert.equal(footGuide({ taxi: 35, racing: true }), '');
  assert.equal(footGuide({}), '');
  for (const label of [guide, footGuide({ drivable: { name: 'sedan', d: 9 } }), footGuide({ taxi: 4, fare: true })])
    assert.doesNotMatch(label, /any car|jump/i, 'never promises a car or a move that may not work: ' + label);
});

test('W and S set the streetcar speed between 0 and line speed', () => {
  let v = 0;
  for (let i = 0; i < 300; i++) v = tramSetting(v, true, false, 1 / 60, 11.2);
  assert.equal(v, 11.2);
  for (let i = 0; i < 600; i++) v = tramSetting(v, false, true, 1 / 60, 11.2);
  assert.equal(v, 0);
});

test('the streetcar stays at a platform it reaches, until W is let go and pressed again', () => {
  const dt = 1 / 60, up = { up: true, down: false };
  let lever = tramLever({ setting: 11.2 }, { ...up, arrived: true }, dt, 11.2);
  assert.equal(lever.setting, 0);
  for (let i = 0; i < 120; i++) lever = tramLever(lever, up, dt, 11.2);
  assert.equal(lever.setting, 0, 'W still held down does not drive off again');
  lever = tramLever(lever, { up: false, down: false }, dt, 11.2);
  for (let i = 0; i < 60; i++) lever = tramLever(lever, up, dt, 11.2);
  assert.ok(lever.setting > 2);
});
