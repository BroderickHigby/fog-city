// The web game's building walls, as its own building material draws them, for the app's city.
//
// waterfront/city.js draws the city's buildings with the shared building material
// (src/render/materials.ts, made by city/surface.js createCityMaterials) wrapped by the facade kit
// (facade-textures.ts: scanned stone, terracotta, brick, stucco, lap siding and precast by the
// parcel's family) and the window atlas (window-atlas.ts: a room behind every window). Its shader
// paints each wall from the building's numbers: the parcel's finish and sash, the storey height,
// glazing and year, the family and a seed (building-character.ts). RealityKit has no such shader,
// so this renders the game's material itself, in Chromium, over a piece of wall that repeats, for
// each look the slice's buildings fall into (facade-styles.mjs), and reads back what its shader
// hands the lighting:
//
//   colour  `diffuseColor.rgb` (the wall, frames, sills, mullions and the glass with its room),
//           sRGB, painted in the look's brightest finish so each building's own finish is a tint
//           at or below one
//   glow    `totalEmissiveRadiance`: the sky the glass reflects in daylight (`fcDayReflection`)
//           and the few rooms lit at the clear look's night level, sRGB over its peak (the
//           material's emissive)
//   mr      roughness (green) and metal (blue), raw: the kit's and the glass's, the modern frames'
//   normal  the shaded normal after the relief (reveals, sills, frames, mullions) and the kit's
//           bumps, in the wall's frame (red along the wall's u, green up, blue out)
//
// The shader reads the eye per pixel (the room behind the glass shifts, the reflection follows the
// view); a picture keeps one: a street viewer looking up at 15 degrees from 30 degrees off the
// wall's normal (`EYE`; a shop floor's piece, 9.5 degrees: `GROUND_EYE`). The facade kit's repeat is stretched by a few percent so a whole number of
// repeats fits the piece (`kitStretch`, facade-styles.mjs). Both are the capture's two changes to
// the game's shader text; the piece of wall carries the representative building's attributes as
// characterizeBuildings sets them. The clear look's wetness and night (city/surface.js
// WEATHER_LOOKS.clear) and its fog colour (atmosphere.js updateFogColour averaged round the
// compass, which the shader mixes into the horizon its glass reflects) are the game's.
//
// The game's city-air module (waterfront/city-air/shaders.js, which city.js wraps round the same
// material last) repaints homes' and old masonry flats' walls toward North Beach's whites, creams
// and greys by their seed (`fcAirWall`). That is a colour per building, so it rides in each
// building's finish (facade-styles.mjs airWall) and the pictures are drawn without it; the capture
// renders sample buildings of every repaint through the game's own city-air shader and with the
// carried finish, and fails if the two differ by more than AIR_TOLERANCE (the record's `air`). Its
// roofs (`fcAirRoof`: one of six finishes by the seed) are checked the same way, as means.
//
// The pictures are rendered at twice their size and averaged down; colour and normal at
// FACADE_PPM pixels a metre, glow and mr at half that. They are committed in
// visionos/FogCityVision/Resources/Facades with a record (facades.json); `--check` holds them to
// the game's files without a browser.
//
//   node visionos/tools/capture-facades.mjs           render and write the pictures and the record (about a minute)
//   node visionos/tools/capture-facades.mjs --check   exit 1 if the game's building shader, kit, tiles or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { encodePNG } from './fcmesh.mjs';
import { characterizeSlice, facadeStyles, airWall, airWallClass, AIR_ROOFS, airRoofClass, airRoofShade } from './facade-styles.mjs';
import { SLICE_FILE } from './export-slice.mjs';

