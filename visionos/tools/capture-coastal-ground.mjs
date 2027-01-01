// The game's photographed open ground by the Marina (Crissy Field's east end, Marina Green, the Great
// Meadow and Upper Fort Mason), as its own coastal ground material draws it, for the app.
//
// The game lays each site of waterfront/landscape/surfaces.json (and Fort Mason's) as one mesh on the
// city's 10 m ground lattice, 4.5 cm over the drawn ground, with its NAIP photograph whose alpha is the
// traced outline (waterfront/landscape/ground.js); its material's shader (coastal-shader.mjs) turns the
// photographed turf a live green, varied by slow noise and the blade scan's broad scale, gives paths,
// plazas and sand their own grain, and lets the city ground show outside the outline. RealityKit has no
// such shader: this runs the game's page in Chromium, reaches each site's mesh through three's devtools
// hook and draws it, with its own material, from straight above at its photograph's texel. The capture's
// edits to the shader text (COASTAL_EDITS) only read out the colour the shader makes before the light,
// as the game shows the turf from the cab beyond the first metres: the blade scan's fine scale is left
// out, its broad scale is kept, the blade sides seen at grazing angles are in, the thatch shaded among
// the drawn blades is not (it goes with the cab: the app shades it near the cab from the turf picture).
// A second drawing (THATCH_EDITS) reads out the shader's own `turf`, the weight of that shade.
//
//   colour   the site's ground before the light, in sRGB, a JPEG at its photograph's texel (each
//            texel the average of four drawn, weighted by their opacity)
//   alpha    the outline (the photograph's alpha), a grey PNG at the same size
//   turf     the shader's turf (the turf raster under the texel, less the shore) as it shades the
//            thatch among the drawn blades, a grey PNG at the same size (averaged as the colour is),
//            and the colour's mean under it (turfMean, linear: the overlay's colour, export-scene.mjs)
//   geometry the site's own mesh as the game built it (positions on the lattice, 4.5 cm over its drawn
//            ground), only the triangles over the course's tiles (coastal-ground.geo, deflated)
//
// Written to visionos/FogCityVision/Resources/CoastalGround with a record (coastal-ground.json);
// `--check` holds them to the game's files without a browser.
//
//   node visionos/tools/capture-coastal-ground.mjs           render and write (about 3 minutes)
//   node visionos/tools/capture-coastal-ground.mjs --check   exit 1 if the game's coastal ground or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { LOOK_LEVEL } from './capture-landforms.mjs';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';
import { wayPoints } from '../core/slices.mjs';

const root = new URL('../../', import.meta.url);
const TOOL = 'visionos/tools/capture-coastal-ground.mjs';
export const COASTAL_DIR = new URL('visionos/FogCityVision/Resources/CoastalGround/', root);
export const COASTAL_FILE = new URL('coastal-ground.json', COASTAL_DIR);
export const COASTAL_GEOMETRY = 'coastal-ground.geo';
export const COASTAL_FORMAT = 'fog-city-vision-coastal-ground';
export const COASTAL_FORMAT_VERSION = 2;
/** The game's site lists, in ground.js's order (`[...coastal, ...upperFort, ...fortMason, campus]`). */
export const SITE_FILES = Object.freeze([
  'waterfront/landscape/surfaces.json', 'waterfront/landscape/fort-mason/upper-surfaces.json',
  'waterfront/landscape/fort-mason/surfaces.json', 'waterfront/landscape/washington-campus.json',
]);
/** The tile squares of the slice (render tiles are 500 m). */
export const TILE_M = 500;
/** How far over its drawn ground the game lays a site (ground.js groundPatch `height(x, z) + 0.045`). */
export const SITE_LIFT = 0.045;
const SUPERSAMPLE = 2;
const JPEG_QUALITY = 0.92;
const GPU_NAME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)';
/** Where the page stands: within 1000 m of every site near the course, so the game loads them all. */
const REVIEW = '-4000,40,-1100,-4100,0,-1150,56';
/**
 * The capture's edits to the coastal ground shader, each [game's text, capture's text]: each must be in
 * the shader once (visionos/tests/drift-guard.spec-node.mjs holds coastal-shader.mjs to them).
 */
