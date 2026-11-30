import assert from 'node:assert/strict';
import {copyFile, mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {copyReleaseAssets} from './release-assets.mjs';

test('portable assets follow the checked list across shared model, texture and SF tile folders', async t => {
  const repo = await mkdtemp(path.join(tmpdir(), 'waterfront-assets-'));
  // On macOS tmpdir can have a symbolic /var ancestor. The builder compares real paths.
  const root = path.join(await realpath(repo), 'waterfront');
  const source = path.resolve(root, '../public');
  const output = path.resolve(root, '../output');
  t.after(() => rm(repo, {recursive:true, force:true}));
  for (const directory of ['waterfront', 'src', 'assets', 'content', 'pipeline'])
    await mkdir(path.resolve(root, '..', directory), {recursive:true});
  const shared = ['models', 'textures', 'tiles/sf', 'audio', 'landmark-studies/building-fronts'];
  const listed = ['models/generic-player.glb', 'textures/ground.webp', 'tiles/sf/tile.glb'];
  for (const directory of shared) {
    await mkdir(path.join(source, directory), {recursive:true});
    await writeFile(path.join(source, directory, 'local-only-file.txt'), 'untracked content');
  }
  for (const file of listed) await writeFile(path.join(source, file), file);
  await writeFile(path.join(root, 'public-assets.txt'), listed.join('\n') + '\n');
  await copyReleaseAssets(root, source, output);
  for (const file of listed) assert.equal(await readFile(path.join(output, file), 'utf8'), file);
  for (const entry of await readdir(output, {recursive:true})) assert(!entry.includes('local-only-file'));
  await symlink(path.join(source, 'textures'), path.join(source, 'models', 'external'));
  await assert.rejects(copyReleaseAssets(root, source, output), /Linked release input/);
});

test('portable inventory contains SF data and the public generic avatar', async () => {
  const files = (await readFile(new URL('./public-assets.txt', import.meta.url), 'utf8')).trim().split('\n');
  assert.equal(new Set(files).size, files.length);
  assert(files.includes('models/generic-player.glb'));
  assert(files.includes('tiles/sf/world.colliders.bin'));
  assert(!files.includes('models/player.glb'));
  assert(files.every(file => !file.startsWith('tiles/') || file.startsWith('tiles/sf/')));
  assert(files.every(file => !file.includes('photo-library/')));
});

test('the standalone Ferry Building retains every mesh and image byte within host limits', async t => {
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), 'waterfront-ferry-')));
  t.after(() => rm(repo, {recursive:true, force:true}));
  const root = path.join(repo, 'waterfront');
  const pub = path.join(repo, 'public');
  for (const folder of ['waterfront','src','assets','content','pipeline','public/models','public/textures',
    'public/audio','public/tiles/sf','public/landmark-studies/building-fronts']) {
    await mkdir(path.join(repo, folder), {recursive:true});
  }
  const model = 'models/ferry-building.glb';
  const original = new URL('../public/' + model, import.meta.url);
  await copyFile(original, path.join(pub, model));
  await writeFile(path.join(root, 'public-assets.txt'), model + '\n');
  const output = path.join(repo, 'portable');
  const {BINARY_LIMITS} = await import('../scripts/build-web.ts');
  await copyReleaseAssets(root, pub, output, BINARY_LIMITS.maxFileBytes);

  function unpack(bytes) {
    const jsonEnd = 20 + bytes.readUInt32LE(12);
    return {doc: JSON.parse(bytes.toString('utf8', 20, jsonEnd)), bin: bytes.subarray(jsonEnd + 8)};
  }
  const source = unpack(await readFile(original));
  const first = await readFile(path.join(output, model));
  const packed = unpack(first);
  assert(first.length <= BINARY_LIMITS.maxFileBytes);
  const buffers = [packed.bin];
  for (const part of packed.doc.buffers.slice(1)) {
    assert.equal(path.basename(part.uri), part.uri);
    const data = await readFile(path.join(output, 'models', part.uri));
    assert.equal(data.length, part.byteLength);
    assert(data.length <= BINARY_LIMITS.maxFileBytes);
    buffers.push(data);
  }
  assert.deepEqual(source.doc.meshes, packed.doc.meshes);
  assert.deepEqual(source.doc.images, packed.doc.images);
  assert.equal(source.doc.bufferViews.length, packed.doc.bufferViews.length);
  for (const [i, expected] of source.doc.bufferViews.entries()) {
    const actual = packed.doc.bufferViews[i];
    const from = expected.byteOffset ?? 0;
    const to = actual.byteOffset ?? 0;
    assert.equal(expected.byteLength, actual.byteLength);
    assert.deepEqual(source.bin.subarray(from, from + expected.byteLength),
      buffers[actual.buffer].subarray(to, to + actual.byteLength));
  }
});
