import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { lightOf, panorama } from './reflection.mjs';

test('the steps go from no light to the sun, each a little brighter than the last', () => {
  assert.equal(lightOf(0), 0); assert.ok(lightOf(255) > 92 && lightOf(255) < 93);
  for (let byte = 1; byte < 256; byte++) assert.ok(lightOf(byte) > lightOf(byte - 1));
  for (const light of [.05, .2, 1, 8, 80]) { const step = Array.from({ length: 255 }, (_, i) => lightOf(i + 1)).find((v) => v >= light); assert.ok(step / light < 1.045, `${light}`); }
});

test('the picture on the page is the one that three reads from the .hdr file', () => {
  const file = fs.readFileSync(new URL('../../assets/urban_street_01_512.hdr', import.meta.url)), old = new HDRLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), half = T.DataUtils.fromHalfFloat;
  // (the bytes as phone-reflection.py makes them)
  const steps = Uint8Array.from(old.data, (v, i) => (i % 4 === 3 ? 255 : Math.round((Math.log2(half(v) + 2 ** -8) + 8) / 14.53 * 255))), made = panorama(steps, old.width, old.height);
  assert.deepEqual([made.image.width, made.image.height, made.type, made.format, made.flipY], [512, 256, T.HalfFloatType, T.RGBAFormat, true]);
  let sum = 0, off = 0;
  for (let i = 0; i < old.data.length; i++) if (i % 4 !== 3) { const a = half(old.data[i]), b = half(made.image.data[i]); sum += a; off += Math.abs(a - b); assert.ok(Math.abs(a - b) < .025 * (a + .05), `${a} and ${b}`); }
  assert.ok(off / sum < .012, `${off / sum}`);
  const webp = fs.readFileSync(new URL('./reflection.webp', import.meta.url)); assert.equal(webp.toString('ascii', 12, 16), 'VP8L', 'without loss');
  const size = webp.readUInt32LE(21); assert.deepEqual([1 + (size & 0x3fff), 1 + (size >> 14 & 0x3fff)], [512, 256]);
});
