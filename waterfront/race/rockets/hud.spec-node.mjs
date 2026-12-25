// Run: node --test waterfront/race/rockets/hud.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRocketHud } from './hud.js';

/** A page with just what the line asks for. */
function page() {
  const node = () => ({ style: {}, classList: { toggle() {} }, setAttribute() {}, append() {}, remove() {}, textContent: '', hidden: false });
  const kbd = node(), line = Object.assign(node(), { querySelector: (q) => (q === 'kbd' ? kbd : node()), querySelectorAll: () => [node(), node(), node()] });
  const doc = { head: node(), getElementById: () => null, querySelector: () => null, createElement: (tag) => (tag === 'div' ? line : node()) };
  return { parent: { ownerDocument: doc, append() {} }, kbd };
}

/** A controller is plugged in, or no longer (key-names.mjs asks the browser). */
const plug = (on) => Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => (on ? [{ connected: true, axes: [], buttons: [] }] : []) });

test('the rocket line names X at a keyboard and Y with a controller, also one that is plugged in during the race', () => {
  const { parent, kbd } = page(), hud = createRocketHud({ parent }), full = { rounds: 3, most: 3, reload: 0 };
  const said = () => { for (let n = 0; n < 120; n++) hud.update(full, true); return kbd.textContent; }; // (it asks every 120 looks)
  hud.show(true);
  assert.equal(said(), 'X');
  plug(true);
  assert.equal(said(), 'Y');
  plug(false);
  assert.equal(said(), 'X');
});
