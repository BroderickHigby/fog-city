// The standalone preview shares the shipped SF tiles, models and textures with
// the parent game. Build into a fresh folder, then put its index in service last.
import { build } from 'vite';
import { deferRenderer } from './menu-starts/defer.mjs';
import { execFileSync } from 'node:child_process';
import { gzipSync, brotliCompress, constants as zlibConstants } from 'node:zlib';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { STREET_TABLES, packTables, readTablesSteps } from './load-time/street-tables.mjs';
import { runSteps } from './air-perf/steps.mjs';
import { encodeCrowdPack } from './load-time/crowd-pack.mjs';
import { writeOpeningCab } from './load-time/cab-pack.mjs';
import { writeGridFleet } from './load-time/grid-fleet.mjs';
import { writeWalkingDog } from './load-time/dog-pack.mjs';
import { packPictures } from './load-time/small-pictures.mjs';
import { singlePictures, smallPictures } from '../scripts/assets/small-pictures.mjs';
import { encodeStreetPack } from './load-time/street-pack.mjs';
import { factsForPack, withFacts } from './load-time/house-facts.mjs';
import { sizeOpeningPlan, wireSize } from './load-time/opening-plan.mjs';
import { firstStartText } from './menu-starts/first-start.mjs';
import { onceMore } from './load-time/stands-still.mjs';
import { DRAWN_STARTS, FERRY_START } from './sticky/opening-starts.mjs';
import { cutColliderPack, inStartPack, ownTables, splitTables } from './load-time/start-area.mjs';
import { streetsOfStarts } from './load-time/start-streets.mjs';
import { thriftyThree } from './load-time/three-thrift.mjs';
import { PROGRAMS_PLACE, writeLists } from './load-time/program-files.mjs';
import { gradedPlaces } from './city-surfaces/course-grade.mjs';
import { packGrades } from './city-surfaces/grade-pack.mjs';
import { prepareWorld } from './world.mjs';
import { stepMarks } from './load-time/step-marks.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';

const root=fileURLToPath(new URL('.',import.meta.url));
const args = process.argv.slice(2);
const unknown = args.find(arg => arg.startsWith('-') && !['--public-release','--check-host-limits','--small-race'].includes(arg));
if (unknown) throw Error('Unknown waterfront build option: ' + unknown);
const release = args.includes('--public-release');
const paths = args.filter(arg => !arg.startsWith('-'));
const checkHost = args.includes('--check-host-limits');
if (checkHost && !release) throw Error('--check-host-limits requires --public-release.');
// The small race for phones (phone-race/) at race/: a test page. No page links to it, and search engines leave it out.
// Only the website's release asks for it; the Mac app carries the city alone.
const smallRace = args.includes('--small-race');
if (smallRace && !release) throw Error('--small-race requires --public-release.');
if (paths.length > 2) throw Error('Expected an output directory and optional offline map.');
const [output, offlineMap] = paths;
if (release && offlineMap) throw Error('The public release accepts only an output directory.');
const outDir = path.resolve(output ?? path.join(root, '../dist-waterfront'));
const source = path.resolve(root, '../public');
const target = path.join(outDir, 'city-assets');
const galleries = [
  ['photos', 'photos/', 'photo-library/index.json', 'Search city photographs'],
  ['streetView', 'street-view/', 'street-view/index.json', 'Google Street View index'],
  ['major', 'major/', 'major-sights/results.json', 'San Francisco sight evaluations'],
  ['coverage', 'city/', 'city/coverage.json', 'San Francisco photo map'],
  ['landmarks', '', 'catalog.json', 'Landmark photographs and meshes'],
];
// The galleries cross-link each other and use a separately installed photo archive.
const hasPhotoArchive = !release && galleries.every(([, , index]) =>
  existsSync(path.join(source, 'landmark-studies', index)));
