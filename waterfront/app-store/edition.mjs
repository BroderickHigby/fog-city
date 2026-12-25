// The App Store edition of the built game (node waterfront/build.mjs --public-release --app-store DIR):
// what the Mac, iPhone and iPad apps from the App Store carry (ios/app-store.sh). It is the website's game,
// with five differences for App Review. An app has the rights to everything in it (guideline 5.2), names no
// beta (2.2) and offers no other download of itself (2.4.5):
//
//   radio     the songs of bay-fm/playlist-app-store.js, all with Creative Commons licenses, and their
//             credits page. The website's own songs stay on the website.
//   ballpark  signs without the real logos (oracle-park-signs.webp, made by
//             scripts/assets/oracle-park-plain-signs.py). The names in plain letters stay.
//   shops     invented names on the streets, in the guide's captions and in the menus
//             (scripts/qa/apple/fictional-signs.mjs for the code, fictional-shops.mjs for the shop list).
//   pictures  the same invented names on the signs in photographs and drawings, and no recognizable faces
//             (signs/, made by scripts/assets/app-store-signs.py).
//   pages     no Mac download and no TestFlight link: the parts between <!-- website: --> and
//             <!-- :website --> go, and so does the mac/ page.
//
// The build writes app-store.json into the site. ios/app-store.sh takes no other site.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decodeTables } from '../load-time/street-tables.mjs';

/** The mark of an App Store site, at its root. */
export const EDITION_FILE = 'app-store.json';

/** The website's modules (from waterfront/) and what stands in their place. */
export const SWAPS = Object.freeze({
  'bay-fm/playlist.js': 'bay-fm/playlist-app-store.js',
  'assets/radio/credits.html': 'assets/radio/credits-app-store.html',
});

/** Files under city-assets that no page loads and that hold the logos the signs leave out. */
export const LEFT_OUT = Object.freeze([
  'textures/oracle-park/atlas.webp', 'textures/oracle-park/coca-cola-script.webp', 'textures/oracle-park/sf-insignia.webp',
]);
const BALLPARK = 'models/oracle-park.glb';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const splitQuery = id => { const at = id.indexOf('?'); return at < 0 ? [id, ''] : [id.slice(0, at), id.slice(at)]; };

/** The pictures of signs/: { source, from: the website's file, to: the apps' file }. A changed one stops the build. */
export async function signPictures(root) {
  const folder = path.join(root, 'app-store/signs');
  const { made, signs } = JSON.parse(await fs.readFile(path.join(folder, 'signs.json'), 'utf8'));
  return Promise.all(Object.entries(signs).map(async ([source, note]) => {
    const from = path.join(root, '..', source), to = path.join(folder, path.basename(source));
    if (sha256(await fs.readFile(from)) !== note.fromSha256 || sha256(await fs.readFile(to)) !== note.sha256)
      throw Error(source + ' or its App Store picture changed: run python3 ' + made + ' ' + path.basename(source));
    return { source, from, to };
  }));
}
/** The pictures the built site takes from public/ (city-assets), not from an import. */
const copied = ({ source }) => source.startsWith('public/');

/** A picture next to a module: './signs.webp' in an import or in new URL(…, import.meta.url). */
const PICTURE = /(['"])(\.{1,2}\/[^'"\n]+\.(?:webp|png|jpe?g))(?=\1|\?)/g;

/** The Vite plugin: an import of one of SWAPS gets the other file (the query, ?url, stays), and a module gets the
 *  picture of signs/ in place of the website's. */
export function appStoreModules(root) {
  const swaps = new Map(Object.entries(SWAPS).map(([from, to]) => [path.join(root, from), path.join(root, to)]));
  const pictures = new Map(), seen = new Set();
  return {
    name: 'app-store-edition',
    enforce: 'pre',
    async buildStart() {
      for (const picture of await signPictures(root)) if (!copied(picture)) pictures.set(picture.from, picture.to);
    },
    transform(code, id) {
      const folder = path.dirname(splitQuery(id)[0]);
      let changed = false;
      const out = code.replace(PICTURE, (all, quote, name) => {
        const from = path.resolve(folder, name), to = pictures.get(from);
        if (!to) return all;
        seen.add(from); changed = true;
        return quote + path.relative(folder, to).replaceAll('\\', '/').replace(/^(?!\.)/, './');
      });
      return changed ? { code: out, map: null } : null;
    },
    async resolveId(source, importer, options) {
      const found = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!found) return null;
      const [file, query] = splitQuery(found.id);
      if (!swaps.has(file)) return null;
      seen.add(file);
      return swaps.get(file) + query;
    },
    buildEnd(error) {
      const missed = [...swaps.keys(), ...pictures.keys()].filter(file => !seen.has(file));
      if (!error && missed.length) throw Error('The App Store edition replaces a file that the game no longer imports: ' + missed.join(', '));
    },
  };
}

/** A page without the parts that only the website shows. */
export const withoutWebsiteParts = html => html.replace(/[ \t]*<!-- website:[^>]*-->[\s\S]*?<!-- :website -->\n?/g, '');

/** The Vite plugin that cuts those parts out of every page. */
export const appStorePages = () => ({
  name: 'app-store-pages',
  transformIndexHtml: { order: 'pre', handler: withoutWebsiteParts },
});

/** The ballpark model with the plain signs in place of its sign sheet. Everything else stays byte for byte. */
export function plainSigns(glb, signs, note) {
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, jsonEnd));
  const image = json.images?.find(({ name }) => name === 'oracle-park-atlas');
  const view = image && json.bufferViews[image.bufferView];
  const start = jsonEnd + 8 + (view?.byteOffset ?? 0);
  if (!view || view.buffer !== 0 || sha256(glb.subarray(start, start + view.byteLength)) !== note.fromSha256 || sha256(signs) !== note.sha256)
    throw Error("The ballpark's sign sheet changed: run python3 scripts/assets/oracle-park-plain-signs.py");
  if (signs.length > view.byteLength) throw Error('The plain signs are larger than the sheet they replace.');
  const out = Buffer.from(glb);
  out.fill(0, start, start + view.byteLength);
  signs.copy(out, start);
  view.byteLength = signs.length;
  // The JSON keeps its length: a smaller number, then spaces.
  const text = Buffer.from(JSON.stringify(json));
  if (text.length > jsonEnd - 20) throw Error('Unexpected ballpark model layout.');
  out.fill(0x20, 20, jsonEnd);
  text.copy(out, 20);
  return out;
}

