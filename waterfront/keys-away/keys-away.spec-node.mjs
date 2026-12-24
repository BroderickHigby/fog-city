import test from 'node:test';
import assert from 'node:assert/strict';
import { keysGone, restsNow, REST_AFTER_MS, REST_FPS } from './index.js';

const away = { visible: true, focused: false, driving: true, pad: false, touch: false };

test('the page says so when another program has the keyboard during a drive', () => assert.equal(keysGone(away), true));

test('it stays quiet in the menu, in a hidden tab, with the keyboard, with a pad and on a touch screen', () => {
  for (const change of [{ driving: false }, { visible: false }, { focused: true }, { pad: true }, { touch: true }])
    assert.equal(keysGone({ ...away, ...change }), false, JSON.stringify(change));
});

test('a window that nobody uses draws a few pictures a second, and all of them again with the keyboard or a pad', () => {
  const drawn = (since, pad) => { let n = 0, drawnAt = 0; for (let i = 0, now; i < 60; i++) { now = REST_AFTER_MS + (i * 1000) / 60; if (!restsNow({ since, now, drawnAt, pad })) { n++; drawnAt = now; } } return n; };
  assert.ok(drawn(0, false) <= REST_FPS && drawn(0, false) >= REST_FPS - 3, `${drawn(0, false)} pictures`);
  assert.equal(drawn(null, false), 60);
  assert.equal(drawn(0, true), 60);
  assert.equal(drawn(REST_AFTER_MS, false), 60); // (not in its first seconds)
});
