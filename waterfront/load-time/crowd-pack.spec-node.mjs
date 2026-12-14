import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { encodeCrowdPack, decodeCrowdPack } from './crowd-pack.mjs';

const read = file => readFileSync(new URL('../../public/models/' + file, import.meta.url));
const { lods } = JSON.parse(read('humanoid-vat.json')).models.adult;

test('both pedestrian textures round trip exactly and save over 700 kB after gzip', () => {
  let saved = 0;
  for (const lod of Object.values(lods)) {
    const raw = read(lod.file), original = Buffer.from(raw);
    const packed = encodeCrowdPack(raw, lod);
    assert.deepEqual(raw, original);
    const zipped = gzipSync(packed, { level: 9 });
    saved += gzipSync(raw, { level: 9 }).length - zipped.length;
    const copy = new Uint8Array(packed.length + 1).subarray(1);
    copy.set(gunzipSync(zipped));
    assert.equal(Buffer.compare(decodeCrowdPack(copy, lod), original), 0);
    assert.deepEqual(copy, packed);
  }
  assert.ok(saved > 700_000, `saved ${saved} bytes`);
});

test('rejects mismatched sizes, formats, frame counts and overlapping layers', () => {
  const lod = lods[1], raw = read(lod.file);
  for (const transform of [encodeCrowdPack, decodeCrowdPack]) {
    assert.throws(() => transform(raw.subarray(1), lod));
    assert.throws(() => transform(new Uint8Array(raw.length + 1), lod));
    assert.throws(() => transform(raw, { ...lod, width: 0 }));
    assert.throws(() => transform(raw, { ...lod, frames: lod.frames + 1 }));
    assert.throws(() => transform(raw, { ...lod, rotation: { ...lod.rotation, format: 'RGBA16F' } }));
    assert.throws(() => transform(raw, { ...lod, morph: { ...lod.morph, byteOffset: 0 } }));
  }
});
