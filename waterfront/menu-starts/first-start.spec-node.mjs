// The loading photo of a visit shows the place where that visit starts (first-start.mjs): the page draws the start before the
// first paint, asks for that one photo, and the menu script takes the same answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { firstStartText } from './first-start.mjs';
import { POSTER, firstRace } from './pick.mjs';
import { DRAWN_STARTS, FERRY_START, OPENING_STARTS, STARTS_KEY } from '../sticky/opening-starts.mjs';

const read = (file) => readFileSync(new URL(file, import.meta.url));
const TEXT = firstStartText(), WITH_PHOTO = DRAWN_STARTS.filter((id) => id !== FERRY_START);
const shelf = (record) => { let value = record === undefined ? null : typeof record === 'string' ? record : JSON.stringify(record); return { getItem: (k) => (k === STARTS_KEY ? value : null), setItem: (k, v) => { assert.equal(k, STARTS_KEY); value = v; }, get value() { return value; } }; };
/** The page's head, run with this address, record and draw. */
function pageDraws({ search = '', record, random = () => 0, webdriver = false, storage = shelf(record) } = {}) {
  const window = {}, math = Object.create(Math);
  math.random = random; math.min = Math.min; math.floor = Math.floor;
  const context = { window, location: { search }, navigator: { webdriver }, URLSearchParams, JSON, Math: math };
  Object.defineProperty(context, 'localStorage', storage === null ? { get() { throw new Error('refused'); } } : { value: storage });
  vm.runInNewContext(TEXT, context);
  return { start: window.__fcStart, record: storage?.value ?? null };
}

test('the page draws what the menu script would draw, and writes the same record', () => {
  const records = [undefined, 'broken', { last: 'none', left: ['divisadero'] }, { last: 'chinatown', left: [] }, { last: FERRY_START, left: DRAWN_STARTS.slice(0, 3) }, { left: ['gone'] }];
  const addresses = ['', '?start=fillmore', '?start=random', '?start=nowhere', '?opening=0', '?view=castro', '?sight=coit-tower', '?race=wharf', '?weather=night', '?enter=driver', '?quality=low&analytics=off', '?room=abc', '?start=ferry'];
  for (const record of records) for (const search of addresses) for (const webdriver of [false, true]) for (const share of [0, .34, .999]) {
    const own = shelf(record), at = `${JSON.stringify(record)} ${search} ${webdriver} ${share}`;
    const start = firstRace(new URLSearchParams(search), { storage: own, automated: webdriver, random: () => share });
    assert.deepEqual(pageDraws({ search, record, webdriver, random: () => share }), { start, record: own.value }, at);
    if (start) assert.ok(OPENING_STARTS[start], at);
  }
  assert.ok(DRAWN_STARTS.includes(pageDraws({ storage: null }).start), 'without a storage it is drawn afresh');
});

test('every drawn start comes with its own photo, and only that one is asked for', () => {
  const html = read('../index.html').toString();
  const script = html.match(/<img id="loading-view"[^>]*>[\s\S]*?<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'a script right after the picture');
  const files = (name) => ({ wide: `./assets/${name}.webp`, phone: `./assets/${name}.phone.webp`, preview: `data:${name}` });
  const posters = { ...files('poster'), starts: Object.fromEntries(WITH_PHOTO.map((id) => [id, files(id)])) };
  for (const start of [...WITH_PHOTO, FERRY_START, null]) for (const [size, screen] of [['wide', [1440, 900]], ['phone', [874, 402]]]) {
    const asked = [], view = { style: {}, set src(v) { asked.push(v); }, setAttribute(k, v) { if (k === 'src') asked.push(v); }, getAttribute: () => asked.at(-1) ?? null };
    const set = new Set(), root = { classList: { add: (...c) => c.forEach((k) => set.add(k)), remove: (...c) => c.forEach((k) => set.delete(k)), contains: (c) => set.has(c) }, dataset: {} };
    vm.runInNewContext(script, { window: { __fcPoster: posters, __fcStart: start }, document: { documentElement: root, getElementById: () => view }, location: { search: '', protocol: 'https:' }, navigator: { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36' }, screen: { width: screen[0], height: screen[1] }, setTimeout: () => 0 });
    const name = WITH_PHOTO.includes(start) ? start : 'poster';
    assert.deepEqual(asked, [files(name)[size]], `${start} ${size}`);
    assert.match(view.style.background, new RegExp(`data:${name}"`));
  }
  // the menu script ships the same files under the same names, and brings the photo back for a race elsewhere
  const menu = read('./index.js').toString(), build = read('../build.mjs').toString();
  for (const id of WITH_PHOTO) for (const file of [`./posters/${id}.webp`, `./posters/${id}.phone.webp`]) assert.ok(menu.includes(`new URL('${file}', import.meta.url).href`), 'index.js ships ' + file);
  assert.match(menu, /globalThis\.__fcStart \?\? openingStartFor\(/);
  assert.ok(build.indexOf('firstStartText()}') > 0 && build.indexOf('firstStartText()}') < build.indexOf('window.__fcPoster = '), 'the start is drawn before its photo is asked for');
  assert.ok(TEXT.length < 3500, `the page's head stays small (${TEXT.length})`);
});

test('the photos have the size of the Ferry Building\'s and are small files', () => {
  for (const id of WITH_PHOTO) for (const [size, end, most] of [['wide', '', 150e3], ['phone', '.phone', 85e3], ['preview', '.preview', 600]]) {
    const name = `./posters/${id}${end}.webp`;
    assert.ok(existsSync(new URL(name, import.meta.url)), name + ' is missing');
    const bytes = read(name);
    assert.deepEqual(webpSize(bytes), [...POSTER[size]], name);
    assert.ok(bytes.length <= most, `${name}: ${bytes.length} bytes`);
  }
});

/** The size in the header of a WebP file (VP8, VP8L or VP8X). */
function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1]; }
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
}
