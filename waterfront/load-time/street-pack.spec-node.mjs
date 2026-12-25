import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { encodeStreetPack, decodeStreetPack, decodeStreetPackSteps } from './street-pack.mjs';
import { encodeWorldColliders } from '../../pipeline/lib/world-colliders.ts';
import { shuffleBytes } from '../../src/io/assets.ts';

test('all SF collision records round trip byte-for-byte with at least 1.5 MB saved', () => {
  const raw = readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url));
  const orig = Buffer.from(raw);
  const packed = encodeStreetPack(raw);
  assert.equal(Buffer.compare(raw, orig), 0);
  assert.equal(packed.length, raw.length);
  const zipped = gzipSync(packed, { level: 9 });
  assert.ok(gzipSync(shuffleBytes(raw, 4), { level: 9 }).length - zipped.length >= 1_500_000);
  assert.equal(Buffer.compare(decodeStreetPack(gunzipSync(zipped)), orig), 0);
  assert.throws(() => decodeStreetPack(packed.subarray(0, -1)));
  assert.throws(() => decodeStreetPack(packed.subarray(0, 5)));
});

test('the way back in steps gives the same bytes; the city takes at least forty steps, so that none of them stops a drive', () => {
  const raw = readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url));
  const steps = decodeStreetPackSteps(encodeStreetPack(raw));
  let n = 0, at;
  do { at = steps.next(); n++; } while (!at.done);
  assert.equal(Buffer.compare(at.value, raw), 0);
  assert.ok(n >= 40, `${n} steps`);
});

function fixture(side, heights, footprints) {
  const tileSizeM = (side - 1) * 10;
  const ground = { x0: 0, z0: 0, nx: side, nz: side, cellSizeM: 10,
    water: heights.map((_, i) => i % 2), heights };
  const buildings = footprints.map((footprint, i) => ({
    id: '201006.' + String(5000 - i).padStart(7, '0'), baseY: -5.3, topY: 12.4, footprint,
  }));
  return encodeWorldColliders({ origin: {lat: 0, lon: 0}, tileSizeM, tiles: [{ix: 0, iz: 0, ground, buildings}] });
}

test('unaligned subarrays, non-monotone IDs, escaped vertices and odd lattice padding', () => {
  const tri = [[-1, 1], [0, 1], [1, -1]];
  const raw = fixture(11, Array(121).fill(0), [tri, [[-898, 0], [800, 7], [8, 6]], ...Array(5).fill(tri)]);
  const copy = new Uint8Array(raw.length + 3);
  copy.set(raw, 3);
  const packed = encodeStreetPack(copy.subarray(3));
  assert.equal(packed[3], 0x50);
  assert.deepEqual(decodeStreetPack(packed), raw);
});

test('overflow stays as plain FCWC, empty building layers round trip', () => {
  const raw = fixture(2, [194, 16, 17, -103], []);
  const packed = encodeStreetPack(raw);
  assert.equal(packed[3], 0x43);
  assert.deepEqual(decodeStreetPack(packed), raw);
  const flat = fixture(3, Array(9).fill(0), []);
  assert.deepEqual(decodeStreetPack(encodeStreetPack(flat)), flat);
});
