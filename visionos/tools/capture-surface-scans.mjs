// The web game's scanned road surface, as its shader lays it on the road. The game's city tiles
// (waterfront/city.js loadSurfaceTextures, src/render/surface-textures.ts) put a 1K asphalt scan
// (albedo, normal and occlusion-roughness-metal pictures, public/textures/surfaces/) on every road,
// freeway and junction patch, in world metres (`vFcWorld.xz / fcSurfaceRepeatM`, 3 m a repeat), on
// top of the road's own colour: the albedo divided by the scan's measured mean, held to 0.25..2 and
// mixed in at 0.85, the normal's slope at the scan's strength, the roughness from the scan held to
// 0.54..0.98, a little metal, and the scan's occlusion at 0.4 on the light the sky gives. The
// RealityKit material has no shader to do that per pixel, so the pictures are made here as the
// shader would read them on a road it lays the scan on in full (the weight 1 of every road colour
// in this slice but one, export-scene.mjs), and the road's own colour stays the material's tint:
//
//   colour: the shader's factor `mix(1, clamp(albedo / mean, .25, 2), .85)`, halved (it reaches
//           1.85; the material's tint is the road colour doubled), sRGB-encoded as RealityKit reads
//           a colour picture
//   normal: the scan's normal with its slope scaled and its height held at least 0.2, as NORMAL
//           does; the game's frame is (world +x, world +z, up) for (red, green, blue), the app's road
//           uvs are (x, -z) / 3 m so the tangent frame is (+x, -z, up): green is turned over
//   orm:    occlusion `mix(1, r, .4)`, roughness `clamp(g, .54, .98)`, metal `min(b, .05)`, raw
//
// Each picture's rows run as the game uploads the scan (`createImageBitmap(..., { imageOrientation:
// "flipY" })` with `flipY = false`: row 0 is v = 0, z = 0 metres), which is how the app's uvs, with
// their origin at the bottom left and v = -z / 3, read a PNG's rows from the top. The scans are
// decoded in Chromium as the game decodes them; the pictures are committed in
// visionos/FogCityVision/Resources/SurfaceScans with a record (surface-scans.json) of what made
// them, and `--check` holds them to it without a browser.
//
//   node visionos/tools/capture-surface-scans.mjs           decode and write the pictures and the record
//   node visionos/tools/capture-surface-scans.mjs --check   exit 1 if the game's scans or its shader changed since, or a picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const SCANS_DIR = new URL('visionos/FogCityVision/Resources/SurfaceScans/', root);
export const SCANS_FILE = new URL('surface-scans.json', SCANS_DIR);
export const SCANS_FORMAT = 'fog-city-vision-surface-scans';
export const SCANS_FORMAT_VERSION = 1;
export const SURFACE_SOURCE = 'src/render/surface-textures.ts';
const TOOL = 'visionos/tools/capture-surface-scans.mjs';
/** The scans the app lays as the game does: the road's asphalt. */
export const SCANS_CARRIED = Object.freeze(['asphalt']);
/** The colour picture holds the shader's factor over this (it reaches 1.85); the tint takes it back. */
export const COLOUR_SCALE = 2;
/** The game's scan files (surface-textures.ts: `${SURFACE_TEXTURE_ROOT}${kind}_${channel}.webp`). */
export const scanFile = (kind, channel) => `public/textures/surfaces/${kind}_${channel}.webp`;
const CHANNELS = ['albedo', 'normal', 'orm'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** The game's own numbers for each scan, read from its SCANS table: { kind: { sizeM, mean, strength } }. */
export function surfaceScanSpecs() {
  const text = readText(SURFACE_SOURCE);
  const out = {};
  for (const m of text.matchAll(/^\s*(\w+): \{ sizeM: ([\d.]+), mean: \[([\d., ]+)\], strength: ([\d.]+) \},$/gm))
    out[m[1]] = { sizeM: Number(m[2]), mean: m[3].split(',').map(Number), strength: Number(m[4]) };
  for (const kind of SCANS_CARRIED) if (!out[kind] || out[kind].mean.length !== 3) throw new Error(`${SURFACE_SOURCE}: no SCANS entry for ${kind}`);
  return out;
}

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * How much of the asphalt scan the game lays on a road of this linear colour, on a level road above
 * the water line (surface-textures.ts colour("asphalt"): `smoothstep(.65, .95, up) * smoothstep(-.2,
 * .45, y) * (1 - smoothstep(.12, .2, max)) * (1 - smoothstep(.23, .42, chroma))`).
 */
export function asphaltWeight(rgb) {
  const max = Math.max(rgb[0], rgb[1], rgb[2]), min = Math.min(rgb[0], rgb[1], rgb[2]);
  const chroma = (max - min) / Math.max(max, 0.001);
  return (1 - smoothstep(0.12, 0.2, max)) * (1 - smoothstep(0.23, 0.42, chroma));
}

/** What the pictures are made from: the game's scans and shader, and this tool. */
export function scanInputs() {
  return {
    [SURFACE_SOURCE]: sha(readText(SURFACE_SOURCE)),
    ...Object.fromEntries(SCANS_CARRIED.flatMap((kind) => CHANNELS.map((ch) => [scanFile(kind, ch), sha(readFileSync(new URL(scanFile(kind, ch), root)))]))),
    [TOOL]: sha(readText(TOOL)),
  };
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

/**
 * The three pictures from the decoded scan (RGBA rows as the game uploads them), as the shader reads
 * them where it lays the scan in full: { colour (RGB, sRGB), normal (RGB), orm (RGB), stats }.
 */
export function scanPictures({ albedo, normal, orm, width, height }, spec) {
  const n = width * height;
  const colour = new Uint8Array(n * 3), nrm = new Uint8Array(n * 3), rm = new Uint8Array(n * 3);
  let factorSum = 0, factorMax = 0, clampedLow = 0, clampedHigh = 0;
  const weight = 1;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      // (`clamp( textureGrad( fcSurfaceAlbedo, ... ).rgb / fcSurfaceMean, vec3( 0.25 ), vec3( 2.0 ) )`: the albedo is sampled
      // through an sRGB texture, so as linear light)
      const rel = toLinear(albedo[i * 4 + k] / 255) / spec.mean[k];
      if (rel < 0.25) clampedLow++; else if (rel > 2) clampedHigh++;
      // (`diffuseColor.rgb *= mix( vec3( 1.0 ), fcSurfaceRelative, fcSurfaceWeight * 0.85 )`)
      const factor = 1 + (Math.min(2, Math.max(0.25, rel)) - 1) * weight * 0.85;
      factorSum += factor; factorMax = Math.max(factorMax, factor);
      colour[i * 3 + k] = byte(toSrgb(factor / COLOUR_SCALE));
    }
    // (`fcSurfaceN = texture.xyz * 2.0 - 1.0; fcSurfaceN.xy *= fcSurfaceNormalStrength * fcSurfaceWeight * fcSurfaceFlip;
    // normal = normalize( fcSurfaceT * fcSurfaceN.x + fcSurfaceB * fcSurfaceN.y + normal * max( fcSurfaceN.z, 0.2 ) )`, the
    // asphalt's flip 1; T world +x, B world +z, the app's frame +x, -z)
    const x = (normal[i * 4] / 255 * 2 - 1) * spec.strength * weight;
    const y = (normal[i * 4 + 1] / 255 * 2 - 1) * spec.strength * weight;
    const z = Math.max(normal[i * 4 + 2] / 255 * 2 - 1, 0.2);
    const l = Math.hypot(x, y, z);
    nrm[i * 3] = byte((x / l + 1) / 2); nrm[i * 3 + 1] = byte((-y / l + 1) / 2); nrm[i * 3 + 2] = byte((z / l + 1) / 2);
    // (`fcSurfaceAo = mix( 1.0, fcSurfaceData.r, fcSurfaceWeight * 0.4 )`, `clamp( fcSurfaceData.g, 0.54, 0.98 )`,
    // `min( fcSurfaceData.b, 0.05 )`; the ORM picture is raw, not sRGB)
    const r = orm[i * 4] / 255, g = orm[i * 4 + 1] / 255, b = orm[i * 4 + 2] / 255;
    rm[i * 3] = byte(1 + (r - 1) * weight * 0.4); rm[i * 3 + 1] = byte(Math.min(0.98, Math.max(0.54, g))); rm[i * 3 + 2] = byte(Math.min(b, 0.05));
  }
  return {
    colour, normal: nrm, orm: rm,
    stats: { meanFactor: Number((factorSum / (n * 3)).toFixed(4)), maxFactor: Number(factorMax.toFixed(4)), clampedLow, clampedHigh },
  };
}

