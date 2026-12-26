// Specs of the postcard album: the collection rule, the pages, the store, the free camera and the filters.
// LC_ALL=C node --test waterfront/album/album.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAGES, AIR, galleryPhotos, playableViews, albumPages, progress, judge, matchShot, framable, hint, compass, distanceWords, reachRadius, weatherOk } from './rules.mjs';
import { createAlbumStore, memoryBlobs, parseRecord, STORE_KEY, ROLL_MAX } from './store.mjs';
import { startCam, stepCam, forwardOf, eyeOf, applyFilter, FILTERS, fileName, caption } from './photo.mjs';

const postcards = JSON.parse(readFileSync(new URL('../menu-postcards/postcards.json', import.meta.url)));
const VIEWS = postcards.views;
const view = (id) => VIEWS.find(v => v.id === id);
const unit = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], n = Math.hypot(...d); return d.map(x => x / n); };
const shotAt = (eye, target, extra = {}) => ({ eye, forward: unit(eye, target), fov: 50, aspect: 16 / 9, weather: 'clear', height: 1.5, ...extra });

test('every postcard view is on exactly one page of six, and the pages cover the file', () => {
  const pages = albumPages(VIEWS);
  const ids = pages.flatMap(p => p.views.map(v => v.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, VIEWS.length);
  for (const p of PAGES) assert.equal(p.views.length, 6, p.id);
  for (const id of AIR) assert.ok(view(id), id + ' is a postcard');
});

test('street albums can finish without flight, including the pages that used to require it', () => {
  for (const query of ['', '?quality=high', '?fly=0', '?enter=driver', '?perf=1']) {
    const street = playableViews(VIEWS, new URLSearchParams(query));
    assert.equal(street.length, VIEWS.length - AIR.length);
    assert.ok(street.every(v => !AIR.includes(v.id) && !hint(v).includes('Fly around')));
    const pages = albumPages(street);
    assert.ok(progress(pages, new Set(street.map(v => v.id))).pages.every(p => p.done));
    assert.equal(pages.find(p => p.id === 'marina').views.length, 5);
  }
  for (const query of ['?fly=1', '?enter=flight', '?qa=ride']) {
    assert.deepEqual(playableViews(VIEWS, new URLSearchParams(query)), VIEWS);
  }
});

test('a photo from the postcard camera, subject in frame, collects it', () => {
  const v = view('ferry-front');
  const hits = matchShot(VIEWS, shotAt(v.eye, v.target));
  assert.ok(hits.some(h => h.id === 'ferry-front'));
  assert.ok(!hits.some(h => h.id === 'ferry-front-night'), 'the night postcard needs the night');
  assert.ok(matchShot(VIEWS, shotAt(v.eye, v.target, { weather: 'night' })).some(h => h.id === 'ferry-front-night'));
});

test('the subject must be in the frame', () => {
  const v = view('ferry-front');
  const away = [v.eye[0] - (v.target[0] - v.eye[0]), v.eye[1], v.eye[2] - (v.target[2] - v.eye[2])];
  assert.equal(judge(v, shotAt(v.eye, away)).why, 'frame');
  // at the edge of a narrow frame: out
  const side = [v.target[0], v.target[1], v.target[2] + 120];
  assert.equal(judge(v, shotAt(v.eye, side, { fov: 20 })).ok, false);
});

test('the player must reach the place: far away with the subject framed does not count', () => {
  const v = view('ferry-front');
  const far = [v.eye[0] - 900, 6, v.eye[2]];
  assert.equal(judge(v, shotAt(far, v.target)).why, 'far');
  // a short sight: near the subject from another side counts
  const other = [v.target[0] - 60, 4, v.target[2] - 90];
  assert.equal(judge(v, shotAt(other, v.target)).ok, true);
  assert.ok(reachRadius(v) >= 35 && reachRadius(v) <= 250);
});

test('a long view (down Marina Boulevard) needs its own camera place, not its far subject', () => {
  const v = view('marina-blvd-day');
  assert.equal(judge(v, shotAt(v.eye, v.target)).ok, true);
  const nearTarget = [v.target[0] + 50, 6, v.target[2]];
  assert.equal(judge(v, shotAt(nearTarget, v.target)).ok, false);
});

test('an air postcard needs the camera up in the air', () => {
  const v = view('golden-gate-air-800');
  assert.equal(judge(v, shotAt(v.eye, v.target, { height: 2 })).why, 'air');
  assert.equal(judge(v, shotAt(v.eye, v.target, { height: 700 })).ok, true);
});

test('weather rule: daylight postcards take any weather; dusk takes blue hour', () => {
  assert.equal(weatherOk(view('ferry-front'), 'night'), true);
  assert.equal(weatherOk(view('golden-gate-fort-point-dusk'), 'blue-hour'), true);
  assert.equal(weatherOk(view('aquatic-park-fog'), 'clear'), false);
});

test('framable lists the postcards near enough, with whether each is in frame', () => {
  const v = view('ferry-front');
  const away = [v.eye[0] - 100, v.eye[1], v.eye[2]];
  const list = framable(VIEWS, shotAt(v.eye, away));
  const f = list.find(x => x.id === 'ferry-front');
  assert.ok(f && !f.inFrame);
  assert.ok(framable(VIEWS, shotAt(v.eye, v.target)).find(x => x.id === 'ferry-front').inFrame);
});

test('progress counts found postcards and full pages', () => {
  const pages = albumPages(VIEWS);
  const found = Object.fromEntries(pages[0].views.map(v => [v.id, { at: 'x' }]));
  const p = progress(pages, found);
  assert.equal(p.found, 6);
  assert.equal(p.total, VIEWS.length);
  assert.equal(p.pages[0].done, true);
  assert.equal(p.pages[1].done, false);
});

test('hints say when, how and where', () => {
  assert.match(hint(view('coit-night')), /night/);
  assert.match(hint(view('downtown-air-800')), /air/);
  assert.match(hint(view('ferry-front'), [view('ferry-front').eye[0] + 2000, 0, view('ferry-front').eye[2]]), /1\.2 mi west/);
  assert.equal(compass([0, 0, 0], [0, 0, -10]), 'north');
  assert.equal(compass([0, 0, 0], [10, 0, 10]), 'south-east');
  assert.equal(distanceWords(432), '0.3 mi');
});

function fakeStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
}

