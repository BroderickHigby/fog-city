// The standalone preview shares the shipped SF tiles, models and textures with
// the parent game. Build into a fresh folder, then put its index in service last.
import { build } from 'vite';
import { gzipSync, brotliCompress, constants as zlibConstants } from 'node:zlib';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { STREET_TABLES, encodeTables, decodeTables } from './load-time/street-tables.mjs';
import { encodeCrowdPack } from './load-time/crowd-pack.mjs';
import { writeOpeningCab } from './load-time/cab-pack.mjs';
import { writeGridFleet } from './load-time/grid-fleet.mjs';
import { encodeStreetPack } from './load-time/street-pack.mjs';
import { planBytes, sizeOpeningPlan, wireSize } from './load-time/opening-plan.mjs';
import { cutColliderPack, inStartPack } from './load-time/start-area.mjs';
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
const entries = {grid: path.join(root, 'menu-starts/grid.js'), game: path.join(root, 'index.html'), mac: path.join(root, 'mac/index.html'), storefrontCredits: path.join(root, 'north-beach/credits.html')};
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
// Also write a Brotli copy (about 6% smaller) for browsers whose
// DecompressionStream accepts 'brotli' (Safari 18.4+, Firefox 147+). Both
// copies inflate to the same bytes. Brotli quality 11 is slow, so the copies
// compress on the thread pool while Vite builds.
await fs.mkdir(path.join(outDir, 'assets'), { recursive: true });
const brotli = promisify(brotliCompress);
const brotliCopies = [];
// For the loading bar (load-time/bar.js): ['assets/<gzip file>', size of its Brotli copy as wireSize].
const brotliSizes = [];
// Both copies of one pack share the hash of the gzip file: they hold the same bytes.
async function writePack(name, bytes) {
  const packed = gzipSync(bytes, { level: 9 });
  const base = name + '-' + createHash('sha256').update(packed).digest('hex').slice(0, 16);
  await fs.writeFile(path.join(outDir, 'assets', base + '.bin'), packed);
  const copy = brotli(bytes, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
    [zlibConstants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
  brotliCopies.push(copy.then(br => fs.writeFile(path.join(outDir, 'assets', base + '.br.bin'), br)));
  brotliSizes.push(copy.then(br => ['assets/' + base + '.bin', wireSize('assets/' + base + '.br.bin', br)]));
  return base;
}
const colliders = await fs.readFile(path.join(source, 'tiles/sf/world.colliders.bin'));
// The start-area tiles come first; the page fetches the rest after the first
// frame (load-time/start-area.mjs). Both are plain FCWC v1 packs.
const [startColliders, restColliders] = cutColliderPack(colliders, inStartPack);
const startPack = await writePack('streets-start', encodeStreetPack(startColliders));
const restPack = await writePack('streets-rest', encodeStreetPack(restColliders));
const tables = await Promise.all(STREET_TABLES.map(file =>
  fs.readFile(path.join(source, 'tiles/sf', file), 'utf8')));
const text = '{' + tables.map((table, i) => JSON.stringify(STREET_TABLES[i]) + ':' + table).join(',') + '}';
const encoded = encodeTables(text);
if (decodeTables(encoded) !== text) throw Error('Street table round trip failed');
const tablesPack = await writePack('street-tables', encoded);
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
          pack: { name: 'assets/' + startPack + '.bin', bytes: (await fs.stat(path.join(outDir, 'assets', startPack + '.bin'))).size },
        });
        if (missing.length) console.warn('Loading bar: the opening plan lists files this build does not have: ' + missing.join(', '));
        // The plan names the gzip packs. A browser that takes the Brotli copies puts their names and sizes in.
        const brotliPlan = Object.fromEntries(await Promise.all(brotliSizes));
        // For the build log: what the default start downloads before its first frame, by this plan.
        const wire = size => (Array.isArray(size) ? size[0] : size);
        const withCopies = table => Object.entries(table).reduce((sum, [name, size]) => sum + wire(brotliPlan[name] ?? size), 0);
        const restFile = 'assets/' + restPack + '.bin';
        console.log('Start download by the opening plan (bytes on the wire): '
          + (plan.pack[1] + planBytes(plan.first) + planBytes(plan.late)) + ' with the gzip packs, '
          + (brotliPlan[plan.pack[0]][1] + withCopies(plan.first) + withCopies(plan.late)) + ' with the Brotli packs '
          + '(start street pack ' + plan.pack[1] + ' / ' + brotliPlan[plan.pack[0]][1]
          + ', before the world ' + planBytes(plan.first) + ' / ' + withCopies(plan.first)
          + ', before the first frame ' + planBytes(plan.late) + ' / ' + withCopies(plan.late) + '). '
          + 'After the first frame, the rest of the street pack: '
          + (await fs.stat(path.join(outDir, restFile))).size + ' / ' + brotliPlan[restFile][1] + '.');
        // WebKit can download a cross-origin fetch preload twice even here on
        // the same origin. Share the actual request and consume its body once.
        return [{ tag: 'script', injectTo: 'head-prepend', attrs: { type: 'module', crossorigin: true, src: './' + grid.fileName } },
          { tag: 'script', injectTo: 'head', children:
          `window.__fcOpeningPlan = ${JSON.stringify(plan)};
          if (typeof DecompressionStream !== 'undefined') {
            // Prefer the smaller Brotli copy where the browser can inflate it.
            let codec = 'gzip';
            try { new DecompressionStream('brotli'); codec = 'brotli'; } catch {}
            window.__fcOpeningCodec = codec;
            const ext = codec === 'brotli' ? '.br.bin' : '.bin';
            const plan = window.__fcOpeningPlan, seen = plan.seen ??= {};
            if (codec === 'brotli') {
              // The loading bar goes by the files this browser fetches: the Brotli copies, with their own sizes.
              const copies = ${JSON.stringify(brotliPlan)};
              const copy = name => name.slice(0, -4) + ext;
              if (copies[plan.pack?.[0]]) plan.pack = [copy(plan.pack[0]), copies[plan.pack[0]][1]];
              for (const table of [plan.first, plan.late]) for (const name of Object.keys(table ?? {})) {
                if (!copies[name]) continue;
                table[copy(name)] = copies[name];
                delete table[name];
              }
            }
            // The loading bar reads each body as it arrives: plan.got for the street pack, plan.seen for the others.
            const inflate = (request, size, file) => request.then(r => {
              if (!r.ok || !r.body) return null;
              const body = r.body.pipeThrough(new TransformStream({ transform(part, to) {
                if (file === plan.pack?.[0]) plan.got += part.byteLength; else seen[file] = (seen[file] ?? 0) + part.byteLength;
                to.enqueue(part);
              } }));
              return new Response(body.pipeThrough(new DecompressionStream(codec))).arrayBuffer();
            }).then(bytes => bytes?.byteLength === size ? bytes : null).catch(() => null);
            window.__fcOpeningPack = inflate(fetch('./assets/${startPack}' + ext), ${startColliders.length}, 'assets/${startPack}' + ext);
            // Keep the same direct fetch as the collision pack. The game's
            // district loader defers unrecognised binaries until after play.
            const get = window.fetch.bind(window);
            window.__fcOpeningExtras = () => ({
              tables: inflate(get('./assets/${tablesPack}' + ext), ${encoded.length}, 'assets/${tablesPack}' + ext),
              // The other street tiles: asked for when the first frame's files are in, or at once by starts away
              // from the Ferry Building. (in a worker: a main thread busy with the first frame must not hold the
              // stream and the line; a page without workers reads it here) The worker takes the page's codec.
              // The loading bar does not count this pack: the first frame does not wait for it.
              rest: (() => {
                const file = 'assets/${restPack}' + ext;
                const url = new URL('./' + file, location.href).href, size = ${restColliders.length};
                const job = 'onmessage=async e=>{try{const r=await fetch(e.data[0],{priority:"high"});' +
                  'if(!r.ok||!r.body)throw 0;const b=await new Response(r.body.pipeThrough(new DecompressionStream(e.data[1]))).arrayBuffer();' +
                  'postMessage(b,[b])}catch{postMessage(null)}}';
                const spawn = () => {
                  const source = URL.createObjectURL(new Blob([job], {type: 'text/javascript'}));
                  const worker = new Worker(source);
                  URL.revokeObjectURL(source);
                  return worker;
                };
                // Start the worker now, while the page waits for its files. A worker made at the busy end of the
                // start runs only when the main thread is free again, and its request would begin that late.
                // (a worker that fails before it is used is dropped: the request then makes a new one)
                let waiting = null;
                try { waiting = spawn(); waiting.onerror = () => { waiting = null; }; } catch {}
                return () => new Promise(resolve => {
                  const here = () => resolve(inflate(get(url, {priority: 'high'}), size, file));
                  try {
                    const worker = waiting ?? spawn();
                    waiting = null;
                    worker.onmessage = e => { worker.terminate(); e.data?.byteLength === size ? resolve(e.data) : here(); };
                    worker.onerror = () => { worker.terminate(); here(); };
                    worker.postMessage([url, codec]);
                  } catch { here(); }
                });
              })(),
              walks: ${JSON.stringify(walks)}.map(({file, size}) =>
                inflate(get('./assets/' + file + ext, {priority: 'low'}), size, 'assets/' + file + ext))
            });
          }` }];
      },
    },
  }, {
    name: 'local-photo-gallery-links',
    transformIndexHtml: html => html.replace('<!-- local-photo-galleries -->', links.join('\n        ')),
  }],
  build: {
    outDir, emptyOutDir: false, reportCompressedSize: false, target: 'es2022',
    rollupOptions: {input: entries},
  },
});
await Promise.all(brotliCopies);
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