export const COASTAL_EDITS = Object.freeze({
  globals: ['uniform float grassWet;',
    'uniform float grassWet;\nvec3 coastBakeEncode( vec3 c ) { c = clamp( c, 0.0, 1.0 ); return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) ); }'],
  fine: ['float fine = 1.0 - smoothstep( 0.012, 0.06, footprint );', 'float fine = 0.0;'],
  broad: ['float broad = 1.0 - smoothstep( 0.1, 0.55, footprint );', 'float broad = 1.0;'],
  graze: ['float graze = smoothstep( 0.55, 0.97, 1.0 - abs( toEye.y ) );', 'float graze = 1.0;'],
  among: ['float amongBlades = 1.0 - smoothstep( grassKeep.z * 0.35, grassKeep.z, distance( coastXZ, grassFocus.xy ) );', 'float amongBlades = 0.0;'],
  out: ['diffuseColor.rgb *= 1.0 - grassWet * ( 0.16 * turf + 0.22 * bare );',
    'diffuseColor.rgb *= 1.0 - grassWet * ( 0.16 * turf + 0.22 * bare );\n  gl_FragColor = vec4( coastBakeEncode( diffuseColor.rgb ), diffuseColor.a ); return;'],
});
/**
 * The second drawing's edits: the colour's, with the shader's own `turf` (its turf raster less the
 * shore, the weight of the thatch shaded among the drawn blades, `amongBlades`) written raw in place
 * of the colour.
 */
export const THATCH_EDITS = Object.freeze({
  ...COASTAL_EDITS,
  out: [COASTAL_EDITS.out[0], COASTAL_EDITS.out[0] + '\n  gl_FragColor = vec4( vec3( turf ), diffuseColor.a ); return;'],
});
/** The game's files the sites' look, place and shape come from. */
const SOURCES = Object.freeze([
  'waterfront/landscape/ground.js', 'waterfront/landscape/coastal-shader.mjs', 'waterfront/landscape/sand-detail.js',
  'waterfront/landscape/coast-sand.webp', 'waterfront/landscape/turf.mjs', 'waterfront/landscape/turf.json',
  'waterfront/landscape/fort-mason/turf.json', 'waterfront/landscape/turf-detail.webp', 'waterfront/landscape/blades.js',
  'waterfront/landscape/west.webp', 'waterfront/landscape/marina.webp', 'waterfront/landscape/fort-mason/upper.webp',
  'waterfront/landscape/fort-mason/great-meadow.webp', 'waterfront/marina-trail/alignment.mjs', 'waterfront/curbs.mjs',
  'src/render/grass-noise.ts', 'src/render/materials.ts', ...SITE_FILES, TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readSlice = () => JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));

/** The slice's tile squares, [x0, z0, x1, z1] each. */
export function sliceSquares(slice) {
  return slice.render.tiles.map((t) => { const [i, j] = t.match(/^t(-?\d+)_(-?\d+)$/).slice(1).map(Number); return [i * TILE_M, j * TILE_M, (i + 1) * TILE_M, (j + 1) * TILE_M]; });
}

/** How near the car comes before the game makes a site (ground.js update: `if (distance > 1000 || ...) continue;`). */
export const SITE_LOAD_M = 1000;

/**
 * The game's sites that reach the course's tiles and that the game makes from the drive (within
 * SITE_LOAD_M of its streets), with the part of their bounds over those tiles (the picture's bounds).
 */
export function coastalSites(slice) {
  const squares = sliceSquares(slice), points = wayPoints(slice);
  const out = [];
  for (const file of SITE_FILES) {
    const doc = JSON.parse(readFileSync(new URL(file, root), 'utf8'));
    for (const spec of [].concat(doc)) {
      const [x0, z0, x1, z1] = spec.bounds;
      const over = squares.filter((s) => s[0] < x1 && s[2] > x0 && s[1] < z1 && s[3] > z0);
      if (!over.length) continue;
      if (!points.some(([x, z]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) <= SITE_LOAD_M)) continue;
      // (the picture: the site's bounds cut to the tiles it is over, on whole texels of its photograph)
      const lo = [Math.max(x0, Math.min(...over.map((s) => s[0]))), Math.max(z0, Math.min(...over.map((s) => s[1])))];
      const hi = [Math.min(x1, Math.max(...over.map((s) => s[2]))), Math.min(z1, Math.max(...over.map((s) => s[3])))];
      out.push({ id: spec.id, file, bounds: spec.bounds, lo, hi });
    }
  }
  return out;
}

