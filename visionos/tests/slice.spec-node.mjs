// The visionOS drive against its source, the web game: the committed slice is the game's current
// export, and a representative drive on it gives the same positions, grounding and collision
// results, tick for tick, as the same drive on the game's whole loaded city.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { meshGroundHeight, surfaceHeight, circleBlocked, circleBlockedBand, cellKey } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { wallsNear } from '../../src/sim/boundary.ts';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { restoreWorld } from '../core/slice-world.mjs';
import { buildCourse } from '../../waterfront/race/courses.mjs';
import { OPENING_COURSE, OPENING_SIGHTS } from '../../waterfront/sticky/opening-course.mjs';
import { exportSlice, SLICE_FILE, gameParked } from '../tools/export-slice.mjs';
import { SKYLINE_LANDMARKS } from '../../waterfront/city/landmarks.js';
import { runDrive } from './representative-drive.mjs';
import { namedParked, parkedIds } from './parked-events.mjs';
import { PARKED_LEVEL } from '../../waterfront/parked-share.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameSouthDeck } from './game-tyre.mjs';
import { gamePublicArt } from '../tools/game-public-art.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(json);
const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const full = loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));

test('the committed slice is the game\'s current export (node visionos/tools/export-slice.mjs)', async () => {
  const fresh = await exportSlice('embarcadero');
  assert.equal(slice.sliceVersion, fresh.sliceVersion, 'stale slice: run node visionos/tools/export-slice.mjs');
  assert.equal(slice.source.simVersion, fresh.source.simVersion);
  assert.deepEqual(slice.source.files, fresh.source.files);
});

test('the slice is the whole opening course: from its grid at the Ferry Building to its own line on Marina Boulevard', async () => {
  const { route, roads } = await full;
  const d = slice.drive;
  const at = route.nearest(d.grid.x, d.grid.z);
  assert.ok(at.s > 20 && at.s < 80 && at.dist < 4, `grid at route metre ${at.s}`);
  assert.equal(route.districts.find((x) => x.name === 'Ferry Building').s, 0);
  // (the line, the name and the words under it are the game's own course's)
  const course = buildCourse(roads, OPENING_COURSE);
  assert.equal(d.finish, course.finish);
  assert.equal(d.name, course.name);
  assert.equal(d.short, OPENING_COURSE.short);
  assert.equal(OPENING_COURSE.stops.at(-1)[1], 'Marina Blvd');
  assert.equal(route.street(d.finish).name, 'Marina Blvd', 'the line is on Marina Boulevard');
  assert.ok(d.to >= d.finish + 120 && d.to <= course.route.length, 'room to pull up past the line, on the course\'s own run-out');
  // (the streets of the course, in order, and the hill on Bay St by Hyde St)
  const names = [];
  for (const s of route.streets) if (s.s < d.finish && names.at(-1) !== s.name) names.push(s.name);
  assert.deepEqual(names, ['The Embarcadero', 'Beach St', 'Mason St', 'Bay St', 'Laguna St', 'Marina Blvd']);
  const core = createDriveCore(slice);
  let top = -Infinity;
  for (let s = 0; s <= d.finish; s += 5) { const p = route.at(s); top = Math.max(top, core.ground(p.x, p.z)); }
  assert.ok(top > 25 && top < 40, `the course climbs to ${top.toFixed(1)} m`);
  assert.deepEqual(d.sights.map((x) => x.id), OPENING_SIGHTS.map((x) => x.id), 'every sight of the course');
  assert.ok(slice.landmarks.some((l) => l.id === 'ferry-building'));
  assert.ok(slice.landmarks.some((l) => l.id === 'bay-bridge-west'));
  assert.ok(slice.landmarks.some((l) => l.id === 'palace-of-fine-arts'));
  // (and the game's whole skyline, wherever it stands: waterfront/city/landmarks.js SKYLINE_LANDMARKS)
  for (const id of SKYLINE_LANDMARKS) assert.ok(slice.landmarks.some((l) => l.id === id), id);
  assert.ok(slice.landmarks.some((l) => l.id === 'golden-gate-bridge') && slice.landmarks.some((l) => l.id === 'sutro-tower'));
});

