// The controls row at the bottom middle (bar.mjs, issue 817): which buttons it shows, by what the player does and holds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barChips, barNames, firstCap, gunLineWaits } from './bar.mjs';
import { ROWS, row } from '../controls/bindings.mjs';
import { padY } from '../pad-buttons.mjs';

const drive = { show: true, onFoot: false, race: false, rockets: false, gun: false, reloads: true, trainer: false, gears: false, gunLine: '' };
const text = (chips) => chips.map((c) => (c.cap ? c.cap + ' ' + c.label : c.label)).join(' · ');

test('firstCap takes the first key of a binding', () => {
  assert.equal(firstCap('Space + steer'), 'Space');
  assert.equal(firstCap('A / LB'), 'A');
  assert.equal(firstCap('D-pad ↑'), 'D-pad ↑');
  assert.equal(firstCap('W / ↑'), 'W');
  assert.equal(firstCap(null), null);
});

test('driving: gas, brake, drift, boost and get out, on the controller and on the keys', () => {
  assert.equal(text(barChips(drive, 'pad')), 'RT Gas · LT Brake · RB Drift · A Boost · Y Get out');
  assert.equal(text(barChips(drive, 'keys')), 'W Gas · S Brake · Space Drift · Shift Boost · F Get out');
});

test('a trainer: "Pedal to go" in place of the gas, and the D-pad gears while they are the gears', () => {
  assert.equal(text(barChips({ ...drive, trainer: true }, 'pad')), 'Pedal to go · LT Brake · RB Drift · A Boost · Y Get out');
  assert.equal(text(barChips({ ...drive, trainer: true, gears: true }, 'pad')),
    'Pedal to go · LT Brake · RB Drift · A Boost · D-pad ↑ Harder · D-pad ↓ Easier · Y Get out');
});

test('the reset prompt: D-pad ↑ resets then, so the gears leave the row', () => {
  assert.equal(text(barChips({ ...drive, trainer: true, gears: true, resetShown: true }, 'pad')), 'Pedal to go · LT Brake · RB Drift · A Boost · Y Get out');
});

test('jumped out of a rolling car: no Get in until it is slow enough to hop back in', () => {
  assert.equal(text(barChips({ ...drive, onFoot: true, rolling: true }, 'pad')), 'Left stick Walk · A Jump · R3 Run');
  assert.equal(text(barChips({ ...drive, onFoot: true, rolling: true }, 'keys')), 'WASD Walk · Space Jump · Shift Run');
});

test('a race: the rocket when armed, and no Get out', () => {
  assert.equal(text(barChips({ ...drive, race: true, rockets: true }, 'pad')), 'RT Gas · LT Brake · RB Drift · A Boost · X Rocket');
  assert.equal(text(barChips({ ...drive, race: true }, 'keys')), 'W Gas · S Brake · Space Drift · Shift Boost');
  assert.equal(text(barChips({ ...drive, race: true, canLeave: true }, 'pad')), 'RT Gas · LT Brake · RB Drift · A Boost · Y Get out', 'the race lets him out to take Dax\'s car');
});

test('a gun out: shoot, reload and put away, in the car and on foot; the gun line is never repeated', () => {
  assert.equal(text(barChips({ ...drive, gun: true }, 'pad')), 'RT Gas · LT Brake · RB Drift · A Boost · LB Shoot · X Reload · D-pad ↓ Put away · Y Get out');
  assert.equal(text(barChips({ ...drive, gun: true, gunLine: 'D-pad ↓Put it away' }, 'pad')), 'RT Gas · LT Brake · RB Drift · A Boost · LB Shoot · X Reload · Y Get out');
  assert.equal(text(barChips({ ...drive, onFoot: true, gun: true, gunLine: 'XReload' }, 'pad')), 'RT Aim · RT Shoot · D-pad ↓ Put away · Y Get in');
});

test('in a race, Get out only when Y gets him out: the race lets him and the car is (nearly) still', () => {
  const canLeave = (o) => padY({ locked: true, ...o }) === 'door';
  assert.equal(canLeave({ canLeave: true, speed: 0.5 }), true);
  assert.equal(canLeave({ canLeave: true, speed: 20 }), false, 'moving: Y fires a rocket or is refused');
  assert.equal(canLeave({ canLeave: true, speed: Math.hypot(0.2, 3) }), false, 'sliding sideways: main.js gives padY the whole speed, Math.hypot(speed, lateral)');
  assert.equal(text(barChips({ ...drive, race: true, canLeave: canLeave({ canLeave: true, speed: 20 }) }, 'pad')), 'RT Gas · LT Brake · RB Drift · A Boost');
});

test('a gun that does not reload (pistol, shotgun): no Reload chip', () => {
  assert.equal(text(barChips({ ...drive, gun: true, reloads: false }, 'keys')), 'W Gas · S Brake · Space Drift · Shift Boost · Click Shoot · F Get out');
  assert.equal(text(barChips({ ...drive, onFoot: true, gun: true, reloads: false }, 'pad')), 'RT Aim · RT Shoot · D-pad ↓ Put away · Y Get in');
});

