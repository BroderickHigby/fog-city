// The files the game downloads before its first frame, so the loading bar (./bar.js) knows how
// much is still to come. waterfront/build.mjs sizes them (sizeOpeningPlan) and writes the result
// into the page as window.__fcOpeningPlan, next to the street pack's own fetch.
//
// The lists are what the default start at the Ferry Building waits for: `first` before the world
// is built, `late` between that and the first frame. They were read from a recorded load
// (scripts/qa/waterfront/load-bar.mjs prints the lists of a build for comparison). The game's
// script files and the street pack are added by the build itself. A file that is listed but not
// fetched makes the bar a little slow, one that is fetched but not listed a little fast: neither
// stops it. Files the start asks for but does not wait for (./after-frame.mjs) are not listed, nor
// the loading picture (menu-starts/stills): it comes before all of them, in one of two sizes.
// `assets/<name>-*.<ext>` is a file the build names with a hash.
import { gzipSync } from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';

export const OPENING = Object.freeze({
  first: [
    'assets/atmosphere-*.js', // (not at low quality)
    'assets/cab-grid-*.glb', // the race taxi with its detail maps at 512 px (load-time/cab-pack.mjs)
    'assets/cab-contact-shadow-*.png',
    'assets/urban_street_01_512-*.hdr',
    'assets/street-tables-start-*.bin', // the street data, packed (load-time/street-tables.mjs)
    'city-assets/tiles/sf/manifest.json',
  ],
  late: [
    // Asked for once the taxi and the sky picture are in (load-time/after-downloads.mjs).
    'assets/ferry-preview-*.glb',
    'assets/walk-0-*.bin', // the walkers' animation, packed (load-time/crowd-pack.mjs)
    'assets/walk-1-*.bin',
    'city-assets/models/street/signal-kit.glb',
    'assets/walking-dog-*.glb',
    'assets/grid-fleet-*.glb', // the far cars of the race grid (load-time/grid-fleet.mjs)
    'city-assets/models/humanoid-crowd.glb',
    'city-assets/tiles/sf/muni.json',
    'city-assets/models/bike-share/stations.json',
    'city-assets/models/waterfront-fleet/surf-wagon.glb',
    'city-assets/models/waterfront-fleet/service-van.glb',
    'city-assets/models/waterfront-fleet/cargo-van.lod2.glb',
    'city-assets/tiles/sf/t-1_0.glb',
    'city-assets/tiles/sf/t-1_-1.glb',
    'city-assets/tiles/sf/t0_0.glb',
    'city-assets/tiles/sf/t0_-1.glb',
  ],
});

/** The static host sends these compressed (GitHub Pages, and the Cloudflare copy by its _headers file). */
export const HOST_COMPRESSES = /\.(js|css|json|glb|bin|html|svg)$/;

/** [bytes on the wire, bytes of the file] when the host compresses it, else the file's bytes. */
export function wireSize(name, bytes) {
  if (!HOST_COMPRESSES.test(name)) return bytes.length;
  return [gzipSync(bytes, { level: 6 }).length, bytes.length];
}

const hashed = (pattern) => new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace('*', '[A-Za-z0-9_-]{8,16}') + '$');

/**
 * The names in a folder, the last written first. A local build keeps the files of earlier builds in
 * its assets/ folder (a page that is still open may ask for them): the build's own copy of a file is
 * the one written last.
 */
async function newestFirst(dir) {
  const names = await fs.readdir(dir).catch(() => []);
  const written = await Promise.all(names.map((name) => fs.stat(path.join(dir, name)).then((stat) => stat.mtimeMs, () => 0)));
  return names.map((name, i) => [name, written[i]]).sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/**
 * Size the opening for one build.
 *   bundle      the build's own files: [{ fileName, bytes }] (the hashed assets and script chunks)
 *   scripts     the fileNames of the script and style files the page loads at once
 *   cityRoots   folders to look for a `city-assets/...` file in, first match wins
 *   assetDir    the build's assets/ folder: files build.mjs writes there itself (the data packs,
 *               the opening cab, the grid fleet) are not in the bundle (of two copies, the newer)
 *   pack        { name, bytes }: the street pack as the page fetches it
 * Returns { pack: [name, bytes], got: 0, first: { file: size }, late: { file: size } }, sizes as wireSize.
 */
export async function sizeOpeningPlan({ bundle = [], scripts = [], cityRoots = [], assetDir = null, pack = null, lists = OPENING } = {}) {
  const missing = [];
  let written = null;
  async function size(pattern) {
    if (pattern.startsWith('city-assets/')) {
      for (const root of cityRoots) {
        const bytes = await fs.readFile(path.join(root, pattern.slice('city-assets/'.length))).catch(() => null);
        if (bytes) return [pattern, wireSize(pattern, bytes)];
      }
    } else {
      const test = hashed(pattern);
      const file = bundle.find((f) => test.test(f.fileName));
      if (file) return [file.fileName, wireSize(file.fileName, file.bytes)];
      if (assetDir && pattern.startsWith('assets/')) {
        written ??= await newestFirst(assetDir);
        const name = written.find((n) => test.test('assets/' + n));
        if (name) return ['assets/' + name, wireSize('assets/' + name, await fs.readFile(path.join(assetDir, name)))];
      }
    }
    missing.push(pattern);
    return null;
  }
  const first = {}, late = {};
  for (const name of scripts) {
    const file = bundle.find((f) => f.fileName === name);
    if (file) first[name] = wireSize(name, file.bytes);
  }
  for (const pattern of lists.first) { const entry = await size(pattern); if (entry) first[entry[0]] ??= entry[1]; }
  for (const pattern of lists.late) { const entry = await size(pattern); if (entry) late[entry[0]] ??= entry[1]; }
  return { plan: { pack: pack ? [pack.name, pack.bytes] : null, got: 0, first, late }, missing };
}

/** Bytes on the wire of a plan's `first` or `late` table. */
export const planBytes = (table) => Object.values(table ?? {}).reduce((sum, size) => sum + (Array.isArray(size) ? size[0] : size), 0);