test('store: a photo collects postcards once, survives a reload, keeps the first photo', async () => {
  const storage = fakeStorage(), blobs = memoryBlobs();
  let t = 0;
  const now = () => new Date(Date.UTC(2026, 10, 30, 12, 0, t++));
  const a = createAlbumStore({ storage, blobs, now });
  const r1 = await a.addPhoto('blob-1', { weather: 'clear' }, ['ferry-front']);
  assert.deepEqual(r1.newly, ['ferry-front']);
  const r2 = await a.addPhoto('blob-2', { weather: 'clear' }, ['ferry-front', 'bay-bridge-under']);
  assert.deepEqual(r2.newly, ['bay-bridge-under']);
  const b = createAlbumStore({ storage, blobs, now });
  assert.equal(b.has('ferry-front'), true);
  assert.equal(await b.photo(b.found()['ferry-front'].key), 'blob-1');
  assert.equal(b.roll().length, 2);
  assert.ok(storage.m.has(STORE_KEY));
});

test('My photos counts each saved picture once, including aerial shots outside the recent roll', () => {
  const roll = Array.from({ length: ROLL_MAX }, (_, i) => ({ key: 'recent-' + i }));
  const old = { key: 'outside' };
  const found = { [AIR[0]]: old, [AIR[1]]: old, [AIR[2]]: roll[1] };
  const gallery = galleryPhotos(roll, found, new Set());
  assert.equal(gallery.length, ROLL_MAX + 1);
  assert.equal(gallery[0].key, 'recent-' + (ROLL_MAX - 1));
  assert.equal(gallery.at(-1).key, 'outside');
  assert.equal(galleryPhotos(roll, found, new Set(AIR)).length, ROLL_MAX);
  assert.equal(roll[0].key, 'recent-0');
});

