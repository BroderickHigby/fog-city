// The web game's worn road paint, as its shader wears it. The lane stripes main.js paints along the
// route (waterfront/markings.js paintMaterial) and the crosswalk and stop bars of every junction
// (src/render/street-detail.ts, worn by waterfront/city.js paintForCell with wornJunctionPaint) all
// go through waterfront/city-surfaces/road-paint.js `wearPaint`: one 1 m paint-film picture laid in
// world metres (`vPaintWorld.xz / PAINT_FILM_M`), its alpha a durability (rank-equalised 0..1). The
// paint stays where the durability passes a threshold `paintWorn` that a slow world noise moves
// about the material's `wear` (stripes .2 give or take .22, junction bars .26 give or take .24), so
// one picture gives fresh lines, worn bars and nearly gone stripes. The film's colour multiplies the
// paint's, its roughness replaces the paint's, its occlusion darkens the sky's light on it and its
// normal tilts it (`paintNormalK` .55).
//
// RealityKit's material has no shader to set a threshold per pixel, so the threshold is taken in
// LEVELS steps: the opacity picture holds the film thresholded at each level (`smoothstep( worn -
// aa, worn + aa, durability )`, aa the shader's .03 floor, the film's own texels averaged four by
// four), as a 4 by 4 atlas of 1 m tiles, and export-scene.mjs cuts the paint into pieces on a
// half-metre grid of the world, each piece reading the tile of the level the game's noise gives at
// its cell's middle. The colour, normal and occlusion-roughness pictures hold the film's own in the
// same 4 by 4 places (the same tile sixteen times), so a piece's one uv reads them all. Not carried:
// the ragged bite the shader takes out of a paint's edges (`paintBite`, up to 3 cm where the
// durability is low), so edges stay straight. The far fade to the mean cover is carried in the
// opacity's own mip levels, each the shader's threshold of the film averaged to that level's texel
// (paintOpacityMips), so the chips stay sharp holes at every distance where the game's do.
//
//   colour:  the film's colour, sRGB as the game samples it, averaged in linear light
//   opacity: one grey tile a level, the film's durability through the level's smoothstep, raw
//   normal:  `normalize( normal + .55 * ( film.x, 0, film.y ) )` in the app's frame (+x, -z, up)
//   orm:     occlusion (the film's red), roughness (its green), no metal, raw
//
// Each picture's rows run as the game uploads the film (`TextureLoader`, flipY: row 0 is v = 0, z =
// 0 m), which is how the app's uvs, origin at the bottom left and v = -z in each 1 m tile, read a
// PNG's rows from the top (as the asphalt's do). The film is decoded in Chromium as WebGL uploads it
// (straight alpha, no colour conversion); the pictures are committed in
// visionos/FogCityVision/Resources/RoadPaint with a record (road-paint.json) of what made them, and
// `--check` holds them to it without a browser.
//
//   node visionos/tools/capture-road-paint.mjs           decode and write the pictures and the record
//   node visionos/tools/capture-road-paint.mjs --check   exit 1 if the game's film or shader changed since, or a picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { encodeFilteredPNG } from './capture-surface-scans.mjs';
import { encodePNG } from './fcmesh.mjs';

const root = new URL('../../', import.meta.url);
export const ROAD_PAINT_DIR = new URL('visionos/FogCityVision/Resources/RoadPaint/', root);
export const ROAD_PAINT_FILE = new URL('road-paint.json', ROAD_PAINT_DIR);
export const ROAD_PAINT_FORMAT = 'fog-city-vision-road-paint';
export const ROAD_PAINT_FORMAT_VERSION = 2;
export const ROAD_PAINT_SOURCE = 'waterfront/city-surfaces/road-paint.js';
const TOOL = 'visionos/tools/capture-road-paint.mjs';
const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** road-paint.js FILES: the film the shader reads (albedo with the durability in its alpha, normal, occlusion-roughness-metal). */
export const filmFile = (channel) => `public/textures/surfaces/road-paint_${channel}.webp`;
const CHANNELS = ['albedo', 'normal', 'orm'];

/**
 * filmM: road-paint.js PAINT_FILM_M; aa: the shader's floor on `fwidth( durability )`; normalK:
 * wearPaint's `normal` default; levels: the thresholds carried, from `from` in steps of `step` (the
 * stripes reach .42, the junction bars .50); grid: the atlas's tiles a side; tilePx: a tile's pixels
 * (the film's 1024 averaged four by four, 3.9 mm a pixel).
 */
