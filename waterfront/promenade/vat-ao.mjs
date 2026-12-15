// Baked ambient occlusion for the instanced walkers (the humanoid VAT crowd beyond the skinned near
// tier). Each vertex of adult_lod0/1 (public/models/humanoid-crowd.glb, the standing rest pose: arms
// at the sides, front to -Z) stores how much of the sky it sees past the body itself: the inner legs,
// the torso under the arms, the armpits, the crotch and the shoe tops under the shins see less of
// it. A path tracer or a baked-AO character gets this shade for free; the flat-palette walkers had
// none, so their legs and flanks were as bright as their shoulders. people-look.mjs applies it to
// the indirect light only (sky, environment), as three.js applies an aoMap. One byte per vertex
// (2.2 KB in all), read as a vertex attribute by the existing VAT program (decodeAo in people-look.mjs).
//
//   node waterfront/promenade/vat-ao.mjs          re-bake vat-ao.json from the GLB (about 10 s)
//
// The bake: 128 cosine-weighted rays per vertex (a Hammersley set turned per vertex), against
// every triangle of the same mesh, up to 1.2 m. The ground is not an occluder: the hemisphere
// light and the environment already give downward faces the dark ground.
import { createHash } from 'node:crypto';

export const AO_MESHES = Object.freeze(['adult_lod0', 'adult_lod1']);
export const AO_RAYS = 128;
export const AO_REACH_M = 1.2;
const OFFSET_M = 0.004;

/** The JSON and BIN chunks of a GLB. */
function chunks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw Error('not a GLB');
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  const binStart = 20 + jsonLength + 8;
  return { json, bin: bytes.subarray(binStart, binStart + view.getUint32(20 + jsonLength, true)) };
}

/** Positions, normals, indices and palette slots of a named mesh's first primitive (plain, unstrided accessors). */
export function readMesh(glb, name) {
  const { json, bin } = chunks(glb);
  const mesh = json.meshes.find(m => m.name === name);
  if (!mesh) throw Error('no mesh ' + name);
  const prim = mesh.primitives[0];
  const read = (index, Type) => {
    const a = json.accessors[index], v = json.bufferViews[a.bufferView];
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    if (v.byteStride && v.byteStride !== size * Type.BYTES_PER_ELEMENT) throw Error('strided accessor');
    const start = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new Type(bin.buffer.slice(start, start + a.count * size * Type.BYTES_PER_ELEMENT));
  };
  const indexType = json.accessors[prim.indices].componentType === 5125 ? Uint32Array : Uint16Array;
  return { position: read(prim.attributes.POSITION, Float32Array), normal: read(prim.attributes.NORMAL, Float32Array), index: read(prim.indices, indexType),
    slot: prim.attributes._SLOT === undefined ? null : read(prim.attributes._SLOT, Float32Array) };
}

/** The fingerprint that ties a bake to the mesh it was made from. */
export function meshDigest({ position, index }) {
  return createHash('sha256').update(new Uint8Array(position.buffer)).update(new Uint8Array(index.buffer)).digest('hex').slice(0, 16);
}

function radicalInverse(i) {
  let bits = i >>> 0;
  bits = ((bits << 16) | (bits >>> 16)) >>> 0;
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
  return bits / 4294967296;
}

/**
 * Per-vertex sky visibility in 0..1 (1: nothing of the body above the surface). `only`: bake just
 * these vertex indices (the rest stay 0).
 */
