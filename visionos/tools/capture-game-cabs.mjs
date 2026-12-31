// The race's two rival cars that the web game builds as cabs rather than drawing from the street
// fleet, taken from the game's own code in a browser rather than built again here:
//  - Moss's hard-top taxi (model 'taxi-sedan', which race/field-game.js hands to main.js's
//    rivalView, and that to vehicle.js createCab(scene, renderer, false, null): cab.glb with the
//    roof sign and the taxi's lamps and fleet numbers);
//  - Dax's Riptide Spider (race/index.js draws him apart from the field, with its createView: main.js
//    loadCab(true, 'riptide-spider'), vehicle.js createCab with that sports ride, SPORTS_RIDES).
// Most of that is browser code (the sign's lettered faces and the fleet numbers are painted on
// canvases, the numbers are decals cut from the body's paint, the lamps' lenses are cloned and
// coloured), so each model is loaded with three's glTF loader, createCab's own lines (the paint's
// finish, the glass, the headlamp optics, the roof sign and createTaxiLighting) are run from
// vehicle.js's source text as it stands, the lamps are set as the game sets them in the clear
// afternoon under way (no brake; the taxi's roof light lit for hire), and the model is written
// out again by three's glTF exporter, committed in visionos/FogCityVision/Resources/RaceArt/ with
// a record (<name>.json) of what it was made from. export-scene.mjs reads each as it reads a fleet
// model and paints it in the driver's colour, as the game's setPaint does.
//
// A model's own pictures are the game's files: the exporter would encode them again, so each is
// written as a one-pixel stand-in named `game-image:<n>` (its place among the game model's
// images), and readGameCab hands back the game's own bytes for it. The pictures the game paints at
// run time (the roof sign's faces, the fleet numbers) are written whole.
//
// Not carried (shader and run-time parts the exporter cannot write): the lenses' bulb pattern
// (taxi-lighting/lens.js patches the shader), the glass's edge reflection (cab-glass.js likewise),
// the lamps' glow sprites, the spill and beam lights, and the decals' polygon offset (export-scene
// lifts the numbers off the paint instead).
//
//   node visionos/tools/capture-game-cabs.mjs           capture and write the models and their records
//   node visionos/tools/capture-game-cabs.mjs --check   exit 1 if a game cab, its code or a model changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const CABS_DIR = new URL('visionos/FogCityVision/Resources/RaceArt/', root);
export const CAB_FORMAT = 'fog-city-vision-game-cab';
export const CAB_FORMAT_VERSION = 1;
/** The weather the models' lamps are set for: the clear afternoon the app draws. */
export const CAB_WEATHER = 'clear';
/**
 * The cars, by the ride vehicle.js builds (null: the taxi), and the name of their files. `convertible`
 * is createCab's argument (a sports ride is always open).
 */
export const GAME_CABS = Object.freeze({
  hardtop: Object.freeze({ ride: null, convertible: false, name: 'hardtop-cab', who: "Moss's hard-top taxi" }),
  'riptide-spider': Object.freeze({ ride: 'riptide-spider', convertible: true, name: 'riptide-spider-ride', who: "Dax's Riptide Spider" }),
});
/** The committed model of a car, from the repository's root. */
export const gameCabPath = (car) => `visionos/FogCityVision/Resources/RaceArt/${GAME_CABS[car].name}.glb`;
const VEHICLE = 'waterfront/vehicle.js';
const CODE = ['waterfront/taxi-lighting/index.js', 'waterfront/taxi-lighting/sign.js', 'waterfront/taxi-lighting/lens.js', 'waterfront/taxi-lighting/glow.js',
  'waterfront/taxi-lighting/conditions.mjs', 'waterfront/cab-glass.js'];
