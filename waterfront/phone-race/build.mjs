// Builds the small phone game into a folder of its own: node waterfront/phone-race/build.mjs EMPTY_DIR
//
// The folder holds everything the game needs (about 30 MB) and nothing of the full city. The iPhone and iPad app carries
// it, and a web server can serve it as it is.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url)), top = path.resolve(root, '../..');
const outDir = path.resolve(process.argv[2] ?? path.join(top, 'dist/phone'));

/** The files of public/ that the small game reads (as city-assets/, where the full game's build puts them too). */
export const PUBLIC_FILES = Object.freeze([
  ...['asphalt', 'concrete'].flatMap((name) => ['albedo', 'normal', 'orm'].map((kind) => `textures/surfaces/${name}_${kind}.webp`)),
  ...['albedo', 'albedo-low', 'detail', 'detail-low'].map((name) => `textures/facades/facade-kit-${name}.webp`),
  ...['day', 'night'].map((name) => `textures/facades/window-atlas-${name}-1k.webp`),
  ...['day', 'night'].map((name) => `textures/facades/room-test-${name}.webp`),
  'textures/facades/facade-kit.json',
  ...['riptide-spider', 'longshore-roadster'].flatMap((car) => [`models/waterfront-fleet/${car}.lod0.glb`, `models/waterfront-fleet/${car}.glb`, `models/waterfront-fleet/${car}.lod2.glb`]),
  ...['sedan', 'compact-hatch', 'utility-suv'].map((car) => `models/waterfront-fleet/${car}.lod2.glb`), // (parked)
  'audio/engine/manifest.json',
]);

await fs.mkdir(outDir, { recursive: true });
if ((await fs.readdir(outDir)).length) throw Error('The output folder must be empty: ' + outDir);
await build({
  configFile: false, root, publicDir: false, base: './', logLevel: 'warn',
  build: {
    outDir, emptyOutDir: false, reportCompressedSize: false, target: 'es2022', chunkSizeWarningLimit: 4000,
    ...(process.env.FC_PROFILE_BUILD ? { minify: false } : {}),
  },
});
const copy = async (from, to) => { await fs.mkdir(path.dirname(to), { recursive: true }); await fs.copyFile(from, to); };
for (const file of PUBLIC_FILES) await copy(path.join(top, 'public', file), path.join(outDir, 'city-assets', file));
const engines = JSON.parse(await fs.readFile(path.join(top, 'public/audio/engine/manifest.json'), 'utf8'));
for (const file of await fs.readdir(path.join(top, 'public/audio/engine/v8'))) await copy(path.join(top, 'public/audio/engine/v8', file), path.join(outDir, 'city-assets/audio/engine/v8', file));
if (!engines.sets?.v8) throw Error('The engine sounds have no v8 set');
const street = process.env.FC_PHONE_STREET ?? path.join(root, 'street');
for (const file of ['street-list.json', 'street-shapes.bin', 'street-pictures.bin']) await copy(path.join(street, file), path.join(outDir, 'street', file));
// The commit it was made from (ios/Tools/embed-game.sh asks for this file, and the app writes it into its launch record).
let revision = 'unknown';
try { revision = execFileSync('git', ['-C', top, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* not a checkout */ }
await fs.writeFile(path.join(outDir, 'release.json'), JSON.stringify({ revision }) + '\n');

let files = 0, bytes = 0;
async function count(folder) { for (const entry of await fs.readdir(folder, { withFileTypes: true })) { const at = path.join(folder, entry.name); if (entry.isDirectory()) await count(at); else { files++; bytes += (await fs.stat(at)).size; } } }
await count(outDir);
console.log(`The small phone game: ${files} files, ${(bytes / 1e6).toFixed(1)} MB in ${outDir}`);
