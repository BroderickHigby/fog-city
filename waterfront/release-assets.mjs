import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

async function rejectLinks(file) {
  if (await fs.realpath(file) !== file) throw Error('Linked release input: ' + file);
  if (!(await fs.lstat(file)).isDirectory()) return;
  for (const entry of await fs.readdir(file, {recursive: true, withFileTypes: true})) {
    if (entry.isSymbolicLink()) throw Error('Linked release input: ' + path.join(entry.parentPath, entry.name));
  }
}

// Keep the original vertex and texture bytes. A GLB may have one embedded buffer
// and fetch a second buffer relative to the model URL, including on a nested site.
async function writeFerryModel(input, dest, limit) {
  const glb = await fs.readFile(input);
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, jsonEnd));
  const bin = glb.subarray(jsonEnd + 8);
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2 ||
      glb.toString('ascii', jsonEnd + 4, jsonEnd + 7) !== 'BIN' ||
      json.buffers.length !== 1 || json.buffers[0].uri ||
      json.extensionsUsed?.some(ext => ext !== 'EXT_texture_webp')) {
    throw Error('Unexpected Ferry Building buffer layout');
  }

  // Pick an aligned boundary between whole buffer views. Overlapping views
  // (for example interleaved accessors) must stay in the same buffer.
  const views = [...json.bufferViews].sort((a,b) => (a.byteOffset ?? 0) - (b.byteOffset ?? 0));
  let end = 0, split = 0;
  for (const view of views) {
    const offset = view.byteOffset ?? 0;
    if (offset >= end && offset % 4 === 0 && bin.length - offset <= limit &&
        Math.abs(offset - bin.length / 2) < Math.abs(split - bin.length / 2)) split = offset;
    end = Math.max(end, offset + view.byteLength);
  }
  if (!split || end > bin.length) throw Error('No usable Ferry Building buffer boundary');
  const tail = bin.subarray(split, json.buffers[0].byteLength);
  const hash = createHash('sha256').update(tail).digest('hex').slice(0, 16);
  const name = 'ferry-building-' + hash + '.bin';
  json.buffers[0].byteLength = split;
  json.buffers.push({byteLength: tail.length, uri: name});
  for (const view of views) {
    if (view.byteOffset >= split) {
      view.byteOffset -= split;
      view.buffer = 1;
    }
  }
  const text = Buffer.from(JSON.stringify(json));
  const padded = Math.ceil(text.length / 4) * 4;
  const first = Buffer.alloc(28 + padded + split, 0x20);
  if (first.length > limit || tail.length > limit) throw Error('Ferry Building parts exceed the host limit');
  glb.copy(first, 0, 0, 20);
  first.writeUInt32LE(first.length, 8);
  first.writeUInt32LE(padded, 12);
  text.copy(first, 20);
  first.writeUInt32LE(split, 20 + padded);
  glb.copy(first, 24 + padded, jsonEnd + 4, jsonEnd + 8);
  bin.copy(first, 28 + padded, 0, split);
  await fs.writeFile(path.join(path.dirname(dest), name), tail, {flag:'wx'});
  await fs.writeFile(dest, first, {flag:'wx'});
}

async function readWebModels(root) {
  try {
    return JSON.parse(await fs.readFile(path.join(root, 'assets/web-models/manifest.json'), 'utf8')).files ?? {};
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** The web copy of a public file, or null when there is none. A copy made from another source fails the build. */
async function webCopy(root, source, file, webModels) {
  const entry = webModels[file];
  if (!entry) return null;
  const copy = path.join(root, 'assets/web-models', file);
  if (sha256(await fs.readFile(path.join(source, file))) !== entry.source)
    throw Error('Web copy out of date for ' + file + ': run node scripts/assets/web-models.mjs');
  if (sha256(await fs.readFile(copy)) !== entry.web) throw Error('Web copy changed after it was made: ' + file);
  return copy;
}

export async function copyReleaseAssets(root, source, target, maxFileBytes = Infinity) {
  // Check build inputs as well as copied files before a loader can resolve an external link.
  const repo = path.resolve(root, '..');
  for (const dir of ['waterfront', 'src', 'assets', 'content', 'pipeline']) await rejectLinks(path.join(repo, dir));
  for (const dir of ['models', 'textures', 'tiles/sf', 'audio', 'landmark-studies/building-fronts'])
    await rejectLinks(path.join(source, dir));

  // Reviewed project-relative paths also work in a source archive without Git.
  // New untracked files alongside a shipped prop never enter the public build.
  const inventory = await fs.readFile(path.join(root, 'public-assets.txt'), 'utf8');
  const webModels = await readWebModels(root);
  for (const file of inventory.trim().split(/\r?\n/)) {
    if (!file || path.posix.normalize(file) !== file || path.isAbsolute(file) || file.startsWith('..') || file.includes('\\'))
      throw Error('Invalid public asset path: ' + file);
    // The driver and walking avatar share one cached URL. Ship the Meshopt/WebP
    // version there while leaving the original GLB intact for native builds.
    // The Ferry Building and the crowd bodies ship as their web copies (scripts/assets/web-models.mjs:
    // lossless Meshopt geometry, lossy WebP pictures), when the copy was made from this source.
    const input = file === 'models/crowd/driver.glb'
      ? path.join(root, 'assets/driver-web.glb')
      : await webCopy(root, source, file, webModels) ?? path.join(source, file);
    if (await fs.realpath(input) !== input || !(await fs.lstat(input)).isFile())
      throw Error('Linked or invalid release input: ' + file);
    const dest = path.join(target, file);
    await fs.mkdir(path.dirname(dest), {recursive: true});
    if (file === 'models/ferry-building.glb' && (await fs.stat(input)).size > maxFileBytes) {
      await writeFerryModel(input, dest, maxFileBytes);
    } else {
      await fs.copyFile(input, dest, fs.constants.COPYFILE_EXCL);
    }
  }
}
