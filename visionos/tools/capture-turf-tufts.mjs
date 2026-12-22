// The game's grass tufts near the cab on the coastal meadows and planted beds the drive passes
// (Marina Green, the Great Meadow, Upper Fort Mason, Pier 39's west park beds), as the game's own
// blade field places them, for the app.
//
// The game grows its tufts from each site's turf raster (waterfront/landscape/turf.mjs turfRaster: the
// mapped meadow outlines, its NAIP photograph read through a canvas, the roads that clear grass) in 8 m
// chunks (chunkTufts), and its blade field (blades.js createBladeField) keeps, each time the cab has gone
// a metre, every tuft within its 4.5 m and a rank-thinned share out to 40 m. The rasters only exist in
// the page (the photographs decoded by the browser), so this runs the game's page in Chromium with two
// additions to blades.js as the page loads it (BLADE_EDITS, BLADE_EXPORTS: the field's rasters and
// ground handed out, nothing else changes), and there:
//
//   tufts      every tuft of the game's chunks that its field ever keeps with the cab on the drive's
//              ways (the course to its line and the park ride, the cab anywhere across the street):
//              rank below keepAt(distance to the street - REBUILD_M) within the radius and REBUILD_M,
//              in the game's chunk order (rank), x, y, z and rank as the game's own floats
//   reference  the game's own blade field (a second one, made with the page's createBladeField and
//              given the game's rasters) stood at points along the ways: how many tufts it keeps and
//              which (the digest of their ranks in its order), where the app's selection is held
//
// Off the streets (the cab driven onto a lawn) the app has fewer tufts than the game: only those the
// streets ever see. Written to visionos/FogCityVision/Resources/Turf (turf.json and turf-tufts.bin);
// `--check` holds them to the game's files without a browser.
//
//   node visionos/tools/capture-turf-tufts.mjs           capture and write (about 2 minutes)
//   node visionos/tools/capture-turf-tufts.mjs --check   exit 1 if the game's turf or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { LOOK_LEVEL } from './capture-landforms.mjs';
import { DRIVE_WEATHER, createDriveCore } from '../core/drive-core.mjs';

const root = new URL('../../', import.meta.url);
const TOOL = 'visionos/tools/capture-turf-tufts.mjs';
export const TURF_DIR = new URL('visionos/FogCityVision/Resources/Turf/', root);
export const TURF_FILE = new URL('turf.json', TURF_DIR);
export const TUFTS_FILE = 'turf-tufts.bin';
export const TURF_FORMAT = 'fog-city-vision-turf';
export const TURF_FORMAT_VERSION = 1;
export const BLADES_FILE = 'waterfront/landscape/blades.js';
/**
 * The capture's edits to blades.js as the page loads it, each [game's text, capture's text]: each must be
 * in the file once (visionos/tests/drift-guard.spec-node.mjs holds blades.js to them). The field hands out
 * its rasters (the game's turf rasters as ground.js adds them), its ground, its settings and uniforms.
 */
export const BLADE_EDITS = Object.freeze({
  field: ['const rasters = [];', 'const rasters = []; (globalThis.__fcBladeFields ??= []).push({ rasters, ground, spec, uniforms });'],
});
/** Appended to blades.js as the page loads it: the module's own pieces, handed out unchanged. */
export const BLADE_EXPORTS = 'globalThis.__fcBlades = { createBladeField, BLADE_QUALITY, tuftGeometry, REBUILD_M, KEEP_M, CHUNK_M, TUFT_STRIDE, chunkTufts, keepAt };';
/** Floats per tuft in the game's chunks (turf.mjs TUFT_STRIDE): x, y, z, yaw, height, width, rank, lean, r, g, b. */
export const TUFT_STRIDE = 11;
/** Bytes per tuft in turf-tufts.bin (see encodeTufts). */
export const TUFT_BYTES = 28;
/** The quantities the file keeps in whole steps: yaw in 1/65536 of a turn, height 0.01 mm, width 0.001 mm, lean 2e-5. */
export const TUFT_UNITS = Object.freeze({ yaw: (2 * Math.PI) / 65536, height: 1e-5, width: 1e-6, lean: 2e-5 });
const GPU_NAME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)';
/** Where the page stands: within 1000 m of every coastal site near the ways (ground.js loads them then); the beds load anywhere. */
const REVIEW = '-4000,40,-1100,-4100,0,-1150,56';
/** The reference: a point every this many metres along each way where turf is near, across the street in turn. */
export const REFERENCE_STEP = 9;
/** The eye over the ground at the reference points (the field hides itself only past radius + 8 m up). */
const REFERENCE_EYE = 1.2;
/** The game's files the tufts come from. */
const SOURCES = Object.freeze([
  BLADES_FILE, 'waterfront/landscape/turf.mjs', 'waterfront/landscape/ground.js', 'waterfront/landscape/turf.json',
  'waterfront/landscape/fort-mason/turf.json', 'waterfront/landscape/surfaces.json', 'waterfront/landscape/fort-mason/upper-surfaces.json',
  'waterfront/landscape/fort-mason/surfaces.json', 'waterfront/landscape/washington-campus.json',
  'waterfront/landscape/west.webp', 'waterfront/landscape/marina.webp', 'waterfront/landscape/fort-mason/upper.webp',
  'waterfront/landscape/fort-mason/great-meadow.webp', 'waterfront/landscape/washington-campus.webp',
  'waterfront/marina-trail/alignment.mjs', 'waterfront/curbs.mjs', 'waterfront/pier39/site.js', 'waterfront/pier39/beds.json',
  'waterfront/pier39/beds.mjs', 'waterfront/pier39/grounds.json', 'waterfront/pier39/west-park.webp',
  'waterfront/south-waterfront/sites.mjs', 'waterfront/south-waterfront/plan.mjs', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readSlice = () => JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));

