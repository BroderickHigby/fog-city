// The dashboard's street map as the web game draws it, for the drive kit's tests: at a few places
// along the drive, the drive core's view of the map and the sheets it paints (the game's own
// street-map.js on tools/export-map.mjs's record, in Node), and pictures of the game drawing them in
// a browser: a sheet as street-map.js paints it on its 768 px canvas, and the dashboard as
// instruments.js drawMap draws it on its 384 x 248 canvas (the game's own drawMap, taken from its
// file, under the core's route line and a stop's ring). The pictures are painted without the
// street names (since Dec 24 the sheets name nothing and drawMap writes the names upright over the
// map, street-map.js names: left out of the pictures here): a browser's type is not the Mac's, so
// names are held to the core's views, not to the pictures.
//
// It writes visionos/FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-street-map.json
// and street-map-*.png beside it (StreetMapTests reads them).
//
//   node visionos/tools/capture-street-map.mjs           capture and write the fixture and pictures
//   node visionos/tools/capture-street-map.mjs --check   exit 1 if the game's map code, the record or the core changed since
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDriveCore } from '../core/drive-core.mjs';
import { LETTER_EM, MAP_OPS } from '../core/street-map.mjs';
import { SLICE_FILE } from './export-slice.mjs';
import { MAP_FILE } from './export-map.mjs';

const root = new URL('../../', import.meta.url);
export const STREET_MAP_DIR = new URL('visionos/FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/', root);
export const STREET_MAP_FILE = new URL('reference-street-map.json', STREET_MAP_DIR);
export const STREET_MAP_FORMAT = 'fog-city-vision-street-map-reference';
export const STREET_MAP_FORMAT_VERSION = 1;
const INSTRUMENTS = 'waterfront/instruments.js';
const SOURCES = ['waterfront/street-map.js', 'src/ui/map-atlas.ts', 'visionos/core/street-map.mjs', 'visionos/tools/capture-street-map.mjs', 'visionos/tools/street-map-entry.mjs'];
/** Places along the drive (the nearest middle of a street of the slice to each): the start by the
 * Ferry Building, the Embarcadero by Pier 39, Hyde St at Bay St, Marina Green, Golden Gate Park. */
export const MAP_PLACES = [[-60, -120], [-1255, -1860], [-2332, -1031], [-4263, -1183], [-7690, 3190]];
/** The places drawn in the browser too (the start's piers and water, Hyde St's blocks). */
export const MAP_PICTURED = [0, 2];
/** The stop's ring in the pictures: this far along the route's line from the cab (m). */
const RING_AHEAD_M = 45;

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/** instruments.js drawMap, as the game has it: run in the page with its canvas, context, map and route. */
export function drawMapSource() {
  const text = read(INSTRUMENTS);
  const from = text.indexOf('  function drawMap(car, position, target, street = null, ownGoal = false) {');
  const to = from < 0 ? -1 : text.indexOf('\n  }\n', from);
  const made = text.includes("canvas = el('map'),") && text.includes("ctx = canvas.getContext('2d');") && text.includes('const map = createStreetMap(geography);')
    && text.includes('let letters = 22, tall = 1, namesMost = 4, lettersAt = -Infinity, keep = [];');
  if (from < 0 || to < 0 || !made) throw new Error(`${INSTRUMENTS}: drawMap is not made as it was (update capture-street-map.mjs)`);
  return text.slice(from, to + 4);
}

export function streetMapInputs() {
  return {
    [`${INSTRUMENTS} drawMap`]: sha(drawMapSource()),
    ...Object.fromEntries(SOURCES.map((t) => [t, sha(read(t))])),
    'embarcadero.map.json': sha(readFileSync(MAP_FILE)),
    places: sha(JSON.stringify({ MAP_PLACES, MAP_PICTURED, RING_AHEAD_M })),
  };
}

