import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { runSteps } from '../air-perf/steps.mjs';
import { PAGE_CHARS, STREET_TABLES, encodeTables, packTables, readTablesSteps } from './street-tables.mjs';

const back = (pack) => runSteps(readTablesSteps(pack));
/** This JSON text as the first page of a pack, and what the game reads out of it. */
const packOf = (text) => encodeTables(`{"value":${text},"lists":[]}`);

test('SF street data survives packing byte for byte and cuts the gzip size by at least 40%', () => {
  const raw = STREET_TABLES.map(file => readFileSync(new URL('../../public/tiles/sf/' + file, import.meta.url), 'utf8'));
  const text = '{' + raw.map((s, i) => JSON.stringify(STREET_TABLES[i]) + ':' + s).join(',') + '}', tables = JSON.parse(text);
  const pack = gzipSync(packOf(text), {level:9});
  const previous = raw.reduce((total, s) => total + gzipSync(s, {level:9}).length, 0);
  assert.ok(pack.length <= previous * 0.60, 'saved ' + (previous - pack.length));
  assert.ok(JSON.stringify(back(gunzipSync(pack))) === JSON.stringify(tables));
  // (cut into pages, as the game gets it, it is as small as in one piece)
  assert.ok(gzipSync(packTables(tables), {level:9}).length < gzipSync(packOf(JSON.stringify(tables)), {level:9}).length * 1.01);
});

test('delta columns keep signed limits, ID suffixes, coordinate precision and JSON whitespace', () => {
  const rows = [
    '{"id":"n20010000","edge":"c2221002","x":21474836.47,"z":-0.01}',
    '{"id":"n-2147483648","edge":"c-2147483000","x":-21474836.48,"z":-12.3}',
    '{"id":"n2147483647","edge":"c2147483000","x":21474836.48,"z":-7}',
    '[4,-6835,1021,0,6.8]', '[26,-3183.3,3079.6,0,8]',
    '[[0.01,-9.3,1,5,0,1.20],[-2147483648,2147483647]]',
    '"1000"', '"-3000"', '"label c752000,n53,[2,3] \\u000e"',
  ];
  const text = '[\r\n' + rows.join(',\n') + '\t]';
  assert.deepEqual(back(packOf(text)), JSON.parse(text));
});

test('keeps exact spelling of coordinates, exponents, signed zero and multilingual labels', () => {
  const text = '[ -0, 0, 1, -1, 0.049, 3.0, 1.25e-5, 0.0000001, 0.12345678, -2147483648, 2147483647, 2147483648, "Misión 007-25 三街", "t-4_-3", "\\u0001" ]';
  const pack = packOf(text);
  const copy = new Uint8Array(pack.length + 1).subarray(1);
  copy.set(pack);
  assert.deepEqual(back(copy), JSON.parse(text));
});

test('rejects corrupt table sizes and missing or extra numeric codes', () => {
  const pack = packOf('[2]'), at = pack.lastIndexOf(23); // (where the text has the sign for the number)
  assert.throws(() => back(pack.subarray(0, -1)));
  assert.throws(() => back(new Uint8Array(3)));
  const malformed = pack.slice();
  malformed.fill(255, 0, 4);
  assert.throws(() => back(malformed));
  malformed.set(pack);
  malformed[at] = 48;
  assert.throws(() => back(malformed));
  malformed[at] = 2;
  assert.throws(() => back(malformed));
  malformed.set(pack);
  assert.deepEqual(back(malformed), [2]);
});

// The rest of the city is read while the player drives: 11 MB in one go were two stops of a tenth of a second each.
test('the tables come back whole, and no piece of the work is long', () => {
  const tables = Object.fromEntries(STREET_TABLES.map((file) => [file, JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + file, import.meta.url), 'utf8'))]));
  const pack = packTables(tables), { parse } = JSON, lengths = [], bytes = [];
  const wasDecoded = TextDecoder.prototype.decode;
  JSON.parse = (text) => { lengths.push(text.length); return parse(text); };
  TextDecoder.prototype.decode = function (part) { bytes.push(part.byteLength); return wasDecoded.call(this, part); };
  let steps = 0, read = null;
  try { for (const work = readTablesSteps(pack); ;) { const step = work.next(); steps++; if (step.done) { read = step.value; break; } } } finally { JSON.parse = parse; TextDecoder.prototype.decode = wasDecoded; }
  assert.ok(JSON.stringify(read) === JSON.stringify(tables), 'the same records in the same order');
  assert.ok(Math.max(...lengths, ...bytes) < 2 * PAGE_CHARS, `the longest text in one go: ${Math.max(...lengths)}`);
  assert.ok(lengths.length > 150 && steps > lengths.length + pack.length / 100000, `${steps} steps for ${lengths.length} pages of ${pack.length} bytes: the numbers are written out in steps too`);
});

test('a table of any shape comes back as it was', () => {
  const long = Array.from({ length: 9000 }, (_, i) => [i, 'a\f"\\ä' + i, { x: i / 100, z: 1 - i }]), named = Object.fromEntries(long.map(([i, name]) => ['k' + i, { name }]));
  for (const value of [{}, { a: 1 }, { a: [], b: {}, c: null }, { long }, { deep: { er: { long, named } }, last: 'x' }, { one: ['y'.repeat(3 * PAGE_CHARS)] }]) {
    assert.deepEqual(back(packTables(value)), value);
  }
});
