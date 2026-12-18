// The standalone preview shares the shipped SF tiles, models and textures with
// the parent game. Build into a fresh folder, then put its index in service last.
import { build } from 'vite';
import { deferRenderer } from './menu-starts/defer.mjs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { STREET_TABLES, encodeTables, decodeTables } from './load-time/street-tables.mjs';
import { encodeCrowdPack } from './load-time/crowd-pack.mjs';
import { writeOpeningCab } from './load-time/cab-pack.mjs';
import { writeGridFleet } from './load-time/grid-fleet.mjs';
import { encodeStreetPack } from './load-time/street-pack.mjs';
import { cutColliderPack, inStartPack, splitTables, TABLE_SPLITS } from './load-time/start-area.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';

const root=fileURLToPath(new URL('.',import.meta.url));
const args = process.argv.slice(2);
const unknown = args.find(arg => arg.startsWith('-') && !['--public-release','--check-host-limits'].includes(arg));
if (unknown) throw Error('Unknown waterfront build option: ' + unknown);
const release = args.includes('--public-release');
const paths = args.filter(arg => !arg.startsWith('-'));
const checkHost = args.includes('--check-host-limits');
if (checkHost && !release) throw Error('--check-host-limits requires --public-release.');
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
const entries = {grid: path.join(root, 'menu-starts/grid.js'), game: path.join(root, 'index.html'), mac: path.join(root, 'mac/index.html'), privacy: path.join(root, 'privacy/index.html'), support: path.join(root, 'support/index.html'), storefrontCredits: path.join(root, 'north-beach/credits.html')};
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
await fs.mkdir(path.join(outDir, 'assets'), { recursive: true });
async function writePack(name, bytes) {
  const packed = gzipSync(bytes, { level: 9 });
  const hash = createHash('sha256').update(packed).digest('hex').slice(0, 16);
  const file = name + '-' + hash + '.bin';
  await fs.writeFile(path.join(outDir, 'assets', file), packed);
  return file;
}
const colliders = await fs.readFile(path.join(source, 'tiles/sf/world.colliders.bin'));
// The start-area tiles come first; the page fetches the rest after the first
// frame (load-time/start-area.mjs). Both are plain FCWC v1 packs.
const [startColliders, restColliders] = cutColliderPack(colliders, inStartPack);
const packName = await writePack('streets-start', encodeStreetPack(startColliders));
const restName = await writePack('streets-rest', encodeStreetPack(restColliders));
const tables = await Promise.all(STREET_TABLES.map(file =>
  fs.readFile(path.join(source, 'tiles/sf', file), 'utf8')));
// The records near the start first, the others after the first frame (load-time/start-area.mjs).
const tableParts = splitTables(Object.fromEntries(tables.map((table, i) => [STREET_TABLES[i], JSON.parse(table)])));
const text = '{' + tables.map((table, i) => JSON.stringify(STREET_TABLES[i]) + ':' +
  (tableParts.start[STREET_TABLES[i]] === undefined || TABLE_SPLITS.every(([file]) => file !== STREET_TABLES[i])
    ? table : JSON.stringify(tableParts.start[STREET_TABLES[i]]))).join(',') + '}';
const encoded = encodeTables(text);
if (decodeTables(encoded) !== text) throw Error('Street table round trip failed');
const tableName = await writePack('street-tables-start', encoded);
const restText = JSON.stringify(tableParts.rest), restTables = encodeTables(restText);
if (decodeTables(restTables) !== restText) throw Error('Street table rest round trip failed');
const restTableName = await writePack('street-tables-rest', restTables);
const { lods } = JSON.parse(await fs.readFile(path.join(source, 'models/humanoid-vat.json'), 'utf8')).models.adult;
const walks = await Promise.all([0, 1].map(async i => {
  const bytes = await fs.readFile(path.join(source, 'models', 'humanoid-vat-adult-lod' + i + '.bin'));
  const file = await writePack('walk-' + i, encodeCrowdPack(bytes, lods[i]));
  return { file, size: bytes.length };
}));

