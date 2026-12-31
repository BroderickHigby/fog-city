import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { lettering, nameSize, slug } from './lettering.mjs';
import { placeName } from './rules.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const TABLE = Object.fromEntries(Object.entries(JSON.parse(read('./lettering.json'))).filter(([k]) => k !== '//'));
const DISTRICTS = JSON.parse(read('../../public/tiles/sf/districts.json')).districts.map((d) => d.name);
const FONTS = new URL('../fonts/districts/', import.meta.url);

test('every district of the city, and Ocean Beach, has a lettering of its own', () => {
  assert.deepEqual(Object.keys(TABLE).sort(), [...DISTRICTS, 'Ocean Beach'].sort());
  const fonts = Object.values(TABLE).map((l) => l.font);
  assert.equal(new Set(fonts).size, fonts.length, 'no font twice');
  for (const [name, l] of Object.entries(TABLE)) assert.ok(l.why && /^#[0-9a-f]{6}$/.test(l.color), name);
});

test('each name has its small font file with its license, and a rule that loads it', () => {
  const css = read('./lettering.css'), licenses = read('../fonts/districts/LICENSES.txt');
  let all = 0;
  for (const name of Object.keys(TABLE)) {
    const file = new URL(slug(name) + '.woff2', FONTS);
    assert.ok(existsSync(file), name);
    const { size } = statSync(file);
    assert.ok(size > 300 && size < 20_000, name + ': ' + size);
    all += size;
    assert.ok(css.includes(`font-family: "district ${slug(name)}"; src: url("../fonts/districts/${slug(name)}.woff2")`), name);
    assert.match(licenses, new RegExp('^' + slug(name) + '\\.woff2: .+(SIL Open Font License 1\\.1|Apache License 2\\.0)\\.$', 'm'), name);
  }
  assert.ok(all < 120_000, 'all together: ' + all);
  assert.equal(readdirSync(FONTS).filter((f) => f.endsWith('.woff2')).length, Object.keys(TABLE).length, 'no file left over');
  assert.match(licenses, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(licenses, /Apache License\s+Version 2\.0/);
});

test('every name fits the screen in one line and can be read at speed, on a computer and on a phone', () => {
  for (const [w, h] of [[1280, 800], [1920, 1080], [1280, 600], [844, 390], [667, 375], [390, 844], [820, 1180]]) for (const name of Object.keys(TABLE)) {
    const { fit } = lettering(name), px = nameSize(fit, w, h);
    assert.ok(px * fit.width <= w * .86, `${name} at ${w} x ${h}: ${Math.round(px * fit.width)} px wide`);
    assert.ok(px * fit.small >= 14, `${name} at ${w} x ${h}: small letters of ${(px * fit.small).toFixed(1)} px`);
    assert.ok(px * fit.cap <= h * .2, `${name} at ${w} x ${h}: capitals of ${Math.round(px * fit.cap)} px`);
  }
});

test('a name in less room than the screen has fills it at most, and a name that fits anyhow keeps its size', () => {
  for (const name of Object.keys(TABLE)) {
    const { fit } = lettering(name), px = nameSize(fit, 1024, 768), less = nameSize(fit, 1024, 768, 580);
    assert.ok(less * fit.width <= 580 + 1e-9, name);
    assert.equal(less, px * fit.width <= 580 ? px : 580 / fit.width, name);
  }
});

test('a place outside the table (the bay) has no lettering', () => {
  assert.equal(lettering('San Francisco'), null);
  assert.equal(lettering(null), null);
});

test('Ocean Beach is the strip along the sand; the blocks behind it stay the Sunset and the Richmond', () => {
  assert.equal(placeName('Sunset/Parkside', { x: -10090, z: 4660 }), 'Ocean Beach', 'the Great Highway at Noriega');
  assert.equal(placeName('Outer Richmond', { x: -10350, z: 2220 }), 'Ocean Beach', 'the Great Highway at Balboa');
  assert.equal(placeName('Golden Gate Park', { x: -10280, z: 3000 }), 'Ocean Beach', 'the Great Highway at the park');
  assert.equal(placeName('Sunset/Parkside', { x: -9700, z: 4660 }), 'Sunset/Parkside');
  assert.equal(placeName('Lincoln Park', { x: -10500, z: 1700 }), 'Lincoln Park');
  assert.equal(placeName(null, { x: -10500, z: 3000 }), null);
});
