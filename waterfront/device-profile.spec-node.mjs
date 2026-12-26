import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handheldRatio, handheldStreetMaps, isHandheld } from './device-profile.mjs';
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

test('a phone draws two pixels for one of the page\'s; a tablet as many as a phone\'s work allows', () => {
  assert.equal(handheldRatio(874, 402, 3), 2, 'iPhone 17 Pro');
  assert.equal(handheldRatio(402, 874, 3), 2, 'the same held upright');
  assert.equal(handheldRatio(956, 440, 3), 2, 'iPhone 17 Pro Max');
  const pad = handheldRatio(1376, 1032, 2);
  assert.ok(pad > 1.15 && pad < 1.25 && 1376 * 1032 * pad ** 2 <= 2_000_001, '13-inch iPad');
  assert.equal(handheldRatio(2400, 1600, 2), 1, 'never under one');
  assert.equal(handheldRatio(874, 402, 1), 1, 'a screen with no finer pixels');
  assert.equal(handheldRatio(874, 402, 3, 1.4), 1.4, 'lowered by the frame-rate watch');
});

test('a phone keeps plain streets until the address asks for their grain', () => {
  assert.equal(handheldStreetMaps(new URLSearchParams('?quality=low')), 'none');
  assert.equal(handheldStreetMaps(new URLSearchParams('?quality=low&streetGrain=1')), 'albedo');
  assert.equal(handheldStreetMaps(new URLSearchParams('?streetGrain=0')), 'none');
});