/** Hashes of everything the pictures depend on: the game's sources, the slice's tiles, this tool. */
export function coastalInputs() {
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  const slice = readSlice();
  out.tiles = sha(JSON.stringify(slice.render.tiles));
  // (the ground the sites lie on, as the slice's tiles hold it: the game's street levels move it without a change to any
  // file above, main 00232d1e's road-level.json by up to 10 cm under the west lawn and the Marina's)
  out.ground = sha(JSON.stringify(slice.tiles.map((t) => [t.tileId, t.ground?.heights ?? null])));
  out.weather = DRIVE_WEATHER;
  return out;
}

function encodeGeometry(sites) {
  const parts = [];
  const head = Buffer.alloc(4); head.writeUInt32LE(sites.length); parts.push(head);
  for (const s of sites) {
    const id = Buffer.from(s.id, 'utf8'), h = Buffer.alloc(12);
    h.writeUInt32LE(id.length, 0); h.writeUInt32LE(s.positions.length / 3, 4); h.writeUInt32LE(s.indices.length / 3, 8);
    parts.push(h, id, Buffer.from(Float32Array.from(s.positions).buffer), Buffer.from(Uint32Array.from(s.indices).buffer));
  }
  return Buffer.concat(parts);
}

export function decodeGeometry(buf) {
  let o = 0;
  const u32 = () => { const v = buf.readUInt32LE(o); o += 4; return v; };
  const n = u32(), out = [];
  for (let k = 0; k < n; k++) {
    const idLen = u32(), vertices = u32(), triangles = u32();
    const id = buf.toString('utf8', o, o + idLen); o += idLen;
    const take = (Type, count) => { const a = new Type(buf.buffer.slice(buf.byteOffset + o, buf.byteOffset + o + count * 4)); o += count * 4; return a; };
    out.push({ id, positions: take(Float32Array, vertices * 3), indices: take(Uint32Array, triangles * 3) });
  }
  return out;
}

/** The record, its pictures (by file name) and the sites' geometry; null when nothing was captured. */
export function readCoastalGround() {
  if (!existsSync(COASTAL_FILE)) return null;
  const record = JSON.parse(readFileSync(COASTAL_FILE, 'utf8'));
  const files = new Map();
  for (const site of record.sites) for (const f of [site.colour, site.alpha, site.turf]) {
    const bytes = readFileSync(new URL(f.file, COASTAL_DIR));
    if (sha(bytes) !== f.sha256) throw new Error(`coastal ground: ${f.file} is not the one its record names`);
    files.set(f.file, bytes);
  }
  const geo = readFileSync(new URL(COASTAL_GEOMETRY, COASTAL_DIR));
  if (sha(geo) !== record.geometry.sha256) throw new Error('coastal ground: coastal-ground.geo is not the one its record names');
  return { record, files, geometry: decodeGeometry(inflateSync(geo)) };
}

/** Why the pictures are stale (empty when they are not). */
export function coastalStale() {
  const got = existsSync(COASTAL_FILE) ? JSON.parse(readFileSync(COASTAL_FILE, 'utf8')) : null;
  if (!got) return ['no coastal-ground.json'];
  if (got.format !== COASTAL_FORMAT || got.formatVersion !== COASTAL_FORMAT_VERSION) return ['the record\'s format'];
  const now = coastalInputs();
  const keys = new Set([...Object.keys(now), ...Object.keys(got.inputs ?? {})]);
  return [...keys].filter((k) => now[k] !== got.inputs?.[k]);
}

function png(width, height, bytes, channels) {
  const row = width * channels, raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (row + 1)] = 0; Buffer.from(bytes.buffer, bytes.byteOffset + y * row, row).copy(raw, y * (row + 1) + 1); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = channels === 1 ? 0 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- in the page ------------------------------------------------------------------------------

