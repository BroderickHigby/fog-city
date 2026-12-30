#!/usr/bin/env node
// Bakes the opening race's part of the finished city for the small phone game, so its page reads
// no citywide file and runs none of the correction code: node scripts/assets/phone-route.mjs [--check]
//
// loadWorld (waterfront/world.mjs) builds the city as the game has it: every correction, replaced
// building and smoothed street is in. This keeps the tiles along the race and writes them to
// waterfront/phone-race/data/, which waterfront/phone-race/data/read.mjs reads:
//   world.colliders.bin  ground, water and buildings, format FCWC v1 (schemas/world-colliders.md)
//   boundary.json        the finished shore and world edge, for buildWalls
//   street.json          props to hit, undersides of decks, the race street's curbs
//   route.json           the race: line, itinerary, start grid, finish
//   world.fine.bin       only where a course has them: tiles whose ground has a height every 2.5 m, in the same format
// FC_COURSE names another course than the first (phone-course.mjs).
// Bay Street is 14.5 m wide here, not 18 m as in the full game (phone-bay-street.mjs).
// --check writes nothing and fails when a committed file is not what the city gives now.
import fs from 'node:fs';
import { useStations } from '../../waterfront/road-level/index.mjs';
import { fileURLToPath } from 'node:url';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { forestProps } from '../../waterfront/presidio/forest.mjs';
import { propsFromStreetDetail } from '../../src/sim/props.ts';
import { buildItinerary } from '../../waterfront/route.mjs';
import { bayStreet, levelCurbs } from './phone-bay-street.mjs';
import { oneStreet, straightened } from './phone-boulevard.mjs';
import { levelWalk } from './phone-level.mjs';
import { COURSE_RULES, buildCourse } from '../../waterfront/race/courses.mjs';
import { gridSlots } from '../../waterfront/race/field.mjs';
import { COURSES, NOW, courseFile } from './phone-course.mjs';

const CITY = new URL('../../public/tiles/sf/', import.meta.url);
/** Tiles this close (m) to the course are kept (of the first one, that starts as the city's north route: from its metre 0 to `to`). */
export const CORRIDOR = Object.freeze({ near: 300 });
/** Cars on the small game's grid, the player's place (second row, right, as in the big race), and the spacing of the race line's points (m). */
export const CARS = 6, PLAYER_SLOT = 3, STEP = 5;
const TILE_M = 500, CELL_M = 10, FINE_M = 60;

const cm = value => Math.round(value * 100);
const round = (value, places) => Number(value.toFixed(places)) || 0;

/** The finished city, read from the files on disk. */
export function loadCity() {
  // (this game keeps the surveyed ground with its own race grade: its files have no room for the city's level streets)
  useStations('');
  return loadWorld(async url => {
    const file = String(url).split('tiles/sf/').at(-1), bytes = fs.readFileSync(new URL(file, CITY));
    // (the city's own Bay Street correction, street-widths.mjs, stays out: phone-bay-street.mjs makes this game's, from the survey's 18 m)
    const own = ['roads.json', 'street-markings.json', 'street-furniture.json', 'street-signs.json'].includes(file) ? { surveyWidths: true } : {};
    return { ok: true, status: 200, json: async () => { const data = JSON.parse(bytes); return Array.isArray(data) ? data : Object.assign(data, own); }, arrayBuffer: async () => new Uint8Array(bytes).buffer };
  });
}

/** The tiles within `near` m of a route's first `to` m, in pack order (by iz, then ix). */
export function corridorTiles(route, tiles, { near, to = Infinity } = CORRIDOR) {
  const points = [];
  for (let s = 0; s <= Math.min(route.length, to); s += STEP) points.push(route.at(s));
  const gap = (v, lo) => Math.max(lo - v, 0, v - lo - TILE_M);
  return tiles.filter(({ ix, iz }) => points.some(p => Math.hypot(gap(p.x, ix * TILE_M), gap(p.z, iz * TILE_M)) <= near))
    .sort((a, b) => a.iz - b.iz || a.ix - b.ix);
}

