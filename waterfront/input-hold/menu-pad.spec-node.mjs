import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { menuPadThisFrame } from './menu-pad.mjs';

test('the menu open in a paused race: the frame reads the pad', () => {
  assert.equal(menuPadThisFrame({ mode: 'driver', menuOpen: true, simSteps: false }), true);
  assert.equal(menuPadThisFrame({ mode: 'tour', menuOpen: true, simSteps: false }), true);
});

test('the sim steps (its own menuPad reads the pad), or no menu, or the start menu or flight: no second read', () => {
  assert.equal(menuPadThisFrame({ mode: 'driver', menuOpen: true, simSteps: true }), false);
  assert.equal(menuPadThisFrame({ mode: 'driver', menuOpen: false, simSteps: false }), false);
  assert.equal(menuPadThisFrame({ mode: 'intro', menuOpen: true, simSteps: false }), false);
  assert.equal(menuPadThisFrame({ mode: 'flight', menuOpen: true, simSteps: false }), false);
});

test('main.js: the frame reads the pad for the menu while a race is paused', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  const frame = main.slice(main.indexOf('  function frame(ms) {'), main.indexOf('  function frame(ms) {') + 1500);
  assert.match(frame, /if \(menuPadThisFrame\(\{ mode, menuOpen: !\$\('options'\)\.hidden, simSteps: !racePaused \}\)\) menuPad\(currentPad\(\)\);/);
});
