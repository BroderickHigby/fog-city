// Builds the small phone game into a folder of its own: node waterfront/phone-race/build.mjs EMPTY_DIR [--web] [--tour]
//
// With --tour it has both pieces of the street, each in a page of its own (tour.mjs): index.html and gate.html. FC_COURSE=gate
// builds the second piece alone, for a look at it (scripts/assets/phone-course.mjs).
//
// The folder holds everything the game needs (about 50 MB, most of it songs) and nothing of the full city: small car files
// (scripts/assets/phone-cars.mjs), and a program without what this race never runs. The iPhone and iPad app carries it, and a
// web server can serve it as it is. With --web it is made for a visitor who waits for every byte: the street in two smaller
// parts (scripts/assets/phone-street-web.mjs), and a page that asks for the files of the start itself (ahead.mjs).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { readyCars } from '../../scripts/assets/phone-cars.mjs';
import { COURSE_ID, COURSES, NOW } from '../../scripts/assets/phone-course.mjs';
import { CRASH_CLIPS } from '../contact-effects/crash-sounds.mjs';
import { KERB_CLIPS } from '../contact-effects/kerb-sounds.mjs';
import { askAhead } from './ahead.mjs';
import { joinSongs, SONGS } from './songs.mjs';

const root = path.dirname(fileURLToPath(import.meta.url)), top = path.resolve(root, '../..'), web = process.argv.includes('--web');
const outDir = path.resolve(process.argv.slice(2).find((it) => !it.startsWith('--')) ?? path.join(top, 'dist/phone'));
/** The pages of the tour, by piece. Each piece is built by a process of its own (FC_TOUR), and then they share one folder. */
const PAGES = Object.freeze({ piers: './', gate: './gate.html' });
const isFirst = COURSE_ID === 'piers', streetFolder = isFirst ? 'street' : `street-${COURSE_ID}`;

/** The files of public/ that the small game reads (as city-assets/, where the full game's build puts them too). */
export const PUBLIC_FILES = Object.freeze([
  ...['asphalt', 'concrete'].flatMap((name) => ['albedo', 'normal', 'orm'].map((kind) => `textures/surfaces/${name}_${kind}.webp`)),
  ...['albedo', 'albedo-low', 'detail', 'detail-low'].map((name) => `textures/facades/facade-kit-${name}.webp`),
  ...['day', 'night'].map((name) => `textures/facades/window-atlas-${name}-1k.webp`),
  ...['day', 'night'].map((name) => `textures/facades/room-test-${name}.webp`),
  'textures/facades/facade-kit.json',
  ...['riptide-spider', 'longshore-roadster'].flatMap((car) => [`models/waterfront-fleet/${car}.lod0.glb`, `models/waterfront-fleet/${car}.glb`, `models/waterfront-fleet/${car}.lod2.glb`]),
  'audio/engine/manifest.json', ...[...CRASH_CLIPS, ...KERB_CLIPS].map((id) => `audio/${id}.mp3`),
]);

/** What the start asks for, in the order in which main.js needs it (names without the build's hash). [before the title view, behind it] */
const START = [[
  'data/world.colliders.bin', 'data/boundary.json', 'data/street.json', 'data/route.json', ...(isFirst ? [] : ['data/world.fine.bin']), 'far-land.bin', 'reflection.webp',
  'window-atlas-day-1k.webp', 'facade-kit.json', 'facade-kit-albedo-low.webp', 'facade-kit-detail-low.webp', 'street-list.json', 'street-pictures.bin', 'street-shapes.bin',
  'people.bin', 'parked-cars.bin', 'foschia-spider.glb', 'foschia-driver.glb', 'riptide-spider.glb', 'riptide-spider.lod2.glb', 'longshore-roadster.glb', 'longshore-roadster.lod2.glb',
], ['street-more-list.json', 'street-more-pictures.bin', 'street-more-shapes.bin', 'riptide-spider.lod0.glb', 'longshore-roadster.lod0.glb']];