/** Hashes of everything the tufts depend on: the game's sources, the drive's ways, this tool. */
export function turfInputs() {
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  const slice = readSlice();
  out.ways = sha(JSON.stringify({ itinerary: slice.itinerary, park: slice.drive.parkRide ?? null, drive: slice.drive }));
  out.weather = DRIVE_WEATHER;
  out.look = LOOK_LEVEL;
  return out;
}

/**
 * The streets the cab drives on the drive's ways, as segments [ax, az, bx, bz, half]: each way's line every
 * 2 m from its start to its end (the course to its line: past it the cab is put back), with half its
 * street's width. A tuft's distance to the streets is its distance to the nearest segment less its half width.
 */
export function wayStreets(ways) {
  const out = [];
  for (const way of ways) {
    let prev = null;
    for (let k = 0; ; k++) {
      const s = Math.min(way.to, way.from + 2 * k), p = way.route.at(s, 0), half = way.route.street(s).width / 2;
      if (prev) out.push([prev.x, prev.z, p.x, p.z, Math.min(half, prev.half)]);
      prev = { x: p.x, z: p.z, half };
      if (s >= way.to) break;
    }
  }
  return out;
}

/** A lookup of the distance from (x, z) to the streets (0 on them), within `reach` of them (Infinity past it). */
export function streetDistance(segments, reach, cell = 32) {
  const grid = new Map();
  for (const s of segments) {
    const r = s[4] + reach;
    for (let cx = Math.floor((Math.min(s[0], s[2]) - r) / cell); cx <= Math.floor((Math.max(s[0], s[2]) + r) / cell); cx++)
      for (let cz = Math.floor((Math.min(s[1], s[3]) - r) / cell); cz <= Math.floor((Math.max(s[1], s[3]) + r) / cell); cz++) {
        const k = cx + ',' + cz;
        const bin = grid.get(k);
        if (bin) bin.push(s); else grid.set(k, [s]);
      }
  }
  return (x, z) => {
    let d = Infinity;
    for (const s of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []) {
      const dx = s[2] - s[0], dz = s[3] - s[1], l = dx * dx + dz * dz;
      const t = l > 0 ? Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / l)) : 0;
      d = Math.min(d, Math.hypot(x - s[0] - t * dx, z - s[1] - t * dz) - s[4]);
    }
    return Math.max(0, d);
  };
}

// ---- the file ----------------------------------------------------------------------------------

/** sRGB bytes by the game's linear floats (turf.mjs `linear(byte / 255)`, as a Float32Array keeps it). */
function colourBytes() {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const map = new Map();
  for (let b = 0; b < 256; b++) map.set(Math.fround(lin(b / 255)), b);
  return map;
}

/**
 * The tufts' file: 'FCTF', the format version, the raster count; per raster its id, bounds and chunks;
 * per chunk cx, cz, the game's whole count and the kept tufts, each TUFT_BYTES: x, y, z, rank (float32, the
 * game's own), yaw, height, width (uint16 in TUFT_UNITS), lean (int16), r, g, b (the photograph's sRGB
 * bytes the game's linear colour came from) and a spare byte (the scene puts the tuft's leaf colour there).
 */
