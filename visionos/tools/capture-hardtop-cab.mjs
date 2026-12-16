// The hard-top taxi as the web game builds it, for the race's rival who drives one (Moss: model
// 'taxi-sedan', which race/field-game.js hands to main.js's rivalView, and that to vehicle.js
// createCab(scene, renderer, false, null): waterfront/assets/cab/cab.glb with the roof sign and
// the taxi's lamps and fleet numbers). Most of that is browser code (the sign's lettered faces and
// the fleet numbers are painted on canvases, the numbers are decals cut from the body's paint), so
// it is taken from the game's own code in a browser rather than built again here: cab.glb is
// loaded with three's glTF loader, createCab's own lines (the paint's finish, the glass, the
// headlamp optics, the roof sign and createTaxiLighting) are run from vehicle.js's source text as
// it stands, the lamps are set as the game sets them in the clear afternoon under way (the roof
// light lit for hire, no brake), and the model is written out again by three's glTF exporter,
// committed as visionos/FogCityVision/Resources/RaceArt/hardtop-cab.glb with a record
// (hardtop-cab.json) of what it was made from. export-scene.mjs reads it as it reads a fleet model
// and paints it in the rival's colour, as the game's setPaint does.
//
// Not carried (shader and run-time parts the exporter cannot write): the lenses' bulb pattern
// (taxi-lighting/lens.js patches the shader), the glass's edge reflection (cab-glass.js likewise),
// the lamps' glow sprites, the spill and beam lights, and the decals' polygon offset (export-scene
// lifts the numbers off the paint instead).
//
//   node visionos/tools/capture-hardtop-cab.mjs           capture and write the model and the record
//   node visionos/tools/capture-hardtop-cab.mjs --check   exit 1 if the game's cab, its code or the model changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const HARDTOP_DIR = new URL('visionos/FogCityVision/Resources/RaceArt/', root);
export const HARDTOP_MODEL = new URL('hardtop-cab.glb', HARDTOP_DIR);
export const HARDTOP_FILE = new URL('hardtop-cab.json', HARDTOP_DIR);
export const HARDTOP_FORMAT = 'fog-city-vision-hardtop-cab';
export const HARDTOP_FORMAT_VERSION = 1;
/** The weather the model's lamps are set for: the clear afternoon the app draws. */
export const HARDTOP_WEATHER = 'clear';
const CAB = 'waterfront/assets/cab/cab.glb';
const VEHICLE = 'waterfront/vehicle.js';
const CODE = ['waterfront/taxi-lighting/index.js', 'waterfront/taxi-lighting/sign.js', 'waterfront/taxi-lighting/lens.js', 'waterfront/taxi-lighting/glow.js',
  'waterfront/taxi-lighting/conditions.mjs', 'waterfront/cab-glass.js'];
