#!/usr/bin/env node
// Small copies of the pictures that the start view wears, for the website.
//
// Roads, walls, windows, leaves and far hills wear some 50 pictures, 16 MB in all: eleven seconds on a 12 Mbit/s line. They
// came after the loading picture had gone, and the street changed under the player. These copies are 0.7 MB. The build puts
// them into one file (waterfront/build.mjs), the city is built with them, and each full picture takes its copy's place when
// it comes (waterfront/load-time/small-pictures.mjs, waterfront/air-perf/texture-gate.js).
//
// A copy's name holds its source's hash, so a copy of an older source is never used: the build stops and names this script.
//   node scripts/assets/small-pictures.mjs            # make every copy that is missing, remove those that are out of date
//   node scripts/assets/small-pictures.mjs --check    # exit 1 if a copy is missing or out of date
// Needs cwebp and dwebp (libwebp tools: `brew install webp`, `apt-get install webp`).
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { packPictures } from '../../waterfront/load-time/small-pictures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SMALL_PICTURES_DIR = path.join(ROOT, 'waterfront/assets/small-pictures');

const surface = (name) => 'public/textures/surfaces/' + name + '.webp', facade = (name) => 'public/textures/facades/' + name + '.webp';
const plant = (name) => 'public/textures/vegetation/' + name + '.webp';
/**
 * Source (from the repository's root) -> [longest side of its copy in pixels, WebP quality], or null: the file is small, or
 * must be exact, and comes whole. The road is the nearest: 512 pixels for 3 m of asphalt is what the screen shows of it 5 m
 * ahead of the car.
 */
export const SMALL_PICTURES = Object.freeze({
  // the street
  [surface('asphalt_albedo')]: [512, 45], [surface('asphalt_normal')]: [512, 45], [surface('asphalt_orm')]: [512, 45],
  [surface('concrete_albedo')]: [512, 45], [surface('concrete_normal')]: [512, 45], [surface('concrete_orm')]: [512, 45],
  [surface('road-paint_albedo')]: [256, 45], [surface('road-paint_normal')]: [256, 45], [surface('road-paint_orm')]: [256, 45], // (1 m of paint)
  [surface('bus-lane_albedo')]: [128, 45], // (Third Street, a mile away)
  // walls and windows
  [facade('window-atlas-day')]: [1024, 45], [facade('window-atlas-night')]: [1024, 45], [facade('window-atlas-depth')]: [512, 60],
  [facade('facade-kit-albedo-low')]: [1536, 45], [facade('facade-kit-detail-low')]: [1536, 45], // (six walls, 256 pixels each)
  [facade('room-test-day')]: [512, 50], [facade('room-test-night')]: [512, 50],
  'waterfront/city-facades/audiffred/elevations.webp': [1024, 40],
  'waterfront/marina-houses/textures/cast-stone_albedo.webp': [256, 50], 'waterfront/marina-houses/textures/cast-stone_normal.webp': [256, 50],
  'waterfront/marina-houses/textures/plaster-ornament_albedo.webp': [256, 50], 'waterfront/marina-houses/textures/plaster-ornament_normal.webp': [256, 50],
  'waterfront/marina-houses/textures/plaster-ornament_orm.webp': [256, 50],
  // open ground, and masks that every piece of ground reads
  'waterfront/art/land-scrub.webp': [512, 45], 'waterfront/landscape/turf-detail.webp': [512, 45],
  'waterfront/fishermans-wharf/shore-mask.png': null, 'waterfront/landscape/fort-point-cover.webp': [256, 50],
  'waterfront/golden-gate-set/sutro-ground.png': [256, 50],
  'waterfront/pier39/plaza-pavers.webp': [384, 45], // (the brick sidewalks of Market Street: waterfront/roadside.js)
  'waterfront/landscape/coast-sand.webp': [256, 50], // (2 m of the beaches: without it the sand is half as bright)
  // far away: clouds, hills, the shore
  'waterfront/cloud-strip/cumulus.webp': [1024, 50], 'waterfront/art/land-rock.webp': [256, 50],
  'waterfront/art/marin-cover.webp': [512, 45], 'waterfront/bay-water/shore-distance.png': [1024, 60],
  // street trees: the nearest stands 67 m from the start at the Ferry Building.
  ...Object.fromEntries(['broadleaf', 'conifer'].flatMap((leaf) => ['', '-normal'].map((kind) => [plant('leaf-atlas-' + leaf + kind), [512, 45]]))),
  ...Object.fromEntries(['smooth', 'furrow', 'plane', 'lenticel', 'fibrous', 'plated'].flatMap((bark) => ['', '-normal'].map((kind) => [plant('bark-' + bark + kind), [256, 45]]))),
});
const deck = (name) => 'waterfront/deck-surfaces/' + name + '.webp', wharf = (name) => 'waterfront/hyde-pier/' + name + '.webp';
/**
 * The same for large pictures that only a few starts wear: their loading picture waited for them, 4 MB at North Beach. In the release each copy is a file of
 * its own, and only a slow line brings it before the picture (`singles` in waterfront/load-time/small-pictures.mjs). Only pictures that T.TextureLoader
 * gets and that nobody reads the pixels of.
 */