export const PAINT = Object.freeze({ filmM: 1, aa: 0.03, normalK: 0.55, levels: 16, from: 0.02, step: 0.032, grid: 4, tilePx: 256, filmPx: 1024 });
/**
 * The three wears the game sets: markings.js paintMaterial (opacity .92, centred stripes),
 * wornJunctionPaint (the bars, opacity 1) and street-repairs/index.js paintMesh (the Embarcadero's
 * bike lines and red kerbs, opacity .94, centred); cellM: the grid export-scene.mjs cuts each into
 * pieces of one level by (the bars' many small triangles and the bike lanes' many short hatch stripes
 * at a metre, the film's own tile; the route's long thin stripes at half of one).
 */
export const PAINT_WEAR = Object.freeze({
  stripes: Object.freeze({ wear: 0.2, spread: 0.22, opacity: 0.92, cellM: 0.5 }),
  junctions: Object.freeze({ wear: 0.26, spread: 0.24, opacity: 1, cellM: 1 }),
  repairs: Object.freeze({ wear: 0.18, spread: 0.22, opacity: 0.94, cellM: 1 }),
});

// GLSL's float arithmetic, as the shader's hash runs on the GPU (each step rounded to a float).
const f = Math.fround;
const fract = (x) => f(x - Math.floor(x));
/** road-paint.js paintHash. */
function paintHash(px, py) {
  return fract(f(f(Math.sin(f(f(px * f(127.1)) + f(py * f(311.7))))) * f(43758.5453)));
}
/** road-paint.js paintNoise. */
export function paintNoise(x, y) {
  x = f(x); y = f(y);
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = fract(x), fy = fract(y);
  fx = f(f(fx * fx) * f(3 - f(2 * fx))); fy = f(f(fy * fy) * f(3 - f(2 * fy)));
  const mix = (a, b, t) => f(a + f(f(b - a) * t));
  return mix(mix(paintHash(ix, iy), paintHash(ix + 1, iy), fx), mix(paintHash(ix, iy + 1), paintHash(ix + 1, iy + 1), fx), fy);
}
/** `paintVar` at world (x, z): `.65 * paintNoise( xz / 2.3 ) + .35 * paintNoise( xz / 9.1 + 7. )`. */
export function paintVar(x, z) {
  return f(f(f(0.65) * paintNoise(f(x / f(2.3)), f(z / f(2.3)))) + f(f(0.35) * paintNoise(f(f(x / f(9.1)) + 7), f(f(z / f(9.1)) + 7))));
}
/** `paintWorn`: the threshold the durability must pass at world (x, z) for a paint worn `{ wear, spread }`. */
export function paintWorn(x, z, { wear, spread }) {
  return Math.min(0.93, Math.max(0.02, wear + (paintVar(x, z) - 0.5) * 2 * spread));
}
/** The level carried for a threshold: the nearest of PAINT's. */
export function levelOf(worn, paint = PAINT) {
  return Math.max(0, Math.min(paint.levels - 1, Math.round((worn - paint.from) / paint.step)));
}
export const levelWorn = (k, paint = PAINT) => paint.from + k * paint.step;
/** The atlas uv of level k's tile at (u, v) in [0, 1] within it (the app's uv, v up): tiles left to right, then up. */
export function levelUv(k, u, v, paint = PAINT) {
  const g = paint.grid;
  return [((k % g) + u) / g, (Math.floor(k / g) + v) / g];
}

/**
 * road-paint.js's far fade: once a pixel spans more than `from` metres of the film (`paintFar =
 * smoothstep(.004, .03, length(fwidth(paintUv)))`, the film a metre) the cover moves to the
 * expected `1.05 - paintWorn` (`over` = .05), the chips gone, by `to` wholly. The atlas carries it in
 * its own mip levels: level L is what the GPU reads where a pixel spans 2^L texels, so it holds
 * the film thresholded at that span (paintOpacityMips) moved to its far cover by `paintFar` there.
 */
