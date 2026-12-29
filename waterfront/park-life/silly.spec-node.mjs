// The pass or fail tests of "many more people doing silly things" (owner, 2026-12-25): people who fool around are in every
// district and along the ten-minute drive, of many kinds, never the same one twice in a row; and they move like people.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { pathPoint } from '../../src/sim/roads.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { ACTIVITIES, castGroup } from './activities.mjs';
import { PLAN, placeGroups } from './places.mjs';
import { PROP_TYPES } from './props.js';
import { solvePose } from './rig.mjs';
import { correctEmbarcaderoRoads } from '../embarcadero/junctions.mjs';
import { createTrackLine, MIN_WIDTH } from '../embarcadero/track-line.mjs';
import { SILLY_RUN, SILLY_RUNS, SILLY_SPOT, SILLY_SPOTS } from './silly.mjs';
import { DISTRICTS, districtDrive } from './district-drives.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(read(f));
const { roads, route } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const KINDS = [...SILLY_RUNS, ...SILLY_SPOTS], groups = placeGroups(), silly = groups.filter((g) => g.silly);
const SKATES = new Set(['silly-skaters', 'silly-disco']), DANCES = new Set(['silly-moves', 'silly-disco', 'silly-banana', 'silly-conga']);

/** The silly groups that a drive passes, in the order it passes them. */
function passed(line, reach = 45) {
  const seen = [];
  line.forEach(([x, z], i) => { for (const g of silly) if (!seen.some((s) => s.g === g) && Math.hypot(g.x - x, g.z - z) < reach) seen.push({ g, i }); });
  return seen.map((s) => s.g);
}

test('a two-minute drive in each of twelve districts passes at least three silly groups, any three in a row different, with dancers or skaters', () => {
  for (const [name, at] of Object.entries(DISTRICTS)) {
    const seen = passed(districtDrive(roads, at)), what = seen.map((g) => g.activity);
    assert.ok(seen.length >= 3, `${name}: ${seen.length}`);
    for (let i = 0; i + 3 <= what.length; i++) assert.equal(new Set(what.slice(i, i + 3)).size, 3, `${name}: ${what}`);
    assert.ok(what.some((k) => SKATES.has(k) || DANCES.has(k)), `${name}: nobody dances or skates`);
  }
});

test('from the Ferry Building to Fort Point: a silly group for every 500 feet, at least ten kinds, never two alike in a row', () => {
  const line = Array.from({ length: Math.floor(6960 / 8) }, (_, i) => { const p = pathPoint(route.path, 20 + i * 8); return [p.x, p.z]; });
  const what = passed(line).map((g) => g.activity), feet = line.length * 8 * 3.28;
  assert.ok(what.length >= feet / 500, `${what.length} on ${Math.round(feet)} feet`);
  assert.ok(new Set(what).size >= 10);
  for (let i = 1; i < what.length; i++) assert.notEqual(what[i], what[i - 1], `number ${i}`);
});

test('neighbours differ, and phones get none', () => {
  for (const g of silly) for (const o of silly) if (o.id > g.id && Math.hypot(o.x - g.x, o.z - g.z) < 120) assert.notEqual(o.activity, g.activity, `${g.id} and ${o.id}`);
  assert.equal(new Set(silly.map((g) => g.activity)).size, KINDS.length);
  assert.ok(!placeGroups(PLAN, { low: true }).some((g) => g.silly));
});