const root = new URL('../../', import.meta.url);
export const FACADES_DIR = new URL('visionos/FogCityVision/Resources/Facades/', root);
export const FACADES_FILE = new URL('facades.json', FACADES_DIR);
export const FACADES_FORMAT = 'fog-city-vision-facades';
export const FACADES_FORMAT_VERSION = 2;
/** How far (linear, any channel, any pixel) the walls drawn with the carried finish may be from the game's city-air shader's. */
export const AIR_TOLERANCE = 0.006;
/** How far (a share of the colour, any channel) a roof's mean in the game's city-air shader may be from the finish the app gives it (its stains average over 64 m). */
export const AIR_ROOF_TOLERANCE = 0.05;
const TOOL = 'visionos/tools/capture-facades.mjs';
/** Pixels a metre of the colour and normal pictures; glow and mr have half. */
export const FACADE_PPM = 32;
/** The street viewer every picture is drawn for: 30 degrees off the wall's normal, looking up 15 degrees. */
const AZ = 30, EL = 15;
const eyeAt = (az, el) => Object.freeze([Math.sin(az * Math.PI / 180) * Math.cos(el * Math.PI / 180), -Math.sin(el * Math.PI / 180), Math.cos(az * Math.PI / 180) * Math.cos(el * Math.PI / 180)]);
export const EYE = eyeAt(AZ, EL);
/**
 * The shop floor's viewer looks up less: 9.5 degrees. The game's glass reflects the sky by how far
 * up the viewer looks at it (the street blocks the sky below 0.42 of reflected height,
 * materials.ts `skyline`) and more the more obliquely (`veil`). Over the drive's own views (rays
 * from the cab's eye every 20 m of the assisted drive into the slice's walls, by solid angle) the
 * terms average what one viewer at 15 degrees sees over a whole wall (day reflection 0.037 against
 * 0.038), but below a shop band's 7.5 to 8.5 m a shop's display glass averages a viewer at 9.5 to
 * 10 degrees: drawn at 15, the towers' lobby glass reflected half as much again as the game's.
 */
