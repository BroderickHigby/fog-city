// The sky the app's dome wears, as the web game's own sky shader draws it in the look's day.
//
// The game draws its sky with a shader of its own (waterfront/art/sky.js, made by atmosphere.js
// createAtmosphere from the drive weather's preset): the sky's gradient, the sun's glow and disc,
// two cloud layers and the marine bank outside the Gate, tone-mapped, then the horizon band blended
// into the fog's colour. Before the atmosphere is made, the look lays its time of day over the
// presets (look/index.js, look/day.js applyDay: the clear look's 16:30 sun, compass 264.6, 43.7
// degrees up, and the bay's deep colour), so the game's afternoon sun is not the raw preset's. The
// fog's colour follows the camera (atmosphere.js updateFogColour: the horizon's radiance across the
// view, round the way the camera looks).
//
// This renders that shader, in Chromium, into a picture round the whole sky: u = 0.5 + compass
// azimuth / 2 pi, v = 0.5 + elevation / pi (the mapping the app's dome reads, SceneAssembly.skyDome).
// Two changes to the game's shader text (SHADER_EDITS): each pixel's direction comes from its place
// in the picture, and the horizon band blends into the fog colour the game shows when looking that
// way (FOG_VIEW: the game's camera, its colour worked out by the game's own updateFogColour for each
// column). Everything else is the game's, in its drive weather and default look level.
//
// The picture is committed in visionos/FogCityVision/Resources/Sky with a record (sky.json);
// `--check` holds it to the game's files without a browser.
//
//   node visionos/tools/capture-sky.mjs           render and write the picture and the record (about 20 s)
//   node visionos/tools/capture-sky.mjs --check   exit 1 if the game's sky, look or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';

const root = new URL('../../', import.meta.url);
export const SKY_DIR = new URL('visionos/FogCityVision/Resources/Sky/', root);
export const SKY_FILE = new URL('sky.json', SKY_DIR);
/** The picture's name: the app finds it in its bundle by this name (project.yml lists it). */
export const SKY_PICTURE = 'VisionSky.jpg';
/** Where the scene points the app at it, from the repo's root. */
export const SKY_IMAGE = `visionos/FogCityVision/Resources/Sky/${SKY_PICTURE}`;
export const SKY_FORMAT = 'fog-city-vision-sky';
export const SKY_FORMAT_VERSION = 1;
const TOOL = 'visionos/tools/capture-sky.mjs';
/** The picture's size: 11.4 pixels a degree round the horizon. */
export const SKY_SIZE = Object.freeze({ width: 4096, height: 2048 });
export const JPEG_QUALITY = 0.95;
/** The look level the game draws by default (look/settings.js DEFAULT_LOOK_LEVEL). */
export const LOOK_LEVEL = 'high';
/**
 * The camera whose view the fog colour is worked out for: the game's drive camera's field and a
 * wide screen (main.js), one column of fog colours for each of `columns` compass headings.
 */
