// Run by pnpm test:waterfront in CI. Keep one guide and fail when its entry points drift.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('Claude and contributor entry points refer to the shared Fog City guide', () => {
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md$/m);
  assert.match(read('CLAUDE.md'), /^@docs\/quality\.md$/m);
  assert.ok(read('README.md').includes('](AGENTS.md)'));
  assert.ok(read('docs/CONTRIBUTING_FEATURES.md').includes('](../AGENTS.md)'));
  assert.ok(read('.github/pull_request_template.md').includes(
    '](https://github.com/BroderickHigby/fog-city/blob/main/AGENTS.md)'));
});

test('the shared guide points to existing platform instructions and regression checks', () => {
  const guide = read('AGENTS.md');
  const links = new Set(Array.from(guide.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g), m => m[1]));
  for (const path of ['waterfront/README.md', 'macos/README.md', 'ios/README.md',
    'waterfront/phone-race/README.md', 'docs/quality.md', 'docs/roadmap.md', 'scripts/qa/waterfront/README.md', '.github/workflows/waterfront-pages.yml']) {
    assert.ok(links.has(path), 'Missing guide reference to ' + path);
  }
  for (const path of links) {
    if (!/^https?:/.test(path)) assert.ok(existsSync(new URL(path, root)), 'Missing guide target ' + path);
  }
});
