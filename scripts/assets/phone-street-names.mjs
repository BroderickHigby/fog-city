#!/usr/bin/env node
// Gives every street name sign of the packed street its own name again. The full game paints the names near the player into a
// few shared pictures and paints over the oldest ones as it drives on. The bake reads the pictures once, at the end, so a
// sign from an earlier stretch showed the name of a street miles away. Here the signs beside the course get one new picture
// with their real names (public/tiles/sf/street-signs.json), and signs too far away to read stay plain green.
// As on the big signs of the Embarcadero: white capitals on green, and no "St".
//
// After phone-strip-street.mjs, before phone-street-pictures.mjs (which then drops the old pictures):
//   node scripts/assets/phone-street-names.mjs STREET_DIR OUT_DIR
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { readCourse } from './phone-course.mjs';
import { openStreet } from './phone-street-file.mjs';
import { prepareStreetDetail } from '../../waterfront/world.mjs';

export const COLUMNS = 2, ROWS = 16, WIDE_M = .92, HIGH_M = .2; // the names in the picture; one blade (src/render/street-signs.ts)
const READ_M = 60, STEP_M = .24;                               // farther from the course nobody can read a name; from blade to blade on a post

/** What the sign says: no "ST", and nothing about ramps and stairs, which are in the survey's names. */
export const words = (name) => name.replace(/ (RA|VA)( .*)?$/, '').replace(/ ST$/, '');

/** The names that get a place in the picture, the nearest first; the last place is the plain green one. signs: [{ name, away }]. (The survey calls a lane without a name "UNNAMED 64": no name for a sign.) */
export function placesFor(signs) {
  const near = new Map();
  for (const { name, away } of signs) if (name && !/^UNNAMED/.test(name) && away < READ_M) near.set(words(name), Math.min(away, near.get(words(name)) ?? Infinity));
  const inFort = (name) => +/^FORT MASON /.test(name); // (the lanes behind the fort's wall go last)
  return [...near].sort((a, b) => inFort(a[0]) - inFort(b[0]) || a[1] - b[1]).slice(0, COLUMNS * ROWS - 1).map(([name]) => name);
}

/** A corner of a blade in the new picture: `u` and `v` from 0 to 1 on the blade itself. A little inside, so that no neighbor shows. */
export function spot(place, u, v) {
  const column = place % COLUMNS, row = Math.floor(place / COLUMNS), inside = (x) => .01 + x * .98;
  return [(column + inside(u)) / COLUMNS, 1 - (row + 1 - inside(v)) / ROWS];
}

/** Which of a post's blades this one is: the direction decides (it is read from both sides), then the height. step 0: the lowest. */
export function bladeAt(corner, heading, step) {
  const same = corner.blades.map((blade, k) => ({ blade, k })).filter(({ blade }) => Math.abs(Math.sin(blade.heading - heading)) < .05);
  return same.sort((a, b) => Math.abs(a.k - step) - Math.abs(b.k - step))[0]?.blade ?? null;
}

/** The picture, drawn by a browser (upside down, as every picture of the packed street). */
async function draw(names, px) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    return Buffer.from(await page.evaluate(async ({ names, px, COLUMNS, ROWS, W, H }) => {
      const canvas = new OffscreenCanvas(px, px), ctx = canvas.getContext('2d', { alpha: false }), w = px / COLUMNS, h = px / ROWS;
      for (let place = 0; place < COLUMNS * ROWS; place++) {
        ctx.setTransform(w / W, 0, 0, -h / H, (place % COLUMNS) * w, px - Math.floor(place / COLUMNS) * h); // (in thousandths of a metre)
        ctx.fillStyle = '#0b6a3b'; ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = '#f4f4ee'; ctx.lineWidth = 9; ctx.beginPath(); ctx.roundRect(11, 11, W - 22, H - 22, 14); ctx.stroke();
        const name = names[place]; if (!name) continue;
        ctx.fillStyle = '#f4f4ee'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = '600 148px Arial, "Liberation Sans", Helvetica, sans-serif';
        const squeeze = Math.min(.86, (W - 90) / ctx.measureText(name).width); // (letters of signs are narrow; a long name gets narrower ones)
        ctx.translate(W / 2, H / 2 + 53); ctx.scale(squeeze, 1); ctx.fillText(name, 0, 0);
      }
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: .9 });
      return new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(reader.result.split(',')[1]); reader.readAsDataURL(blob); });
    }, { names, px, COLUMNS, ROWS, W: WIDE_M * 1000, H: HIGH_M * 1000 }), 'base64');
  } finally { await browser.close(); }
}

/** Every blade in a class of shapes: { x, z, y, heading, sides: [corner numbers] }, two triangles a side. */
function* quads({ streams: { p, m }, index }, chunks) {
  for (const [start, count] of chunks) for (let t = start; t < start + count; t += 3) {
    const ids = [index[t], index[t + 1], index[t + 2]], y = ids.map((i) => p[i * 3 + 1]), low = Math.min(...y);
    if (!m[ids[0] * 4] || Math.abs(Math.max(...y) - low - HIGH_M) > .004) continue;
    const top = ids.filter((i) => p[i * 3 + 1] > low + .1), foot = ids.filter((i) => !top.includes(i)), [a, b] = top.length === 2 ? top : foot;
    const dx = p[b * 3] - p[a * 3], dz = p[b * 3 + 2] - p[a * 3 + 2];
    if (Math.abs(Math.hypot(dx, dz) - WIDE_M) < .01) yield { ids, low, x: (p[a * 3] + p[b * 3]) / 2, z: (p[a * 3 + 2] + p[b * 3 + 2]) / 2, heading: Math.atan2(dx, -dz), picture: m[ids[0] * 4] };
  }
}

