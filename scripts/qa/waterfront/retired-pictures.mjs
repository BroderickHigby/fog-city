// Looks for retired pictures (docs/qa/retired-pictures.json) in a folder, such as a built game or a set of pictures for a
// film: by name, and by content under any other name. Prints counts and paths, never a picture.
// node scripts/qa/waterfront/retired-pictures.mjs FOLDER   (ends with 1 when it finds one)
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RECORD = new URL('../../../docs/qa/retired-pictures.json', import.meta.url);
export const retired = () => JSON.parse(readFileSync(RECORD, 'utf8')).pictures;
const TEXT = /\.(html|js|mjs|css|json|webmanifest|txt|xml)$/i, SKIP = new Set(['node_modules', '.git']);

/** { files, names, contents, mentions }: how many files were read, and where a retired one was found. */
export function findRetired(folder, pictures = retired()) {
  const found = { files: 0, names: [], contents: [], mentions: [] }, names = pictures.map((p) => basename(p.path)), hashes = new Set(pictures.map((p) => p.sha256));
  const stems = names.map((n) => n.replace(/\.\w+$/, ''));
  (function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name), at = relative(folder, path);
      if (entry.isDirectory()) { if (!SKIP.has(entry.name)) walk(path); continue; }
      if (!entry.isFile() || !statSync(path).size) continue;
      found.files++;
      // (a build may add letters to a name: robot-rust-B3kq.png)
      if (/\.(png|jpe?g|webp|avif|ktx2)$/i.test(entry.name) && stems.some((s) => entry.name.startsWith(s))) found.names.push(at);
      const bytes = readFileSync(path);
      if (hashes.has(createHash('sha256').update(bytes).digest('hex'))) found.contents.push(at);
      if (TEXT.test(entry.name)) { const text = bytes.toString('utf8'); if (stems.some((s) => text.includes(s))) found.mentions.push(at); }
    }
  })(folder);
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const folder = process.argv[2];
  if (!folder) { console.error('Which folder?'); process.exit(2); }
  const f = findRetired(folder);
  console.log(`${f.files} files: ${f.names.length} with a retired name, ${f.contents.length} with a retired content, ${f.mentions.length} that name one`);
  for (const at of new Set([...f.names, ...f.contents, ...f.mentions])) console.log('  ' + at);
  process.exit(f.names.length + f.contents.length + f.mentions.length ? 1 : 0);
}
