import test from 'node:test';
import assert from 'node:assert/strict';
import { keysGone } from './index.js';

const away = { visible: true, focused: false, driving: true, pad: false, touch: false };

test('the page says so when another program has the keyboard during a drive', () => assert.equal(keysGone(away), true));

test('it stays quiet in the menu, in a hidden tab, with the keyboard, with a pad and on a touch screen', () => {
  for (const change of [{ driving: false }, { visible: false }, { focused: true }, { pad: true }, { touch: true }])
    assert.equal(keysGone({ ...away, ...change }), false, JSON.stringify(change));
});