export function encodeTufts(rasters) {
  const bytes = colourBytes(), parts = [];
  const head = Buffer.alloc(12); head.write('FCTF', 0, 'latin1'); head.writeUInt32LE(TURF_FORMAT_VERSION, 4); head.writeUInt32LE(rasters.length, 8); parts.push(head);
  const step = (v, unit, max, what) => { const q = Math.round(v / unit); if (q < 0 || q > max) throw new RangeError(`a tuft's ${what} ${v} is past what the file holds`); return q; };
  for (const r of rasters) {
    const id = Buffer.from(r.id, 'utf8'), h = Buffer.alloc(4 + 32 + 4);
    h.writeUInt32LE(id.length, 0);
    r.bounds.forEach((v, k) => h.writeDoubleLE(v, 4 + 8 * k));
    h.writeUInt32LE(r.chunks.length, 36);
    parts.push(h.subarray(0, 4), id, h.subarray(4));
    for (const c of r.chunks) {
      const n = c.kept.length / TUFT_STRIDE, b = Buffer.alloc(16 + n * TUFT_BYTES);
      b.writeInt32LE(c.cx, 0); b.writeInt32LE(c.cz, 4); b.writeUInt32LE(c.total, 8); b.writeUInt32LE(n, 12);
      for (let i = 0; i < n; i++) {
        const t = c.kept.subarray(i * TUFT_STRIDE, (i + 1) * TUFT_STRIDE), o = 16 + i * TUFT_BYTES;
        b.writeFloatLE(t[0], o); b.writeFloatLE(t[1], o + 4); b.writeFloatLE(t[2], o + 8); b.writeFloatLE(t[6], o + 12);
        b.writeUInt16LE(Math.round(t[3] / TUFT_UNITS.yaw) & 0xffff, o + 16);
        b.writeUInt16LE(step(t[4], TUFT_UNITS.height, 0xffff, 'height'), o + 18);
        b.writeUInt16LE(step(t[5], TUFT_UNITS.width, 0xffff, 'width'), o + 20);
        b.writeInt16LE(step(t[7] + 32767 * TUFT_UNITS.lean, TUFT_UNITS.lean, 65534, 'lean') - 32767, o + 22);
        for (let k = 0; k < 3; k++) {
          const v = bytes.get(t[8 + k]);
          if (v === undefined) throw new RangeError(`a tuft's colour ${t[8 + k]} is not one of the photograph's bytes`);
          b[o + 24 + k] = v;
        }
      }
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
}

/**
 * The tufts' file read back: [{ id, bounds, chunks: [{ cx, cz, total, tufts: Float32Array (TUFT_STRIDE a
 * tuft, the game's order and fields), leaf: Uint8Array (the spare byte of each) }] }].
 */
export function decodeTufts(buf) {
  if (buf.toString('latin1', 0, 4) !== 'FCTF') throw new Error('not a tufts file');
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const linear = new Float32Array(256).map((_, b) => lin(b / 255));
  let o = 8;
  const count = buf.readUInt32LE(o); o += 4;
  const out = [];
  for (let k = 0; k < count; k++) {
    const len = buf.readUInt32LE(o); o += 4;
    const id = buf.toString('utf8', o, o + len); o += len;
    const bounds = [0, 1, 2, 3].map((j) => buf.readDoubleLE(o + 8 * j)); o += 32;
    const chunks = buf.readUInt32LE(o); o += 4;
    const list = [];
    for (let c = 0; c < chunks; c++) {
      const cx = buf.readInt32LE(o), cz = buf.readInt32LE(o + 4), total = buf.readUInt32LE(o + 8), n = buf.readUInt32LE(o + 12); o += 16;
      const tufts = new Float32Array(n * TUFT_STRIDE), leaf = new Uint8Array(n);
      for (let i = 0; i < n; i++, o += TUFT_BYTES) {
        const t = i * TUFT_STRIDE;
        tufts[t] = buf.readFloatLE(o); tufts[t + 1] = buf.readFloatLE(o + 4); tufts[t + 2] = buf.readFloatLE(o + 8); tufts[t + 6] = buf.readFloatLE(o + 12);
        tufts[t + 3] = buf.readUInt16LE(o + 16) * TUFT_UNITS.yaw;
        tufts[t + 4] = buf.readUInt16LE(o + 18) * TUFT_UNITS.height;
        tufts[t + 5] = buf.readUInt16LE(o + 20) * TUFT_UNITS.width;
        tufts[t + 7] = buf.readInt16LE(o + 22) * TUFT_UNITS.lean;
        tufts[t + 8] = linear[buf[o + 24]]; tufts[t + 9] = linear[buf[o + 25]]; tufts[t + 10] = linear[buf[o + 26]];
        leaf[i] = buf[o + 27];
      }
      list.push({ cx, cz, total, tufts, leaf });
    }
    out.push({ id, bounds, chunks: list });
  }
  return out;
}

/** The record and the tufts read back; null when nothing was captured. */
export function readTurf() {
  if (!existsSync(TURF_FILE)) return null;
  const record = JSON.parse(readFileSync(TURF_FILE, 'utf8'));
  const raw = readFileSync(new URL(record.tufts.file, TURF_DIR));
  if (sha(raw) !== record.tufts.sha256) throw new Error(`turf: ${record.tufts.file} is not the one its record names`);
  return { record, raw: inflateSync(raw), rasters: decodeTufts(inflateSync(raw)) };
}

/** Why the capture is stale (empty when it is not). */
export function turfStale() {
  const got = existsSync(TURF_FILE) ? JSON.parse(readFileSync(TURF_FILE, 'utf8')) : null;
  if (!got) return ['no turf.json'];
  if (got.format !== TURF_FORMAT || got.formatVersion !== TURF_FORMAT_VERSION) return ['the record\'s format'];
  const now = turfInputs();
  const keys = new Set([...Object.keys(now), ...Object.keys(got.inputs ?? {})]);
  return [...keys].filter((k) => now[k] !== got.inputs?.[k]);
}

// ---- in the page ------------------------------------------------------------------------------

function pageHooks(gpuName) {
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const get = C.prototype.getParameter;
    C.prototype.getParameter = function (p) { if (p === 0x9246) return gpuName; return get.call(this, p); };
  }
}

/** Installed into the game's page: everything the capture does there. */
function pageInstall() {
  const B = {};
  window.__turfCapture = B;
  const field = () => window.__fcBladeFields?.[0];
  B.rasters = () => (field()?.rasters ?? []).map((r) => r.site.id);
  const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const distanceTo = (segments, reach, cell = 32) => {
    const grid = new Map();
    for (const s of segments) {
      const r = s[4] + reach;
      for (let cx = Math.floor((Math.min(s[0], s[2]) - r) / cell); cx <= Math.floor((Math.max(s[0], s[2]) + r) / cell); cx++)
        for (let cz = Math.floor((Math.min(s[1], s[3]) - r) / cell); cz <= Math.floor((Math.max(s[1], s[3]) + r) / cell); cz++) {
          const k = cx + ',' + cz, bin = grid.get(k);
          if (bin) bin.push(s); else grid.set(k, [s]);
        }
    }
    return (x, z) => {
      let d = Infinity;
      for (const s of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []) {
        const dx = s[2] - s[0], dz = s[3] - s[1], l = dx * dx + dz * dz;
        const t = l > 0 ? Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / l)) : 0;
        d = Math.min(d, Math.hypot(x - s[0] - t * dx, z - s[1] - t * dz) - s[4]);
      }
      return Math.max(0, d);
    };
  };
  // Every tuft of the game's chunks its field ever keeps with the cab on the streets (see the file's head).
  B.collect = ({ segments }) => {
    const F = field(), M = window.__fcBlades, spec = F.spec, R = spec.radius + M.REBUILD_M, C = M.CHUNK_M, S = M.TUFT_STRIDE;
    const toStreet = distanceTo(segments, R + C);
    const rasters = [];
    let made = 0;
    for (const raster of F.rasters) {
      const [x0, z0, x1, z1] = raster.bounds, chunks = [];
      for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++)
        for (let cz = Math.floor(z0 / C); cz <= Math.floor(z1 / C); cz++) {
          if (toStreet((cx + 0.5) * C, (cz + 0.5) * C) > R + C * Math.SQRT1_2) continue;
          const data = M.chunkTufts(raster, cx, cz, raster.ground ?? F.ground);
          made++;
          const kept = [];
          for (let o = 0; o < data.length; o += S) {
            const d = toStreet(data[o], data[o + 2]);
            if (d <= R && data[o + 6] < M.keepAt(Math.max(0, d - M.REBUILD_M), spec.near, spec.power)) for (let k = 0; k < S; k++) kept.push(data[o + k]);
          }
          if (kept.length) chunks.push({ cx, cz, total: data.length / S, kept: toB64(new Uint8Array(Float32Array.from(kept).buffer)) });
        }
      rasters.push({ id: raster.site.id, bounds: [...raster.bounds], bed: raster.ground !== undefined, chunks });
    }
    const g = M.tuftGeometry();
    const attr = (name) => Array.from(g.getAttribute(name).array);
    return {
      rasters, made, wet: F.uniforms.grassWet.value, spec: { ...spec }, quality: Object.keys(M.BLADE_QUALITY).find((k) => M.BLADE_QUALITY[k] === F.spec) ?? null,
      rebuildM: M.REBUILD_M, keepM: M.KEEP_M, chunkM: C, stride: S,
      geometry: { position: attr('position'), blade: attr('blade'), lean: attr('bladeLean'), index: Array.from(g.getIndex().array) },
    };
  };
  // The game's own blade field (a second one, given the game's rasters) stood at each point in turn: what it keeps.
  B.reference = async ({ points, eye }) => {
    const F = field(), M = window.__fcBlades;
    const own = M.createBladeField({ add() {} }, { ground: F.ground, quality: Object.keys(M.BLADE_QUALITY).find((k) => M.BLADE_QUALITY[k] === F.spec) });
    for (const r of F.rasters) own.addSite(r);
    const tuftA = own.mesh.geometry.getAttribute('tuftA'), storage = tuftA.data.array, S = M.TUFT_STRIDE;
    const out = [];
    for (const p of points) {
      const eyeY = F.ground(p.x, p.z) + eye;
      let generated = -1;
      for (let k = 0; k < 100000; k++) {
        own.update({ x: p.x, z: p.z, heading: p.heading }, 0, eyeY);
        const g = own.info().generated;
        if (g === generated) break;
        generated = g;
      }
      const n = own.mesh.geometry.instanceCount, ranks = new Float32Array(n);
      let sumX = 0, sumZ = 0;
      for (let i = 0; i < n; i++) { ranks[i] = storage[i * S + 6]; sumX += storage[i * S]; sumZ += storage[i * S + 2]; }
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', ranks.buffer)), (b) => b.toString(16).padStart(2, '0')).join('');
      out.push({ ...p, tufts: n, digest, sumX, sumZ, first: n ? Array.from(storage.subarray(0, S)) : [] });
    }
    return { points: out, info: own.info() };
  };
}