/** A PNG (8-bit RGB) with each row filtered as it compresses best (Paeth, Sub, Up or none), zlib at level 9. */
export function encodeFilteredPNG(width, height, rgb) {
  const stride = width * 3, raw = Buffer.alloc((stride + 1) * height);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    let best = null, bestType = 0, bestCost = Infinity;
    for (const type of [0, 1, 2, 4]) {
      let cost = 0;
      for (let i = 0; i < stride; i++) {
        const x = rgb[y * stride + i], a = i >= 3 ? rgb[y * stride + i - 3] : 0, b = y > 0 ? rgb[(y - 1) * stride + i] : 0, c = i >= 3 && y > 0 ? rgb[(y - 1) * stride + i - 3] : 0;
        const v = (x - (type === 0 ? 0 : type === 1 ? a : type === 2 ? b : paeth(a, b, c))) & 255;
        row[i] = v; cost += v < 128 ? v : 256 - v;
      }
      if (cost < bestCost) { bestCost = cost; bestType = type; best = Uint8Array.from(row); }
    }
    raw[y * (stride + 1)] = bestType;
    raw.set(best, y * (stride + 1) + 1);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Runs in the page (no closures: Playwright sends the source). A scan decoded as surface-textures.ts imageTexture decodes it. */
async function pageDecode({ webp }) {
  const bytes = Uint8Array.from(atob(webp), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'image/webp' });
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { width: bitmap.width, height: bitmap.height, rgba: btoa(binary) };
}

