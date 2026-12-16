// FCSkin: a seated body's skin, the way the visionOS app draws a body whose bones move (FogCityDriveKit
// SkinFile.swift reads it; the app gives it to RealityKit as a skinned mesh). It goes with one node
// of an FCMesh file: part for part, vertex for vertex, the same triangles, uvs and materials, but
// with the vertices where they are before skinning and the bones that move them.
//
//   'FCS1' | u32 header length | header JSON (space-padded to 4 bytes) | body (4-byte aligned blocks)
//
// Header: { format, version, node (the FCMesh node it skins), joints: [{ name, parent (-1: none),
// inverseBind (16, column-major), rest: { t, r (x, y, z, w), s } }], parts: [{ vertexCount,
// positions, normals, tangents (or null), joints, weights }], look }. Positions, normals and
// tangents are float32 x3 in the model's bind space; joints uint8 x4 (indices into `joints`) and
// weights float32 x4 a vertex. A joint's rest is its transform in its parent's frame (a joint with
// no parent: in the frame the body is drawn in), and a parent comes before its children. Offsets
// are bytes into the body.
//
// The skinned place of a vertex is three.js's (and RealityKit's): the sum over its four joints of
// weight x (joint's place in the drawing frame) x inverseBind x position.

export const FCSKIN_MAGIC = 'FCS1';
export const FCSKIN_VERSION = 1;

export function writeSkin({ node, joints, parts, look = null, meta = {} }) {
  const blocks = [];
  let length = 0;
  const put = (typed) => {
    const offset = length;
    const view = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    blocks.push(view);
    length += view.byteLength;
    const pad = (4 - (length % 4)) % 4;
    if (pad) { blocks.push(new Uint8Array(pad)); length += pad; }
    return offset;
  };
  if (joints.length > 256) throw Error(`a skin of ${joints.length} joints: joint indices are one byte`);
  joints.forEach((j, i) => { if (!(j.parent < i)) throw Error(`joint ${j.name} comes before its parent`); });
  const table = parts.map((p) => {
    const count = p.positions.length / 3;
    for (const [name, list, per] of [['normals', p.normals, 3], ['joints', p.joints, 4], ['weights', p.weights, 4], ['tangents', p.tangents, 3]])
      if (list && list.length !== count * per) throw Error(`a part's ${name} are not ${per} a vertex`);
    if (p.joints.some((j) => j >= joints.length)) throw Error('a vertex names a joint the skin does not have');
    return {
      vertexCount: count,
      positions: put(Float32Array.from(p.positions)),
      normals: put(Float32Array.from(p.normals)),
      tangents: p.tangents ? put(Float32Array.from(p.tangents)) : null,
      joints: put(Uint8Array.from(p.joints)),
      weights: put(Float32Array.from(p.weights)),
    };
  });
  const header = { format: 'fog-city-skin', version: FCSKIN_VERSION, ...meta, node, joints, parts: table, look };
  let text = JSON.stringify(header);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const head = Buffer.alloc(8);
  head.write(FCSKIN_MAGIC, 0, 'ascii');
  head.writeUInt32LE(Buffer.byteLength(text), 4);
  return Buffer.concat([head, Buffer.from(text), ...blocks.map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength))]);
}

export function readSkin(buffer) {
  if (buffer.toString('ascii', 0, 4) !== FCSKIN_MAGIC) throw Error('not an FCSkin file');
  const length = buffer.readUInt32LE(4);
  const header = JSON.parse(buffer.toString('utf8', 8, 8 + length));
  const body = 8 + length;
  const slice = (offset, bytes) => buffer.buffer.slice(buffer.byteOffset + body + offset, buffer.byteOffset + body + offset + bytes);
  const f32 = (offset, count) => new Float32Array(slice(offset, count * 4));
  return {
    header,
    parts: header.parts.map((p) => ({
      vertexCount: p.vertexCount,
      positions: f32(p.positions, p.vertexCount * 3),
      normals: f32(p.normals, p.vertexCount * 3),
      tangents: p.tangents == null ? null : f32(p.tangents, p.vertexCount * 3),
      joints: new Uint8Array(slice(p.joints, p.vertexCount * 4)),
      weights: f32(p.weights, p.vertexCount * 4),
    })),
  };
}

/**
 * Each joint's place in the drawing frame (column-major 4x4 as plain arrays), from the joints' rest
 * transforms with `override` (joint index -> { r: [x, y, z, w] }) in place of a joint's turn.
 */
export function jointPlaces(joints, override = new Map()) {
  const places = [];
  for (const [i, j] of joints.entries()) {
    const r = override.get(i)?.r ?? j.rest.r;
    const local = compose(j.rest.t, r, j.rest.s);
    places.push(j.parent < 0 ? local : multiply(places[j.parent], local));
  }
  return places;
}

/** Where a part's vertices are once skinned by `places` (jointPlaces): [x, y, z] a vertex, three.js's sum. */
export function skinned(part, joints, places) {
  const skins = places.map((p, i) => multiply(p, joints[i].inverseBind));
  const out = new Float64Array(part.vertexCount * 3);
  for (let v = 0; v < part.vertexCount; v++) {
    const x = part.positions[v * 3], y = part.positions[v * 3 + 1], z = part.positions[v * 3 + 2];
    let sx = 0, sy = 0, sz = 0;
    for (let k = 0; k < 4; k++) {
      const w = part.weights[v * 4 + k];
      if (!w) continue;
      const m = skins[part.joints[v * 4 + k]];
      sx += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      sy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      sz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    out[v * 3] = sx; out[v * 3 + 1] = sy; out[v * 3 + 2] = sz;
  }
  return out;
}

export function compose(t, [x, y, z, w], s) {
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

export function multiply(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}
