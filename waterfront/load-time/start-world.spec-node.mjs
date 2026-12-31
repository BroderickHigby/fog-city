// The way a start gets its map (start-world.mjs): which starts have the near streets first, that a start's own streets reach the map, and when the rest of
// the city takes its turn.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cutColliderPack, inStartPack, ownTables, splitTables } from './start-area.mjs';
import { encodeStreetPack } from './street-pack.mjs';
import { LOOK_MS, patience } from './stands-still.mjs';
import { packTables, STREET_TABLES } from './street-tables.mjs';
import { streetsOfStarts } from './start-streets.mjs';
import { buildCourse } from '../race/courses.mjs';
import { openingDef } from '../race/opening-race.mjs';

globalThis.__fcStart = 'market'; // (the start of this visit, as the page's first script names it)
const { createRestTurn, nearFirst, openWorld } = await import('./start-world.mjs');
const { OPENING_STARTS } = await import('../sticky/opening-starts.mjs');
const params = (text = '') => new URLSearchParams(text), text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('a start outside the north shore has its near streets first when its own streets come with the page', () => {
  assert.ok(OPENING_STARTS.market.ownStreets);
  assert.equal(nearFirst({ rest: () => {}, near: Promise.resolve() }, params()), true);
  assert.equal(nearFirst({ rest: () => {} }, params()), false, 'without them it waits for the whole city');
  assert.equal(nearFirst({ rest: () => {}, near: Promise.resolve() }, params('startArea=0')), false);
  globalThis.matchMedia = () => ({ matches: true });
  assert.equal(nearFirst({ rest: () => {}, near: Promise.resolve() }, params()), false, 'a phone waits for the whole city');
  delete globalThis.matchMedia;
});

let asked = 0; // (how often the rest of the city was, which gets no answer here)
/** The map of a start with streets of its own, from the packs that the page gives it: nothing else is asked for. */
async function mapOf(own) {
  const dir = new URL('../../public/tiles/sf/', import.meta.url), read = (file) => readFileSync(new URL(file, dir)), buffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  const tables = Object.fromEntries(STREET_TABLES.map((file) => [file, JSON.parse(read(file))])), pack = read('world.colliders.bin');
  const street = (bytes) => Promise.resolve(buffer(encodeStreetPack(bytes))), records = (value) => Promise.resolve(buffer(packTables(value))), silent = () => { asked++; return new Promise(() => {}); };
  const { fetch } = globalThis; globalThis.fetch = (url) => assert.fail('a file of its own: ' + url);
  return openWorld({ params: params(), openingPack: street(cutColliderPack(pack, inStartPack)[0]), extras: { tables: records(splitTables(tables).start), rest: silent, restTables: silent,
    near: street(cutColliderPack(pack, (ix, iz) => !own(ix, iz))[1]), nearTables: records(ownTables(tables, own)) } }).finally(() => { globalThis.fetch = fetch; });
}

