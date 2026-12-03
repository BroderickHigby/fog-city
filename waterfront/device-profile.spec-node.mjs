import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceProfile, isHandheld, capTextureSize, PHONE_TEXTURE_LIMIT } from './device-profile.mjs';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const q = (s = '') => new URLSearchParams(s);

test('iPhone, iPad and Android count as handheld; a Mac does not', () => {
  assert.ok(isHandheld({ userAgent: IPHONE }));
  assert.ok(isHandheld({ userAgent: MAC, maxTouchPoints: 5 }), 'iPadOS reports a Mac user agent');
  assert.ok(isHandheld({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' }));
  assert.ok(!isHandheld({ userAgent: MAC, maxTouchPoints: 0 }));
  assert.ok(isHandheld({ userAgent: '' }, { coarse: true, shortSide: 390 }), 'small touch screen');
  assert.ok(!isHandheld({ userAgent: '' }, { coarse: true, shortSide: 1080 }), 'large touch monitor');
});

test('a phone starts low with capped textures unless it asks for high', () => {
  const phone = deviceProfile(q(), { userAgent: IPHONE });
  assert.deepEqual([phone.low, phone.lite, phone.textureLimit], [true, true, PHONE_TEXTURE_LIMIT]);
  const high = deviceProfile(q('quality=high'), { userAgent: IPHONE });
  assert.deepEqual([high.low, high.lite, high.textureLimit], [false, false, null]);
  const desktop = deviceProfile(q(), { userAgent: MAC });
  assert.deepEqual([desktop.low, desktop.textureLimit], [false, null]);
  assert.equal(deviceProfile(q('quality=low'), { userAgent: MAC }).low, true);
});

test('the texture cap only lowers the renderer limit', () => {
  const renderer = { capabilities: { maxTextureSize: 16384 } };
  capTextureSize(renderer, null);
  assert.equal(renderer.capabilities.maxTextureSize, 16384);
  capTextureSize(renderer, 1024);
  assert.equal(renderer.capabilities.maxTextureSize, 1024);
  capTextureSize(renderer, 4096);
  assert.equal(renderer.capabilities.maxTextureSize, 1024);
});
