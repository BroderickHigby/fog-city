// FCMesh: the mesh pack the visionOS app reads (FogCityDriveKit/FCMesh.swift builds RealityKit
// meshes from it). One file holds materials, embedded images and nodes; each node has parts, one
// per material, with float32 positions, normals, optional uvs, tangents and colours, and uint32 indices.
//
//   'FCM1' | u32 header length | header JSON (space-padded to 4 bytes) | body (4-byte aligned blocks)
//
// Header: { format, version, uvOrigin: 'bottom-left', materials: [...], images: [{ offset, length,
// mime }], nodes: [{ name, parent, matrix (16, column-major), parts: [{ material, vertexCount,
// indexCount, positions, normals, uvs, tangents, colors, indices, min, max }] }] }. Offsets are bytes into
// the body. Material colours are linear RGB. A material with filter: 'nearest' reads its image as a
// colour palette (each triangle's uvs sit on one texel): unfiltered, without mips. A part's `colors`
// (three linear floats a vertex) are not drawn by RealityKit's materials: they are there for an app
// that picks a material for each triangle from them (the near trees, capture-scenery.mjs).
import { deflateSync, crc32 } from 'node:zlib';

export const FCMESH_MAGIC = 'FCM1';
export const FCMESH_VERSION = 1;

export function writeFCMesh({ materials, images = [], nodes, meta = {} }) {
  const blocks = [];
  let length = 0;
  const put = (bytes) => {
    const offset = length;
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    blocks.push(view);
    length += view.byteLength;
    const pad = (4 - (length % 4)) % 4;
    if (pad) { blocks.push(new Uint8Array(pad)); length += pad; }
    return offset;
  };
  const imageTable = images.map((im) => ({ offset: put(im.bytes), length: im.bytes.byteLength, mime: im.mime, name: im.name ?? null }));
  const nodeTable = nodes.map((n) => ({
    name: n.name,
    parent: n.parent ?? -1,
    matrix: n.matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    extras: n.extras ?? null,
    parts: (n.parts ?? []).filter((p) => p.indices.length > 0).map((p) => {
      const count = p.positions.length / 3;
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.positions.length; i += 3)
        for (let k = 0; k < 3; k++) { const v = p.positions[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
      return {
        material: p.material,
        vertexCount: count,
        indexCount: p.indices.length,
        positions: put(Float32Array.from(p.positions)),
        normals: put(Float32Array.from(p.normals)),
        uvs: p.uvs ? put(Float32Array.from(p.uvs)) : null,
        tangents: p.tangents ? put(Float32Array.from(p.tangents)) : null,
        ...(p.colors ? { colors: put(Float32Array.from(p.colors)) } : {}),
        indices: put(Uint32Array.from(p.indices)),
        min: min.map(round6), max: max.map(round6),
      };
    }),
  }));
  const header = { format: 'fog-city-mesh', version: FCMESH_VERSION, uvOrigin: 'bottom-left', ...meta, materials, images: imageTable, nodes: nodeTable };
  let text = JSON.stringify(header);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const head = Buffer.alloc(8);
  head.write(FCMESH_MAGIC, 0, 'ascii');
  head.writeUInt32LE(Buffer.byteLength(text), 4);
  return Buffer.concat([head, Buffer.from(text), ...blocks.map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength))]);
}

