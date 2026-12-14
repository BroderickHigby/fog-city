// Node build step for the MIT crossover in assets/cab. Keep its paint, lettering,
// cabin colour and geometry intact. Only the six detail maps start at 512 px.
// After changing the source, run node waterfront/load-time/cab-pack.mjs --regenerate
// with libwebp installed. Neither the release build nor the game needs libwebp.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cab = fileURLToPath(new URL('../assets/cab/', import.meta.url));
const detail = ['ext_orm', 'cab_orm', 'cab_normal', 'whl_color', 'whl_orm', 'whl_normal'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const mipFile = (name, bytes) => join(cab, 'mips', name + '-' + hash(bytes).slice(0, 16) + '.webp');

async function sourceCab() {
  const glb = await readFile(join(cab, 'cab-cross-open-web.glb'));
  const end = 20 + glb.readUInt32LE(12);
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2 ||
      glb.readUInt32LE(8) !== glb.length || glb.toString('ascii', 16, 20) !== 'JSON' ||
      glb.toString('ascii', end + 4, end + 8) !== 'BIN\0' || glb.readUInt32LE(end) !== glb.length - end - 8)
    throw Error('Expected a GLB 2 cab with one binary chunk');
  const doc = JSON.parse(glb.toString('utf8', 20, end)), bin = glb.subarray(end + 8);
  // glTF-Transform packs the eight pictures first, then the meshopt payload.
  const names = new Set(['ext_color', 'cab_color', ...detail]);
  const images = doc.images.map(({ name, bufferView, mimeType }, i) => {
    const view = doc.bufferViews[bufferView];
    if (!names.delete(name) || mimeType !== 'image/webp' || bufferView !== i || view.buffer !== 0 ||
        view.byteOffset + view.byteLength > bin.length) throw Error('Unexpected cab image ' + name);
    return { name, view, bytes: bin.subarray(view.byteOffset, view.byteOffset + view.byteLength) };
  });
  if (names.size || doc.buffers[0].byteLength !== bin.length) throw Error('Incomplete cab');
  return { doc, bin, images };
}

function chunk(type, bytes) {
  const out = Buffer.alloc(8 + Math.ceil(bytes.length / 4) * 4, type === 'JSON' ? 32 : 0);
  out.writeUInt32LE(out.length - 8);
  out.write(type, 4);
  bytes.copy(out, 8);
  return out;
}

export async function writeOpeningCab(assetsDir) {
  const { doc, bin, images } = await sourceCab();
  const geometry = doc.bufferViews.slice(images.length);
  const start = geometry[0].extensions.EXT_meshopt_compression.byteOffset;
  const parts = [], maps = {};
  let offset = 0;
  await mkdir(assetsDir, { recursive: true });
  for (const { name, view, bytes } of images) {
    let image = bytes;
    if (detail.includes(name)) {
      // The path includes the source image hash so stale mips fail the build.
      image = await readFile(mipFile(name, bytes));
      maps[name] = 'taxi-' + name + '-' + hash(bytes).slice(0, 8) + '.webp';
      await writeFile(join(assetsDir, maps[name]), bytes);
    }
    const pad = (4 - image.length % 4) % 4;
    view.byteOffset = offset;
    view.byteLength = image.length;
    parts.push(image, Buffer.alloc(pad));
    offset += image.length + pad;
  }
  // Buffer 1 describes the decoded geometry, so its offsets must not change.
  for (const view of geometry) {
    const compressed = view.extensions?.EXT_meshopt_compression;
    if (view.buffer !== 1 || compressed?.buffer !== 0 || compressed.byteOffset < start ||
        compressed.byteOffset + compressed.byteLength > bin.length) throw Error('Unexpected cab geometry layout');
    compressed.byteOffset += offset - start;
  }
  const payload = Buffer.concat([...parts, bin.subarray(start)]);
  doc.buffers[0].byteLength = payload.length;
  const header = Buffer.alloc(12);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  const grid = Buffer.concat([header, chunk('JSON', Buffer.from(JSON.stringify(doc))), chunk('BIN\0', payload)]);
  grid.writeUInt32LE(grid.length, 8);
  const model = 'cab-grid-' + hash(grid).slice(0, 8) + '.glb';
  await writeFile(join(assetsDir, model), grid);
  return { model, maps };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--regenerate') {
  const { execFileSync } = await import('node:child_process');
  const { images } = await sourceCab();
  await mkdir(join(cab, 'mips'), { recursive: true });
  for (const { name, bytes } of images) {
    if (!detail.includes(name)) continue;
    const input = execFileSync('dwebp', ['-quiet', '-resize', '512', '512', '-pam', '-o', '-', '--', '-'],
      { input: bytes, maxBuffer: 2 ** 21 });
    const mip = execFileSync('cwebp', ['-quiet', '-q', '88', '-m', '6', '-exact', '-o', '-', '--', '-'], { input });
    await writeFile(mipFile(name, bytes), mip);
  }
}
