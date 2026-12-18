import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHandheld } from './device-profile.mjs';
import { qualityLevel } from './load-time/quality.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';

test('iPhone, iPad and Android count as handheld; a Mac does not', () => {
  assert.ok(isHandheld({ userAgent: IPHONE }));
  assert.ok(isHandheld({ userAgent: MAC, maxTouchPoints: 5 }), 'iPadOS reports a Mac user agent');
  assert.ok(isHandheld({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' }));
  assert.ok(!isHandheld({ userAgent: MAC, maxTouchPoints: 0 }));
  assert.ok(isHandheld({ userAgent: '' }, { coarse: true, shortSide: 390 }), 'small touch screen');
  assert.ok(!isHandheld({ userAgent: '' }, { coarse: true, shortSide: 1080 }), 'large touch monitor');
});

test('a phone with no flag starts Low; a flag still wins; a desktop keeps its GPU class', () => {
  assert.equal(qualityLevel('', 'Apple GPU', true), 'low', 'Safari on an iPhone reports "Apple GPU" (Medium on a Mac)');
  assert.equal(qualityLevel('?quality=high', 'Apple GPU', true), 'high');
  assert.equal(qualityLevel('?quality=medium', 'Apple GPU', true), 'medium');
  assert.equal(qualityLevel('', 'NVIDIA GeForce RTX 4080', false), 'high');
});
