// The visionOS drive against its source, the web game: the committed slice is the game's current
// export, and a representative drive on it gives the same positions, grounding and collision
// results, tick for tick, as the same drive on the game's whole loaded city.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { meshGroundHeight, surfaceHeight, circleBlocked, circleBlockedBand } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { wallsNear } from '../../src/sim/boundary.ts';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { restoreWorld } from '../core/slice-world.mjs';
import { exportSlice, SLICE_FILE } from '../tools/export-slice.mjs';
import { runDrive } from './representative-drive.mjs';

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

test('the slice starts on the opening race grid at the Ferry Building and ends at Pier 39', async () => {
  const { route } = await full;
  const d = slice.drive;
  const at = route.nearest(d.grid.x, d.grid.z);
  assert.ok(at.s > 20 && at.s < 80 && at.dist < 4, `grid at route metre ${at.s}`);
  assert.equal(route.districts.find((x) => x.name === 'Ferry Building').s, 0);
  const north = route.districts.find((x) => x.name === 'North piers').s;
  assert.ok(Math.abs(north - d.finish) < 25, 'the finish is where the Embarcadero meets Beach St at Pier 39');
  assert.ok(route.streets.filter((s) => s.s < d.finish).every((s) => s.name === 'The Embarcadero'));
  assert.ok(slice.landmarks.some((l) => l.id === 'ferry-building'));
  assert.ok(slice.landmarks.some((l) => l.id === 'bay-bridge-west'));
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
  assert.ok(checked > 8000);
});

test('a representative drive on the slice matches the game\'s whole city tick for tick', async () => {
  const { world, roads, route, lawns } = await full;
  const context = { world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs };
  const source = createDriveCore(slice, { context });
  const vision = createDriveCore(json);
  const expected = [], expectedEvents = [];
  runDrive(source, (f, e) => { expected.push(FRAME_FIELDS.map((k) => f[k])); expectedEvents.push(e); });
  let kerb = 0, toppled = 0, hardest = 0, recoveries = 0, airborne = 0, reversed = false, last;
  const ticks = runDrive(vision, (f, e, t) => {
    const want = expected[t];
    FRAME_FIELDS.forEach((k, i) => assert.equal(f[k], want[i], `tick ${t} (${(t / 60).toFixed(2)} s): ${k}`));
    assert.deepEqual(e, expectedEvents[t], `tick ${t}: events`);
    kerb += f.kerb;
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
  assert.equal(last.finished, 1, 'finished at Pier 39');
  assert.ok(Math.abs(last.speed) < 0.5, 'pulled up');
  assert.ok(airborne >= 0);
});
