// The pass or fail tests of "more people and more to see in the whole city" (owner, 2026-12-24): a drive of about two
// minutes along the main street of each of twelve districts passes at least 60 people and 4 groups that do something.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadWorld } from '../world.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { localRoutes, RESIDENT_BLOCKS } from '../promenade/neighborhood-walks.mjs';
import { MAIN_STREETS } from '../promenade/main-streets.mjs';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { ACTIVITIES, castGroup } from './activities.mjs';
import { PLAN, placeGroups } from './places.mjs';
import { TOWN_ACT } from './town-acts.mjs';

const tiles = new URL('../../public/tiles/sf/', import.meta.url), network = globalThis.fetch;
let game;
try {
  globalThis.fetch = async (url) => new Response(fs.readFileSync(new URL(String(url).split('/').at(-1), tiles)));
  game = await loadWorld();
  game.markings = await game.streetJson('street-markings.json');
} finally { globalThis.fetch = network; }
const { world, roads, route, markings } = game, stream = createNeighborhoodCurbs(roads, world, { route, markings });
const main = new Set(roads.edges.filter((e) => MAIN_STREETS.has(e.name)).map((e) => e.id));
const groups = placeGroups(), town = groups.filter((g) => g.town), KINDS = [...new Set(town.map((g) => g.activity))];

/** Street, a point on its busy part. */
const DISTRICTS = { Mission: ['Mission St', -2450, 3300], Castro: ['Castro St', -3629, 3900], Haight: ['Haight St', -4600, 2650], Chinatown: ['Grant Ave', -1080, 300],
  'North Beach': ['Columbus Ave', -1300, -400], Sunset: ['Irving St', -7352, 3545], Richmond: ['Clement St', -6300, 1050], Fillmore: ['Fillmore St', -3400, 500],
  Bayview: ['3rd St', 200, 6500], 'Noe Valley': ['24th St', -3300, 4400], 'Union Square': ['Powell St', -1400, 900], 'Civic Center': ['Market St', -2000, 1700] };

test('a two-minute drive on the main street of each district passes 60 people and 4 groups, and walkers have ids of their own', () => {
  for (const [name, [street, x, z]] of Object.entries(DISTRICTS)) {
    const line = [];
    for (const e of roads.edges) if (e.name === street) for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 8);
      for (let k = 0; k < n; k++) line.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
    }
    const c = line.reduce((m, p) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(m[0] - x, m[1] - z) ? p : m));
    const drive = line.filter((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 535), near = (px, pz, d) => drive.some((p) => Math.hypot(p[0] - px, p[1] - pz) < d);
    const keys = new Set(drive.flatMap((p) => [-40, 0, 40].flatMap((dx) => [-40, 0, 40].map((dz) => Math.floor((p[0] + dx) / 64) + ',' + Math.floor((p[1] + dz) / 64)))));
    const walks = [...keys].flatMap((key) => localRoutes(stream.inspectChunk(...key.split(',').map(Number)), world, main));
    assert.equal(new Set(walks.map((w) => w.id)).size, walks.length, name);
    const walkers = walks.filter((w) => near(w.segments[0].a.x, w.segments[0].a.z, 40)).length + RESIDENT_BLOCKS.filter((b) => near(...b.center, 60)).reduce((n, b) => n + b.walks.length, 0);
    const seen = groups.filter((g) => near(g.x, g.z, 45)), people = walkers + seen.reduce((n, g) => n + castGroup(g).length, 0);
    assert.ok(people >= 60, `${name}: ${people} people`);
    assert.ok(seen.length >= 4, `${name}: ${seen.length} groups`);
  }
});

test('without the list of main streets the walkers stay as they were (phones, ?busy=0), and phones get no groups', () => {
  const chunk = stream.inspectChunk(-57, 60), few = localRoutes(chunk, world), more = localRoutes(chunk, world, main);
  assert.ok(few.length <= 2);
  assert.deepEqual(more.slice(0, few.length), few);
  assert.ok(!placeGroups(PLAN, { low: true }).some((g) => g.town));
});

test('every group keeps to its strip of the sidewalk: clear of the walkers and off the road', () => {
  assert.equal(KINDS.length, 5);
  for (const kind of KINDS) for (const g of town.filter((q) => q.activity === kind).slice(0, 3)) {
    const ms = castGroup(g);
    for (let t = 0; t < 60; t += 0.7) {
      const fr = ACTIVITIES[kind].frame(g, t, ms);
      assert.deepEqual(fr.members, ACTIVITIES[kind].frame(g, t, ms).members);
      fr.members.forEach((m, i) => {
        assert.ok(Math.abs(m.x) < TOWN_ACT.half && Math.abs(m.z) < TOWN_ACT.deep - 0.2, `${kind} ${i} at ${m.x.toFixed(2)}, ${m.z.toFixed(2)}`);
        for (const o of fr.members.slice(i + 1)) assert.ok(Math.hypot(o.x - m.x, o.z - m.z) > 0.5, `${kind}: two people in one place at ${t.toFixed(1)}`);
      });
    }
  }
  for (const g of town) for (const e of roads.edges) {
    if (e.tunnel || Math.abs(e.points[0][0] - g.x) > 400 || Math.abs(e.points[0][1] - g.z) > 400) continue;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((g.x - ax) * dx + (g.z - az) * dz) / (dx * dx + dz * dz || 1)));
      assert.ok(Math.hypot(ax + dx * k - g.x, az + dz * k - g.z) > roadHalfWidth(e) + TOWN_ACT.deep, `${g.activity} ${g.id} on ${e.name}`);
    }
  }
});

test('no two people of a group hold the same pose at the same time', () => {
  for (const kind of KINDS) {
    const g = town.find((q) => q.activity === kind), ms = castGroup(g);
    for (let t = 0; t < 40; t += 0.9) {
      const poses = ACTIVITIES[kind].frame(g, t, ms).members.map((m) => JSON.stringify([m.pose, Math.round(m.heading * 20)]));
      assert.equal(new Set(poses).size, poses.length, `${kind} at ${t.toFixed(1)}`);
    }
  }
});
