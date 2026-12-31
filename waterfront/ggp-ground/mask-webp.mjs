// The park's map of paths as the game loads it: mask.webp, the same pixels as mask.png (make-mask.mjs) in a third less, 1.4 MB in place of
// 2.2. The loading photo of the start in Golden Gate Park waits for it. mask-webp.json holds the hash of both files, so a test can tell
// that they belong together (ggp-ground.spec-node.mjs).
//   node waterfront/ggp-ground/mask-webp.mjs     (needs cwebp and dwebp: `brew install webp`, `apt-get install webp`)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
export const sha256 = (file) => createHash('sha256').update(readFileSync(here(file))).digest('hex');

export function writeWebp() {
  const work = mkdtempSync(path.join(tmpdir(), 'mask-'));
  try {
    execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', '-exact', '-metadata', 'none', here('./mask.png'), '-o', here('./mask.webp')]);
    execFileSync('dwebp', ['-quiet', here('./mask.webp'), '-pam', '-o', path.join(work, 'back.pam')]);
    const pam = readFileSync(path.join(work, 'back.pam')), back = pam.subarray(pam.indexOf('ENDHDR\n') + 7), { data } = decodePng(readFileSync(here('./mask.png')));
    if (Buffer.compare(back, Buffer.from(data.buffer, data.byteOffset, data.byteLength))) throw new Error('mask.webp does not hold the pixels of mask.png');
  } finally { rmSync(work, { recursive: true, force: true }); }
  writeFileSync(here('./mask-webp.json'), JSON.stringify({ png: sha256('./mask.png'), webp: sha256('./mask.webp') }) + '\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) writeWebp();
