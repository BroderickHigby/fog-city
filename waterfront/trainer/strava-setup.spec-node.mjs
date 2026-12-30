// The one-time Strava setup: the exact values Strava's form asks for, and what the pasted app must look like.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRAVA_APP, STRAVA_API_PAGE, setupMarkup, readApp } from './strava-setup.mjs';

test('the setup names Strava\'s page and the values its form needs', () => {
  const html = setupMarkup('x');
  assert.equal(STRAVA_API_PAGE, 'https://www.strava.com/settings/api');
  assert.ok(html.includes(`href="${STRAVA_API_PAGE}"`));
  for (const [k, v] of STRAVA_APP) { assert.ok(html.includes(k)); assert.ok(html.includes(v)); }
  assert.deepEqual(Object.fromEntries(STRAVA_APP)['Authorization Callback Domain'], 'fogcity.fun');
  for (const id of ['x-open', 'x-id', 'x-secret', 'x-save', 'x-note']) assert.ok(html.includes(`id="${id}"`), id);
});

test('a pasted app is checked before anything connects', () => {
  const secret = 'a'.repeat(40);
  assert.deepEqual(readApp(' 123456 ', ` ${secret} `), { id: '123456', secret });
  assert.match(readApp('', secret).error, /Client ID/);
  assert.match(readApp('12ab', secret).error, /Client ID/);
  assert.match(readApp('123', 'short').error, /Client Secret/);
  assert.match(readApp('123', 'g'.repeat(40)).error, /Client Secret/);
});