// Buildings the game adds have names; the pack holds survey numbers. They get numbers from here on.
const ADDED = 9_000_000;

/**
 * Finished tiles as an FCWC v1 pack: whole centimetres (at most 5 mm off), and no field for a deck's
 * underside (undersides() lists those). decodeColliderPack gives the tiles and their buildings in this order.
 */
export function encodePack(tiles, header) {
  const TILE = 12, BUILDING = 20, ESCAPE = -32768, align4 = n => (n + 3) & ~3;
  const samples = tiles[0].ground.nx ** 2, waterBytes = (samples + 7) >> 3;
  const buildings = tiles.flatMap(t => t.buildings);
  const heights = align4(header.length + tiles.length * TILE), water = align4(heights + tiles.length * samples * 2);
  const list = align4(water + tiles.length * waterBytes), vertices = align4(list + buildings.length * BUILDING);
  if (tiles.some(t => t.ground.nx ** 2 !== samples)) throw Error('A pack has one grid of heights for all its tiles');
  const steps = [];
  const records = buildings.map((b, i) => {
    const [, number, part, tower] = /^201006\.(\d{7})(?:-(\d+))?(-tower)?$/.exec(b.id) ?? [null, ADDED + i, 0, ''];
    const corners = b.footprint.map(([x, z]) => [cm(x), cm(z)]);
    corners.slice(1).forEach(([x, z], k) => {
      const dx = x - corners[k][0], dz = z - corners[k][1];
      steps.push(Math.max(Math.abs(dx), Math.abs(dz)) > 32767 ? [x, z] : { dx, dz });
    });
    return { number: Number(number), part: Number(part ?? 0), flags: tower ? 1 : 0, corners, base: cm(b.baseY), height: cm(b.topY) - cm(b.baseY) };
  });
  const vertexBytes = steps.reduce((n, step) => n + (Array.isArray(step) ? 12 : 4), 0);
  const out = new Uint8Array(vertices + vertexBytes), view = new DataView(out.buffer);
  out.set(header);
  view.setUint16(20, tiles[0].ground.nx, true);
  view.setUint16(22, cm(tiles[0].ground.cellSizeM), true);
  view.setUint32(8, tiles.length, true);
  view.setUint32(12, buildings.length, true);
  view.setUint32(16, vertexBytes, true);
  let first = 0;
  tiles.forEach((t, i) => {
    const at = header.length + i * TILE;
    view.setInt16(at, t.ix, true);
    view.setInt16(at + 2, t.iz, true);
    view.setUint32(at + 4, first, true);
    view.setUint32(at + 8, t.buildings.length, true);
    first += t.buildings.length;
    for (let k = 0; k < samples; k++) {
      view.setInt16(heights + (i * samples + k) * 2, cm(t.ground.heights[k]), true);
      if (t.ground.water[k]) out[water + i * waterBytes + (k >> 3)] |= 1 << (k & 7);
    }
  });
  records.forEach((r, i) => {
    const at = list + i * BUILDING;
    if (r.height < 0 || r.height > 65535 || Math.abs(r.base) > 32767 || r.part > 255) throw Error('No room in the pack for ' + buildings[i].id);
    view.setUint32(at, r.number, true);
    view.setUint8(at + 4, r.part);
    view.setUint8(at + 5, r.flags);
    view.setUint16(at + 6, r.corners.length, true);
    view.setInt16(at + 8, r.base, true);
    view.setUint16(at + 10, r.height, true);
    view.setInt32(at + 12, r.corners[0][0], true);
    view.setInt32(at + 16, r.corners[0][1], true);
  });
  let at = vertices;
  for (const step of steps) {
    if (Array.isArray(step)) {
      view.setInt16(at, ESCAPE, true);
      view.setInt32(at + 4, step[0], true);
      view.setInt32(at + 8, step[1], true);
      at += 12;
    } else {
      view.setInt16(at, step.dx, true);
      view.setInt16(at + 2, step.dz, true);
      at += 4;
    }
  }
  return out;
}