/** Each place's pose: the middle of the slice's street nearest it, heading along it. */
export function mapPoses(slice) {
  return MAP_PLACES.map(([px, pz]) => {
    let best = null;
    for (const e of slice.roads.edges) for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
      const x = (ax + bx) / 2, z = (az + bz) / 2, d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) best = { d, place: e.name ?? '', car: [x, z, Math.atan2(bx - ax, -(bz - az))] };
    }
    return { place: best.place, car: best.car };
  });
}

/**
 * The drive core's map at each pose, the cab stood there in turn (each a whole sheet: the poses are
 * more than street-map.js's 100 m apart): its view and the sheet it paints, names and all (their
 * room measured at LETTER_EM a letter, as the core does without the app's type).
 */
export function coreMaps() {
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const core = createDriveCore(sliceText);
  if (!core.useStreetMap(readFileSync(MAP_FILE, 'utf8'))) throw new Error('the street map record gave no map');
  const poses = mapPoses(JSON.parse(sliceText)), views = [], sheets = [];
  for (const pose of poses) {
    [core.car.x, core.car.z, core.car.heading] = pose.car;
    const view = core.mapView();
    if (!view?.sheet.fresh) throw new Error(`no fresh sheet at ${pose.place}`);
    const sheet = core.mapSheet();
    views.push(view);
    sheets.push({ id: sheet.id, words: sheet.words, ops: Array.from(core.mapSheetOps()) });
  }
  return { poses, views, sheets };
}

/** A point `ahead` m along the route's line from its point nearest the cab. */
function ringAhead(view, ahead) {
  const r = view.route;
  let at = 0, best = Infinity;
  for (let k = 0; k + 1 < r.length; k += 2) { const d = Math.hypot(r[k] - view.car[0], r[k + 1] - view.car[1]); if (d < best) { best = d; at = k; } }
  const k = Math.min(r.length - 2, at + 2 * Math.round(ahead / 3));
  return [r[k], r[k + 1]];
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root), configFile: false, logLevel: 'silent', publicDir: false,
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/street-map-entry.mjs', root)), name: 'FogCityStreetMap', formats: ['iife'], fileName: () => 'street-map.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
function pageCapture({ record, pictured, source }) {
  const { createStreetMap, restoreMapGeography } = window.FogCityStreetMap;
  // (the sheets' contexts without fillText: map-atlas.ts then paints no names)
  const make = document.createElement.bind(document);
  document.createElement = (tag) => {
    const el = make(tag);
    if (String(tag).toLowerCase() === 'canvas') {
      const get = el.getContext.bind(el);
      el.getContext = (kind, options) => new Proxy(get(kind, options), {
        get(t, k) { if (k === 'fillText') return undefined; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; },
        set(t, k, v) { t[k] = v; return true; },
      });
    }
    return el;
  };
  const map = createStreetMap(restoreMapGeography(record));
  document.createElement = make;
  const canvas = make('canvas');
  canvas.width = 384;
  canvas.height = 248;
  const ctx = canvas.getContext('2d');
  let drawn = null;
  const drawImage = ctx.drawImage.bind(ctx);
  ctx.drawImage = (image, ...rest) => { drawn = image; drawImage(image, ...rest); };
  const out = [];
  for (const view of pictured) {
    // (the core's line, every 3 m: drawMap walks a route from 0 to its length, the cab 260 m along)
    const points = view.route.length / 2;
    const route = { length: 3 * (points - 1), at: (s) => { const k = Math.round(s / 3); return { x: view.route[2 * k], z: view.route[2 * k + 1] }; } };
    // (its names, in the browser's type, left out: `map.names` writes nothing here; sizeLetters reads the page's layout, which this page has none of)
    const pictureMap = { ...map, names: () => {} };
    const drawMap = new Function('canvas', 'ctx', 'map', 'route', 'sizeLetters', 'letters', 'tall', 'keep', 'namesMost', `${source}\nreturn drawMap;`)(canvas, ctx, pictureMap, route, () => {}, 22, 1, [], 4);
    drawn = null;
    drawMap({ x: view.car[0], z: view.car[1], heading: view.car[2] }, { s: 260 }, view.target ? { x: view.target[0], z: view.target[1] } : null);
    if (!drawn) throw new Error('the map drew no sheet');
    out.push({ dash: canvas.toDataURL('image/png'), sheet: drawn.toDataURL('image/png'), sheetSize: [drawn.width, drawn.height] });
  }
  return out;
}