/**
 * The reference points: every REFERENCE_STEP m along each way, in turn on its line and either side of
 * it (2 m short of its kerbs), where some raster is within the field's reach; each with its heading.
 */
export function referencePoints(ways, rasters, reach) {
  const out = [];
  let k = 0;
  for (const way of ways) {
    for (let s = way.from; s <= way.to; s += REFERENCE_STEP) {
      const half = way.route.street(s).width / 2, side = [-1, 0, 1][k++ % 3] * Math.max(0, half - 2);
      const p = way.route.at(s, side);
      const near = rasters.some((r) => Math.hypot(Math.max(r.bounds[0] - p.x, 0, p.x - r.bounds[2]), Math.max(r.bounds[1] - p.z, 0, p.z - r.bounds[3])) <= reach);
      if (near) out.push({ way: way.id, s, lateral: +side.toFixed(3), x: p.x, z: p.z, heading: p.heading });
    }
  }
  return out;
}

export async function captureTurf({ port = 5201, log = console.log } = {}) {
  const slice = readSlice(), drive = createDriveCore(slice), segments = wayStreets(drive.ways);
  const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: fileURLToPath(root), stdio: 'ignore' });
  try {
    for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/waterfront/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      page.setDefaultTimeout(900000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
      await page.addInitScript(pageHooks, GPU_NAME);
      // (blades.js as the page loads it: the capture's edits, each found once, and the module's pieces handed out)
      const patched = [];
      await page.route(/\/waterfront\/landscape\/blades\.js(\?.*)?$/, async (route) => {
        const response = await route.fetch();
        let text = await response.text();
        for (const [name, [from, to]] of Object.entries(BLADE_EDITS)) {
          const n = text.split(from).length - 1;
          if (n !== 1) throw new Error(`turf capture: "${name}" is in blades.js ${n} times, not once`);
          text = text.replace(from, () => to);
        }
        patched.push(route.request().url());
        await route.fulfill({ response, body: `${text}\n${BLADE_EXPORTS}\n`, headers: { ...response.headers(), 'content-type': 'text/javascript' } });
      });
      await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=${DRIVE_WEATHER}&view=ferry&quality=${LOOK_LEVEL}&reviewCamera=${REVIEW}&texGate=0`, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 1000 });
      log(`the game's menu at ${at()} (blades.js patched: ${patched.length})`);
      if (!patched.length) throw new Error('turf capture: the page never loaded blades.js');
      await page.addScriptTag({ content: `(${pageInstall})();` });
      // (every site within 1000 m of the page's eye, and the planted beds: wait until the list stops growing)
      let ids = [], since = Date.now();
      for (;;) {
        const now = await page.evaluate(() => window.__turfCapture.rasters());
        if (now.length !== ids.length) { ids = now; since = Date.now(); }
        if (ids.includes('marina') && ids.includes('great-meadow') && ids.some((id) => id.startsWith('west-park-')) && Date.now() - since > 20000) break;
        if (Date.now() - t0 > 600000) throw new Error(`turf capture: the rasters never all came (${ids.join(', ')})`);
        await new Promise((r) => setTimeout(r, 2000));
      }
      log(`rasters ${ids.join(', ')} at ${at()}`);
      const got = await page.evaluate((args) => window.__turfCapture.collect(args), { segments });
      if (got.quality !== LOOK_LEVEL) throw new Error(`turf capture: the page's blade field is "${got.quality}", not "${LOOK_LEVEL}"`);
      const rasters = got.rasters.map((r) => ({
        ...r,
        chunks: r.chunks.map((c) => { const b = Buffer.from(c.kept, 'base64'); return { cx: c.cx, cz: c.cz, total: c.total, kept: new Float32Array(b.buffer, b.byteOffset, b.length / 4) }; }),
      }));
      const tufts = rasters.reduce((n, r) => n + r.chunks.reduce((m, c) => m + c.kept.length / TUFT_STRIDE, 0), 0);
      log(`${tufts} tufts the streets ever see, in ${rasters.reduce((n, r) => n + r.chunks.length, 0)} chunks (${got.made} made) at ${at()}`);
      const points = referencePoints(drive.ways, rasters, got.spec.radius + got.rebuildM + got.chunkM);
      const toStreet = streetDistance(segments, 1);
      for (const p of points) if (toStreet(p.x, p.z) > 0) throw new Error(`turf capture: the reference point at ${p.way} ${p.s} is off its street`);
      const reference = await page.evaluate((args) => window.__turfCapture.reference(args), { points, eye: REFERENCE_EYE });
      log(`the game's own field at ${points.length} points along the ways (at most ${Math.max(...reference.points.map((p) => p.tufts))} tufts) at ${at()}`);
      mkdirSync(TURF_DIR, { recursive: true });
      const raw = encodeTufts(rasters), packed = deflateSync(raw, { level: 9 });
      writeFileSync(new URL(TUFTS_FILE, TURF_DIR), packed);
      const record = {
        format: TURF_FORMAT, formatVersion: TURF_FORMAT_VERSION,
        source: "the running web game's grass tufts (waterfront/landscape/turf.mjs chunkTufts on the rasters ground.js makes, kept by blades.js createBladeField's rule), captured by visionos/tools/capture-turf-tufts.mjs",
        weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, review: REVIEW, wet: got.wet,
        spec: got.spec, rebuildM: got.rebuildM, keepM: got.keepM, chunkM: got.chunkM, stride: got.stride, units: TUFT_UNITS,
        geometry: got.geometry,
        rasters: rasters.map((r) => ({ id: r.id, bounds: r.bounds, bed: r.bed, chunks: r.chunks.length, tufts: r.chunks.reduce((m, c) => m + c.kept.length / TUFT_STRIDE, 0) })),
        tufts: { file: TUFTS_FILE, sha256: sha(packed), count: tufts, bytes: raw.length },
        reference: { eye: REFERENCE_EYE, step: REFERENCE_STEP, info: reference.info, points: reference.points },
        errors: errors.slice(0, 10), inputs: turfInputs(),
      };
      writeFileSync(TURF_FILE, JSON.stringify(record, null, 1) + '\n');
      log(`turf: ${tufts} tufts (${(packed.length / 1e6).toFixed(2)} MB) at ${at()}${errors.length ? `; ${errors.length} page errors (first: ${errors[0]})` : ''}`);
      return record;
    } finally { await browser.close(); }
  } finally { vite.kill(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const stale = turfStale();
    if (stale.length) {
      console.error(`the turf capture is stale (${stale.join(', ')}): run node ${TOOL}`);
      process.exit(1);
    }
    console.log('turf capture up to date');
  } else {
    await captureTurf();
  }
}
