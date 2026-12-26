// The list of files that keeps the Mac app's game up to date (macos/Update reads it, macos/README.md explains it).
//
//   node scripts/mac-app/game-list.mjs <built site>                  the website: writes mac/game/ into the site, signed
//   node scripts/mac-app/game-list.mjs <built site> --inside <file>  the app: the list of the game that it carries
//
// Each release of the website runs the first form (.github/workflows/waterfront-pages.yml), so the website and the Mac app
// have the same game. It writes three kinds of files:
//   mac/game/version.txt     line 1: the signature (Ed25519, base64) of all bytes after that line. Then, as JSON: the commit,
//                            its time, the oldest app that can run this game, and the name, size and SHA-256 of the list.
//   mac/game/list-*.json     every file of the game: { "files": { "index.html": [sha256, bytes, "mac/game/…"], … } }
//   mac/game/page-*.bin      copies of the web pages. A host can add a script to a page on its way out; these come as they are.
// The third value of an entry says where the website has the bytes, when that is not the file's own place.
//
// The private key comes from MAC_UPDATE_KEY (base64 of the PKCS #8 form), a secret of the repository. Without it the first
// form writes nothing, and the apps keep the game they have. The public key is in macos/Info.plist (FogCityUpdateKeys).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The folder of the website that holds the list. */
export const FOLDER = 'mac/game';
/** What the signature is for: the app takes no text that was signed for something else. */
export const PURPOSE = 'Fog City for Mac';
/** The oldest version of the Mac app that can run the game of today. Raise it when the game needs something new of the app. */
export const OLDEST_APP = '1.2.0';
/** The names that the app takes (GameFile.isPlace in macos/Update/GameRelease.swift). */
const PLACE = /^(?!\.)[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
/** Parts of the website that are not the city: the small race for phones, the lists of the website itself. */
const NOT_THE_GAME = [/^race\//, /^release-files\.json$/, /^mac\/game\//, /^CNAME$/, /^_headers$/, /^\./];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Every file of the game in a built site: Map of its place to { sha256, bytes }, in the order of the names. */
export async function gameFiles(site) {
  const names = [];
  for (const entry of await fs.readdir(site, { recursive: true, withFileTypes: true })) {
    const name = path.relative(site, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
    if (NOT_THE_GAME.some((rule) => rule.test(name))) continue;
    assert(!entry.isSymbolicLink(), 'The game must contain no symlinks: ' + name);
    if (!entry.isFile()) continue;
    assert(PLACE.test(name), 'The Mac app does not take a file with this name: ' + name);
    names.push(name);
  }
  names.sort();
  const files = new Map();
  for (const name of names) {
    const bytes = await fs.readFile(path.join(site, name));
    files.set(name, { sha256: sha256(bytes), bytes: bytes.length });
  }
  for (const needed of ['index.html', 'release.json']) assert(files.has(needed), 'This is not a built game: no ' + needed);
  return files;
}

/** The commit of a built site, and when it was made (seconds): later releases have later times. */
export async function siteVersion(site, time) {
  const { revision } = JSON.parse(await fs.readFile(path.join(site, 'release.json'), 'utf8'));
  assert.match(revision ?? '', /^[a-f0-9]{40}$/, 'release.json names the commit of the game');
  const made = time ?? execFileSync('git', ['show', '--no-patch', '--format=%ct', revision],
    { cwd: path.dirname(fileURLToPath(import.meta.url)), encoding: 'utf8' }).trim();
  assert(/^\d{9,11}$/.test(String(made)), 'The time of the commit in seconds: ' + made);
  return { revision, time: Number(made) };
}

/** Writes mac/game/ into a built site. Returns what it wrote. */
export async function writeSignedList(site, privateKey, { time, app = OLDEST_APP } = {}) {
  const version = await siteVersion(site, time);
  const files = await gameFiles(site);
  const folder = path.join(site, FOLDER);
  await fs.rm(folder, { recursive: true, force: true });
  await fs.mkdir(folder, { recursive: true });
  const entries = {};
  for (const [name, file] of files) {
    entries[name] = [file.sha256, file.bytes];
    if (!name.endsWith('.html')) continue;
    const copy = `${FOLDER}/page-${file.sha256.slice(0, 16)}.bin`;
    await fs.copyFile(path.join(site, name), path.join(site, copy));
    entries[name].push(copy);
  }
  const list = Buffer.from(JSON.stringify({ files: entries }) + '\n');
  const place = `${FOLDER}/list-${sha256(list).slice(0, 16)}.json`;
  await fs.writeFile(path.join(site, place), list);
  const text = Buffer.from(JSON.stringify({ format: 1, for: PURPOSE, ...version, app, list: [sha256(list), list.length, place] }) + '\n');
  const signature = sign(null, text, privateKey).toString('base64');
  await fs.writeFile(path.join(site, FOLDER, 'version.txt'), Buffer.concat([Buffer.from(signature + '\n'), text]));
  return { ...version, app, files: files.size, bytes: [...files.values()].reduce((sum, file) => sum + file.bytes, 0), list: place };
}

/** The list of the game inside the app. The app's own signature protects it, so it has none. */
export async function insideList(site, { time } = {}) {
  const version = await siteVersion(site, time);
  const files = await gameFiles(site);
  return JSON.stringify({ ...version, files: Object.fromEntries([...files].map(([name, file]) => [name, [file.sha256, file.bytes]])) }) + '\n';
}

/** The private key from its base64 form. */
export function privateKeyFrom(text) {
  const key = createPrivateKey({ key: Buffer.from(text.trim(), 'base64'), format: 'der', type: 'pkcs8' });
  assert.equal(key.asymmetricKeyType, 'ed25519', 'MAC_UPDATE_KEY is an Ed25519 key');
  return key;
}

/** The public half of a key as the app has it: the 32 bytes, base64. */
export const publicText = (key) => Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x, 'base64url').toString('base64');

/** The public keys that the app of this checkout takes a signature from (macos/Info.plist). */
export async function appKeys() {
  const plist = await fs.readFile(new URL('../../macos/Info.plist', import.meta.url), 'utf8');
  const keys = /<key>FogCityUpdateKeys<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)?.[1] ?? '';
  return [...keys.matchAll(/<string>([^<]*)<\/string>/g)].map(([, key]) => key);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [site, option, target] = process.argv.slice(2);
  assert(site && (!option || (option === '--inside' && target)), 'Usage: game-list.mjs <built site> [--inside <file>]');
  const time = process.env.FOG_CITY_GAME_TIME || undefined; // (tests: a game that is no commit)
  if (option) {
    await fs.writeFile(target, await insideList(path.resolve(site), { time }));
  } else if (!process.env.MAC_UPDATE_KEY) {
    console.log('::notice title=Mac app::MAC_UPDATE_KEY is not set: the Mac app does not get this release.');
  } else {
    try {
      const key = privateKeyFrom(process.env.MAC_UPDATE_KEY);
      assert((await appKeys()).includes(publicText(key)),
        `MAC_UPDATE_KEY is not a key that the app knows. Its public half for macos/Info.plist, FogCityUpdateKeys: ${publicText(key)}`);
      const made = await writeSignedList(path.resolve(site), key, { time });
      console.log(`Mac app: signed game ${made.revision.slice(0, 7)}, ${made.files} files, ${(made.bytes / 1e6).toFixed(1)} MB (${made.list}).`);
    } catch (error) {
      // (the release goes on without the list, so the page of its run has to say it)
      console.log(`::warning title=Mac app::The Mac app does not get this release: ${String(error.message).split('\n')[0]}`);
      throw error;
    }
  }
}