const own = (ix, iz) => ix >= -9 && ix <= -7 && iz >= 6 && iz <= 8, map = await mapOf(own);
test('the page gives the map the start\'s own streets and their records', async () => {
  const inside = (x, z) => own(Math.floor(x / 500), Math.floor(z / 500));
  assert.ok(map.world.startArea.own && map.world.startArea.has(-8, 7) && !map.world.startArea.has(-8, 9));
  assert.equal(asked, 0, 'the rest is not asked for yet');
  assert.ok(map.world.tiles.find((tile) => tile.ix === -8 && tile.iz === 7).buildings.length > 50, 'the houses');
  assert.ok((await map.streetJson('street-trees.json')).trees.filter((tree) => inside(tree[1], tree[2])).length > 50, 'the trees of its streets');
  // (what the page's first script hands over, and what the game then does with such a start: only what the photo waits for is built behind it)
  assert.match(text('../build.mjs'), /window\.__fcOpeningExtras = \(\) => \(\{\s+tables,\s+grades,\s+near,\s+nearTables,/);
  assert.match(text('../build.mjs'), /const \[near, nearTables\] = matchMedia\('\(pointer: coarse\)'\)\.matches \? \[\] : \(\$\{JSON\.stringify\(ownStreets\)\}\[window\.__fcStart\] \?\? \[\]\)\.map/);
  assert.match(text('../main.js'), /nearM: world\.startArea\?\.own \? HERE_M : NEAR_M,/);
});

test('the rest of the city that gets no answer in a drive is asked for once more: a race picked out there waits for it', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let shown = false, again = 0;
  globalThis.document = { hidden: false, body: { classList: { contains: (name) => name === 'city-shown' && shown } } };
  globalThis.dispatchEvent = ({ type }) => { again += type === 'fc-again'; };
  t.after(() => { delete globalThis.document; delete globalThis.dispatchEvent; });
  map.full();
  await new Promise(setImmediate);
  assert.equal(asked, 1);
  for (let i = 0; i < 100; i++) t.mock.timers.tick(LOOK_MS);
  assert.equal(again, 0, 'behind the photo the loading bar does it (bar.js)');
  shown = true;
  for (let i = 0; i <= patience(); i++) t.mock.timers.tick(LOOK_MS);
  assert.equal(again, 1);
});

/** What the game knows while the houses round the car are still being built. */
const START = { by: 40_000, now: 10_000, picked: false, photo: false, built: false, ahead: false };
test('the rest of the city begins when the near streets are built, and at once when somebody needs it', () => {
  // (5 x 5 tiles of 500 m are there: x and z from -1000 to 1500 m)
  const has = (ix, iz) => Math.abs(ix) <= 2 && Math.abs(iz) <= 2;
  /** Does it begin with the camera at (x, z), at a start in the middle? */
  const begins = (more = {}, [x, z] = [250, 250]) => {
    const { by, ...facts } = { ...START, ...more }, at = { x: 250, z: 250 }, turn = createRestTurn({ by, at, has });
    Object.assign(at, { x, z }); // (the camera's own place, which moves on)
    return turn(facts);
  };
  assert.equal(begins({ built: true }), true);
  assert.equal(begins(), false, 'the houses round the car come first');
  assert.equal(begins({ built: true, photo: true }), false, 'and what the photo waits for');
  assert.equal(begins({ built: true, ahead: true }), false, 'and the way of the first half minute');
  // A drive that is faster than the building of the streets: 500 m before the last ones the others are asked for, whatever else is to do.
  for (const place of [[1010, 250], [250, 1010], [-510, 250], [250, -510], [1010, 1010]]) assert.equal(begins({}, place), true, place.join());
  for (const place of [[990, 990], [-490, -490]]) assert.equal(begins({}, place), false, place.join());
  assert.equal(begins({ ahead: true }, [1010, 250]), true);
  assert.equal(begins({ photo: true }, [1010, 250]), false, 'nobody drives behind the photo');
  // A race picked in a part of the city that is not there yet waits for nothing else (race/index.js courseReady).
  assert.equal(begins({ picked: true }), true);
  assert.equal(begins({ now: 40_001, photo: true }), true, 'in any case then');
  const main = text('../main.js');
  assert.match(main, /courseReady: c => \{ const there = !world\.startArea \|\| routeInStart\([^;]+; restPicked \|\|= !there; return there; \}/);
  assert.match(main, /restTurn = createRestTurn\(\{ by: performance\.now\(\) \+ NEAR_ALONE_MS, at: camera\.position, has: world\.startArea\?\.has \}\);/);
  assert.match(main, /if \(restTurn\?\.\(\{ now: performance\.now\(\), picked: restPicked, photo: curtain\.closed, built: worldReady\.waitingFor !== 'city', ahead: airPhase\.ahead \}\)\) \{\s+restTurn = null;\s+if \(world\.startArea\) upgradeWorld\(\);/);
});

test('no start stands so near to its last streets that the rest of the city begins before its turn', () => {
  const streets = streetsOfStarts(map.roads), near = [];
  for (const [id, { ownStreets }] of Object.entries(OPENING_STARTS)) {
    const { route, start } = buildCourse(map.roads, openingDef(id)), its = streets.get(id), has = (ix, iz) => inStartPack(ix, iz) || Boolean(its?.(ix, iz));
    assert.equal(Boolean(its), Boolean(ownStreets));
    const { by, ...facts } = START, at = { ...route.at(start) }, turn = createRestTurn({ by, at, has });
    assert.equal(turn(facts), false, id + ' at the grid');
    Object.assign(at, route.at(start + 200));
    assert.equal(turn(facts), false, id + ' after 200 m');
    Object.assign(at, route.at(start + 400));
    if (turn(facts)) near.push(id);
  }
  // (California Street and Chinatown: the start pack ends 250 and 300 m south of them)
  assert.ok(near.length && near.length <= 3, near.join());
});