test('the surveyed shores in the slice (Pier 41, the Hyde St clubs, the Scott St pier out where only traffic drives, and the levelled streets\' water toward Fort Point) are the game\'s own, over their whole tiles', async () => {
  const { world } = await full;
  const local = restoreWorld(slice);
  const surveyed = slice.tiles.filter((t) => t.waterSurveys.length);
  // (and since Dec 24 the tiles whose streets the game levels: their water the level streets' record keeps, world.mjs:
  // 17 west of the Marina, which the Fort Point ride reaches, since Dec 30 four more by the Embarcadero and North Beach, and
  // since main 00232d1e 26 more across the city's north and east: 47, the three named tiles levelled too)
  const named = surveyed.filter((t) => !(t.waterSurveys.length === 1 && t.waterSurveys[0] === 'level'));
  assert.deepEqual(named.map((t) => [t.tileId, t.waterSurveys]), [['t-4_-4', ['level', 'pier41']], ['t-5_-3', ['level', 'hydeClubs']], ['t-9_-3', ['scottPier', 'level']]]);
  const levelled = surveyed.filter((t) => !named.includes(t));
  assert.equal(levelled.length, 47);
  assert.equal(levelled.filter((t) => t.ix <= -10).length, 17, 'seventeen of the levelled tiles lie west of the Marina');
  // (every tile of the game's city that carries a survey and is in the slice is named)
  for (const tile of world.tiles) {
    const mine = slice.tiles.find((t) => t.tileId === tile.tileId);
    if (mine) assert.equal(Boolean(tile.ground?.surveyedWater), mine.waterSurveys.length > 0, tile.tileId);
  }
  let wet = 0, dry = 0, checked = 0;
  for (const t of surveyed) {
    const theirs = world.tiles.find((x) => x.tileId === t.tileId).ground, mine = local.tiles.find((x) => x.tileId === t.tileId).ground;
    for (let z = t.iz * 500 + 0.25; z < (t.iz + 1) * 500; z += 1) for (let x = t.ix * 500 + 0.25; x < (t.ix + 1) * 500; x += 1) {
      const a = theirs.surveyedWater(x, z);
      if (a !== mine.surveyedWater(x, z)) assert.fail(`${t.tileId}: the survey at ${x}, ${z}`);
      if (a === true) wet++; else if (a === false) dry++;
      if (a !== null && meshGroundHeight(local, x, z) !== meshGroundHeight(world, x, z)) assert.fail(`${t.tileId}: the ground at ${x}, ${z}`);
      checked++;
    }
  }
  assert.equal(checked, 250000 * surveyed.length);
  assert.ok(wet > 1000 && dry > 1000, `${wet} surveyed wet, ${dry} surveyed dry`);
});

test('ground, roofs, buildings, walls and props in the slice answer as the whole city does', async () => {
  const { world, route } = await full;
  const local = restoreWorld(slice);
  let checked = 0;
  for (let s = slice.drive.from; s <= slice.drive.to; s += 3) {
    for (const off of [-24, -14, -9, -6, -3, 0, 3, 6, 9, 14, 24]) {
      const p = route.at(s, off);
      const y = meshGroundHeight(world, p.x, p.z);
      assert.equal(meshGroundHeight(local, p.x, p.z), y, `ground at metre ${s}, ${off} m`);
      assert.equal(surfaceHeight(local, p.x, p.z, y), surfaceHeight(world, p.x, p.z, y));
      assert.equal(circleBlocked(local, p.x, p.z, 1.2), circleBlocked(world, p.x, p.z, 1.2), `blocked at metre ${s}, ${off} m`);
      assert.equal(circleBlockedBand(local, p.x, p.z, 1.1, y + 0.2, y + 1.7), circleBlockedBand(world, p.x, p.z, 1.1, y + 0.2, y + 1.7));
      assert.deepEqual(propsNear(local, p.x, p.z, 9).map((q) => q.id), propsNear(world, p.x, p.z, 9).map((q) => q.id));
      assert.deepEqual(wallsNear(local.walls, p.x, p.z, 6).map((k) => local.walls.segments[k]), wallsNear(world.walls, p.x, p.z, 6).map((k) => world.walls.segments[k]));
      checked++;
    }
  }
  assert.ok(checked > 18000);
});