const GROUND_EL = 9.5;
export const GROUND_EYE = eyeAt(AZ, GROUND_EL);
/** The game's shader lines the capture changes, and what to. */
export const SHADER_EDITS = Object.freeze({
  eye: ['vec3 wallView = normalize( cross( px, py ) ), eyeView = normalize( vViewPosition );', 'vec3 wallView = normalize( cross( px, py ) ), eyeView = normalize( ( viewMatrix * vec4( fcCaptureEye, 0.0 ) ).xyz );'],
  kit: ['vec2 fcKitUv = vFcUv / fcKitSpec.w + vec2( fract( fcSeed * 7.13 ), 0.0 );', 'vec2 fcKitUv = vFcUv / ( fcKitSpec.w * fcCaptureKitStretch ) + vec2( fract( fcSeed * 7.13 ), 0.0 );'],
});
const SLICE = 'embarcadero';
/** The game's files the pictures come from. */
const SOURCES = Object.freeze([
  'src/render/materials.ts', 'src/render/building-window-profile.ts', 'src/render/facade-textures.ts', 'src/render/window-atlas.ts', 'src/render/node-materials.ts',
  'src/render/building-character.ts', 'src/render/facade-finish.ts', 'src/render/tile-geometry.ts', 'src/render/hash.ts',
  'waterfront/city/surface.js', 'waterfront/city-air/shaders.js', 'waterfront/atmosphere.js', 'waterfront/art/presets.js', 'waterfront/art/sky.js', 'waterfront/art/tonemap.js',
  'public/textures/facades/facade-kit.json', 'public/textures/facades/facade-kit-albedo.webp', 'public/textures/facades/facade-kit-detail.webp',
  'public/textures/facades/room-test-day.webp', 'public/textures/facades/room-test-night.webp', 'public/textures/facades/window-atlas.json',
  'public/textures/facades/window-atlas-day.webp', 'public/textures/facades/window-atlas-night.webp', 'public/textures/facades/window-atlas-depth.webp',
  'visionos/tools/facade-styles.mjs', 'visionos/tools/game-facades-entry.mjs', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** Hashes of everything the pictures depend on: the game's sources, its slice tiles, this tool. */
export function facadeInputs() {
  const slice = JSON.parse(readFileSync(SLICE_FILE(SLICE), 'utf8'));
  const files = [...SOURCES.filter((f) => existsSync(new URL(f, root))), ...slice.render.tiles.flatMap((t) => [`public/tiles/sf/${t}.glb`, `public/tiles/sf/${t}.collider.json`])];
  return Object.fromEntries(files.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
}

/** The clear look's fog colour as atmosphere.js updateFogColour makes it (sRGB), averaged over 16 headings of the game's 56 degree view. */
async function clearFogColour() {
  const { resolvePreset } = await import('../../waterfront/atmosphere.js');
  const { PRESETS } = await import('../../waterfront/art/presets.js');
  const { horizonRadiance } = await import('../../waterfront/art/sky.js');
  const { acesFilmic, linearToSrgb } = await import('../../waterfront/art/tonemap.js');
  const s = resolvePreset(PRESETS.clear), RAD = Math.PI / 180;
  const vfov = 56 * RAD, hfov = 2 * Math.atan(Math.tan(vfov / 2) * (16 / 9));
  const sum = [0, 0, 0];
  for (let h = 0; h < 16; h++) {
    const az = (h / 16) * 2 * Math.PI;
    const c = [0, 0, 0]; let wsum = 0;
    for (let i = -3; i <= 3; i++) {
      const t = i / 3, w = 1 - 0.55 * Math.abs(t);
      const d = acesFilmic(horizonRadiance(s, az + t * hfov * 0.5), 1);
      for (let k = 0; k < 3; k++) c[k] += linearToSrgb(d[k]) * w;
      wsum += w;
    }
    for (let k = 0; k < 3; k++) sum[k] += c[k] / wsum / 16;
  }
  return sum.map((v) => Math.round(v * 1e5) / 1e5);
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root), configFile: false, logLevel: 'silent', publicDir: false,
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/game-facades-entry.mjs', root)), name: 'FogCityGameFacades', formats: ['iife'], fileName: () => 'game-facades.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  // (an iife has no import.meta: the bundle's `new URL(<data url>, import.meta.url)` needs a base)
  return chunk.code.replaceAll('"" + {}.url', JSON.stringify('http://game.test/'));
}

/** Runs in the page (no closures: Playwright sends the source): the material, once. */
async function pageSetup({ edits, look }) {
  const G = window.FogCityGameFacades, T = G.T;
  G.setGpuMaterialsEnabled(false);
  const bytes = async (path) => {
    const r = await fetch('/' + path);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  // waterfront/city.js loadCityAppearance: the city's materials, then the kit, then the atlas
  // (a second set with city-air's wrap round it, last, as city.js puts it: for the repaint's check).
  // The desktop page's: the streets' and walls' wear, the roads aged, the walls' light (its sky
  // unbound here: the app lights the walls itself), the full facade pictures, sent whole.
  const sets = [];
  for (const air of [false, true]) {
    const mats = G.createCityMaterials({ heightFog: false, streetWear: true, agedRoads: true, wallLight: true });
    const kit = G.loadFacadeTextures(mats.shared, bytes, { anisotropy: 8, tier: 'high', sendLayer: null });
    const atlas = G.loadWindowAtlas(mats.shared, bytes, { anisotropy: 8, tier: 'high' });
    const kitReady = await kit.ready, atlasReady = await atlas.ready;
    if (!kitReady.loaded || !atlasReady.loaded) throw new Error(`facade kit ${JSON.stringify(kitReady)}, window atlas ${JSON.stringify(atlasReady)}`);
    if (air && !G.installCityAir(mats.shared).includes(mats.shared.building.name)) throw new Error("city-air no longer wraps the shared building material");
    sets.push(mats.shared.building);
  }
  G.fcUniforms.fcWet.value = look.wet;
  G.fcUniforms.fcNight.value = look.night;
  const [m, mAir] = sets;
  const u = { fcReadout: { value: 0 }, fcCaptureEye: { value: new T.Vector3() }, fcCaptureKitStretch: { value: new T.Vector2(1, 1) } };
  const state = { missing: null };
  for (const mm of sets) hook(mm);
  function hook(m) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    let src = shader.fragmentShader;
    const missing = [...Object.values(edits).map((e) => e[0]), '#include <dithering_fragment>', 'FC_FACADE_KIT', 'FC_HAS_WINDOW_ATLAS'].filter((line) => !src.includes(line));
    if (missing.length) { state.missing = missing; return; }
    for (const [from, to] of Object.values(edits)) src = src.replace(from, to);
    src = src.replace('#include <common>', '#include <common>\nuniform int fcReadout;\nuniform vec3 fcCaptureEye;\nuniform vec2 fcCaptureKitStretch;')
      .replace('#include <dithering_fragment>', [
        '  if ( fcReadout == 0 ) gl_FragColor = vec4( diffuseColor.rgb, 1.0 );',
        '  else if ( fcReadout == 1 ) gl_FragColor = vec4( totalEmissiveRadiance, 1.0 );',
        '  else if ( fcReadout == 2 ) gl_FragColor = vec4( roughnessFactor, metalnessFactor, fcWin, 1.0 );',
        '  else gl_FragColor = vec4( normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz ), 1.0 );',
      ].join('\n'));
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = src;
  };
  m.customProgramCacheKey = () => `${key.call(m)}|vision-capture`;
  m.needsUpdate = true;
  }
  const canvas = document.createElement('canvas');
  const renderer = new T.WebGLRenderer({ canvas, antialias: false });
  renderer.toneMapping = T.NoToneMapping;
  window.__facades = { G, T, m, mAir, u, renderer, state };
  return true;
}

/** Runs in the page: one piece of wall, four readouts at twice the size, averaged down. Base64 Float32 arrays. */
async function pageRender({ piece, rep, finish, eye, fog, scale, air = false, roof = false }) {
  const { T, m, mAir, u, renderer, state } = window.__facades;
  const { x0, y0, w, h, W, H } = piece; // metres; pixels of the colour picture
  const geo = new T.PlaneGeometry(w, h, 1, 1);
  geo.translate(x0 + w / 2, y0 + h / 2, 0);
  const P = geo.attributes.position, n = P.count;
  const uv = new Float32Array(n * 2), col = new Float32Array(n * 3), fac = new Float32Array(n * 4), bld = new Float32Array(n * 4), fr = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    // wall metres (u along the wall, v above the base at y = 0), as the tiles' uvs run
    uv[i * 2] = P.getX(i); uv[i * 2 + 1] = P.getY(i);
    col.set(finish, i * 3);
    fac.set([rep.storeyM / 8, rep.glazing, rep.date, roof ? 1 : 0], i * 4);
    bld.set([rep.seed, 0, Math.max(rep.height, y0 + h + 2), rep.family], i * 4);
    fr.set([...finish.map((v) => Math.round(v * 255)), rep.sash], i * 4);
  }
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  geo.setAttribute('_facade', new T.BufferAttribute(fac, 4));
  geo.setAttribute('_building', new T.BufferAttribute(bld, 4));
  geo.setAttribute('_frontage', new T.Uint8BufferAttribute(fr, 4, true));
  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0xffffff, 0.00006);
  scene.fog.color.setRGB(fog[0], fog[1], fog[2], T.SRGBColorSpace);
  const mesh = new T.Mesh(geo, air ? mAir : m);
  scene.add(mesh);
  const cam = new T.OrthographicCamera(x0, x0 + w, y0 + h, y0, 0.1, 100);
  cam.position.set(0, 0, 10);
  cam.updateMatrixWorld();
  u.fcCaptureEye.value.set(eye[0], eye[1], eye[2]);
  u.fcCaptureKitStretch.value.set(piece.kitStretch[0], piece.kitStretch[1]);
  const RW = W * 2, RH = H * 2;
  const rt = new T.WebGLRenderTarget(RW, RH, { type: T.FloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: true });
  const px = new Float32Array(RW * RH * 4);
  const read = (k) => {
    u.fcReadout.value = k;
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, RW, RH, px);
    if (state.missing) throw new Error(`the game's building shader no longer has: ${state.missing.join(' | ')}`);
  };
  // box-average `f` x `f` blocks of the render into rows top first (the PNG's order)
  const down = (f, normalize) => {
    const w2 = RW / f, h2 = RH / f, out = new Float32Array(w2 * h2 * 3);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
        const s = ((y * f + dy) * RW + x * f + dx) * 4;
        r += px[s]; g += px[s + 1]; b += px[s + 2];
      }
      if (normalize) { const l = Math.hypot(r, g, b) || 1; r /= l; g /= l; b /= l; } else { r /= f * f; g /= f * f; b /= f * f; }
      const d = ((h2 - 1 - y) * w2 + x) * 3;
      out[d] = r; out[d + 1] = g; out[d + 2] = b;
    }
    return out;
  };
  const b64 = (a) => { const u8 = new Uint8Array(a.buffer); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const out = {};
  read(0); out.colour = b64(down(2, false));
  read(1); out.glow = b64(down(2 * scale, false));
  read(2); out.mr = b64(down(2 * scale, false));
  read(3); out.normal = b64(down(2, true));
  rt.dispose(); geo.dispose();
  return out;
}

