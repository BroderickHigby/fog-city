// The picture the app lights its world from (RealityKit's image-based light): the web game's own
// light beside the sun, round the whole sphere.
//
// The web game lights its world with three things (waterfront/atmosphere.js and main.js, with
// look/index.js's multipliers for the look's weather): the sun; a hemisphere light, the preset's
// pale sky colour from above and its warm ground colour from below; and a street reflection map
// (vehicle.js addReflection, since Dec 2026 phone-race/looks/reflection.webp: urban_street_01_512.hdr
// in one byte a colour, a step of light equal for the eye, read back by load-time/street-mirror.mjs
// as half floats, through PMREM) as scene.environment at
// main.js's route intensity, which lights every matte surface by its colour round the sphere and
// is what the cars' paint and glass reflect. Its sky shader only draws the sky; the water reflects
// its own. The app has one picture to light from, and until Dec 23 that was the sky's own picture
// (capture-sky.mjs): its light from above is the deep blue of the drawn sky (four times as blue as
// red, where the game's is one and a half) and its lower half is the horizon's blue haze, brighter
// than its light from above, so walls, streets and undersides in shade took a blue light the game
// never gives them.
//
// This paints the game's light itself: at each direction the hemisphere light's colour (sky above
// the horizon, ground below: a picture lit this way gives a matte surface exactly the hemisphere
// light's mix by its normal) times its intensity over pi, plus the reflection map's radiance times
// the environment intensity, in the app's mapping (the reflection map's own directions as three's
// equirectangular lookup reads it). It is scaled so its light from above has the luminance of the
// sky picture's, the level the app lit its world at before (the sun's balance against it is a
// headset check), and the reflection map's sun clips at white. The bay keeps the sky picture to
// reflect (the app gives it that light alone, as the game's water reflects its own sky).
//
// The picture is committed in visionos/FogCityVision/Resources/Sky with a record (light.json);
// `--check` holds it to the game's files and the sky's picture without a browser.
//
// The reflection's light is taken as the game reads it: the .hdr the picture is made from, put into
// the steps scripts/assets/phone-reflection.py writes, each step's light as reflection.mjs gives it
// (lightOf) in a half float; the full run holds those steps to the WebP's own pixels, decoded in a
// browser as the game decodes it.
//
//   node visionos/tools/sky-light.mjs           make and write the picture and the record (about 10 s)
//   node visionos/tools/sky-light.mjs --check   exit 1 if the sky, the game's light or this tool changed since
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';
import { SKY_DIR, SKY_PICTURE, LOOK_LEVEL, readSky, skyDay } from './capture-sky.mjs';

