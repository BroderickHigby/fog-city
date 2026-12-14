import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { STREET_TABLES, encodeTables, decodeTables } from './street-tables.mjs';

test('SF street data survives packing byte for byte and cuts the gzip size by at least 20%', () => {
  const raw = STREET_TABLES.map(file => readFileSync(new URL('../../public/tiles/sf/' + file, import.meta.url), 'utf8'));
  const text = '{' + raw.map((s, i) => JSON.stringify(STREET_TABLES[i]) + ':' + s).join(',') + '}';
  const pack = gzipSync(encodeTables(text), {level:9});
  const previous = raw.reduce((total, s) => total + gzipSync(s, {level:9}).length, 0);
  assert.ok(pack.length <= previous * 0.80, 'saved ' + (previous - pack.length));
  assert.ok(decodeTables(gunzipSync(pack)) === text);
});

test('keeps exact spelling of coordinates, exponents, signed zero and multilingual labels', () => {
  const text = '[ -0, 0, 1, -1, 0.049, 3.0, 1.25e-5, 0.0000001, 0.12345678, -2147483648, 2147483647, 2147483648, "Misión 007-25 三街", "t-4_-3", "\\u0001" ]';
  const pack = encodeTables(text);
  const copy = new Uint8Array(pack.length + 1).subarray(1);
  copy.set(pack);
  assert.equal(decodeTables(copy), text);
});

test('rejects corrupt table sizes and missing or extra numeric codes', () => {
  const pack = encodeTables('[2]');
  assert.throws(() => decodeTables(pack.subarray(0, -1)));
  assert.throws(() => decodeTables(new Uint8Array(3)));
  const malformed = pack.slice();
  malformed.fill(255, 0, 4);
  assert.throws(() => decodeTables(malformed));
  malformed.set(pack);
  malformed[malformed.length - 2] = 48;
  assert.throws(() => decodeTables(malformed));
  malformed[malformed.length - 2] = 2;
  assert.throws(() => decodeTables(malformed));
});
