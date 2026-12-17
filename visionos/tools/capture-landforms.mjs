// The land round the bay, as the web game's own landforms material draws it, for the app's far view.
//
// The game draws the land beyond San Francisco (waterfront/art/landforms.js: Alcatraz, Angel Island,
// Yerba Buena and Treasure Island, the Marin Headlands up to Mount Tamalpais, the East Bay hills
// and flats, Mount Diablo, Mission Peak, San Bruno Mountain) as one merged geometry with a shader of
// its own: the surveyed Marin cover, two scanned surfaces, its own sun, sky and fold light, the
// look's towns on the East Bay and San Bruno flats (look/air.js patchLandShader), then the air
// between the eye and the hill (aerial perspective toward the horizon sky, and the low sea haze).
// RealityKit has no such shader, so this renders the game's material itself, in Chromium, and keeps
// what it shows:
//
//   top      each hill mass seen from straight above, one picture a mass at TEXEL_M metres a pixel
//            (rendered at twice that and averaged; a JPEG), its corner and size in the record
//   palette  Alcatraz, whose walls and cliffs a picture from above cannot hold: one colour for each
//            of its triangles, the area average of the material over that triangle (each triangle
//            drawn into a block of its own, PALETTE_BLOCK pixels square), in triangle order
//
// The material reads the eye per pixel: the air (how far, which way) and the scans' far blend. A
// picture keeps one eye, so each mass is drawn for STATIONS eyes spread evenly along the course,
// BAKE_EYE_Y metres up (`stationEyes`); the app blends the two either side of the cab. The eye and
// the pictures' placement are the capture's two changes to the game's shader text (SHADER_EDITS);
// the fog colour is the game's for a view from that eye toward each mass (atmosphere.js
// updateFogColour), with the look's haze on its density (look/index.js applyLight). Everything else
// is the game's, in its drive weather (DRIVE_WEATHER) and default look level, with the look's time of
// day and far air laid over the presets first as the game lays them (look/day.js applyDay: the clear
// look's 16:30 sun, the land's clearer air), tone-mapped as the game shows it.
//
// The pictures are committed in visionos/FogCityVision/Resources/Landforms with a record
// (landforms.json); `--check` holds them to the game's files without a browser.
//
//   node visionos/tools/capture-landforms.mjs           render and write the pictures and the record (about a minute)
//   node visionos/tools/capture-landforms.mjs --check   exit 1 if the game's land, sky, look or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';

