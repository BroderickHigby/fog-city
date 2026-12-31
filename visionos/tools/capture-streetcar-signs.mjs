// The streetcars' destination signs, which the web game paints on a canvas at run time
// (waterfront/streetcar/model.js signTexture: the route letter and the destination, cream on black),
// taken from the game's own code in a browser rather than redrawn here: one picture for each leg's
// destination, as index.js makes them (`signTexture('F', leg.destination)` for the run to
// Washington St and the run back to the Ferry Building), and since Dec 30 the Fisherman's Wharf loop's
// (waterfront/wharf-streetcar/index.js: `signTexture('F', 'Fisherman\u2019s Wharf')` at both ends of its
// two cars, which the app draws with the same model). They are small PNGs, committed in
// visionos/FogCityVision/Resources/Streetcar/ with a record (streetcar-signs.json) of what they were
// made from; export-scene.mjs puts them on the signs at both ends of each car. Text is drawn with the
// fonts of the machine that captures (the game names Helvetica, then Arial).
//
//   node visionos/tools/capture-streetcar-signs.mjs           capture and write the pictures and the record
//   node visionos/tools/capture-streetcar-signs.mjs --check   exit 1 if the game's drawing code changed since, or a picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { LAYOUT } from '../../waterfront/streetcar/layout.mjs';