const floats = (b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };

/** The four pictures of a piece from its readouts: PNG bytes and what they hold. */
export function piecePictures(read, W, H) {
  const half = (v) => v / 2;
  const enc = (data, w, h, f) => { const px = new Uint8Array(w * h * 3); for (let i = 0; i < w * h; i++) { const c = f(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]); px[i * 3] = c[0]; px[i * 3 + 1] = c[1]; px[i * 3 + 2] = c[2]; } return encodePNG(w, h, 3, px); };
  const colour = enc(read.colour, W, H, (r, g, b) => [byte(toSrgb(r)), byte(toSrgb(g)), byte(toSrgb(b))]);
  const normal = enc(read.normal, W, H, (x, y, z) => [byte(x * 0.5 + 0.5), byte(y * 0.5 + 0.5), byte(z * 0.5 + 0.5)]);
  let peak = 0;
  for (const v of read.glow) peak = Math.max(peak, v);
  peak = Math.max(peak, 1e-6);
  const glow = enc(read.glow, half(W), half(H), (r, g, b) => [byte(toSrgb(r / peak)), byte(toSrgb(g / peak)), byte(toSrgb(b / peak))]);
  const mr = enc(read.mr, half(W), half(H), (r, m) => [255, byte(r), byte(m)]);
  const mean = (a, k) => { let s = 0; for (let i = k; i < a.length; i += 3) s += a[i]; return s / (a.length / 3); };
  return {
    pictures: { colour, normal, glow, mr },
    stats: {
      colourMean: [0, 1, 2].map((k) => +mean(read.colour, k).toFixed(4)),
      glowMean: [0, 1, 2].map((k) => +mean(read.glow, k).toFixed(4)),
      glowPeak: +peak.toFixed(5),
      roughnessMean: +mean(read.mr, 0).toFixed(4), metalMean: +mean(read.mr, 1).toFixed(4), glassShare: +mean(read.mr, 2).toFixed(4),
    },
  };
}