const root = new URL('../../', import.meta.url);
export const LANDFORMS_DIR = new URL('visionos/FogCityVision/Resources/Landforms/', root);
export const LANDFORMS_FILE = new URL('landforms.json', LANDFORMS_DIR);
export const LANDFORMS_FORMAT = 'fog-city-vision-landforms';
export const LANDFORMS_FORMAT_VERSION = 1;
const TOOL = 'visionos/tools/capture-landforms.mjs';
const SLICE = 'embarcadero';
/** Metres a pixel of each mass's picture from above: Marin at its survey cover's own (2048 x 2160 over 16 x 17 km). */
export const TEXEL_M = Object.freeze({ angel: 8, 'yerba-buena': 6, marin: 8, 'east-bay': 32, diablo: 60, mission: 80, 'san-bruno': 16 });
/** Masses drawn one colour a triangle. */
export const PALETTE_MASSES = Object.freeze(['alcatraz']);
/** Pixels square of the block each palette triangle is drawn into (it covers the lower-left half). */
export const PALETTE_BLOCK = 6;
/** The pictures from above are JPEGs of this quality (Chromium's encoder): far hills, a quarter of a PNG's bytes. The palettes stay PNG, one exact colour a texel. */
export const JPEG_QUALITY = 0.9;
/** Rendered at this many pixels a picture pixel across, and averaged. */
const SUPERSAMPLE = 2;
/** The game's look level whose air the pictures carry (look/settings.js DEFAULT_LOOK_LEVEL). */
export const LOOK_LEVEL = 'high';
/** Height of the eye the pictures are drawn for, above the water, metres. */
export const BAKE_EYE_Y = 3;
/** The game's vertex shader lines the capture changes, and what to. */
const PLACE = 'gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + rel * (dc / max(dh, 1e-3)), 1.0);';
export const SHADER_EDITS = Object.freeze({
  eye: ['vec3 rel = position - cameraPosition;', 'vec3 rel = position - uBakeEye;'],
  top: [PLACE, 'gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);'],
  palette: [PLACE, 'gl_Position = vec4(aBakeClip, 0.0, 1.0);'],
});
/** The game's files the pictures come from. */
const SOURCES = Object.freeze([
  'waterfront/art/landforms.js', 'waterfront/art/alcatraz.js', 'waterfront/art/marin-elevation.mjs', 'waterfront/art/noise.js',
  'waterfront/art/sky.js', 'waterfront/art/starlight.js', 'waterfront/art/tonemap.js', 'waterfront/art/presets.js', 'waterfront/art/air.js',
  'waterfront/art/marin-cover.webp', 'waterfront/art/land-scrub.webp', 'waterfront/art/land-rock.webp',
  'waterfront/atmosphere.js', 'waterfront/look/air.js', 'waterfront/look/settings.js', 'waterfront/look/day.js', 'waterfront/look/sun.js', 'src/geo/project.ts',
  'visionos/tools/landforms-entry.mjs', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** How many eyes along the course each mass is drawn for. */
export const STATIONS = 4;

/** The eyes the pictures are drawn for: STATIONS points evenly along the course's itinerary, first to last, BAKE_EYE_Y up. */
export function stationEyes(slice, count = STATIONS) {
  const pts = [];
  for (const e of slice.itinerary.edges) for (const p of e.points) {
    const last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
  }
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = at[at.length - 1];
  return Array.from({ length: count }, (_, k) => {
    const s = count === 1 ? total / 2 : total * k / (count - 1);
    let i = 1;
    while (i < pts.length - 1 && at[i] < s) i++;
    const t = (s - at[i - 1]) / Math.max(1e-9, at[i] - at[i - 1]);
    return [round(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t), BAKE_EYE_Y, round(pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t)];
  });
}

/** Hashes of everything the pictures depend on: the game's sources, the course they are seen from, this tool. */
export function landformInputs() {
  const slice = JSON.parse(readFileSync(SLICE_FILE(SLICE), 'utf8'));
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  out.eyes = stationEyes(slice).map((e) => e.join(',')).join(' ');
  out.weather = DRIVE_WEATHER;
  return out;
}

/** Each mass's geometry as the game builds it (buildLandGeometry), with a hash of its positions and triangles. */
export async function landGeometry(id) {
  const { LANDMASSES, buildLandGeometry } = await import('../../waterfront/art/landforms.js');
  const mass = LANDMASSES.find((m) => m.id === id);
  if (!mass) throw new Error(`landforms: no mass ${id}`);
  const g = buildLandGeometry([mass]);
  const attr = (name) => g.getAttribute(name).array;
  const positions = attr('position'), index = g.index.array;
  const hash = createHash('sha256').update(Buffer.from(positions.buffer, positions.byteOffset, positions.byteLength))
    .update(Buffer.from(Uint32Array.from(index).buffer)).digest('hex');
  let sum = 0;
  for (const v of positions) sum += v;
  return { mass, positions, normals: attr('normal'), index, triangles: index.length / 3, vertices: positions.length / 3, hash, sum };
}

/** A PNG (RGB, 8-bit) with each row's best filter (none, sub, up, average or Paeth), so smooth land packs small. */
export function encodePicture(width, height, rgb) {
  const stride = width * 3, raw = Buffer.alloc((stride + 1) * height), row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const at = y * stride, up = y * stride - stride;
    let best = null, bestCost = Infinity;
    for (let type = 0; type <= 4; type++) {
      let cost = 0;
      for (let i = 0; i < stride; i++) {
        const x = rgb[at + i], a = i >= 3 ? rgb[at + i - 3] : 0, b = y > 0 ? rgb[up + i] : 0, c = i >= 3 && y > 0 ? rgb[up + i - 3] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const predict = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
        const v = (x - predict) & 255;
        row[i] = v;
        cost += v < 128 ? v : 256 - v;
      }
      if (cost < bestCost) { bestCost = cost; best = [type, Buffer.from(row)]; }
    }
    raw[y * (stride + 1)] = best[0];
    best[1].copy(raw, y * (stride + 1) + 1);
  }
  const chunk = (name, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(name, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * A picture from above, its uncovered pixels (open water, no triangle) filled from the land next to
 * them, so that the coarser mip levels a far view reads never average the shore with black.
 */
export function fillOpen(rgba, width, height) {
  const n = width * height, rgb = new Uint8Array(n * 3), have = new Uint8Array(n);
  let sr = 0, sg = 0, sb = 0, sn = 0;
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3] === 0) continue;
    have[i] = 1;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = rgba[i * 4 + c];
    sr += rgb[i * 3]; sg += rgb[i * 3 + 1]; sb += rgb[i * 3 + 2]; sn++;
  }
  let front = [];
  for (let i = 0; i < n; i++) if (!have[i]) front.push(i);
  for (let pass = 0; pass < 24 && front.length; pass++) {
    const filled = [], next = [];
    for (const i of front) {
      const x = i % width, y = (i - x) / width;
      let r = 0, g = 0, b = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if ((dx || dy) && xx >= 0 && yy >= 0 && xx < width && yy < height && have[yy * width + xx]) {
          const j = yy * width + xx; r += rgb[j * 3]; g += rgb[j * 3 + 1]; b += rgb[j * 3 + 2]; k++;
        }
      }
      if (k) filled.push([i, Math.round(r / k), Math.round(g / k), Math.round(b / k)]); else next.push(i);
    }
    for (const [i, r, g, b] of filled) { have[i] = 1; rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b; }
    front = next;
  }
  const mean = sn ? [sr / sn, sg / sn, sb / sn].map(Math.round) : [0, 0, 0];
  for (const i of front) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = mean[c];
  return rgb;
}

