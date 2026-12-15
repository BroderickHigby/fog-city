import assert from 'node:assert/strict';
import test from 'node:test';
import { qualitySource } from '../load-time/quality.js';
import { browserFrame, frameRatio } from './browser-frame.js';

const auto = { level: 'high', source: 'auto', cinema: false };
const small = { hardwareConcurrency: 4 };
const large = { hardwareConcurrency: 12, deviceMemory: 8 };

test('direct links and app launches keep their renderer, as do saved or explicit graphics choices', () => {
  assert.equal(browserFrame(0, auto, small), null);
  for (const override of [{ source: 'flag' }, { source: 'saved' }, { cinema: true }]) {
    assert.equal(browserFrame(5, { ...auto, ...override }, small), null);
  }
});

test('use the lightest automatic buffer for integrated graphics, four cores or 4 GB', () => {
  const low = browserFrame(10, { ...auto, level: 'low' }, large);
  assert.deepEqual(low, { limited: true, pixels: 921600 });
  assert.deepEqual(browserFrame(10, auto, small), low);
  assert.deepEqual(browserFrame(10, auto, { deviceMemory: 4 }), low);
  // Missing hints are common in WebKit. Keep the GPU decision.
  assert.deepEqual(browserFrame(10, auto, {}), { limited: false, pixels: 3686400 });
  assert.deepEqual(browserFrame(10, { ...auto, level: 'medium' }, { hardwareConcurrency: 0 }), { limited: false, pixels: 2073600 });
});

test('a resize preserves the 3D pixel budget, aspect ratio and frame-rate watch step', () => {
  const light = browserFrame(10, auto, small);
  const full = browserFrame(10, auto, large);
  for (const frame of [light, full]) {
    for (const [w, h] of [[3840, 2160], [1536, 864], [844, 390], [390, 844], [3440, 1440]]) {
      const ratio = frameRatio(frame, w, h, 2, false);
      assert.ok(Math.floor(w * ratio) * Math.floor(h * ratio) <= frame.pixels);
      assert.equal(ratio, frameRatio(frame, h, w, 2, false));
      assert.ok(frameRatio(frame, w, h, 2, true) <= Math.min(ratio, 1));
    }
  }
  assert.equal(frameRatio(light, 1536, 864, 2, false), 1280 / 1536);
  assert.equal(frameRatio(light, 844, 390, 2, false), 1);
  assert.equal(frameRatio(full, 844, 390, 2, false), 1.5);
  assert.equal(frameRatio(full, 844, 390, 0.8, false), 0.8);
});

test('reload keeps the automatic resolution without overriding an explicit quality link', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'history');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'history', original);
    else delete globalThis.history;
  });
  globalThis.history = { state: { fcAutoQuality: 'low' } };
  assert.equal(qualitySource('?quality=low'), 'auto');
  assert.equal(qualitySource('?quality=medium'), 'flag');
  assert.equal(qualitySource('?quality=high'), 'flag');
  globalThis.history.state = null;
  assert.equal(qualitySource('?quality=low'), 'flag');
});
