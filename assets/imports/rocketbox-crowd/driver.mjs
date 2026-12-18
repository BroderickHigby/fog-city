// Run with the directory produced by fetch.py. Reuse all rig, animation,
// normal and cutout data. Only the two opaque colour maps change.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import manifest from './source-files.json' with { type: 'json' };

const dir = new URL('../../../public/models/crowd/', import.meta.url);
const base = readFileSync(new URL('Male_Adult_10.glb', dir));
const jsonEnd = 20 + base.readUInt32LE(12);
const doc = JSON.parse(base.subarray(20, jsonEnd));
const bin = base.subarray(jsonEnd + 8);
const replacements = new Map();
for (const part of ['body', 'head']) {
  const name = 'm024_' + part + '_color.tga';
  const file = readFileSync(join(process.argv[2], 'Male_Adult_10', name));
  const source = manifest.files.find(f => f.path.endsWith('/Male_Adult_10/Textures/' + name));
  if (createHash('sha256').update(file).digest('hex') !== source.sha256) throw Error('Unexpected source ' + name);
  const image = doc.images.find(i => i.name === 'Male_Adult_10_' + part + '_color');
  if (image.mimeType !== 'image/jpeg') throw Error('Expected JPEG for ' + part);
  replacements.set(image.bufferView, execFileSync('magick', ['tga:-', '-auto-orient', '-resize', '1024x1024', '-strip',
    '-sampling-factor', '4:4:4', '-quality', '90', 'jpg:-'], {input: file}));
}
function align(b, pad = 0) { return Buffer.concat([b, Buffer.alloc((-b.length) & 3, pad)]); }
let offset = 0;
const data = Buffer.concat(doc.bufferViews.map((view,i) => {
  const payload = replacements.get(i) ?? bin.subarray(view.byteOffset, view.byteOffset + view.byteLength);
  view.byteOffset = offset;
  view.byteLength = payload.length;
  const padded = align(payload);
  offset += padded.length;
  return padded;
}));
doc.buffers[0].byteLength = data.length;
const json = align(Buffer.from(JSON.stringify(doc)), 32);
const header = Buffer.from(base.subarray(0, 20));
header.writeUInt32LE(28 + json.length + data.length, 8);
header.writeUInt32LE(json.length, 12);
const chunk = Buffer.from(base.subarray(jsonEnd, jsonEnd + 8));
chunk.writeUInt32LE(data.length, 0);
writeFileSync(new URL('driver.glb', dir), Buffer.concat([header, json, chunk, data]));
