import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  HERO_SHOPS, MURALS, RACK_SHOPS, HAIGHT_VIEWS, HAIGHT_SITE, LEAVE_ALONE, STRETCH,
  haightSegments, housesNear, streetFront, frontEdges, dressedBuildings,
} from './sites.mjs';
import { housesMade, openColliderPack } from '../../src/sim/pack.ts';
import { WATERFRONT_VIEWS } from '../sights/views.mjs';
import { LATE_SITES } from '../air-perf/start-queue.js';
import { pointInRing } from '../marina-landmarks/geometry.js';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, tiles)));
const segs = haightSegments(read('roads.json').edges);
const buildings = [];
for (const tx of [-11, -10, -9]) for (const tz of [4, 5]) {
  const file = new URL(`t${tx}_${tz}.collider.json`, tiles);
  if (fs.existsSync(file)) buildings.push(...JSON.parse(fs.readFileSync(file)).buildings);
}
const byId = new Map(buildings.map((b) => [b.id, b]));
const names = read('storefront-names.json').names;
const shops = new Map(read('storefronts.json').storefronts.map((s) => [s.id, s]));

test('Haight St runs through the whole stretch from Masonic Ave to Stanyan St', () => {
  const xs = segs.flatMap(([a, b]) => [a[0], b[0]]);
  assert.ok(Math.max(...xs) >= STRETCH.east - 1 && Math.min(...xs) <= STRETCH.west + 1, `${Math.min(...xs)}..${Math.max(...xs)}`);
});

test('each hero shop stands on a footprint that fronts Haight St, on the side its street number says', () => {
  for (const s of HERO_SHOPS) {
    const b = byId.get(s.building);
    assert.ok(b, s.id + ' footprint');
    const front = streetFront(b.footprint, segs);
    assert.ok(front, s.id + ' fronts Haight');
    assert.ok(front.setback > 5 && front.setback < 12.5, s.id + ' setback ' + front.setback);
    // Haight St: even numbers on the north side, odd on the south (1500 Haight, the Doolan Building, is north)
    const number = Number(s.address.split(' ')[0]);
    assert.equal(front.side, number % 2 ? 'south' : 'north', s.id);
    const [x] = front.point(front.width / 2);
    assert.ok(x <= STRETCH.east + 10 && x >= STRETCH.west - 10, s.id + ' in the stretch');
    assert.ok(frontEdges(b.footprint, front).length >= 1, s.id + ' front edges');
    assert.ok(!LEAVE_ALONE.has(s.building));
  }
});

test('the mapped storefront names agree with the hero shops that the city data names', () => {
  // OpenStreetMap / DataSF names in storefront-names.json put these two shops on these footprints.
  const at = (name) => [...shops.values()].find((s) => names[s.id]?.name === name)?.buildingId;
  assert.equal(at('Love on Haight'), HERO_SHOPS.find((s) => s.id === 'love-on-haight').building);
  assert.equal(at("Ben & Jerry's"), HERO_SHOPS.find((s) => s.id === 'ben-jerrys').building);
});

test('the Red Victorian is the hotel between Belvedere and Cole, Amoeba the long low building near Stanyan', () => {
  const red = byId.get(HERO_SHOPS.find((s) => s.id === 'red-victorian').building);
  assert.match(red.meta.use, /Hotel/);
  const cx = red.footprint.reduce((t, p) => t + p[0], 0) / red.footprint.length;
  assert.ok(cx < -4927 && cx > -5021, 'between Belvedere and Cole');
  const amoeba = byId.get(HERO_SHOPS.find((s) => s.id === 'amoeba-music').building);
  const front = streetFront(amoeba.footprint, segs);
  assert.ok(front.width > 30, 'a wide front: ' + front.width);
  assert.equal(amoeba.meta.stories, 1);
  const [x] = front.point(front.width / 2);
  assert.ok(x < -5123 && x > -5270, 'between Shrader and Stanyan');
});

test('murals go on street walls wide enough to read', () => {
  for (const m of MURALS) {
    const b = byId.get(m.building);
    assert.ok(b, m.id);
    const front = streetFront(b.footprint, segs);
    assert.ok(front && front.width >= 6, m.id + ' width ' + front?.width);
    assert.ok(!HERO_SHOPS.some((s) => s.building === m.building), m.id + ' not on a hero shop');
  }
});

test('the dressing covers the stretch and leaves the photo frontage alone', () => {
  const dressed = dressedBuildings(buildings, segs);
  assert.ok(dressed.length >= 50, 'dressed ' + dressed.length);
  assert.ok(!dressed.some((d) => LEAVE_ALONE.has(d.id)));
  assert.ok(dressed.some((d) => d.front.side === 'north') && dressed.some((d) => d.front.side === 'south'));
  for (const d of dressed) assert.ok(d.front.width < 60 && d.front.width >= 3.5, d.id);
});