function pageHooks(gpuName) {
  const seen = { scenes: [], renderers: [] };
  window.__seen = seen;
  const hub = new EventTarget();
  hub.addEventListener('observe', (e) => { const o = e.detail; if (o?.isScene) seen.scenes.push(o); else if (o?.isWebGLRenderer) seen.renderers.push(o); });
  window.__THREE_DEVTOOLS__ = hub;
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const get = C.prototype.getParameter;
    C.prototype.getParameter = function (p) { if (p === 0x9246) return gpuName; return get.call(this, p); };
  }
}

/** Installed into the game's page: everything the bake does there. */
function pageInstall() {
  const B = {};
  window.__coastBake = B;
  B.setup = async () => {
    const seen = window.__seen;
    B.scene = seen.scenes.find((s) => s.getObjectByName('waterfront-city'));
    B.renderer = seen.renderers[0];
    const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/node_modules\/\.vite\/deps\/three(\.module)?\.js/.test(n));
    for (const url of urls) {
      const T = await import(url);
      if (B.scene instanceof T.Scene) { B.T = T; break; }
    }
    if (!B.T) throw new Error(`the game's three module is not among ${urls.join(' ')}`);
    return { three: B.T.REVISION };
  };
  const mesh = (id) => B.scene.getObjectByName('Coastal ground ' + id);
  // Each site's mesh, once the game has made it (it does when its photograph has loaded).
  B.ready = (ids) => ids.map((id) => { const m = mesh(id); return [id, m ? 'ready' : 'no mesh', m?.material.customProgramCacheKey()]; });
  // Draws one site's mesh with its own material (the capture's edits on it) from straight above over the
  // picture's bounds; returns its colour (sRGB bytes) and alpha, rows from the north, and its geometry.
  B.bake = ({ id, lo, hi, width, height, S, edits, raw = false }) => {
    const T = B.T, m = mesh(id), game = m.material, renderer = B.renderer, scene = B.scene;
    const mat = game.clone();
    mat.onBeforeCompile = function (shader, r) {
      game.onBeforeCompile.call(this, shader, r);
      let fs = shader.fragmentShader;
      for (const [name, [from, to]] of Object.entries(edits)) {
        const n = fs.split(from).length - 1;
        if (n !== 1) throw new Error(`coastal ground bake: "${name}" is in the game's coastal shader ${n} times, not once`);
        fs = fs.replace(from, () => to);
      }
      shader.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => game.customProgramCacheKey() + '|vision-coastal-bake';
    mat.transparent = false; mat.blending = T.NoBlending; mat.depthWrite = true; mat.alphaTest = 0; mat.polygonOffset = false;
    const hidden = [];
    scene.traverse((o) => { if (o !== m && o.visible && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { o.visible = false; hidden.push(o); } });
    const wasVisible = m.visible, background = scene.background, size = renderer.getSize(new T.Vector2()), ratio = renderer.getPixelRatio();
    const clear = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha();
    m.visible = true; m.material = mat; scene.background = null;
    const W = width * S, H = height * S;
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    const gl = renderer.getContext();
    if (gl.drawingBufferWidth !== W || gl.drawingBufferHeight !== H) throw new Error(`drawing buffer ${gl.drawingBufferWidth} x ${gl.drawingBufferHeight}, not ${W} x ${H}`);
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, W, H);
    renderer.setScissorTest(false);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    const w = hi[0] - lo[0], h = hi[1] - lo[1];
    const cam = new T.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 20000);
    cam.position.set(lo[0] + w / 2, 9000, lo[1] + h / 2);
    cam.up.set(0, 0, -1);
    cam.lookAt(cam.position.x, 0, cam.position.z);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    renderer.render(scene, cam);
    // (the scans the material reads, loaded by now? if not, nothing is kept: the caller waits and asks again)
    const u = renderer.properties.get(mat).uniforms;
    // (and sent to the GPU: the game's texture gate holds large pictures back until a draw asks for
    // them, and one a shader holds in its own uniform draws as three's empty texture till then; the page
    // runs with texGate=0, as the scenery capture does)
    const loaded = (t) => Boolean(t?.image && (t.image.width ?? t.image.naturalWidth) > 0 && t.version > 0);
    const missing = ['map', 'blades', 'beachGrain', 'turfMap'].filter((n) => !loaded(u?.[n]?.value));
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    m.material = game; m.visible = wasVisible; mat.dispose();
    for (const o of hidden) o.visible = true;
    scene.background = background;
    renderer.setClearColor(clear, alpha);
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    renderer.setViewport(0, 0, size.x, size.y);
    if (missing.length) return { missing };
    // (raw: the first channel as it is, each texel the average of four drawn, weighted by their opacity)
    if (raw) {
      const out = new Uint8Array(width * height);
      for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
        let v = 0, a = 0;
        for (let dj = 0; dj < S; dj++) for (let di = 0; di < S; di++) {
          const row = H - 1 - (j * S + dj), k = (row * W + i * S + di) * 4, c = px[k + 3] / 255;
          v += c * px[k]; a += c;
        }
        out[j * width + i] = a > 1e-6 ? Math.round(v / a) : 0;
      }
      let s = '';
      for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
      return { raw: btoa(s) };
    }
    const linear = new Float32Array(256).map((_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const encode = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)));
    const rgb = new Uint8Array(width * height * 3), opacity = new Uint8Array(width * height);
    let mr = 0, mg = 0, mb = 0, mw = 0;
    const lin = new Float32Array(width * height * 3), weight = new Float32Array(width * height);
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dj = 0; dj < S; dj++) for (let di = 0; di < S; di++) {
        const row = H - 1 - (j * S + dj), k = (row * W + i * S + di) * 4, c = px[k + 3] / 255;
        r += c * linear[px[k]]; g += c * linear[px[k + 1]]; b += c * linear[px[k + 2]]; a += c;
      }
      const o = j * width + i;
      opacity[o] = Math.round(255 * a / (S * S));
      weight[o] = a;
      if (a > 1e-6) { lin[o * 3] = r / a; lin[o * 3 + 1] = g / a; lin[o * 3 + 2] = b / a; mr += r; mg += g; mb += b; mw += a; }
    }
    // (texels outside the outline: the site's mean colour, so the picture's filtering at the edge reads ground)
    const mean = mw > 0 ? [mr / mw, mg / mw, mb / mw] : [0, 0, 0];
    for (let o = 0; o < width * height; o++) for (let c = 0; c < 3; c++) rgb[o * 3 + c] = encode(weight[o] > 1e-6 ? lin[o * 3 + c] : mean[c]);
    const pos = m.geometry.getAttribute('position'), index = m.geometry.getIndex();
    m.updateMatrixWorld(true);
    const world = new T.Vector3(), positions = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) { world.fromBufferAttribute(pos, v).applyMatrix4(m.matrixWorld); positions.set([world.x, world.y, world.z], v * 3); }
    const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
    return {
      rgb: toB64(rgb), alpha: toB64(opacity), positions: toB64(new Uint8Array(positions.buffer)), indices: toB64(new Uint8Array(Uint32Array.from(index.array).buffer)),
      key: game.customProgramCacheKey(), mapSize: [game.map.image.width ?? game.map.image.naturalWidth, game.map.image.height ?? game.map.image.naturalHeight],
    };
  };
  B.jpeg = (rgbB64, W, H, quality) => {
    const bytes = Uint8Array.from(atob(rgbB64), (c) => c.charCodeAt(0));
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), data = ctx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) { data.data[i * 4] = bytes[i * 3]; data.data[i * 4 + 1] = bytes[i * 3 + 1]; data.data[i * 4 + 2] = bytes[i * 3 + 2]; data.data[i * 4 + 3] = 255; }
    ctx.putImageData(data, 0, 0);
    return canvas.toDataURL('image/jpeg', quality).split(',')[1];
  };
}

