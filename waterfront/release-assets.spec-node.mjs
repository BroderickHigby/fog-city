import assert from 'node:assert/strict';
import {copyFile, mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {FloatType} from 'three';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {DRIVER_FILE} from './occupants/roster.mjs';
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
  await mkdir(path.join(root, 'assets'));
  await mkdir(path.dirname(path.join(source, DRIVER_FILE)));
  await writeFile(path.join(root, 'assets/driver-web.glb'), 'web driver');
  await writeFile(path.join(source, DRIVER_FILE), 'source driver');
  await writeFile(path.join(root, 'public-assets.txt'), [...listed, DRIVER_FILE].join('\n') + '\n');
  await copyReleaseAssets(root, source, output);
  for (const file of listed) assert.equal(await readFile(path.join(output, file), 'utf8'), file);
  assert.equal(await readFile(path.join(output, DRIVER_FILE), 'utf8'), 'web driver');
  assert.equal(await readFile(path.join(source, DRIVER_FILE), 'utf8'), 'source driver');
  for (const entry of await readdir(output, {recursive:true})) assert(!entry.includes('local-only-file'));
  await symlink(path.join(source, 'textures'), path.join(source, 'models', 'external'));
  await assert.rejects(copyReleaseAssets(root, source, output), /Linked release input/);
});

test('portable inventory contains SF data and the public generic avatar', async () => {
  const files = (await readFile(new URL('./public-assets.txt', import.meta.url), 'utf8')).trim().split('\n');
  assert.equal(new Set(files).size, files.length);
  assert(files.includes('models/generic-player.glb'));
  assert(files.includes(DRIVER_FILE));
  assert(files.includes('tiles/sf/world.colliders.bin'));
  assert(!files.includes('models/player.glb'));
  assert(files.every(file => !file.startsWith('tiles/') || file.startsWith('tiles/sf/')));
  assert(files.every(file => !file.includes('photo-library/')));
});

test('the compressed driver keeps the full rig, movement clips and texture resolutions', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
  async function driver(file) {
    const bytes = await readFile(new URL(file, import.meta.url));
    const root = (await io.readBinary(bytes)).getRoot();
    return {
      size: bytes.length,
      nodes: root.listNodes().map(node => node.getName()),
      clips: root.listAnimations().map(clip => clip.getName()),
      textures: root.listTextures().map(texture => [texture.getName(), texture.getSize()]),
    };
  }
  const source = await driver('../public/' + DRIVER_FILE);
  const web = await driver('./assets/driver-web.glb');
  assert(web.size < source.size * .65);
  assert.deepEqual(web.nodes, source.nodes);
  assert.deepEqual(web.clips, source.clips);
  assert.deepEqual(web.textures, source.textures);
});

