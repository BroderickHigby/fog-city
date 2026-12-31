// The badges over the playground's markers as the web game paints them at run time: a dark round
// panel with the kind's disc and letter, the thing's name and its kind (waterfront/playground/view.js
// badgeTexture, a function the module keeps to itself), taken from the game's own code in a browser
// rather than redrawn here: createPlaygroundView is made in the page and a marker added for each
// thing to do the drive carries (the drive core's playgroundInfo); each marker's sprite carries
// its canvas. Also kept: how the game stands and sizes the sprite (its centre, its height over the
// marker) and how it paints it.
// The pictures are PNGs, committed in visionos/FogCityVision/Resources/Playground/ with a record
// (playground-badges.json) of what they were made from. export-scene.mjs puts them on the badges'
// quads (playground.fcm). Text is drawn with the fonts of the machine that captures (the game names
// system-ui and a sans-serif), so a capture on a Mac carries the Mac's typefaces as the game shows
// them there.
//
//   node visionos/tools/capture-playground-badges.mjs           capture and write the pictures and the record
//   node visionos/tools/capture-playground-badges.mjs --check   exit 1 if the game's drawing code changed since, or a picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const BADGE_DIR = new URL('visionos/FogCityVision/Resources/Playground/', root);
export const BADGE_FILE = new URL('playground-badges.json', BADGE_DIR);
export const BADGE_FORMAT = 'fog-city-vision-playground-badges';
export const BADGE_FORMAT_VERSION = 1;
const VIEW = 'waterfront/playground/view.js';
const CHALLENGES = 'waterfront/playground/challenges.mjs';
const TOOLS = ['visionos/tools/capture-playground-badges.mjs', 'visionos/tools/playground-badges-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/** badgeTexture as view.js writes it, and the way addMarker stands its sprite. */
export function badgeSource() {
  const text = read(VIEW);
  const from = text.indexOf('function badgeTexture(kind, name) {');
  const to = from < 0 ? -1 : text.indexOf('\n}\n', from);
  const stand = /const badge = new T\.Sprite\([^\n]*\n\s*badge\.center\.set\([^)]*\);\n\s*badge\.position\.y = [^;]*;/.exec(text)?.[0];
  if (from < 0 || to < 0 || !stand) throw new Error(`${VIEW}: badgeTexture or the badge's sprite not found (the game's badges changed: update capture-playground-badges.mjs)`);
  return { source: text.slice(from, to + 2), stand };
}

/** The game's things to do by kind as the badges name them (challenges.mjs KINDS: label, colour, glyph). */
async function kinds() {
  const { KINDS } = await import('../../waterfront/playground/challenges.mjs');
  return KINDS;
}

export async function badgeInputs() {
  const badge = badgeSource();
  return {
    [`${VIEW} badgeTexture`]: sha(badge.source + '\n' + badge.stand),
    [`${CHALLENGES} KINDS`]: sha(JSON.stringify(await kinds())),
    ...Object.fromEntries(TOOLS.map((t) => [t, sha(read(t))])),
  };
}

/** The things to do the drive carries, as the drive core lists them (id, kind, name). */
async function heldMarkers() {
  const { createDriveCore } = await import('../core/drive-core.mjs');
  const { SLICE_FILE } = await import('./export-slice.mjs');
  const core = createDriveCore(JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8')));
  return core.playgroundInfo().markers.map((m) => ({ id: m.id, kind: m.kind, name: m.name }));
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
      lib: { entry: fileURLToPath(new URL('visionos/tools/playground-badges-entry.mjs', root)), name: 'FogCityPlaygroundBadges', formats: ['iife'], fileName: () => 'playground-badges.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
function pageCapture({ markers }) {
  const { T, createPlaygroundView } = window.FogCityPlaygroundBadges;
  const scene = new T.Scene();
  const view = createPlaygroundView(scene, () => 0);
  for (const m of markers) view.addMarker({ id: m.id, kind: m.kind, name: m.name, start: { x: 0, z: 0 } });
  // (since Dec 30 a badge stands in as NO_BADGE until first shown, and update draws one picture a frame: a frame for each,
  // the eye on the markers, so every badge is shown and drawn as the game draws it)
  for (let i = 0; i < markers.length; i++) view.update(0, { x: 0, y: 0, z: 0 });
  const group = scene.children.find((o) => o.name === 'playground');
  const hex = (canvas, x, y) => { const d = canvas.getContext('2d').getImageData(x, y, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join(''); };
  const alpha = (canvas, x, y) => canvas.getContext('2d').getImageData(x, y, 1, 1).data[3];
  const share = (canvas, [x, y, w, h], test) => {
    const d = canvas.getContext('2d').getImageData(x, y, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2], d[i + 3])) n++;
    return n / (w * h);
  };
  const out = { images: {}, sizes: {}, badges: {}, probes: {}, sprite: null };
  for (const m of markers) {
    const g = group.children.find((o) => o.name === 'playground-marker:' + m.id);
    const sprite = g?.children.find((o) => o.isSprite), mat = sprite?.material, picture = mat?.map?.image;
    if (!picture) throw new Error(`no badge for ${m.id}`);
    out.images[`badge-${m.id}.png`] = picture.toDataURL('image/png');
    out.sizes[`badge-${m.id}.png`] = [picture.width, picture.height];
    out.badges[m.id] = { kind: m.kind, name: m.name, file: `badge-${m.id}.png` };
    // (the disc in the kind's colour round the letter, the dark panel past the name, the clear corners, the pale name)
    out.probes[m.id] = { disc: hex(picture, 40, 80), panel: hex(picture, 480, 80), panelAlpha: alpha(picture, 480, 80), clearCorner: alpha(picture, 2, 2), clearTop: share(picture, [0, 0, 512, 12], (r, g, b, a) => a === 0),
      name: share(picture, [158, 36, 340, 44], (r, g, b) => r > 220 && g > 210 && b > 190) };
    out.sprite = { centre: sprite.center.toArray(), up: sprite.position.y, transparent: mat.transparent, depthWrite: mat.depthWrite, depthTest: mat.depthTest, sizeAttenuation: mat.sizeAttenuation, fog: mat.fog, renderOrder: sprite.renderOrder, colorSpace: mat.map.colorSpace };
  }
  return out;
}

export async function captureBadges({ log = console.log } = {}) {
  const markers = await heldMarkers();
  const KINDS = await kinds();
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // (a page of its own origin: the game's quality switch, which view.js reads, writes the page's address back)
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'game.test' ? route.fulfill({ body: '<!doctype html><title>playground badges</title>', contentType: 'text/html' }) : route.fulfill({ status: 404, body: '' })));
    await page.goto('http://game.test/');
    await page.addScriptTag({ content: code });
    if (errors.length) throw new Error(`the game's playground view did not load: ${errors.join('; ')}`);
    const got = await page.evaluate(pageCapture, { markers });
    const fonts = await page.evaluate(() => ['800 72px system-ui', '700 38px system-ui', '600 26px system-ui'].map((f) => [f, document.fonts.check(f)]));
    const files = new Map();
    for (const [name, url] of Object.entries(got.images)) files.set(name, Buffer.from(url.split(',')[1], 'base64'));
    // The pictures must be what the game means: the kind's disc, a dark panel, clear corners and the name in pale letters.
    for (const [id, p] of Object.entries(got.probes)) {
      const colour = KINDS[got.badges[id].kind].colour.toLowerCase();
      if (!(p.disc === colour && p.panel === '#0f1a1d' && p.panelAlpha > 200 && p.clearCorner === 0 && p.clearTop === 1 && p.name > 0.03 && p.name < 0.6)) throw new Error(`badge ${id}: it did not draw as the game means (${JSON.stringify(p)})`);
    }
    const record = {
      format: BADGE_FORMAT, formatVersion: BADGE_FORMAT_VERSION,
      inputs: await badgeInputs(),
      images: Object.fromEntries([...files].map(([name, bytes]) => [name, { sha256: sha(bytes), bytes: bytes.length, size: got.sizes[name] }])),
      badges: got.badges, sprite: got.sprite, probes: got.probes,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform, fonts: Object.fromEntries(fonts) },
    };
    log(`captured ${files.size} badges (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes) with ${record.capturedWith.browser}`);
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readBadges() {
  if (!existsSync(BADGE_FILE)) return null;
  const record = JSON.parse(readFileSync(BADGE_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.images)) {
    const url = new URL(name, BADGE_DIR);
    if (!existsSync(url)) throw new Error(`playground badges: ${name} is missing (run node visionos/tools/capture-playground-badges.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`playground badges: ${name} is not the picture its record names (run node visionos/tools/capture-playground-badges.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed badges are stale, or null when they are what the game's drawing code makes now. */
export async function badgesStale() {
  let art;
  try { art = readBadges(); } catch (e) { return e.message; }
  if (!art) return 'no badges yet';
  if (art.record.format !== BADGE_FORMAT || art.record.formatVersion !== BADGE_FORMAT_VERSION) return 'another format';
  const now = await badgeInputs();
  const changed = Object.keys({ ...now, ...art.record.inputs }).filter((k) => now[k] !== art.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = await badgesStale();
    if (why) { console.error(`playground badges are stale (${why}): run node visionos/tools/capture-playground-badges.mjs`); process.exit(1); }
    console.log(`playground badges up to date (${Object.keys(readBadges().record.images).length} pictures)`);
  } else {
    const { record, files } = await captureBadges();
    mkdirSync(BADGE_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, BADGE_DIR), bytes);
    writeFileSync(BADGE_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(BADGE_DIR)}`);
  }
}
