// LC_ALL=C node --test waterfront/race/menu-pad.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { MENU_PAD, moveHighlight, padBackCloses, padEdges } from './menu-pad.mjs';

const pad = (...down) => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })) });
const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('the d-pad moves the highlight one row and stays on the list', () => {
  assert.equal(moveHighlight(0, 7, 1), 1);
  assert.equal(moveHighlight(1, 7, -1), 0);
  assert.equal(moveHighlight(0, 7, -1), 0);
  assert.equal(moveHighlight(6, 7, 1), 6);
  assert.equal(moveHighlight(3, 0, 1), 0);
});

test('a held d-pad moves one row per press (rising edge only)', () => {
  const was = new Map();
  assert.equal(padEdges(was, pad(MENU_PAD.down), [12, 13])[13], true);
  assert.equal(padEdges(was, pad(MENU_PAD.down), [12, 13])[13], false);
  assert.equal(padEdges(was, pad(), [12, 13])[13], false);
  assert.equal(padEdges(was, pad(MENU_PAD.down), [12, 13])[13], true);
  assert.equal(padEdges(was, null, [12, 13])[12], false);
});

test('B closes only the result card (not a race, not the offer, not the opening run)', () => {
  assert.equal(padBackCloses('result'), true);
  for (const p of ['idle', 'offered', 'grid', 'countdown', 'racing', 'banner']) assert.equal(padBackCloses(p), false, p);
  assert.equal(padBackCloses('result', true), false);
});

test('View, T and Enter start the highlighted row; the list opens on row 1 (playthrough race-pad: the pad could start only row 1)', () => {
  const menu = src('./field-game.js'), race = src('./index.js'), hint = src('./start-hint-view.js');
  assert.match(race, /menu\.pickSelected\(\);\n\s*return state\.phase === 'grid';/);
  assert.match(menu, /if \(e\.key === 'Enter'\) \{ pick\(sel\);/);
  assert.match(menu, /items = coursesByDistance\(courses, x, z\); sel = 0;/);
  assert.match(race, /onPadMove: \(step\) => menu\.move\(step\)/);
  assert.match(hint, /if \(listOpen && !menuOpen && onPadMove/);
});

test('A and B on the result card and in the list of races: main.js asks them before it reads the pad for the car', () => {
  // (A the rematch or the marked race, B back to the shift or no race: playthrough race-pad, where B once did nothing)
  const main = src('../main.js'), race = src('./index.js'), call = "race?.padCard({ a, b, driving, car })) { menuPadLatched = true; return true; }";
  assert.ok(main.includes(call), 'the press is latched: it neither boosts nor drifts');
  assert.ok(main.indexOf('padInMenu = menuPad(pad);') > 0 && main.indexOf('padInMenu = menuPad(pad);') < main.search(/scripted\?\.input \?\? \w*\(?manualInput\(pad\)/));
  const card = race.slice(race.indexOf('padCard({ a = false'), race.indexOf('resultUp:'));
  assert.match(card, /if \(menu\.isOpen\(\)\) \{ if \(b\) menu\.close\(\); else if \(a\) menu\.pickSelected\(\); return true; \}/);
  assert.match(card, /if \(press\.close\) this\.stop\(car\); else if \(press\.start\) pendingHorn = true;/);
});

test('Y alone is not for the list of races: it stays the door there, as it was before Y became the other button of a mission\'s result', () => {
  assert.match(src('../main.js'), /\(a \|\| b \|\| x\) && race\?\.padCard\(/);
});