export const PAINT_FAR = Object.freeze({ from: 0.004, to: 0.03, over: 0.05 });
/** How far level L of the atlas has moved to the far cover: `paintFar` where a pixel spans its texel. */
export const farOfLevel = (L, paint = PAINT) => smoothstep(PAINT_FAR.from, PAINT_FAR.to, (paint.filmM / paint.tilePx) * 2 ** L);
/** The cover far off at level k: `1.05 - paintWorn`, at most whole. */
export const farCover = (k, paint = PAINT) => Math.min(1, 1 + PAINT_FAR.over - levelWorn(k, paint));

/**
 * The opacity atlas's mip levels 1 to log2(tilePx) (a tile a pixel at the last; no level mixes two
 * tiles), each the shader's own sum where a pixel spans that level's texel: the game samples its
 * film through the GPU's mips, so it thresholds the durability ALREADY averaged over the pixel
 * (`smoothstep( worn - aa, worn + aa, paintTex.a )`, `aa = max( fwidth( a ), .03 )`), and only then
 * moves the cover to its far mean (`paintFar`). So level L holds, for each tile's threshold, the
 * film's durability (`durability`: its alpha, filmPx squared) averaged over the texel's footprint
 * (the tile's own texels times 2^L squared), through that smoothstep (aa its steps at that level, at
 * least .03), moved to the far cover by `farOfLevel(L)`: a chip larger than the pixel stays a sharp
 * hole and a smaller one fills, as the game's do, where averaging the worn level-0 opacity (the bake
 * before Dec 18) turned every chip a pixel spans to grey. Returns [{ level, width, height, far, grey }].
 */
