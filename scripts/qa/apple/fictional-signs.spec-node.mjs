import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'vite';
import { aliases } from './fictional-shops.mjs';
import { fictionalSigns } from './fictional-signs.mjs';

const root = fileURLToPath(new URL('../../../waterfront/', import.meta.url)).replaceAll('\\', '/');
const read = path => readFileSync(join(root, path), 'utf8');
const plugin = fictionalSigns();
const apple = path => plugin.transform(read(path), join(root, path).replaceAll('\\', '/')).code;

test('Vite changes business labels for store builds without affecting ordinary builds or routing IDs', async () => {
  async function bundle(plugins) {
    const [result] = await build({
      root, configFile: false, publicDir: false, logLevel: 'silent', plugins,
      build: { write: false, minify: false, lib: { entry: join(root, 'businesses/views.mjs'), formats: ['es'] } },
    });
    return result.output[0].code;
  }
  const store = await bundle([plugin]);
  const web = await bundle([]);
  assert.match(store, /Harbor Foundry/);
  assert.doesNotMatch(store, /Y Combinator|apple-fictional-signs/);
  assert.match(web, /Y Combinator/);
  assert.doesNotMatch(web, /Harbor Foundry/);
  for (const code of [web, store]) assert.match(code, /y-combinator/);
  assert.equal(plugin.apply, 'build');
  for (const path of ['credits/credits-data.mjs', 'north-beach/credits.html', 'main.js?raw', '../src/content/blocklist.ts']) {
    assert.equal(plugin.transform("'Safeway'", join(root, path)), null);
  }
});

test('shop, indoor and facade displays retain their coordinates, routing keys, sources and credits', () => {
  for (const path of ['businesses/sites.json', 'businesses/indoor-tenants.json', 'city-facades/catalog.json']) {
    const original = JSON.parse(read(path));
    const result = JSON.parse(apple(path));
    for (const row of original) {
      const display = row.sight ?? row;
      display.name = aliases[display.name] ?? (display.name === 'Edwin Klockars’ Blacksmith Shop'
        ? 'Ember & Anvil Blacksmith Shop' : display.name);
      if (row.location) row.location = row.location.replace('Levi Strauss headquarters', 'headquarters');
    }
    assert.deepEqual(result, original);
  }
});

test('all 34 Ferry merchants get new signs with identical menus, shelving and market placement', () => {
  const path = 'south-waterfront/ferry-hall-nave.js';
  function stalls(code) {
    const titles = code.slice(code.indexOf('const east ='), code.indexOf('// A single atlas'));
    const select = code.match(/const market = [^;]+;\s*const menu = [^;]+;\s*const stock = [^;]+;/)[0];
    // Run the actual assignments in memory, without creating a renderer.
    return JSON.parse(runInNewContext(titles + '\nJSON.stringify([...east,...west].map(name => {' +
      select + 'return {name,market,menu,stock};}))'));
  }
  const before = stalls(read(path)), after = stalls(apple(path));
  const goods = ({ market, menu, stock }) => ({ market, menu, stock });
  assert.deepEqual(after.map(goods), before.map(goods));
  assert.equal(after.filter((stall, i) => stall.name !== before[i].name).length, 34);
  for (const { name } of after) assert.ok(!name || name.length <= 25);
  assert.match(apple(path), /Green Bottle Coffee/);
  assert.doesNotMatch(apple(path), /Blue Bottle/);
  assert.throws(() => plugin.transform(read(path).replace('Blue Bottle Coffee', 'New tenant'), root + path),
    /Expected one .*Blue Bottle Coffee/);
});

test('canvas signs and map names agree without changing actual landmarks or mesh IDs', () => {
  const displays = {
    'main.js': /groceryName: "Bayway"/,
    'businesses/index.js': /"HF"/,
    'businesses/pier-70/union-iron-works.js': /label\("H"/,
    'sights/views.mjs': /Mistral Supermarket/,
    'marina-restaurants/sites.mjs': /Little Golden Leo’s/,
    'marina-restaurants/index.js': /M I S T R A L/,
    'city-facades/mira/coffee.js': /S A L T  W I N D/,
    'south-waterfront/north-piers.js': /SALTBOX CAFE/,
    'wharf-west/labels.js': /SAILOR’S TABLE No. 9/,
    'pier45/skystar-boarding.js': /mark="[SKYTAR]{7}"/,
  };
  for (const [path, expected] of Object.entries(displays)) assert.match(apple(path), expected);
  assert.match(apple('sights/views.mjs'), /Oracle Park/);
  assert.match(apple('sights/views.mjs'), /City Lamps Booksellers/);
  assert.match(apple('sights/views.mjs'), /name:"Golden Heron Social"/);
  assert.match(apple('sights/views.mjs'), /place:"Pelican Club and South Cove Rowing Club"/);
  assert.match(apple('city-facades/mira/coffee.js'), /group.name = 'Saint Frank Coffee · 120 Folsom'/);
  assert.match(apple('sights/views.mjs'), /start:'city-lights-booksellers'/);
  assert.match(apple('marina-restaurants/sites.mjs'), /id:'little-original-joes'/);
});