/** The triangles of a site's mesh whose middle lies over one of the course's tiles, its vertices renumbered. */
export function overTiles(positions, indices, squares) {
  const keep = [], map = new Map(), P = [];
  for (let t = 0; t < indices.length; t += 3) {
    const c = [indices[t], indices[t + 1], indices[t + 2]];
    const x = (positions[c[0] * 3] + positions[c[1] * 3] + positions[c[2] * 3]) / 3, z = (positions[c[0] * 3 + 2] + positions[c[1] * 3 + 2] + positions[c[2] * 3 + 2]) / 3;
    if (!squares.some((s) => x >= s[0] && x < s[2] && z >= s[1] && z < s[3])) continue;
    for (const v of c) {
      let j = map.get(v);
      if (j === undefined) { j = P.length / 3; map.set(v, j); P.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]); }
      keep.push(j);
    }
  }
  return { positions: P, indices: keep };
}

export async function captureCoastalGround({ port = 5199, log = console.log } = {}) {
  const slice = readSlice(), squares = sliceSquares(slice), sites = coastalSites(slice);
  const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: fileURLToPath(root), stdio: 'ignore' });
  try {
    for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/waterfront/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      page.setDefaultTimeout(900000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
      await page.addInitScript(pageHooks, GPU_NAME);
      await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=${DRIVE_WEATHER}&view=ferry&quality=${LOOK_LEVEL}&reviewCamera=${REVIEW}&texGate=0`, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 1000 });
      log(`the game's menu at ${at()}`);
      await page.addScriptTag({ content: `(${pageInstall})();` });
      await page.waitForFunction(() => window.__seen.scenes.some((s) => s.getObjectByName('waterfront-city')), null, { polling: 1000 });
      const setup = await page.evaluate(() => window.__coastBake.setup());
      const ids = sites.map((s) => s.id);
      await page.waitForFunction((ids) => window.__coastBake.ready(ids).every(([, state]) => state === 'ready'), ids, { polling: 2000 });
      const ready = await page.evaluate((ids) => window.__coastBake.ready(ids), ids);
      log(`sites ${ids.join(', ')} drawn at ${at()}`);
      const out = [], geometry = [], files = [];
      rmSync(COASTAL_DIR, { recursive: true, force: true });
      mkdirSync(COASTAL_DIR, { recursive: true });
      for (const site of sites) {
        // (the picture on the photograph's own texel: ground.js stretches the photograph over the site's bounds)
        const photo = await page.evaluate((id) => { const m = window.__coastBake.scene.getObjectByName('Coastal ground ' + id); const im = m.material.map.image; return [im.width ?? im.naturalWidth, im.height ?? im.naturalHeight]; }, site.id);
        const texel = [(site.bounds[2] - site.bounds[0]) / photo[0], (site.bounds[3] - site.bounds[1]) / photo[1]];
        // (the cut to the tiles, out to whole texels of the photograph)
        const lo = [site.bounds[0] + Math.floor((site.lo[0] - site.bounds[0]) / texel[0]) * texel[0], site.bounds[1] + Math.floor((site.lo[1] - site.bounds[1]) / texel[1]) * texel[1]];
        const width = Math.ceil((site.hi[0] - lo[0]) / texel[0] - 1e-6), height = Math.ceil((site.hi[1] - lo[1]) / texel[1] - 1e-6);
        const hi = [lo[0] + width * texel[0], lo[1] + height * texel[1]];
        let got = null;
        for (let k = 0; k < 60; k++) {
          got = await page.evaluate((args) => window.__coastBake.bake(args), { id: site.id, lo, hi, width, height, S: SUPERSAMPLE, edits: COASTAL_EDITS });
          if (!got.missing) break;
          if (k === 59) throw new Error(`coastal ground: ${site.id}'s ${got.missing.join(', ')} never loaded`);
          await new Promise((r) => setTimeout(r, 5000));
        }
        const jpeg = Buffer.from(await page.evaluate(({ rgb, W, H, q }) => window.__coastBake.jpeg(rgb, W, H, q), { rgb: got.rgb, W: width, H: height, q: JPEG_QUALITY }), 'base64');
        const alpha = Buffer.from(got.alpha, 'base64'), alphaPng = png(width, height, alpha, 1);
        const colourFile = `coastal-${site.id}-colour.jpg`, alphaFile = `coastal-${site.id}-alpha.png`;
        writeFileSync(new URL(colourFile, COASTAL_DIR), jpeg);
        writeFileSync(new URL(alphaFile, COASTAL_DIR), alphaPng);
        // (the shader's own turf: the weight of the thatch shaded among the drawn blades, and the colour's mean under it)
        const shade = await page.evaluate((args) => window.__coastBake.bake(args), { id: site.id, lo, hi, width, height, S: SUPERSAMPLE, edits: THATCH_EDITS, raw: true });
        if (shade.missing) throw new Error(`coastal ground: ${site.id}'s ${shade.missing.join(', ')} went missing between its drawings`);
        const turf = Buffer.from(shade.raw, 'base64'), turfPng = png(width, height, turf, 1), turfFile = `coastal-${site.id}-turf.png`;
        writeFileSync(new URL(turfFile, COASTAL_DIR), turfPng);
        const rgb = Buffer.from(got.rgb, 'base64'), lin = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        const sum = [0, 0, 0];
        let weight = 0;
        for (let o = 0; o < turf.length; o++) {
          const w = (turf[o] / 255) * (alpha[o] / 255);
          if (w <= 0) continue;
          for (let c = 0; c < 3; c++) sum[c] += w * lin(rgb[o * 3 + c]);
          weight += w;
        }
        const turfMean = weight > 0 ? sum.map((v) => +(v / weight).toFixed(5)) : null;
        const b = Buffer.from(got.positions, 'base64'), ib = Buffer.from(got.indices, 'base64');
        const cut = overTiles(new Float32Array(b.buffer, b.byteOffset, b.length / 4), new Uint32Array(ib.buffer, ib.byteOffset, ib.length / 4), squares);
        geometry.push({ id: site.id, positions: cut.positions, indices: cut.indices });
        const covered = alpha.reduce((n, v) => n + (v > 3 ? 1 : 0), 0);
        out.push({ id: site.id, file: site.file, bounds: site.bounds, picture: { lo, hi, width, height, texel }, photo, key: got.key,
          colour: { file: colourFile, sha256: sha(jpeg) }, alpha: { file: alphaFile, sha256: sha(alphaPng) },
          turf: { file: turfFile, sha256: sha(turfPng) }, turfMean, turfShare: +(weight / alpha.length).toFixed(3),
          coveredShare: +(covered / alpha.length).toFixed(3), triangles: cut.indices.length / 3 });
        log(`${site.id}: ${width} x ${height} at ${texel[0].toFixed(3)} m, ${cut.indices.length / 3} triangles over the course's tiles (${at()})`);
      }
      const geo = deflateSync(encodeGeometry(geometry), { level: 9 });
      writeFileSync(new URL(COASTAL_GEOMETRY, COASTAL_DIR), geo);
      const record = {
        format: COASTAL_FORMAT, formatVersion: COASTAL_FORMAT_VERSION,
        source: "the running web game's photographed coastal ground (waterfront/landscape/ground.js createCoastalGround, coastal-shader.mjs), drawn by visionos/tools/capture-coastal-ground.mjs",
        weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, three: setup.three, supersample: SUPERSAMPLE, lift: SITE_LIFT, review: REVIEW,
        ready: ready.map(([id, , key]) => ({ id, key })),
        sites: out, geometry: { file: COASTAL_GEOMETRY, sha256: sha(geo) },
        errors: errors.slice(0, 10), inputs: coastalInputs(),
      };
      writeFileSync(COASTAL_FILE, JSON.stringify(record, null, 1) + '\n');
      log(`coastal ground: ${out.length} sites at ${at()}${errors.length ? `; ${errors.length} page errors (first: ${errors[0]})` : ''}`);
      return record;
    } finally { await browser.close(); }
  } finally { vite.kill(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const stale = coastalStale();
    if (stale.length) {
      console.error(`coastal ground pictures are stale (${stale.join(', ')}): run node ${TOOL}`);
      process.exit(1);
    }
    console.log('coastal ground pictures up to date');
  } else {
    await captureCoastalGround();
  }
}