export async function captureFacades({ only = null } = {}) {
  const slice = JSON.parse(readFileSync(SLICE_FILE(SLICE), 'utf8'));
  const characterized = await characterizeSlice(slice.render.tiles);
  const { styles, folds, total } = facadeStyles(characterized);
  const fog = await clearFogColour();
  const { WEATHER_LOOKS } = await import('../../waterfront/city/surface.js');
  const look = { ...WEATHER_LOOKS.clear };
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'game.test') return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>game facades</title>', contentType: 'text/html' });
      // the game's public files as the city's asset root serves them (Assets.bytes)
      const file = new URL(`public${decodeURIComponent(url.pathname)}`, root);
      if (!url.pathname.startsWith('/textures/facades/') || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ body: readFileSync(file) });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ content: code });
    await page.evaluate(pageSetup, { edits: SHADER_EDITS, look });
    const files = new Map(), out = [];
    for (const s of styles) {
      if (only && !only.includes(s.id)) continue;
      const pieces = {};
      for (const [part, piece] of Object.entries({ upper: s.tile.upper, ground: s.tile.ground })) {
        if (!piece) continue;
        const even = (v) => Math.max(2, 2 * Math.round(v / 2));
        const W = even(piece.w * FACADE_PPM), H = even(piece.h * FACADE_PPM);
        const t0 = Date.now();
        const raw = await page.evaluate(pageRender, { piece: { ...piece, W, H }, rep: s.rep, finish: s.finish, eye: part === 'ground' ? GROUND_EYE : EYE, fog, scale: 2 });
        if (errors.length) throw new Error(errors.join('\n'));
        const read = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, floats(v)]));
        const { pictures, stats } = piecePictures(read, W, H);
        const entry = { ...piece, width: W, height: H, stats, files: {} };
        for (const [kind, bytes] of Object.entries(pictures)) {
          const name = `${s.id}${part === 'ground' ? '-ground' : ''}-${kind}.png`;
          files.set(name, bytes);
          entry.files[kind] = { file: name, sha256: sha(bytes), ...(kind === 'glow' ? { peak: stats.glowPeak } : {}) };
        }
        pieces[part] = entry;
        console.log(`${s.id} ${part}: ${W} x ${H} in ${((Date.now() - t0) / 1000).toFixed(1)} s, colour ${stats.colourMean}, glow ${stats.glowMean} (peak ${stats.glowPeak}), glass ${stats.glassShare}`);
      }
      out.push({ ...s, pieces });
    }
    // city-air's repaint: the largest building of each family it touches (and one it leaves) in
    // each of its four classes, drawn with its parcel's finish through the game's city-air shader
    // and with the finish the app carries through the plain one
    const all = [...characterized.values()].flat().flatMap((mm) => mm.buildings);
    const picks = new Map();
    for (const b of all) {
      const k = `${b.family}:${airWallClass(b.seed)}`;
      if (b.family !== 0 && b.family !== 3 && !(b.family === 2 && airWallClass(b.seed) === 0)) continue;
      if (!picks.has(k) || picks.get(k).area < b.area) picks.set(k, b);
    }
    const airCases = [];
    for (const b of [...picks.values()].sort((a, c) => a.family - c.family || airWallClass(a.seed) - airWallClass(c.seed))) {
      const piece = { x0: 0, y0: Math.max(b.storeyM, 3), w: 4, h: 4, W: 128, H: 128, kitStretch: [1, 1] };
      const rep = { seed: b.seed, family: b.family, storeyM: b.storeyM, glazing: b.glazing, date: b.date, sash: b.sash, height: b.height };
      const game = floats((await page.evaluate(pageRender, { piece, rep, finish: b.parcelFinish, eye: EYE, fog, scale: 2, air: true })).colour);
      const app = floats((await page.evaluate(pageRender, { piece, rep, finish: airWall(b.parcelFinish, b.seed, b.family), eye: EYE, fog, scale: 2 })).colour);
      let worst = 0;
      for (let i = 0; i < game.length; i++) worst = Math.max(worst, Math.abs(game[i] - app[i]));
      airCases.push({ id: b.id, family: b.family, seed: +b.seed.toFixed(5), repaint: airWallClass(b.seed), parcel: b.parcelFinish.map((v) => +v.toFixed(4)), carried: b.finish.map((v) => +v.toFixed(4)), worst: +worst.toFixed(5) });
      console.log(`city-air check ${b.id} (family ${b.family}, repaint ${airWallClass(b.seed)}): worst ${worst.toFixed(5)}`);
    }
    const airWorst = Math.max(...airCases.map((c) => c.worst));
    if (!(airWorst <= AIR_TOLERANCE)) throw new Error(`the walls with the carried finish are ${airWorst} off the game's city-air shader (over ${AIR_TOLERANCE}): has fcAirWall changed?`);
    // its roofs: the largest building of each of fcAirRoof's six finishes, a 64 m square of roof
    // (half a metre a pixel: no joints or grain, the stains averaged) through the game's shader,
    // against the finish and shade the app gives that roof
    const roofPicks = new Map();
    for (const b of all) { const k = airRoofClass(b.seed); if (!roofPicks.has(k) || roofPicks.get(k).area < b.area) roofPicks.set(k, b); }
    const roofCases = [];
    for (const [cls, b] of [...roofPicks].sort((a, c) => a[0] - c[0])) {
      const piece = { x0: 0, y0: 0, w: 64, h: 64, W: 128, H: 128, kitStretch: [1, 1] };
      const rep = { seed: b.seed, family: b.family, storeyM: b.storeyM, glazing: b.glazing, date: b.date, sash: b.sash, height: b.height };
      const game = floats((await page.evaluate(pageRender, { piece, rep, finish: b.parcelFinish, eye: EYE, fog, scale: 2, air: true, roof: true })).colour);
      const mean = [0, 1, 2].map((k) => { let t = 0; for (let i = k; i < game.length; i += 3) t += game[i]; return t / (game.length / 3); });
      const app = AIR_ROOFS[cls].map((v) => v * airRoofShade(b.seed));
      const miss = Math.max(...mean.map((v, k) => Math.abs(v - app[k]) / app[k]));
      roofCases.push({ id: b.id, seed: +b.seed.toFixed(5), finish: cls, game: mean.map((v) => +v.toFixed(4)), app: app.map((v) => +v.toFixed(4)), miss: +miss.toFixed(4) });
      console.log(`city-air roof check ${b.id} (finish ${cls}): game ${mean.map((v) => v.toFixed(4))} app ${app.map((v) => v.toFixed(4))}, ${(miss * 100).toFixed(1)}%`);
    }
    const roofWorst = Math.max(...roofCases.map((c) => c.miss));
    if (roofCases.length !== AIR_ROOFS.length || !(roofWorst <= AIR_ROOF_TOLERANCE)) throw new Error(`the roofs' carried finishes are ${roofWorst} off the game's city-air shader (over ${AIR_ROOF_TOLERANCE}) or a finish has no building: has fcAirRoof changed?`);
    const record = {
      format: FACADES_FORMAT, formatVersion: FACADES_FORMAT_VERSION,
      inputs: facadeInputs(),
      source: 'src/render/materials.ts createSharedMaterials().building (waterfront/city/surface.js createCityMaterials), with facade-textures.ts loadFacadeTextures and window-atlas.ts loadWindowAtlas, as waterfront/city.js draws the city',
      ppm: FACADE_PPM, halfPictures: ['glow', 'mr'], eye: EYE.map((v) => +v.toFixed(6)), groundEye: GROUND_EYE.map((v) => +v.toFixed(6)), look, fog, shaderEdits: SHADER_EDITS,
      wallM2: total, folds, styles: out,
      air: { source: 'waterfront/city-air/shaders.js installCityAir (fcAirWall), as waterfront/city.js createCityAir wraps the building material', tolerance: AIR_TOLERANCE, worst: airWorst, cases: airCases,
        roofs: { tolerance: AIR_ROOF_TOLERANCE, worst: roofWorst, cases: roofCases } },
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readFacades() {
  if (!existsSync(FACADES_FILE)) return null;
  const record = JSON.parse(readFileSync(FACADES_FILE, 'utf8'));
  const files = new Map();
  for (const s of record.styles) for (const piece of Object.values(s.pieces)) for (const info of Object.values(piece.files)) {
    const url = new URL(info.file, FACADES_DIR);
    if (!existsSync(url)) throw new Error(`facades: ${info.file} is missing (run node ${TOOL})`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`facades: ${info.file} is not the picture its record names (run node ${TOOL})`);
    files.set(info.file, bytes);
  }
  return { record, files };
}

/** Why the committed pictures are stale, or null when they are what the game's building material makes now. */
export function facadesStale() {
  let got;
  try { got = readFacades(); } catch (e) { return e.message; }
  if (!got) return 'no pictures yet';
  if (got.record.format !== FACADES_FORMAT || got.record.formatVersion !== FACADES_FORMAT_VERSION) return 'another format';
  const now = facadeInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? ` and ${changed.length - 6} more` : ''}`;
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = facadesStale();
    if (why) { console.error(`The buildings' facade pictures are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`The buildings' facade pictures are up to date (${readFacades().record.styles.length} looks)`);
  } else {
    const started = Date.now();
    const onlyArg = process.argv.find((a) => a.startsWith('--only='));
    const { record, files } = await captureFacades({ only: onlyArg ? onlyArg.slice(7).split(',') : null });
    if (onlyArg) {
      mkdirSync('/tmp/facades', { recursive: true });
      for (const [name, bytes] of files) writeFileSync(`/tmp/facades/${name}`, bytes);
      console.log(`wrote ${files.size} pictures to /tmp/facades (--only: the committed set is untouched)`);
    } else {
      if (existsSync(FACADES_DIR)) rmSync(FACADES_DIR, { recursive: true });
      mkdirSync(FACADES_DIR, { recursive: true });
      for (const [name, bytes] of files) writeFileSync(new URL(name, FACADES_DIR), bytes);
      writeFileSync(FACADES_FILE, JSON.stringify(record, null, 2) + '\n');
      console.log(`wrote ${files.size} pictures and ${fileURLToPath(FACADES_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    }
  }
}