/** Parts of the full city's program that this race imports and never runs: [file, what stands in for it]. */
const NEVER_RUN = [
  ['src/render/node-materials.ts', 'export const isGpuMaterialsEnabled = () => false, createGpuGrassMaterial = () => { throw new Error("not in the small race"); };'], // (WebGPU)
  ['waterfront/landscape/fort-point-cover.js', 'export const installFortPointCover = () => {};'], // (the lawn at Fort Point: the race ends 2 miles before it, and looks/ground.js draws the ground)
  ['waterfront/load-time/quality.js', 'export const pageQuality = Object.freeze({ level: "low", source: "flag", cinema: false, handheld: true });'], // (the race has one quality, a phone's: a choice saved by the full city changes nothing here, and the address stays as it is)
  ...(web ? [] : [['waterfront/phone-race/visitors.mjs', 'export const createVisitors = () => null;']]), // (the apps send nothing about their players: the website's counts and the library behind them stay out)
];
const cars = readyCars(), carAt = (file) => cars[path.relative(top, file).split(path.sep).join('/')] ?? file;
const lighter = {
  name: 'small-race-lighter-files', enforce: 'pre',
  async resolveId(id, from) { if (/\/car\/[\w-]+\.glb\?url$/.test(id) && from) { const file = path.resolve(path.dirname(from), id.split('?')[0]), copy = carAt(file); if (copy !== file) return `${copy}?url`; } return null; },
  load(id) { const at = path.relative(top, id.split('?')[0]).split(path.sep).join('/'), found = NEVER_RUN.find(([file]) => file === at); return found ? found[1] : null; },
};
/** Another course (FC_COURSE) keeps its files in a folder of its own beside this one's: gate/looks/parked.json stands in for looks/parked.json, and what it does not have is this one's. */
const own = path.join(top, NOW.folder), isOwn = own !== path.join(root, '/'), inOwn = (file) => { const at = path.relative(root, file), mine = path.join(own, at); return isOwn && !at.startsWith('..') && existsSync(mine) ? mine : null; };
const ofTheCourse = {
  name: 'small-race-course', enforce: 'pre',
  resolveId(id, from) {
    if (!isOwn || !from || !/^\.{1,2}\//.test(id)) return null;
    const [file, how = ''] = id.split(/(?=\?)/), mine = inOwn(path.resolve(path.dirname(from.split('?')[0]), file));
    return mine && mine !== from.split('?')[0] ? mine + how : null;
  },
};
/** `import { radio, songs } from 'virtual:radio'`: the address of the file with all songs, and [{ from: seconds, loud }, ...]. */
const oneRadio = {
  name: 'small-race-one-radio', resolveId: (id) => (id === 'virtual:radio' ? `\0${id}` : null),
  async load(id) {
    if (id !== '\0virtual:radio') return null;
    const { bytes, starts } = joinSongs(await Promise.all(SONGS.map(([name]) => fs.readFile(path.join(root, '../assets/radio', `${name}.mp3`)))));
    const file = this.emitFile({ type: 'asset', name: 'radio.mp3', source: bytes });
    return `export const radio = import.meta.ROLLUP_FILE_URL_${file}, songs = ${JSON.stringify(SONGS.map(([, loud], i) => ({ from: +starts[i].toFixed(2), loud })))};`;
  },
};

/** `import { pages, covers } from 'virtual:tour'`: the page of each piece and its loading pictures [wide, tall]; none when this piece is built alone. */
const theTour = {
  name: 'small-race-tour', resolveId: (id) => (id === 'virtual:tour' ? `\0${id}` : null),
  async load(id) {
    if (id !== '\0virtual:tour') return null;
    if (!process.env.FC_TOUR) return 'export const pages = null, covers = {};';
    const covers = await Promise.all(Object.keys(PAGES).map(async (piece) => `${piece}: [${(await Promise.all(['title.webp', 'title-tall.webp'].map(async (name) => `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'asset', name, source: await fs.readFile(path.join(top, COURSES[piece].folder, name)) })}`))).join(', ')}]`));
    return `export const pages = ${JSON.stringify(PAGES)}, covers = { ${covers.join(', ')} };`;
  },
};
/** The page of another piece: its own loading pictures, and where its street is. */
const itsPage = {
  name: 'small-race-page', transformIndexHtml: { order: 'pre', handler: (html) => (isFirst ? html : html
    .replaceAll(/"\.\/(title(-tall)?\.webp)"/g, (all, name) => { const mine = inOwn(path.join(root, name)); return mine ? `"./${path.relative(root, mine).split(path.sep).join('/')}"` : all; })
    .replace('<link rel="icon"', web ? '$&' : `<meta name="street" content="./${streetFolder}/" />\n    $&`)) },
};

const copy = async (from, to) => { await fs.mkdir(path.dirname(to), { recursive: true }); await fs.copyFile(from, to); };

await fs.mkdir(outDir, { recursive: true });
if ((await fs.readdir(outDir)).length) throw Error('The output folder must be empty: ' + outDir);
if (process.argv.includes('--tour')) { await bothPieces(); process.exit(); }
await build({
  configFile: false, root, publicDir: false, base: './', logLevel: 'warn', plugins: [ofTheCourse, itsPage, lighter, oneRadio, theTour],
  build: {
    outDir, emptyOutDir: false, reportCompressedSize: false, target: 'es2022', chunkSizeWarningLimit: 4000,
    ...(process.env.FC_PROFILE_BUILD ? { minify: false } : {}),
  },
});
for (const file of PUBLIC_FILES) await copy(carAt(path.join(top, 'public', file)), path.join(outDir, 'city-assets', file));
const engines = JSON.parse(await fs.readFile(path.join(top, 'public/audio/engine/manifest.json'), 'utf8'));
for (const file of await fs.readdir(path.join(top, 'public/audio/engine/v8'))) await copy(path.join(top, 'public/audio/engine/v8', file), path.join(outDir, 'city-assets/audio/engine/v8', file));
if (!engines.sets?.v8) throw Error('The engine sounds have no v8 set');
const street = process.env.FC_PHONE_STREET || path.join(own, 'street');
if (web) await forVisitors();
else for (const file of ['street-list.json', 'street-shapes.bin', 'street-pictures.bin']) await copy(path.join(street, file), path.join(outDir, streetFolder, file));

