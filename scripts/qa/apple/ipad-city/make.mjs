// Puts a test build together: the app's own game stays what the icon opens, and beside it lie one or more copies of the
// full city that only a test opens (README.md).
//   node make.mjs OUT --app DIR --city NAME=DIR [--city NAME=DIR] --revision HASH
// Nothing is changed in the folders it reads. On a Mac the copies share their disk blocks with them (APFS clones).
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [out, ...rest] = process.argv.slice(2), cities = [];
let app = null, revision = null;
for (let i = 0; i < rest.length; i += 2) {
  const value = rest[i + 1];
  if (rest[i] === '--app') app = value;
  else if (rest[i] === '--revision') revision = value;
  else if (rest[i] === '--city') { const cut = value.indexOf('='); cities.push([value.slice(0, cut), value.slice(cut + 1)]); }
  else throw new Error('Unknown option ' + rest[i]);
}
if (!out || !app || !cities.length || !revision) throw new Error('node make.mjs OUT --app DIR --city NAME=DIR --revision HASH');
if (await fs.stat(out).then(() => true, () => false)) throw new Error('The folder exists: ' + out);
const copy = (from, to) => fs.cp(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE });
const inHead = async (file, script) => {
  const page = await fs.readFile(file, 'utf8'), at = page.search(/<head[^>]*>/i);
  if (at < 0) throw new Error('No head in ' + file);
  const cut = at + page.slice(at).indexOf('>') + 1;
  await fs.writeFile(file, page.slice(0, cut) + script + page.slice(cut));
};

await copy(app, out);
// The icon opens the app's own game; `city=NAME` (from the test's launch options) goes to that copy of the city.
const names = cities.map(([name]) => name);
if (!names.every((name) => /^[a-z]+$/.test(name))) throw new Error('A name is one word in small letters.');
await inHead(path.join(out, 'index.html'), `<script>(() => { const q = new URLSearchParams(location.search), city = q.get('city');`
  + ` if (${JSON.stringify(names)}.includes(city)) location.replace(city + '/' + (q.has('limit') ? 'limit.html' : 'index.html') + location.search); })()</script>`);
for (const [name, from] of cities) {
  const to = path.join(out, name);
  await copy(from, to);
  await inHead(path.join(to, 'index.html'), '<script src="./probe.js"></script>');
  for (const file of ['probe.js', 'limit.html']) await fs.copyFile(path.join(here, file), path.join(to, file));
}
await fs.writeFile(path.join(out, 'release.json'), JSON.stringify({ revision }) + '\n');
console.log('Ready: ' + out + ' (' + names.join(', ') + ')');