const root = new URL('../../', import.meta.url);
export const SIGN_DIR = new URL('visionos/FogCityVision/Resources/Streetcar/', root);
export const SIGN_FILE = new URL('streetcar-signs.json', SIGN_DIR);
export const SIGN_FORMAT = 'fog-city-vision-streetcar-signs';
export const SIGN_FORMAT_VERSION = 1;
const MODEL = 'waterfront/streetcar/model.js';
const INDEX = 'waterfront/streetcar/index.js';
const WHARF = 'waterfront/wharf-streetcar/index.js';
const TOOLS = ['visionos/tools/capture-streetcar-signs.mjs', 'visionos/tools/streetcar-signs-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/**
 * The signs index.js makes: its route letter, and each leg's destination (alignment.mjs buildAlignment:
 * the run from the south terminal goes to the north one's name, and back), the Wharf loop's one
 * sign (`wharf`: its index.js's route letter and words, which must be the line's letter), and
 * model.js's drawing.
 */
export function signSource() {
  const index = read(INDEX), model = read(MODEL);
  const route = /new T\.MeshBasicMaterial\(\{ map: signTexture\('(\w+)', leg\.destination\) \}\)/.exec(index)?.[1];
  const from = model.indexOf('export function signTexture(route,destination){');
  const to = from < 0 ? -1 : model.indexOf('\n}\n', from);
  if (!route || from < 0 || to < 0) throw new Error(`${INDEX} or ${MODEL}: the signs are not made as they were (update capture-streetcar-signs.mjs)`);
  const wharf = /\{ map: signTexture\('(\w+)', '([^']+)'\) \}/.exec(read(WHARF));
  if (!wharf || wharf[1] !== route) throw new Error(`${WHARF}: its sign is not made as it was (update capture-streetcar-signs.mjs)`);
  const legs = [{ id: 'nb', destination: LAYOUT.terminals.north.name }, { id: 'sb', destination: LAYOUT.terminals.south.name }, { id: 'wharf', destination: JSON.parse(`"${wharf[2]}"`) }];
  return { route, legs, source: model.slice(from, to + 2) };
}

export function signInputs() {
  const s = signSource();
  return {
    [`${MODEL} signTexture`]: sha(s.source),
    [`${INDEX} signs`]: sha(JSON.stringify({ route: s.route, legs: s.legs })),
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
      lib: { entry: fileURLToPath(new URL('visionos/tools/streetcar-signs-entry.mjs', root)), name: 'FogCityStreetcarSigns', formats: ['iife'], fileName: () => 'streetcar-signs.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
function pageCapture({ route, legs }) {
  const { T, signTexture } = window.FogCityStreetcarSigns;
  const out = { images: {}, sizes: {}, probes: {}, texture: {} };
  /** The share of a canvas rectangle's pixels that `test` accepts. */
  const share = (canvas, [x, y, w, h], test) => {
    const d = canvas.getContext('2d').getImageData(x, y, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2])) n++;
    return n / (w * h);
  };
  const cream = (r, g, b) => r > 200 && g > 190 && b > 160;
  for (const leg of legs) {
    const tex = signTexture(route, leg.destination), canvas = tex.image;
    const name = `sign-${leg.id}.png`;
    out.images[name] = canvas.toDataURL('image/png');
    out.sizes[name] = [canvas.width, canvas.height];
    out.texture[leg.id] = { srgb: tex.colorSpace === T.SRGBColorSpace, flipY: tex.flipY };
    // (the route letter's box left of the rule at x 100, the destination right of it)
    out.probes[leg.id] = { letter: share(canvas, [10, 10, 85, 76], cream), words: share(canvas, [118, 10, 384, 76], cream), corner: share(canvas, [0, 0, 6, 6], cream) };
  }
  return out;
}

export async function captureStreetcarSigns({ log = console.log } = {}) {
  const sign = signSource();
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: code });
    const got = await page.evaluate(pageCapture, { route: sign.route, legs: sign.legs });
    const fonts = await page.evaluate(() => ['bold 64px Helvetica', 'bold 64px Arial', 'bold 64px sans-serif'].map((f) => [f, document.fonts.check(f)]));
    const files = new Map();
    for (const [name, url] of Object.entries(got.images)) files.set(name, Buffer.from(url.split(',')[1], 'base64'));
    // The pictures must be what the game means: a letter and words in cream on black.
    for (const [id, p] of Object.entries(got.probes)) {
      if (!(p.letter > 0.05 && p.letter < 0.6 && p.words > 0.05 && p.words < 0.6 && p.corner === 0)) throw new Error(`sign ${id}: the words did not draw (${JSON.stringify(p)})`);
    }
    const record = {
      format: SIGN_FORMAT, formatVersion: SIGN_FORMAT_VERSION,
      inputs: signInputs(),
      route: sign.route, legs: sign.legs,
      images: Object.fromEntries([...files].map(([name, bytes]) => [name, { sha256: sha(bytes), bytes: bytes.length, size: got.sizes[name] }])),
      texture: got.texture, probes: got.probes,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform, fonts: Object.fromEntries(fonts) },
    };
    log(`captured ${files.size} signs (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes) with ${record.capturedWith.browser}`);
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readStreetcarSigns() {
  if (!existsSync(SIGN_FILE)) return null;
  const record = JSON.parse(readFileSync(SIGN_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.images)) {
    const url = new URL(name, SIGN_DIR);
    if (!existsSync(url)) throw new Error(`streetcar signs: ${name} is missing (run node visionos/tools/capture-streetcar-signs.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`streetcar signs: ${name} is not the picture its record names (run node visionos/tools/capture-streetcar-signs.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed signs are stale, or null when they are what the game's drawing code makes now. */
export function streetcarSignsStale() {
  let signs;
  try { signs = readStreetcarSigns(); } catch (e) { return e.message; }
  if (!signs) return 'no signs yet';
  if (signs.record.format !== SIGN_FORMAT || signs.record.formatVersion !== SIGN_FORMAT_VERSION) return 'another format';
  const now = signInputs();
  const changed = Object.keys({ ...now, ...signs.record.inputs }).filter((k) => now[k] !== signs.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = streetcarSignsStale();
    if (why) { console.error(`streetcar signs are stale (${why}): run node visionos/tools/capture-streetcar-signs.mjs`); process.exit(1); }
    console.log(`streetcar signs up to date (${Object.keys(readStreetcarSigns().record.images).length} pictures)`);
  } else {
    const { record, files } = await captureStreetcarSigns();
    mkdirSync(SIGN_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, SIGN_DIR), bytes);
    writeFileSync(SIGN_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(SIGN_DIR)}`);
  }
}
