// Run by pnpm test:waterfront in CI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadsBehindMenu, menuFault } from './menu-first.mjs';

const menu = (more = {}) => ({ online: true, eagerGame: false, menuUsable: true, gameAskedMs: null, pageLoadedMs: 300, photo: { loading: false }, ...more });

test('the address says if the city waits for the press', () => {
  assert.equal(loadsBehindMenu('https://fogcity.fun/'), true);
  assert.equal(loadsBehindMenu('https://fogcity.fun/?bgLoad=0'), false);
});

test('the menu first, then the city behind it: fine, loaded or not', () => {
  assert.equal(menuFault(menu(), true), null);
  assert.equal(menuFault(menu({ eagerGame: true, gameAskedMs: 340 }), true), null);
});

test('a menu that cannot be used first is a fault, with and without the city behind it', () => {
  assert.match(menuFault(menu({ menuUsable: false }), true), /could not be used/);
  assert.match(menuFault(menu({ menuUsable: false }), false), /could not be used/);
  assert.match(menuFault(menu({ eagerGame: true, gameAskedMs: 120 }), true), /before the start menu/);
  assert.match(menuFault(menu({ eagerGame: true, gameAskedMs: 120, pageLoadedMs: 0 }), true), /before the start menu/);
  assert.match(menuFault(menu({ photo: { loading: true } }), true), /covered/);
});

test('where the city waits for the press, the old rule stands', () => {
  assert.equal(menuFault(menu(), false), null);
  assert.match(menuFault(menu({ eagerGame: true, gameAskedMs: 340 }), false), /before choosing Play Online/);
});
