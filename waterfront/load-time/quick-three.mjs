// The same numbers from three.js, sooner (2026-12-29).
//
// While the game is built, some millions of points go through a few functions of three.js: the box and the sphere round a shape, a
// shape that is moved to its place, the normals of its faces. three.js reads each point into a Vector3, calls a function or two for it,
// and writes it back. The same sums straight over the list take less than half the time (0.13 s less of a start on a quick Mac),
// and give the same numbers to the last bit (quick-three.spec-node.mjs compares them with three.js's own).
//
// Only lists that hold plain numbers, or whole numbers that stand for fractions, go this way. All others (half numbers, morph targets,
// a point that is no number) go the way of three.js, with its warnings.
import { Box3, BufferAttribute, BufferGeometry, InterleavedBufferAttribute, Sphere } from 'three';

/** What a whole number stands for (three.js denormalize): it is divided by this, and is not below -1. */
const PARTS = new Map([[Float32Array, 1], [Int8Array, 127], [Int16Array, 32767], [Int32Array, 2147483647], [Uint8Array, 255], [Uint16Array, 65535], [Uint32Array, 4294967295]]);

/** How the points of `a` lie in its array: { array, step, from, count, parts }, or null where only three.js itself can read them. */
function pointsOf(a) {
  const strip = a?.isInterleavedBufferAttribute === true;
  if (!a || !(a.itemSize >= 3) || a.getX !== (strip ? InterleavedBufferAttribute : BufferAttribute).prototype.getX) return null;
  const array = strip ? a.data.array : a.array, parts = a.normalized ? PARTS.get(array.constructor) : 1;
  return parts ? { array, step: strip ? a.data.stride : a.itemSize, from: strip ? a.offset : 0, count: a.count, parts } : null;
}

const { setFromBufferAttribute } = Box3.prototype, { computeBoundingSphere, computeVertexNormals } = BufferGeometry.prototype, { applyMatrix4, applyNormalMatrix } = BufferAttribute.prototype;

Box3.prototype.setFromBufferAttribute = function (attribute) {
  const points = pointsOf(attribute);
  if (!points?.count) return setFromBufferAttribute.call(this, attribute);
  const { array, step, from, count, parts } = points;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = from, end = from + count * step; i < end; i += step) {
    const x = array[i], y = array[i + 1], z = array[i + 2], all = x + y + z;
    if (all !== all) return setFromBufferAttribute.call(this, attribute); // (one of them is no number)
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (z < z0) z0 = z;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
    if (z > z1) z1 = z;
  }
  if (parts === 1) { this.min.set(x0, y0, z0); this.max.set(x1, y1, z1); return this; }
  const of = (v) => Math.max(v / parts, -1);
  this.min.set(of(x0), of(y0), of(z0)); this.max.set(of(x1), of(y1), of(z1));
  return this;
};

const box = new Box3();
BufferGeometry.prototype.computeBoundingSphere = function () {
  const { position } = this.attributes, points = this.morphAttributes.position ? null : pointsOf(position);
  if (!points?.count) return computeBoundingSphere.call(this);
  const { array, step, from, count, parts } = points, sphere = (this.boundingSphere ??= new Sphere()), { x: cx, y: cy, z: cz } = box.setFromBufferAttribute(position).getCenter(sphere.center);
  let most = 0;
  for (let i = from, end = from + count * step; i < end; i += step) {
    let x = array[i], y = array[i + 1], z = array[i + 2];
    if (parts !== 1) { x = Math.max(x / parts, -1); y = Math.max(y / parts, -1); z = Math.max(z / parts, -1); }
    const dx = cx - x, dy = cy - y, dz = cz - z, d = dx * dx + dy * dy + dz * dz;
    if (d > most) most = d; else if (d !== d) return computeBoundingSphere.call(this);
  }
  sphere.radius = Math.sqrt(most);
  return undefined;
};

BufferAttribute.prototype.applyMatrix4 = function (m) {
  const points = pointsOf(this);
  if (points?.parts !== 1 || this.setXYZ !== BufferAttribute.prototype.setXYZ) return applyMatrix4.call(this, m);
  const { array, step, count } = points, [a, b, c, d, e, f, g, h, i, j, k, l, tx, ty, tz, tw] = m.elements;
  for (let at = 0, end = count * step; at < end; at += step) {
    const x = array[at], y = array[at + 1], z = array[at + 2], w = 1 / (d * x + h * y + l * z + tw);
    array[at] = (a * x + e * y + i * z + tx) * w;
    array[at + 1] = (b * x + f * y + j * z + ty) * w;
    array[at + 2] = (c * x + g * y + k * z + tz) * w;
  }
  return this;
};

/** Points, or normals, each made one long. */
function turned(array, step, count, [a, b, c, d, e, f, g, h, i]) {
  for (let at = 0, end = count * step; at < end; at += step) {
    const x = array[at], y = array[at + 1], z = array[at + 2], nx = a * x + d * y + g * z, ny = b * x + e * y + h * z, nz = c * x + f * y + i * z;
    const k = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    array[at] = nx * k; array[at + 1] = ny * k; array[at + 2] = nz * k;
  }
}
BufferAttribute.prototype.applyNormalMatrix = function (m) {
  const points = pointsOf(this);
  if (points?.parts !== 1 || this.setXYZ !== BufferAttribute.prototype.setXYZ) return applyNormalMatrix.call(this, m);
  turned(points.array, points.step, points.count, m.elements);
  return this;
};

BufferGeometry.prototype.computeVertexNormals = function () {
  const position = this.getAttribute('position'), points = pointsOf(position), had = this.getAttribute('normal'), { index } = this;
  const kept = had && had.count === position?.count, plain = !kept || (had.isBufferAttribute && !had.normalized && had.itemSize === 3 && had.array instanceof Float32Array);
  if (points?.parts !== 1 || !plain || (index && index.getX !== BufferAttribute.prototype.getX)) return computeVertexNormals.call(this);
  const { array: p, step, from, count } = points;
  let normal = had;
  if (kept) normal.array.fill(0); else this.setAttribute('normal', normal = new BufferAttribute(new Float32Array(count * 3), 3));
  const n = normal.array, corners = index?.array, last = corners ? index.count : count;
  for (let i = 0; i < last; i += 3) {
    const ia = corners ? corners[i] : i, ib = corners ? corners[i + 1] : i + 1, ic = corners ? corners[i + 2] : i + 2, a = from + ia * step, b = from + ib * step, c = from + ic * step;
    const bx = p[b], by = p[b + 1], bz = p[b + 2], cx = p[c] - bx, cy = p[c + 1] - by, cz = p[c + 2] - bz, ax = p[a] - bx, ay = p[a + 1] - by, az = p[a + 2] - bz;
    const x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax, na = 3 * ia, nb = 3 * ib, nc = 3 * ic;
    if (corners) { // (a point has a share in the normals of all of its faces)
      n[na] += x; n[na + 1] += y; n[na + 2] += z;
      n[nb] += x; n[nb + 1] += y; n[nb + 2] += z;
      n[nc] += x; n[nc + 1] += y; n[nc + 2] += z;
    } else {
      n[na] = n[nb] = n[nc] = x;
      n[na + 1] = n[nb + 1] = n[nc + 1] = y;
      n[na + 2] = n[nb + 2] = n[nc + 2] = z;
    }
  }
  for (let at = 0; at < n.length; at += 3) {
    const x = n[at], y = n[at + 1], z = n[at + 2], k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[at] = x * k; n[at + 1] = y * k; n[at + 2] = z * k;
  }
  normal.needsUpdate = true;
  return undefined;
};
