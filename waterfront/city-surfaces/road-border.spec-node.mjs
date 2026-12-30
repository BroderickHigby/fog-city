// Every street is laid level now (road-level/keeps.mjs inLevel); were some left on the survey again, this holds for them. Where level streets meet the surveyed ground there is no step,
// no crack and no bump: neither in the ground at the edge of a tile nor on a street, along or across.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { useStations } from '../road-level/index.mjs';
import { inLevel } from '../road-level/keeps.mjs';
import { unpackStreets } from '../road-level/pack.mjs';
import { STATIONS } from '../road-level/stations.mjs';
import { findSteeper, findUneven, isRaised, onGround, raisedPlaces } from './road-level.mjs';

const { roads, ground, world } = await loadRaceCity();
useStations('');
const survey = (await loadRaceCity()).ground;
const fields = new Map(world.tiles.map(t => [t.tileId, t.ground]));
const own = unpackStreets(STATIONS).filter(s => s.own);
const raised = raisedPlaces(roads); // (the jumps of the Twin Peaks race: one stands on the border)

test('two tiles have one height on the edge they share, everywhere in the city', () => {
  const apart = [];
  let edges = 0;
  for (const id of fields.keys()) {
    const [tx, tz] = id.slice(1).split('_').map(Number), a = fields.get(id);
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      const next = `t${tx + dx}_${tz + dz}`, b = fields.get(next);
      if (!a || !b) continue;
      edges++;
      for (let s = 0; s <= 500; s += 1.25) {
        const x = dx ? tx * 500 + 500 : tx * 500 + s, z = dz ? tz * 500 + 500 : tz * 500 + s;
        const step = Math.abs(heightOnField(a, x, z) - heightOnField(b, x, z));
        // (the tile by the Bay Bridge has a sample every metre, its neighbors one every 2.5 m: they share one every 5 m, and between those the ground bends at other points)
        const [fine, wide] = [a.cellSizeM, b.cellSizeM].sort((p, q) => p - q), shared = Number.isInteger(wide / fine) || s % 5 === 0;
        if (step > (shared ? .01 : .08)) apart.push([id, next, Math.round(x), Math.round(z), +step.toFixed(3)]);
      }
    }
  }
  assert.ok(edges > 900, 'edges ' + edges);
  assert.deepEqual(apart.slice(0, 10), []);
});

// The streets on both sides of the border: within 60 m of a street that is laid level, but not level themselves.
const near = new Set(), key = (x, z) => Math.round(x / 40) + ',' + Math.round(z / 40);
for (const { points } of own) for (const [x, z] of points) if (x > -5950) for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) near.add(key(x + 40 * i, z + 40 * k));
const border = roads.edges.filter(e => onGround(e) && !inLevel(e) && e.points.some(([x, z]) => near.has(key(x, z))));

// (what may be added where a street was uneven before: half a percent of tilt, 5 cm in its shape across, 1 cm of bump)
const MORE = { tilt: .005, ridge: .05, bump: .01 };
test('a street at the border tilts, folds and bumps nowhere more than on the ground of the survey', () => {
  // (no border at all once every street is laid level)
  assert.ok(border.length > 30 || roads.edges.every(inLevel), 'streets ' + border.length);
  const only = new Set(border.map(e => e.id)), before = new Map(findUneven(roads, survey, { only, raised }).streets.map(f => [f.id, f])), worse = [];
  for (const f of findUneven(roads, ground, { only, raised }).streets) for (const k of ['tilt', 'ridge', 'bump']) {
    const was = before.get(f.id)?.worst[k] ?? 0;
    if (f.worst[k] > Math.max(was + MORE[k], { tilt: .04, ridge: .12, bump: .03 }[k])) worse.push([f.name, f.id, f.x, f.z, k, was, f.worst[k]]);
  }
  assert.deepEqual(worse, []);
  assert.deepEqual(findSteeper({ edges: border }, ground, survey), []);
});

// (2.5 cm: road-level.mjs takes a bump of 3 cm for a fault; West Pacific Avenue at Presidio Boulevard has 2.2)
test('no wheel meets a step or a kink that the survey does not have, on any street at the border', () => {
  const found = [];
  for (const e of border) {
    const path = makePath(e.points.map(p => p[0]), e.points.map(p => p[1])), half = e.widthM / 2 - .3;
    for (const d of [-.8 * half, -.3 * half, .3 * half, .8 * half]) {
      const at = s => { const p = pathPoint(path, s), a = pathPoint(path, Math.max(0, s - 1)), b = pathPoint(path, Math.min(path.len, s + 1)), l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [p.x - (b.z - a.z) / l * d, p.z + (b.x - a.x) / l * d]; };
      const kink = (g, s) => Math.abs(g(...at(s)) - (g(...at(s - .5)) + g(...at(s + .5))) / 2);
      for (let s = 1; s < path.len - 1; s += .5) {
        if (isRaised(raised, ...at(s))) continue;
        const now = kink(ground, s);
        if (now > .025 && now > Math.max(...[-10, -5, -2, -1, 0, 1, 2, 5, 10].map(o => kink(survey, Math.max(.5, Math.min(path.len - .5, s + o))))) + .005) { found.push([e.name, e.id, ...at(s).map(Math.round), +now.toFixed(3)]); break; }
      }
    }
  }
  assert.deepEqual(found, []);
});
