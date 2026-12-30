// The Strava button of the start menu: whoever only opens the page asks no server (../README.md, "How the game starts").
import test from 'node:test';
import assert from 'node:assert/strict';
import { attachStravaFront } from './strava-front.js';

/** As much of an element as the button's row needs; what it is asked for is there. */
function element() {
  const parts = new Map(), runs = new Map();
  return {
    style: {}, textContent: '', hidden: false,
    append() {}, focus() {}, closest: () => null,
    querySelector(name) { if (!parts.has(name)) parts.set(name, element()); return parts.get(name); },
    addEventListener(type, run, { once = false } = {}) { runs.set(type, [...(runs.get(type) ?? []), { run, once }]); },
    fire(type) { const all = runs.get(type) ?? []; runs.set(type, all.filter((x) => !x.once)); for (const { run } of all) run(); },
  };
}

test('the Strava button asks for its app when the visitor comes to it, not when the page opens', () => {
  let asked = 0;
  const strava = { askApp: () => { asked++; }, knownApp: () => null, view: () => ({ connected: false }) };
  const doc = { head: element(), getElementById: () => null, createElement: element };
  const { box } = attachStravaFront({ row: element(), doc, win: { localStorage: { getItem: () => null }, addEventListener() {} }, strava });
  const button = box.querySelector('#strava-front-connect');
  assert.equal(asked, 0, 'the page is open');
  button.fire('pointerenter'); button.fire('pointerenter');
  assert.equal(asked, 1, 'the pointer comes to it');
  assert.equal(attachStravaFront({ row: element(), doc: { ...doc, getElementById: () => box }, strava }), null, 'one button only');
});

test('the Strava button asks for its app when the keys or a controller come to it', () => {
  let asked = 0;
  const strava = { askApp: () => { asked++; }, knownApp: () => null, view: () => ({ connected: false }) };
  const { box } = attachStravaFront({ row: element(), doc: { head: element(), getElementById: () => null, createElement: element }, win: { localStorage: { getItem: () => null } }, strava });
  box.querySelector('#strava-front-connect').fire('focus');
  assert.equal(asked, 1);
});