export const SINGLE_PICTURES = Object.freeze({
  // the decks and yards of the waterfront, 4 m of them in one picture
  ...Object.fromEntries(['timber-deck_albedo', 'timber-deck_normal', 'marine-concrete_albedo', 'marine-concrete_normal', 'marine-concrete_orm',
    'pier-asphalt_albedo', 'pier-asphalt_normal', 'pier-asphalt_orm'].map((name) => [deck(name), [512, 45]])),
  // Aquatic Park, the Hyde Street Pier and Pier 45 (North Beach)
  ...Object.fromEntries(['clubs-dock', 'clubs-shingles', 'clubs-siding', 'cobblestones', 'cobblestones-normal', 'pier-lettering'].map((name) => [wharf(name), [512, 45]])),
  ...Object.fromEntries(['clubs-decals', 'visitor-masonry', 'visitor-frontage'].map((name) => [wharf(name), [768, 45]])), // (many parts in one picture)
  [wharf('magnolia')]: [256, 45], 'waterfront/pier45/sheds-materials.webp': [1024, 45], 'waterfront/pier45/crab-sign.webp': [256, 45],
  // brick near the Ferry Building, the two bazaars in Chinatown, the ground of Alamo Square (Fillmore Street)
  'waterfront/ballpark/textures/brick-color.webp': [512, 45], 'waterfront/ballpark/textures/brick-normal.webp': [512, 45],
  ...Object.fromEntries(['sing-chong-california', 'sing-chong-grant', 'sing-fat-grant'].map((name) => [`waterfront/district-landmarks/surfaces/${name}.webp`, [400, 50]])),
  'waterfront/alamo-square/park-ground.webp': [1024, 45],
});
/** Files that wear another file's copy: at Low the windows read sheets of 1,024 pixels (src/render/window-atlas.ts). */
export const SAME_COPY = Object.freeze(Object.fromEntries(['day', 'night'].map((time) => [facade(`window-atlas-${time}-1k`), facade('window-atlas-' + time)])));
/** Bump when the method changes: every copy is then made again. */
const METHOD = 1;
const run = promisify(execFile);

/** The copy's file name: what it was made from, and how. */
export const copyName = (source, bytes, [px, quality]) =>
  `${path.basename(source).replace(/\.\w+$/, '')}-${createHash('sha256').update(`${METHOD} ${px} ${quality} `).update(bytes).digest('hex').slice(0, 12)}.webp`;

/** What the page asks for (waterfront/load-time/policy.mjs assetKey): a path under public/, or a file that the build names itself. */
export const pictureKey = (source) => (source.startsWith('public/') ? source.slice('public/'.length) : 'asset:' + path.basename(source));

/** Each source's copy (or the file itself). One that is missing or out of date stops the build. */
const copiesOf = async (pictures) => new Map(await Promise.all(Object.entries(pictures).map(async ([source, how]) => {
  const bytes = await readFile(path.join(ROOT, source));
  if (!how) return [source, bytes];
  try {
    return [source, await readFile(path.join(SMALL_PICTURES_DIR, copyName(source, bytes, how)))];
  } catch {
    throw Error('No small copy of ' + source + ' as it is now: run node scripts/assets/small-pictures.mjs');
  }
})));
/** [[key, bytes, whole], ...] for the build: the copies of the start view, which go into one file. */
export async function smallPictures() {
  const made = await copiesOf(SMALL_PICTURES);
  for (const [source, other] of Object.entries(SAME_COPY)) made.set(source, made.get(other));
  return [...made].map(([source, bytes]) => [pictureKey(source), bytes, SMALL_PICTURES[source] === null]);
}

/** [[key, bytes], ...] for the build: the copies that are files of their own. */
export const singlePictures = async () => [...await copiesOf(SINGLE_PICTURES)].map(([source, bytes]) => [pictureKey(source), bytes]);

async function make(source, bytes, [px, quality], out, work) {
  let input = path.join(ROOT, source);
  if (input.endsWith('.webp')) { input = path.join(work, path.basename(out) + '.png'); await run('dwebp', ['-quiet', path.join(ROOT, source), '-o', input]); }
  const size = await readFile(input).then((png) => [png.readUInt32BE(16), png.readUInt32BE(20)]); // (PNG: IHDR)
  const share = Math.min(1, px / Math.max(...size)), to = size.map((n) => String(Math.max(1, Math.round(n * share))));
  await run('cwebp', ['-quiet', '-q', String(quality), '-alpha_q', String(quality), '-m', '6', '-metadata', 'none', '-resize', ...to, input, '-o', out]);
}

async function main() {
  const check = process.argv.includes('--check'), have = new Set(await readdir(SMALL_PICTURES_DIR).catch(() => []));
  const want = new Map();
  for (const [source, how] of Object.entries({ ...SMALL_PICTURES, ...SINGLE_PICTURES })) if (how) {
    const bytes = await readFile(path.join(ROOT, source));
    want.set(copyName(source, bytes, how), [source, bytes, how]);
  }
  const missing = [...want.keys()].filter((name) => !have.has(name)), old = [...have].filter((name) => !want.has(name));
  if (check) {
    for (const name of missing) console.error('missing ' + name + ' (' + want.get(name)[0] + ')');
    for (const name of old) console.error('out of date ' + name);
    process.exitCode = missing.length || old.length ? 1 : 0;
    return;
  }
  await mkdir(SMALL_PICTURES_DIR, { recursive: true });
  const work = await mkdtemp(path.join(tmpdir(), 'fogcity-small-pictures-'));
  try {
    const todo = [...missing];
    await Promise.all(Array.from({ length: availableParallelism() }, async () => {
      while (todo.length) { const name = todo.pop(); await make(...want.get(name), path.join(SMALL_PICTURES_DIR, name), work); }
    }));
  } finally { await rm(work, { recursive: true, force: true }); }
  for (const name of old) await rm(path.join(SMALL_PICTURES_DIR, name));
  const all = await smallPictures(), singles = await singlePictures();
  console.log(`${missing.length} made, ${old.length} removed; ${all.length} pictures, ${Math.round(packPictures(all).length / 1000)} kB; ${
    singles.length} files of their own, ${Math.round(singles.reduce((sum, [, bytes]) => sum + bytes.length, 0) / 1000)} kB`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
