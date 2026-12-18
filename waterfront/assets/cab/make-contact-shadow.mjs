// The player cab's car-shaped soft contact shadow, rendered from the cab's own footprint.
//
//   node waterfront/assets/cab/make-contact-shadow.mjs [cab.glb] [out.png]
//   (defaults: waterfront/assets/cab/cab-cross-open.glb -> waterfront/assets/cab/cab-contact-shadow.png)
//
// Looks straight down on every triangle of the GLB (glass and clear lens covers skipped), keeps the
// lowest surface above each ground texel, and builds three soft layers from that height field:
//   body    (anything below 1.2 m)  22 cm blur  the broad sky occlusion under the car
//   low     (below 0.35 m)           9 cm blur  darker under sills, valances and arches
//   contact (below 0.04 m)           5 cm blur  the tyre contact patches
// alpha = 1 - (1 - .52 body)(1 - .42 low)(1 - .75 contact), capped at .88 and faded to 0 at the border.
// Output: 8-bit grey PNG, value = shadow alpha, image top = car front (-Z). vehicle.js lays it on a
// PlaneGeometry(3.1, 5.9) as an alphaMap. Deterministic, no network, no image tools needed.
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const here = new URL('./', import.meta.url);
const glbPath = process.argv[2] ?? new URL('cab-cross-open.glb', here);
const outPath = process.argv[3] ?? new URL('cab-contact-shadow.png', here);
const PLANE_W = 3.1, PLANE_L = 5.9, W = 512, H = 1024;
const sx = PLANE_W / W, sz = PLANE_L / H; // metres per texel

function withoutImages(buf) { // no DOM in Node: drop images before parsing
  const len = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + len).toString());
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials ?? []) {
    delete m.pbrMetallicRoughness?.baseColorTexture; delete m.pbrMetallicRoughness?.metallicRoughnessTexture;
    delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture;
    for (const e of Object.values(m.extensions ?? {})) for (const k of Object.keys(e)) if (/Texture$/.test(k)) delete e[k];
  }
  let text = JSON.stringify(json); while (text.length % 4) text += ' ';
  const rest = buf.subarray(20 + len), out = Buffer.alloc(20 + text.length + rest.length);
  buf.copy(out, 0, 0, 12); out.writeUInt32LE(text.length, 12); out.writeUInt32LE(0x4E4F534A, 16); out.write(text, 20); rest.copy(out, 20 + text.length);
  out.writeUInt32LE(out.length, 8); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

const scene = (await new GLTFLoader().parseAsync(withoutImages(fs.readFileSync(glbPath)), '')).scene;
scene.updateMatrixWorld(true);
const minH = new Float32Array(W * H).fill(Infinity);
const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
// texel (i, j) centre: x = -W/2 + (i + .5) sx, z = -L/2 + (j + .5) sz; row 0 is the front (-Z)
const toI = x => (x + PLANE_W / 2) / sx - 0.5, toJ = z => (z + PLANE_L / 2) / sz - 0.5;
const plot = (i, j, y) => { if (i >= 0 && j >= 0 && i < W && j < H && y < minH[j * W + i]) minH[j * W + i] = y; };
scene.traverse((o) => {
  if (!o.isMesh || ['glass', 'rear_lens_cover'].includes(o.material.name)) return;
  const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
  for (let t = 0; t < n; t += 3) {
    a.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(o.matrixWorld);
    b.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(o.matrixWorld);
    c.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(o.matrixWorld);
    const ax = toI(a.x), az = toJ(a.z), bx = toI(b.x), bz = toJ(b.z), cx = toI(c.x), cz = toJ(c.z);
    // vertices always land, so slivers seen edge-on from above still count
    plot(Math.round(ax), Math.round(az), a.y); plot(Math.round(bx), Math.round(bz), b.y); plot(Math.round(cx), Math.round(cz), c.y);
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), i1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx)));
    const j0 = Math.max(0, Math.ceil(Math.min(az, bz, cz))), j1 = Math.min(H - 1, Math.floor(Math.max(az, bz, cz)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const w0 = ((bx - i) * (cz - j) - (cx - i) * (bz - j)) / area, w1 = ((cx - i) * (az - j) - (ax - i) * (cz - j)) / area;
      if (w0 >= -1e-6 && w1 >= -1e-6 && 1 - w0 - w1 >= -1e-6) plot(i, j, w0 * a.y + w1 * b.y + (1 - w0 - w1) * c.y);
    }
  }
});

function blur(src, sigma) { // separable Gaussian, zero outside the plane
  const kernel = (s) => { const r = Math.ceil(3 * s), k = []; for (let d = -r; d <= r; d++) k.push(Math.exp(-d * d / (2 * s * s))); const sum = k.reduce((p, v) => p + v); return { r, k: k.map(v => v / sum) }; };
  const kx = kernel(sigma / sx), kz = kernel(sigma / sz), tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let s = 0; for (let d = -kx.r; d <= kx.r; d++) if (i + d >= 0 && i + d < W) s += src[j * W + i + d] * kx.k[d + kx.r]; tmp[j * W + i] = s; }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let s = 0; for (let d = -kz.r; d <= kz.r; d++) if (j + d >= 0 && j + d < H) s += tmp[(j + d) * W + i] * kz.k[d + kz.r]; out[j * W + i] = s; }
  return out;
}
const below = (limit) => Float32Array.from(minH, h => (h < limit ? 1 : 0));
const body = blur(below(1.2), 0.22), low = blur(below(0.35), 0.09), contact = blur(below(0.04), 0.05);
const edge = (u) => Math.min(1, Math.max(0, u / 0.18));
const gray = Buffer.alloc(W * H);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const k = j * W + i, x = (i + 0.5) * sx, z = (j + 0.5) * sz;
  const e = Math.min(edge(x), edge(PLANE_W - x), edge(z), edge(PLANE_L - z));
  const alpha = Math.min(0.88, 1 - (1 - 0.52 * body[k]) * (1 - 0.42 * low[k]) * (1 - 0.75 * contact[k]));
  gray[k] = Math.round(255 * alpha * e * e * (3 - 2 * e));
}

// 8-bit greyscale PNG, "Up" filter on every row
const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const byte of buf) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out; };
const raw = Buffer.alloc((W + 1) * H);
for (let j = 0; j < H; j++) { raw[j * (W + 1)] = 2; for (let i = 0; i < W; i++) raw[j * (W + 1) + 1 + i] = (gray[j * W + i] - (j ? gray[(j - 1) * W + i] : 0)) & 255; }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 0;
fs.writeFileSync(outPath, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log(JSON.stringify({ out: String(outPath), size: [W, H], plane: [PLANE_W, PLANE_L], peakAlpha: gray.reduce((m, v) => Math.max(m, v), 0) / 255, bytes: fs.statSync(outPath).size }));