const TOOLS = ['visionos/tools/capture-game-cabs.mjs', 'visionos/tools/game-cabs-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/**
 * vehicle.js's own lines for a cab: taxiSign (a function the module keeps to itself), and createCab
 * from its paint list to its createTaxiLighting call (the paint's finish, the glass, the headlamps'
 * optics, the sign on the roof of a hard top, the lamps).
 */
export function cabSource() {
  const text = read(VEHICLE);
  const signFrom = text.indexOf('function taxiSign() {');
  const signTo = signFrom < 0 ? -1 : text.indexOf('\n}\n', signFrom);
  const cab = text.indexOf('export async function createCab(');
  const from = text.indexOf('  const paints = [];\n', cab);
  const last = '  const lighting = createTaxiLighting({ model, body, sign, occupants });\n';
  const to = text.indexOf(last, from);
  if (signFrom < 0 || signTo < 0 || cab < 0 || from < 0 || to < 0) throw new Error(`${VEHICLE}: taxiSign or createCab's cab lines not found (the game's cab changed: update capture-game-cabs.mjs)`);
  return { sign: text.slice(signFrom, signTo + 2), block: text.slice(from, to + last.length) };
}

/**
 * The car's model file and, for a sports ride, its entry in vehicle.js SPORTS_RIDES as the game writes
 * it (evaluated with the module's address standing for import.meta.url): the hard top's is the
 * file vehicle.js imports as cabUrl.
 */
export function cabModel(car) {
  const text = read(VEHICLE), { ride } = GAME_CABS[car];
  if (!ride) {
    const file = /^import cabUrl from '\.\/(assets\/cab\/[\w.-]+\.glb)\?url';$/m.exec(text)?.[1];
    if (!file) throw new Error(`${VEHICLE}: the hard top's model (cabUrl) not found (update capture-game-cabs.mjs)`);
    return { file: `waterfront/${file}`, ride: null, literal: null };
  }
  const table = text.indexOf('export const SPORTS_RIDES = {');
  const from = text.indexOf(`  '${ride}': {`, table), to = from < 0 ? -1 : text.indexOf('\n  },', from);
  if (table < 0 || from < 0 || to < 0) throw new Error(`${VEHICLE}: SPORTS_RIDES['${ride}'] not found (update capture-game-cabs.mjs)`);
  const literal = text.slice(from, to + 4);
  const entry = new Function('URL', `return ${literal.slice(literal.indexOf('{')).replace(/import\.meta\.url/g, JSON.stringify(new URL(VEHICLE, 'http://game.test/').href))};`)(URL);
  const file = new URL(entry.url).pathname.slice(1);
  if (!existsSync(new URL(file, root))) throw new Error(`${VEHICLE}: SPORTS_RIDES['${ride}'] names ${file}, which is not there`);
  return { file, ride: entry, literal };
}

/** What a car's model is made from: the game's model, vehicle.js's lines, the lamps' and glass's code, the weather, and this tool. */
export function cabInputs(car) {
  const source = cabSource(), model = cabModel(car);
  return {
    [model.file]: sha(readFileSync(new URL(model.file, root))),
    [`${VEHICLE} createCab`]: sha(source.sign + '\n' + source.block),
    ...(model.literal ? { [`${VEHICLE} SPORTS_RIDES.${GAME_CABS[car].ride}`]: sha(model.literal) } : {}),
    ...Object.fromEntries(CODE.map((c) => [c, sha(read(c))])),
    weather: CAB_WEATHER,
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
      lib: { entry: fileURLToPath(new URL('visionos/tools/game-cabs-entry.mjs', root)), name: 'FogCityGameCabs', formats: ['iife'], fileName: () => 'game-cabs.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
async function pageBuild({ glb, sign, block, weather, ride, convertible }) {
  const { T, GLTFLoader, GLTFExporter, createTaxiLighting, setLampWeather, finishGlass, fitHeadlight } = window.FogCityGameCabs;
  const bytes = Uint8Array.from(atob(glb), (c) => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  const model = gltf.scene;
  const body = new T.Group();
  body.add(model);
  setLampWeather(weather);
  // createCab(scene, renderer, convertible, rideId) for a rival: no renderer here, no occupants
  const cabNode = model.getObjectByName('cab');
  // (the paint's marks, dents and street reflections, since Dec 24, are its shader's alone, car-finish/street-shine.js and
  // wrecks/dent-shader.js: they change no value the export writes, so they stand in here as doing nothing; so, since Dec 30,
  // the live street mirrored in the glass, brightwork, rims and trim, street-shine.js liveMirror, and the body's shade where
  // less sky reaches it, car-finish/body-shade.js: a vertex attribute worked out in the page and read by a shader patch
  // (bodyShade), which RealityKit's materials cannot read: README, known gaps)
  const shaderOnly = { createScuffs: () => ({ list: [] }), SCUFFS: 6, scuffUniforms: () => ({}), createDents: () => ({ list: [] }), dentUniforms: () => ({}), dentPaint: (m) => m, streetShine: (m) => m,
    liveMirror: (m) => m, MIRRORS: {}, bodyShadeOn: false, shadeCar: async () => 0, bodyShade: (m) => m, SHADED: new Set(), url: null };
  const build = new Function('T', 'model', 'body', 'cabNode', 'ride', 'convertible', 'renderer', 'occupants', 'finishGlass', 'fitHeadlight', 'createTaxiLighting', ...Object.keys(shaderOnly),
    `${sign}\nconst headlights = [];\n${block}\nreturn { paints, sign, lighting, headlights, roof };`);
  const made = build(T, model, body, cabNode, ride, convertible, null, null, finishGlass, fitHeadlight, createTaxiLighting, ...Object.values(shaderOnly));
  // The lenses the game lights as the car brakes or backs (taxi-lighting/index.js: each its own
  // material, its glow `emissiveIntensity` set by apply() from the lamps' levels), each read at its
  // lamp's full level, with no lamp lit, and at a level between (one 20 ms step from dark: a filament
  // part of the way up, an LED stop bank there at once), so the export can check the glow is the
  // full glow times the level. (lighting.update(c, brake, dt): the levels cabTargets sets, settled.)
  const lensMeshes = [];
  model.traverse((o) => { if (o.isMesh && !Array.isArray(o.material) && /^light_(taillight|stop_cells|stop_centre|reverse)$/.test(o.material.name)) lensMeshes.push(o); });
  const glowNow = () => lensMeshes.map((o) => o.material.emissiveIntensity);
  // The lamps' flares (glow.js: one point a lens section, each in the body's frame, where the model
  // stands at the origin, already 2 cm out along its lamp's normal), their levels read at the same
  // moments as the lenses' glows from the points' own `lampLevel` (apply() sets each by its lamp).
  const roles = made.lighting.info().glows, points = made.lighting.glow.geometry.attributes;
  const flareLevels = () => roles.map((_, i) => points.lampLevel.getX(i));
  // (a step this long leaves each level at its target to the bit: the filament's exp underflows)
  const settle = (speed, brake) => made.lighting.update({ speed }, brake, 1e6);
  settle(10, true);
  const braked = glowNow(), flareBraked = flareLevels();
  settle(-1, false);
  const backing = glowNow(), flareBacking = flareLevels();
  settle(10, false);
  const dark = glowNow(), flareDark = flareLevels();
  made.lighting.update({ speed: 10 }, true, .02);
  const partBrake = { level: made.lighting.info().levels.brake, glow: glowNow(), flares: flareLevels() };
  settle(10, false);
  made.lighting.update({ speed: -1 }, false, .02);
  const partBack = { level: made.lighting.info().levels.reverse, glow: glowNow(), flares: flareLevels() };
  const xyz = (a, i) => [a.getX(i), a.getY(i), a.getZ(i)];
  const flares = roles.map((lamp, i) => ({
    lamp, at: xyz(points.position, i), normal: xyz(points.lampNormal, i), colour: xyz(points.lampColor, i), size: points.lampSize.getX(i),
    dark: flareDark[i], brake: flareBraked[i], reverse: flareBacking[i], partBrake: partBrake.flares[i], partBack: partBack.flares[i],
  }));
  const named = new Map();
  model.traverse((o) => named.set(o.name, (named.get(o.name) ?? 0) + 1));
  const lenses = lensMeshes.map((o, i) => ({
    node: o.name, nodes: named.get(o.name), material: o.material.name, emissive: '#' + o.material.emissive.getHexString(),
    brake: braked[i], reverse: backing[i], dark: dark[i], partBrake: partBrake.glow[i], partBack: partBack.glow[i],
  }));
  // (the lamps as cabTargets sets them in this weather, under way with no brake, for hire: settled)
  settle(10, false);
  const lamps = made.lighting.info();
  // the roof sign into the model's own frame (the model stands at the body's origin)
  if (made.sign) model.attach(made.sign);
  // (the run-time lights, the LED banks' spill under the bumper: not a part of the model)
  const lights = [];
  model.traverse((o) => { if (o.isLight) lights.push(o); });
  for (const light of lights) { light.target?.removeFromParent(); light.removeFromParent(); }
  // each picture as a one-pixel stand-in named by its place among the game model's images
  const sourceOf = new Map(), stands = new Map();
  for (let i = 0; i < (gltf.parser.json.textures ?? []).length; i++) sourceOf.set((await gltf.parser.getDependency('texture', i)).source, gltf.parser.json.textures[i].source);
  const facts = {
    ride: ride?.name ?? null, convertible,
    paints: made.paints.length, headlights: made.headlights.length, roof: made.roof,
    sign: made.sign ? { position: made.sign.position.toArray(), faces: [made.sign.material].flat().length } : null,
    lamps: { weather: lamps.weather, levels: lamps.levels, hired: lamps.hired, decals: lamps.decals, tailIntensity: lamps.tailIntensity, glows: lamps.glows.length,
      led: lamps.stopBankIntensity !== null, parts: { brake: partBrake.level, reverse: partBack.level }, lenses, flares },
    lights: lights.length, decals: [], materials: {}, images: 0,
  };
  model.traverse((o) => {
    if (o.name === 'fleet-number') facts.decals.push({ triangles: o.geometry.attributes.position.count / 3, transparent: o.material.transparent, polygonOffset: o.material.polygonOffset });
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) {
      const key = m.name || (m.map ? `(pictured ${m.map.image?.width}x${m.map.image?.height})` : `(plain #${m.color.getHexString()})`);
      facts.materials[key] = { emissive: '#' + (m.emissive?.getHexString() ?? '000000'), emissiveIntensity: m.emissiveIntensity ?? 0, opacity: m.opacity, transparent: m.transparent };
      for (const t of Object.values(m)) {
        if (!t?.isTexture || !sourceOf.has(t.source)) continue;
        t.name = `game-image:${sourceOf.get(t.source)}`;
        if (stands.has(t.source)) continue;
        const pixel = document.createElement('canvas');
        pixel.width = pixel.height = 1;
        stands.set(t.source, pixel);
        t.source.data = pixel;
      }
    }
  });
  facts.images = stands.size;
  const out = await new GLTFExporter().parseAsync(model, { binary: true });
  const data = new Uint8Array(out);
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { glb: btoa(binary), facts };
}

/** A binary glTF's JSON and binary chunks. */
export function glbParts(bytes) {
  const n = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + n).toString());
  const bin = bytes.length > 20 + n ? bytes.subarray(28 + n, 28 + n + bytes.readUInt32LE(20 + n)) : Buffer.alloc(0);
  return { json, bin };
}

/** The glTF again from its JSON and binary chunk (each padded to four bytes as the format asks). */
function glbFrom(json, bin) {
  let text = Buffer.from(JSON.stringify(json));
  if (text.length % 4) text = Buffer.concat([text, Buffer.alloc(4 - (text.length % 4), 0x20)]);
  const chunks = [Buffer.alloc(8), text];
  chunks[0].writeUInt32LE(text.length, 0); chunks[0].writeUInt32LE(0x4e4f534a, 4);
  if (bin.length) { const head = Buffer.alloc(8); head.writeUInt32LE(bin.length, 0); head.writeUInt32LE(0x004e4942, 4); chunks.push(head, bin); }
  const header = Buffer.alloc(12);
  const total = 12 + chunks.reduce((a, c) => a + c.length, 0);
  header.write('glTF', 0, 'latin1'); header.writeUInt32LE(2, 4); header.writeUInt32LE(total, 8);
  return Buffer.concat([header, ...chunks]);
}

/** The images of a game model file, in its own order: the bytes and the kind of each. */
export function modelImages(file) {
  const { json, bin } = glbParts(readFileSync(new URL(file, root)));
  return (json.images ?? []).map((im) => {
    const view = json.bufferViews[im.bufferView];
    if (view == null) throw new Error(`${file}: an image not in the binary chunk`);
    return { bytes: bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength), mime: im.mimeType };
  });
}

export async function captureGameCab(car, { log = console.log } = {}) {
  const spec = GAME_CABS[car];
  if (!spec) throw new Error(`no game cab ${car}`);
  const source = cabSource(), model = cabModel(car);
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // (a page with an origin: the game's quality settings write the page's address at load; nothing else is served)
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'game.test' && url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>game cab</title>', contentType: 'text/html' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ content: code });
    const got = await page.evaluate(pageBuild, { glb: readFileSync(new URL(model.file, root)).toString('base64'), sign: source.sign, block: source.block, weather: CAB_WEATHER, ride: model.ride, convertible: spec.convertible });
    const f = got.facts;
    // The model must be what the game means: the paint, the lamps in the clear afternoon with no
    // brake; the taxi with the sign on the roof (six faces), the three fleet numbers and the roof
    // light not hired; a sports ride open, with no sign and no fleet number (the game's number belongs to the taxi).
    const lampsRight = f.paints >= 1 && f.lamps.weather === CAB_WEATHER && f.lamps.levels.brake === 0;
    const taxiRight = spec.ride ? f.sign === null && f.decals.length === 0 : f.sign?.faces === 6 && f.decals.length === 3 && f.lamps.hired === false;
    if (!lampsRight || !taxiRight) throw new Error(`${spec.who} did not build as the game builds it (${JSON.stringify(f)})`);
    // The lenses that light: each by its node (one of that name in the model), the lamp it is (the
    // stop lamps or the reversing lamps), its glow at that lamp's full level and its colour. Each
    // is dark with no lamp lit and at a level between glows the full glow times the level (on the
    // clear afternoon index.js apply() is stopTail(0, level, ...) = full * level), so the app may
    // light it by the level the drive core hands over.
    f.lamps.lenses = f.lamps.lenses.map((l) => {
      const lamp = l.brake > 0 ? 'brake' : 'reverse', full = l[lamp], other = l[lamp === 'brake' ? 'reverse' : 'brake'];
      const part = lamp === 'brake' ? l.partBrake : l.partBack, level = f.lamps.parts[lamp];
      if (l.nodes !== 1 || !(full > 0) || other !== 0 || l.dark !== 0 || !(Math.abs(part - full * level) < 1e-9) || !(level > 0))
        throw new Error(`${spec.who}: the lens ${l.node} (${l.material}) does not glow as its lamp's level times its full glow (${JSON.stringify(l)})`);
      return { node: l.node, material: l.material, lamp, full, emissive: l.emissive };
    });
    if (!f.lamps.lenses.some((l) => l.lamp === 'brake')) throw new Error(`${spec.who}: no stop lamp lens`);
    // The flares: each where the game's lighting put it (in the body's frame, its own model at the
    // origin), which way its lamp faces, its colour, its size before the weather's spread, and its
    // level with no lamp lit, at a full brake and while backing. apply() sets every flare's level
    // as a sum of the brake's and the reversing lamps' levels (stopTail(tail, brake, a, b) with the
    // tail level the weather's), so the level between is `dark + (brake - dark) b + (reverse - dark)
    // r`; each is checked at a level part of the way up, and the app lights it so.
    const f32 = (v) => +Math.fround(v).toPrecision(7);
    f.lamps.flares = f.lamps.flares.map((g) => {
      const { brake: b, reverse: r } = f.lamps.parts;
      const between = (part, full, level) => Math.abs(part - (g.dark + (full - g.dark) * level)) < 1e-6;
      if (!between(g.partBrake, g.brake, b) || !between(g.partBack, g.reverse, r) || !(Math.hypot(...g.normal) > 0.99) || !(g.size > 0))
        throw new Error(`${spec.who}: the ${g.lamp} flare's level is not its lamps' levels' sum (${JSON.stringify(g)})`);
      return { lamp: g.lamp, at: g.at.map(f32), normal: g.normal.map(f32), colour: g.colour.map(f32), size: f32(g.size),
        dark: f32(g.dark), brake: f32(g.brake), reverse: f32(g.reverse) };
    });
    if (f.lamps.flares.length !== f.lamps.glows || !f.lamps.flares.some((g) => g.brake > g.dark)) throw new Error(`${spec.who}: no stop lamp flare`);
    delete f.lamps.parts;
    // (each stand-in picture named by the game model's image it stands for; the pictures the game
    // paints at run time, the sign's faces and the fleet numbers, are written whole)
    const { json, bin } = glbParts(Buffer.from(got.glb, 'base64'));
    const named = new Map();
    for (const t of json.textures ?? []) {
      const k = /^game-image:(\d+)$/.exec(t.name ?? '')?.[1];
      if (k == null) continue;
      if (named.has(t.source) && named.get(t.source) !== k) throw new Error(`${spec.who}: one picture for two of the game model's`);
      named.set(t.source, k);
    }
    for (const [image, k] of named) json.images[image].name = `game-image:${k}`;
    if (named.size !== f.images || modelImages(model.file).length < f.images) throw new Error(`${spec.who}: ${f.images} pictures in, ${named.size} out`);
    const bytes = glbFrom(json, bin);
    const record = {
      format: CAB_FORMAT, formatVersion: CAB_FORMAT_VERSION, car, source: model.file,
      inputs: cabInputs(car),
      model: { file: `${spec.name}.glb`, sha256: sha(bytes), bytes: bytes.length },
      ...f,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    log(`captured ${spec.who} (${bytes.length} bytes, ${f.images} pictures by reference, ${f.decals.length} fleet numbers) with ${record.capturedWith.browser}`);
    return { record, bytes };
  } finally {
    await browser.close();
  }
}

/**
 * The committed record and model of a car, checked against each other, and the game model's own
 * pictures its stand-ins name (`images[n]` for `game-image:<n>`); null when there is none.
 */
export function readGameCab(car) {
  const spec = GAME_CABS[car], recordUrl = new URL(`${spec.name}.json`, CABS_DIR), modelUrl = new URL(`${spec.name}.glb`, CABS_DIR);
  if (!existsSync(recordUrl)) return null;
  const record = JSON.parse(readFileSync(recordUrl, 'utf8'));
  if (!existsSync(modelUrl)) throw new Error(`${spec.who}: ${spec.name}.glb is missing (run node visionos/tools/capture-game-cabs.mjs)`);
  const bytes = readFileSync(modelUrl);
  if (sha(bytes) !== record.model.sha256) throw new Error(`${spec.who}: ${spec.name}.glb is not the model its record names (run node visionos/tools/capture-game-cabs.mjs)`);
  return { record, bytes, images: modelImages(record.source) };
}

/** Why a car's committed model is stale, or null when it is what the game's code makes now. */
export function gameCabStale(car) {
  let made;
  try { made = readGameCab(car); } catch (e) { return e.message; }
  if (!made) return 'not captured yet';
  if (made.record.format !== CAB_FORMAT || made.record.formatVersion !== CAB_FORMAT_VERSION || made.record.car !== car) return 'another format';
  const now = cabInputs(car);
  const changed = Object.keys({ ...now, ...made.record.inputs }).filter((k) => now[k] !== made.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cars = Object.keys(GAME_CABS);
  if (process.argv.includes('--check')) {
    const stale = cars.map((car) => [car, gameCabStale(car)]).filter(([, why]) => why);
    for (const [car, why] of stale) console.error(`${GAME_CABS[car].who} is stale (${why}): run node visionos/tools/capture-game-cabs.mjs`);
    if (stale.length) process.exit(1);
    console.log(`the game cabs are up to date (${cars.map((car) => `${GAME_CABS[car].name} ${readGameCab(car).record.model.bytes} bytes`).join(', ')})`);
  } else {
    mkdirSync(CABS_DIR, { recursive: true });
    for (const car of cars) {
      const { record, bytes } = await captureGameCab(car);
      writeFileSync(new URL(`${GAME_CABS[car].name}.glb`, CABS_DIR), bytes);
      writeFileSync(new URL(`${GAME_CABS[car].name}.json`, CABS_DIR), JSON.stringify(record, null, 1) + '\n');
      console.log(`wrote ${fileURLToPath(new URL(`${GAME_CABS[car].name}.glb`, CABS_DIR))}`);
    }
  }
}
