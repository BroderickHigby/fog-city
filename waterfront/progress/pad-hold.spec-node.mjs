// The garage gives the gamepad back to the game only once the button that closed it is up (pad-hold.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPadHold, padsPressed } from './pad-hold.mjs';

function rig() {
  const pad = { connected: true, buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) };
  const nav = Object.create({ getGamepads() { return [pad, null]; } });
  const frames = [];
  let t = 0;
  const hold = createPadHold(nav, { frame: (f) => frames.push(f), cancel: () => {}, now: () => t, maxMs: 2000 });
  const tick = (ms = 16) => { t += ms; const f = frames.splice(0); for (const g of f) g(); };
  return { pad, nav, hold, frames, tick, setT: (v) => { t = v; } };
}
const gamePads = (nav) => nav.getGamepads().filter(Boolean).length;

test('hidden while open; given back at once when no button is down', () => {
  const { nav, hold } = rig();
  assert.equal(gamePads(nav), 1);
  const real = hold.hide();
  assert.equal(gamePads(nav), 0);
  assert.equal(real().filter(Boolean).length, 1, 'the garage still reads the pad');
  hold.release();
  assert.equal(gamePads(nav), 1);
  assert.equal(Object.hasOwn(nav, 'getGamepads'), false);
});

test('B that closed the garage stays away from the game until it is up', () => {
  const { pad, nav, hold, tick } = rig();
  hold.hide();
  pad.buttons[1].pressed = true;
  hold.release();
  assert.equal(gamePads(nav), 0, 'the game must not see the B that closed the garage');
  tick(); tick();
  assert.equal(gamePads(nav), 0);
  pad.buttons[1].pressed = false;
  tick();
  assert.equal(gamePads(nav), 1);
});

test('a button that never comes up: the pad goes back after maxMs', () => {
  const { pad, nav, hold, tick } = rig();
  hold.hide();
  pad.buttons[0].pressed = true;
  hold.release();
  for (let i = 0; i < 140; i++) tick(16);
  assert.equal(gamePads(nav), 1);
});

test('the garage opens again while it waits: the pad stays hidden, and the real one is kept', () => {
  const { pad, nav, hold, tick } = rig();
  hold.hide();
  pad.buttons[1].pressed = true;
  hold.release();
  const real = hold.hide();
  assert.equal(typeof real, 'function');
  pad.buttons[1].pressed = false;
  tick();
  assert.equal(gamePads(nav), 0, 'open again: still hidden');
  hold.release();
  assert.equal(gamePads(nav), 1);
});

test('padsPressed', () => {
  assert.equal(padsPressed([null, { connected: true, buttons: [{ pressed: false }] }]), false);
  assert.equal(padsPressed([{ connected: true, buttons: [{ pressed: false }, { pressed: true }] }]), true);
  assert.equal(padsPressed([{ connected: false, buttons: [{ pressed: true }] }]), false);
  assert.equal(padsPressed(null), false);
});

test('a pedal held down (the brake trigger) does not keep the pad from the game', () => {
  const { pad, nav, hold } = rig();
  hold.hide();
  pad.buttons[6].pressed = true; pad.buttons[6].value = 1;
  hold.release();
  assert.equal(gamePads(nav), 1, 'the pad goes back at once: the game reads the pedal as a level');
  assert.equal(padsPressed([{ connected: true, buttons: [{}, {}, {}, {}, {}, {}, { pressed: true }, { pressed: true }] }]), false);
});
