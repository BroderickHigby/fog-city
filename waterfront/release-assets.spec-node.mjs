import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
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