export function bakeAo({ position, normal, index }, rays = AO_RAYS, reach = AO_REACH_M, only = null) {
  const n = position.length / 3, t = index.length / 3;
  // Triangles as origin and two edges.
  const tri = new Float64Array(t * 9);
  for (let k = 0; k < t; k++) {
    const a = index[k * 3] * 3, b = index[k * 3 + 1] * 3, c = index[k * 3 + 2] * 3;
    for (let j = 0; j < 3; j++) {
      tri[k * 9 + j] = position[a + j];
      tri[k * 9 + 3 + j] = position[b + j] - position[a + j];
      tri[k * 9 + 6 + j] = position[c + j] - position[a + j];
    }
  }
  const samples = [];
  for (let i = 0; i < rays; i++) samples.push([(i + 0.5) / rays, radicalInverse(i)]);
  const out = new Float32Array(n);
  for (const v of only ?? out.keys()) {
    let nx = normal[v * 3], ny = normal[v * 3 + 1], nz = normal[v * 3 + 2];
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    // Tangent frame around the normal.
    let tx, ty, tz;
    if (Math.abs(nx) < 0.9) { tx = 0; ty = nz; tz = -ny; } else { tx = -nz; ty = 0; tz = nx; }
    const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const ox = position[v * 3] + nx * OFFSET_M, oy = position[v * 3 + 1] + ny * OFFSET_M, oz = position[v * 3 + 2] + nz * OFFSET_M;
    const turn = (Math.imul(v + 1, 0x9e3779b1) >>> 0) / 4294967296;
    let open = 0;
    for (const [u1, u2] of samples) {
      // Cosine-weighted direction.
      const r = Math.sqrt(u1), phi = 2 * Math.PI * ((u2 + turn) % 1);
      const lx = r * Math.cos(phi), ly = r * Math.sin(phi), lz = Math.sqrt(Math.max(0, 1 - u1));
      const dx = tx * lx + bx * ly + nx * lz, dy = ty * lx + by * ly + ny * lz, dz = tz * lx + bz * ly + nz * lz;
      let hit = false;
      for (let k = 0; k < t && !hit; k++) {
        const o = k * 9;
        const e1x = tri[o + 3], e1y = tri[o + 4], e1z = tri[o + 5], e2x = tri[o + 6], e2y = tri[o + 7], e2z = tri[o + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - tri[o], sy = oy - tri[o + 1], sz = oz - tri[o + 2];
        const uu = (sx * px + sy * py + sz * pz) * inv;
        if (uu < 0 || uu > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const vv = (dx * qx + dy * qy + dz * qz) * inv;
        if (vv < 0 || uu + vv > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d > OFFSET_M && d < reach) hit = true;
      }
      if (!hit) open++;
    }
    out[v] = open / rays;
  }
  return out;
}

/** One byte a vertex, base64 (the JSON's form). */
export function encodeAo(values) {
  const bytes = new Uint8Array(values.length);
  values.forEach((x, i) => { bytes[i] = Math.round(Math.min(1, Math.max(0, x)) * 255); });
  return Buffer.from(bytes).toString('base64');
}

function halfToFloat(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return e === 0 ? s * f * 2 ** -24 : e === 31 ? 0 : s * (1 + f / 1024) * 2 ** (e - 15);
}

/** Shape-key k's position and normal deltas from a VAT LOD's .bin (rows 2k and 2k + 1 of its morph section). */
export function morphDeltas(lod, bin, k) {
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const read = (row) => {
    const out = new Float32Array(lod.vertexCount * 3);
    for (let v = 0; v < lod.vertexCount; v++) {
      const at = lod.morph.byteOffset + (row * lod.width + v) * 8;
      for (let j = 0; j < 3; j++) out[v * 3 + j] = halfToFloat(view.getUint16(at + j * 2, true));
    }
    return out;
  };
  return { position: read(2 * k), normal: read(2 * k + 1) };
}

/** The rest mesh with shape keys blended in (weights per meta.morphs). */
export function blendShape(mesh, deltas, weights) {
  const position = Float32Array.from(mesh.position), normal = Float32Array.from(mesh.normal);
  weights.forEach((w, k) => {
    if (!w) return;
    for (let i = 0; i < position.length; i++) { position[i] += w * deltas[k].position[i]; normal[i] += w * deltas[k].normal[i]; }
  });
  return { position, normal, index: mesh.index };
}

/**
 * Below this, a rest-pose vertex is inside the body: the vest, lanyard and hood shells sit inside the
 * torso until their shape key pushes them out. Those take their value from the variants that show them.
 */
export const HIDDEN_AO = 0.12;

/**
 * The table for every crowd mesh. `vat` (humanoid-vat.json) and `bins` ({ lodKey: bytes }): with them,
 * hidden vertices are baked again under each adult variant's and each garment key's shape.
 */
export function bakeTable(glb, vat = null, bins = {}) {
  const meshes = {};
  for (const name of AO_MESHES) {
    const mesh = readMesh(glb, name);
    const ao = bakeAo(mesh);
    const lodKey = name.slice(-1), lod = vat?.models.adult.lods[lodKey];
    if (lod && bins[lodKey]) {
      const hidden = [...ao.keys()].filter(v => ao[v] < HIDDEN_AO);
      const deltas = vat.morphs.map((_, k) => morphDeltas({ ...lod, vertexCount: mesh.position.length / 3 }, bins[lodKey], k));
      const shapes = vat.variants.filter(v => v.model === 'adult' && !v.child).map(v => vat.morphs.map(k => v.weights[k] ?? 0));
      for (const key of ['vest', 'hoodie', 'lanyard', 'skirt', 'hair_long', 'hair_bun']) shapes.push(vat.morphs.map(k => (k === key ? 1 : 0)));
      for (const weights of shapes) {
        const seen = bakeAo(blendShape(mesh, deltas, weights), AO_RAYS, AO_REACH_M, hidden);
        for (const v of hidden) ao[v] = Math.max(ao[v], seen[v]);
      }
    }
    meshes[name] = { vertices: mesh.position.length / 3, digest: meshDigest(mesh), ao: encodeAo(ao) };
  }
  return { version: 1, source: 'public/models/humanoid-crowd.glb', rays: AO_RAYS, reachM: AO_REACH_M, meshes };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const model = (file) => new Uint8Array(readFileSync(new URL('../../public/models/' + file, import.meta.url)));
  const vat = JSON.parse(new TextDecoder().decode(model('humanoid-vat.json')));
  const t0 = Date.now();
  const table = bakeTable(model('humanoid-crowd.glb'), vat, { 0: model(vat.models.adult.lods[0].file), 1: model(vat.models.adult.lods[1].file) });
  writeFileSync(new URL('./vat-ao.json', import.meta.url), JSON.stringify(table, null, 1) + '\n');
  console.log(`baked ${AO_MESHES.join(', ')} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