test('on foot: walk, jump, run and get in', () => {
  assert.equal(text(barChips({ ...drive, onFoot: true }, 'pad')), 'Left stick Walk · A Jump · R3 Run · Y Get in');
  assert.equal(text(barChips({ ...drive, onFoot: true }, 'keys')), 'WASD Walk · Space Jump · Shift Run · F Get in');
});

test('no row on a touch screen, or when it should not show', () => {
  assert.deepEqual(barChips(drive, 'touch'), []);
  assert.deepEqual(barChips({ ...drive, show: false }, 'pad'), []);
  assert.deepEqual(barNames(null), []);
});

test('the list after a race is up: with a controller A, B and the D-pad are the list\'s, and the row names none of them for something else (issue 891)', () => {
  assert.equal(text(barChips({ ...drive, list: true }, 'pad')), 'RT Gas · LT Brake · RB Drift · Y Get out');
  assert.equal(text(barChips({ ...drive, trainer: true, gears: true, list: true }, 'pad')), 'Pedal to go · LT Brake · RB Drift · Y Get out');
  assert.equal(text(barChips({ ...drive, gun: true, list: true }, 'pad')), 'RT Gas · LT Brake · RB Drift · LB Shoot · X Reload · Y Get out');
  const pull = 'Pull a gun D-pad →', reload = 'Reload X';
  assert.deepEqual([pull, reload, ''].map((gunLine) => gunLineWaits({ ...drive, list: true, gunLine }, 'pad')), [true, false, false], 'the gun\'s own line waits when it names the D-pad');
  assert.equal(gunLineWaits({ ...drive, gunLine: pull }, 'pad'), false, 'no list, no wait');
  // (the keyboard has keys of its own for the list: Enter, 1 to 9, Esc, T)
  assert.equal(text(barChips({ ...drive, list: true }, 'keys')), text(barChips(drive, 'keys')));
  assert.equal(gunLineWaits({ ...drive, list: true, gunLine: 'Pull a gun 1' }, 'keys'), false);
});

test('every button the row names is a button of that row in the one list of buttons', () => {
  const states = [drive, { ...drive, trainer: true, gears: true }, { ...drive, race: true, rockets: true }, { ...drive, gun: true }, { ...drive, onFoot: true }, { ...drive, onFoot: true, gun: true }];
  const ids = { 'gun-shoot-car': 'gun-shoot', 'gun-shoot-foot': 'gun-shoot', 'get-in': 'door' };
  for (const s of states) for (const device of ['pad', 'keys']) for (const c of barChips(s, device)) {
    if (c.plain) { assert.ok(row('pedal'), 'the pedal row'); continue; }
    const r = ROWS.find((x) => x.id === (ids[c.id] ?? c.id));
    assert.ok(r, `${c.id} is a row of the list`);
    if (c.id === 'walk' && device === 'pad') continue; // (the left stick: the list names no button for walking)
    const flat = (t) => (t ?? '').replace(/ /g, '');
    assert.ok(flat(device === 'pad' ? r.pad : r.keys).includes(flat(c.cap)), `${c.id}: "${c.cap}" is in the list's "${device === 'pad' ? r.pad : r.keys}"`);
  }
});

test('a car held standing (Hawk Hill "Back to the city"): "Steer to start driving" in place of the gas or "Pedal to go", gone once released', () => {
  assert.equal(text(barChips({ ...drive, trainer: true, held: true }, 'pad')), 'Left stick Steer to start driving · LT Brake · RB Drift · A Boost · Y Get out');
  assert.equal(text(barChips({ ...drive, trainer: true, held: true }, 'keys')), 'A / D Steer to start driving · S Brake · Space Drift · Shift Boost · F Get out');
  assert.equal(text(barChips({ ...drive, held: true }, 'keys')), 'A / D Steer to start driving · S Brake · Space Drift · Shift Boost · F Get out');
  assert.equal(text(barChips({ ...drive, trainer: true, held: false }, 'pad')), 'Pedal to go · LT Brake · RB Drift · A Boost · Y Get out');
  assert.equal(text(barChips({ ...drive, held: false }, 'keys')), 'W Gas · S Brake · Space Drift · Shift Boost · F Get out');
});

test('the calm ride (issue 911): its screen hides the Cancel pickup button, so the bar names the way out, E or X', () => {
  assert.equal(text(barChips({ ...drive, cancel: true }, 'keys')), 'W Gas · S Brake · Space Drift · Shift Boost · F Get out · E Cancel');
  assert.equal(text(barChips({ ...drive, trainer: true, cancel: true }, 'pad')), 'Pedal to go · LT Brake · RB Drift · A Boost · Y Get out · X Cancel');
});