const root = new URL('../../', import.meta.url);
export const LIGHT_FILE = new URL('light.json', SKY_DIR);
/** The picture's name: the app finds it in its bundle by this name (project.yml lists it). */
export const LIGHT_PICTURE = 'VisionLight.jpg';
export const LIGHT_IMAGE = `visionos/FogCityVision/Resources/Sky/${LIGHT_PICTURE}`;
export const LIGHT_FORMAT = 'fog-city-vision-sky-light';
export const LIGHT_FORMAT_VERSION = 2;
const TOOL = 'visionos/tools/sky-light.mjs';
/** Twice the reflection map's own size each way (it is 512 x 256): the light is blurred by RealityKit's prefilter, the glossy reflections keep the map's every pixel. */
export const LIGHT_SIZE = Object.freeze({ width: 1024, height: 512 });
export const JPEG_QUALITY = 0.95;
/** The game's lines this tool reads its numbers from, exactly. */
export const GAME_LINES = Object.freeze({
  envIntensity: { file: 'waterfront/main.js', pattern: /reflectionIntensity = weather === 'night' \? PRESETS\.night\.envIntensity : ([0-9.]+);/ },
  reflection: { file: 'waterfront/vehicle.js', pattern: /import reflectionUrl from '\.\/(phone-race\/looks\/reflection\.webp)\?url';/ },
  // (the picture's own source: phone-reflection.py's SOURCE, in steps of its LOW and HIGH)
  reflectionSource: { file: 'scripts/assets/phone-reflection.py', pattern: /SOURCE = REPO \/ "waterfront\/(assets\/[a-z0-9_]+\.hdr)"/ },
  reflectionSteps: { file: 'scripts/assets/phone-reflection.py', pattern: /(steps = np\.round\(\(np\.log2\(source \+ 2\*\*low\) - low\) \/ \(high - low\) \* 255\)\.astype\(np\.uint8\))/ },
  reflectionScale: { file: 'scripts/assets/phone-reflection.py', pattern: /(return out\[\.\.\., :3\] \* np\.ldexp\(1\.0, out\[\.\.\., 3\]\.astype\(int\) - 136\)\[\.\.\., None\])/ },
  readBack: { file: 'waterfront/load-time/street-mirror.mjs', pattern: /(gl_FragColor = vec4\( exp2\( \$\{LOW\.toFixed\(4\)\} \+ \$\{\(HIGH - LOW\)\.toFixed\(4\)\} \* part \) - \$\{2 \*\* LOW\}, 1\.0 \);)/ },
});
const SOURCES = Object.freeze([
  'waterfront/main.js', 'waterfront/vehicle.js', 'waterfront/atmosphere.js', 'waterfront/art/presets.js', 'waterfront/look/day.js',
  'waterfront/look/settings.js', 'waterfront/look/index.js', 'waterfront/phone-race/looks/reflection.mjs',
  'waterfront/load-time/street-mirror.mjs', 'scripts/assets/phone-reflection.py', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const hexLinear = (hex) => [1, 3, 5].map((k) => srgbToLinear(parseInt(hex.slice(k, k + 2), 16) / 255));
export const luminance = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function gameLine(name) {
  const { file, pattern } = GAME_LINES[name];
  const m = pattern.exec(readFileSync(new URL(file, root), 'utf8'));
  if (!m) throw new Error(`${file}: the line ${pattern} is gone; the game's ${name} moved`);
  return m[1];
}

/** Everything the picture depends on: the game's files, its reflection map, the sky's picture, this tool. */
export function lightInputs() {
  for (const name of ['reflectionSteps', 'reflectionScale', 'readBack']) gameLine(name);
  const files = [...SOURCES, `waterfront/${gameLine('reflection')}`, `waterfront/${gameLine('reflectionSource')}`];
  const out = Object.fromEntries(files.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  out.sky = readSky()?.record.sha256 ?? null;
  out.weather = DRIVE_WEATHER;
  return out;
}

/**
 * The game's light beside the sun, as a function of direction, in the shader's own units (what
 * multiplies a matte albedo): the hemisphere light's colour times its intensity over pi (three's
 * BRDF_Lambert) and the reflection map's radiance times the environment intensity. `at(d)` for a
 * unit direction (x east, y up, z south).
 */
export async function gameLight() {
  const preset = await skyDay(DRIVE_WEATHER);
  const { lookSettings, weatherLook } = await import('../../waterfront/look/settings.js');
  const look = weatherLook(lookSettings(LOOK_LEVEL), DRIVE_WEATHER);
  const envBase = Number(gameLine('envIntensity'));
  const hemiI = preset.hemi.intensity * look.hemi, envI = envBase * look.env;
  const { W, H, steps, lightOfStep } = await reflectionSteps();
  const hdrFile = `waterfront/${gameLine('reflection')}`;
  const texel = (x, y) => { const i = (y * W + ((x % W) + W) % W) * 3; return [lightOfStep[steps[i]], lightOfStep[steps[i + 1]], lightOfStep[steps[i + 2]]]; };
  // (three's equirectangular lookup: u = atan( d.z, d.x ) / 2 pi + 0.5, v = asin( d.y ) / pi + 0.5; the
  // loaded picture's first row is straight up)
  const env = (d) => {
    const fx = (Math.atan2(d[2], d[0]) / (2 * Math.PI) + 0.5) * W - 0.5, fy = (0.5 - Math.asin(Math.max(-1, Math.min(1, d[1]))) / Math.PI) * H - 0.5;
    const x0 = Math.floor(fx), y0 = Math.max(0, Math.min(H - 1, Math.floor(fy))), y1 = Math.min(H - 1, y0 + 1), tx = fx - x0, ty = Math.max(0, Math.min(1, fy - y0));
    const a = texel(x0, y0), b = texel(x0 + 1, y0), c = texel(x0, y1), e = texel(x0 + 1, y1);
    return a.map((v, k) => (v * (1 - tx) + b[k] * tx) * (1 - ty) + (c[k] * (1 - tx) + e[k] * tx) * ty);
  };
  const sky = hexLinear(preset.hemi.sky).map((v) => v * hemiI / Math.PI), ground = hexLinear(preset.hemi.ground).map((v) => v * hemiI / Math.PI);
  const at = (d) => { const h = d[1] > 0 ? sky : ground, r = env(d); return h.map((v, k) => v + r[k] * envI); };
  return {
    at,
    record: {
      sun: { intensity: preset.sun.intensity, look: look.sun },
      hemi: { sky: preset.hemi.sky, ground: preset.hemi.ground, intensity: preset.hemi.intensity, look: look.hemi },
      environment: { file: hdrFile, from: `waterfront/${gameLine('reflectionSource')}`, intensity: envBase, look: look.env },
    },
  };
}

/**
 * The reflection picture's steps as phone-reflection.py writes them, from the .hdr it is made from
 * (its run-length coded points, each colour times 2 to the power of its exponent less 136), and
 * each step's light as the game reads it back: reflection.mjs lightOf in a half float (street-mirror.mjs
 * writes it to a half-float target, phone-race's panorama keeps half floats). Rows top first.
 */
export async function reflectionSteps() {
  const { LOW, HIGH, lightOf } = await import('../../waterfront/phone-race/looks/reflection.mjs');
  const { DataUtils } = await import('three');
  const data = readFileSync(new URL(`waterfront/${gameLine('reflectionSource')}`, root));
  let at = data.indexOf('\n\n') + 2;
  const lineEnd = data.indexOf('\n', at), size = data.subarray(at, lineEnd).toString().match(/\d+/g).map(Number);
  const [H, W] = size;
  at = lineEnd + 1;
  const rgbe = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    if (data[at] !== 2 || data[at + 1] !== 2) throw new Error('the reflection .hdr is not run-length coded');
    at += 4;
    for (let c = 0; c < 4; c++) {
      for (let x = 0; x < W;) {
        let n = data[at];
        if (n > 128) { n -= 128; for (let k = 0; k < n; k++) rgbe[(y * W + x + k) * 4 + c] = data[at + 1]; at += 2; }
        else { for (let k = 0; k < n; k++) rgbe[(y * W + x + k) * 4 + c] = data[at + 1 + k]; at += 1 + n; }
        x += n;
      }
    }
  }
  // (numpy rounds a half to the even step)
  const round = (v) => { const r = Math.round(v); return Math.abs(v - Math.trunc(v)) === 0.5 && r % 2 ? r - 1 : r; };
  const steps = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const scale = 2 ** (rgbe[i * 4 + 3] - 136);
    for (let k = 0; k < 3; k++) steps[i * 3 + k] = round((Math.log2(rgbe[i * 4 + k] * scale + 2 ** LOW) - LOW) / (HIGH - LOW) * 255);
  }
  const lightOfStep = Float64Array.from({ length: 256 }, (_, b) => DataUtils.fromHalfFloat(DataUtils.toHalfFloat(lightOf(b))));
  return { W, H, steps, lightOfStep, LOW, HIGH };
}

/** Runs in the page: a picture's red, green and blue bytes as the game reads the reflection (reflection.mjs loadReflection). */
async function pageSteps({ webp }) {
  const bin = atob(webp), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = bitmap;
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0); bitmap.close();
  const px = context.getImageData(0, 0, width, height).data, rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; }
  let s = '';
  for (let i = 0; i < rgb.length; i += 0x8000) s += String.fromCharCode.apply(null, rgb.subarray(i, i + 0x8000));
  return { width, height, rgb: btoa(s) };
}