export const FOG_VIEW = Object.freeze({ fov: 56, aspect: 16 / 9, columns: 1024 });
export const SHADER_EDITS = Object.freeze({
  direction: ['vec3 d = normalize(vDir);', 'float lng = (panorama.x - 0.5) * 2.0 * PI; float lat = (panorama.y - 0.5) * PI; vec3 d = vec3(sin(lng) * cos(lat), sin(lat), -cos(lng) * cos(lat));'],
  fog: ['gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - smoothstep(uBand.x, uBand.y, d.y));', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, texture2D(uFogRing, vec2(panorama.x, 0.5)).rgb, 1.0 - smoothstep(uBand.x, uBand.y, d.y));'],
});
const SOURCES = Object.freeze([
  'waterfront/art/sky.js', 'waterfront/art/starlight.js', 'waterfront/art/noise.js', 'waterfront/art/presets.js', 'waterfront/art/tonemap.js',
  'waterfront/atmosphere.js', 'waterfront/look/air.js', 'waterfront/look/settings.js', 'waterfront/look/day.js', 'waterfront/look/sun.js',
  'visionos/tools/landforms-entry.mjs', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Hashes of everything the picture depends on. */
export function skyInputs() {
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  out.weather = DRIVE_WEATHER;
  return out;
}

/** The look's sun and water for the drive weather, as look/index.js lays them over the presets before the atmosphere is made. */
export async function skyDay(weather = DRIVE_WEATHER, level = LOOK_LEVEL) {
  const { applyDay } = await import('../../waterfront/look/day.js');
  const { PRESETS } = await import('../../waterfront/art/presets.js');
  const { lookSettings } = await import('../../waterfront/look/settings.js');
  const presets = structuredClone(PRESETS);
  const day = applyDay(presets, lookSettings(level).day, {});
  const p = presets[weather];
  return { day: day[weather] ?? null, sun: p.sun, water: p.water, hemi: p.hemi, envIntensity: p.envIntensity, fog: p.fog };
}

// ---- the page's side (each runs in Chromium) --------------------------------------------------

async function pageSky({ weather, level, edits, size, view }) {
  const B = window.__landBake, { T } = B;
  const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true, antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(size.width, size.height, false);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);
  const scene = new T.Scene();
  const look = B.lookSettings(level);
  const day = B.applyDay(B.PRESETS, look.day, {});
  const atmosphere = B.createAtmosphere(scene, renderer, { environment: false, landforms: false });
  atmosphere.setWeather(weather, { instant: true });
  B.installAir(scene).set(B.airLook(look, weather));
  // look/index.js applyLight: the weather's haze on the fog's density
  scene.fog.density *= B.weatherLook(look, weather).haze;
  // the fog's colour the game shows looking each way round the compass (atmosphere.js update -> updateFogColour)
  const camera = new T.PerspectiveCamera(view.fov, view.aspect, 0.5, 14000);
  const ring = new Float32Array(view.columns * 4);
  for (let i = 0; i < view.columns; i++) {
    const az = ((i + 0.5) / view.columns - 0.5) * 2 * Math.PI;
    camera.position.set(0, 3, 0);
    camera.lookAt(Math.sin(az), 3, -Math.cos(az));
    camera.updateMatrixWorld();
    atmosphere.update(0, camera, 0);
    ring.set([scene.fog.color.r, scene.fog.color.g, scene.fog.color.b, 1], i * 4);
  }
  const fogRing = new T.DataTexture(ring, view.columns, 1, T.RGBAFormat, T.FloatType);
  fogRing.wrapS = T.RepeatWrapping;
  fogRing.magFilter = fogRing.minFilter = T.NearestFilter;
  fogRing.needsUpdate = true;
  const sun = B.PRESETS[weather].sun;
  const sky = scene.getObjectByName('atmosphere-sky');
  if (!sky) throw new Error('no atmosphere-sky in the game\'s atmosphere');
  const base = sky.material;
  for (const [from] of Object.values(edits)) if (!base.fragmentShader.includes(from)) throw new Error(`sky fragment shader: no "${from}"`);
  const material = new T.ShaderMaterial({
    name: 'fc-sky-capture',
    uniforms: { ...base.uniforms, uFogRing: { value: fogRing } },
    defines: { ...base.defines },
    vertexShader: 'varying vec3 vDir; varying vec2 panorama; void main() { panorama = uv; vDir = vec3(0.0); gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'varying vec2 panorama;\nuniform sampler2D uFogRing;\n' + base.fragmentShader.replace(edits.direction[0], edits.direction[1]).replace(edits.fog[0], edits.fog[1]),
    fog: base.fog, dithering: base.dithering, side: T.DoubleSide, depthTest: false, depthWrite: false,
  });
  const out = new T.Scene();
  out.fog = scene.fog;
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  plane.frustumCulled = false; // (it covers the picture whatever the camera)
  out.add(plane);
  renderer.render(out, camera);
  // (a few of the rendered pixels, straight from the drawing buffer: the zenith, the sun, the horizon north and west)
  const gl = renderer.getContext(), probe = {};
  const at = (az, el) => [Math.min(size.width - 1, Math.floor((0.5 + az / 360) * size.width)), Math.min(size.height - 1, Math.floor((0.5 + el / 180) * size.height))];
  for (const [name, az, el] of [['zenith', 0, 89.9], ['sun', sun.azimuth > 180 ? sun.azimuth - 360 : sun.azimuth, sun.elevation], ['north', 0, 2], ['west', -90, 2]]) {
    const [x, y] = at(az, el), px = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    probe[name] = Array.from(px.slice(0, 3));
  }
  const url = renderer.domElement.toDataURL('image/jpeg', size.quality);
  const pick = (i) => [ring[i * 4], ring[i * 4 + 1], ring[i * 4 + 2]].map((v) => +v.toFixed(6));
  return {
    jpeg: url.slice(url.indexOf(',') + 1), probe, day: day[weather] ?? null,
    sun: { azimuth: sun.azimuth, elevation: sun.elevation, color: sun.color, intensity: sun.intensity },
    fogDensity: scene.fog.density, dithering: Boolean(base.dithering),
    fogRing: { north: pick(Math.floor(view.columns / 2)), east: pick(Math.floor(view.columns * 3 / 4)), south: pick(0), west: pick(Math.floor(view.columns / 4)) },
  };
}

// ---- capture -----------------------------------------------------------------------------------

export async function captureSky() {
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
    // (a shader the page cannot compile is only said on its console)
    page.on('console', (m) => { if (m.type() === 'error' || /THREE\.WebGLProgram/.test(m.text())) errors.push(m.text().slice(0, 2000)); });
    const origin = host.resolvedUrls.local[0];
    await page.route(`${origin}sky-bake`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fog City sky bake</title>' }));
    await page.goto(`${origin}sky-bake`);
    await page.evaluate(() => import('/visionos/tools/landforms-entry.mjs'));
    const got = await page.evaluate(pageSky, { weather: DRIVE_WEATHER, level: LOOK_LEVEL, edits: SHADER_EDITS, size: { ...SKY_SIZE, quality: JPEG_QUALITY }, view: FOG_VIEW });
    if (errors.length) throw new Error(errors.join('\n'));
    const bytes = Buffer.from(got.jpeg, 'base64');
    const node = await skyDay();
    if (JSON.stringify(node.day) !== JSON.stringify(got.day)) throw new Error(`the page's day ${JSON.stringify(got.day)} is not Node's ${JSON.stringify(node.day)}`);
    const record = {
      format: SKY_FORMAT, formatVersion: SKY_FORMAT_VERSION,
      inputs: skyInputs(),
      source: 'waterfront/art/sky.js (atmosphere.js createAtmosphere), with look/day.js applyDay and look/air.js installAir, as waterfront/main.js draws the sky',
      weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, day: got.day, sun: got.sun, fogDensity: got.fogDensity, dithering: got.dithering,
      fogView: FOG_VIEW, fogRing: got.fogRing, probe: got.probe, shaderEdits: SHADER_EDITS,
      mapping: 'u = 0.5 + compass azimuth / 2 pi, v = 0.5 + elevation / pi (top row the zenith)',
      ...SKY_SIZE, file: SKY_PICTURE, sha256: sha(bytes),
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, bytes };
  } finally {
    await browser.close();
    await host.close();
  }
}

/** The committed record and picture, checked against each other; null when there is none. */
export function readSky() {
  if (!existsSync(SKY_FILE)) return null;
  const record = JSON.parse(readFileSync(SKY_FILE, 'utf8'));
  const url = new URL(record.file, SKY_DIR);
  if (!existsSync(url)) throw new Error(`sky: ${record.file} is missing (run node ${TOOL})`);
  const bytes = readFileSync(url);
  if (sha(bytes) !== record.sha256) throw new Error(`sky: ${record.file} is not the picture its record names (run node ${TOOL})`);
  return { record, bytes };
}

/** Why the committed picture is stale, or null when it is what the game's sky shader makes now. */
export function skyStale() {
  let got;
  try { got = readSky(); } catch (e) { return e.message; }
  if (!got) return 'no picture yet';
  if (got.record.format !== SKY_FORMAT || got.record.formatVersion !== SKY_FORMAT_VERSION) return 'another format';
  const now = skyInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? ` and ${changed.length - 6} more` : ''}`;
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = skyStale();
    if (why) { console.error(`The sky's picture is stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`The sky's picture is up to date (${readSky().record.file})`);
  } else {
    const started = Date.now();
    const { record, bytes } = await captureSky();
    mkdirSync(SKY_DIR, { recursive: true });
    writeFileSync(new URL(record.file, SKY_DIR), bytes);
    writeFileSync(SKY_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${record.file} (${record.width} x ${record.height}, ${(bytes.length / 1e6).toFixed(1)} MB) and sky.json in ${((Date.now() - started) / 1000).toFixed(0)} s; sun at ${record.sun.azimuth}, ${record.sun.elevation}`);
  }
}