test('they keep to their strip of the sidewalk, apart from each other, with feet on the ground, and no arm or leg jumps', () => {
  for (const kind of KINDS) for (const seed of [5, 77, 1234]) {
    const size = SILLY_RUNS.includes(kind) ? SILLY_RUN : SILLY_SPOT, g = { activity: kind, seed, id: 1 }, ms = castGroup(g), dt = 1 / 30;
    let before = null;
    for (let t = 0; t < 60; t += dt) {
      const { members, props } = ACTIVITIES[kind].frame(g, t, ms);
      const now = members.map((m, i) => {
        assert.ok(Math.abs(m.x) < size.half && Math.abs(m.z) < size.deep, `${kind} ${i} at ${m.x.toFixed(2)}, ${m.z.toFixed(2)}`);
        for (const o of members.slice(i + 1)) assert.ok(Math.hypot(o.x - m.x, o.z - m.z) > 0.6, `${kind}: two people in one place at ${t.toFixed(1)}`);
        const j = solvePose(ms[i].d, m.pose), c = Math.cos(m.heading), s = Math.sin(m.heading);
        for (const a of ['anL', 'anR']) assert.ok(j[a][1] > ms[i].d.ankleY - 0.02, `${kind} ${i}: a foot in the ground`);
        return Object.fromEntries(['wrL', 'wrR', 'anL', 'anR', 'head'].map((n) => [n, [m.x + j[n][0] * c - j[n][2] * s, j[n][1] + (m.lift ?? 0), m.z + j[n][0] * s + j[n][2] * c]]));
      });
      if (before) now.forEach((m, i) => { for (const n in m) { const v = Math.hypot(...m[n].map((q, k) => q - before[i][n][k])) / dt; assert.ok(v < 14, `${kind} ${i}: ${n} at ${v.toFixed(0)} m/s, ${t.toFixed(2)} s`); } });
      before = now;
      for (const p of props) { assert.ok(PROP_TYPES.includes(p.type), p.type); if (p.attach) assert.ok(ms[p.attach.m], `${kind}: ${p.type}`); }
    }
  }
});

test('the wheels of the skaters roll the way they go, and walking feet stand still on the ground', () => {
  for (const [kind, slide] of [['silly-skaters', 9], ['silly-walks', 0.8], ['silly-duck', 0.8]]) {
    const g = { activity: kind, seed: 9, id: 1 }, ms = castGroup(g);
    for (let t = 1; t < 6; t += 1 / 30) {
      const a = ACTIVITIES[kind].frame(g, t, ms).members[1], b = ACTIVITIES[kind].frame(g, t + 1 / 30, ms).members[1];
      const go = Math.atan2(b.x - a.x, -(b.z - a.z)), off = Math.abs(Math.atan2(Math.sin(go - a.heading), Math.cos(go - a.heading)));
      assert.ok(off < 0.2, `${kind}: turned ${off.toFixed(2)} from the way it goes`);
      const foot = (m) => ['anL', 'anR'].map((n) => { const q = solvePose(ms[1].d, m.pose)[n], c = Math.cos(m.heading), s = Math.sin(m.heading); return [m.x + q[0] * c - q[2] * s, q[1], m.z + q[0] * s + q[2] * c]; });
      const fa = foot(a), fb = foot(b), speeds = fa.map((p, i) => Math.hypot(p[0] - fb[i][0], p[2] - fb[i][2]) * 30);
      assert.ok(Math.min(...speeds) < slide, `${kind}: both feet slide, ${speeds.map((v) => v.toFixed(2))}`);
    }
  }
});

test('no silly group stands on a road', () => {
  const lines = roads.edges.filter((e) => !e.tunnel);
  for (const g of silly) for (const e of lines) {
    if (Math.abs(e.points[0][0] - g.x) > 400 || Math.abs(e.points[0][1] - g.z) > 400) continue;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((g.x - ax) * dx + (g.z - az) * dz) / (dx * dx + dz * dz || 1)));
      assert.ok(Math.hypot(ax + dx * k - g.x, az + dz * k - g.z) > roadHalfWidth(e) + SILLY_SPOT.deep, `${g.activity} ${g.id} on ${e.name}`);
    }
  }
});

test('no silly group and no sidewalk group stands on the streetcar tracks north of the Ferry Building', () => {
  const roads = correctEmbarcaderoRoads(JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)))), line = createTrackLine(roads);
  const on = placeGroups().filter((g) => { const l = (g.silly || g.town) && line.local(g.x, g.z); return l && l.station.width >= MIN_WIDTH && l.d > -g.radius && l.d < l.station.width + g.radius; });
  assert.deepEqual(on.map((g) => `${g.activity} ${Math.round(g.x)}, ${Math.round(g.z)}`), []);
});
