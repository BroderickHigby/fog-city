// The cable cars' route boards, which the web game paints on a canvas at run time
// (waterfront/cable-car/model.js boardTexture: four rows, the destination ahead and behind, the
// line's name on the side board and the car's number, in serif capitals), taken from the game's own
// code in a browser rather than redrawn here: one picture for each leg, as index.js makes them
// (`boardTexture(0, inbound)` for the outbound cars to Hyde & Beach and the inbound cars to Powell &
// Market). They are small PNGs, committed in visionos/FogCityVision/Resources/CableCar/ with a
// record (cable-boards.json) of what they were made from; export-scene.mjs puts them on the boards
// of each car. Text is drawn with the fonts of the machine that captures (the game names Georgia,
// then any serif).
//
//   node visionos/tools/capture-cable-boards.mjs           capture and write the pictures and the record
//   node visionos/tools/capture-cable-boards.mjs --check   exit 1 if the game's drawing code changed since, or a picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url);
export const BOARD_DIR = new URL('visionos/FogCityVision/Resources/CableCar/', root);
export const BOARD_FILE = new URL('cable-boards.json', BOARD_DIR);
export const BOARD_FORMAT = 'fog-city-vision-cable-boards';
export const BOARD_FORMAT_VERSION = 1;
const MODEL = 'waterfront/cable-car/model.js';
const INDEX = 'waterfront/cable-car/index.js';
const TOOLS = ['visionos/tools/capture-cable-boards.mjs', 'visionos/tools/cable-boards-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/**
 * The boards index.js makes (`[false, true].map((inbound) => ... boardTexture(0, inbound) ...)`: the
 * outbound board, then the inbound), and model.js's drawing.
 */
export function boardSource() {
  const index = read(INDEX), model = read(MODEL);
  const made = index.includes('const boardMaterials = [false, true].map((inbound) => {') && index.includes('new T.MeshStandardMaterial({ map: boardTexture(0, inbound), roughness: 0.7, side: T.DoubleSide, emissive: \'#ffffff\', emissiveIntensity: 0 });');
  const from = model.indexOf('export function boardTexture(number = 0, inbound = false) {');
  const to = from < 0 ? -1 : model.indexOf('\n}\n', from);
  if (!made || from < 0 || to < 0) throw new Error(`${INDEX} or ${MODEL}: the boards are not made as they were (update capture-cable-boards.mjs)`);
  const legs = [{ id: 'outbound', inbound: false }, { id: 'inbound', inbound: true }];
  return { number: 0, legs, source: model.slice(from, to + 2) };
}

export function boardInputs() {
  const s = boardSource();
  return {
    [`${MODEL} boardTexture`]: sha(s.source),
    [`${INDEX} boards`]: sha(JSON.stringify({ number: s.number, legs: s.legs })),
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
    // (a module the model imports finds a picture with `new URL(file, import.meta.url)`; the page's
    // script has no module address, so it gets one here, as the game's page has its own)
    define: { 'import.meta.url': JSON.stringify('file:///cable-boards.js') },
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/cable-boards-entry.mjs', root)), name: 'FogCityCableBoards', formats: ['iife'], fileName: () => 'cable-boards.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
function pageCapture({ number, legs }) {
  const { T, boardTexture } = window.FogCityCableBoards;
  const out = { images: {}, sizes: {}, probes: {}, texture: {} };
  /** The share of a canvas rectangle's pixels that `test` accepts. */
  const share = (canvas, [x, y, w, h], test) => {
    const d = canvas.getContext('2d').getImageData(x, y, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2])) n++;
    return n / (w * h);
  };
  const cream = (r, g, b) => r > 200 && g > 190 && b > 160;
  const maroon = (r, g, b) => r > 80 && r < 140 && g < 60 && b < 70;
  for (const leg of legs) {
    const tex = boardTexture(number, leg.inbound), canvas = tex.image;
    const name = `board-${leg.id}.png`;
    out.images[name] = canvas.toDataURL('image/png');
    out.sizes[name] = [canvas.width, canvas.height];
    out.texture[leg.id] = { srgb: tex.colorSpace === T.SRGBColorSpace, flipY: tex.flipY, anisotropy: tex.anisotropy };
    // (the destination's row: cream letters on black inside the gold rule; the side board's: maroon on cream)
    out.probes[leg.id] = { ahead: share(canvas, [16, 14, 480, 40], cream), side: share(canvas, [16, 142, 480, 40], maroon), corner: share(canvas, [0, 0, 4, 4], cream) };
  }
  return out;
}

export async function captureCableBoards({ log = console.log } = {}) {
  const board = boardSource();
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // (a page with a real address: a module the model imports makes a URL against the page's)
    const dir = mkdtempSync(join(tmpdir(), 'cable-boards-'));
    writeFileSync(join(dir, 'page.html'), '<!doctype html><html><body></body></html>');
    await page.goto(pathToFileURL(join(dir, 'page.html')).href);
    rmSync(dir, { recursive: true, force: true });
    await page.addScriptTag({ content: code });
    if (errors.length) throw new Error(`the boards' page failed: ${errors.join(' | ')}`);
    const got = await page.evaluate(pageCapture, { number: board.number, legs: board.legs });
    const fonts = await page.evaluate(() => ['bold 36px Georgia', 'bold 36px serif'].map((f) => [f, document.fonts.check(f)]));
    const files = new Map();
    for (const [name, url] of Object.entries(got.images)) files.set(name, Buffer.from(url.split(',')[1], 'base64'));
    // The pictures must be what the game means: the words drawn in their rows.
    for (const [id, p] of Object.entries(got.probes)) {
      if (!(p.ahead > 0.03 && p.ahead < 0.6 && p.side > 0.03 && p.side < 0.6 && p.corner === 0)) throw new Error(`board ${id}: the words did not draw (${JSON.stringify(p)})`);
    }
    const record = {
      format: BOARD_FORMAT, formatVersion: BOARD_FORMAT_VERSION,
      inputs: boardInputs(),
      number: board.number, legs: board.legs,
      images: Object.fromEntries([...files].map(([name, bytes]) => [name, { sha256: sha(bytes), bytes: bytes.length, size: got.sizes[name] }])),
      texture: got.texture, probes: got.probes,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform, fonts: Object.fromEntries(fonts) },
    };
    log(`captured ${files.size} boards (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes) with ${record.capturedWith.browser}`);
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readCableBoards() {
  if (!existsSync(BOARD_FILE)) return null;
  const record = JSON.parse(readFileSync(BOARD_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.images)) {
    const url = new URL(name, BOARD_DIR);
    if (!existsSync(url)) throw new Error(`cable car boards: ${name} is missing (run node visionos/tools/capture-cable-boards.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`cable car boards: ${name} is not the picture its record names (run node visionos/tools/capture-cable-boards.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed boards are stale, or null when they are what the game's drawing code makes now. */
export function cableBoardsStale() {
  let boards;
  try { boards = readCableBoards(); } catch (e) { return e.message; }
  if (!boards) return 'no boards yet';
  if (boards.record.format !== BOARD_FORMAT || boards.record.formatVersion !== BOARD_FORMAT_VERSION) return 'another format';
  const now = boardInputs();
  const changed = Object.keys({ ...now, ...boards.record.inputs }).filter((k) => now[k] !== boards.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = cableBoardsStale();
    if (why) { console.error(`cable car boards are stale (${why}): run node visionos/tools/capture-cable-boards.mjs`); process.exit(1); }
    console.log(`cable car boards up to date (${Object.keys(readCableBoards().record.images).length} pictures)`);
  } else {
    const { record, files } = await captureCableBoards();
    mkdirSync(BOARD_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, BOARD_DIR), bytes);
    writeFileSync(BOARD_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(BOARD_DIR)}`);
  }
}
