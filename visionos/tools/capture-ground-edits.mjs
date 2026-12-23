// The game's own edits to its ground along the course, read out of its ground material, for the app.
//
// After the city's own ground shader (src/render/materials.ts fc:ground), the waterfront edits the
// tiles' shared ground material in place (waterfront/city/surface.js createCityMaterials), and two
// kinds of edit change what the ground is where the course runs:
//
//   cuts    the ground is not drawn: fishermans-wharf/shore.js trimWharfTerrain hides it seaward of
//           three surveyed shorelines (Piers 1 to 7, Fisherman's Wharf, Pier 39; a mask picture at
//           2 px a metre), city/rincon-paving.js beyond Rincon Park's seawall (and, off the slice,
//           marine-drive/wharf-water.js by Torpedo Wharf). The lattice's triangles there stand over
//           the bay as shelves of mud where the game shows the water.
//   paints  the ground is painted over after its own colour and grass: city/pier-half-paving.js lays
//           Pier ½'s concrete panels north of the Ferry Building, embarcadero/plaza-paving.js Pier 27's
//           surveyed plaza (paving, turf, planting), city/rincon-paving.js the Rincon promenade's
//           pavers (and, off the slice, landscape/fort-point-cover.js Fort Point's photograph).
//
// RealityKit has no such shader. This runs the game's page in Chromium, reaches its fc:ground material
// through three's devtools hook and draws, with that very material, a flat square of ground over each
// edited place from straight above (EDIT_AREAS: each place's window round the game's own bounds). The
// capture's edits to the shader text (EDITS) set the ground's colour to black, then white, just before
// the first paint, and read out the colour the paints leave (and the roughness) where the emissive
// part would begin, before the light. A paint mixes its colour over the ground's (c a + g (1 - a)), so
// the two draws give how much it paints, a = 1 - (white - black), and its colour, black / a (and the
// roughness the paint leaves, in the pixel's alpha). A pixel the game cuts is never written.
//
//   drawn   cuts: the share of each texel the game draws, a grey PNG (export-scene.mjs cuts the app's
//           ground where it is under half)
//   colour  paints: the paint's own colour in sRGB, a JPEG (each texel the paint leaves bare takes its
//           painted neighbours', so the picture's filtering keeps the edge's colour)
//   alpha   paints: how much the paint covers, a grey PNG (export-scene.mjs lays the paint over the
//           app's ground with it as its cut-out)
//
// Written to visionos/FogCityVision/Resources/GroundEdits with a record (ground-edits.json); `--check`
// holds them to the game's files and the places without a browser.
//
//   node visionos/tools/capture-ground-edits.mjs           render and write (about 2 minutes)
//   node visionos/tools/capture-ground-edits.mjs --check   exit 1 if the game's edits or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LOOK_LEVEL } from './capture-landforms.mjs';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';

const root = new URL('../../', import.meta.url);
const TOOL = 'visionos/tools/capture-ground-edits.mjs';
export const GROUND_EDITS_DIR = new URL('visionos/FogCityVision/Resources/GroundEdits/', root);
export const GROUND_EDITS_FILE = new URL('ground-edits.json', GROUND_EDITS_DIR);
export const GROUND_EDITS_FORMAT = 'fog-city-vision-ground-edits';
export const GROUND_EDITS_FORMAT_VERSION = 1;
/** Each output texel is the mean of SUPERSAMPLE x SUPERSAMPLE drawn pixels. */
const SUPERSAMPLE = 2;
/** Output texels a side drawn at once (the page's canvas is SUPERSAMPLE times this). */
const TILE_PX = 1024;
const JPEG_QUALITY = 0.92;
const GPU_NAME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)';
/** Below this much paint a texel is bare (its colour taken from its painted neighbours). */
export const PAINT_FLOOR = 0.02;

/**
 * The edited places in the slice: each a window [x0, z0, x1, z1] in metres round the game's own bounds
 * for the edit (cited), at pxPerM texels a metre, and what is carried from it. The capture stops if a
 * cut or a paint reaches a window's edge (the window would be too small for it).
 */