// ---- page side -------------------------------------------------------------------------------

async function pageSetup({ weather, level, edits }) {
  const B = window.__landBake, { T } = B;
  const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true, antialias: false, alpha: true });
  renderer.setPixelRatio(1);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.setClearColor(0x000000, 0);
  document.body.appendChild(renderer.domElement);
  const scene = new T.Scene();
  const look = B.lookSettings(level);
  // look/index.js, before main.js makes the atmosphere: the look's time of day for the weather (its
  // sun), the bay's body colour and the far land's air (look/day.js applyDay over the presets)
  const day = B.applyDay(B.PRESETS, look.day, {});
  // (every mass, Yerba Buena too: the app draws none of the game's surveyed island)
  const atmosphere = B.createAtmosphere(scene, renderer, { environment: false });
  atmosphere.setWeather(weather, { instant: true });
  B.installAir(scene).set(B.airLook(look, weather));
  // look/index.js applyLight: the weather's haze on the fog's density
  scene.fog.density *= B.weatherLook(look, weather).haze;
  const base = scene.getObjectByName('atmosphere-landforms').material;
  const t0 = performance.now();
  while (!(base.uniforms.uLandScan.value === 1 && base.uniforms.uMarinCover.value.image)) {
    if (performance.now() - t0 > 60000) throw new Error('the land scans and the Marin cover did not load');
    await new Promise((r) => setTimeout(r, 100));
  }
  const vs = base.vertexShader;
  for (const [from] of Object.values(edits)) if (!vs.includes(from)) throw new Error(`landforms vertex shader: no "${from}"`);
  const make = (place, extra) => new T.ShaderMaterial({
    name: 'fc-landforms-capture',
    uniforms: { ...base.uniforms, uBakeEye: { value: new T.Vector3() } },
    vertexShader: `uniform vec3 uBakeEye;\n${extra}` + vs.replace(edits.eye[0], edits.eye[1]).replace(place[0], place[1]),
    fragmentShader: base.fragmentShader,
    fog: true, dithering: true, side: T.DoubleSide,
  });
  window.__bakeState = { renderer, scene, atmosphere, top: make(edits.top, ''), palette: make(edits.palette, 'attribute vec2 aBakeClip;\n') };
  return { fogDensity: scene.fog.density, town: base.uniforms.uLookTown?.value.toArray() ?? null, day: day[weather] ?? null, landAir: base.uniforms.uLandAir.value.toArray() };
}

/** Points the game's fog colour at the mass, as its camera would looking that way from the eye. */
function pageFogToward(eye, toward) {
  const { T } = window.__landBake, { atmosphere, scene } = window.__bakeState;
  const look = new T.PerspectiveCamera(56, 16 / 9, 0.15, 14000);
  look.position.set(eye[0], eye[1], eye[2]);
  look.lookAt(toward[0], 0, toward[1]);
  look.updateMatrixWorld();
  atmosphere.update(0, look, 0);
  return scene.fog.color.toArray().map((v) => +v.toFixed(6));
}