await build({
  configFile: false, root, publicDir: false, base: './',
  define: {
    __OPENING_CAB__: JSON.stringify(await writeOpeningCab(path.join(outDir, 'assets'))),
    __GRID_FLEET__: JSON.stringify(await writeGridFleet(source, path.join(outDir, 'assets'))),
  },
  plugins: [{
    name: 'preload-driving-world',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (ctx.filename !== entries.game) return;
        // Start the menu without waiting for the full simulation module. Both
        // entries import the same grid and radio, evaluated once by the browser.
        const grid = Object.values(ctx.bundle).find(file => file.type === 'chunk' && file.facadeModuleId === entries.grid);
        if (!grid) throw Error('Missing starting grid module');
        // WebKit can download a cross-origin fetch preload twice even here on
        // the same origin. Share the actual request and consume its body once.
        return [{ tag: 'script', injectTo: 'head-prepend', attrs: { type: 'module', crossorigin: true, src: './' + grid.fileName } },
          { tag: 'script', injectTo: 'head', children:
          `window.__fcStartPacks = () => {
            if (typeof DecompressionStream === 'undefined') return;
            const inflate = (request, size) => request.then(r => {
              if (!r.ok || !r.body) return null;
              return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
            }).then(bytes => bytes?.byteLength === size ? bytes : null).catch(() => null);
            window.__fcOpeningPack = inflate(fetch('./assets/${packName}'), ${startColliders.length});
            // The other street tiles and records, in a worker: a main thread busy with the first frame must not
            // hold the stream and the line (a page without workers reads them here). Each worker starts now,
            // while the page waits for its files: a worker made at the busy end of the start runs only when
            // the main thread is free again, and its request would begin that late. (one that fails before
            // it is used is dropped: the request then makes a new one)
            const late = (file, size) => {
              const url = new URL('./assets/' + file, location.href).href;
              const job = 'onmessage=async e=>{try{const r=await fetch(e.data,{priority:"high"});' +
                'if(!r.ok||!r.body)throw 0;const b=await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();' +
                'postMessage(b,[b])}catch{postMessage(null)}}';
              const spawn = () => {
                const source = URL.createObjectURL(new Blob([job], {type: 'text/javascript'}));
                const worker = new Worker(source);
                URL.revokeObjectURL(source);
                return worker;
              };
              let waiting = null;
              try { waiting = spawn(); waiting.onerror = () => { waiting = null; }; } catch {}
              return () => new Promise(resolve => {
                const here = () => resolve(inflate(get(url, {priority: 'high'}), size));
                try {
                  const worker = waiting ?? spawn();
                  waiting = null;
                  worker.onmessage = e => { worker.terminate(); e.data?.byteLength === size ? resolve(e.data) : here(); };
                  worker.onerror = () => { worker.terminate(); here(); };
                  worker.postMessage(url);
                } catch { here(); }
              });
            };
            // Keep the same direct fetch as the collision pack. The game's
            // district loader defers unrecognised binaries until after play.
            const get = window.fetch.bind(window);
            window.__fcOpeningExtras = () => ({
              tables: inflate(get('./assets/${tableName}'), ${encoded.length}),
              // The other street tiles and records: asked for at the city mark, or at once by starts away from the Ferry Building.
              rest: late('${restName}', ${restColliders.length}),
              restTables: late('${restTableName}', ${restTables.length}),
              walks: ${JSON.stringify(walks)}.map(({file, size}) =>
                inflate(get('./assets/' + file, {priority: 'low'}), size))
            });
          };` }];
      },
    },
  }, {
    name: 'local-photo-gallery-links',
    transformIndexHtml: html => html.replace('<!-- local-photo-galleries -->', links.join('\n        ')),
  }],
  build: {
    outDir, emptyOutDir: false, reportCompressedSize: false, target: 'es2022',
    rolldownOptions: {
      input: entries,
      output: release ? {
        codeSplitting: {
          groups: [
            // Claim the menu and its static dependencies first. The game reuses
            // that module, so Play and the radio keep a single instance.
            { name: 'grid', priority: 2, test: id => id === entries.grid },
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
await fs.copyFile(path.join(root, 'mac/Fog-City.webloc'), path.join(outDir, 'mac/Fog-City.webloc'));
if (checkHost) {
  const { checkHostLimits, BINARY_LIMITS } = await import('../scripts/build-web.ts');
  const report = checkHostLimits(outDir, BINARY_LIMITS);
  if (report.problems.length) throw Error(report.problems.join('\n'));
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