const TOOLS = ['visionos/tools/capture-hardtop-cab.mjs', 'visionos/tools/hardtop-cab-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/**
 * vehicle.js's own lines for a hard-top cab: taxiSign (a function the module keeps to itself), and
 * createCab from its paint list to its createTaxiLighting call (the paint's finish, the glass, the
 * headlamps' optics, the sign on the roof, the lamps).
 */
export function cabSource() {
  const text = read(VEHICLE);
  const signFrom = text.indexOf('function taxiSign() {');
  const signTo = signFrom < 0 ? -1 : text.indexOf('\n}\n', signFrom);
  const cab = text.indexOf('export async function createCab(');
  const from = text.indexOf('  const paints = [];\n', cab);
  const last = '  const lighting = createTaxiLighting({ model, body, sign, occupants });\n';
  const to = text.indexOf(last, from);
  if (signFrom < 0 || signTo < 0 || cab < 0 || from < 0 || to < 0) throw new Error(`${VEHICLE}: taxiSign or createCab's cab lines not found (the game's cab changed: update capture-hardtop-cab.mjs)`);
  return { sign: text.slice(signFrom, signTo + 2), block: text.slice(from, to + last.length) };
}

/** What the model is made from: the game's cab model, vehicle.js's lines, the lamps' and glass's code, the weather, and this tool. */
export function hardtopInputs() {
  const source = cabSource();
  return {
    [CAB]: sha(readFileSync(new URL(CAB, root))),
    [`${VEHICLE} createCab`]: sha(source.sign + '\n' + source.block),
    ...Object.fromEntries(CODE.map((c) => [c, sha(read(c))])),
    weather: HARDTOP_WEATHER,
    ...Object.fromEntries(TOOLS.map((t) => [t, sha(read(t))])),
  };
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root),
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/hardtop-cab-entry.mjs', root)), name: 'FogCityHardtop', formats: ['iife'], fileName: () => 'hardtop.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
async function pageBuild({ glb, sign, block, weather }) {
  const { T, GLTFLoader, GLTFExporter, createTaxiLighting, setLampWeather, finishGlass, fitHeadlight } = window.FogCityHardtop;
  const bytes = Uint8Array.from(atob(glb), (c) => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  const model = gltf.scene;
  const body = new T.Group();
  body.add(model);
  setLampWeather(weather);
  // createCab(scene, renderer, false, null) for a rival: no sports ride, a hard top, no renderer here, no occupants
  const cabNode = model.getObjectByName('cab');
  const build = new Function('T', 'model', 'body', 'cabNode', 'ride', 'convertible', 'renderer', 'occupants', 'finishGlass', 'fitHeadlight', 'createTaxiLighting',
    `${sign}\nconst headlights = [];\n${block}\nreturn { paints, sign, lighting, headlights, roof };`);
  const made = build(T, model, body, cabNode, null, false, null, null, finishGlass, fitHeadlight, createTaxiLighting);
  // (the lamps as cabTargets sets them in this weather, under way with no brake, for hire: settled)
  made.lighting.update({ speed: 10 }, false, 10);
  const lamps = made.lighting.info();
  // the roof sign into the model's own frame (the model stands at the body's origin)
  model.attach(made.sign);
  const facts = {
    paints: made.paints.length, headlights: made.headlights.length, roof: made.roof,
    sign: { position: made.sign.position.toArray(), faces: [made.sign.material].flat().length },
    lamps: { weather: lamps.weather, levels: lamps.levels, hired: lamps.hired, decals: lamps.decals, tailIntensity: lamps.tailIntensity, glows: lamps.glows.length },
    decals: [], materials: {},
  };
  model.traverse((o) => {
    if (o.name === 'fleet-number') facts.decals.push({ triangles: o.geometry.attributes.position.count / 3, transparent: o.material.transparent, polygonOffset: o.material.polygonOffset });
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) {
      const key = m.name || (m.map ? `(pictured ${m.map.image?.width}x${m.map.image?.height})` : `(plain #${m.color.getHexString()})`);
      facts.materials[key] = { emissive: '#' + (m.emissive?.getHexString() ?? '000000'), emissiveIntensity: m.emissiveIntensity ?? 0, opacity: m.opacity, transparent: m.transparent };
    }
  });
  const out = await new GLTFExporter().parseAsync(model, { binary: true });
  const data = new Uint8Array(out);
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { glb: btoa(binary), facts };
}

export async function captureHardtopCab({ log = console.log } = {}) {
  const source = cabSource();
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // (a page with an origin: the game's quality settings write the page's address at load; nothing else is served)
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'game.test' && url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>hard-top cab</title>', contentType: 'text/html' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ content: code });
    const got = await page.evaluate(pageBuild, { glb: readFileSync(new URL(CAB, root)).toString('base64'), sign: source.sign, block: source.block, weather: HARDTOP_WEATHER });
    const bytes = Buffer.from(got.glb, 'base64'), f = got.facts;
    // The model must be what the game means: one paint, the sign on the roof with its six faces, the
    // three fleet numbers, the lamps in the clear afternoon (tails dark, the roof light at its day level).
    if (f.paints < 1 || f.sign.faces !== 6 || f.decals.length !== 3 || f.lamps.weather !== HARDTOP_WEATHER || f.lamps.levels.brake !== 0 || f.lamps.hired !== false)
      throw new Error(`the hard-top cab did not build as the game builds it (${JSON.stringify(f)})`);
    const record = {
      format: HARDTOP_FORMAT, formatVersion: HARDTOP_FORMAT_VERSION,
      inputs: hardtopInputs(),
      model: { file: 'hardtop-cab.glb', sha256: sha(bytes), bytes: bytes.length },
      ...f,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    log(`captured the hard-top cab (${bytes.length} bytes, ${f.decals.length} fleet numbers) with ${record.capturedWith.browser}`);
    return { record, bytes };
  } finally {
    await browser.close();
  }
}

/** The committed record and model, checked against each other; null when there is none. */
export function readHardtopCab() {
  if (!existsSync(HARDTOP_FILE)) return null;
  const record = JSON.parse(readFileSync(HARDTOP_FILE, 'utf8'));
  if (!existsSync(HARDTOP_MODEL)) throw new Error('hard-top cab: hardtop-cab.glb is missing (run node visionos/tools/capture-hardtop-cab.mjs)');
  const bytes = readFileSync(HARDTOP_MODEL);
  if (sha(bytes) !== record.model.sha256) throw new Error('hard-top cab: hardtop-cab.glb is not the model its record names (run node visionos/tools/capture-hardtop-cab.mjs)');
  return { record, bytes };
}

/** Why the committed model is stale, or null when it is what the game's code makes now. */
export function hardtopCabStale() {
  let made;
  try { made = readHardtopCab(); } catch (e) { return e.message; }
  if (!made) return 'no hard-top cab yet';
  if (made.record.format !== HARDTOP_FORMAT || made.record.formatVersion !== HARDTOP_FORMAT_VERSION) return 'another format';
  const now = hardtopInputs();
  const changed = Object.keys({ ...now, ...made.record.inputs }).filter((k) => now[k] !== made.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = hardtopCabStale();
    if (why) { console.error(`the hard-top cab is stale (${why}): run node visionos/tools/capture-hardtop-cab.mjs`); process.exit(1); }
    console.log(`the hard-top cab is up to date (${readHardtopCab().record.model.bytes} bytes)`);
  } else {
    const { record, bytes } = await captureHardtopCab();
    mkdirSync(HARDTOP_DIR, { recursive: true });
    writeFileSync(HARDTOP_MODEL, bytes);
    writeFileSync(HARDTOP_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(HARDTOP_MODEL)}`);
  }
}