export function paintOpacityMips(durability, paint = PAINT) {
  const T = paint.tilePx, G = paint.grid, F = paint.filmPx, S = F / T, out = [];
  if (durability.length !== F * F) throw new Error(`the durability is ${durability.length} texels, not ${F} squared`);
  for (let L = 1; T >> L >= 1; L++) {
    const t = T >> L, w = t * G, f = S << L, far = farOfLevel(L, paint), grey = new Uint8Array(w * w);
    // (the film's durability averaged to this level's texels, and the shader's step at that size: the
    // film tiles, so a texel's neighbour across the tile's edge is the first of the next copy)
    const a = new Float32Array(t * t), aa = new Float32Array(t * t);
    for (let y = 0; y < t; y++) for (let x = 0; x < t; x++) {
      let sum = 0;
      for (let sy = 0; sy < f; sy++) for (let sx = 0; sx < f; sx++) sum += durability[(y * f + sy) * F + x * f + sx];
      a[y * t + x] = sum / (f * f);
    }
    for (let y = 0; y < t; y++) for (let x = 0; x < t; x++) {
      const i = y * t + x;
      aa[i] = Math.max(paint.aa, Math.abs(a[y * t + (x + 1) % t] - a[i]) + Math.abs(a[((y + 1) % t) * t + x] - a[i]));
    }
    for (let k = 0; k < G * G; k++) {
      const col = k % G, row = G - 1 - Math.floor(k / G), level = Math.min(k, paint.levels - 1), m = farCover(level, paint), worn = levelWorn(level, paint);
      for (let y = 0; y < t; y++) for (let x = 0; x < t; x++) {
        const i = y * t + x;
        grey[(row * t + y) * w + col * t + x] = byte(smoothstep(worn - aa[i], worn + aa[i], a[i]) * (1 - far) + m * far);
      }
    }
    out.push({ level: L, width: w, height: w, far, grey });
  }
  return out;
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The four pictures from the decoded film (RGBA rows as the game uploads them): { colour (RGB),
 * opacity (grey), normal (RGB), orm (RGB), width, height, stats }, each the 4 by 4 atlas.
 */
export function paintPictures({ albedo, normal, orm, width, height }, paint = PAINT) {
  if (width !== paint.filmPx || height !== paint.filmPx) throw new Error(`the film is ${width} x ${height}, the tool takes ${paint.filmPx}`);
  const T = paint.tilePx, S = width / T, G = paint.grid, W = T * G;
  const at = (x, y) => (((y % height) + height) % height) * width + (((x % width) + width) % width);
  // the durability and its footprint (`fwidth`: the texel's own steps, at least the shader's floor)
  const a = new Float32Array(width * height), aa = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) a[i] = albedo[i * 4 + 3] / 255;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = at(x, y);
    aa[i] = Math.max(paint.aa, Math.abs(a[at(x + 1, y)] - a[i]) + Math.abs(a[at(x, y + 1)] - a[i]));
  }
  // one tile of each picture, the film's texels averaged S by S
  const tileColour = new Uint8Array(T * T * 3), tileNormal = new Uint8Array(T * T * 3), tileOrm = new Uint8Array(T * T * 3);
  const tileOpacity = Array.from({ length: paint.levels }, () => new Uint8Array(T * T));
  const cover = new Float64Array(paint.levels);
  for (let ty = 0; ty < T; ty++) for (let tx = 0; tx < T; tx++) {
    const c = [0, 0, 0], n = [0, 0, 0], o = [0, 0], keep = new Float64Array(paint.levels);
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const i = at(tx * S + sx, ty * S + sy);
      for (let k = 0; k < 3; k++) c[k] += toLinear(albedo[i * 4 + k] / 255);
      // (`normal + paintNormalK * ( paintN.x, 0, paintN.y )` about an upward normal: (K x, K y, 1) in (+x, +z, up), green turned for (+x, -z, up))
      const nx = (normal[i * 4] / 255 * 2 - 1) * paint.normalK, ny = (normal[i * 4 + 1] / 255 * 2 - 1) * paint.normalK, l = Math.hypot(nx, ny, 1);
      n[0] += nx / l; n[1] += -ny / l; n[2] += 1 / l;
      o[0] += orm[i * 4] / 255; o[1] += orm[i * 4 + 1] / 255;
      for (let k = 0; k < paint.levels; k++) { const w = levelWorn(k, paint); keep[k] += smoothstep(w - aa[i], w + aa[i], a[i]); }
    }
    const q = S * S, j = ty * T + tx, nl = Math.hypot(...n);
    for (let k = 0; k < 3; k++) { tileColour[j * 3 + k] = byte(toSrgb(c[k] / q)); tileNormal[j * 3 + k] = byte((n[k] / nl + 1) / 2); }
    tileOrm[j * 3] = byte(o[0] / q); tileOrm[j * 3 + 1] = byte(o[1] / q); tileOrm[j * 3 + 2] = 0;
    for (let k = 0; k < paint.levels; k++) { tileOpacity[k][j] = byte(keep[k] / q); cover[k] += keep[k] / q; }
  }
  // the atlas: level k's tile at column k % G, row floor(k / G) counted up from the bottom (PNG rows run from the top)
  const colour = new Uint8Array(W * W * 3), nrm = new Uint8Array(W * W * 3), ormOut = new Uint8Array(W * W * 3), opacity = new Uint8Array(W * W);
  for (let k = 0; k < G * G; k++) {
    const col = k % G, rowFromTop = G - 1 - Math.floor(k / G), level = Math.min(k, paint.levels - 1);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const src = y * T + x, dst = (rowFromTop * T + y) * W + col * T + x;
      for (let c = 0; c < 3; c++) { colour[dst * 3 + c] = tileColour[src * 3 + c]; nrm[dst * 3 + c] = tileNormal[src * 3 + c]; ormOut[dst * 3 + c] = tileOrm[src * 3 + c]; }
      opacity[dst] = tileOpacity[level][src];
    }
  }
  return {
    colour, opacity, normal: nrm, orm: ormOut, width: W, height: W, durability: a,
    stats: { cover: [...cover].map((v) => Number((v / (T * T)).toFixed(4))) },
  };
}

/** What the pictures are made from: the game's film and shader, and this tool. */
export function paintInputs() {
  return {
    [ROAD_PAINT_SOURCE]: sha(readText(ROAD_PAINT_SOURCE)),
    ...Object.fromEntries(CHANNELS.map((ch) => [filmFile(ch), sha(readFileSync(new URL(filmFile(ch), root)))])),
    [TOOL]: sha(readText(TOOL)),
  };
}