/** Changes the copied city files (city-assets) of a release build. */
export async function appStoreAssets(root, target) {
  const file = path.join(target, BALLPARK);
  const [glb, signs, note] = await Promise.all([fs.readFile(file),
    fs.readFile(path.join(root, 'app-store/oracle-park-signs.webp')),
    fs.readFile(path.join(root, 'app-store/oracle-park-signs.json'), 'utf8')]);
  await fs.writeFile(file, plainSigns(glb, signs, JSON.parse(note)));
  for (const { source, to } of (await signPictures(root)).filter(copied)) {
    const place = path.join(target, path.relative('public', source));
    await fs.access(place); // (a picture the site no longer has needs no other one here)
    await fs.copyFile(to, place);
  }
  for (const name of LEFT_OUT) await fs.rm(path.join(target, name));
}

/** The songs in a built site, by the names of their files in assets/radio. */
export async function songsIn(site, root) {
  const radio = path.join(root, 'assets/radio');
  const names = (await fs.readdir(radio, { recursive: true })).filter(name => name.endsWith('.mp3') && !/^(guide|host)[/\\]/.test(name));
  const built = (await fs.readdir(path.join(site, 'assets'))).filter(name => name.endsWith('.mp3')).map(name => name.replace(/-[\w-]{8}\.mp3$/, '.mp3'));
  return names.filter(name => built.includes(path.basename(name))).map(name => name.replaceAll('\\', '/')).sort();
}

/** The shop names in a built site's packed street tables (load-time/start-area.mjs splitTables): { <shop id>: name }. */
export async function packedShopNames(site) {
  const names = {}, assets = path.join(site, 'assets');
  for (const file of (await fs.readdir(assets)).filter(name => /^street-tables-(?:start|rest)-\w+\.bin$/.test(name))) {
    const tables = JSON.parse(decodeTables(gunzipSync(await fs.readFile(path.join(assets, file)))));
    const shops = (tables.records ?? tables)['storefront-names.json']?.names ?? {};
    for (const [id, { name }] of Object.entries(shops)) names[id] = name;
  }
  return names;
}

/** Checks the finished site and marks it. A song, a real shop name, a picture of one or a download link that comes back another way stops the build. */
export async function markAppStoreSite(site, root) {
  const shops = JSON.parse(await fs.readFile(path.join(site, 'city-assets/tiles/sf/storefront-names.json'), 'utf8'));
  if (shops.fictionalNames !== true) throw Error('The App Store edition still has the real shop names.');
  for (const [id, name] of Object.entries(await packedShopNames(site)))
    if (name !== shops.names[id]?.name) throw Error('The App Store edition still has a real shop name in its packed street tables: ' + name);
  const list = await fs.readFile(path.join(root, SWAPS['bay-fm/playlist.js']), 'utf8');
  const allowed = [...list.matchAll(/'\.\.\/assets\/radio\/([^']+\.mp3)\?url'/g)].map(([, name]) => name).sort();
  const songs = await songsIn(site, root);
  if (!allowed.length || songs.join() !== allowed.join())
    throw Error('The App Store edition has other songs than its list: ' + (songs.filter(name => !allowed.includes(name)).join(', ') || 'one is missing'));
  const { signs } = JSON.parse(await fs.readFile(path.join(root, 'app-store/signs/signs.json'), 'utf8'));
  const real = new Map(Object.entries(signs).map(([source, { fromSha256 }]) => [fromSha256, source]));
  for (const file of await fs.readdir(site, { recursive: true })) {
    if (/\.(?:webp|png|jpe?g)$/.test(file)) {
      const source = real.get(sha256(await fs.readFile(path.join(site, file))));
      if (source) throw Error('The App Store edition still has the picture ' + source + ': ' + file);
    }
    if (/^city-assets[/\\]/.test(file) || !/\.(?:html|js|css)$/.test(file)) continue;
    const found = (await fs.readFile(path.join(site, file), 'utf8')).match(/testflight|[\w-]+\.dmg|website: -->/i);
    if (found) throw Error('The App Store edition still has "' + found[0] + '" in ' + file);
  }
  await fs.writeFile(path.join(site, EDITION_FILE), JSON.stringify({ edition: 'app-store', songs: songs.length }) + '\n');
}
