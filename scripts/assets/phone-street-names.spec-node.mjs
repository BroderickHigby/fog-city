import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MeshoptEncoder } from 'meshoptimizer';
import { openStreet } from './phone-street-file.mjs';
import { bladeAt, COLUMNS, packNames, placesFor, ROWS, spot, words } from './phone-street-names.mjs';

test('a sign says what the big signs of the Embarcadero say: no "ST", and nothing about ramps', () => {
  assert.equal(words('BAY ST'), 'BAY'); assert.equal(words('VAN NESS AVE'), 'VAN NESS AVE'); assert.equal(words('MARINA BLVD'), 'MARINA BLVD');
  assert.equal(words('CHESTNUT RA SANSOME'), 'CHESTNUT'); assert.equal(words('BATTERY VA DN'), 'BATTERY');
});

test('the nearest names get a place, each once, the lanes of the fort last, and one place stays free', () => {
  assert.deepEqual(placesFor([{ name: 'BAY ST', away: 30 }, { name: 'FORT MASON 9', away: 5 }, { name: 'BEACH ST', away: 7 }, { name: 'BAY ST', away: 9 }, { name: 'FAR ST', away: 80 }, { name: null, away: 1 }, { name: 'UNNAMED 64', away: 2 }]), ['BEACH', 'BAY', 'FORT MASON 9']);
  assert.equal(placesFor(Array.from({ length: 90 }, (_, i) => ({ name: `S${i} ST`, away: 5 }))).length, COLUMNS * ROWS - 1);
});

test('every place of the picture has its own part, a little inside', () => {
  const [u0, v0] = spot(0, 0, 0), [u1, v1] = spot(0, 1, 1), [u2] = spot(1, 0, 0), [, v3] = spot(COLUMNS, 0, 1);
  assert.ok(u0 > 0 && u1 < 1 / COLUMNS && u2 > 1 / COLUMNS && v1 < 1 && v0 > 1 - 1 / ROWS && v3 < 1 - 1 / ROWS);
  const [u, v] = spot(COLUMNS * ROWS - 1, 1, 0); assert.ok(u < 1 && v > 0);
});

test('the direction says which blade of a post it is, from both sides; of two in one direction, the height', () => {
  const corner = { blades: [{ name: 'A', heading: .2 }, { name: 'B', heading: 1.7 }, { name: 'C', heading: .2 + Math.PI }] };
  assert.equal(bladeAt(corner, .2 - Math.PI, 0).name, 'A'); assert.equal(bladeAt(corner, 1.7, 1).name, 'B'); assert.equal(bladeAt(corner, .2, 2).name, 'C'); assert.equal(bladeAt(corner, .9, 0), null);
});

test('in the packed street a blade gets its name, and a far one, or one without a record, is plain', async () => {
  await MeshoptEncoder.ready;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'names-')), out = path.join(dir, 'out'), p = [], uv = [], m = [], index = [];
  const blade = (x, z, y, heading, picture) => {
    const first = p.length / 3, hx = Math.sin(heading) * .46, hz = -Math.cos(heading) * .46;
    p.push(x - hx, y, z - hz, x + hx, y, z + hz, x + hx, y + .2, z + hz, x - hx, y + .2, z - hz); uv.push(0, .5, 1, .5, 1, .5625, 0, .5625); for (let i = 0; i < 4; i++) m.push(picture, 0, 128, 0);
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  blade(10, 5, 2.75, .3, 1); blade(10, 5, 2.99, 1.9, 1); blade(10, 300, 2.75, .3, 1); blade(50, 50, 2.75, .3, 1); blade(60, 50, 2.75, .3, 2); // (the last: a thing of the same size with a picture of its own)
  const blocks = []; let at = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  const corners = p.length / 3, stream = (array, type, items) => [type, items, ...put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(array.buffer), corners, items * array.BYTES_PER_ELEMENT))];
  const streams = { p: stream(Float32Array.from(p), 'f', 3), m: stream(Uint8Array.from(m), 'B', 4), uv: stream(Float32Array.from(uv), 'f', 2) };
  const entry = { corners, streams, index: [index.length, ...put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(Uint16Array.from(index).buffer), index.length, 2))], chunks: [[0, index.length]] };
  fs.writeFileSync(`${dir}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${dir}/street-pictures.bin`, 'oldother');
  fs.writeFileSync(`${dir}/street-list.json`, JSON.stringify({ classes: { solid: entry }, pictures: { a: { px: 512, layers: [[0, 3], [3, 5]] } } }));
  const records = [{ x: 10, z: 5, blades: [{ name: 'BAY ST', heading: .3 }, { name: 'POLK ST', heading: 1.9 }] }, { x: 10, z: 300, blades: [{ name: 'FAR ST', heading: .3 }] }];
  const { names } = await packNames(dir, out, { records, route: [[0, 0], [20, 0]], picture: async (names) => Buffer.from(names.join('|')) });
  assert.deepEqual(names.toSorted(), ['BAY', 'POLK']);
  const after = await openStreet(out), { streams: now } = after.load('solid'), [start, length] = after.list.pictures.a.layers[2];
  assert.equal(fs.readFileSync(`${out}/street-pictures.bin`).subarray(start, start + length).toString(), names.join('|'));
  assert.deepEqual([...now.m].filter((_, i) => i % 4 === 0), [...Array(16).fill(3), 2, 2, 2, 2]);
  assert.deepEqual([...now.p], [...Float32Array.from(p)]);
  const near = (corner, want) => want.forEach((v, d) => assert.ok(Math.abs(now.uv[corner * 2 + d] - v) < 1e-6, `corner ${corner}`)), blank = COLUMNS * ROWS - 1;
  near(0, spot(names.indexOf('BAY'), 0, 0)); near(2, spot(names.indexOf('BAY'), 1, 1)); near(3, spot(names.indexOf('BAY'), 0, 1)); // (both triangles use corners 0 and 2)
  near(5, spot(names.indexOf('POLK'), 1, 0)); near(8, spot(blank, 0, 0)); near(12, spot(blank, 0, .5)); near(16, [0, .5]);
  fs.rmSync(dir, { recursive: true });
});