export async function captureStreetMap({ log = console.log } = {}) {
  const maps = coreMaps();
  const source = drawMapSource();
  const pictured = MAP_PICTURED.map((k) => ({ ...maps.views[k], target: ringAhead(maps.views[k], RING_AHEAD_M) }));
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const dir = mkdtempSync(join(tmpdir(), 'street-map-'));
    writeFileSync(join(dir, 'page.html'), '<!doctype html><html><body></body></html>');
    await page.goto(pathToFileURL(join(dir, 'page.html')).href);
    rmSync(dir, { recursive: true, force: true });
    await page.addScriptTag({ content: code });
    if (errors.length) throw new Error(`the street map's page failed: ${errors.join(' | ')}`);
    const got = await page.evaluate(pageCapture, { record: JSON.parse(readFileSync(MAP_FILE, 'utf8')), pictured, source });
    const files = new Map(), pictures = [];
    got.forEach((g, i) => {
      const k = MAP_PICTURED[i], sheet = `street-map-sheet-${k}.png`, dash = `street-map-dash-${k}.png`;
      files.set(sheet, Buffer.from(g.sheet.split(',')[1], 'base64'));
      files.set(dash, Buffer.from(g.dash.split(',')[1], 'base64'));
      pictures.push({ place: k, target: pictured[i].target, sheet, dash, sheetSize: g.sheetSize, dashSize: [384, 248],
        sha256: { [sheet]: sha(files.get(sheet)), [dash]: sha(files.get(dash)) } });
    });
    const record = {
      format: STREET_MAP_FORMAT, formatVersion: STREET_MAP_FORMAT_VERSION,
      inputs: streetMapInputs(),
      ops: MAP_OPS, letterEm: LETTER_EM,
      ...maps,
      pictures,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    log(`captured ${maps.sheets.length} sheets (${maps.sheets.reduce((a, s) => a + s.ops.length, 0)} numbers) and ${files.size} pictures with ${record.capturedWith.browser}`);
    return { record, files };
  } finally {
    await browser.close();
  }
}

const serialize = (record) => JSON.stringify(record) + '\n';

/** Why the committed fixture is stale, or null when it is what the game's map code makes now. */
export function streetMapStale() {
  if (!existsSync(STREET_MAP_FILE)) return 'no fixture yet';
  const record = JSON.parse(readFileSync(STREET_MAP_FILE, 'utf8'));
  if (record.format !== STREET_MAP_FORMAT || record.formatVersion !== STREET_MAP_FORMAT_VERSION) return 'another format';
  const now = streetMapInputs();
  const changed = Object.keys({ ...now, ...record.inputs }).filter((k) => now[k] !== record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  for (const p of record.pictures) for (const [name, hash] of Object.entries(p.sha256)) {
    const url = new URL(name, STREET_MAP_DIR);
    if (!existsSync(url) || sha(readFileSync(url)) !== hash) return `${name} is not the picture the fixture names`;
  }
  // (the core's part again: the same views and sheets)
  const maps = coreMaps();
  if (JSON.stringify({ poses: maps.poses, views: maps.views, sheets: maps.sheets }) !== JSON.stringify({ poses: record.poses, views: record.views, sheets: record.sheets })) return 'the drive core paints other sheets now';
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = streetMapStale();
    if (why) { console.error(`the street map fixture is stale (${why}): run node visionos/tools/capture-street-map.mjs`); process.exit(1); }
    console.log('the street map fixture is up to date');
  } else {
    const { record, files } = await captureStreetMap();
    for (const [name, bytes] of files) writeFileSync(new URL(name, STREET_MAP_DIR), bytes);
    writeFileSync(STREET_MAP_FILE, serialize(record));
    console.log(`wrote ${fileURLToPath(STREET_MAP_FILE)} and ${files.size} pictures`);
  }
}