/** A picture's direction at pixel (x, y) of W x H: u = 0.5 + compass azimuth / 2 pi, v = 0.5 + elevation / pi, top row up. */
export function pixelDirection(x, y, W, H) {
  const az = ((x + 0.5) / W - 0.5) * 2 * Math.PI, el = (0.5 - (y + 0.5) / H) * Math.PI;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

/**
 * A picture's light on a matte surface facing up and one facing down, in its own units: the linear
 * colour cosine-weighted over each half (`linear(x, y)` a pixel's linear colour).
 */
export function pictureLight(linear, W, H) {
  const out = { up: [0, 0, 0], down: [0, 0, 0] };
  let weight = 0;
  for (let y = 0; y < H; y++) {
    const el = (0.5 - (y + 0.5) / H) * Math.PI, w = Math.abs(Math.sin(el)) * Math.cos(el), side = el > 0 ? out.up : out.down;
    for (let x = 0; x < W; x++) { const c = linear(x, y); for (let k = 0; k < 3; k++) side[k] += c[k] * w; }
    if (el > 0) weight += W * w;
  }
  for (const side of [out.up, out.down]) for (let k = 0; k < 3; k++) side[k] /= weight;
  return out;
}

// ---- the page's side (runs in Chromium) ---------------------------------------------------------

async function pageDecode({ jpeg, width, height }) {
  const img = new Image();
  img.src = `data:image/jpeg;base64,${jpeg}`;
  await img.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  const px = ctx.getImageData(0, 0, width, height).data;
  let s = '';
  for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
  return btoa(s);
}

async function pageEncode({ rgba, width, height, quality }) {
  const bin = atob(rgba), px = new Uint8ClampedArray(bin.length);
  for (let i = 0; i < bin.length; i++) px[i] = bin.charCodeAt(i);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').putImageData(new ImageData(px, width, height), 0, 0);
  const url = canvas.toDataURL('image/jpeg', quality);
  return url.slice(url.indexOf(',') + 1);
}

export async function makeLight() {
  const sky = readSky();
  if (!sky) throw new Error('no sky picture: run node visionos/tools/capture-sky.mjs');
  const game = await gameLight();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // the reflection's steps as made here against the game's picture, decoded as the game decodes it
    const made = await reflectionSteps(), got = await page.evaluate(pageSteps, { webp: readFileSync(new URL(`waterfront/${gameLine('reflection')}`, root)).toString('base64') });
    if (got.width !== made.W || got.height !== made.H) throw new Error(`the reflection picture is ${got.width} x ${got.height}, its .hdr ${made.W} x ${made.H}`);
    const shown = Buffer.from(got.rgb, 'base64');
    let differing = 0;
    for (let i = 0; i < shown.length; i++) if (shown[i] !== made.steps[i]) differing++;
    if (differing) throw new Error(`the reflection picture's steps differ from its .hdr's in ${differing} of ${shown.length} bytes`);
    game.record.environment.stepsChecked = shown.length;
    const { width: W, height: H } = LIGHT_SIZE;
    // the sky picture's light from above, the level to keep
    // (at its own size: the light is averaged in linear colour)
    const SW = sky.record.width, SH = sky.record.height;
    const skyPx = new Uint8Array(Buffer.from(await page.evaluate(pageDecode, { jpeg: sky.bytes.toString('base64'), width: SW, height: SH }), 'base64'));
    const toLinear = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));
    const skyLight = pictureLight((x, y) => { const i = (y * SW + x) * 4; return [toLinear[skyPx[i]], toLinear[skyPx[i + 1]], toLinear[skyPx[i + 2]]]; }, SW, SH);
    // the game's light round the sphere, then scaled to that level with its brightest clipped at white
    const raw = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set(game.at(pixelDirection(x, y, W, H)), (y * W + x) * 3);
    const gameAt = pictureLight((x, y) => raw.subarray((y * W + x) * 3, (y * W + x) * 3 + 3), W, H);
    let scale = luminance(skyLight.up) / luminance(gameAt.up), lit = null;
    for (let i = 0; i < 8; i++) {
      lit = pictureLight((x, y) => { const j = (y * W + x) * 3; return [Math.min(1, raw[j] * scale), Math.min(1, raw[j + 1] * scale), Math.min(1, raw[j + 2] * scale)]; }, W, H);
      const off = luminance(skyLight.up) / luminance(lit.up);
      if (Math.abs(off - 1) < 1e-4) break;
      scale *= off;
    }
    let clipped = 0;
    const rgba = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      for (let k = 0; k < 3; k++) {
        const v = raw[i * 3 + k] * scale;
        if (v > 1) clipped++;
        rgba[i * 4 + k] = Math.round(linearToSrgb(Math.min(1, v)) * 255);
      }
      rgba[i * 4 + 3] = 255;
    }
    const bytes = Buffer.from(await page.evaluate(pageEncode, { rgba: Buffer.from(rgba).toString('base64'), width: W, height: H, quality: JPEG_QUALITY }), 'base64');
    const fixed = (c) => c.map((v) => +v.toFixed(5));
    const record = {
      format: LIGHT_FORMAT, formatVersion: LIGHT_FORMAT_VERSION,
      inputs: lightInputs(),
      source: "the game's light beside the sun round the whole sphere: atmosphere.js's hemisphere light and main.js's street reflection map (vehicle.js), with look/index.js's multipliers, scaled to the sky picture's light from above",
      weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, ...game.record,
      // (light on a matte surface facing up and facing down: the game's in its shader's units, the
      // sky picture's and this picture's in theirs; `scale` takes the game's to this picture's)
      game: { up: fixed(gameAt.up), down: fixed(gameAt.down) },
      sky: { up: fixed(skyLight.up), down: fixed(skyLight.down) },
      picture: { up: fixed(lit.up), down: fixed(lit.down), scale: +scale.toFixed(6), clippedShare: +(clipped / (W * H * 3)).toFixed(6) },
      mapping: 'u = 0.5 + compass azimuth / 2 pi, v = 0.5 + elevation / pi (top row the zenith), as the sky picture',
      ...LIGHT_SIZE, file: LIGHT_PICTURE, sha256: sha(bytes),
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, bytes };
  } finally {
    await browser.close();
  }
}

