import test from 'node:test';
import assert from 'node:assert/strict';
import { startAudioContext } from './audio-start.mjs';

test('a district first-frame audio start can recover on the first trusted driving input', () => {
  for (const gesture of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'touchend', 'click']) {
    const handlers = new Map();
    const input = { addEventListener(type, callback, { signal }) {
      handlers.set(type, callback);
      signal.addEventListener('abort', () => handlers.delete(type), { once: true });
    } };
    const context = new EventTarget();
    let attempts = 0;
    context.state = 'suspended';
    context.resume = async () => { attempts++; };
    startAudioContext(context, input);
    assert.equal(attempts, 1);
    handlers.get(gesture)({ isTrusted: false });
    assert.equal(attempts, 1);
    handlers.get(gesture)({ isTrusted: true });
    assert.equal(attempts, 2);
    context.state = 'running';
    context.dispatchEvent(new Event('statechange'));
    assert.equal(handlers.size, 0);
  }
});