test('the cab light probe preserves average lighting and high dynamic range at half resolution', async () => {
  const loader = new HDRLoader().setDataType(FloatType);
  async function probe(file) {
    const bytes = await readFile(new URL('./assets/' + file, import.meta.url));
    const {data, width, height} = loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    const mean = [0, 0, 0];
    let peak = 0;
    for (let i = 0; i < data.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        mean[c] += data[i + c] / (width * height);
        peak = Math.max(peak, data[i + c]);
      }
    }
    return {size: bytes.length, width, height, mean, peak};
  }
  const source = await probe('urban_street_01_1k.hdr');
  const web = await probe('urban_street_01_512.hdr');
  assert.equal(web.width, source.width / 2);
  assert.equal(web.height, source.height / 2);
  assert(web.size < source.size * .3);
  assert(web.peak > source.peak / 2);
  web.mean.forEach((channel, i) => assert(Math.abs(channel / source.mean[i] - 1) < .01));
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

test('the Ferry Building, crowd bodies and small street models ship as checked web copies with the same rig and nodes', async t => {
  const {WEB_MODEL_FILES, FAR_PICTURES, readManifest, sha256, METHOD} = await import('../scripts/assets/web-models.mjs');
  const manifest = readManifest();
  assert.equal(manifest.method, METHOD);
  assert.deepEqual(Object.keys(manifest.files).sort(), [...WEB_MODEL_FILES].sort());
  const inventory = (await readFile(new URL('./public-assets.txt', import.meta.url), 'utf8')).trim().split('\n');
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
  // [what a model is made of, its pictures by material slot]
  const look = async bytes => {
    const root = (await io.readBinary(bytes)).getRoot();
    return [{
      nodes: root.listNodes().map(node => node.getName()),
      clips: root.listAnimations().map(clip => clip.getName()),
      materials: root.listMaterials().map(m => m.getName()),
    }, root.listMaterials().flatMap(m => [m.getBaseColorTexture(), m.getNormalTexture(), m.getMetallicRoughnessTexture(),
      m.getOcclusionTexture(), m.getEmissiveTexture()])];
  };
  // The same size in pixels, or no side longer than `most`. A picture that did not get lighter, or not alike enough, is the source's own.
  const sizes = (pictures, sources, most) => pictures.map((picture, i) => {
    if (!picture) return null;
    const size = sources[i].getSize(), own = Buffer.compare(picture.getImage(), sources[i].getImage()) === 0;
    return size.map(side => own ? side : Math.round(side * Math.min(1, most / Math.max(...size)))).join('x');
  });
  let before = 0, after = 0;
  for (const file of WEB_MODEL_FILES) {
    assert(inventory.includes(file), file + ' is in the public release');
    const src = await readFile(new URL('../public/' + file, import.meta.url));
    const web = await readFile(new URL('./assets/web-models/' + file, import.meta.url));
    // Made from the source in this checkout: run node scripts/assets/web-models.mjs after changing a model.
    assert.equal(manifest.files[file].source, sha256(src), file + ' web copy is out of date');
    assert.equal(manifest.files[file].web, sha256(web));
    const [made, pictures] = await look(web), [from, sources] = await look(src);
    assert.deepEqual(made, from, file);
    assert.deepEqual(pictures.map(picture => picture?.getSize().join('x') ?? null), sizes(pictures, sources, FAR_PICTURES[file] ?? Infinity), file);
    before += src.length; after += web.length;
  }
  assert(after < before * .5, `web copies ${after} of ${before} bytes`);

  // The release build picks the copy, and refuses one made from another source.
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), 'waterfront-web-')));
  t.after(() => rm(repo, {recursive:true, force:true}));
  const root = path.join(repo, 'waterfront'), pub = path.join(repo, 'public');
  for (const folder of ['waterfront/assets/web-models/models/crowd','src','assets','content','pipeline','public/models/crowd',
    'public/textures','public/audio','public/tiles/sf','public/landmark-studies/building-fronts']) {
    await mkdir(path.join(repo, folder), {recursive:true});
  }
  const file = 'models/crowd/Male_Adult_02.glb';
  await copyFile(new URL('../public/' + file, import.meta.url), path.join(pub, file));
  await copyFile(new URL('./assets/web-models/' + file, import.meta.url), path.join(root, 'assets/web-models', file));
  await writeFile(path.join(root, 'assets/web-models/manifest.json'), JSON.stringify({method: METHOD, files: {[file]: manifest.files[file]}}));
  await writeFile(path.join(root, 'public-assets.txt'), file + '\n');
  await copyReleaseAssets(root, pub, path.join(repo, 'out'));
  assert.equal(sha256(await readFile(path.join(repo, 'out', file))), manifest.files[file].web);
  await writeFile(path.join(pub, file), 'an edited source');
  await assert.rejects(copyReleaseAssets(root, pub, path.join(repo, 'out2')), /Web copy out of date/);
});

test('the public release leaves out the old campaign layers the web game never reads', async () => {
  const files = (await readFile(new URL('./public-assets.txt', import.meta.url), 'utf8')).trim().split('\n');
  // 16.6 MB: the TypeScript campaign's sim reads these (src/io/world-load.ts); waterfront/world.mjs does not.
  for (const file of ['tiles/sf/sidewalks.json', 'tiles/sf/gameplay.json', 'tiles/sf/street-cleaning.json'])
    assert(!files.includes(file), file);
});