/** The committed record and picture, checked against each other; null when there is none. */
export function readLight() {
  if (!existsSync(LIGHT_FILE)) return null;
  const record = JSON.parse(readFileSync(LIGHT_FILE, 'utf8'));
  const url = new URL(record.file, SKY_DIR);
  if (!existsSync(url)) throw new Error(`sky light: ${record.file} is missing (run node ${TOOL})`);
  const bytes = readFileSync(url);
  if (sha(bytes) !== record.sha256) throw new Error(`sky light: ${record.file} is not the picture its record names (run node ${TOOL})`);
  return { record, bytes };
}

/** Why the committed picture is stale, or null when it is what the sky and the game's light make now. */
export function lightStale() {
  let got;
  try { got = readLight(); } catch (e) { return e.message; }
  if (!got) return 'no picture yet';
  if (got.record.format !== LIGHT_FORMAT || got.record.formatVersion !== LIGHT_FORMAT_VERSION) return 'another format';
  let now;
  try { now = lightInputs(); } catch (e) { return e.message; }
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since: ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? ` and ${changed.length - 6} more` : ''}`;
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = lightStale();
    if (why) { console.error(`The sky's light picture is stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`The sky's light picture is up to date (${readLight().record.file}, next to ${SKY_PICTURE})`);
  } else {
    const started = Date.now();
    const { record, bytes } = await makeLight();
    writeFileSync(new URL(record.file, SKY_DIR), bytes);
    writeFileSync(LIGHT_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${record.file} (${record.width} x ${record.height}, ${(bytes.length / 1e6).toFixed(2)} MB) and light.json in ${((Date.now() - started) / 1000).toFixed(0)} s`);
    console.log(`the game's light from above ${record.game.up}, from below ${record.game.down}; the sky picture's ${record.sky.up} / ${record.sky.down}; this picture's ${record.picture.up} / ${record.picture.down} (scale ${record.picture.scale}, ${(record.picture.clippedShare * 100).toFixed(3)} % clipped)`);
  }
}