test('vintage racks stand at real Haight-facing shops, as storefronts.json places them', () => {
  for (const [id, x, z, heading] of RACK_SHOPS) {
    const s = shops.get(id);
    assert.ok(s, id);
    assert.ok(Math.abs(s.x - x) < 0.01 && Math.abs(s.z - z) < 0.01 && Math.abs(s.heading - heading) < 1e-3, id);
    assert.ok(names[id]?.name, id + ' has a name');
    // facing the street: a step out of the shop brings you nearer Haight's centre line
    const d = (px, pz) => Math.min(...segs.map(([a, b]) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(px - a[0] - t * dx, pz - a[1] - t * dz);
    }));
    assert.ok(d(x + Math.sin(heading) * 2, z - Math.cos(heading) * 2) < d(x, z) - 1.5, id + ' faces Haight');
  }
});

test('the Haight cameras are registered sights and stand outside the walls', () => {
  for (const [id, v] of Object.entries(HAIGHT_VIEWS)) {
    assert.equal(WATERFRONT_VIEWS[id], v, id);
    for (const b of buildings) assert.equal(pointInRing(v.eye[0], v.eye[2], b.footprint), false, id + ' inside ' + b.id);
  }
});

test('the game queues the Haight build at its site and passes it the roads and the ground', () => {
  assert.deepEqual(LATE_SITES.haight, [...HAIGHT_SITE]);
  const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /'haight-street': \[LATE_SITES\.haight, \(\) => import\('\.\/haight-street\/index\.js'\)\]/);
  assert.match(main, /haightStreetSteps\(scene, world, \{ quality, ground, roads \}\)/);
  assert.match(main, /haightStreet\?\.update\(camera\.position\)/);
  assert.match(main, /haightStreet\?\.setWeather\(weather\)/);
});

/** The city's tiles as the game has them, every house still packed, and how many of its houses somebody has asked for so far. */
const packedCity = () => openColliderPack(new Uint8Array(fs.readFileSync(new URL('world.colliders.bin', tiles)))).tiles;
const allMade = (city) => city.reduce((n, tile) => n + housesMade(tile), 0);

test('the build asks the city only for the houses near it', () => {
  // (the game's houses stay packed until somebody asks for one: all 181,492 at once take 163 MB)
  const packed = packedCity();
  const near = housesNear(packed);
  assert.ok(near.length > 400 && near.length < 700, `${near.length} houses`);
  assert.ok(allMade(packed) < 800, `${allMade(packed)} houses made`);
  const inBlock = ({ footprint: [[x, z]] }) => x >= -5330 && x <= -4480 && z >= 2700 && z <= 3000;
  assert.deepEqual(near.map((b) => b.id), packed.flatMap((tile) => tile.buildings.filter(inBlock)).map((b) => b.id));
  // a plain tile, and one without houses
  assert.deepEqual(housesNear([{ buildings }, {}]), buildings.filter(inBlock));
});

test('the build is deterministic and render-only', () => {
  const src = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\.buildings\b/);
  assert.doesNotMatch(src, /Math\.random|Date\.now|performance\.now/);
  assert.doesNotMatch(src, /hideBuildings|collider|addBox/);
});

test('the whole street builds from the real tiles without an error, every hero and mural included', async () => {
  // A stand-in 2D canvas: the build paints its atlas, which node has no canvas for.
  const ctx = new Proxy({}, {
    get: (_, key) => key === 'measureText' ? () => ({ width: 10 })
      : String(key).startsWith('create') ? () => ({ addColorStop() {} })
      : () => {},
    set: () => true,
  });
  const had = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    const T = await import('three');
    const { haightStreetSteps } = await import('./index.js');
    const tiles = [];
    for (const tx of [-11, -10, -9]) for (const tz of [4, 5]) {
      const file = new URL(`t${tx}_${tz}.collider.json`, new URL('../../public/tiles/sf/', import.meta.url));
      if (fs.existsSync(file)) tiles.push(JSON.parse(fs.readFileSync(file)));
    }
    const build = (world) => {
      const steps = haightStreetSteps(new T.Scene(), world, { quality: 'high', roads: read('roads.json') });
      let r = steps.next();
      while (!r.done) r = steps.next();
      return r;
    };
    const r = build({ tiles }), info = r.value.info();
    for (const id of [...HERO_SHOPS.map((s) => s.id), ...MURALS.map((m) => m.id)]) assert.ok(info.built.includes(id), `${id} not built`);
    assert.ok(info.dressed >= 50, `dressed ${info.dressed}`);
    assert.ok(info.triangles < 30000, `triangles ${info.triangles}`); // issue 735: under 30,000 extra triangles
    assert.ok(info.meshes <= 8, `meshes ${info.meshes}`);
    r.value.dispose();
    // the same street from the city as the game has it, and the whole build leaves the houses elsewhere packed
    const city = packedCity();
    const again = build({ tiles: city });
    assert.deepEqual([again.value.info().built, again.value.info().dressed], [info.built, info.dressed]);
    assert.ok(allMade(city) < 800, `${allMade(city)} houses made`);
    again.value.dispose();
  } finally {
    globalThis.document = had;
  }
});