/** The street in two parts, under a name that changes with it (a page of an older release never mixes with it), and the page that asks for all of it. */
async function forVisitors() {
  const { forTheWeb: inTwoParts, isReady, startOfRace, WEB_FILES: names } = await import('../../scripts/assets/phone-street-web.mjs'), made = isReady(street, path.join(street, 'web')), parts = made ? path.join(street, 'web') : await fs.mkdtemp(path.join(os.tmpdir(), 'phone-street-')); // (made once and stored beside it, or made here)
  if (!made) await inTwoParts(street, parts, { eye: startOfRace() });
  const hash = createHash('sha256');
  for (const name of names) hash.update(await fs.readFile(path.join(parts, name)));
  const folder = `street-${hash.digest('hex').slice(0, 10)}`;
  for (const name of names) await copy(path.join(parts, name), path.join(outDir, folder, name));
  if (!made) await fs.rm(parts, { recursive: true });
  const all = (await fs.readdir(outDir, { recursive: true, withFileTypes: true })).filter((it) => it.isFile()).map((it) => path.relative(outDir, path.join(it.parentPath, it.name)).split(path.sep).join('/')), files = [];
  for (const [wave, list] of START.entries()) for (const name of list) {
    const base = path.posix.basename(name), at = all.filter((it) => { const own = path.posix.basename(it); return own === base || (it.startsWith('assets/') && own.replace(/-[\w-]{8}(?=\.\w+$)/, '') === base); });
    if (at.length !== 1) throw Error(`The start asks for ${name}: ${at.length} files have this name (${at.join(', ')})`);
    const bytes = await fs.readFile(path.join(outDir, at[0]));
    files.push([at[0], bytes.length, /\.(json|bin|glb)$/.test(at[0]) ? gzipSync(bytes).length : bytes.length, wave]);
  }
  const page = path.join(outDir, 'index.html'), html = await fs.readFile(page, 'utf8'), mark = '<link rel="icon"';
  if (!html.includes(mark)) throw Error('index.html has changed: no place for the list of files');
  // (one address for the game: a link shared from a phone opens the city on a computer. The key of the counts stands in the city's page)
  const counts = /<meta name="fog-city-analytics"[^>]*>/.exec(await fs.readFile(path.join(root, '../index.html'), 'utf8'))?.[0];
  if (!counts) throw Error('waterfront/index.html has changed: no key for the anonymous counts');
  await fs.writeFile(page, html.replace(mark, () => `<link rel="canonical" href="https://fogcity.fun/" />\n    ${counts}\n    <meta name="street" content="./${folder}/" />\n    <script>window.__ahead = (${askAhead})(${JSON.stringify(files)});</script>\n    ${mark}`));
}
// The commit it was made from (ios/Tools/embed-game.sh asks for this file, and the app writes it into its launch record).
let revision = 'unknown';
try { revision = execFileSync('git', ['-C', top, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* not a checkout */ }
await fs.writeFile(path.join(outDir, 'release.json'), JSON.stringify({ revision }) + '\n');

await tellSize();

async function tellSize() {
  let bytes = 0; const files = (await fs.readdir(outDir, { recursive: true, withFileTypes: true })).filter((it) => it.isFile());
  for (const it of files) bytes += (await fs.stat(path.join(it.parentPath, it.name))).size;
  console.log(`The small phone game: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB in ${outDir}`);
}
/** Both pieces in one folder. Cars, people, songs and the program's other parts are the same files, under the same names. */
async function bothPieces() {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'small-race-'));
  try {
    for (const [piece, page] of Object.entries(PAGES)) {
      const made = path.join(work, piece), own = { FC_COURSE: piece, FC_TOUR: '1', FC_PHONE_STREET: (piece === 'piers' ? process.env.FC_PHONE_STREET : process.env[`FC_PHONE_STREET_${piece.toUpperCase()}`]) ?? '' };
      execFileSync(process.execPath, [fileURLToPath(import.meta.url), made, ...(web ? ['--web'] : [])], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...own } });
      await fs.rename(path.join(made, 'index.html'), path.join(made, page === './' ? 'index.html' : page));
      for (const it of await fs.readdir(made, { recursive: true, withFileTypes: true })) {
        if (!it.isFile()) continue;
        const from = path.join(it.parentPath, it.name), to = path.join(outDir, path.relative(made, from));
        if (!existsSync(to)) await copy(from, to);
        else if (!(await fs.readFile(from)).equals(await fs.readFile(to))) throw Error(`Two pieces have another file under the same name: ${path.relative(made, from)}`);
      }
    }
  } finally { await fs.rm(work, { recursive: true, force: true }); }
  await tellSize();
}
