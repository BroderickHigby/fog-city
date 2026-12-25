import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { STREET_TABLES } from '../../../waterfront/load-time/street-tables.mjs';
import { aliases, fictionalDirectory, fictionalTables } from './fictional-shops.mjs';

const read = name => JSON.parse(readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url)));
const shops = read('storefronts.json'), directory = read('storefront-names.json');
const key = text => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

test('the Apple directory preserves all IDs, source credits and chains without reusing original names', () => {
  const result = fictionalDirectory(directory, shops);
  assert.equal(result.attribution, directory.attribution);
  assert.equal(result.license, directory.license);
  assert.deepEqual(Object.keys(result.names), Object.keys(directory.names));
  const originals = new Set(Object.values(directory.names).map(s => key(s.name)));
  const curated = new Map(Object.entries(aliases).map(([name, sign]) => [key(name), sign]));
  const mapping = new Map(), sources = new Map();
  for (const [id, { name, ...metadata }] of Object.entries(directory.names)) {
    const { name: sign, ...after } = result.names[id];
    assert.deepEqual(after, metadata);
    assert.ok(sign.length && sign.length <= 25 && !originals.has(key(sign)), sign);
    assert.doesNotMatch(sign, /^([a-z]{3,})\1\b/i);
    if (curated.has(key(name))) assert.equal(sign, curated.get(key(name)));
    if (mapping.has(key(name))) assert.equal(sign, mapping.get(key(name)));
    mapping.set(key(name), sign);
    const source = curated.get(key(name)) ?? key(name);
    if (sources.has(key(sign))) assert.equal(source, sources.get(key(sign)), sign);
    sources.set(key(sign), source);
  }
  assert.equal(mapping.get('bluebottlecoffee'), 'Green Bottle Coffee');
  assert.equal(mapping.get('walgreens'), 'Harborwell Pharmacy');
  assert.equal(mapping.get('starbuckscoffee'), 'Northstar Roast');
  assert.deepEqual(JSON.parse(JSON.stringify(aliases)), aliases);
  assert.equal(read('street-detail.json').layers.storefrontNames, 'storefront-names.json');
});

test('the packed street tables of the App Store edition carry the invented names, and nothing else changes', () => {
  const texts = STREET_TABLES.map(file => readFileSync(new URL('../../../public/tiles/sf/' + file, import.meta.url), 'utf8'));
  const packed = fictionalTables(STREET_TABLES, texts), names = STREET_TABLES.indexOf('storefront-names.json');
  assert.ok(names >= 0);
  assert.deepEqual(JSON.parse(packed[names]), fictionalDirectory(directory, shops));
  packed.forEach((text, i) => { if (i !== names) assert.equal(text, texts[i]); });
  assert.deepEqual(fictionalTables(['roads.json'], ['{}']), ['{}']);
});

test('stable across order, spelling differences and an existing business using the preferred alias', () => {
  const anchors = { storefronts: ['a', 'b', 'c', 'd'].map(id => ({ id, category: 'cafe' })) };
  const names = { a: { name: 'Blue Bottle' }, b: { name: 'BLUE BOTTLE COFFEE' },
    c: { name: 'Green Bottle Coffee' }, d: { name: 'Independent Bakery' } };
  const result = fictionalDirectory({ names }, anchors);
  assert.equal(result.names.a.name, result.names.b.name);
  assert.notEqual(result.names.a.name, names.c.name);
  assert.notEqual(result.names.a.name, result.names.c.name);
  assert.match(result.names.d.name, /Bakery$/);
  const reversed = Object.fromEntries(Object.entries(names).reverse());
  assert.deepEqual(fictionalDirectory({ names: reversed }, anchors), result);
  assert.deepEqual(fictionalDirectory(result, anchors), result);
  assert.throws(() => fictionalDirectory({ names }, { storefronts: [] }), /unmatched/);
});

test('CLI replaces only the staged directory and its existing compressed copies, even with linked inputs', t => {
  const root = mkdtempSync(join(tmpdir(), 'shop-alias-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, 'city-assets', 'tiles', 'sf');
  mkdirSync(folder, { recursive: true });
  const src = join(root, 'source.json'), file = join(folder, 'storefront-names.json');
  const registry = join(folder, 'storefronts.json');
  const input = JSON.stringify({ names: { one: { name: 'Blue Bottle' } } });
  const anchors = JSON.stringify({ storefronts: [{ id: 'one', category: 'cafe' }] });
  writeFileSync(src, input);
  linkSync(src, file);
  writeFileSync(registry, anchors);
  for (const suffix of ['.gz', '.br']) writeFileSync(file + suffix, 'stale');
  const files = readdirSync(folder);
  const run = () => execFileSync(process.execPath, [fileURLToPath(new URL('fictional-shops.mjs', import.meta.url)), root]);
  run();
  const output = readFileSync(file);
  assert.equal(JSON.parse(output).names.one.name, 'Green Bottle Coffee');
  assert.deepEqual(gunzipSync(readFileSync(file + '.gz')), output);
  assert.deepEqual(brotliDecompressSync(readFileSync(file + '.br')), output);
  run();
  assert.deepEqual(readFileSync(file), output);
  assert.equal(readFileSync(src, 'utf8'), input);
  assert.equal(readFileSync(registry, 'utf8'), anchors);
  assert.deepEqual(readdirSync(folder), files);
});
