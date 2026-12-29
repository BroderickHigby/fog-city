import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createResistance, keptResistance, ERG, SHIFTS } from './resistance.mjs';

function rig(over = {}) {
  const sent = [], settings = { ...keptResistance({}), hills: 0.5, massKg: 75, ...over };
  let t = 0;
  const link = {
    setGrade: (g, { force = false } = {}) => { sent.push({ grade: g, force }); return true; },
    setTargetPower: (w) => sent.push({ watts: w }), setWeight: (kg) => sent.push({ kg }),
  };
  const r = createResistance({ settings, link, bikeKg: 8, now: () => t });
  return { r, sent, settings, tick: (ms) => { t += ms; } };
}
const pad = (up, down) => ({ buttons: Object.assign([], { 12: { pressed: up }, 13: { pressed: down } }) });
const car = (z, g) => ({ x: 0, z: -z, heading: 0, pitch: Math.atan(g) });

test('gears: the felt street grade times the hills share goes to the trainer', () => {
  const { r, sent } = rig();
  for (let d = 0; d < 100; d += 0.2) r.frame(car(d, 0.1), true);
  assert.ok(Math.abs(sent.at(-1).grade - 0.05) < 0.002);
});

test('D-pad: a press is one step, a hold is not more, and the grade goes at once', () => {
  const { r, sent, settings } = rig();
  r.frame(car(0, 0), true);
  r.pad(pad(true, false), true); r.pad(pad(true, false), true); r.pad(pad(false, false), true);
  assert.equal(settings.shift, 1);
  r.frame(car(0, 0), true);
  assert.deepEqual(sent.at(-1), { grade: 0.01, force: true });
  r.pad(pad(false, true), true); r.pad(pad(false, false), true); r.pad(pad(false, true), true);
  assert.equal(settings.shift, -1);
});

test('D-pad: does nothing while blocked (a menu, the race list, a gun) and stops at ±5', () => {
  const { r, settings } = rig();
  r.pad(pad(true, false), false); r.pad(pad(false, false), false);
  assert.equal(settings.shift, 0);
  for (let i = 0; i < 9; i++) { r.pad(pad(true, false), true); r.pad(pad(false, false), true); }
  assert.equal(settings.shift, SHIFTS);
});

test('ERG: the trainer holds the watts, the D-pad moves them 10 W, and back to gears resends the simulation', () => {
  const { r, sent, settings, tick } = rig();
  r.setResist('erg');
  r.frame(car(0, 0.1), true);
  assert.deepEqual(sent.at(-1), { watts: 150 });
  r.shift(1); r.frame(car(0, 0.1), true);
  assert.deepEqual(sent.at(-1), { watts: 160 });
  const n = sent.length; tick(1000); r.frame(car(0, 0.1), true);
  assert.equal(sent.length, n, 'not resent every frame');
  tick(ERG.every); r.frame(car(0, 0.1), true);
  assert.deepEqual(sent.at(-1), { watts: 160 });
  r.setResist('gears'); r.frame(car(0, 0.1), true);
  assert.deepEqual(sent.at(-2), { kg: 83 });
  assert.equal(sent.at(-1).force, true);
  assert.equal(settings.resist, 'gears');
});

test('no trainer: nothing is sent', () => {
  const { r, sent } = rig();
  r.frame(car(0, 0.1), false); r.frame(car(5, 0.1), false);
  assert.equal(sent.length, 0);
});

test('saved settings are made safe', () => {
  assert.deepEqual(keptResistance({ resist: 'x', shift: 99, ergWatts: 5 }), { resist: 'gears', style: 'mixed', shift: 5, ergWatts: 50 });
});

test('a steep block or a kerb never asks a light rider for more than 8 %, nor a descent for less than −4 %', async () => {
  const { STREET } = await import('./resistance.mjs');
  const up = rig({ hills: 1 });
  for (let d = 0; d < 100; d += 0.2) up.r.frame(car(d, d % 5 < 0.3 ? 0.6 : 0.2), true);
  assert.equal(Math.max(...up.sent.map((s) => s.grade)), STREET.max);
  const down = rig({ hills: 1 });
  for (let d = 0; d < 100; d += 0.2) down.r.frame(car(d, -0.2), true);
  assert.equal(down.sent.at(-1).grade, STREET.min);
});

test('Arguello-like 11 % at the default Hills share: about 5.5 %, steady', () => {
  const { r, sent } = rig();
  for (let d = 0; d < 150; d += 0.15) r.frame(car(d, 0.11 + (Math.floor(d / 0.15) % 3 - 1) * 0.04), true);
  const late = sent.slice(-50).map((s) => s.grade);
  assert.ok(late.every((g) => Math.abs(g - 0.055) < 0.004), late.join(','));
});

test('D-pad down with a gun in hand puts the gun away and is no easier gear; the next press is one', () => {
  // (the two lines of main.js as they are: the trainer looks at the gun before the same press puts it away)
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), from = main.indexOf('    trainer.padShift(pad,'), lines = main.slice(from, main.indexOf('    if (doorWalk) stepDoorWalk(pad);', from));
  assert.match(lines, /gunplay\?\.padButtons\(pad,/);
  const { r } = rig(), steps = [];
  r.shift = (step) => steps.push(step);
  const trainer = { padShift: (pad, blocked) => r.pad(pad, !blocked) }, gunplay = { armed: true, down: false, padButtons(pad) { if (pad.buttons[13].pressed) this.armed = false; } };
  const tick = new Function('trainer', 'gunplay', 'pad', 'padInMenu', 'race', 'walking', 'resetHint', lines);
  const press = (on) => tick(trainer, gunplay, { buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: on && i === 13 })) }, false, { listOpen: () => false }, { player: null }, { shown: false });
  press(true); press(true); press(false);
  assert.deepEqual([gunplay.armed, steps], [false, []]);
  press(true); press(false);
  assert.deepEqual(steps, [-1]);
});

test('pedal feel: spin is light for cadence, hill training is the real climb', () => {
  const at = (style, g) => { const { r, sent } = rig({ style }); for (let d = 0; d < 150; d += 0.2) r.frame(car(d, g), true); return sent.at(-1).grade; };
  assert.ok(Math.abs(at('spin', 0.11) - 0.0267) < 0.002); // (an Arguello climb: a third of it, less the touch)
  assert.equal(at('spin', 0.2), 0.03);             // (at most 3 %)
  assert.equal(at('spin', 0), -0.01);              // (flat: a touch downhill, the legs spin)
  assert.ok(Math.abs(at('mixed', 0.11) - 0.055) < 0.002);
  assert.ok(Math.abs(at('climb', 0.11) - 0.12) < 0.002); // (the real 11 % and a touch, up to 12 %)
  assert.ok(Math.abs(at('climb', 0) - 0.01) < 0.002);
});

test('pedal feel: choosing one sends the new grade at once and is saved', () => {
  const { r, sent, settings } = rig();
  r.frame(car(0, 0), true);
  r.setStyle('spin'); r.frame(car(0, 0), true);
  assert.deepEqual(sent.at(-1), { grade: -0.01, force: true });
  assert.equal(settings.style, 'spin');
  r.setStyle('nonsense'); assert.equal(settings.style, 'mixed');
  assert.equal(keptResistance({ style: 'climb' }).style, 'climb');
});
