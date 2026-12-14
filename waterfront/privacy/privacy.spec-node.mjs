// The privacy and support pages (fogcity.fun/privacy/, /support/). The App Store needs both
// addresses, and both apps open them inside their own windows, also offline, so the pages must
// stand alone. The policy's claims about analytics are checked against the code that does it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyticsConfig } from '../analytics.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => fs.readFileSync(path.join(here, '..', file), 'utf8');
const pages = { privacy: read('privacy/index.html'), support: read('support/index.html') };
const CONTACT = 'mailto:support@fogcity.fun';

test('pages: each stands alone, with no script and nothing from another site', () => {
  for (const [name, html] of Object.entries(pages)) {
    assert.match(html, /<html lang="en">/, name);
    assert.match(html, /<meta name="viewport"/, name);
    assert.match(html, /<title>Fog City [a-z ]+<\/title>/, name);
    assert.doesNotMatch(html, /<script/i, name + ' (the apps block scripts from the network, and the page needs none)');
    assert.doesNotMatch(html, /\b(?:src|href)="(?:https?:)?\/\//i, name + ' links nothing from another site');
    assert.ok(html.includes(CONTACT), name + ' names the contact address');
  }
  assert.match(pages.privacy, /href="\.\/page\.css"/);
  assert.match(pages.support, /href="\.\.\/privacy\/page\.css"/);
  assert.ok(pages.support.includes('href="../privacy/#delete"'));
  assert.ok(pages.privacy.includes('id="delete"'));
});

test('privacy: says what the apps and the website keep, and how to delete it', () => {
  const html = pages.privacy;
  assert.match(html, /Last updated [A-Z][a-z]+ \d{1,2}, 20\d\d/);
  assert.match(html, /apps collect nothing/);
  assert.match(html, /PostHog/);
  assert.match(html, /Delete my data/);
  assert.match(html, /Do Not Track or Global Privacy Control/);
  assert.match(html, /\?analytics=off/);
});

test('privacy: the analytics claims match the code', () => {
  const base = { key: 'phc_abc123', hostname: 'fogcity.fun' };
  assert.equal(analyticsConfig(base).on, true);
  assert.equal(analyticsConfig({ ...base, doNotTrack: '1' }).on, false);
  assert.equal(analyticsConfig({ ...base, gpc: true }).on, false);
  assert.equal(analyticsConfig({ ...base, search: '?analytics=off' }).on, false);
  const code = read('analytics.mjs');
  assert.match(code, /persistence: 'localStorage'/, 'no cookies');
  assert.match(code, /disable_session_recording: true/, 'no session recordings');
  assert.match(code, /autocapture: false/);
});

test('build and menu: the release builds both pages, and the game menu links them', () => {
  const build = read('build.mjs');
  assert.match(build, /privacy: path\.join\(root, 'privacy\/index\.html'\)/);
  assert.match(build, /support: path\.join\(root, 'support\/index\.html'\)/);
  const game = read('index.html');
  const start = game.indexOf('<details class="opt-group opt-sources">');
  const block = game.slice(start, game.indexOf('</details>', start));
  assert.ok(start > 0);
  assert.match(block, /<summary>Privacy, sources and credits<\/summary>/);
  assert.match(block, /<a href="\.\/privacy\/" target="_blank" rel="noopener">Privacy policy<\/a>/);
  assert.match(block, /<a href="\.\/support\/" target="_blank" rel="noopener">Support<\/a>/);
});