/** A picture's RGB as a JPEG, by the page's own encoder (quality `quality`). */
async function pageJpeg({ rgb, width, height, quality }) {
  const bytes = Uint8Array.from(atob(rgb), (c) => c.charCodeAt(0));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  const data = ctx.createImageData(width, height);
  for (let i = 0, n = width * height; i < n; i++) {
    data.data[i * 4] = bytes[i * 3]; data.data[i * 4 + 1] = bytes[i * 3 + 1]; data.data[i * 4 + 2] = bytes[i * 3 + 2]; data.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL('image/jpeg', quality).split(',')[1];
}

function pageBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function pageTop({ id, x0, z0, W, H, texel, S, eye, toward, tile }) {
  const B = window.__landBake, { T } = B, { renderer, scene, top } = window.__bakeState;
  const fog = pageFogToward(eye, toward);
  const geometry = B.buildLandGeometry([B.LANDMASSES.find((m) => m.id === id)]);
  let sum = 0;
  for (const v of geometry.getAttribute('position').array) sum += v;
  top.uniforms.uBakeEye.value.set(eye[0], eye[1], eye[2]);
  const bake = new T.Scene();
  bake.fog = scene.fog;
  const mesh = new T.Mesh(geometry, top);
  mesh.frustumCulled = false;
  bake.add(mesh);
  const gl = renderer.getContext();
  const out = new Uint8Array(W * H * 4);
  const step = tile / S;   // picture pixels a tile
  for (let ty = 0; ty * step < H; ty++) for (let tx = 0; tx * step < W; tx++) {
    const i0 = tx * step, j0 = ty * step, i1 = Math.min(W, i0 + step), j1 = Math.min(H, j0 + step);
    const w = (i1 - i0) * S, h = (j1 - j0) * S;
    renderer.setSize(w, h, false);
    if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) throw new Error(`drawing buffer ${gl.drawingBufferWidth} x ${gl.drawingBufferHeight}, not ${w} x ${h}`);
    const left = x0 + i0 * texel, right = x0 + i1 * texel, north = z0 + j0 * texel, south = z0 + j1 * texel;
    const cam = new T.OrthographicCamera(-(right - left) / 2, (right - left) / 2, (south - north) / 2, -(south - north) / 2, 1, 20000);
    cam.position.set((left + right) / 2, 9000, (north + south) / 2);
    cam.up.set(0, 0, -1);   // the picture's top row is the mass's north edge
    cam.lookAt(cam.position.x, 0, cam.position.z);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(bake, cam);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let dj = 0; dj < S; dj++) for (let di = 0; di < S; di++) {
        const row = h - 1 - ((j - j0) * S + dj), k = (row * w + (i - i0) * S + di) * 4;
        if (px[k + 3] === 0) continue;
        r += px[k]; g += px[k + 1]; b += px[k + 2]; n++;
      }
      if (!n) continue;
      const o = (j * W + i) * 4;
      out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n); out[o + 3] = Math.round(255 * n / (S * S));
    }
  }
  geometry.dispose();
  return { rgba: pageBase64(out), fog, sum };
}

