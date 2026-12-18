// The game's grass and scrub on the course's tiles, as its own ground material draws them, for the app.
//
// The game grows cover on the ground of its near tiles that is not road, sidewalk, plaza or building
// (waterfront/city/ground-cover.js): the tile's vertices there turn cover green, and the shared ground
// material (src/render/materials.ts fc:ground, with every edit the waterfront makes to it) draws, in
// fcGroundCover, grass and scrub from its scrub scan and noise over them, as much as their colour says
// (its `cover`), and shades all ground by slope and aspect. RealityKit has no such shader. The app keeps
// the ground it has (the paving, export-scene.mjs) and lays the cover over it: this runs the game's page
// in Chromium, reaches its fc:ground material through three's devtools hook and draws, with that very
// material, the course's tiles as ground-cover.mjs lays them out (the game's own water drop and tint)
// from straight above, one place of the atlas at a time. The capture's edits to the game's shader text
// (COVER_EDITS) only read out what fcGroundCover makes: the grass with its shade (always made, also
// where the cover is nil, so the picture's filtering reads grass at the cover's edge) and the cover's
// amount; the pixel is written there and then, before the light.
//
//   colour   the grass, shaded, in sRGB: the atlas, a JPEG (its places' corners and texels are
//            ground-cover.mjs's), each texel the average of four drawn (weighted by their cover)
//   amount   the cover's amount, 0 to 255, at half the atlas's size (it changes slowly: across the
//            10 m lattice's triangles), a grey PNG
//
// Written to visionos/FogCityVision/Resources/GroundCover with a record (ground-cover.json); `--check`
// holds them to the game's files and the layout without a browser.
//
//   node visionos/tools/capture-ground-cover.mjs           render and write (about 3 minutes)
//   node visionos/tools/capture-ground-cover.mjs --check   exit 1 if the game's cover or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { LOOK_LEVEL } from './capture-landforms.mjs';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';
import { coverLayout, COVER } from './ground-cover.mjs';

const root = new URL('../../', import.meta.url);
const TOOL = 'visionos/tools/capture-ground-cover.mjs';
export const GROUND_COVER_DIR = new URL('visionos/FogCityVision/Resources/GroundCover/', root);
export const GROUND_COVER_FILE = new URL('ground-cover.json', GROUND_COVER_DIR);
export const GROUND_COVER_FORMAT = 'fog-city-vision-ground-cover';
export const GROUND_COVER_FORMAT_VERSION = 1;
export const COVER_FILES = Object.freeze({ colour: 'ground-cover-colour.jpg', amount: 'ground-cover-amount.png' });
/** The amount picture's texels to one of the colour's, each way. */
export const AMOUNT_SCALE = 2;
const SUPERSAMPLE = 2;
const JPEG_QUALITY = 0.92;
/** Rows of the atlas drawn at once (the page's canvas is SUPERSAMPLE times the atlas's width by this). */
const BAND_ROWS = 512;
const GPU_NAME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)';
/**
 * The capture's edits to the game's ground shader, each [game's text, capture's text]: each must be in
 * the shader once (visionos/tests/drift-guard.spec-node.mjs holds ground-cover.js to them).
 */
