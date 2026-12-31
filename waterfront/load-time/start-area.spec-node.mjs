import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cutColliderPack, mergeTiles, inStartArea, inStartPack, START_AREA, START_EXTRA_TILES, adopt, adoptSteps, ownTables, routeInStart, splitTables, mergeTablesSteps } from './start-area.mjs';
import { runSteps } from '../air-perf/steps.mjs';
import { BESIDE_M, streetsOfStarts } from './start-streets.mjs';
import { buildCourse } from '../race/courses.mjs';
import { openingDef } from '../race/opening-race.mjs';
import { OPENING_STARTS } from '../sticky/opening-starts.mjs';
import { STREET_TABLES, packTables } from './street-tables.mjs';
import { propIndex } from '../../src/sim/props.ts';
import { encodeStreetPack } from './street-pack.mjs';
import { factsForPack, houseFacts, withFacts } from './house-facts.mjs';
import { decodeColliderPack, housesCount, housesMade } from '../../src/sim/pack.ts';
import { loadWorld, prepareWorld } from '../world.mjs';
import { digest } from './digest.mjs';
import { groundHeight, groundWater, circleBlocked } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { createParked } from '../parked.mjs';
import { buildingRecords } from '../city/building-records.mjs';
import { CENTRAL_BULKHEADS, PIER_ONE, PIER_SEVEN, PIERS } from '../south-waterfront/sites.mjs';
import { steinerParkedCars } from '../alamo-square/steiner-parked.mjs';
import { pier17FootWorld } from '../embarcadero/pier-seventeen-site.mjs';
import { walkingWorld } from '../walking-world.mjs';
import { Scene } from 'three';
import { createMissionBay } from '../mission-bay/view.js';
const mergeTables = (...tables) => runSteps(mergeTablesSteps(...tables));

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const pack = readFileSync(new URL('world.colliders.bin', dir));
const fakeFetch = async url => {
  const bytes = readFileSync(new URL(String(url).split('tiles/sf/').at(-1), dir));
  return { ok: true, status: 200, json: async () => JSON.parse(bytes), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
};
const buffer = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
const allTables = Object.fromEntries(STREET_TABLES.map(f => [f, JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]));
const tableParts = splitTables(allTables);
const tableBytes = value => buffer(packTables(value));
// A street pack as the build writes it: what the survey says of its houses stands behind it (house-facts.mjs).
const ownFile = async id => JSON.parse(readFileSync(new URL(id + '.collider.json', dir), 'utf8'));
const builtPack = async part => withFacts(encodeStreetPack(part), await factsForPack(part, ownFile));

test('the start and rest packs hold every tile of the citywide pack, record for record', () => {
  const [start, rest] = cutColliderPack(pack, inStartPack);
  const whole = decodeColliderPack(pack);
  const a = decodeColliderPack(start), b = decodeColliderPack(rest);
  assert.equal(a.tiles.length, whole.tiles.length);
  assert.ok(b.tiles.length > 400 && b.tiles.every(t => !inStartPack(t.ix, t.iz)));
  assert.ok(a.tiles.every(t => inStartPack(t.ix, t.iz) || !t.buildings.length));
  // The extra tiles are real tiles outside the area, and the start pack has their buildings.
  for (const id of START_EXTRA_TILES) {
    const tile = a.tiles.find(t => t.tileId === id);
    assert.ok(tile && !inStartArea(tile.ix, tile.iz) && tile.buildings.length, id);
  }
  assert.deepEqual(a.tiles.map(t => t.ground), whole.tiles.map(t => t.ground));
  const merged = mergeTiles(a.tiles, b.tiles);
  assert.deepEqual(merged, whole.tiles);
  assert.deepEqual(merged.map(t => Object.keys(t).join()), whole.tiles.map(t => Object.keys(t).join()));
  // The reversible street-pack filter accepts both parts.
  assert.equal(encodeStreetPack(start)[3], 0x50);
  assert.equal(encodeStreetPack(rest)[3], 0x50);
});

test('the start and rest street tables hold every record in its place', () => {
  const back = mergeTables(JSON.parse(JSON.stringify(tableParts.start)), JSON.parse(JSON.stringify(tableParts.rest)));
  assert.deepEqual(back, allTables);
  assert.ok(tableParts.start['street-trees.json'].trees.length < allTables['street-trees.json'].trees.length / 2);
});

test('the records of a start\'s own streets stand beside the start records in the order of the city, and the whole city takes them over as they are', () => {
  const own = (ix, iz) => ix >= -9 && ix <= -7 && iz >= 6 && iz <= 8, part = JSON.parse(JSON.stringify(ownTables(allTables, own))), rest = JSON.parse(JSON.stringify(tableParts.rest));
  const start = JSON.parse(JSON.stringify(tableParts.start)), near = mergeTables(start, part), all = mergeTables(start, rest, part);
  assert.deepEqual(all, allTables);
  for (const [file, list, at] of [['street-trees.json', 'trees', t => [t[1], t[2]]], ['hydrants.json', 'hydrants', h => [h.x, h.z]], ['storefronts.json', 'storefronts', s => [s.x, s.z]]]) {
    const inside = item => { const [x, z] = at(item); return own(Math.floor(x / 500), Math.floor(z / 500)); };
    assert.deepEqual(near[file][list].filter(inside), allTables[file][list].filter(inside), list);
    assert.ok(near[file][list].some(inside) && near[file][list].length < allTables[file][list].length / 2, list);
    // (the same order as in the city, and the same objects in it afterwards: what the game has marked on one of them stays)
    const places = new Map(all[file][list].map((item, i) => [item, i]));
    assert.ok(near[file][list].every((item, i, items) => places.has(item) && (!i || places.get(items[i - 1]) < places.get(item))), list);
  }
});

test('adopt keeps container identity', () => {
  const m = new Map([[1, 'a']]), list = [1], walls = { cells: new Map() };
  const target = { m, list, walls, keep: 1 };
  const source = { m: new Map([[2, 'b']]), list: [3, 4], walls: { cells: new Map([[5, 6]]) } };
  Object.defineProperty(source, 'grade', { value: 7, enumerable: false });
  adopt(target, source);
  assert.equal(target.m, m); assert.deepEqual([...m], [[2, 'b']]);
  assert.equal(target.list, list); assert.deepEqual(list, [3, 4]);
  assert.equal(target.walls, walls); assert.deepEqual([...walls.cells], [[5, 6]]);
  assert.equal(target.grade, 7); assert.equal(target.keep, 1);
});

test('adopt in steps: at every pause each cell has its own boxes, and no cell is missing', () => {
  const world = (tag, keys) => ({ cells: new Map(keys.map(k => [k, [tag + k]])), cellBoxes: new Map(keys.map(k => [k, [tag + k]])), tiles: [tag], walls: { count: tag } });
  const keys = (from, to) => Array.from({ length: to - from }, (_, i) => 'c' + (from + i));
  const running = world('old', keys(0, 4000)), whole = world('new', keys(500, 9000)), { cells, cellBoxes, tiles } = running;
  const steps = adoptSteps(running, whole);
  let pauses = 0;
  while (!steps.next().done) {
    pauses++;
    assert.deepEqual([running.tiles, running.walls.count], [['old'], 'old'], 'the rest follows when the cells are in');
    for (const [k, list] of cells) assert.equal(cellBoxes.get(k)[0], list[0], k);
    for (const k of keys(500, 4000)) assert.ok(cells.has(k), k);
  }
  assert.ok(pauses >= 5, `${pauses} pauses`);
  assert.deepEqual(running, whole);
  assert.deepEqual([...cells.keys()], [...whole.cells.keys()], 'the order of the source');
  assert.deepEqual([running.cells === cells, running.cellBoxes === cellBoxes, running.tiles === tiles], [true, true, true]);
});

test('the start world answers like the full world inside the start area, and becomes the full world', { timeout: 600_000 }, async () => {
  const today = await loadWorld(fakeFetch);
  const [start, rest] = cutColliderPack(pack, inStartPack);
  let restAsked = 0;
  let tablesAsked = 0;
  const staged = await loadWorld(fakeFetch, Promise.resolve(buffer(encodeStreetPack(start))), Promise.resolve(tableBytes(tableParts.start)),
    { rest: async () => (restAsked++, buffer(encodeStreetPack(rest))), restTables: async () => (tablesAsked++, tableBytes(tableParts.rest)) });
  assert.equal(restAsked, 0);
  assert.equal(tablesAsked, 0);
  const heldTables = {};
  for (const f of STREET_TABLES) heldTables[f] = await staged.streetJson(f);
  const heldIndex = propIndex(world0());
  function world0() { return staged.world; }
  assert.ok(staged.world.startArea);
  const { world } = staged, cells = world.cells, tiles = world.tiles;
  const walk = walkingWorld(world, [pier17FootWorld]); // (the world people walk in: a copy, made at the start and again when the city is in)
  assert.notEqual(walk, world);

  // (b) Ground and water match today everywhere; buildings and props inside the
  // start area (60 m from its edge: a building on the edge belongs to one tile).
  const T = 500, m = 60, bad = [];
  for (const tile of today.world.tiles) {
    const g = tile.ground;
    for (let x = g.x0 + 3; x < g.x0 + 500; x += 61) for (let z = g.z0 + 7; z < g.z0 + 500; z += 61) {
      if (groundHeight(world, x, z) !== groundHeight(today.world, x, z)) bad.push(['ground', x, z]);
      if (groundWater(world, x, z) !== groundWater(today.world, x, z)) bad.push(['water', x, z]);
    }
  }
  const x0 = START_AREA.ix0 * T + m, x1 = (START_AREA.ix1 + 1) * T - m;
  const z0 = START_AREA.iz0 * T + m, z1 = (START_AREA.iz1 + 1) * T - m;
  let column = 0, propChecks = 0;
  for (let x = x0; x <= x1; x += 37, column++) for (let z = z0; z <= z1; z += 37) {
    if (circleBlocked(world, x, z, 1.5) !== circleBlocked(today.world, x, z, 1.5)) bad.push(['building', x, z]);
    if (column % 3 === 0) { // (every third column: the props near it)
      propChecks++;
      const a = propsNear(world, x, z, 30).map(p => p.id).join(), b = propsNear(today.world, x, z, 30).map(p => p.id).join();
      if (a !== b) bad.push(['props', x, z]);
    }
  }
  assert.ok(propChecks > 0);
  assert.deepEqual(bad.slice(0, 20), []);

  // (c) What the start reads once, from tiles or by id, and never reads again (START_EXTRA_TILES).
  // The surveyed buildings the city hides under its models:
  assert.deepEqual(staged.replacedPortBuildings.map(b => b.id), today.replacedPortBuildings.map(b => b.id));
  // The surveyed records the models are built from (museumSource, hydePierSources, ...):
  const sources = w => w.tiles.flatMap(t => Object.keys(t).filter(k => !['tileId', 'ix', 'iz', 'buildings', 'ground'].includes(k))
    .map(k => [t.tileId, k, digest(t[k])]));
  assert.deepEqual(sources(world), sources(today.world));
  // Every building id that a source file names and the start reads by id (Museum Parc's podium, the piers):
  const named = ['soma-square-third-podium', PIER_SEVEN.id, PIER_ONE.building, ...CENTRAL_BULKHEADS, ...PIERS.map(p => p.building)];
  const find = (w, id) => w.tiles.flatMap(t => t.buildings.filter(b => b.id === id).map(b => [t.tileId, digest(b)]));
  for (const id of named) {
    assert.ok(find(today.world, id).length, id + ' is a building of the city');
    assert.deepEqual(find(world, id), find(today.world, id), id);
  }
  // The parked cars at Alamo Square are placed at the start, against far buildings: no slot there is blocked by one.
  assert.deepEqual(steinerParkedCars(world).map(v => v.id), steinerParkedCars(today.world).map(v => v.id));
  // A lookup that misses before the upgrade (a far building) hits after it: the tile list is the same array.
  const far = today.world.tiles.find(t => !inStartPack(t.ix, t.iz) && t.buildings.length).buildings[0].id;
  assert.equal(buildingRecords(tiles, [far]).length, 0);

  // Parked cars on far avenues were checked against start-area buildings only.
  const parked = createParked(world, staged.roads, staged.route, staged.parking);
  const todayParked = createParked(today.world, today.roads, today.route, today.parking).cars.map(v => v.id);

  // (a) After the upgrade: today's world, bit for bit, in the same objects.
  assert.equal(await staged.full(), world);
  const keep = new Set(createParked(world, staged.roads, staged.route, staged.parking).cars.map(v => v.id));
  parked.retire(id => keep.has(id));
  assert.deepEqual(parked.cars.map(v => v.id), todayParked);
  // (and each kept car is the car of the full plan: a blocked place before it did not change its model)
  const fullParked = new Map(createParked(world, staged.roads, staged.route, staged.parking).cars.map(v => [v.id, v.model.id]));
  assert.deepEqual(parked.cars.filter(v => fullParked.get(v.id) !== v.model.id).map(v => v.id), []);
  assert.equal(restAsked, 1);
  assert.equal(world.startArea, undefined);
  assert.equal(world.cells, cells);
  assert.equal(world.tiles, tiles);
  assert.deepEqual(buildingRecords(tiles, [far]).map(b => b.id), buildingRecords(today.world.tiles, [far]).map(b => b.id));
  assert.ok(buildingRecords(tiles, [far]).length);
  assert.equal(digest(world), digest(today.world));
  // The tables: the same objects as before, now citywide; props and junction rules as today.
  assert.equal(tablesAsked, 1);
  for (const f of STREET_TABLES) {
    assert.equal(await staged.streetJson(f), heldTables[f], f);
    assert.equal(digest(heldTables[f]), digest(await today.streetJson(f)), f);
  }
  assert.equal(propIndex(world), heldIndex);
  walkingWorld(world, [pier17FootWorld], walk);
  for (const held of [world, walk]) assert.equal(held.props.names, heldIndex.rows.names, 'the names of the 118,000 props are there once');
  assert.equal(world.props.names.length, today.world.props.names.length);
  assert.equal(digest(heldIndex), digest(propIndex(today.world)));
  assert.equal(digest(staged.lawns), digest(today.lawns));
  assert.equal(digest(staged.intersections.forRoute(staged.route)), digest(today.intersections.forRoute(today.route)));
  assert.equal(digest(staged.gates), digest(today.gates));
  assert.equal(digest(staged.replacedPortBuildings), digest(today.replacedPortBuildings));
  for (const key of ['courseGrade', 'courseGrades', 'hydeCrest', 'californiaCrest', 'harborGrade'])
    assert.equal(digest(world[key]), digest(today.world[key]), key);
});

test('a start outside the start area: the streets of its race are there from the first picture on, and the whole city comes after it', { timeout: 600_000 }, async () => {
  const today = await loadWorld(fakeFetch), [start, rest] = cutColliderPack(pack, inStartPack), streets = streetsOfStarts(today.roads);
  assert.deepEqual([...streets.keys()], Object.keys(OPENING_STARTS).filter(id => OPENING_STARTS[id].ownStreets));
  const own = streets.get('market'), asked = [];
  const staged = await loadWorld(url => { asked.push(String(url).split('/').at(-1)); return fakeFetch(url); }, Promise.resolve(buffer(await builtPack(start))), Promise.resolve(tableBytes(tableParts.start)), {
    near: Promise.resolve(buffer(await builtPack(cutColliderPack(pack, (ix, iz) => !own(ix, iz))[1]))), nearTables: Promise.resolve(tableBytes(ownTables(allTables, own))),
    rest: async () => { asked.push('rest'); return buffer(await builtPack(rest)); }, restTables: async () => { asked.push('rest tables'); return tableBytes(tableParts.rest); },
  });
  assert.deepEqual(asked.filter(file => /rest|collider|markings|furniture|trees|signs/.test(file)), []);
  const { world } = staged, { has } = world.startArea, { route, start: from, finish } = buildCourse(today.roads, openingDef('market')), bad = [];
  assert.ok(routeInStart(route, from, finish, has) && !routeInStart(route, from, finish));
  assert.ok(has(-12, 10) === own(-12, 10) && !has(-25, 12));
  assert.equal(world.startArea.own, true, 'main.js then builds only what the photo waits for (start-queue.js nearM)');
  // Along the race and to both sides of it: the walls, the ground and the things of the street as in the whole city.
  for (let s = from; s <= finish; s += 40) for (let side = -BESIDE_M + 60; side <= BESIDE_M - 60; side += 40) {
    const p = route.at(s), q = route.at(s + 1), l = Math.hypot(q.x - p.x, q.z - p.z) || 1, x = p.x - (q.z - p.z) / l * side, z = p.z + (q.x - p.x) / l * side;
    if (circleBlocked(world, x, z, 1.5) !== circleBlocked(today.world, x, z, 1.5)) bad.push(['building', x, z]);
    if (groundHeight(world, x, z) !== groundHeight(today.world, x, z)) bad.push(['ground', x, z]);
    if (side % 80 === 0 && propsNear(world, x, z, 30).map(p => p.id).join() !== propsNear(today.world, x, z, 30).map(p => p.id).join()) bad.push(['props', x, z]);
  }
  assert.deepEqual(bad.slice(0, 10), []);
  const near = today.world.tiles.find(t => own(t.ix, t.iz) && t.buildings.length > 100).tileId;
  assert.ok(housesCount(staged.packTile(near)) > 100, 'the drawn city gets the houses there from the pack, too');
  await staged.full();
  assert.equal(world.startArea, undefined);
  assert.equal(digest(world), digest(today.world));
  for (const f of STREET_TABLES) assert.equal(digest(await staged.streetJson(f)), digest(await today.streetJson(f)), f);
});

test('a start whose own streets do not come has the whole city before it begins, and one whose street records do not come reads them from their own files', { timeout: 600_000 }, async () => {
  const today = await loadWorld(fakeFetch), [start, rest] = cutColliderPack(pack, inStartPack), own = streetsOfStarts(today.roads).get('market');
  const packs = await Promise.all([start, cutColliderPack(pack, (ix, iz) => !own(ix, iz))[1], rest].map(builtPack)), asked = [];
  const load = (near, nearTables) => loadWorld(url => { asked.push(String(url).split('/').at(-1)); return fakeFetch(url); }, Promise.resolve(buffer(packs[0])), Promise.resolve(tableBytes(tableParts.start)),
    { near, nearTables, rest: async () => { asked.push('rest'); return buffer(packs[2]); }, restTables: async () => { asked.push('rest tables'); return tableBytes(tableParts.rest); } });
  const records = Promise.resolve(tableBytes(ownTables(allTables, own))), failed = () => { const no = Promise.reject(Error('offline')); no.catch(() => {}); return no; };
  const whole = await load(failed(), records);
  assert.deepEqual(asked.filter(file => /rest|collider/.test(file)), ['world.colliders.bin', 'rest tables']);
  assert.equal(whole.world.startArea, undefined, 'no street of the race may be missing');
  assert.equal(digest(whole.world), digest(today.world));
  asked.length = 0;
  const staged = await load(Promise.resolve(buffer(packs[1])), failed());
  assert.deepEqual(asked.filter(file => /rest|collider/.test(file)), []);
  assert.ok(asked.includes('street-signs.json') && staged.world.startArea.has(-12, 10));
  await staged.full();
  assert.equal(digest(staged.world), digest(today.world));
  for (const f of STREET_TABLES) assert.equal(digest(await staged.streetJson(f)), digest(await today.streetJson(f)), f);
});

test('the drawn city gets its tiles from the packs: the houses and heights of the tiles\' own files, and no file is asked for', { timeout: 600_000 }, async () => {
  const [start, rest] = await Promise.all(cutColliderPack(pack, inStartPack).map(builtPack)), asked = [];
  const staged = await loadWorld(url => { asked.push(String(url).split('/').at(-1)); return fakeFetch(url); }, Promise.resolve(buffer(start)), Promise.resolve(tableBytes(tableParts.start)),
    { rest: async () => buffer(rest), restTables: async () => tableBytes(tableParts.rest) });
  const { tiles } = staged.world, told = Object.keys(houseFacts(start)(0, 'x'));
  const same = async id => {
    const tile = staged.packTile(id), file = await ownFile(id);
    assert.deepEqual([tile.tileId, housesMade(tile), tile.buildings.length > 0], [id, 0, true]);
    assert.deepEqual({ ...tile.ground, heights: Array.from(tile.ground.heights), water: Array.from(tile.ground.water) }, file.ground, id);
    assert.deepEqual([...tile.buildings], file.buildings.map(({ id, footprint, baseY, topY, meta }) =>
      ({ id, footprint, baseY, topY, meta: Object.fromEntries(told.map(key => [key, key === 'parcel' && meta.parcel !== '1300001' ? undefined : meta[key]])) })), id);
    // The driven city keeps its own houses and heights, and says nothing of the survey.
    const driven = tiles.find(t => t.tileId === id);
    assert.ok(driven.buildings[0] !== tile.buildings[0] && !('meta' in driven.buildings[0]) && staged.packTile(id) !== tile, id);
    return driven.ground.heights.some((h, i) => h !== file.ground.heights[i]);
  };
  // At the start: the tiles whose houses are in. The others come from their own files.
  const near = ['t0_0', 't-1_-1', 't-4_-3', START_EXTRA_TILES[0]], far = ['t-20_10', 't-6_8', 't-3_12'];
  const graded = []; for (const id of near) graded.push(await same(id));
  assert.ok(graded.includes(true), 'one of them has streets that were made level for the car: the drawn city does that by itself');
  assert.deepEqual([...far, 't99_99'].map(staged.packTile), [null, null, null, null]);
  await staged.full();
  for (const id of [...near, ...far]) await same(id);
  assert.equal(staged.packTile('t99_99'), null);
  assert.deepEqual(asked.filter(file => file.includes('collider')), []);
});

test('a failed rest pack falls back to the citywide file', { timeout: 600_000 }, async () => {
  const [start] = cutColliderPack(pack, inStartPack);
  const staged = await loadWorld(fakeFetch, Promise.resolve(buffer(await builtPack(start))), Promise.resolve(tableBytes(tableParts.start)),
    { rest: async () => { throw Error('offline'); }, restTables: async () => null });
  await staged.full();
  // (that file says nothing of the survey: the drawn city goes on with the tiles of the start pack, and asks for the others' own files)
  assert.deepEqual([housesCount(staged.packTile('t0_0')) > 0, staged.packTile('t-20_10')], [true, null]);
  assert.equal(staged.world.tiles.length, decodeColliderPack(pack).tiles.length);
  assert.equal(digest(await staged.streetJson('street-signs.json')), digest(await (await loadWorld(fakeFetch)).streetJson('street-signs.json')));
});

test('a failed upgrade leaves the start world as it was, and the next try reads the files again', { timeout: 600_000 }, async () => {
  const [start, rest] = cutColliderPack(pack, inStartPack);
  let online = true, restAsked = 0, cityAsked = 0;
  const fetchAsset = async url => {
    if (String(url).endsWith('world.colliders.bin')) {
      cityAsked++;
      if (!online) return { ok: false, status: 503 };
    }
    return fakeFetch(url);
  };
  const staged = await loadWorld(fetchAsset, Promise.resolve(buffer(encodeStreetPack(start))), null,
    { rest: async () => { restAsked++; return online ? buffer(encodeStreetPack(rest)) : null; } });
  const before = digest(staged.world);
  online = false;
  await assert.rejects(staged.full());
  assert.deepEqual([restAsked, cityAsked], [1, 1]);
  assert.ok(staged.world.startArea);
  assert.equal(digest(staged.world), before);
  online = true;
  assert.equal(await staged.full(), staged.world);
  assert.deepEqual([restAsked, cityAsked], [2, 1]);
  assert.equal(staged.packTile('t0_0'), null, 'these packs were built without the facts of the houses');
  assert.equal(staged.world.startArea, undefined);
  assert.equal(staged.world.tiles.length, decodeColliderPack(pack).tiles.length);
});

test('a start away from the Ferry Building gets the full world before it begins', { timeout: 600_000 }, async () => {
  const [start, rest] = cutColliderPack(pack, inStartPack);
  const staged = await loadWorld(fakeFetch, Promise.resolve(buffer(encodeStreetPack(start))), Promise.resolve(tableBytes(tableParts.start)),
    { now: true, rest: async () => buffer(encodeStreetPack(rest)), restTables: async () => tableBytes(tableParts.rest) });
  const today = await loadWorld(fakeFetch);
  for (const f of ['street-markings.json', 'street-trees.json', 'street-grass.json'])
    assert.equal(digest(await staged.streetJson(f)), digest(await today.streetJson(f)), f);
  assert.equal(staged.world.startArea, undefined);
  assert.equal(staged.world.tiles.length, decodeColliderPack(pack).tiles.length);
  assert.equal(await staged.full(), staged.world);
});

test('the city is the same with packed houses and with plain ones: every tile, street, square of houses and shore line, after all repairs of the map', { timeout: 600_000 }, () => {
  const table = f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')), city = tiles => prepareWorld(tiles, table('roads.json'), table('boundary.json'));
  const plain = city(decodeColliderPack(pack).tiles), made = t => t.reduce((n, tile) => n + housesMade(tile), 0), all = plain.world.tiles.reduce((n, tile) => n + tile.buildings.length, 0);
  const packed = city(new Uint8Array(pack)); assert.ok(made(packed.world.tiles) < all / 10, 'the second one is packed'); assert.equal(made(plain.world.tiles), all, 'and the first one is not');
  assert.deepEqual(Object.keys(packed), Object.keys(plain));
  for (const part of Object.keys(plain)) if (part !== 'world') assert.equal(digest(packed[part]), digest(plain[part]), part);
  for (const part of Object.keys(plain.world)) if (part !== 'tiles') assert.equal(digest(packed.world[part]), digest(plain.world[part]), `world.${part}`);
  plain.world.tiles.forEach((tile, i) => assert.equal(digest(packed.world.tiles[i]), digest(tile), tile.tileId));
});

test('the houses of the city stay packed: a load makes only those that a repair of the map changes', { timeout: 600_000 }, async () => {
  const [start, rest] = cutColliderPack(pack, inStartPack);
  const staged = await loadWorld(fakeFetch, Promise.resolve(buffer(encodeStreetPack(start))), Promise.resolve(tableBytes(tableParts.start)),
    { rest: async () => buffer(encodeStreetPack(rest)), restTables: async () => tableBytes(tableParts.rest) });
  const { tiles, cells } = staged.world, made = () => tiles.reduce((n, t) => n + housesMade(t), 0);
  assert.ok(made() < 10_000, `${made()} of the start area`);
  await staged.full();
  assert.ok(tiles.reduce((n, t) => n + housesCount(t), 0) > 170_000);
  const loaded = made();
  assert.ok(loaded < 12_000, `${loaded} of the city`);
  // A look at the Sunset makes the houses there, and no others.
  const far = decodeColliderPack(pack).tiles.find(t => t.tileId === 't-20_10').buildings[0];
  assert.ok(circleBlocked(staged.world, ...far.footprint[0], 1));
  assert.ok(made() > loaded && made() < loaded + 60, `${made() - loaded} more`);
  assert.equal(staged.world.cells, cells);
  // The view of the blocks built since the survey finds its own houses by id (their tiles were made at the load).
  const before = made(), blocks = createMissionBay(new Scene(), { world: () => staged.world });
  assert.equal(blocks.update({ x: 450, z: 2960 }), true);
  assert.equal(made() - before, 0, `${made() - before} more for Mission Bay`);
});
