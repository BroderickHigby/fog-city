// Guards the "no real brands" rule for the Waterfront game: no real business, operator or sponsor
// name that was removed from the city's signs may come back in text the game can show.
// It scans every quoted string in the game's code and data (signs, sight cards, menus, map labels,
// storefront names). Comments, URLs, file paths, ids and photo-licence credits are not shown to the
// player, so they are skipped. Painted sign textures can't be read here: see README in this folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {REPLACED_REAL_NAMES} from './real-names.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const listed = execFileSync('git', ['ls-files', 'waterfront', 'public/tiles/sf/storefront-names.json',
  'src/render/storefront-lettering.ts', 'src/render/street-detail.ts'], {cwd: root, encoding: 'utf8'})
  .trim().split('\n');
// Credits keep real photographers' titles and licence links on purpose; they are attribution, not signs.
const skipped = /(\.spec-node\.mjs|\/brand-check\/|\/credits|sources\.json|SOURCES|README)/;
const files = listed.filter((f) => /\.(m?js|ts|json|html)$/.test(f) && !skipped.test(f));

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const literals = (s) => [...s.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)]
  .map((m) => m[1] ?? m[2] ?? m[3]);
// JSON is parsed, so an escaped name (\\u0069) is read as the player sees it.
const jsonStrings = (v) => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(jsonStrings) : [];
// Ids, keys and asset paths ("boudin-at-wharf", "./vesuvio.webp") are never drawn as text.
const shown = (t) => !/^[a-z0-9_.\-/]+$/.test(t) && !/^(\.{0,2}\/|https?:)/.test(t);
const clean = (t) => t.replace(/https?:\/\/\S+/g, ' ');
const pattern = (name) => new RegExp('(?<![\\w-])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  .replace(/'/g, "['’]") + '(?![\\w-])', 'i');
const patterns = REPLACED_REAL_NAMES.map((n) => [n, pattern(n)]);

export function realNamesIn(text) {
  return patterns.filter(([, re]) => re.test(text)).map(([n]) => n);
}

test('the scan really covers the game text', () => {
  assert.ok(files.length > 300, `only ${files.length} files scanned`);
  assert.ok(files.includes('public/tiles/sf/storefront-names.json'));
  assert.ok(files.includes('waterfront/businesses/sites.json'));
});

test('the matcher catches a real name and leaves ids and lookalikes alone', () => {
  assert.deepEqual(realNamesIn('BLUE & GOLD FLEET'), ['Blue & Gold']);
  assert.deepEqual(realNamesIn('Boudin Bakery at the Wharf'), ['Boudin']);
  assert.deepEqual(realNamesIn('Little Original Joe’s'), ['Original Joe']);
  assert.deepEqual(realNamesIn('Tern & Tide Fleet'), []);
  assert.ok(!shown('boudin-at-wharf') && !shown('./vesuvio.webp'));
});

test('no replaced real business name appears in game-facing text', () => {
  const found = [];
  for (const file of files) {
    const source = readFileSync(root + file, 'utf8');
    const strings = file.endsWith('.html') ? [source.replace(/<[^>]+>/g, ' ')]
      : file.endsWith('.json') ? jsonStrings(JSON.parse(source)) : literals(stripComments(source));
    for (const text of strings) {
      if (!shown(text)) continue;
      for (const name of realNamesIn(clean(text))) found.push(`${file}: "${name}" in ${JSON.stringify(text.slice(0, 80))}`);
    }
  }
  assert.deepEqual(found, [], 'Replace these with invented names (CLAUDE.md: no real brands)');
});
