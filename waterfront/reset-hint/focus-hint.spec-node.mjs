// The line that shows when another window has the keyboard (focus-hint.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFocusHint, FOCUS_HINT_AFTER } from './focus-hint.js';

test('the line shows when the keys go to another window, and goes at once when they are back', () => {
  let focus = true;
  const hint = createFocusHint({ parent: null, hasFocus: () => focus }), run = (seconds, s) => { let lost; for (let i = 0; i < seconds * 60; i++) lost = hint.update({ driving: true, dt: 1 / 60, ...s }); return lost; };
  assert.equal(run(3), false);
  assert.equal(hint.info().shown, false);
  focus = false;
  assert.equal(run(.2), true, 'the held keys are let go at once');
  assert.equal(hint.info().shown, false, 'no flicker for a short loss');
  run(FOCUS_HINT_AFTER);
  assert.equal(hint.info().shown, true);
  focus = true;
  run(.02);
  assert.equal(hint.info().shown, false);
  // Not for thumbs, a gamepad, or nobody at the wheel.
  focus = false;
  for (const s of [{ touch: true }, { pad: true }, { driving: false }]) { run(3, s); assert.equal(hint.info().shown, false); }
});