export const EDIT_AREAS = Object.freeze([
  // shore.js inNorthPiers: x -352..122, z -563..-95, the mask's green
  Object.freeze({ id: 'north-piers', source: 'waterfront/fishermans-wharf/shore.js', window: [-360, -571, 130, -87], pxPerM: 2, carry: ['cut'] }),
  // shore.js inWharf: x -2580..-1645, z -1840..-1300, the mask's red; inPier39 beside it: x -1645..-1177,
  // z -1840..-1340, the mask's blue (one window: the two cuts meet)
  Object.freeze({ id: 'fishermans-wharf', source: 'waterfront/fishermans-wharf/shore.js', window: [-2588, -1848, -1169, -1292], pxPerM: 2, carry: ['cut'] }),
  // rincon-paving.js: the cut x 180..462, z 242.1..525.4; the pavers x 145..430, z 242.1..525
  Object.freeze({ id: 'rincon', source: 'waterfront/city/rincon-paving.js', window: [137, 234, 470, 533], pxPerM: 4, carry: ['cut', 'paint'] }),
  // pier-half-paving.js: 28 by 10 panels of 1.8 m along the seawall from (-85.71, -103.46)
  Object.freeze({ id: 'pier-half', source: 'waterfront/city/pier-half-paving.js', window: [-108, -129, -54, -68], pxPerM: 20, carry: ['paint'] }),
  // plaza-paving.js within terminal-plaza.mjs plazaBounds: x -772..-618, z -1024..-838
  Object.freeze({ id: 'pier-27', source: 'waterfront/embarcadero/plaza-paving.js', window: [-780, -1032, -610, -830], pxPerM: 8, carry: ['paint'] }),
]);
/**
 * The capture's edits to the game's ground shader, each [game's text, capture's text] (the first paint's
 * opening line, Pier ½'s; the emissive part's include, before which every paint is put): each must be
 * in the shader once. `BASE` is the colour the ground is given before the paints.
 */
