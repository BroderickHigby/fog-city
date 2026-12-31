// load-time/quick-three.mjs: the same numbers as three.js itself, to the last bit.
//   node --test waterfront/load-time/quick-three.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';

const { Box3, BufferAttribute, BufferGeometry } = T;
const NAMES = [[Box3, 'setFromBufferAttribute'], [BufferGeometry, 'computeBoundingSphere'], [BufferGeometry, 'computeVertexNormals'], [BufferAttribute, 'applyMatrix4'], [BufferAttribute, 'applyNormalMatrix']];
const own = new Map(NAMES.map(([type, name]) => [name, type.prototype[name]])); // (three.js as it comes)
await import('./quick-three.mjs');
const quick = new Map(NAMES.map(([type, name]) => [name, type.prototype[name]]));
/** `run` with three.js's own functions, and with the quick ones. */
const both = (run) => [own, quick].map((way) => {
  for (const [type, name] of NAMES) type.prototype[name] = way.get(name);
  try { return run(); } finally { for (const [type, name] of NAMES) type.prototype[name] = quick.get(name); }
});

let seed = 7;
const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296), wide = (m) => (random() - .5) * 2 * m;
const list = (Type, n, m) => Type.from({ length: n }, () => wide(m));
const POINTS = 300;
/** Every kind of list of points that a part of the game may hand over. */
const kinds = {
  'plain numbers': () => new BufferAttribute(list(Float32Array, 3 * POINTS, 900), 3),
  'four numbers a point': () => new BufferAttribute(list(Float32Array, 4 * POINTS, 9), 4),
  'whole numbers': () => new BufferAttribute(list(Int16Array, 3 * POINTS, 30000), 3),
  'whole numbers that stand for fractions': () => new BufferAttribute(list(Int16Array, 3 * POINTS, 32767), 3, true),
  'the lowest whole number': () => new BufferAttribute(Int16Array.of(-32768, 5, 9, 1, -32768, 3, 2, 4, 32767), 3, true),
  'bytes that stand for fractions': () => new BufferAttribute(list(Int8Array, 4 * POINTS, 127), 4, true),
  'half numbers': () => new T.Float16BufferAttribute(Uint16Array.from({ length: 3 * POINTS }, () => T.DataUtils.toHalfFloat(wide(50))), 3),
  'a strip shared with other lists': () => new T.InterleavedBufferAttribute(new T.InterleavedBuffer(list(Float32Array, 8 * POINTS, 40), 8), 3, 2),
  'a strip of whole numbers': () => new T.InterleavedBufferAttribute(new T.InterleavedBuffer(list(Int16Array, 4 * POINTS, 32767), 4), 3, 0, true),
  'one point': () => new BufferAttribute(Float32Array.of(1.5, -2, 3), 3),
  'no point': () => new BufferAttribute(new Float32Array(0), 3),
};
const box = (b) => [...b.min.toArray(), ...b.max.toArray()], sphere = (s) => [...s.center.toArray(), s.radius];

test('the box and the sphere round a shape', () => {
  for (const [name, make] of Object.entries(kinds)) {
    const attribute = make();
    const [a, b] = both(() => { const g = new BufferGeometry().setAttribute('position', attribute); g.computeBoundingBox(); g.computeBoundingSphere(); return [box(g.boundingBox), sphere(g.boundingSphere)]; });
    assert.deepEqual(b, a, name);
  }
});

test('a shape with morph targets, one without points, and a point that is no number', (t) => {
  t.mock.method(console, 'error', () => {});
  const shape = (relative) => { const g = new BufferGeometry().setAttribute('position', kinds['plain numbers']()); g.morphAttributes.position = [kinds['plain numbers']()]; g.morphTargetsRelative = relative; return g; };
  const broken = new BufferGeometry().setAttribute('position', new BufferAttribute(Float32Array.of(1, 2, 3, 4, NaN, 6, 7, 8, 9), 3));
  for (const g of [shape(false), shape(true), new BufferGeometry(), broken]) {
    const [a, b] = both(() => { g.boundingBox = g.boundingSphere = null; g.computeBoundingBox(); g.computeBoundingSphere(); return [box(g.boundingBox), sphere(g.boundingSphere)]; });
    assert.deepEqual(b, a);
  }
  assert.equal(console.error.mock.callCount(), 4, 'three.js says so in both ways: the box and the sphere');
});

test('a shape that is moved, turned and stretched', () => {
  const m = new T.Matrix4().compose(new T.Vector3(12, -3, 400), new T.Quaternion().setFromEuler(new T.Euler(.3, 2, -1)), new T.Vector3(2, .5, 1.25)), n = new T.Matrix3().getNormalMatrix(m);
  for (const [name, make] of Object.entries(kinds)) {
    const [a, b] = both(() => { seed = 99; const p = make().clone().applyMatrix4(m), q = make().clone().applyNormalMatrix(n); return [p, q].map((x) => [...(x.array ?? x.data.array)]); });
    assert.deepEqual(b, a, name);
  }
});

test('normals from the faces', () => {
  const corners = Uint16Array.from({ length: 900 }, () => Math.floor(random() * POINTS));
  kinds['a flat floor'] = () => { const at = list(Int16Array, 3 * POINTS, 20); for (let i = 1; i < at.length; i += 3) at[i] = 0; return new BufferAttribute(Float32Array.from(at), 3); }; // (its sums are 0, and -0)
  for (const [name, make] of Object.entries(kinds)) for (const indexed of [true, false]) for (const had of [false, true]) {
    const position = make();
    if (position.count !== POINTS) continue;
    const [a, b] = both(() => {
      const g = new BufferGeometry().setAttribute('position', position);
      if (indexed) g.setIndex(new BufferAttribute(corners, 1));
      if (had) g.setAttribute('normal', new BufferAttribute(new Float32Array(3 * POINTS).fill(.5), 3));
      g.computeVertexNormals();
      return [...g.attributes.normal.array, g.attributes.normal.version];
    });
    assert.deepEqual(b, a, `${name}, ${indexed ? 'with' : 'without'} a list of corners`);
  }
});
