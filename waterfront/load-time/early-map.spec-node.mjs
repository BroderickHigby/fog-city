// The map of the city made in small pieces beside the first page (early-city.mjs) against the map made at once: the same, bit for bit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadWorld } from '../world.mjs';
import { digest } from './digest.mjs';
import { createPace } from './early-city.mjs';
import { cutColliderPack, inStartPack, splitTables } from './start-area.mjs';
import { encodeStreetPack } from './street-pack.mjs';
import { encodeTables, STREET_TABLES } from './street-tables.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url), read = (file) => readFileSync(new URL(file, dir));
const buffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
const [near, far] = cutColliderPack(read('world.colliders.bin'), inStartPack).map((part) => buffer(encodeStreetPack(part)));
const tables = splitTables(Object.fromEntries(STREET_TABLES.map((file) => [file, JSON.parse(read(file))])));
const [nearTables, farTables] = [tables.start, tables.rest].map((part) => buffer(encodeTables(JSON.stringify(part))));
/** A start as the page's own files give it. now: the whole city at once, as five of the ten starts need it, or the near streets first. */
const open = (now, pace) => loadWorld((url) => assert.fail('a file of its own: ' + url), Promise.resolve(near.slice(0)), Promise.resolve(nearTables.slice(0)),
  { now, rest: async () => far.slice(0), restTables: async () => farTables.slice(0) }, pace);

for (const now of [true, false]) {
  test(`${now ? 'the whole city' : 'the near streets first'}: the map made in small pieces is the map made at once`, { timeout: 300_000 }, async () => {
    const pieces = [], turn = (next) => setImmediate(next, 2);
    const beside = open(now, createPace({ pressed: () => false, idle: turn, spent: (ms) => pieces.push(ms) }));
    // (both at the same time: neither leaves anything behind that the other finds)
    const [a, b] = await Promise.all([beside, open(now)]);
    assert.ok(pieces.length > 60, `${pieces.length} pieces`);
    for (const key of Object.keys(b)) assert.equal(digest(a[key]), digest(b[key]), key);
    assert.deepEqual(Object.keys(a), Object.keys(b));
    for (const file of STREET_TABLES) assert.equal(digest(await a.streetJson(file)), digest(await b.streetJson(file)), file);
  });
}