export const EDITS = Object.freeze({
  globals: ['void main() {',
    'vec3 fcBakeEncode( vec3 c ) { c = clamp( c, 0.0, 1.0 ); return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) ); }\n'
    + 'void main() {'],
  base: ['vec2 shore = normalize(vec2(34.4, 47.2));', 'diffuseColor.rgb = vec3( BASE );\n  vec2 shore = normalize(vec2(34.4, 47.2));'],
  out: ['#include <emissivemap_fragment>', 'gl_FragColor = vec4( fcBakeEncode( diffuseColor.rgb ), clamp( roughnessFactor, 0.004, 1.0 ) ); return;\n#include <emissivemap_fragment>'],
});
/** The game's files the edits come from (surface.js installs them; materials.ts and ground-cover.js make the material they edit). */
const SOURCES = Object.freeze([
  'waterfront/city/surface.js', 'waterfront/fishermans-wharf/shore.js', 'waterfront/fishermans-wharf/shore-mask.png',
  'waterfront/city/rincon-paving.js', 'waterfront/south-waterfront/sites.mjs', 'waterfront/city/pier-half-paving.js',
  'waterfront/embarcadero/plaza-paving.js', 'waterfront/embarcadero/terminal-plaza.mjs',
  'waterfront/marine-drive/wharf-water.js', 'waterfront/landscape/fort-point-cover.js',
  'waterfront/city/ground-cover.js', 'src/render/materials.ts', 'src/render/surface-textures.ts', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Hashes of everything the pictures depend on. */
export function groundEditsInputs() {
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  out.areas = sha(JSON.stringify(EDIT_AREAS));
  out.weather = DRIVE_WEATHER;
  return out;
}

/** The record and its pictures; null when nothing was captured. */
export function readGroundEdits() {
  if (!existsSync(GROUND_EDITS_FILE)) return null;
  const record = JSON.parse(readFileSync(GROUND_EDITS_FILE, 'utf8'));
  const files = new Map();
  for (const area of record.areas) for (const f of Object.values(area.pictures)) {
    const bytes = readFileSync(new URL(f.file, GROUND_EDITS_DIR));
    if (sha(bytes) !== f.sha256) throw new Error(`ground edits: ${f.file} is not the one its record names`);
    files.set(f.file, bytes);
  }
  return { record, files };
}

/** Why the pictures are stale (empty when they are not). */
export function groundEditsStale() {
  const got = existsSync(GROUND_EDITS_FILE) ? JSON.parse(readFileSync(GROUND_EDITS_FILE, 'utf8')) : null;
  if (!got) return ['no ground-edits.json'];
  if (got.format !== GROUND_EDITS_FORMAT || got.formatVersion !== GROUND_EDITS_FORMAT_VERSION) return ['the record\'s format'];
  const now = groundEditsInputs();
  const keys = new Set([...Object.keys(now), ...Object.keys(got.inputs ?? {})]);
  return [...keys].filter((k) => now[k] !== got.inputs?.[k]);
}

export function png(width, height, bytes, channels) {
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

/** An area's size in texels (its window must be whole texels). */
export function areaSize(area) {
  const [x0, z0, x1, z1] = area.window;
  const width = (x1 - x0) * area.pxPerM, height = (z1 - z0) * area.pxPerM;
  if (!Number.isInteger(width) || !Number.isInteger(height)) throw new Error(`ground edits: ${area.id}'s window is not whole texels`);
  return { width, height };
}

/**
 * The paint's colour into the texels it leaves bare (alpha under PAINT_FLOOR), from their painted
 * neighbours, ring by ring (up to `rings`), then the painted mean: the picture's filtering then reads
 * the paint's own colour at its edge. `rgb` is sRGB bytes, changed in place.
 */
export function bleedPaint(rgb, alpha, width, height, rings = 8) {
  const floor = Math.round(PAINT_FLOOR * 255);
  let known = new Uint8Array(width * height);
  let mean = [0, 0, 0], n = 0;
  for (let i = 0; i < width * height; i++) if (alpha[i] >= floor) { known[i] = 1; for (let c = 0; c < 3; c++) mean[c] += rgb[i * 3 + c]; n++; }
  mean = mean.map((v) => (n ? Math.round(v / n) : 0));
  for (let r = 0; r < rings; r++) {
    const next = known.slice();
    let grew = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (known[i]) continue;
      let s = [0, 0, 0], k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        const j = yy * width + xx;
        if (!known[j]) continue;
        for (let c = 0; c < 3; c++) s[c] += rgb[j * 3 + c];
        k++;
      }
      if (!k) continue;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(s[c] / k);
      next[i] = 1; grew++;
    }
    known = next;
    if (!grew) break;
  }
  for (let i = 0; i < width * height; i++) if (!known[i]) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = mean[c];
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
  window.__editBake = B;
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
  const game = () => {
    let mat = null;
    B.scene.traverse((o) => { if (!mat && o.isMesh && o.material?.name === 'fc:ground' && o.material.vertexColors) mat = o.material; });
    return mat;
  };
  // The tiles' shared ground material once the game has drawn it, with the shore mask loaded and sent
  // to the GPU (a picture still loading draws as three's empty texture: every place it masks cut).
  B.ground = () => {
    const mat = game();
    const key = mat?.customProgramCacheKey?.() ?? null;
    const u = mat && B.renderer.properties.get(mat).uniforms;
    const ready = (name) => Boolean(u?.[name]?.value?.image && (u[name].value.image.width ?? u[name].value.image.naturalWidth) > 0 && u[name].value.version > 0);
    return { key, ready: ['wharfDryMask', 'pier27Finishes'].map((n) => [n, ready(n)]) };
  };
  B.prepare = (edits) => {
    const g = game();
    B.materials = [0, 1].map((base) => {
      const mat = g.clone();
      mat.onBeforeCompile = function (shader, renderer) {
        g.onBeforeCompile.call(this, shader, renderer);
        let fs = shader.fragmentShader;
        for (const [name, [from, to]] of Object.entries(edits)) {
          const n = fs.split(from).length - 1;
          if (n !== 1) throw new Error(`ground edits bake: "${name}" is in the game's ground shader ${n} times, not once`);
          fs = fs.replace(from, () => to.replace('BASE', base.toFixed(1)));
        }
        shader.fragmentShader = fs;
      };
      mat.customProgramCacheKey = () => g.customProgramCacheKey() + `|vision-edit-bake-${base}`;
      return mat;
    });
    return { key: g.customProgramCacheKey() };
  };
  const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const linear = new Float32Array(256).map((_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const encode = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)));
  // One square of an area: `px` texels a side from (x0, z0), north at the top, drawn black then white;
  // returns per texel the share drawn, the paint's amount and colour, rows from the top, and the paint's
  // roughness summed over the texels it wholly covers.
  B.bakeTile = ({ x0, z0, px, pxPerM, S }) => {
    const { scene, renderer, T } = B, hidden = [];
    scene.traverse((o) => { if (o.visible && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { o.visible = false; hidden.push(o); } });
    const background = scene.background, size = renderer.getSize(new T.Vector2()), ratio = renderer.getPixelRatio();
    const clear = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
    scene.background = null;
    const span = px / pxPerM, W = px * S;
    const geo = new T.PlaneGeometry(span, span);
    geo.rotateX(-Math.PI / 2);
    const n = geo.getAttribute('position').count;
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 4).fill(0.5), 4));
    const mesh = new T.Mesh(geo, B.materials[0]);
    mesh.position.set(x0 + span / 2, 0, z0 + span / 2);
    mesh.updateMatrixWorld(true);
    mesh.frustumCulled = false;
    scene.add(mesh);
    renderer.setPixelRatio(1);
    renderer.setSize(W, W, false);
    const gl = renderer.getContext();
    if (gl.drawingBufferWidth !== W || gl.drawingBufferHeight !== W) throw new Error(`drawing buffer ${gl.drawingBufferWidth} x ${gl.drawingBufferHeight}, not ${W} x ${W}`);
    const cam = new T.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 1, 5000);
    cam.position.set(x0 + span / 2, 1000, z0 + span / 2);
    cam.up.set(0, 0, -1);
    cam.lookAt(cam.position.x, 0, cam.position.z);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, W);
    renderer.autoClear = true;
    const shots = B.materials.map((m) => {
      mesh.material = m;
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, cam);
      const buf = new Uint8Array(W * W * 4);
      gl.readPixels(0, 0, W, W, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return buf;
    });
    scene.remove(mesh); geo.dispose();
    for (const o of hidden) o.visible = true;
    scene.background = background;
    renderer.autoClear = autoClear;
    renderer.setClearColor(clear, alpha);
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    renderer.setViewport(0, 0, size.x, size.y);
    const [black, white] = shots;
    const drawn = new Uint8Array(px * px), amount = new Uint8Array(px * px), rgb = new Uint8Array(px * px * 3);
    let roughSum = 0, roughWeight = 0, uneven = 0;
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
      let nb = 0, br = 0, bg = 0, bb = 0, wr = 0, wg = 0, wb = 0, rough = 0;
      for (let dj = 0; dj < S; dj++) for (let di = 0; di < S; di++) {
        const row = W - 1 - (j * S + dj), k = (row * W + i * S + di) * 4;
        // (a drawn pixel's alpha is its roughness, at least one level; the cleared ones are 0)
        const inB = black[k + 3] > 0, inW = white[k + 3] > 0;
        if (inB !== inW) uneven++;
        if (!inB || !inW) continue;
        nb++;
        br += linear[black[k]]; bg += linear[black[k + 1]]; bb += linear[black[k + 2]];
        wr += linear[white[k]]; wg += linear[white[k + 1]]; wb += linear[white[k + 2]];
        rough += black[k + 3] / 255;
      }
      const o = j * px + i;
      drawn[o] = Math.round((255 * nb) / (S * S));
      if (!nb) continue;
      br /= nb; bg /= nb; bb /= nb; wr /= nb; wg /= nb; wb /= nb;
      const a = Math.min(1, Math.max(0, 1 - ((wr - br) + (wg - bg) + (wb - bb)) / 3));
      amount[o] = Math.round(255 * a);
      if (a > 0.004) { rgb[o * 3] = encode(br / a); rgb[o * 3 + 1] = encode(bg / a); rgb[o * 3 + 2] = encode(bb / a); }
      // (the paint's own roughness: where it covers the whole texel)
      if (a > 0.99 && nb === S * S) { roughSum += rough / nb; roughWeight += 1; }
    }
    return { drawn: base64(drawn), amount: base64(amount), rgb: base64(rgb), roughSum, roughWeight, uneven };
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

