import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsConfig, deviceProperties, track } from './analytics.mjs';

const live = { key: 'phc_abc123', host: 'https://us.i.posthog.com', hostname: 'fogcity.fun' };

test('analytics is on only for the hosted site with a key', () => {
  assert.deepEqual(analyticsConfig(live), { on: true, key: 'phc_abc123', host: 'https://us.i.posthog.com' });
  assert.equal(analyticsConfig({ ...live, key: '' }).on, false);
  assert.equal(analyticsConfig({ ...live, key: 'not-a-key' }).on, false);
  for (const hostname of ['localhost', '127.0.0.1', 'mac.local']) assert.equal(analyticsConfig({ ...live, hostname }).on, false);
});

test('automated browsers, Do Not Track, GPC and ?analytics=off send nothing', () => {
  assert.equal(analyticsConfig({ ...live, webdriver: true }).reason, 'automated');
  assert.equal(analyticsConfig({ ...live, doNotTrack: '1' }).reason, 'do not track');
  assert.equal(analyticsConfig({ ...live, gpc: true }).reason, 'do not track');
  assert.equal(analyticsConfig({ ...live, search: '?analytics=off' }).reason, 'opted out');
});

test('the EU host is kept and anything but https falls back to the US host', () => {
  assert.equal(analyticsConfig({ ...live, host: 'https://eu.i.posthog.com/' }).host, 'https://eu.i.posthog.com');
  assert.equal(analyticsConfig({ ...live, host: 'http://evil.example' }).host, 'https://us.i.posthog.com');
  assert.equal(analyticsConfig({ ...live, host: 'nonsense' }).host, 'https://us.i.posthog.com');
});

test('device properties name the platform and quality tier', () => {
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const macApp = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const iosApp = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  assert.deepEqual(deviceProperties({ userAgent: chrome }), { platform: 'web-desktop', quality: 'high' });
  assert.equal(deviceProperties({ userAgent: chrome, coarse: true, search: '?quality=low' }).quality, 'low');
  assert.equal(deviceProperties({ userAgent: chrome, coarse: true }).platform, 'web-touch');
  assert.equal(deviceProperties({ userAgent: macApp }).platform, 'mac-app');
  assert.equal(deviceProperties({ userAgent: iosApp }).platform, 'ios-app');
});

test('tracking before the decision never throws', () => {
  assert.doesNotThrow(() => { for (let i = 0; i < 100; i++) track('fare_complete', { cents: 1 }); });
});
