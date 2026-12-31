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

// (seen by the robots, 2026-12-30: "HIT! Dax flipped" lay on Dax's words for 24 seconds of a race with many rockets)
test('the line of a hit and the warning of a missile stand under all that shows at the top middle, and go up again after it', () => {
  /** A page whose boxes are `high` px tall; `at` says where the others stand: { id: [left, top, right, bottom] }, and a line stands where its CSS and --under put it. */
  const at = { 'race-status': [500, 14, 780, 54] }, made = {}, own = { 'race-rockets-line': [104, 42], 'race-rockets-incoming': [150, 40] };
  const node = () => ({ style: { setProperty(k, v) { this[k] = v; } }, classList: { toggle() {} }, setAttribute() {}, append() {}, remove() {}, textContent: '', hidden: false, querySelector: () => node(), querySelectorAll: () => [],
    getBoundingClientRect() {
      const mine = own[this.id]; if (!mine) return { left: 0, top: 0, right: 0, bottom: 0, width: 0 };
      const top = Math.max(mine[0], parseFloat(this.style['--under'] ?? 0)); return { left: 520, right: 760, width: 240, top, bottom: top + mine[1] };
    } });
  const doc = { head: node(), querySelector: () => null, getElementById: (id) => at[id] && { hidden: false, style: { top: at[id][1] + 'px' }, getBoundingClientRect: () => { const [left, top, right, bottom] = at[id]; return { left, top, right, bottom, width: right - left }; } },
    createElement: () => { const n = node(); return new Proxy(n, { set(t, k, v) { t[k] = v; if (k === 'id') made[v] = t; return true; } }); } };
  const hud = createRocketHud({ parent: { ownerDocument: doc, append() {}, getBoundingClientRect: () => ({ top: 0 }) } }), box = (id) => made[id].getBoundingClientRect();
  // (a frame of the game: first the rockets' part, then the race's own screen, where he begins to speak and the turn shows)
  const frames = (n, screen = () => {}) => { for (let k = 0; k < n; k++) { hud.update({ rounds: 3, most: 8, reload: 0 }, true); if (!k) screen(); hud.below?.(); } }, line = 'race-rockets-line', warning = 'race-rockets-incoming';
  hud.show(true); hud.line({ kind: 'hit', text: 'HIT! Dax flipped' });
  assert.equal(box(line).top, 104, 'with room it stands where it always stood');
  frames(1, () => { at['race-turn'] = [560, 58, 720, 92]; }); frames(9);
  frames(1, () => { at['race-caption'] = [480, 74, 800, 141]; }); // (he says something: not a frame later, that is seen as a jump over his words)
  assert.ok(box(line).top >= 141 && box(line).top < 155, 'under his words in the same frame: ' + box(line).top);
  frames(2); frames(1, () => { at['race-turn'] = [560, 149, 720, 183]; }); // (the turn goes under his words a moment after them, with the same words)
  assert.ok(box(line).top >= 183 && box(line).top < 200, 'under the turn, close to it: ' + box(line).top);
  hud.incoming('BOOST to dodge', 1);
  assert.ok(box(warning).top >= box(line).bottom && box(warning).top < box(line).bottom + 20, 'the warning under the line of the hit');
  frames(8, () => { at['race-turn'] = [100, 149, 300, 183]; }); // (beside it: not in the way)
  assert.ok(box(line).top >= 141 && box(line).top < 155, 'under his words only: ' + box(line).top);
  frames(1, () => { delete at['race-caption']; });
  assert.deepEqual([box(line).top, box(warning).top], [104, 154], 'and up again');
  // The next hit comes in the frame in which he says words as long as his last ones: nothing on the screen looks new, the line is.
  const says = () => { at['race-caption'] = [480, 74, 800, 141]; };
  frames(8, says); hud.line(null); hud.incoming(null); frames(3, () => { delete at['race-caption']; });
  hud.line({ kind: 'hit', text: 'HIT! Dax flipped' }); frames(1, says);
  assert.ok(box(line).top >= 141 && box(line).top < 155, 'under them at once: ' + box(line).top);
  hud.line(null); frames(3, () => { delete at['race-caption']; });
  hud.incoming('BOOST to dodge', 1); frames(1, says);
  assert.ok(box(warning).top >= 150 && box(warning).top < 200, 'the warning too: ' + box(warning).top);
});
