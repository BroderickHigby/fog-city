// Contact sheets for the postcard check: resampling, a 5 x 7 bitmap font for labels, cells and grids.
// Sheets are written as PNG and turned into JPEG with macOS sips (no image library in the repo).
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { image, encodePng } from './png.mjs';

const GLYPHS = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14],
  4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12],
  '-': [0, 0, 0, 31, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8], ':': [0, 12, 12, 0, 12, 12, 0],
  '%': [24, 25, 2, 4, 8, 19, 3], '+': [0, 4, 4, 31, 4, 4, 0], '/': [0, 1, 2, 4, 8, 16, 0], '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8], '|': [4, 4, 4, 4, 4, 4, 4], '=': [0, 0, 31, 0, 31, 0, 0], '>': [8, 4, 2, 1, 2, 4, 8],
  '<': [2, 4, 8, 16, 8, 4, 2], '_': [0, 0, 0, 0, 0, 0, 31], '#': [10, 10, 31, 10, 31, 10, 10], "'": [4, 4, 8, 0, 0, 0, 0],
  '?': [14, 17, 1, 2, 4, 0, 4], '!': [4, 4, 4, 4, 4, 0, 4], ' ': [0, 0, 0, 0, 0, 0, 0],
};

/** Draw text (upper-cased) at (x, y) with scale s; returns the width drawn. */
export function text(img, str, x, y, color = [255, 255, 255], s = 2) {
  let cx = x;
  for (const ch of String(str).toUpperCase()) {
    const g = GLYPHS[ch] ?? GLYPHS['?'];
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
      if (!(g[r] & (16 >> c))) continue;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) {
        const px = cx + c * s + dx, py = y + r * s + dy;
        if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
        const o = (py * img.width + px) * 4;
        img.data[o] = color[0]; img.data[o + 1] = color[1]; img.data[o + 2] = color[2];
      }
    }
    cx += 6 * s;
  }
  return cx - x;
}

export function fillRect(img, x, y, w, h, color) {
  for (let j = Math.max(0, y); j < Math.min(img.height, y + h); j++)
    for (let i = Math.max(0, x); i < Math.min(img.width, x + w); i++) {
      const o = (j * img.width + i) * 4;
      img.data[o] = color[0]; img.data[o + 1] = color[1]; img.data[o + 2] = color[2]; img.data[o + 3] = 255;
    }
}

/** Area-average resample to width w (height keeps the aspect unless h is given). */
export function resize(src, w, h = Math.round((src.height * w) / src.width)) {
  const pass = (from, fw, fh, tw, th, horizontal) => {
    const to = new Float32Array(tw * th * 4);
    const n = horizontal ? fw : fh, m = horizontal ? tw : th, k = n / m;
    for (let o = 0; o < m; o++) {
      const a = o * k, b = a + k;
      for (let i = Math.floor(a); i < Math.ceil(b); i++) {
        const wgt = Math.min(b, i + 1) - Math.max(a, i);
        if (wgt <= 0) continue;
        const lines = horizontal ? fh : fw;
        for (let l = 0; l < lines; l++) {
          const si = horizontal ? (l * fw + i) * 4 : (i * fw + l) * 4;
          const di = horizontal ? (l * tw + o) * 4 : (o * tw + l) * 4;
          for (let c = 0; c < 4; c++) to[di + c] += from[si + c] * (wgt / k);
        }
      }
    }
    return to;
  };
  const h1 = pass(src.data, src.width, src.height, w, src.height, true);
  const v = pass(h1, w, src.height, w, h, false);
  const out = image(w, h);
  for (let i = 0; i < v.length; i++) out.data[i] = Math.max(0, Math.min(255, Math.round(v[i])));
  return out;
}

export function blit(dst, src, x, y) {
  for (let j = 0; j < src.height; j++) {
    const py = y + j;
    if (py < 0 || py >= dst.height) continue;
    for (let i = 0; i < src.width; i++) {
      const px = x + i;
      if (px < 0 || px >= dst.width) continue;
      const s = (j * src.width + i) * 4, d = (py * dst.width + px) * 4;
      dst.data[d] = src.data[s]; dst.data[d + 1] = src.data[s + 1]; dst.data[d + 2] = src.data[s + 2]; dst.data[d + 3] = 255;
    }
  }
}

export const LABEL_H = 22;
const BG = [18, 20, 24];

/** A labelled cell: the picture resized to `width`, a strip of text above it. */
export function cell(img, width, label, color = [235, 235, 235], placeholder = 'NO PICTURE') {
  const ph = Math.round((660 * width) / 1120);
  const out = image(width, ph + LABEL_H, [...BG, 255]);
  if (img) blit(out, resize(img, width, ph), 0, LABEL_H);
  else text(out, placeholder, 12, LABEL_H + ph / 2 - 7, [200, 90, 90]);
  text(out, label.slice(0, Math.floor((width - 8) / 12)), 4, 4, color);
  return out;
}

/** Cells in a grid of `columns` with `gap` px between them, an optional title row on top. */
export function grid(cells, columns, { gap = 6, title = null } = {}) {
  if (!cells.length) cells = [cell(null, 480, 'NOTHING TO SHOW', [235, 235, 235], 'NO VIEW')];
  const cw = Math.max(...cells.map((c) => c.width)), ch = Math.max(...cells.map((c) => c.height));
  const rows = Math.ceil(cells.length / columns), top = title ? 34 : 0;
  const out = image(columns * cw + (columns + 1) * gap, top + rows * ch + (rows + 1) * gap, [...BG, 255]);
  if (title) text(out, title, gap + 4, 10, [255, 255, 255]);
  cells.forEach((c, i) => blit(out, c, gap + (i % columns) * (cw + gap), top + gap + Math.floor(i / columns) * (ch + gap)));
  return out;
}

/** Write a JPEG (via sips); falls back to a PNG next to it when sips is missing. Returns the path written. */
export function writeJpeg(img, file, quality = 82) {
  const png = file.replace(/\.jpe?g$/i, '') + '.sheet-tmp.png';
  writeFileSync(png, encodePng(img));
  try {
    execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), png, '--out', file], { stdio: 'ignore' });
    unlinkSync(png);
    return file;
  } catch {
    const keep = file.replace(/\.jpe?g$/i, '.png');
    writeFileSync(keep, encodePng(img));
    if (existsSync(png)) unlinkSync(png);
    return keep;
  }
}