export async function packNames(dir, out, { records, route, picture = draw }) {
  await MeshoptEncoder.ready;
  const { list, load } = await openStreet(dir), shapes = fs.readFileSync(`${dir}/street-shapes.bin`), pictures = fs.readFileSync(`${dir}/street-pictures.bin`);
  const cells = new Map(), cell = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
  for (const record of records) { const key = cell(record.x, record.z); cells.set(key, [...cells.get(key) ?? [], record]); }
  const postAt = (x, z) => { for (const dx of [0, -1, 1]) for (const dz of [0, -1, 1]) for (const r of cells.get(cell(x + dx, z + dz)) ?? []) if (Math.hypot(r.x - x, r.z - z) < .1) return r; return null; };
  const away = ({ x, z }) => route.reduce((best, [a, b]) => Math.min(best, Math.hypot(a - x, b - z)), Infinity);
  const classes = new Map(), signs = [], old = new Set(), foot = new Map();
  for (const [cls, entry] of Object.entries(list.classes)) {
    if (!entry.streams.m) continue;
    const data = load(cls), mine = [...quads(data, entry.chunks)].map((quad) => ({ ...quad, cls, post: postAt(quad.x, quad.z) })).filter(({ post }) => post);
    if (mine.length) { classes.set(cls, data); signs.push(...mine); for (const { picture } of mine) old.add(`${cls}:${picture}`); }
  }
  for (const { post, low } of signs) foot.set(post, Math.min(low, foot.get(post) ?? Infinity));
  for (const sign of signs) { sign.name = bladeAt(sign.post, sign.heading, Math.round((sign.low - foot.get(sign.post)) / STEP_M))?.name ?? null; sign.away = away(sign.post); }
  const names = placesFor(signs), blank = COLUMNS * ROWS - 1, px = list.pictures.a.px, number = list.pictures.a.layers.length + 1;
  if (number > 128) throw new Error('no room for another large picture');
  const before = new Map([...classes].map(([cls, { streams }]) => [cls, streams.uv.slice()])); // (the two triangles of a blade share corners)
  for (const { cls, ids, low, name } of signs) {
    const { streams: { p, uv, m } } = classes.get(cls), at = names.indexOf(name && words(name));
    for (const i of ids) { m[i * 4] = number; uv.set(spot(at < 0 ? blank : at, Math.round(before.get(cls)[i * 2]), p[i * 3 + 1] > low + .1 ? 1 : 0), i * 2); }
  }
  // (anything else that wears an old picture of names would show a wrong one)
  for (const [cls, { streams: { m, uv }, index }] of classes) for (const [start, count] of list.classes[cls].chunks) for (let i = start; i < start + count; i++) { const c = index[i]; if (old.has(`${cls}:${m[c * 4]}`)) { m[c * 4] = number; uv.set(spot(blank, uv[c * 2], .5), c * 2); } }

  const result = structuredClone(list), blocks = []; let at = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  for (const [cls, entry] of Object.entries(result.classes)) {
    for (const [key, stream] of Object.entries(entry.streams)) {
      const changed = classes.has(cls) && (key === 'm' || key === 'uv') ? classes.get(cls).streams[key] : null;
      stream.splice(2, 2, ...put(changed ? MeshoptEncoder.encodeVertexBuffer(new Uint8Array(changed.buffer), entry.corners, stream[1] * changed.BYTES_PER_ELEMENT) : shapes.subarray(stream[2], stream[2] + stream[3])));
    }
    entry.index.splice(1, 2, ...put(shapes.subarray(entry.index[1], entry.index[1] + entry.index[2])));
  }
  const drawn = await picture(names, px);
  result.pictures.a.layers.push([pictures.length, drawn.length]);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(`${out}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${out}/street-pictures.bin`, Buffer.concat([pictures, drawn])); fs.writeFileSync(`${out}/street-list.json`, JSON.stringify(result));
  return { signs, names };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out || path.resolve(dir) === path.resolve(out)) throw new Error('usage: phone-street-names.mjs STREET_DIR OUT_DIR (another folder)');
  const read = (file) => JSON.parse(fs.readFileSync(new URL(`../../${file}`, import.meta.url)));
  const { signs: { corners } } = prepareStreetDetail({ furniture: read('public/tiles/sf/street-furniture.json'), markings: read('public/tiles/sf/street-markings.json'), signs: read('public/tiles/sf/street-signs.json') }); // (with the posts where the game puts them)
  const { signs, names } = await packNames(dir, out, { records: corners, route: readCourse().race.points });
  const far = new Set(signs.filter(({ name }) => !names.includes(name && words(name))).map(({ name }) => name));
  console.log(`${signs.length / 4} name signs. In the picture: ${names.join(', ')}\nplain green: ${[...far].join(', ')}`);
}