test('old aerial photos survive the street view and page bonuses survive mode changes and photo resets', async () => {
  const storage = fakeStorage(), blobs = memoryBlobs();
  const sky = 'yacht-harbor-air';
  storage.setItem(STORE_KEY, JSON.stringify({ v: 1, found: { [sky]: { at: '2026', key: 'saved' } }, roll: [] }));
  await blobs.put('saved', 'aerial photo');
  const street = createAlbumStore({ storage, blobs });
  assert.ok(street.claimPage('marina'));
  assert.equal(street.claimPage('marina'), false);
  const flight = createAlbumStore({ storage, blobs });
  assert.equal(await flight.photo(flight.found()[sky].key), 'aerial photo');
  assert.equal(flight.claimPage('marina'), false);
  await flight.clear();
  assert.equal(flight.has(sky), false);
  assert.equal(createAlbumStore({ storage, blobs }).claimPage('marina'), false);
});

test('an older flight tab cannot repay or erase a street bonus by taking or clearing photos', async () => {
  const storage = fakeStorage(), blobs = memoryBlobs();
  storage.setItem(STORE_KEY, JSON.stringify({ v: 1, found: {}, roll: [], bonuses: ['legacy'] }));
  const flight = createAlbumStore({ storage, blobs });
  const street = createAlbumStore({ storage, blobs });
  assert.equal(street.claimPage('marina'), true);
  await flight.addPhoto('new', {}, ['city-hall']);
  assert.equal(createAlbumStore({ storage }).claimPage('marina'), false);
  assert.equal(flight.claimPage('marina'), false);
  assert.equal(flight.claimPage('downtown'), true);
  await street.clear();
  const reopened = createAlbumStore({ storage, blobs });
  for (const id of ['legacy', 'marina', 'downtown']) assert.equal(reopened.claimPage(id), false, id);
});

test('failed writes cannot authorize a bonus for a restored album, even after a photo save fails', async () => {
  const storage = fakeStorage();
  storage.setItem(STORE_KEY, JSON.stringify({ v: 1, found: { pier: { at: '2026' } }, roll: [] }));
  const full = { ...storage, setItem() { throw new Error('quota'); } };
  const restored = createAlbumStore({ storage: full });
  assert.equal(restored.claimPage('marina'), false);
  await restored.addPhoto('new', {}, []);
  assert.equal(restored.claimPage('downtown'), false);
  assert.equal(createAlbumStore({ storage }).claimPage('marina'), true, 'retry when storage recovers');
  const session = createAlbumStore();
  assert.equal(session.claimPage('marina'), true);
  assert.equal(session.claimPage('marina'), false);
});

function photosOnly(storage) {
  return {
    getItem: storage.getItem,
    setItem(key, data) {
      if (key !== STORE_KEY) throw new Error('claim denied');
      storage.setItem(key, data);
    },
  };
}

test('a newly saved full page retries a failed bonus on reload and pays once across a stale reset', async () => {
  const storage = fakeStorage(), page = PAGES[0];
  const stale = createAlbumStore({ storage });
  const denied = createAlbumStore({ storage: photosOnly(storage) });
  await denied.addPhoto('full', {}, page.views);
  assert.equal(denied.claimPage(page.id), false);
  assert.equal(denied.hasPageBonus(page.id), false);
  const restored = createAlbumStore({ storage });
  assert.equal(progress(albumPages(VIEWS), restored.found()).pages[0].done, true);
  assert.equal(restored.claimPage(page.id), true);
  assert.equal(restored.hasPageBonus(page.id), true);
  assert.equal(stale.hasPageBonus(page.id), true);
  assert.equal(createAlbumStore({ storage }).claimPage(page.id), false);
  await stale.clear();
  assert.equal(createAlbumStore({ storage }).claimPage(page.id), false);
});

