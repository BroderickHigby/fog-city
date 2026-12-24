// Takes the pictures of the street-tree models that stand for them from the first frame and far away:
//   node waterfront/street-canopy/bake-pictures.mjs http://127.0.0.1:5199
// The address is a dev server of this repository (vite with its root here). Needs cwebp. Run it again after a
// change to a tree model, its bark or leaf picture, or LEAF_GRADE (src/render/leaf-look.ts).
// Writes public/textures/vegetation/tree-pictures/<model>-color.webp and -normal.webp (eight views in a row) and
// pictures.json here (the box of each picture and the model's crown diameter).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const site = process.argv[2] ?? 'http://127.0.0.1:5199', SIZE = 192;
const here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, '../../public/textures/vegetation/tree-pictures');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('pageerror', (error) => console.error(error.message));
await page.route('**/bake.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>bake</title>' }));
await page.goto(site + '/bake.html');
await page.addScriptTag({ type: 'module', url: site + '/waterfront/street-canopy/bake-page.js' });
await page.waitForFunction(() => window.bake, null, { timeout: 120000 });
const catalog = {}, scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-pictures-')), round = (v) => Math.round(v * 1e4) / 1e4;
for (const name of await page.evaluate(() => window.names)) {
  const made = await page.evaluate(([n, size]) => window.bake(n, size), [name, SIZE]);
  for (const kind of ['color', 'normal']) {
    const { width, height, data } = made[kind], rows = Buffer.from(data, 'base64'), flat = Buffer.alloc(rows.length), file = path.join(scratch, `${name}-${kind}.pam`);
    for (let y = 0; y < height; y++) rows.copy(flat, (height - 1 - y) * width * 4, y * width * 4, (y + 1) * width * 4);
    fs.writeFileSync(file, Buffer.concat([Buffer.from(`P7\nWIDTH ${width}\nHEIGHT ${height}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`), flat]));
    // -exact keeps the black behind the gaps, which the small copies of the picture count on
    execFileSync('cwebp', ['-quiet', '-exact', '-q', kind === 'color' ? '82' : '78', '-alpha_q', '100', '-m', '6', file, '-o', path.join(out, `${name}-${kind}.webp`)]);
  }
  catalog[name] = { box: Object.fromEntries(Object.entries(made.box).map(([k, v]) => [k, round(v)])), ...(made.crownDiameter ? { crownDiameter: made.crownDiameter } : {}) };
  console.log(name, JSON.stringify(catalog[name]));
}
fs.writeFileSync(path.join(here, 'pictures.json'), JSON.stringify(catalog, null, 1) + '\n');
fs.rmSync(scratch, { recursive: true });
await browser.close();
