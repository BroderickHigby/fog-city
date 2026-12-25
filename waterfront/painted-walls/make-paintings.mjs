// Draws the paintings (paintings.js) into paintings.webp: two columns, four rows, in the order of plan.mjs.
//   node waterfront/painted-walls/make-paintings.mjs [out.png]   (needs Playwright's Chromium)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { COLUMNS, PAINTINGS, ROWS } from './plan.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url)), CELL = [1024, 512], SHARP = 2;
const browser = await chromium.launch(), page = await browser.newPage();
await page.addScriptTag({ content: readFileSync(join(here, 'paintings.js'), 'utf8').replace('export function', 'function') });
const url = await page.evaluate(([names, columns, rows, [w, h], sharp]) => {
  const all = document.createElement('canvas'); all.width = w * columns; all.height = h * rows;
  const to = all.getContext('2d'); to.imageSmoothingQuality = 'high';
  names.forEach((name, i) => {
    const one = document.createElement('canvas'); one.width = w * sharp; one.height = h * sharp;
    drawPainting(one.getContext('2d'), name, one.width, one.height); // eslint-disable-line no-undef
    to.drawImage(one, i % columns * w, Math.floor(i / columns) * h, w, h);
  });
  return all.toDataURL('image/webp', 0.86);
}, [PAINTINGS, COLUMNS, ROWS, CELL, SHARP]);
await browser.close();
writeFileSync(process.argv[2] ?? join(here, 'paintings.webp'), Buffer.from(url.split(',')[1], 'base64'));