test('legacy full pages and explicit v1 bonuses survive new saves and stale clears without separate writes', async () => {
  const storage = fakeStorage(), page = PAGES[0];
  const stale = createAlbumStore({ storage });
  const found = Object.fromEntries(page.views.map(id => [id, { at: '2026', key: id }]));
  storage.setItem(STORE_KEY, JSON.stringify({ v: 1, found, roll: [], bonuses: ['marina'] }));
  const legacy = createAlbumStore({ storage: photosOnly(storage) });
  assert.equal(legacy.claimPage(page.id), false);
  await legacy.addPhoto('unrelated', {}, []);
  const saved = createAlbumStore({ storage });
  assert.equal(saved.has(page.views[0]), true);
  assert.equal(saved.claimPage(page.id), false);
  await stale.clear();
  const reopened = createAlbumStore({ storage });
  assert.equal(reopened.claimPage(page.id), false);
  assert.equal(reopened.claimPage('marina'), false);
});

test('store: the roll keeps the last photos, and a postcard photo keeps its blob', async () => {
  const blobs = memoryBlobs();
  const a = createAlbumStore({ storage: fakeStorage(), blobs });
  await a.addPhoto('first', {}, ['city-hall']);
  for (let i = 0; i < ROLL_MAX + 3; i++) await a.addPhoto('p' + i, {}, []);
  assert.equal(a.roll().length, ROLL_MAX);
  assert.equal(await a.photo(a.found()['city-hall'].key), 'first');
  assert.equal((await blobs.keys()).length, ROLL_MAX + 1);
});

test('store: a damaged record or no storage gives a working empty album', async () => {
  assert.deepEqual(parseRecord('{nope'), { v: 1, found: {}, roll: [] });
  assert.deepEqual(parseRecord(JSON.stringify({ v: 2, found: {} })).found, {});
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const a = createAlbumStore({ storage: broken });
  assert.deepEqual((await a.addPhoto('x', {}, ['sutro-hill'])).newly, ['sutro-hill']);
  assert.equal(a.persistent(), false);
  const full = { getItem: () => null, setItem() { throw new Error('quota'); } };
  const c = createAlbumStore({ storage: full });
  await c.addPhoto('x', {}, ['city-hall']);
  assert.equal(c.has('city-hall'), true, 'a full storage keeps the album for this visit');
  await c.clear();
  assert.equal(c.has('city-hall'), false);
});

test('free camera: stays in range, above the ground, and its forward is a unit vector', () => {
  const anchor = [10, 2, 10];
  let cam = startCam([10, 3.5, 18], [0, 0, -1], anchor);
  assert.ok(Math.abs(cam.yaw) < 1e-9);
  for (let i = 0; i < 200; i++) cam = stepCam(cam, { forward: 1, up: -1 }, 0.1, anchor, 14, () => 0);
  const e = eyeOf(cam, anchor);
  assert.ok(Math.hypot(...cam.off) <= 14 + 1e-9);
  assert.ok(e[1] >= 0.5 - 1e-9);
  cam = stepCam(cam, { turn: 0.4, tilt: 5, zoom: 500 }, 0.1, anchor, 14);
  assert.ok(Math.abs(Math.hypot(...forwardOf(cam)) - 1) < 1e-9);
  assert.ok(cam.pitch <= 1.45 && cam.fov >= 18);
});

test('filters: noir is grey, every filter keeps bytes in range', () => {
  const px = () => Uint8ClampedArray.from([250, 20, 30, 255, 10, 200, 90, 255, 128, 128, 128, 255, 0, 0, 0, 255]);
  const noir = applyFilter(px(), 2, 2, 'noir');
  for (let i = 0; i < 16; i += 4) assert.ok(noir[i] === noir[i + 1] && noir[i + 1] === noir[i + 2]);
  for (const f of FILTERS) { const d = applyFilter(px(), 2, 2, f.id); assert.ok(d.every(v => v >= 0 && v <= 255)); }
  assert.deepEqual([...applyFilter(px(), 2, 2, 'natural')], [...px()]);
});

test('file names and captions', () => {
  const d = new Date(Date.UTC(2026, 10, 30, 17, 5));
  assert.equal(fileName(['Ferry Building'], d), 'fog-city-ferry-building-20261130-1705.jpeg');
  assert.match(caption(['Ferry Building'], d, 'Clear afternoon'), /Ferry Building .* Clear afternoon .* 2026 .* Fog City/);
});