const entries = {grid: path.join(root, 'menu-starts/grid.js'), game: path.join(root, 'index.html'), mac: path.join(root, 'mac/index.html'), privacy: path.join(root, 'privacy/index.html'), support: path.join(root, 'support/index.html'), storefrontCredits: path.join(root, 'north-beach/credits.html'), strava: path.join(root, 'strava/index.html')};
const links = [];
if (hasPhotoArchive) {
  for (const [key, directory, , label] of galleries) {
    const page = 'landmark-studies/' + directory + 'index.html';
    entries[key] = path.join(root, page);
    links.push('<a href="./' + page + '" target="_blank" rel="noopener">' + label + '</a>');
  }
}
await fs.mkdir(outDir, {recursive: true});
if (release) {
  if (await fs.realpath(outDir) !== outDir || (await fs.readdir(outDir)).length)
    throw Error('The public release requires an empty output directory without symlinks.');
  const { copyReleaseAssets } = await import('./release-assets.mjs');
  const { BINARY_LIMITS } = await import('../scripts/build-web.ts');
  await copyReleaseAssets(root, source, target, BINARY_LIMITS.maxFileBytes);
}
// Gzip the reversible filters at build time. Leave the original files in
// city-assets for old pages, unsupported browsers and independent retries.
// Also write a Brotli copy (6 to 12% smaller) for browsers whose
// DecompressionStream accepts 'brotli' (Safari 18.4+, Firefox 147+). Both
// copies inflate to the same bytes. Brotli quality 11 is slow, so the copies
// compress on the thread pool while Vite builds, and are cached.
await fs.mkdir(path.join(outDir, 'assets'), { recursive: true });
const brotli = promisify(brotliCompress);
const brotliCopies = [];
// The loading bar's sizes of the Brotli copies, by the name of their gzip copy.
const brotliSizes = {};
// The packs change rarely: keep each Brotli copy in a local cache, keyed by the gzip hash.
const brotliCache = path.join(root, '../node_modules/.cache/fog-city-brotli');
async function brotliCopy(base, bytes) {
  const cached = path.join(brotliCache, base + '.q11.br.bin');
  try {
    return await fs.readFile(cached);
  } catch {
    const br = await brotli(bytes, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
      [zlibConstants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
    // (write and rename, so an interrupted build leaves no half file in the cache)
    await fs.mkdir(brotliCache, { recursive: true });
    const temp = cached + '.' + process.pid;
    await fs.writeFile(temp, br);
    await fs.rename(temp, cached);
    return br;
  }
}
// Both copies of one pack share the hash of the gzip file (<base>.bin, <base>.br.bin): they hold the same bytes.
async function writePack(name, bytes) {
  const packed = gzipSync(bytes, { level: 9 });
  const base = name + '-' + createHash('sha256').update(packed).digest('hex').slice(0, 16);
  await fs.writeFile(path.join(outDir, 'assets', base + '.bin'), packed);
  brotliCopies.push(brotliCopy(base, bytes).then(async br => {
    await fs.writeFile(path.join(outDir, 'assets', base + '.br.bin'), br);
    brotliSizes['assets/' + base + '.bin'] = wireSize('assets/' + base + '.br.bin', br);
  }));
  return base + '.bin';
}
const colliders = await fs.readFile(path.join(source, 'tiles/sf/world.colliders.bin'));
// The start-area tiles come first; the page fetches the rest after the first
// frame (load-time/start-area.mjs). Both are plain FCWC v1 packs.
// Behind each stands what the survey says of its houses, from the tiles' own files, for the drawn city (load-time/house-facts.mjs).
const surveyed = async pack => withFacts(encodeStreetPack(pack), await factsForPack(pack, async id => JSON.parse(await fs.readFile(path.join(source, 'tiles/sf', id + '.collider.json'), 'utf8'))));
const [startStreets, restStreets] = await Promise.all(cutColliderPack(colliders, inStartPack).map(surveyed));
const packName = await writePack('streets-start', startStreets);
const restName = await writePack('streets-rest', restStreets);
const tables = await Promise.all(STREET_TABLES.map(file =>
  fs.readFile(path.join(source, 'tiles/sf', file), 'utf8')));
// The records near the start first, the others after the first frame (load-time/start-area.mjs).
const allTables = Object.fromEntries(tables.map((table, i) => [STREET_TABLES[i], JSON.parse(table)])), tableParts = splitTables(allTables);
/** The bytes of a pack with these records. What the game reads out of it is what went in. */
const recordPack = records => {
  const bytes = packTables(records);
  if (JSON.stringify(runSteps(readTablesSteps(bytes))) !== JSON.stringify(records)) throw Error('Street table round trip failed');
  return bytes;
};
const encoded = recordPack(tableParts.start);
const tableName = await writePack('street-tables-start', encoded);
const restTables = recordPack(tableParts.rest);
const restTableName = await writePack('street-tables-rest', restTables);
// The race courses as the whole city has them: worked out here once, and not at every start (city-surfaces/grade-pack.mjs).
const record = file => JSON.parse(tables[STREET_TABLES.indexOf(file)]);
const city = prepareWorld(new Uint8Array(colliders), record('roads.json'), record('boundary.json')), grades = packGrades(city.world, gradedPlaces());
const gradeName = await writePack('course-grades', grades);
// A start outside the start area reads the streets of its own race beside the start pack (load-time/start-streets.mjs).
// start -> [its street pack, its records]: each [file, bytes when it is open, bytes of the gzip file].
const ownStreets = Object.fromEntries(await Promise.all([...streetsOfStarts(city.roads)].map(async ([id, own]) => {
  const records = recordPack(ownTables(allTables, own));
  const file = async (name, bytes) => { const file = await writePack(name + '-' + id, bytes); return [file, bytes.length, (await fs.stat(path.join(outDir, 'assets', file))).size]; };
  return [id, [await file('streets', await surveyed(cutColliderPack(colliders, (ix, iz) => !own(ix, iz))[1])), await file('street-tables', records)]];
})));
const { lods } = JSON.parse(await fs.readFile(path.join(source, 'models/humanoid-vat.json'), 'utf8')).models.adult;
const walks = await Promise.all([0, 1].map(async i => {
  const bytes = await fs.readFile(path.join(source, 'models', 'humanoid-vat-adult-lod' + i + '.bin'));
  const file = await writePack('walk-' + i, encodeCrowdPack(bytes, lods[i]));
  return { file, size: bytes.length };
}));

// The promenade's walking dog, packed (load-time/dog-pack.mjs): the same model and walk frames in 0.18 MB of
// gzip, not 0.67 MB. promenade/view.js imports the source file; the build hands it this one instead.
const walkingDog = await writeWalkingDog(path.join(outDir, 'assets'));
// Small copies of the pictures that the start view wears (load-time/small-pictures.mjs): the full ones come after the first frame.
const pictures = await smallPictures(), picturePack = packPictures(pictures);
const pictureFile = 'small-pictures-' + createHash('sha256').update(picturePack).digest('hex').slice(0, 8) + '.bin';
await fs.writeFile(path.join(outDir, 'assets', pictureFile), picturePack);
// (those that only a few starts wear: one file each, small-<name>-<hash>.webp, which the gate lets through at once)
const singles = Object.fromEntries(await Promise.all((await singlePictures()).map(async ([key, bytes]) => {
  const file = `small-${key.replace(/^asset:|\.\w+$/g, '')}-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.webp`;
  await fs.writeFile(path.join(outDir, 'assets', file), bytes);
  return [key, './assets/' + file];
})));
const dogImport = '../assets/walking-dog.glb?url', dogModule = '\0packed-walking-dog';
let dogSwapped = false;
// Every import() of the game goes through Vite's preload helper. There, a module that does not arrive is asked for
// again (load-time/second-try.mjs).
const preloadHelper = '\0vite/preload-helper.js', importOnce = 'return baseModule().catch(';
let importsAgain = false, threeSwapped = false;
// (a chunk's import(`./name.js`), as Rolldown writes it)
const chunkImport = /\bimport\((`|"|')(\.\/[^`"'$]+\.js)\1\)/g;

await build({
  configFile: false, root, publicDir: false, base: './',
  define: {
    __OPENING_CAB__: JSON.stringify(await writeOpeningCab(path.join(outDir, 'assets'))),
    __GRID_FLEET__: JSON.stringify(await writeGridFleet(source, path.join(outDir, 'assets'))),
    __SMALL_PICTURES__: JSON.stringify({ file: './assets/' + pictureFile, keys: pictures.map(([key]) => key), singles }),
  },
  plugins: [{
    name: 'packed-walking-dog',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === dogImport && importer === path.join(root, 'promenade/view.js')) return dogModule;
    },
    load(id) {
      if (id !== dogModule) return;
      dogSwapped = true;
      return 'export default ' + JSON.stringify('./assets/' + walkingDog) + ';';
    },
    buildEnd(error) {
      if (!error && !dogSwapped) this.error('promenade/view.js no longer imports ' + dogImport + ': update the packed walking dog step');
    },
  }, {
    name: 'second-try-for-imports',
    transform(code, id) {
      if (id !== preloadHelper || code.split(importOnce).length !== 2) return;
      importsAgain = true;
      return { code: `import { importAgain } from ${JSON.stringify(path.join(root, 'load-time/second-try.mjs'))};\n` +
        code.replace(importOnce, 'return importAgain(baseModule).catch('), map: null };
    },
    buildEnd(error) {
      if (!error && !importsAgain) this.error("Vite's preload helper has changed: update the second try for imports");
    },
    generateBundle: {
      order: 'post',
      handler(options, bundle) {
        let count = 0;
        for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk') {
          chunk.code = chunk.code.replace(chunkImport, (all, quote, file) => {
            count++;
            return `import(${quote}${file}${quote}+(globalThis.__fcAgain||${quote}${quote}))`;
          });
        }
        if (!count) this.error('No import() found in the built game: update the second try for imports');
        console.log(`second try: ${count} imports`);
      },
    },
  }, {
    // (fewer graphics programs for the same pictures: load-time/three-thrift.mjs)
    name: 'thrifty-three',
    transform(code, id) {
      if (!/[\\/]three[\\/]build[\\/]three\.module\.js$/.test(id.split('?')[0])) return;
      threeSwapped = true;
      return { code: thriftyThree(code), map: null };
    },
    buildEnd(error) {
      if (!error && !threeSwapped) this.error('The game no longer builds on three.module.js: update load-time/three-thrift.mjs');
    },
  }, {
    name: 'preload-driving-world',
    transformIndexHtml: {
      order: 'post',
      async handler(_html, ctx) {
        if (ctx.filename !== entries.game) return;
        // Start the menu without waiting for the full simulation module. Both
        // entries import the same grid and radio, evaluated once by the browser.
        const files = Object.values(ctx.bundle);
        const grid = files.find(file => file.type === 'chunk' && file.facadeModuleId === entries.grid);
        if (!grid) throw Error('Missing starting grid module');
        // The loading bar (load-time/bar.js) needs what the start downloads: the page's own
        // scripts and styles, the street pack and the listed files, each with its size.
        const scripts = new Set();
        const collect = name => {
          const chunk = ctx.bundle[name];
          if (!chunk || scripts.has(name)) return;
          scripts.add(name);
          for (const css of chunk.viteMetadata?.importedCss ?? []) scripts.add(css);
          for (const dep of chunk.imports ?? []) collect(dep);
        };
        for (const file of files) if (file.type === 'chunk' && file.isEntry && [entries.game, entries.grid].includes(file.facadeModuleId)) collect(file.fileName);
        const { plan, missing } = await sizeOpeningPlan({
          bundle: files.map(file => ({ fileName: file.fileName, get bytes() { return Buffer.from(file.type === 'chunk' ? file.code : file.source); } })),
          scripts: [...scripts], cityRoots: [target, source], assetDir: path.join(outDir, 'assets'),
          pack: { name: 'assets/' + packName, bytes: (await fs.stat(path.join(outDir, 'assets', packName))).size },
        });
        if (missing.length) console.warn('Loading bar: the opening plan lists files this build does not have: ' + missing.join(', '));
        // The poster of the loading screen (menu-starts/pick.mjs), for the page's very first paint: its two sizes by name, and
        // a soft first view, 0.4 kB in the page itself, which is there before the file is.
        const posterFiles = async (stem) => {
          const names = Object.fromEntries(['wide', 'phone'].map(size => {
            const name = 'menu-starts/' + (size === 'wide' ? stem + '.webp' : stem + '.phone.webp');
            const file = files.find(file => file.type === 'asset' && file.originalFileNames?.some(from => from.replaceAll('\\', '/').endsWith(name)));
            if (!file) throw Error('The build has no ' + name);
            return [size, './' + file.fileName];
          }));
          return { ...names, preview: 'data:image/webp;base64,' + await fs.readFile(path.join(root, 'menu-starts', stem + '.preview.webp'), 'base64') };
        };
        const { preview, ...poster } = await posterFiles('poster');
        // The graphics programs of each opening race (load-time/program-list.mjs). Without the file the races make them when they need them.
        const programs = await fs.readFile(path.join(root, 'load-time', 'programs.json'), 'utf8').then(JSON.parse, () => null);
        // An opening race has a photo of its own place. (window.__fcStart, drawn just before it: menu-starts/first-start.mjs)
        const starts = Object.fromEntries(await Promise.all(DRAWN_STARTS.filter(id => id !== FERRY_START).map(async id => [id, await posterFiles('posters/' + id)])));
        // The iPhone and Mac apps read the names from opening-picture.json: they show the poster before their page does.
        await fs.writeFile(path.join(outDir, 'opening-picture.json'), JSON.stringify(poster) + '\n');
        // Brotli browsers fetch the .br.bin copies: the page swaps these names and sizes in.
        await Promise.all(brotliCopies);
        plan.brotli = brotliSizes;
        // WebKit can download a cross-origin fetch preload twice even here on
        // the same origin. Share the actual request and consume its body once.
        return [{ tag: 'script', injectTo: 'head-prepend', attrs: { type: 'module', crossorigin: true, src: './' + grid.fileName } },
          { tag: 'script', injectTo: 'head', children:
          `${firstStartText()}
          window.__fcPoster = ${JSON.stringify({ ...poster, preview, starts })};
          window.__fcOpeningPlan = ${JSON.stringify(plan)};
          ${PROGRAMS_PLACE}${JSON.stringify(programs && await writeLists(programs, outDir))};
          // These files are asked for directly, the second time too (a file without an answer is asked for once more when nothing comes any more:
          // load-time/stands-still.mjs). The game's own loader holds what it does not know until the race runs.
          const get = window.fetch.bind(window), onceMore = ${onceMore};
          // The list of this start's graphics programs (load-time/programs.json), or null: Safari and phones make their programs in
          // another way. The first page asks for it once it stands (load-time/early-programs.mjs), else it comes with the code.
          window.__fcProgramList = (() => {
            let list = null;
            return priority => {
              const file = window.__fcPrograms?.[window.__fcStart];
              if (!file || navigator.vendor.startsWith('Apple') || matchMedia('(pointer: coarse)').matches) return null;
              return list ??= onceMore((again, signal) => get(file + again, { priority, signal }).then(r => r.ok ? r.json() : null).catch(() => null)).then(its => its ?? (list = null));
            };
          })();
          // When the player wants the game (menu-starts/online.js), or before it, as the game loads behind the start menu (load-time/early-city.mjs).
          window.__fcStartPacks = () => window.__fcAskPacks();
          window.__fcAskPacks = () => {
            window.__fcAskPacks = () => {};
            // (behind the start menu the first page has asked for the list: menu-starts/grid.js)
            if (document.documentElement.classList.contains('loading-photo')) window.__fcProgramList('high');
            if (typeof DecompressionStream === 'undefined') return;
            // Prefer the smaller Brotli copy where the browser can inflate it.
            let codec = 'gzip';
            try { new DecompressionStream('brotli'); codec = 'brotli'; } catch {}
            window.__fcOpeningCodec = codec;
            const brotli = codec === 'brotli', pick = file => brotli ? file.replace(/\.bin$/, '.br.bin') : file;
            // With Brotli the loading bar waits for the Brotli copies: their names and sizes.
            const opening = window.__fcOpeningPlan;
            if (brotli) for (const [file, size] of Object.entries(opening.brotli ?? {})) {
              const br = pick(file);
              if (opening.pack?.[0] === file) opening.pack = [br, Array.isArray(size) ? size[1] : size];
              for (const part of [opening.first, opening.late]) if (part && file in part) { delete part[file]; part[br] = size; }
            }
            // The loading bar reads each body as it arrives: plan.got for the street pack, plan.seen for the others.
            const inflate = (request, size, file) => request.then(r => {
              if (!r.ok || !r.body) return null;
              const plan = window.__fcOpeningPlan, seen = plan.seen ??= {};
              const body = r.body.pipeThrough(new TransformStream({ transform(part, to) {
                if (file === plan.pack?.[0]) plan.got += part.byteLength; else seen[file] = (seen[file] ?? 0) + part.byteLength;
                to.enqueue(part);
              } }));
              return new Response(body.pipeThrough(new DecompressionStream(codec))).arrayBuffer();
            }).then(bytes => bytes?.byteLength === size ? bytes : null).catch(() => null);
            window.__fcOpeningPack = onceMore((again, signal) => inflate(get(pick('./assets/${packName}') + again, { signal }), ${startStreets.length}, pick('assets/${packName}')));
            // The other street tiles and records, in a worker: a main thread busy with the first frame must not
            // hold the stream and the line (a page without workers reads them here). Each worker starts now,
            // while the page waits for its files: a worker made at the busy end of the start runs only when
            // the main thread is free again, and its request would begin that late. (one that fails before
            // it is used is dropped: the request then makes a new one)
            const late = (file, size) => {
              file = pick(file);
              const url = new URL('./assets/' + file, location.href).href;
              const job = 'onmessage=async e=>{try{const r=await fetch(e.data[0],{priority:e.data[1]});' +
                'if(!r.ok||!r.body)throw 0;const s=r.body.pipeThrough(new TransformStream({transform(p,t){postMessage(p.byteLength);t.enqueue(p)}}));' +
                'const b=await new Response(s.pipeThrough(new DecompressionStream("' + codec + '"))).arrayBuffer();' +
                'postMessage(b,[b])}catch{postMessage(null)}}';
              const spawn = () => {
                const source = URL.createObjectURL(new Blob([job], {type: 'text/javascript'}));
                const worker = new Worker(source);
                URL.revokeObjectURL(source);
                return worker;
              };
              let waiting = null;
              try { waiting = spawn(); waiting.onerror = () => { waiting = null; }; } catch {}
              return (priority = 'high') => onceMore((again, signal) => new Promise(resolve => {
                const here = () => resolve(inflate(get(url + again, { priority, signal }), size, 'assets/' + file));
                if (again) return here();
                try {
                  const worker = waiting ?? spawn();
                  waiting = null;
                  worker.onmessage = e => {
                    // (a part has come in: a start that still moves, load-time/stands-still.mjs. The bar does not count it)
                    if (typeof e.data === 'number') { opening.away = (opening.away ?? 0) + e.data; return; }
                    worker.terminate(); e.data?.byteLength === size ? resolve(e.data) : here();
                  };
                  worker.onerror = () => { worker.terminate(); here(); };
                  signal.onabort = () => worker.terminate();
                  worker.postMessage([url, priority]);
                } catch { here(); }
              }));
            };
            // The street records come with the street pack: the world is built in one long
            // task once both are in, and then runs while the taxi and the rest of the start still download.
            // Asked for when the game began (after its 1.7 MB script), they came last but one, and on a slow
            // processor that task then waited for them (2026-12-24, cloud at 12 Mbps: 'world' 1.2 s later).
            const tables = onceMore((again, signal) => inflate(get(pick('./assets/${tableName}') + again, { signal }), ${encoded.length}, pick('assets/${tableName}')));
            const grades = onceMore((again, signal) => inflate(get(pick('./assets/${gradeName}') + again, { signal }), ${grades.length}, pick('assets/${gradeName}')));
            // The streets of this start's own race, where the start pack does not have them: with it, and the loading bar counts them.
            // (A phone reads the whole city before its first picture: load-time/start-world.mjs.)
            const [near, nearTables] = matchMedia('(pointer: coarse)').matches ? [] : (${JSON.stringify(ownStreets)}[window.__fcStart] ?? []).map(([file, size, packed]) => {
              const asset = pick('assets/' + file);
              opening.first[asset] = brotli ? opening.brotli?.['assets/' + file] ?? packed : packed;
              return onceMore((again, signal) => inflate(get('./' + asset + again, { signal }), size, asset));
            });
            window.__fcOpeningExtras = () => ({
              tables,
              grades,
              near,
              nearTables,
              // The other street tiles and records: asked for once the near street is in (main.js upgradeWorld), or at once by
              // a page that waits for the whole city.
              rest: late('${restName}', ${restStreets.length}),
              restTables: late('${restTableName}', ${restTables.length}),
              // The walkers' animation, asked for once 'after' resolves (the taxi and the sky picture are in). With
              // 'detailed' (the first race: its first picture stands), the detailed one, the first, comes then, in a worker.
              walks: (after, detailed) => ${JSON.stringify(walks)}.map(({file, size}, i) => {
                if (i || !detailed) return Promise.resolve(after).then(() => onceMore((again, signal) => inflate(get(pick('./assets/' + file) + again, { priority: 'low', signal }), size, pick('assets/' + file))));
                const load = late(file, size);
                return detailed.then(() => load());
              })
            });
          };` }];
      },
    },
  }, {
    name: 'local-photo-gallery-links',
    transformIndexHtml: html => html.replace('<!-- local-photo-galleries -->', links.join('\n        ')),
  }, ...(process.env.FC_STEPS ? [stepMarks(root)] : [])], // (FC_STEPS=1: the time of each step of the start and of each part of a frame, for a test)
  build: {
    // (the districts' fonts stay files: each loads only when its name shows)
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    outDir, emptyOutDir: false, reportCompressedSize: false, target: 'es2022',
    // (FC_PROFILE_BUILD=1: readable function names for frame-time profiles, scripts/qa/waterfront/frame-test.mjs)
    ...(process.env.FC_PROFILE_BUILD ? { minify: false } : {}),
    rolldownOptions: {
      input: entries,
      output: release ? {
        codeSplitting: {
          groups: [
            // Claim the menu and its static dependencies first. The game reuses
            // that module, so Play and the radio keep a single instance.
            { name: 'grid', priority: 2, test: id => id === entries.grid },
            // What the first page does beside it comes in a file of its own, and the game reuses that one, too.
            { name: 'early', priority: 2, test: id => ['early-programs', 'early-city'].some(name => id === path.join(root, 'load-time', name + '.mjs')) },
            // Cache Three separately from city edits. Only group startup code,
            // leaving dynamic districts, CSS and Vite's shared page helpers alone.
            { name: 'three', priority: 1, tags: ['$initial'], test: /[/\\]node_modules[/\\]three[/\\]/ },
            { name: 'driving', tags: ['$initial'], minShareCount: 2,
              test: id => path.isAbsolute(id) && /\.[cm]?[jt]s$/.test(id) },
          ],
        },
      } : undefined,
    },
  },
});
const home = path.join(outDir, 'index.html');
await fs.writeFile(home, deferRenderer(await fs.readFile(home, 'utf8')));
// (the license texts of the districts' fonts go out with the fonts; the Menu links to them)
await fs.mkdir(path.join(outDir, 'fonts/districts'), { recursive: true });
await fs.copyFile(path.join(root, 'fonts/districts/LICENSES.txt'), path.join(outDir, 'fonts/districts/LICENSES.txt'));
await fs.copyFile(path.join(root, 'mac/Fog-City.webloc'), path.join(outDir, 'mac/Fog-City.webloc'));
// The icons and the web manifest, as they are (index.html links them with vite-ignore; scripts/icons/make-icons.sh).
await fs.cp(path.join(root, 'icons'), path.join(outDir, 'icons'), { recursive: true });
if (smallRace) {
  const race = path.join(outDir, 'race'), page = path.join(race, 'index.html'), canonical = /<link rel="canonical"[^>]*>/;
  execFileSync(process.execPath, [path.join(root, 'phone-race/build.mjs'), race, '--web'], { stdio: 'inherit' });
  const html = await fs.readFile(page, 'utf8');
  if (!canonical.test(html)) throw Error('The page of the small race has changed: no place to say that it is a test page');
  await fs.writeFile(page, html.replace(canonical, '<meta name="robots" content="noindex" />'));
}
if (checkHost) {
  const { checkHostLimits, BINARY_LIMITS } = await import('../scripts/build-web.ts');
  const report = checkHostLimits(outDir, BINARY_LIMITS);
  // (The small race has all its songs in one file: phone-race/songs.mjs. A player takes such a file piece by piece while it plays,
  // so nobody waits for it, and only what the hosts can carry counts. The smallest of them, Cloudflare, stops at 25 MiB a file.)
  const problems = report.problems.filter((it) => !(Number(/^race\/assets\/radio-[\w-]+\.mp3: (\d+) bytes, over/.exec(it)?.[1]) <= 25 * 2 ** 20));
  if (problems.length) throw Error(problems.join('\n'));
  console.log(`Waterfront host limits passed (${report.files} files, ${report.totalBytes} bytes).`);
}
if (!release) {
  try { await fs.symlink(source, target, 'dir'); }
  catch (error) {
    if (error.code !== 'EEXIST' || await fs.realpath(target) !== await fs.realpath(source)) throw error;
  }
}

// Optional standalone OSM map export to include alongside this preview.
if (offlineMap) {
  const { addOfflineFlight } = await import('./offline-flight.mjs');
  const offline = await fs.readFile(offlineMap, 'utf8');
  const manifest = JSON.parse(await fs.readFile(path.join(source,'tiles/sf/manifest.json'), 'utf8'));
  await fs.writeFile(path.join(outDir,'san-francisco-offline-map.html'), addOfflineFlight(offline, manifest.tiles));
}