/** Runs in the page (no closures: Playwright sends the source). The film as WebGL uploads it: straight alpha, no colour conversion, flipY rows. */
async function pageDecode({ webp }) {
  const bytes = Uint8Array.from(atob(webp), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const data = new Uint8Array(bitmap.width * bitmap.height * 4);
  gl.readPixels(0, 0, bitmap.width, bitmap.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { width: bitmap.width, height: bitmap.height, rgba: btoa(binary) };
}

export async function captureRoadPaint({ log = console.log } = {}) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    const decoded = {};
    for (const ch of CHANNELS) {
      const got = await page.evaluate(pageDecode, { webp: readFileSync(new URL(filmFile(ch), root)).toString('base64') });
      decoded[ch] = Buffer.from(got.rgba, 'base64');
      decoded.width = got.width; decoded.height = got.height;
    }
    const made = paintPictures(decoded);
    const files = new Map(), pictures = {};
    for (const [ch, channels] of [['colour', 3], ['opacity', 1], ['normal', 3], ['orm', 3]]) {
      const png = channels === 3 ? encodeFilteredPNG(made.width, made.height, made[ch]) : greyPNG(made.width, made.height, made[ch]);
      const name = `road-paint-${ch}.png`;
      files.set(name, png);
      pictures[ch] = { file: name, sha256: sha(png), bytes: png.length };
    }
    // (the opacity's own mip levels: the far fade, paintOpacityMips)
    for (const mip of paintOpacityMips(made.durability)) {
      const png = greyPNG(mip.width, mip.height, mip.grey), name = `road-paint-opacity-${mip.level}.png`;
      files.set(name, png);
      pictures[`opacity-${mip.level}`] = { file: name, sha256: sha(png), bytes: png.length, level: mip.level, far: Number(mip.far.toFixed(4)) };
    }
    log(`road paint: cover by level ${made.stats.cover.join(' ')}; pictures ${Object.values(pictures).map((p) => `${p.file} ${(p.bytes / 1e6).toFixed(2)} MB`).join(', ')}`);
    const record = {
      format: ROAD_PAINT_FORMAT, formatVersion: ROAD_PAINT_FORMAT_VERSION,
      inputs: paintInputs(),
      source: `${ROAD_PAINT_SOURCE} wearPaint, as waterfront/markings.js paints the route's stripes and waterfront/city.js wears the junctions' bars`,
      paint: PAINT, wear: PAINT_WEAR, far: PAINT_FAR, width: made.width, height: made.height, stats: made.stats, pictures,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** An 8-bit grey PNG (the road wear's opacity picture's form). */
const greyPNG = (width, height, grey) => encodePNG(width, height, 1, grey);

/** The committed record and pictures, checked against each other; null when there is none. */
export function readRoadPaint() {
  if (!existsSync(ROAD_PAINT_FILE)) return null;
  const record = JSON.parse(readFileSync(ROAD_PAINT_FILE, 'utf8'));
  const files = new Map();
  for (const [ch, info] of Object.entries(record.pictures)) {
    const url = new URL(info.file, ROAD_PAINT_DIR);
    if (!existsSync(url)) throw new Error(`road paint: ${info.file} is missing (run node ${TOOL})`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`road paint: ${info.file} is not the picture its record names (run node ${TOOL})`);
    files.set(ch, bytes);
  }
  return { record, files };
}

/** Why the committed pictures are stale, or null when they are what the game's film and shader make now. */
export function roadPaintStale() {
  let got;
  try { got = readRoadPaint(); } catch (e) { return e.message; }
  if (!got) return 'no pictures yet';
  if (got.record.format !== ROAD_PAINT_FORMAT || got.record.formatVersion !== ROAD_PAINT_FORMAT_VERSION) return 'another format';
  const now = paintInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  if (JSON.stringify(got.record.paint) !== JSON.stringify(PAINT) || JSON.stringify(got.record.wear) !== JSON.stringify(PAINT_WEAR) || JSON.stringify(got.record.far) !== JSON.stringify(PAINT_FAR)) return "the tool's numbers changed";
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = roadPaintStale();
    if (why) { console.error(`The road paint's pictures are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log("The road paint's pictures are up to date");
  } else {
    const started = Date.now();
    const { record, files } = await captureRoadPaint();
    if (existsSync(ROAD_PAINT_DIR)) rmSync(ROAD_PAINT_DIR, { recursive: true });
    mkdirSync(ROAD_PAINT_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, ROAD_PAINT_DIR), bytes);
    writeFileSync(ROAD_PAINT_FILE, JSON.stringify(record, null, 2) + '\n');
    console.log(`wrote ${files.size} pictures and ${fileURLToPath(ROAD_PAINT_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
