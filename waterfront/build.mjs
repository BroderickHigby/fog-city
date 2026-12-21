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
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';

const root=fileURLToPath(new URL('.',import.meta.url));
const args = process.argv.slice(2);
const unknown = args.find(arg => arg.startsWith('-') && !['--public-release','--check-host-limits','--apple-store'].includes(arg));
if (unknown) throw Error('Unknown waterfront build option: ' + unknown);
const release = args.includes('--public-release');
const appleStore = args.includes('--apple-store');
if (appleStore && !release) throw Error('App Store builds require a self-contained public release.');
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
const packName = await writePack('streets', encodeStreetPack(colliders));
const tables = await Promise.all(STREET_TABLES.map(file =>
  fs.readFile(path.join(source, 'tiles/sf', file), 'utf8')));
const text = '{' + tables.map((table, i) => JSON.stringify(STREET_TABLES[i]) + ':' + table).join(',') + '}';
const encoded = encodeTables(text);
if (decodeTables(encoded) !== text) throw Error('Street table round trip failed');
const tableName = await writePack('street-tables', encoded);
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
  plugins: [...(appleStore ? [(await import('../scripts/qa/apple/fictional-signs.mjs')).fictionalSigns()] : []), {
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
            window.__fcOpeningPack = inflate(fetch('./assets/${packName}'), ${colliders.length});
            // Keep the same direct fetch as the collision pack. The game's
            // district loader defers unrecognised binaries until after play.
            const get = window.fetch.bind(window);
            window.__fcOpeningExtras = () => ({
              tables: inflate(get('./assets/${tableName}'), ${encoded.length}),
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
if (appleStore) {
  const { rewriteShopDirectory } = await import('../scripts/qa/apple/fictional-shops.mjs');
  console.log('Fictional Apple storefronts:', rewriteShopDirectory(outDir));
}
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