async function pagePalette({ id, block, eye, toward }) {
  const B = window.__landBake, { T } = B, { renderer, scene, palette } = window.__bakeState;
  const fog = pageFogToward(eye, toward);
  const source = B.buildLandGeometry([B.LANDMASSES.find((m) => m.id === id)]);
  const index = source.index.array, n = index.length / 3;
  let sum = 0;
  for (const v of source.getAttribute('position').array) sum += v;
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), w = cols * block, h = rows * block;
  const flat = new T.BufferGeometry();
  for (const name of ['position', 'normal', 'aAlbedo', 'aShade']) {
    const a = source.getAttribute(name), size = a.itemSize, arr = new Float32Array(n * 3 * size);
    for (let k = 0; k < n * 3; k++) for (let c = 0; c < size; c++) arr[k * size + c] = a.array[index[k] * size + c];
    flat.setAttribute(name, new T.BufferAttribute(arr, size));
  }
  const clip = new Float32Array(n * 3 * 2);
  for (let t = 0; t < n; t++) {
    const x = (t % cols) * block, y = Math.floor(t / cols) * block;   // the block's top-left pixel
    const corners = [[x, y + block], [x + block, y + block], [x, y]];
    corners.forEach(([px, py], c) => { clip[(t * 3 + c) * 2] = px / w * 2 - 1; clip[(t * 3 + c) * 2 + 1] = 1 - py / h * 2; });
  }
  flat.setAttribute('aBakeClip', new T.BufferAttribute(clip, 2));
  palette.uniforms.uBakeEye.value.set(eye[0], eye[1], eye[2]);
  const bake = new T.Scene();
  bake.fog = scene.fog;
  const mesh = new T.Mesh(flat, palette);
  mesh.frustumCulled = false;
  bake.add(mesh);
  const gl = renderer.getContext();
  renderer.setSize(w, h, false);
  if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) throw new Error(`drawing buffer ${gl.drawingBufferWidth} x ${gl.drawingBufferHeight}, not ${w} x ${h}`);
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(bake, new T.OrthographicCamera());
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const out = new Uint8Array(cols * rows * 3);
  let misses = 0, covered = 0;
  for (let t = 0; t < n; t++) {
    const x0 = (t % cols) * block, y0 = Math.floor(t / cols) * block;
    let r = 0, g = 0, b = 0, k = 0;
    for (let y = y0; y < y0 + block; y++) for (let x = x0; x < x0 + block; x++) {
      const at = ((h - 1 - y) * w + x) * 4;
      if (px[at + 3] === 0) continue;
      r += px[at]; g += px[at + 1]; b += px[at + 2]; k++;
    }
    if (!k) { misses++; continue; }
    covered += k;
    out[t * 3] = Math.round(r / k); out[t * 3 + 1] = Math.round(g / k); out[t * 3 + 2] = Math.round(b / k);
  }
  source.dispose(); flat.dispose();
  return { rgb: pageBase64(out), cols, rows, triangles: n, misses, perTriangle: +(covered / n).toFixed(2), fog, sum };
}

// ---- capture -----------------------------------------------------------------------------------

