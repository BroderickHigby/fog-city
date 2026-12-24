import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { MeshoptDecoder } from 'meshoptimizer';
import { MODELS, TO, TONES, apart, madeFrom, seen } from './phone-parked-cars.mjs';

const SIZE = { sedan: [1.99, 1.5, 4.3], 'compact-hatch': [1.9, 1.5, 3.8], 'utility-suv': [2.04, 1.78, 4.47] }; // meters
await MeshoptDecoder.ready;
const file = fs.readFileSync(TO), long = file.readUInt32LE(0), { from, tones, cars } = JSON.parse(file.toString('utf8', 4, 4 + long)), part = ([at, length]) => file.subarray(4 + long + at, 4 + long + at + length);

test('the file is made from the cars and the script as they are', () => { assert.equal(from, madeFrom(), 'run node scripts/assets/phone-parked-cars.mjs'); });
for (const model of MODELS) test(`${model}: both shapes have the size of the car and stand on the road`, () => {
  cars[model].forEach((it, level) => {
    const own = new Uint8Array(it.corners * 12), index = new Uint8Array(it.ids * 2), lo = [9, 9, 9], hi = [-9, -9, -9], worn = new Set();
    MeshoptDecoder.decodeVertexBuffer(own, it.corners, 12, part(it.places)); MeshoptDecoder.decodeIndexBuffer(index, it.ids, 2, part(it.index));
    const data = new DataView(own.buffer), ids = new Uint16Array(index.buffer);
    for (const i of ids) { assert.ok(i < it.corners); worn.add(own[i * 12 + 8]); for (let d = 0; d < 3; d++) { const v = data.getInt16(i * 12 + d * 2, true) / 10000; lo[d] = Math.min(lo[d], v); hi[d] = Math.max(hi[d], v); } }
    SIZE[model].forEach((size, d) => assert.ok(Math.abs(hi[d] - lo[d] - size) < .1, `${hi[d] - lo[d]} and ${size}`)); assert.ok(Math.abs(lo[1]) < .04, `its lowest place is at ${lo[1]}`);
    assert.equal(worn.size, Object.keys(TONES).length, 'every tone is there'); assert.ok(ids.length / 3 < [5200, 1400][level], `${ids.length / 3} triangles`);
  });
});
/** The triangles of a stored shape: [[tone, x, y, z], ...] three by three. */
function triangles(it) {
  const own = new Uint8Array(it.corners * 12), index = new Uint8Array(it.ids * 2); MeshoptDecoder.decodeVertexBuffer(own, it.corners, 12, part(it.places)); MeshoptDecoder.decodeIndexBuffer(index, it.ids, 2, part(it.index));
  const data = new DataView(own.buffer), at = (i) => [own[i * 12 + 8], ...[0, 1, 2].map((d) => data.getInt16(i * 12 + d * 2, true) / 10000)], ids = new Uint16Array(index.buffer);
  return Array.from({ length: ids.length / 3 }, (_, i) => [at(ids[i * 3]), at(ids[i * 3 + 1]), at(ids[i * 3 + 2])]);
}
for (const model of MODELS) test(`${model}: near, no triangle runs from the paint into the black, and nobody looks through the car from behind`, () => {
  const [near, far] = cars[model].map(triangles), wide = SIZE[model][0] / 2 - .2;
  assert.ok(near.every((t) => t[0][0] === t[1][0] && t[1][0] === t[2][0]));
  const hit = (list, x, y) => list.some((t) => { const side = (a, b) => (b[1] - a[1]) * (y - a[2]) - (b[2] - a[2]) * (x - a[1]), s = [side(t[0], t[1]), side(t[1], t[2]), side(t[2], t[0])]; return Math.max(...t.map((c) => c[3])) > .8 && (s.every((v) => v >= -1e-9) || s.every((v) => v <= 1e-9)); });
  for (const list of [near, far]) for (let y = .45; y < 1.1; y += .05) for (let x = -wide; x <= wide; x += .045) assert.ok(hit(list, x, y), `a hole at ${x.toFixed(2)}, ${y.toFixed(2)}`);
});
test('a surface is cut where its picture changes, and no gap opens', () => {
  const square = { p: [0, 1, 0, 1, 1, 0, 1, 2, 0, 0, 2, 0], n: Array(4).fill([0, 0, 1]).flat(), shade: [1, 1, 1, 1], uv: [0, 0, 1, 0, 1, 1, 0, 1], index: [0, 1, 2, 0, 2, 3] };
  const out = apart(square, (u, v) => (Math.hypot(u - .5, v - .5) < .3 ? .1 : .9)), size = [0, 0], open = new Map(), place = (i) => out.p.slice(i * 3, i * 3 + 3).map((v) => v.toFixed(4)).join();
  for (let i = 0; i < out.index.length; i += 3) {
    const t = out.index.slice(i, i + 3), [a, b, c] = t.map((id) => out.p.slice(id * 3, id * 3 + 3)); assert.equal(new Set(t.map((id) => out.tone[id])).size, 1);
    size[out.tone[t[0]] ? 1 : 0] += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    t.forEach((id, k) => { const [x, y] = [place(id), place(t[(k + 1) % 3])]; if (x !== y) open.set(x < y ? `${x} ${y}` : `${y} ${x}`, (open.get(x < y ? `${x} ${y}` : `${y} ${x}`) ?? 0) + (x < y ? 1 : -1)); });
  }
  assert.ok(Math.abs(size[0] + size[1] - 1) < 1e-6, `${size}`); assert.ok(Math.abs(size[1] - Math.PI * .09) < .01, `${size[1]} is black`);
  const rim = [...open].filter(([, n]) => n !== 0).map(([name]) => name.split(' ').map((it) => it.split(',').map(Number)));
  assert.ok(rim.every(([a, b]) => [0, 1].some((d) => a[d] === b[d] && [d, d + 1].includes(a[d]))), 'only the edge of the square is open');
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