export async function captureSurfaceScans({ log = console.log } = {}) {
  const specs = surfaceScanSpecs();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    const files = new Map(), scans = {};
    for (const kind of SCANS_CARRIED) {
      const decoded = {};
      for (const ch of CHANNELS) {
        const got = await page.evaluate(pageDecode, { webp: readFileSync(new URL(scanFile(kind, ch), root)).toString('base64') });
        // (surface-textures.ts: "Surface scan must be 1024 by 1024 pixels")
        if (got.width !== 1024 || got.height !== 1024) throw new Error(`${scanFile(kind, ch)}: ${got.width} x ${got.height}, the game takes 1024 x 1024`);
        decoded[ch] = Buffer.from(got.rgba, 'base64');
        decoded.width = got.width; decoded.height = got.height;
      }
      const made = scanPictures(decoded, specs[kind]);
      scans[kind] = { ...specs[kind], weight: 1, colourScale: COLOUR_SCALE, width: decoded.width, height: decoded.height, stats: made.stats, files: {} };
      for (const ch of ['colour', 'normal', 'orm']) {
        const png = encodeFilteredPNG(decoded.width, decoded.height, made[ch]);
        const name = `${kind}-${ch}.png`;
        files.set(name, png);
        scans[kind].files[ch] = { file: name, sha256: sha(png), bytes: png.length };
      }
      log(`${kind}: factor mean ${made.stats.meanFactor}, max ${made.stats.maxFactor}; pictures ${Object.values(scans[kind].files).map((f) => `${f.file} ${(f.bytes / 1e6).toFixed(2)} MB`).join(', ')}`);
    }
    const record = {
      format: SCANS_FORMAT, formatVersion: SCANS_FORMAT_VERSION,
      inputs: scanInputs(),
      source: `${SURFACE_SOURCE} loadSurfaceTextures, as waterfront/city.js lays the scans on the city's roads`,
      scans,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readSurfaceScans() {
  if (!existsSync(SCANS_FILE)) return null;
  const record = JSON.parse(readFileSync(SCANS_FILE, 'utf8'));
  const files = new Map();
  for (const [kind, scan] of Object.entries(record.scans)) {
    for (const [ch, info] of Object.entries(scan.files)) {
      const url = new URL(info.file, SCANS_DIR);
      if (!existsSync(url)) throw new Error(`surface scans: ${info.file} is missing (run node ${TOOL})`);
      const bytes = readFileSync(url);
      if (sha(bytes) !== info.sha256) throw new Error(`surface scans: ${info.file} is not the picture its record names (run node ${TOOL})`);
      files.set(`${kind}/${ch}`, bytes);
    }
  }
  return { record, files };
}

/** Why the committed pictures are stale, or null when they are what the game's scans and shader make now. */
export function surfaceScansStale() {
  let got;
  try { got = readSurfaceScans(); } catch (e) { return e.message; }
  if (!got) return 'no pictures yet';
  if (got.record.format !== SCANS_FORMAT || got.record.formatVersion !== SCANS_FORMAT_VERSION) return 'another format';
  const now = scanInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const specs = surfaceScanSpecs();
  for (const kind of SCANS_CARRIED) {
    const s = got.record.scans[kind];
    if (!s) return `no pictures for ${kind}`;
    if (JSON.stringify([s.sizeM, s.mean, s.strength]) !== JSON.stringify([specs[kind].sizeM, specs[kind].mean, specs[kind].strength])) return `${kind}'s numbers changed`;
  }
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = surfaceScansStale();
    if (why) { console.error(`The road's surface scans are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`The road's surface scans are up to date (${SCANS_CARRIED.join(', ')})`);
  } else {
    const started = Date.now();
    const { record, files } = await captureSurfaceScans();
    if (existsSync(SCANS_DIR)) rmSync(SCANS_DIR, { recursive: true });
    mkdirSync(SCANS_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, SCANS_DIR), bytes);
    writeFileSync(SCANS_FILE, JSON.stringify(record, null, 2) + '\n');
    console.log(`wrote ${files.size} pictures and ${fileURLToPath(SCANS_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
