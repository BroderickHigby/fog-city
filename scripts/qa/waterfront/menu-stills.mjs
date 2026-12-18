#!/usr/bin/env node
// Menu postcards: makes the loading screen's still pictures from the game, and the view list the menu uses.
// It captures the chosen postcard views (waterfront/menu-postcards/places.mjs, STILLS) with the postcard
// capture (same cameras, same hold), shrinks each to a small .webp and writes
// waterfront/menu-postcards/stills/<id>.webp and waterfront/menu-postcards/postcards.json.
//
//   node scripts/qa/waterfront/menu-stills.mjs --url http://127.0.0.1:<port>/waterfront/   (capture now)
//   node scripts/qa/waterfront/menu-stills.mjs --from <dir of postcard PNGs>               (reuse a capture)
//   node scripts/qa/waterfront/menu-stills.mjs --list-only                                  (only postcards.json)
// Options: --width <px> (default 640), --quality <0-100> (default 58), --work <dir> (capture folder; default a
// temporary folder outside the game tree). Needs `cwebp` or ImageMagick `magick` on the PATH. No .jpg is written.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLACES, STILLS, NO_PAN } from '../../../waterfront/menu-postcards/places.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(ROOT, 'waterfront/menu-postcards');

/** The menu's view list from the postcard cameras: names from PLACES, `still` for the loading pictures,
 * `pan` on one view for each camera (the clear-weather one when the camera has several weathers). */
export function menuViews(postcards, places = PLACES, stills = STILLS, noPan = NO_PAN) {
  const named = postcards.filter(v => places[v.id]);
  const key = (v) => v.pose.slice(0, 6).map(n => Math.round(n)).join(',');
  const panOf = new Map();
  for (const v of named) if (!noPan.includes(v.id) && (!panOf.has(key(v)) || (v.weather === 'clear' && panOf.get(key(v)).weather !== 'clear'))) panOf.set(key(v), v);
  return named.map(v => ({
    id: v.id, name: places[v.id][0], place: places[v.id][1], weather: v.weather,
    eye: v.pose.slice(0, 3), target: v.pose.slice(3, 6), fov: v.pose[6],
    ...(panOf.get(key(v)) === v ? { pan: true } : {}),
    ...(stills.includes(v.id) ? { still: v.id + '.webp', order: stills.indexOf(v.id) } : {}),
  })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99)).map(({ order, ...v }) => v);
}

function encoder() {
  for (const tool of ['cwebp', 'magick']) {
    try { execFileSync('which', [tool], { stdio: 'ignore' }); return tool; } catch {}
  }
  throw Error('needs cwebp or magick on the PATH');
}

function toWebp(tool, png, webp, width, quality) {
  if (tool === 'cwebp') execFileSync('cwebp', ['-quiet', '-q', String(quality), '-m', '6', '-sharp_yuv', '-resize', String(width), '0', png, '-o', webp]);
  else execFileSync('magick', [png, '-resize', width + 'x', '-quality', String(quality), '-define', 'webp:method=6', webp]);
}

async function main(argv) {
  const opt = (name, fallback) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : fallback; };
  const width = Number(opt('width', 640)), quality = Number(opt('quality', 58));
  const postcards = JSON.parse(await readFile(path.join(HERE, 'postcards.json'), 'utf8'));
  const missing = STILLS.filter(id => !postcards.some(v => v.id === id));
  if (missing.length) throw Error('STILLS not in postcards.json: ' + missing.join(', '));
  const views = menuViews(postcards);
  await mkdir(path.join(OUT, 'stills'), { recursive: true });
  if (!argv.includes('--list-only')) {
    let dir = opt('from') && path.resolve(opt('from')), temp = null;
    if (!dir) {
      const url = opt('url');
      if (!url) throw Error('give --url <game url> or --from <dir of postcard PNGs>');
      dir = opt('work') ? path.resolve(opt('work')) : (temp = await mkdtemp(path.join(os.tmpdir(), 'menu-stills-')));
      const { capture } = await import('./postcards/capture.mjs');
      const m = await capture({ url, out: dir, only: [...STILLS], jobs: 1, perPage: 8, root: ROOT });
      const failed = Object.entries(m.views).filter(([, v]) => v.error).map(([id]) => id);
      if (failed.length) throw Error('capture failed for ' + failed.join(', '));
    }
    const tool = encoder();
    let total = 0;
    for (const id of STILLS) {
      const png = path.join(dir, id + '.png');
      if (!existsSync(png)) throw Error('no picture ' + png);
      const webp = path.join(OUT, 'stills', id + '.webp');
      toWebp(tool, png, webp, width, quality);
      const { size } = await stat(webp);
      total += size;
      console.log(`${id.padEnd(30)} ${(size / 1024).toFixed(1).padStart(6)} kB`);
    }
    console.log(`${STILLS.length} stills, ${(total / 1024).toFixed(0)} kB in all (${tool}, ${width} px, q ${quality})`);
    if (temp) await rm(temp, { recursive: true, force: true });
  }
  await writeFile(path.join(OUT, 'postcards.json'), JSON.stringify({ made: 'scripts/qa/waterfront/menu-stills.mjs', views }, null, 1) + '\n');
  console.log(`${views.length} views (${views.filter(v => v.pan).length} for the pan) -> waterfront/menu-postcards/postcards.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error('menu-stills: ' + (e.stack ?? e)); process.exit(2); });
}