export const COVER_EDITS = Object.freeze({
  globals: ['vec3 fcGroundCover( vec3 albedo, vec2 p, vec3 wn, float far, float bluff ) {',
    'vec3 fcBakeGrass = vec3( 0.0 ); float fcBakeCover = 0.0; float fcBakeShade = 1.0;\n'
    + 'vec3 fcBakeEncode( vec3 c ) { c = clamp( c, 0.0, 1.0 ); return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) ); }\n'
    + 'vec3 fcGroundCover( vec3 albedo, vec2 p, vec3 wn, float far, float bluff ) {'],
  always: ['if ( cover > 0.001 ) {', 'if ( true ) {'],
  grass: ['albedo = mix( albedo, grass, cover );', 'fcBakeGrass = grass; fcBakeCover = cover; albedo = mix( albedo, grass, cover );'],
  shade: ['albedo *= mix( 1.0, shade, 0.42 + 0.18 * cover ) * ( 1.0 - 0.55 * slope * cover );',
    'fcBakeShade = mix( 1.0, shade, 0.42 + 0.18 * cover ) * ( 1.0 - 0.55 * slope * cover ); albedo *= fcBakeShade;'],
  out: ['diffuseColor.rgb = fcGroundCover( fcSutroGround( diffuseColor.rgb, vFcWorld.xz, fcCoverN, 0.0 ), vFcWorld.xz, fcCoverN, 0.0, fcBluff );',
    'diffuseColor.rgb = fcGroundCover( fcSutroGround( diffuseColor.rgb, vFcWorld.xz, fcCoverN, 0.0 ), vFcWorld.xz, fcCoverN, 0.0, fcBluff );\n'
    + '    gl_FragColor = vec4( fcBakeEncode( fcBakeGrass * fcBakeShade ), fcBakeCover ); return;'],
});
/** The game's files the cover's look and place come from (the drift guard holds city.js's wiring of them). */
// (where the cover grows, the tint, is in the layout's hash: the tiles, roads and buildings it reads)
const SOURCES = Object.freeze([
  'waterfront/city/ground-cover.js', 'waterfront/city/point-lobos.mjs', 'waterfront/golden-gate-set/ground.js',
  'waterfront/city/surface.js', 'waterfront/landscape/fort-point-cover.js', 'waterfront/marine-drive/wharf-water.js', 'waterfront/fishermans-wharf/shore.js',
  'waterfront/city/rincon-paving.js', 'waterfront/embarcadero/plaza-paving.js', 'waterfront/city/pier-half-paving.js',
  'waterfront/art/land-scrub.webp', 'waterfront/landscape/turf-detail.webp', 'src/render/materials.ts', 'src/render/surface-textures.ts',
  'public/textures/surfaces/concrete_albedo.webp', 'public/textures/surfaces/concrete_normal.webp', 'public/textures/surfaces/concrete_orm.webp',
  'visionos/tools/ground-cover.mjs', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readSlice = () => JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));

/** Hashes of everything the pictures depend on: the game's sources, the layout (its tiles, tint and places), this tool. */
export async function groundCoverInputs(layout = null) {
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  out.layout = (layout ?? await coverLayout(readSlice())).hash;
  out.weather = DRIVE_WEATHER;
  return out;
}

/** The record and its pictures; null when nothing was captured. */
export function readGroundCover() {
  if (!existsSync(GROUND_COVER_FILE)) return null;
  const record = JSON.parse(readFileSync(GROUND_COVER_FILE, 'utf8'));
  const files = new Map();
  for (const [kind, f] of Object.entries(record.pictures)) {
    const bytes = readFileSync(new URL(f.file, GROUND_COVER_DIR));
    if (sha(bytes) !== f.sha256) throw new Error(`ground cover: ${f.file} is not the one its record names`);
    files.set(kind, bytes);
  }
  return { record, files };
}