export async function captureLandforms() {
  const slice = JSON.parse(readFileSync(SLICE_FILE(SLICE), 'utf8'));
  const eyes = stationEyes(slice);
  const { LANDMASSES } = await import('../../waterfront/art/landforms.js');
  const { createServer } = await import('vite');
  const host = await createServer({
    root: fileURLToPath(root), configFile: false, logLevel: 'error',
    optimizeDeps: { entries: [], include: ['three'] }, server: { host: '127.0.0.1', port: 0 },
  });
  await host.listen();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--mute-audio'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const origin = host.resolvedUrls.local[0];
    await page.route(`${origin}land-bake`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fog City land bake</title>' }));
    await page.goto(`${origin}land-bake`);
    await page.evaluate(() => import('/visionos/tools/landforms-entry.mjs'));
    // (the page functions' shared helpers, as globals: page.evaluate sends each function alone)
    await page.addScriptTag({ content: `${pageFogToward}\n${pageBase64}` });
    const setup = await page.evaluate(pageSetup, { weather: DRIVE_WEATHER, level: LOOK_LEVEL, edits: SHADER_EDITS });
    if (errors.length) throw new Error(errors.join('\n'));
    const files = new Map(), masses = [];
    for (const mass of LANDMASSES) {
      const t0 = Date.now();
      const geo = await landGeometry(mass.id);
      const { minX, maxX, minZ, maxZ } = bounds(geo.positions);
      const toward = [(minX + maxX) / 2, (minZ + maxZ) / 2];
      const entry = { id: mass.id, triangles: geo.triangles, vertices: geo.vertices, geometry: geo.hash, stations: [] };
      const palette = PALETTE_MASSES.includes(mass.id);
      const texel = TEXEL_M[mass.id];
      if (!palette && !texel) throw new Error(`landforms: no picture size for ${mass.id}`);
      const x0 = Math.floor(minX / texel) * texel, z0 = Math.floor(minZ / texel) * texel;
      const W = Math.ceil((maxX - x0) / texel), H = Math.ceil((maxZ - z0) / texel);
      for (const [k, eye] of eyes.entries()) {
        const got = palette
          ? await page.evaluate(pagePalette, { id: mass.id, block: PALETTE_BLOCK, eye, toward })
          : await page.evaluate(pageTop, { id: mass.id, x0, z0, W, H, texel, S: SUPERSAMPLE, eye, toward, tile: 2048 });
        if (errors.length) throw new Error(errors.join('\n'));
        if (Math.abs(got.sum - geo.sum) > 1e-6 * Math.abs(geo.sum) || (palette && got.triangles !== geo.triangles)) throw new Error(`${mass.id}: the page built other geometry than Node`);
        let bytes, extra;
        if (palette) {
          if (got.misses) throw new Error(`${mass.id}: ${got.misses} triangles drew no pixel`);
          bytes = encodePicture(got.cols, got.rows, Buffer.from(got.rgb, 'base64'));
          Object.assign(entry, { kind: 'palette', width: got.cols, height: got.rows, pixelsPerTriangle: got.perTriangle });
        } else {
          const rgba = Buffer.from(got.rgba, 'base64');
          let land = 0;
          for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) land++;
          const rgb = Buffer.from(fillOpen(rgba, W, H));
          bytes = Buffer.from(await page.evaluate(pageJpeg, { rgb: rgb.toString('base64'), width: W, height: H, quality: JPEG_QUALITY }), 'base64');
          Object.assign(entry, { kind: 'top', width: W, height: H, texelM: texel, x0, z0, landShare: +(land / (W * H)).toFixed(4) });
        }
        const file = `${mass.id}-${entry.kind}-${k}.${palette ? 'png' : 'jpg'}`;
        files.set(file, bytes);
        entry.stations.push({ file, sha256: sha(bytes), fog: got.fog });
      }
      masses.push(entry);
      const size = entry.stations.reduce((t, st) => t + files.get(st.file).length, 0);
      console.log(`${mass.id}: ${entry.kind} ${entry.width} x ${entry.height} x ${eyes.length}, ${geo.triangles} triangles, ${(size / 1e6).toFixed(2)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
    const record = {
      format: LANDFORMS_FORMAT, formatVersion: LANDFORMS_FORMAT_VERSION,
      inputs: landformInputs(),
      source: 'waterfront/art/landforms.js createLandforms (atmosphere.js createAtmosphere), with look/air.js installAir, as waterfront/main.js draws the far land',
      weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, day: setup.day, eyes, fogDensity: setup.fogDensity, landAir: setup.landAir, town: setup.town,
      supersample: SUPERSAMPLE, paletteBlock: PALETTE_BLOCK, shaderEdits: SHADER_EDITS,
      masses,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
    await host.close();
  }
}

function bounds(positions) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], z = positions[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readLandforms() {
  if (!existsSync(LANDFORMS_FILE)) return null;
  const record = JSON.parse(readFileSync(LANDFORMS_FILE, 'utf8'));
  const files = new Map();
  for (const m of record.masses) for (const st of m.stations) {
    const url = new URL(st.file, LANDFORMS_DIR);
    if (!existsSync(url)) throw new Error(`landforms: ${st.file} is missing (run node ${TOOL})`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== st.sha256) throw new Error(`landforms: ${st.file} is not the picture its record names (run node ${TOOL})`);
    files.set(st.file, bytes);
  }
  return { record, files };
}

/** Why the committed pictures are stale, or null when they are what the game's land material makes now. */
export function landformsStale() {
  let got;
  try { got = readLandforms(); } catch (e) { return e.message; }
  if (!got) return 'no pictures yet';
  if (got.record.format !== LANDFORMS_FORMAT || got.record.formatVersion !== LANDFORMS_FORMAT_VERSION) return 'another format';
  const now = landformInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? ` and ${changed.length - 6} more` : ''}`;
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = landformsStale();
    if (why) { console.error(`The land round the bay's pictures are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`The land round the bay's pictures are up to date (${readLandforms().record.masses.length} masses)`);
  } else {
    const started = Date.now();
    const { record, files } = await captureLandforms();
    rmSync(LANDFORMS_DIR, { recursive: true, force: true });
    mkdirSync(LANDFORMS_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, LANDFORMS_DIR), bytes);
    writeFileSync(LANDFORMS_FILE, JSON.stringify(record, null, 1) + '\n');
    const total = [...files.values()].reduce((s, b) => s + b.length, 0);
    console.log(`wrote ${files.size} pictures (${(total / 1e6).toFixed(1)} MB) and landforms.json in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