export function readFCMesh(buffer) {
  if (buffer.toString('ascii', 0, 4) !== FCMESH_MAGIC) throw new Error('not an FCMesh file');
  const length = buffer.readUInt32LE(4);
  const header = JSON.parse(buffer.toString('utf8', 8, 8 + length));
  const body = 8 + length;
  const f32 = (offset, count) => new Float32Array(buffer.buffer.slice(buffer.byteOffset + body + offset, buffer.byteOffset + body + offset + count * 4));
  const u32 = (offset, count) => new Uint32Array(buffer.buffer.slice(buffer.byteOffset + body + offset, buffer.byteOffset + body + offset + count * 4));
  return {
    header,
    part(p) {
      return {
        positions: f32(p.positions, p.vertexCount * 3),
        normals: f32(p.normals, p.vertexCount * 3),
        uvs: p.uvs == null ? null : f32(p.uvs, p.vertexCount * 2),
        tangents: p.tangents == null ? null : f32(p.tangents, p.vertexCount * 3),
        colors: p.colors == null ? null : f32(p.colors, p.vertexCount * 3),
        indices: u32(p.indices, p.indexCount),
      };
    },
    image(i) { const im = header.images[i]; return buffer.subarray(body + im.offset, body + im.offset + im.length); },
  };
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;

/** A minimal PNG encoder: 8-bit grey (channels 1), grey+alpha (2), RGB (3) or RGBA (4). */
export function encodePNG(width, height, channels, pixels) {
  const type = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels];
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const chunk = (name, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(name, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = type; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Per-vertex tangents (xyz) for normal mapping from positions, normals, uvs and triangles
 * (accumulated per triangle, then made orthogonal to the normal). Bitangent = cross(n, t).
 */
export function computeTangents(positions, normals, uvs, indices) {
  const n = positions.length / 3;
  const tan = new Float64Array(n * 3), bit = new Float64Array(n * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const e1 = [0, 1, 2].map((k) => positions[b * 3 + k] - positions[a * 3 + k]);
    const e2 = [0, 1, 2].map((k) => positions[c * 3 + k] - positions[a * 3 + k]);
    const du1 = uvs[b * 2] - uvs[a * 2], dv1 = uvs[b * 2 + 1] - uvs[a * 2 + 1];
    const du2 = uvs[c * 2] - uvs[a * 2], dv2 = uvs[c * 2 + 1] - uvs[a * 2 + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue;
    const r = 1 / det;
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) {
      tan[v * 3 + k] += (e1[k] * dv2 - e2[k] * dv1) * r;
      bit[v * 3 + k] += (e2[k] * du1 - e1[k] * du2) * r;
    }
  }
  const out = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const nx = normals[v * 3], ny = normals[v * 3 + 1], nz = normals[v * 3 + 2];
    let tx = tan[v * 3], ty = tan[v * 3 + 1], tz = tan[v * 3 + 2];
    const d = nx * tx + ny * ty + nz * tz;
    tx -= nx * d; ty -= ny * d; tz -= nz * d;
    let l = Math.hypot(tx, ty, tz);
    if (l < 1e-9) {
      // any direction perpendicular to the normal
      [tx, ty, tz] = Math.abs(nx) < 0.9 ? [0, -nz, ny] : [nz, 0, -nx];
      const d2 = nx * tx + ny * ty + nz * tz;
      tx -= nx * d2; ty -= ny * d2; tz -= nz * d2;
      l = Math.hypot(tx, ty, tz) || 1;
    }
    // Flip to keep a right-handed frame where the uv mapping is mirrored.
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const w = bx * bit[v * 3] + by * bit[v * 3 + 1] + bz * bit[v * 3 + 2] < 0 ? -1 : 1;
    out[v * 3] = (tx / l) * w; out[v * 3 + 1] = (ty / l) * w; out[v * 3 + 2] = (tz / l) * w;
  }
  return out;
}

/** Flat-shaded, then re-welded: vertices that share position, face direction and uv merge. */
export function weldFlat(positions, uvs, indices) {
  const map = new Map();
  const P = [], N = [], U = uvs ? [] : null, I = [];
  for (let i = 0; i < indices.length; i += 3) {
    const v = [indices[i], indices[i + 1], indices[i + 2]];
    const p = v.map((j) => [positions[j * 3], positions[j * 3 + 1], positions[j * 3 + 2]]);
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 3; k++) {
      const j = v[k];
      const key = `${positions[j * 3].toFixed(3)},${positions[j * 3 + 1].toFixed(3)},${positions[j * 3 + 2].toFixed(3)},${nx.toFixed(2)},${ny.toFixed(2)},${nz.toFixed(2)}` + (uvs ? `,${uvs[j * 2].toFixed(4)},${uvs[j * 2 + 1].toFixed(4)}` : '');
      let out = map.get(key);
      if (out === undefined) {
        out = P.length / 3;
        map.set(key, out);
        P.push(positions[j * 3], positions[j * 3 + 1], positions[j * 3 + 2]);
        N.push(nx, ny, nz);
        if (U) U.push(uvs[j * 2], uvs[j * 2 + 1]);
      }
      I.push(out);
    }
  }
  return { positions: P, normals: N, uvs: U, indices: I };
}