/** Why the pictures are stale (empty when they are not). */
export async function groundCoverStale(layout = null) {
  const got = existsSync(GROUND_COVER_FILE) ? JSON.parse(readFileSync(GROUND_COVER_FILE, 'utf8')) : null;
  if (!got) return ['no ground-cover.json'];
  if (got.format !== GROUND_COVER_FORMAT || got.formatVersion !== GROUND_COVER_FORMAT_VERSION) return ['the record\'s format'];
  const now = await groundCoverInputs(layout);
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

/** The amount at 1 / AMOUNT_SCALE of the atlas each way: the mean of each block. */
export function amountDown(amount, width, height) {
  const s = AMOUNT_SCALE, w = width / s, h = height / s, out = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let t = 0;
    for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) t += amount[(j * s + b) * width + i * s + a];
    out[j * w + i] = Math.round(t / (s * s));
  }
  return out;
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
  window.__coverBake = B;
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
  // The tiles' shared ground material once the game has drawn it with its cover and surface scans loaded.
  B.ground = () => {
    let mat = null;
    B.scene.traverse((o) => { if (!mat && o.isMesh && o.material?.name === 'fc:ground' && o.material.vertexColors) mat = o.material; });
    const key = mat?.customProgramCacheKey?.() ?? null;
    const u = mat && B.renderer.properties.get(mat).uniforms;
    // (loaded and sent to the GPU: the game's texture gate holds large pictures back until a draw asks for
    // them, and one held in a shader's own uniform draws as three's empty texture till then; the page runs
    // with texGate=0, as the scenery capture does)
    const ready = (name) => Boolean(u?.[name]?.value?.image && (u[name].value.image.width ?? u[name].value.image.naturalWidth) > 0 && u[name].value.version > 0);
    return { key, ready: ['fcCoverScrub', 'fcCoverBlades', 'fcSurfaceAlbedo'].map((n) => [n, ready(n)]) };
  };
  B.prepare = (edits) => {
    const T = B.T;
    let game = null;
    B.scene.traverse((o) => { if (!game && o.isMesh && o.material?.name === 'fc:ground' && o.material.vertexColors) game = o.material; });
    const mat = game.clone();
    mat.onBeforeCompile = function (shader, renderer) {
      game.onBeforeCompile.call(this, shader, renderer);
      let fs = shader.fragmentShader;
      for (const [name, [from, to]] of Object.entries(edits)) {
        const n = fs.split(from).length - 1;
        if (n !== 1) throw new Error(`ground cover bake: "${name}" is in the game's ground shader ${n} times, not once`);
        fs = fs.replace(from, () => to);
      }
      shader.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => game.customProgramCacheKey() + '|vision-cover-bake';
    B.material = mat;
    B.meshes = [];
    return { key: game.customProgramCacheKey() };
  };
  const fromBase64 = (s, Type) => { const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); return new Type(b.buffer); };
  // One tile's ground as the layout has it (world metres, RGBA colours after the tint).
  B.addTile = ({ positions, normals, colours, indices }) => {
    const T = B.T, geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(fromBase64(positions, Float32Array), 3));
    geo.setAttribute('normal', new T.BufferAttribute(fromBase64(normals, Float32Array), 3));
    geo.setAttribute('color', new T.BufferAttribute(fromBase64(colours, Float32Array), 4));
    geo.setIndex(new T.BufferAttribute(fromBase64(indices, Uint32Array), 1));
    geo.computeBoundingSphere();
    const mesh = new T.Mesh(geo, B.material);
    mesh.matrixAutoUpdate = false;
    B.meshes.push(mesh);
    return geo.getAttribute('position').count;
  };
  const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const linear = new Float32Array(256).map((_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const encode = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)));
  // A band of the atlas (rows y0 to y0 + rows): every place in it drawn from straight above, its border
  // from the ground round it; then each texel the mean of its S x S drawn pixels (the colour weighted by
  // their cover). Returns RGB and amount bytes, rows from the top, and how many texels nothing covered.
  B.bakeBand = ({ slots, width, y0, rows, S, border }) => {
    const { scene, renderer, T } = B, hidden = [];
    scene.traverse((o) => { if (o.visible && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { o.visible = false; hidden.push(o); } });
    const background = scene.background, size = renderer.getSize(new T.Vector2()), ratio = renderer.getPixelRatio();
    const clear = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
    scene.background = null;
    for (const m of B.meshes) scene.add(m);
    const W = width * S, H = rows * S;
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    const gl = renderer.getContext();
    if (gl.drawingBufferWidth !== W || gl.drawingBufferHeight !== H) throw new Error(`drawing buffer ${gl.drawingBufferWidth} x ${gl.drawingBufferHeight}, not ${W} x ${H}`);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    renderer.autoClear = true;
    for (const s of slots) {
      const side = s.px + 2 * border, x = s.ax * S, top = (s.ay - y0) * S, w = side * S, glY = H - top - w;
      renderer.setViewport(x, glY, w, w);
      renderer.setScissor(x, glY, w, w);
      const left = s.x0 - border * s.texel, north = s.z0 - border * s.texel, span = side * s.texel;
      const cam = new T.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 1, 20000);
      cam.position.set(left + span / 2, 9000, north + span / 2);
      cam.up.set(0, 0, -1);
      cam.lookAt(cam.position.x, 0, cam.position.z);
      cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      renderer.render(scene, cam);
    }
    renderer.setScissorTest(false);
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const m of B.meshes) scene.remove(m);
    for (const o of hidden) o.visible = true;
    scene.background = background;
    renderer.autoClear = autoClear;
    renderer.setClearColor(clear, alpha);
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    renderer.setViewport(0, 0, size.x, size.y);
    const rgb = new Uint8Array(width * rows * 3), amount = new Uint8Array(width * rows);
    let bare = 0;
    for (const s of slots) {
      const side = s.px + 2 * border, empty = [];
      let mr = 0, mg = 0, mb = 0, mn = 0;
      for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
        let r = 0, g = 0, b = 0, wsum = 0, cover = 0, drawn = 0, pr = 0, pg = 0, pb = 0;
        for (let dj = 0; dj < S; dj++) for (let di = 0; di < S; di++) {
          const row = H - 1 - ((s.ay - y0 + j) * S + dj), k = (row * W + (s.ax + i) * S + di) * 4;
          if (!(px[k] | px[k + 1] | px[k + 2] | px[k + 3])) continue;
          const c = px[k + 3] / 255;
          drawn++; cover += c;
          pr += linear[px[k]]; pg += linear[px[k + 1]]; pb += linear[px[k + 2]];
          r += c * linear[px[k]]; g += c * linear[px[k + 1]]; b += c * linear[px[k + 2]]; wsum += c;
        }
        const o = (s.ay - y0 + j) * width + s.ax + i;
        if (!drawn) { empty.push(o); bare++; continue; }
        const lin = wsum > 1e-6 ? [r / wsum, g / wsum, b / wsum] : [pr / drawn, pg / drawn, pb / drawn];
        lin.forEach((v, c) => { rgb[o * 3 + c] = encode(v); });
        amount[o] = Math.round(255 * cover / (S * S));
        mr += lin[0]; mg += lin[1]; mb += lin[2]; mn++;
      }
      // (texels no ground covers, as over the water: the place's mean colour, nil cover)
      const mean = mn ? [mr / mn, mg / mn, mb / mn].map(encode) : [0, 0, 0];
      for (const o of empty) mean.forEach((v, c) => { rgb[o * 3 + c] = v; });
    }
    return { rgb: base64(rgb), amount: base64(amount), bare };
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

