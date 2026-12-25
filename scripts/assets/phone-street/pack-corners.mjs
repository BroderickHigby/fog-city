// The corners of one kind of thing as one block of bytes, for pack.mjs: what each corner holds, shared corners once, in the
// order in which a graphics chip likes them.
import { MeshoptEncoder } from 'meshoptimizer';

await MeshoptEncoder.ready;
const BYTES = { f: 4, b: 1, B: 1 };
/** [name, f: float, b: signed byte, B: byte, how many]. p: place, nr: normal, c: color, uv: place in the picture, m: [picture, bumps, rough, metal], the rest: the city's walls. */
const SOLID = [['p', 'f', 3], ['nr', 'b', 4], ['c', 'B', 4], ['m', 'B', 4], ['uv', 'f', 2]], GROUND = SOLID.slice(0, 3);
const LAYOUT = {
  building: [['p', 'f', 3], ['c', 'B', 4], ['uv', 'f', 2], ['fa', 'B', 4], ['bu', 'f', 4], ['fr', 'B', 4], ['gr', 'B', 4]],
  roadUv: [['p', 'f', 3], ['c', 'B', 4], ['uv', 'f', 2]], road: GROUND, ground: GROUND, far: [['p', 'f', 3], ['c', 'B', 4]],
};

/** corner(values) for each corner of its triangles between begin() and end(more): that is one chunk, drawn or left out as a whole. */
export function createCorners(cls) {
  const layout = LAYOUT[cls] ?? SOLID, stride = layout.reduce((sum, [, type, items]) => sum + BYTES[type] * items, 0), one = Buffer.alloc(stride), known = new Map(), index = [], chunks = [];
  let bytes = Buffer.alloc(1 << 20), count = 0, firstCorner = 0, firstIndex = 0;
  return {
    chunks, get count() { return count; }, get triangles() { return index.length / 3; }, get bytes() { return count * stride + index.length * 4; },
    begin() { known.clear(); firstCorner = count; firstIndex = index.length; },
    corner(values) {
      let at = 0;
      for (const [name, type, items] of layout) for (let i = 0; i < items; i++) { const v = values[name][i] ?? 0; at = type === 'f' ? one.writeFloatLE(v, at) : type === 'b' ? one.writeInt8(v, at) : one.writeUInt8(v, at); }
      const key = one.toString('latin1'); let i = known.get(key);
      if (i === undefined) {
        known.set(key, i = count++);
        if (count * stride > bytes.length) bytes = Buffer.concat([bytes, Buffer.alloc(bytes.length)]);
        one.copy(bytes, i * stride);
      }
      index.push(i);
    },
    end(more) {
      const own = Uint32Array.from(index.slice(firstIndex), (i) => i - firstCorner); if (!own.length) return -1;
      const [order] = MeshoptEncoder.reorderMesh(own, true, true), before = Buffer.from(bytes.subarray(firstCorner * stride, count * stride)), box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; // (it writes the new order into `own` too)
      order.forEach((to, i) => { if (to !== 0xffffffff) before.copy(bytes, (firstCorner + to) * stride, i * stride, (i + 1) * stride); });
      own.forEach((to, i) => { index[firstIndex + i] = to + firstCorner; });
      for (let i = firstCorner; i < count; i++) for (let c = 0; c < 3; c++) { const v = bytes.readFloatLE(i * stride + 4 * c); box[c] = Math.min(box[c], v); box[3 + c] = Math.max(box[3 + c], v); }
      return chunks.push({ start: firstIndex, count: own.length, box: box.map((v) => +v.toFixed(2)), ...more }) - 1;
    },
    /** Its entry in street-list.json; `put` takes bytes for street-shapes.bin and gives [from, length]. */
    entry(put) {
      const all = Uint32Array.from(index), streams = {}; let at = 0;
      const entry = { corners: count, index: [all.length, ...put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(all.buffer), all.length, 4))], streams, chunks: chunks.map((it) => [it.start, it.count, ...it.box, it.lo, it.hi, it.near]) };
      for (const [name, type, items] of layout) {
        const wide = BYTES[type] * items, stream = new Uint8Array(count * wide);
        for (let i = 0; i < count; i++) bytes.copy(stream, i * wide, i * stride + at, i * stride + at + wide);
        at += wide; streams[name] = [type, items, ...put(MeshoptEncoder.encodeVertexBuffer(stream, count, wide))];
      }
      return entry;
    },
  };
}
