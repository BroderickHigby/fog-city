// The standalone preview shares the shipped SF tiles, models and textures with
// the parent game. Build into a fresh folder, then put its index in service last.
import { build } from 'vite';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { encodeStreetPack } from './load-time/street-pack.mjs';
import { sizeOpeningPlan } from './load-time/opening-plan.mjs';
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
// Compress differences in height and adjacent building edges. Keep the
// raw pack available for old pages and retries.
const colliders = await fs.readFile(path.join(source, 'tiles/sf/world.colliders.bin'));
const packed = gzipSync(encodeStreetPack(colliders), { level: 9 });
const packName = 'streets-' + createHash('sha256').update(packed).digest('hex').slice(0, 16) + '.bin';
await fs.mkdir(path.join(outDir, 'assets'), { recursive: true });
await fs.writeFile(path.join(outDir, 'assets', packName), packed);

await build({
  configFile: false, root, publicDir: false, base: './',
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
          scripts: [...scripts], cityRoots: [target, source], pack: { name: 'assets/' + packName, bytes: packed.length },
        });
        if (missing.length) console.warn('Loading bar: the opening plan lists files this build does not have: ' + missing.join(', '));
        // WebKit can download a cross-origin fetch preload twice even here on
        // the same origin. Share the actual request and consume its body once.
        return [{ tag: 'script', injectTo: 'head-prepend', attrs: { type: 'module', crossorigin: true, src: './' + grid.fileName } },
          { tag: 'script', injectTo: 'head', children:
          `window.__fcOpeningPlan = ${JSON.stringify(plan)};
          if (typeof DecompressionStream !== 'undefined') {
            window.__fcOpeningPack = fetch('./assets/${packName}').then(r => {
              if (!r.ok || !r.body) return null;
              const plan = window.__fcOpeningPlan;
              const counted = r.body.pipeThrough(new TransformStream({ transform(part, to) { plan.got += part.byteLength; to.enqueue(part); } }));
              return new Response(counted.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
            }).then(bytes => bytes?.byteLength === ${colliders.length} ? bytes : null).catch(() => null);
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