/** Whether any texel on the picture's outer ring has `value` over `floor` (the edit reaches the window's edge). */
function touchesEdge(values, width, height, floor) {
  for (let x = 0; x < width; x++) if (values[x] > floor || values[(height - 1) * width + x] > floor) return true;
  for (let y = 0; y < height; y++) if (values[y * width] > floor || values[y * width + width - 1] > floor) return true;
  return false;
}

export async function captureGroundEdits({ port = 5197, log = console.log } = {}) {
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
      await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=${DRIVE_WEATHER}&view=ferry&quality=${LOOK_LEVEL}&reviewCamera=100,40,-300,0,0,-400,56&texGate=0`, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 1000 });
      log(`the game's menu at ${at()}`);
      await page.addScriptTag({ content: `(${pageInstall})();` });
      await page.waitForFunction(() => window.__seen.scenes.some((s) => s.getObjectByName('waterfront-city')), null, { polling: 1000 });
      const setup = await page.evaluate(() => window.__editBake.setup());
      await page.waitForFunction(() => { const g = window.__editBake.ground(); return /fishermans-wharf/.test(g.key ?? '') && g.ready.every(([, ok]) => ok); }, null, { polling: 2000 });
      const material = await page.evaluate((edits) => window.__editBake.prepare(edits), EDITS);
      log(`the ground material ${material.key} at ${at()}`);
      rmSync(GROUND_EDITS_DIR, { recursive: true, force: true });
      mkdirSync(GROUND_EDITS_DIR, { recursive: true });
      const areas = [];
      for (const area of EDIT_AREAS) {
        const { width, height } = areaSize(area), [x0, z0] = area.window;
        const drawn = new Uint8Array(width * height), amount = new Uint8Array(width * height), rgb = new Uint8Array(width * height * 3);
        let roughSum = 0, roughWeight = 0, uneven = 0;
        for (let ty = 0; ty < height; ty += TILE_PX) for (let tx = 0; tx < width; tx += TILE_PX) {
          const got = await page.evaluate((args) => window.__editBake.bakeTile(args), { x0: x0 + tx / area.pxPerM, z0: z0 + ty / area.pxPerM, px: TILE_PX, pxPerM: area.pxPerM, S: SUPERSAMPLE });
          const d = Buffer.from(got.drawn, 'base64'), a = Buffer.from(got.amount, 'base64'), c = Buffer.from(got.rgb, 'base64');
          for (let j = 0; j < TILE_PX && ty + j < height; j++) {
            const w = Math.min(TILE_PX, width - tx), o = (ty + j) * width + tx;
            drawn.set(d.subarray(j * TILE_PX, j * TILE_PX + w), o);
            amount.set(a.subarray(j * TILE_PX, j * TILE_PX + w), o);
            rgb.set(c.subarray(j * TILE_PX * 3, (j * TILE_PX + w) * 3), o * 3);
          }
          roughSum += got.roughSum; roughWeight += got.roughWeight; uneven += got.uneven;
        }
        const undrawn = drawn.reduce((n, v) => n + (v < 128 ? 1 : 0), 0), painted = amount.reduce((n, v) => n + (v >= 128 ? 1 : 0), 0);
        const pictures = {}, rec = { id: area.id, source: area.source, window: area.window, pxPerM: area.pxPerM, width, height, carry: area.carry, pictures };
        rec.cutShare = +(undrawn / (width * height)).toFixed(4);
        rec.paintedShare = +(painted / (width * height)).toFixed(4);
        if (uneven) throw new Error(`ground edits: ${area.id}: ${uneven} pixels drawn in one of the two draws only`);
        if (area.carry.includes('cut')) {
          if (!undrawn) throw new Error(`ground edits: ${area.id}: the game cuts nothing there`);
          const cutAt = Uint8Array.from(drawn, (v) => 255 - v);
          if (touchesEdge(cutAt, width, height, 127)) throw new Error(`ground edits: ${area.id}: the cut reaches the window's edge`);
          const bytes = png(width, height, drawn, 1), file = `${area.id}-drawn.png`;
          writeFileSync(new URL(file, GROUND_EDITS_DIR), bytes);
          pictures.drawn = { file, sha256: sha(bytes) };
        }
        if (area.carry.includes('paint')) {
          if (!painted) throw new Error(`ground edits: ${area.id}: the game paints nothing there`);
          if (touchesEdge(amount, width, height, Math.round(PAINT_FLOOR * 255))) throw new Error(`ground edits: ${area.id}: the paint reaches the window's edge`);
          bleedPaint(rgb, amount, width, height);
          const jpeg = Buffer.from(await page.evaluate(({ rgb, W, H, q }) => window.__editBake.jpeg(rgb, W, H, q), { rgb: Buffer.from(rgb.buffer).toString('base64'), W: width, H: height, q: JPEG_QUALITY }), 'base64');
          const alpha = png(width, height, amount, 1), cf = `${area.id}-colour.jpg`, af = `${area.id}-alpha.png`;
          writeFileSync(new URL(cf, GROUND_EDITS_DIR), jpeg);
          writeFileSync(new URL(af, GROUND_EDITS_DIR), alpha);
          pictures.colour = { file: cf, sha256: sha(jpeg), quality: JPEG_QUALITY };
          pictures.alpha = { file: af, sha256: sha(alpha) };
          rec.roughness = +(roughSum / roughWeight).toFixed(3);
        }
        areas.push(rec);
        log(`${area.id}: ${width} x ${height}, cut ${(100 * rec.cutShare).toFixed(1)} %, painted ${(100 * rec.paintedShare).toFixed(1)} % (${at()})`);
      }
      const record = {
        format: GROUND_EDITS_FORMAT, formatVersion: GROUND_EDITS_FORMAT_VERSION,
        source: "the running web game's ground material (src/render/materials.ts fc:ground with every waterfront edit, waterfront/city/surface.js), drawn by visionos/tools/capture-ground-edits.mjs",
        weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, three: setup.three, material: material.key, supersample: SUPERSAMPLE, paintFloor: PAINT_FLOOR,
        areas, errors: errors.slice(0, 10), inputs: groundEditsInputs(),
      };
      writeFileSync(GROUND_EDITS_FILE, JSON.stringify(record, null, 1) + '\n');
      log(`ground edits: ${areas.length} places at ${at()}${errors.length ? `; ${errors.length} page errors (first: ${errors[0]})` : ''}`);
      return record;
    } finally { await browser.close(); }
  } finally { vite.kill(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const stale = groundEditsStale();
    if (stale.length) {
      console.error(`ground edit pictures are stale (${stale.join(', ')}): run node ${TOOL}`);
      process.exit(1);
    }
    console.log('ground edit pictures up to date');
  } else {
    await captureGroundEdits();
  }
}