/** [tile, building, underY] of every structure a car can pass under, by place in the pack. */
const undersides = tiles => tiles.flatMap((t, i) => t.buildings.flatMap((b, k) => b.underY === undefined ? [] : [[i, k, round(b.underY, 2)]]));

/** Curb segments as lines: { width, edge?, points: [[x, z, nx, nz, y, outerY], ...] }, each point the end of one segment and the start of the next. */
export function curbLines(segments) {
  const out = [], point = p => [round(p.x, 3), round(p.z, 3), round(p.nx, 4), round(p.nz, 4), round(p.y, 3), round(p.outerY, 3)];
  let last = null;
  for (const seg of segments) {
    const a = point(seg.a), line = out.at(-1);
    if (last && last.width === seg.width && last.edge === seg.edge && line.points.at(-1).every((v, i) => v === a[i])) line.points.push(point(seg.b));
    else out.push({ width: seg.width, edge: seg.edge, points: [a, point(seg.b)] });
    last = seg;
  }
  return out;
}

/** The race, from the big game's own code for courses: route.json. `ground(x, z)` gives the height a car stands on. */
export function raceRoute(roads, ground, { def, sights, back, backStart, straight } = COURSES.piers) {
  const course = buildCourse(roads, def), { route } = course;
  const pose = p => ({ x: round(p.x, 3), z: round(p.z, 3), y: round(ground(p.x, p.z), 3), heading: round(p.heading, 5) });
  const half = s => round(route.street(s).width / 2, 2);
  const metres = [];
  for (let s = 0; s < route.length; s += STEP) metres.push(s);
  metres.push(route.length);
  const { edges, districts, attribution } = buildItinerary(roads, def.stops, def.bounds ?? COURSE_RULES.bounds);
  return {
    version: 1,
    description: (def.id === 'opening' ? 'The opening race' : 'Another race') + ' for the small phone game, from scripts/assets/phone-route.mjs. Metres; x east, z south, y up; heading in radians clockwise from north. points: the street\'s center line every `step` m (the last one at `length`); left and right: from it to the curbs; lane: from it to the race lane, to the right.',
    attribution,
    name: def.name,
    step: STEP,
    length: route.length,
    start: { s: course.start, ...pose(route.at(course.start)) },
    finish: { s: course.finish, ...pose(route.at(course.finish)), left: half(course.finish), right: half(course.finish) },
    raceMetres: course.length,
    back,
    ...(backStart ? { backStart } : null),
    straight,
    gates: course.gates,
    sights: sights.map(({ name, line, s }) => ({ s, name, line })),
    playerSlot: PLAYER_SLOT,
    grid: gridSlots(course, CARS).map(slot => ({ s: slot.s, offset: round(slot.offset, 3), row: slot.row, col: slot.col, ...pose(slot) })),
    itinerary: { edges, districts, attribution },
    fields: ['x', 'z', 'y', 'heading', 'left', 'right', 'lane'],
    points: metres.map(s => {
      const p = pose(route.at(s));
      return [p.x, p.z, p.y, p.heading, half(s), half(s), round(route.lane(s), 2)];
    }),
  };
}

/** JSON with one record of each long list on a line, like the pipeline writes it. */
function lines(table) {
  const body = Object.entries(table).map(([key, value]) => JSON.stringify(key) + ':' + (Array.isArray(value) && typeof value[0] === 'object'
    ? '[\n' + value.map(v => JSON.stringify(v)).join(',\n') + '\n]' : JSON.stringify(value)));
  return Buffer.from('{' + body.join(',\n') + '}\n');
}

/** A tile with a finer grid of heights than the others, with only the heights that the others have too. */
function everyTenMetres(tile) {
  const { ground } = tile, by = CELL_M / ground.cellSizeM;
  if (by === 1) return tile;
  const n = (ground.nx - 1) / by + 1, take = list => Array.from({ length: n * n }, (_, i) => list[Math.floor(i / n) * by * ground.nx + (i % n) * by]);
  return { ...tile, ground: { ...ground, nx: n, nz: n, cellSizeM: CELL_M, heights: take(ground.heights), water: take(ground.water) } };
}

