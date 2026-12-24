import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { MeshoptDecoder } from 'meshoptimizer';
import { MODELS, TO, TONES, pack, seen } from './phone-parked-cars.mjs';

const SIZE = { sedan: [1.99, 1.5, 4.3], 'compact-hatch': [1.9, 1.5, 3.8], 'utility-suv': [2.04, 1.78, 4.47] }; // meters
await MeshoptDecoder.ready;
const file = fs.readFileSync(TO), long = file.readUInt32LE(0), { tones, cars } = JSON.parse(file.toString('utf8', 4, 4 + long)), part = ([at, length]) => file.subarray(4 + long + at, 4 + long + at + length);

test('the file is made from the cars and the script as they are', async () => { assert.ok(file.equals(await pack())); });
for (const model of MODELS) test(`${model}: both shapes have the size of the car and stand on the road`, () => {
  cars[model].forEach((it, level) => {
    const own = new Uint8Array(it.corners * 12), index = new Uint8Array(it.ids * 2), lo = [9, 9, 9], hi = [-9, -9, -9], worn = new Set();
    MeshoptDecoder.decodeVertexBuffer(own, it.corners, 12, part(it.places)); MeshoptDecoder.decodeIndexBuffer(index, it.ids, 2, part(it.index));
    const data = new DataView(own.buffer), ids = new Uint16Array(index.buffer);
    for (const i of ids) { assert.ok(i < it.corners); worn.add(own[i * 12 + 8]); for (let d = 0; d < 3; d++) { const v = data.getInt16(i * 12 + d * 2, true) / 10000; lo[d] = Math.min(lo[d], v); hi[d] = Math.max(hi[d], v); } }
    SIZE[model].forEach((size, d) => assert.ok(Math.abs(hi[d] - lo[d] - size) < .1, `${hi[d] - lo[d]} and ${size}`)); assert.ok(Math.abs(lo[1]) < .04, `its lowest place is at ${lo[1]}`);
    assert.equal(worn.size, Object.keys(TONES).length, 'every tone is there'); assert.ok(ids.length / 3 < [4500, 1300][level], `${ids.length / 3} triangles`);
  });
});
test('a tone is a color, how much it takes the paint, and how rough it is', () => {
  assert.deepEqual(tones, Object.values(TONES)); assert.equal(tones.filter((it) => it[3] === 1).length, 1);
  for (const it of tones) { assert.equal(it.length, 5); if (!it[3]) assert.ok(Math.max(...it.slice(0, 3)) < .9, 'white itself is the mark of the paint'); }
});
test('what lies under the car is left out, and a corner that is there twice is stored once', () => {
  const face = (y, turned) => { const t = [[0, y, 0], [1, y, 0], [0, y, 1]]; return (turned ? [t[0], t[1], t[2]] : [t[0], t[2], t[1]]).flat(); }, flat = (up) => [0, up, 0, 0, up, 0, 0, up, 0];
  const down = seen({ p: face(.2, true), n: flat(-1), shade: [1, 1, 1], index: [0, 1, 2] }), roof = seen({ p: [...face(1.4), ...face(1.4)], n: [...flat(1), ...flat(1)], shade: [1, 1, 1, 1, 1, 1], index: [0, 1, 2, 3, 4, 5] });
  assert.equal(down.index.length, 0); assert.equal(roof.index.length, 6); assert.equal(roof.shade.length, 3);
});
