import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { writeOpeningCab } from './cab-pack.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 8);

function parse(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const end = 20 + bytes.readUInt32LE(12);
  assert.equal(bytes.toString('ascii', 16, 20), 'JSON');
  assert.equal(bytes.toString('ascii', end + 4, end + 8), 'BIN\0');
  const doc = JSON.parse(bytes.toString('utf8', 20, end)), bin = bytes.subarray(end + 8);
  assert.equal(bytes.readUInt32LE(end), bin.length);
  assert.equal(doc.buffers[0].byteLength, bin.length);
  return { doc, slice({ buffer, byteOffset, byteLength }) {
    assert.equal(buffer, 0);
    assert.equal(byteOffset % 4, 0);
    assert.ok(byteOffset + byteLength <= bin.length);
    return bin.subarray(byteOffset, byteOffset + byteLength);
  } };
}

function dimensions(image) {
  assert.equal(image.toString('ascii', 0, 4), 'RIFF');
  assert.equal(image.readUInt32LE(4) + 8, image.length);
  assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  if (image.toString('ascii', 12, 16) === 'VP8X')
    return [image.readUIntLE(24, 3) + 1, image.readUIntLE(27, 3) + 1];
  assert.equal(image.toString('ascii', 12, 16), 'VP8 ');
  return [image.readUInt16LE(26) & 0x3fff, image.readUInt16LE(28) & 0x3fff];
}

test('grid cab preserves geometry, full paint and exact upgrade maps with a smaller initial transfer', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cab-grid-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { model, maps } = await writeOpeningCab(dir);
  const raw = await readFile(new URL('../assets/cab/cab-cross-open-web.glb', import.meta.url));
  const grid = await readFile(join(dir, model));
  assert.equal(model, 'cab-grid-' + hash(grid) + '.glb');
  assert.deepEqual((await readdir(dir)).sort(), [model, ...Object.values(maps)].sort());
  const source = parse(raw), opening = parse(grid);
  const saved = gzipSync(raw).length - gzipSync(grid).length;
  assert.ok(saved > 1_750_000, 'gzip savings ' + saved);
  let upgrade = 0;
  for (const { name, bufferView } of source.doc.images) {
    const original = source.doc.bufferViews[bufferView], next = opening.doc.bufferViews[bufferView];
    const full = source.slice(original), preview = opening.slice(next);
    assert.deepEqual(dimensions(full), [2048, 2048]);
    if (name === 'ext_color' || name === 'cab_color') {
      assert.deepEqual(preview, full);
      assert.equal(maps[name], undefined);
    } else {
      assert.deepEqual(dimensions(preview), [512, 512]);
      assert.equal(maps[name], 'taxi-' + name + '-' + hash(full) + '.webp');
      const sidecar = await readFile(join(dir, maps[name]));
      assert.deepEqual(sidecar, full);
      upgrade += gzipSync(sidecar).length;
    }
    next.byteLength = original.byteLength;
    next.byteOffset = original.byteOffset;
  }
  assert.ok(upgrade - saved < 150_000, 'combined gzip overhead ' + (upgrade - saved));
  // Compare each referenced index/vertex block, then compare the entire document
  // with only the permitted offset and image-length changes undone.
  for (const [i, view] of source.doc.bufferViews.entries()) {
    const original = view.extensions?.EXT_meshopt_compression;
    if (!original) continue;
    const next = opening.doc.bufferViews[i].extensions.EXT_meshopt_compression;
    assert.deepEqual(opening.slice(next), source.slice(original));
    next.byteOffset = original.byteOffset;
  }
  opening.doc.buffers[0].byteLength = source.doc.buffers[0].byteLength;
  assert.deepEqual(opening.doc, source.doc);
});