/** Every output file of a course in a finished city (loadCity): Map of name to bytes. */
export async function bake(city, course = COURSES.piers) {
  const { decodeColliderPack } = await import('../../src/sim/pack.ts');
  const { buildWorld, meshGroundHeight } = await import('../../src/sim/world.ts');
  const { readPhoneRace } = await import('../../waterfront/phone-race/data/read.mjs');
  const { roadGround } = await import('../../waterfront/crossings/streets.mjs');
  const { world, boundary } = city, first = course === COURSES.piers, roads = course.divided ? straightened(oneStreet(city.roads, ...course.divided), course.straightened) : city.roads, route = first ? city.route : buildCourse(roads, course.def).route;
  const source = fs.readFileSync(new URL('world.colliders.bin', CITY));
  // (some tiles have a height every 2.5 m, where the game grades a road along a hill. Beside the course they keep them, in a pack of their own)
  const all = corridorTiles(route, world.tiles, { ...CORRIDOR, to: course.to }), close = corridorTiles(route, all.filter(t => t.ground.cellSizeM < CELL_M), { near: FINE_M, to: course.to });
  const coarse = all.filter(t => !close.includes(t)).map(everyTenMetres), tiles = [...coarse, ...close], ids = new Set(tiles.map(t => t.tileId));
  const inside = (x, z) => ids.has('t' + Math.floor(x / TILE_M) + '_' + Math.floor(z / TILE_M));
  const header = source.subarray(0, source.readUInt16LE(6)), pack = encodePack(coarse, header), fine = close.length ? encodePack(close, header) : null;
  // The heights of route.json are those of the page's own (rounded) ground.
  const small = buildWorld([pack, fine].filter(Boolean).flatMap(bytes => decodeColliderPack(bytes).tiles));
  const { northSegments } = waterfrontCurbs(route, roads, world);
  // (the city's own props are packed, src/sim/props.ts: here they are asked for as they stand in the street tables, trees first)
  const [trees, furniture, signs] = await Promise.all(['street-trees.json', 'street-furniture.json', 'street-signs.json'].map(file => city.streetJson(file)));
  const props = propsFromStreetDetail({ trees: { ...trees, trees: [...trees.trees, ...forestProps()] }, furniture, signs });
  const ground = (x, z) => roadGround(small, x, z), whole = { ground, race: raceRoute(roads, ground, course), street: {
    version: 1,
    attribution: 'Trees, signals, stop signs, street signs and street centerlines: City and County of San Francisco, DataSF (see waterfront/CREDITS.md)',
    undersides: undersides(tiles),
    curbs: curbLines(northSegments.filter(({ a }) => inside(a.x, a.z))),
    props: props.filter(p => inside(p.x, p.z)),
  } };
  const files = (street, race) => new Map([
    ['world.colliders.bin', pack],
    ['boundary.json', lines(boundary)],
    ['street.json', lines(street)],
    ['route.json', lines(race)],
    ...(fine ? [['world.fine.bin', fine]] : []),
  ]);
  if (!first) return files(whole.street, whole.race);
  // (Bay Street gets its real width and level sidewalks)
  const bay = bayStreet(whole), { curbs } = readPhoneRace({ pack, boundary, street: bay.street, race: bay.race }), map = (x, z) => meshGroundHeight(small, x, z);
  return files(levelCurbs(bay.street, levelWalk({ race: bay.race, curbs, ground: map }), map), bay.race);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check'), stale = [];
  if (!check) fs.mkdirSync(courseFile('data/'), { recursive: true });
  for (const [file, bytes] of await bake(await loadCity(), NOW)) {
    const url = courseFile(`data/${file}`);
    if (!check) fs.writeFileSync(url, bytes);
    else if (!fs.existsSync(url) || !fs.readFileSync(url).equals(bytes)) stale.push(file);
    console.log(String(bytes.length).padStart(9), file);
  }
  if (stale.length) {
    console.error('Not current: ' + stale.join(', ') + '. Run: node scripts/assets/phone-route.mjs');
    process.exitCode = 1;
  }
}
