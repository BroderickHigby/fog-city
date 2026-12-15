import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cutColliderPack, mergeTiles, inStartArea, START_AREA, adopt, splitTables, mergeTables } from './start-area.mjs';
import { STREET_TABLES, encodeTables } from './street-tables.mjs';
import { propIndex } from '../../src/sim/props.ts';
import { encodeStreetPack } from './street-pack.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { loadWorld } from '../world.mjs';
import { groundHeight, groundWater, circleBlocked } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { createParked } from '../parked.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const pack = readFileSync(new URL('world.colliders.bin', dir));
const fakeFetch = async url => {
  const bytes = readFileSync(new URL(String(url).split('tiles/sf/').at(-1), dir));
  return { ok: true, status: 200, json: async () => JSON.parse(bytes), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
};
const buffer = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
const allTables = Object.fromEntries(STREET_TABLES.map(f => [f, JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]));
const tableParts = splitTables(allTables);
const tableBytes = value => buffer(encodeTables(JSON.stringify(value)));

// A canonical walk over everything the world holds: Maps, typed arrays and
// non-enumerable grades included. Same hash = same values, bit for bit.
function digest(value) {
  const hash = createHash('sha256'), seen = new Map();
  const walk = v => {
    if (v === null || typeof v !== 'object') {
      if (typeof v === 'function') return hash.update('f');
      if (typeof v === 'number') { const b = Buffer.alloc(8); b.writeDoubleLE(v); return hash.update(b); }
      return hash.update(typeof v + ':' + String(v) + ';');
    }
    if (seen.has(v)) return hash.update('@' + seen.get(v));
    seen.set(v, seen.size);
    if (ArrayBuffer.isView(v)) return hash.update(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
    if (v instanceof Map) { hash.update('M' + v.size); for (const [k, x] of v) { walk(k); walk(x); } return; }
    if (v instanceof Set) { hash.update('S' + v.size); for (const x of v) walk(x); return; }
    if (Array.isArray(v)) { hash.update('A' + v.length); for (const x of v) walk(x); return; }
    const keys = Reflect.ownKeys(v).filter(k => k !== 'startArea').map(String).sort();
    hash.update('O' + keys.join(','));
    for (const k of keys) walk(v[k]);
  };
  walk(value);
  return hash.digest('hex');
}

test('the start and rest packs hold every tile of the citywide pack, record for record', () => {
  const [start, rest] = cutColliderPack(pack, inStartArea);
  const whole = decodeColliderPack(pack);
  const a = decodeColliderPack(start), b = decodeColliderPack(rest);
  assert.equal(a.tiles.length, whole.tiles.length);
  assert.ok(b.tiles.length > 400 && b.tiles.every(t => !inStartArea(t.ix, t.iz)));
  assert.ok(a.tiles.every(t => inStartArea(t.ix, t.iz) || !t.buildings.length));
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

test('the start world answers like the full world inside the start area, and becomes the full world', { timeout: 600_000 }, async () => {
  const today = await loadWorld(fakeFetch);
  const [start, rest] = cutColliderPack(pack, inStartArea);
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
  for (let x = x0; x <= x1; x += 37) for (let z = z0; z <= z1; z += 37) {
    if (circleBlocked(world, x, z, 1.5) !== circleBlocked(today.world, x, z, 1.5)) bad.push(['building', x, z]);
    if (x % 111 === 0) {
      const a = propsNear(world, x, z, 30).map(p => p.id).join(), b = propsNear(today.world, x, z, 30).map(p => p.id).join();
      if (a !== b) bad.push(['props', x, z]);
    }
  }
  assert.deepEqual(bad.slice(0, 20), []);

  // Parked cars on far avenues were checked against start-area buildings only.
  const parked = createParked(world, staged.roads, staged.route, staged.parking);
  const todayParked = createParked(today.world, today.roads, today.route, today.parking).cars.map(v => v.id);

  // (a) After the upgrade: today's world, bit for bit, in the same objects.
  assert.equal(await staged.full(), world);
  const keep = new Set(createParked(world, staged.roads, staged.route, staged.parking).cars.map(v => v.id));
  parked.retire(id => keep.has(id));
  assert.deepEqual(parked.cars.map(v => v.id), todayParked);
  assert.equal(restAsked, 1);
  assert.equal(world.startArea, undefined);
  assert.equal(world.cells, cells);
  assert.equal(world.tiles, tiles);
  assert.equal(digest(world), digest(today.world));
  // The tables: the same objects as before, now citywide; props and junction rules as today.
  assert.equal(tablesAsked, 1);
  for (const f of STREET_TABLES) {
    assert.equal(await staged.streetJson(f), heldTables[f], f);
    assert.equal(digest(heldTables[f]), digest(await today.streetJson(f)), f);
  }
  assert.equal(propIndex(world), heldIndex);
  assert.equal(digest(heldIndex), digest(propIndex(today.world)));
  assert.equal(digest(staged.lawns), digest(today.lawns));
  assert.equal(digest(staged.intersections.forRoute(staged.route)), digest(today.intersections.forRoute(today.route)));
  assert.equal(digest(staged.gates), digest(today.gates));
  assert.equal(digest(staged.replacedPortBuildings), digest(today.replacedPortBuildings));
  for (const key of ['courseGrade', 'courseGrades', 'hydeCrest', 'californiaCrest', 'harborGrade'])
    assert.equal(digest(world[key]), digest(today.world[key]), key);
});

test('a failed rest pack falls back to the citywide file', { timeout: 600_000 }, async () => {
  const [start] = cutColliderPack(pack, inStartArea);
  const staged = await loadWorld(fakeFetch, Promise.resolve(buffer(encodeStreetPack(start))), Promise.resolve(tableBytes(tableParts.start)),
    { rest: async () => { throw Error('offline'); }, restTables: async () => null });
  await staged.full();
  assert.equal(staged.world.tiles.length, decodeColliderPack(pack).tiles.length);
  assert.equal(digest(await staged.streetJson('street-signs.json')), digest(await (await loadWorld(fakeFetch)).streetJson('street-signs.json')));
});

test('a start away from the Ferry Building gets the full world before it begins', { timeout: 600_000 }, async () => {
  const [start, rest] = cutColliderPack(pack, inStartArea);
  const staged = await loadWorld(fakeFetch, Promise.resolve(buffer(encodeStreetPack(start))), Promise.resolve(tableBytes(tableParts.start)),
    { now: true, rest: async () => buffer(encodeStreetPack(rest)), restTables: async () => tableBytes(tableParts.rest) });
  const today = await loadWorld(fakeFetch);
  for (const f of ['street-markings.json', 'street-trees.json', 'street-grass.json'])
    assert.equal(digest(await staged.streetJson(f)), digest(await today.streetJson(f)), f);
  assert.equal(staged.world.startArea, undefined);
  assert.equal(staged.world.tiles.length, decodeColliderPack(pack).tiles.length);
  assert.equal(await staged.full(), staged.world);
});
