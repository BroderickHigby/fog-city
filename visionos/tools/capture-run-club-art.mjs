// The Marina run club's chalkboard lettering, which the web game paints on a canvas at run time
// ("MARINA RUN CLUB" on the board's slate, waterfront/marina-trail/run-club.js buildProps `label`),
// taken from the game's own code in a browser rather than redrawn here: the game's own run club is
// made in a page, drawn once as its camera comes near, and the board's picture read back.
// The picture is a small PNG, committed in visionos/FogCityVision/Resources/RunClubArt/ with a
// record (run-club-art.json) of what it was made from and how the lettering is finished.
// export-scene.mjs puts it on the board it builds from the same module in Node. Text is drawn with
// the fonts of the machine that captures (the game names a sans-serif), as the game shows it there.
//
//   node visionos/tools/capture-run-club-art.mjs           capture and write the picture and the record
//   node visionos/tools/capture-run-club-art.mjs --check   exit 1 if the game's run club changed since, or the picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const RUN_CLUB_ART_DIR = new URL('visionos/FogCityVision/Resources/RunClubArt/', root);
export const RUN_CLUB_ART_FILE = new URL('run-club-art.json', RUN_CLUB_ART_DIR);
const CLUB_FILE = 'waterfront/marina-trail/run-club.js';
const TOOLS = ['visionos/tools/capture-run-club-art.mjs', 'visionos/tools/run-club-art-entry.mjs'];
const FORMAT = 'fog-city-run-club-art', FORMAT_VERSION = 1;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(new URL(path, root));

export function runClubArtInputs() {
  return Object.fromEntries([CLUB_FILE, ...TOOLS].map((path) => [path, sha(read(path))]));
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root), configFile: false, logLevel: 'silent', publicDir: false,
    // (asset-root.mjs places the city's assets by the script's own address: the page's, served below)
    define: { 'import.meta.url': JSON.stringify('http://run-club.capture/assets/run-club-art.js') },
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/run-club-art-entry.mjs', root)), name: 'FogCityRunClubArt', formats: ['iife'], fileName: () => 'run-club-art.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
function pageCapture() {
  const { T, createRunClub } = window.FogCityRunClubArt;
  const scene = new T.Scene();
  // (on flat ground, with no knocks; its camera at the bench, so it draws its things: buildProps)
  const club = createRunClub(scene, () => 0, 1, null);
  club.update(1 / 60, { x: -4263, z: -1183 });
  const lettered = [];
  scene.getObjectByName('Marina Run Club').traverse((o) => { if (o.isMesh && o.material?.map?.isCanvasTexture) lettered.push(o); });
  if (lettered.length !== 1) throw new Error(`the run club has ${lettered.length} painted pictures, not the board's one`);
  const sign = lettered[0], m = sign.material, picture = m.map.image;
  const d = picture.getContext('2d').getImageData(0, 0, picture.width, picture.height).data;
  // (the slate's green and the chalk's cream: shares of the picture's pixels)
  let slate = 0, chalk = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    if (Math.abs(r - 0x28) < 6 && Math.abs(g - 0x4d) < 6 && Math.abs(b - 0x49) < 6) slate++;
    else if (r > 220 && g > 210 && b > 170) chalk++;
  }
  const n = d.length / 4;
  return {
    image: picture.toDataURL('image/png'), size: [picture.width, picture.height],
    sign: { roughness: m.roughness, metalness: m.metalness, colour: '#' + m.color.getHexString(), srgb: m.map.colorSpace === T.SRGBColorSpace, plane: [sign.geometry.parameters.width, sign.geometry.parameters.height] },
    probes: { slate: slate / n, chalk: chalk / n },
  };
}

export async function captureRunClubArt({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // (the club's models load by URL and cannot here; only its own shapes and the board's picture are wanted)
    // (and the bundle reads its own address: the page is served one of its own)
    const home = 'http://run-club.capture/';
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url === home) return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
      if (url === home + 'run-club-art.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: code });
      return url.startsWith('data:') ? route.continue() : route.fulfill({ status: 404, body: '' });
    });
    const failed = [];
    page.on('pageerror', (e) => failed.push(String(e)));
    await page.goto(home);
    await page.addScriptTag({ url: home + 'run-club-art.js' }).catch((e) => failed.push(String(e)));
    if (!(await page.evaluate(() => Boolean(window.FogCityRunClubArt)))) throw new Error(`the game's run club did not load in the page: ${failed.join('; ').slice(0, 600)}`);
    const got = await page.evaluate(pageCapture);
    const p = got.probes;
    if (!(p.slate > 0.5 && p.chalk > 0.03)) throw new Error(`the lettering did not draw (${JSON.stringify(p)})`);
    const bytes = Buffer.from(got.image.split(',')[1], 'base64');
    const record = {
      format: FORMAT, formatVersion: FORMAT_VERSION, inputs: runClubArtInputs(),
      images: { 'run-club-board.png': { sha256: sha(bytes), bytes: bytes.length, size: got.size } },
      sign: got.sign, probes: p,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    log(`captured the board's lettering (${bytes.length} bytes) with ${record.capturedWith.browser}`);
    return { record, files: new Map([['run-club-board.png', bytes]]) };
  } finally {
    await browser.close();
  }
}

/** The committed record and picture, checked against each other; null when there is none. */
export function readRunClubArt() {
  if (!existsSync(RUN_CLUB_ART_FILE)) return null;
  const record = JSON.parse(readFileSync(RUN_CLUB_ART_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.images)) {
    const url = new URL(name, RUN_CLUB_ART_DIR);
    if (!existsSync(url)) throw new Error(`run club art: ${name} is missing (run node visionos/tools/capture-run-club-art.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`run club art: ${name} is not the picture its record names (run node visionos/tools/capture-run-club-art.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed art is stale, or null when it is what the game's code makes now. */
export function runClubArtStale() {
  let art;
  try { art = readRunClubArt(); } catch (e) { return e.message; }
  if (!art) return 'no run club art yet';
  if (art.record.format !== FORMAT || art.record.formatVersion !== FORMAT_VERSION) return 'another format';
  const now = runClubArtInputs();
  const changed = Object.keys({ ...now, ...art.record.inputs }).filter((k) => now[k] !== art.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = runClubArtStale();
    if (why) { console.error(`run club art is stale (${why}): run node visionos/tools/capture-run-club-art.mjs`); process.exit(1); }
    console.log('run club art up to date');
  } else {
    const { record, files } = await captureRunClubArt();
    mkdirSync(RUN_CLUB_ART_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, RUN_CLUB_ART_DIR), bytes);
    writeFileSync(RUN_CLUB_ART_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(RUN_CLUB_ART_DIR)}`);
  }
}
