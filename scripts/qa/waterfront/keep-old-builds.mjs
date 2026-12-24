// A release replaces the whole site, and a page opened before it still asks for the files of its own build when it
// reaches a part of the game it has not loaded yet (2026-12-24: 11 missing files, 76 s after a release). This step
// puts the earlier builds' files under assets/ (a content hash in every name, so they never clash) into the new site,
// and those of the small race for phones: race/assets/ and its street, race/street-<hash>/:
//   node scripts/qa/waterfront/keep-old-builds.mjs <built site> <live site address>
// The live site says what it holds in release-files.json, and each file comes from the live site itself. A file goes
// KEEP_HOURS after the release that replaced it, or sooner, longest-replaced first, when the site would pass MAX_BYTES.
// To take a file off the site at once, set KEEP_HOURS to 0 in the commit that removes it.
// Other files keep one name over all builds, so they are not covered.
// Old files are a courtesy to open pages: when the live site cannot give them, this warns and the release goes on.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIST = 'release-files.json';
/** A day, and two hours for the time between this step and the site going live. */
export const KEEP_HOURS = 26;
/** GitHub Pages takes 1 GB; one build is 705 MB and a release replaces about 6 MB (2026-12-24). */
export const MAX_BYTES = 900_000_000;
/** The host check of the build (scripts/build-web.ts) allows 5,000; a build has 2,354. */
export const MAX_FILES = 4500;
/** The release waits for this step, and its job stops at 30 min: files not here by then are left out. */
export const TIME_LIMIT_MS = 3 * 60_000;
/** The only paths taken from the live list: a plain file name directly in one of these folders. */
const SAFE = /^(?:assets|race\/assets|race\/street-[0-9a-f]+)\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Which old files stay. live: the live site's list, { path: { bytes, sha256, replaced } } with `replaced` null for a
 * file of the live build, else the time (ms) of the release that replaced it. Returns [path, entry], last replaced first.
 */
export function choose({ live, built, builtBytes, builtFiles = built.size, now, keepHours = KEEP_HOURS, maxBytes = MAX_BYTES, maxFiles = MAX_FILES }) {
  const old = Object.entries(live)
    .filter(([name, f]) => SAFE.test(name) && !built.has(name) && Number.isSafeInteger(f?.bytes) && f.bytes >= 0)
    .map(([name, f]) => [name, { ...f, replaced: Number.isFinite(f.replaced) ? f.replaced : now }])
    .filter(([, f]) => now - f.replaced < keepHours * 3600_000)
    .sort((a, b) => b[1].replaced - a[1].replaced || a[0].localeCompare(b[0]));
  const kept = [];
  let total = builtBytes;
  for (const [name, f] of old) {
    if (total + f.bytes > maxBytes || builtFiles + kept.length >= maxFiles) break;
    total += f.bytes;
    kept.push([name, f]);
  }
  return { kept, dropped: old.length - kept.length, totalBytes: total };
}

async function get(url, stop, pause = 2000, tries = 3) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.any([stop, AbortSignal.timeout(60000)]) });
      if (!r.ok) throw Error(`${r.status} for ${new URL(url).pathname}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (error) {
      if (n >= tries || stop.aborted) throw error;
      await new Promise((done) => setTimeout(done, pause * n));
    }
  }
}

export async function keepOldBuilds(site, liveUrl, { now = Date.now(), pause, timeLimit = TIME_LIMIT_MS, ...limits } = {}) {
  const warnings = [];
  const files = {};
  let builtBytes = 0, builtFiles = 0;
  const stop = AbortSignal.timeout(timeLimit);
  for (const entry of await fs.readdir(site, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(site, file).split(path.sep).join('/');
    const { size } = await fs.stat(file);
    builtBytes += size;
    builtFiles++;
    if (SAFE.test(name)) files[name] = { bytes: size, sha256: sha256(await fs.readFile(file)), replaced: null };
  }
  let live = {};
  try {
    live = JSON.parse(await get(new URL(`${LIST}?at=${now}`, liveUrl), stop, pause)).files ?? {};
  } catch (error) {
    warnings.push(`The live site did not give its file list (${error.message}). No earlier build is kept.`);
  }
  const { kept, dropped } = choose({ live, built: new Set(Object.keys(files)), builtBytes, builtFiles, now, ...limits });
  if (dropped) warnings.push(`${dropped} old files left out before their time, to keep the site under its size limit.`);
  let keptBytes = 0, count = 0;
  const queue = [...kept];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let next; !stop.aborted && (next = queue.shift());) {
      const [name, f] = next;
      try {
        const bytes = await get(new URL(name, liveUrl), stop, pause);
        if (bytes.length !== f.bytes || sha256(bytes) !== f.sha256) throw Error(`${name} is not the listed file`);
        await fs.mkdir(path.dirname(path.join(site, name)), { recursive: true });
        await fs.writeFile(path.join(site, name), bytes, { flag: 'wx' });
        files[name] = { bytes: f.bytes, sha256: f.sha256, replaced: f.replaced };
        keptBytes += bytes.length;
        count++;
      } catch (error) {
        warnings.push(`Old file not kept: ${error.message}`);
      }
    }
  }));
  if (queue.length) warnings.push(`${queue.length} old files not asked for: the time for this step was over.`);
  await fs.writeFile(path.join(site, LIST), JSON.stringify({ files }) + '\n');
  return { count, keptBytes, builtBytes, warnings };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [site, liveUrl] = process.argv.slice(2);
  assert(site && liveUrl, 'Pass a built site and the live site address');
  const r = await keepOldBuilds(path.resolve(site), liveUrl);
  for (const w of r.warnings.slice(0, 10)) console.log(`::warning title=Files of earlier builds::${w}`);
  if (r.warnings.length > 10) console.log(`::warning title=Files of earlier builds::${r.warnings.length - 10} more like these`);
  const mb = (n) => (n / 1e6).toFixed(1);
  console.log(`Kept ${r.count} files of earlier builds (${mb(r.keptBytes)} MB). The build is ${mb(r.builtBytes)} MB; limit for both ${mb(MAX_BYTES)} MB.`);
}
