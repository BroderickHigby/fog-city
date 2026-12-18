// The park props' picture that the web game paints on a canvas at run time, taken from the game's
// own code in a browser rather than redrawn here: the easel's chart board, the hockey-stick chart
// with "TAM $4T" (waterfront/park-life/props.js chartTexture, which its Props puts on the board's
// material: here the game's own Props is made in a page and the board's picture read back).
// The picture is a small PNG, committed in visionos/FogCityVision/Resources/ParkArt/ with a record
// (park-art.json) of what it was made from and how the board is finished. export-scene.mjs puts it
// on the park's board. Text is drawn with the fonts of the machine that captures (the game names a
// sans-serif), so a capture on a Mac carries the Mac's typeface as the game shows it there.
//
//   node visionos/tools/capture-park-art.mjs           capture and write the picture and the record
//   node visionos/tools/capture-park-art.mjs --check   exit 1 if the game's props code changed since, or the picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const PARK_ART_DIR = new URL('visionos/FogCityVision/Resources/ParkArt/', root);
export const PARK_ART_FILE = new URL('park-art.json', PARK_ART_DIR);
const PROPS_FILE = 'waterfront/park-life/props.js';
const TOOLS = ['visionos/tools/capture-park-art.mjs', 'visionos/tools/park-art-entry.mjs'];
const FORMAT = 'fog-city-park-art', FORMAT_VERSION = 1;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(new URL(path, root));

export function parkArtInputs() {
  return Object.fromEntries([PROPS_FILE, ...TOOLS].map((path) => [path, sha(read(path))]));
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root), configFile: false, logLevel: 'silent', publicDir: false,
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/park-art-entry.mjs', root)), name: 'FogCityParkArt', formats: ['iife'], fileName: () => 'park-art.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
function pageCapture() {
  const { T, Props } = window.FogCityParkArt;
  const props = new Props();
  const m = props.board.material, picture = m.map?.image;
  if (!picture) throw new Error('the board has no chart picture');
  const d = picture.getContext('2d').getImageData(0, 0, picture.width, picture.height).data;
  // (the board's paper, the green curve, the red TAM: shares of the picture's pixels)
  let paper = 0, green = 0, red = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    if (r > 240 && g > 240 && b > 230) paper++;
    else if (g > 130 && r < 80 && b < 100) green++;
    else if (r > 170 && g < 80 && b < 80) red++;
  }
  const n = d.length / 4;
  return {
    image: picture.toDataURL('image/png'), size: [picture.width, picture.height],
    board: { roughness: m.roughness, metalness: m.metalness, colour: '#' + m.color.getHexString(), colorSpace: m.map.colorSpace, srgb: m.map.colorSpace === T.SRGBColorSpace },
    probes: { paper: paper / n, green: green / n, red: red / n },
  };
}

export async function captureParkArt({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: code });
    const got = await page.evaluate(pageCapture);
    const p = got.probes;
    if (!(p.paper > 0.5 && p.green > 0.01 && p.red > 0.002)) throw new Error(`the chart did not draw (${JSON.stringify(p)})`);
    const bytes = Buffer.from(got.image.split(',')[1], 'base64');
    const record = {
      format: FORMAT, formatVersion: FORMAT_VERSION, inputs: parkArtInputs(),
      images: { 'park-chart.png': { sha256: sha(bytes), bytes: bytes.length, size: got.size } },
      board: got.board, probes: p,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    log(`captured the chart (${bytes.length} bytes) with ${record.capturedWith.browser}`);
    return { record, files: new Map([['park-chart.png', bytes]]) };
  } finally {
    await browser.close();
  }
}

/** The committed record and picture, checked against each other; null when there is none. */
export function readParkArt() {
  if (!existsSync(PARK_ART_FILE)) return null;
  const record = JSON.parse(readFileSync(PARK_ART_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.images)) {
    const url = new URL(name, PARK_ART_DIR);
    if (!existsSync(url)) throw new Error(`park art: ${name} is missing (run node visionos/tools/capture-park-art.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`park art: ${name} is not the picture its record names (run node visionos/tools/capture-park-art.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed art is stale, or null when it is what the game's code makes now. */
export function parkArtStale() {
  let art;
  try { art = readParkArt(); } catch (e) { return e.message; }
  if (!art) return 'no park art yet';
  if (art.record.format !== FORMAT || art.record.formatVersion !== FORMAT_VERSION) return 'another format';
  const now = parkArtInputs();
  const changed = Object.keys({ ...now, ...art.record.inputs }).filter((k) => now[k] !== art.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = parkArtStale();
    if (why) { console.error(`park art is stale (${why}): run node visionos/tools/capture-park-art.mjs`); process.exit(1); }
    console.log('park art up to date');
  } else {
    const { record, files } = await captureParkArt();
    mkdirSync(PARK_ART_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, PARK_ART_DIR), bytes);
    writeFileSync(PARK_ART_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(PARK_ART_DIR)}`);
  }
}