test('the slice stands a body on the Presidio\'s viaducts and in its tunnels as the whole city does (world.mjs world.level)', async () => {
  const { world } = await full;
  const local = restoreWorld(slice);
  assert.equal(typeof world.level, 'function', 'the game\'s world has its highway levels');
  assert.equal(local.level, world.level, 'the slice asks the game\'s own highwayLevel');
  // (every road point of the slice in the highway's box, highway/index.mjs highwayLevel's early return, on a tile
  // the slice keeps; feet on the ground, on a deck and between)
  const inBox = (x, z) => x <= -4700 && x >= -7400 && z >= -1500 && z <= 1050;
  let checked = 0, decks = 0;
  for (const edge of slice.roads.edges) for (const [x, z] of edge.points) {
    if (!inBox(x, z) || local.tileGround && !local.tileGround.has(cellKey(Math.floor(x / 500), Math.floor(z / 500)))) continue;
    const y = meshGroundHeight(world, x, z);
    assert.equal(meshGroundHeight(local, x, z), y, `ground at ${x}, ${z}`);
    for (const feet of [y - 6, y, y + 3, y + 6, y + 9, y + 12]) {
      const h = surfaceHeight(world, x, z, feet);
      assert.equal(surfaceHeight(local, x, z, feet), h, `${edge.name}: the surface at ${x}, ${z} with feet at ${feet}`);
      if (h > y + 2) decks++;
    }
    checked++;
  }
  assert.ok(checked > 1000, `road points checked: ${checked}`);
  assert.ok(decks > 100, `points on a deck above the ground: ${decks}`);
  // (the walls that keep a car on a deck, highway/index.mjs addHighwayWalls: every one on a tile the slice keeps, as solid
  // as the game has it; the slice's other buildings are those near the drive's ways and in the traffic's streets)
  const kept = new Set(slice.tiles.map((t) => t.tileId)), ids = (list) => list.filter((b) => String(b.id).startsWith('highway-')).map((b) => JSON.stringify(b)).sort();
  const theirs = ids(world.tiles.filter((t) => kept.has(t.tileId)).flatMap((t) => t.buildings)), ours = ids(slice.tiles.flatMap((t) => t.buildings));
  assert.ok(theirs.length > 844, `the highway's walls on the slice's tiles: ${theirs.length}`);
  assert.deepEqual(ours, theirs, 'every highway wall on the slice\'s tiles, as the game has it');
});

test('a representative drive on the slice matches the game\'s whole city tick for tick', async () => {
  const { world, roads, route, lawns } = await full;
  // (the whole city has the game's whole parked fleet; the cars the slice has are shown, hidden and met the same)
  const context = { world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs, parked: (await gameParked(await full)).fleet, sideCurbs: await gameSideCurbs(await full), southDeck: await gameSouthDeck(await full), publicArt: (await gamePublicArt(await full)).art };
  const source = createDriveCore(slice, { context });
  const vision = createDriveCore(json);
  const mine = parkedIds(vision), named = { source: namedParked(source, mine), vision: namedParked(vision, mine) };
  // (parked-share.mjs PARKED_LEVEL: the game parks no cars today (owner, 2026-12-25), so neither the whole city nor the slice has any)
  const parking = PARKED_LEVEL > 0;
  if (parking) assert.ok(mine.size >= 200 && parkedIds(source).size > mine.size);
  else assert.equal(mine.size, 0, 'the game parks no cars today, nor does the slice');
  const expected = [], expectedEvents = [];
  runDrive(source, (f, e) => { expected.push(FRAME_FIELDS.map((k) => f[k])); expectedEvents.push(named.source(e)); });
  let kerb = 0, toppled = 0, hardest = 0, recoveries = 0, airborne = 0, climbed = -Infinity, reversed = false, last, views = 0;
  const ticks = runDrive(vision, (f, e, t) => {
    const want = expected[t];
    FRAME_FIELDS.forEach((k, i) => assert.equal(f[k], want[i], `tick ${t} (${(t / 60).toFixed(2)} s): ${k}`));
    assert.deepEqual(named.vision(e), expectedEvents[t], `tick ${t}: events`);
    views += e.filter((ev) => ev.type === 'parkedView').length;
    kerb += f.kerb;
    climbed = Math.max(climbed, f.y);
    airborne += f.grounded ? 0 : 1;
    reversed ||= f.speed < -1;
    for (const ev of e) {
      if (ev.type === 'topple') toppled++;
      if (ev.type === 'hit') hardest = Math.max(hardest, ev.speed);
      if (ev.type === 'recover') recoveries++;
    }
    last = f;
  });
  assert.equal(ticks, expected.length);
  // (what makes it representative: the controls and the results the app must show)
  assert.ok(kerb > 30, `kerb contact ticks ${kerb}`);
  assert.ok(toppled >= 1, 'a palm or lamp knocked over');
  assert.ok(hardest >= 5, `a hard hit (${hardest.toFixed(1)} m/s)`);
  assert.ok(reversed, 'reversed');
  assert.ok(recoveries >= 1, 'put back on the course');
  assert.ok(parking ? views > 150 : views <= 1, `parked cars came into view and left it (${views} changes)`);
  assert.equal(last.finished, 1, 'finished on Marina Boulevard');
  assert.ok(Math.abs(last.speed) < 0.5, 'pulled up');
  assert.ok(last.routeS > slice.drive.finish && last.routeS < slice.drive.finish + 30, `pulled up ${(last.routeS - slice.drive.finish).toFixed(1)} m past the line`);
  assert.ok(climbed > 25, `over the hill on Bay St (${climbed.toFixed(1)} m)`);
  assert.ok(airborne >= 0);
});