export async function captureGroundCover({ port = 5199, log = console.log } = {}) {
  const slice = readSlice();
  const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
  const layout = await coverLayout(slice, { log });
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
      await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=${DRIVE_WEATHER}&view=ferry&quality=${LOOK_LEVEL}&reviewCamera=100,40,-300,0,0,-400,56&texGate=0`, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 1000 });
      log(`the game's menu at ${at()}`);
      await page.addScriptTag({ content: `(${pageInstall})();` });
      await page.waitForFunction(() => window.__seen.scenes.some((s) => s.getObjectByName('waterfront-city')), null, { polling: 1000 });
      const setup = await page.evaluate(() => window.__coverBake.setup());
      await page.waitForFunction(() => { const g = window.__coverBake.ground(); return /wf:ground-cover/.test(g.key ?? '') && g.ready.every(([, ok]) => ok); }, null, { polling: 2000 });
      const material = await page.evaluate((edits) => window.__coverBake.prepare(edits), COVER_EDITS);
      log(`the ground material ${material.key} at ${at()}`);
      const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
      for (const t of layout.tiles) {
        await page.evaluate((tile) => window.__coverBake.addTile(tile), { positions: b64(t.positions), normals: b64(t.normals), colours: b64(t.colours), indices: b64(t.indices) });
      }
      const { width, height } = layout.atlas, border = COVER.border;
      const rgb = new Uint8Array(width * height * 3), amount = new Uint8Array(width * height);
      let bare = 0;
      // bands of whole shelves
      const shelves = [...new Set(layout.slots.map((s) => s.ay))].sort((a, b) => a - b);
      for (let k = 0; k < shelves.length;) {
        const y0 = shelves[k];
        let end = k;
        while (end + 1 < shelves.length && shelves[end + 1] + Math.max(...layout.slots.filter((s) => s.ay === shelves[end + 1]).map((s) => s.px + 2 * border)) - y0 <= BAND_ROWS) end++;
        const slots = layout.slots.filter((s) => s.ay >= y0 && s.ay <= shelves[end]);
        const rows = Math.max(...slots.map((s) => s.ay + s.px + 2 * border)) - y0;
        const got = await page.evaluate((args) => window.__coverBake.bakeBand(args), { slots, width, y0, rows, S: SUPERSAMPLE, border });
        Buffer.from(got.rgb, 'base64').copy(Buffer.from(rgb.buffer), y0 * width * 3);
        amount.set(Buffer.from(got.amount, 'base64'), y0 * width);
        bare += got.bare;
        log(`rows ${y0} to ${y0 + rows}: ${slots.length} places (${at()})`);
        k = end + 1;
      }
      rmSync(GROUND_COVER_DIR, { recursive: true, force: true });
      mkdirSync(GROUND_COVER_DIR, { recursive: true });
      const jpeg = Buffer.from(await page.evaluate(({ rgb, W, H, q }) => window.__coverBake.jpeg(rgb, W, H, q), { rgb: Buffer.from(rgb.buffer).toString('base64'), W: width, H: height, q: JPEG_QUALITY }), 'base64');
      const down = amountDown(amount, width, height);
      const amountPng = png(width / AMOUNT_SCALE, height / AMOUNT_SCALE, down, 1);
      writeFileSync(new URL(COVER_FILES.colour, GROUND_COVER_DIR), jpeg);
      writeFileSync(new URL(COVER_FILES.amount, GROUND_COVER_DIR), amountPng);
      const covered = down.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
      const record = {
        format: GROUND_COVER_FORMAT, formatVersion: GROUND_COVER_FORMAT_VERSION,
        source: "the running web game's ground material (src/render/materials.ts fc:ground with waterfront/city/ground-cover.js and every waterfront edit), drawn by visionos/tools/capture-ground-cover.mjs",
        weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, three: setup.three, material: material.key, supersample: SUPERSAMPLE, cover: COVER,
        layout: { hash: layout.hash, atlas: layout.atlas, places: layout.slots.length, ...layout.stats },
        pictures: {
          colour: { file: COVER_FILES.colour, sha256: sha(jpeg), width, height, quality: JPEG_QUALITY },
          amount: { file: COVER_FILES.amount, sha256: sha(amountPng), width: width / AMOUNT_SCALE, height: height / AMOUNT_SCALE, scale: AMOUNT_SCALE },
        },
        bareTexels: bare, coveredShare: +(covered / down.length).toFixed(3),
        errors: errors.slice(0, 10), inputs: await groundCoverInputs(layout),
      };
      writeFileSync(GROUND_COVER_FILE, JSON.stringify(record, null, 1) + '\n');
      log(`ground cover: ${layout.slots.length} places in ${width} x ${height}, ${bare} bare texels, at ${at()}${errors.length ? `; ${errors.length} page errors (first: ${errors[0]})` : ''}`);
      return record;
    } finally { await browser.close(); }
  } finally { vite.kill(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const stale = await groundCoverStale();
    if (stale.length) {
      console.error(`ground cover pictures are stale (${stale.join(', ')}): run node ${TOOL}`);
      process.exit(1);
    }
    console.log('ground cover pictures up to date');
  } else {
    await captureGroundCover();
  }
}
