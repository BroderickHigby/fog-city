// The places against the game's own city (built as the game builds it: world.mjs prepareWorld): each hilltop is on a
// road and is the top of it, each street's gates follow that street in order, the steep blocks run downhill, the
// sights sit on their roads, and the weathers are the game's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { sampleGround } from '../../src/sim/car.ts';
import { WEATHER_CHOICES } from '../art/presets.js';
import { HILLTOPS, ROUTES, SIGHTS, WEATHERS, WEATHER_NAMES } from './places.mjs';

const tile = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(tile(name));
const { world, roads } = prepareWorld(tile('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const WALK = new Set(['stairs', 'path']);
const car = roads.edges.filter((e) => !WALK.has(e.kind) && e.points?.length > 1);
const ground = (x, z) => sampleGround(world, x, z, 0).h;

/** The nearest point of road to (x, z) within `reach` m: { d, edge } (or d Infinity). */
function nearestRoad(x, z, { reach = 60, name = null, edges = car } = {}) {
  let best = { d: Infinity, edge: null };
  for (const e of edges) {
    if (name && e.name !== name) continue;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
      if (Math.min(ax, bx) > x + reach || Math.max(ax, bx) < x - reach || Math.min(az, bz) > z + reach || Math.max(az, bz) < z - reach) continue;
      const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < best.d) best = { d, edge: e };
    }
  }
  return best;
}
/** The highest road ground within `r` m of (x, z), sampled every 4 m along the roads. */
function highestRoad(x, z, r) {
  let top = -Infinity;
  for (const e of car) {
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
      if (Math.min(ax, bx) > x + r || Math.max(ax, bx) < x - r || Math.min(az, bz) > z + r || Math.max(az, bz) < z - r) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
      for (let k = 0; k <= n; k++) {
        const px = ax + ((bx - ax) * k) / n, pz = az + ((bz - az) * k) / n;
        if (Math.hypot(px - x, pz - z) <= r) top = Math.max(top, ground(px, pz));
      }
    }
  }
  return top;
}

test('each hilltop is on a road a car can drive, and nothing within 150 m of it is higher', () => {
  assert.equal(HILLTOPS.length, 8);
  assert.equal(new Set(HILLTOPS.map((h) => h.id)).size, 8);
  for (const h of HILLTOPS) {
    const near = nearestRoad(h.x, h.z);
    assert.ok(near.d <= 3, `${h.id}: ${near.d.toFixed(1)} m from a road`);
    const y = ground(h.x, h.z);
    const top = highestRoad(h.x, h.z, 150);
    // (Nob Hill: an alley behind Jones St is 3.3 m higher; the top of the through street is the one to find)
    assert.ok(top - y <= 3.5, `${h.id}: ${y.toFixed(1)} m, but road at ${top.toFixed(1)} m within 150 m`);
    assert.ok(h.r >= 30 && h.r <= 60, h.id);
    assert.ok(y > 60, `${h.id}: ${y.toFixed(1)} m is no hilltop`);
  }
  assert.ok(ground(HILLTOPS[0].x, HILLTOPS[0].z) > 250, 'Twin Peaks is the highest');
});

test('each street\'s gates follow that street, in order, close enough that a car keeps up', () => {
  const lengths = new Map();
  for (const r of ROUTES) {
    assert.ok(r.gates.length >= 3, r.id);
    let length = 0;
    for (const [i, [x, z]] of r.gates.entries()) {
      const near = nearestRoad(x, z, { name: r.street });
      assert.ok(near.d <= r.r / 2, `${r.id} gate ${i}: ${near.d.toFixed(1)} m from ${r.street}`);
      if (i) {
        const gap = Math.hypot(x - r.gates[i - 1][0], z - r.gates[i - 1][1]);
        length += gap;
        assert.ok(gap >= 2 * r.r, `${r.id} gates ${i - 1} and ${i} overlap`);
        // (the time allowed from gate to gate is enough at 6 m/s, 13 mph)
        assert.ok(r.gap / 60 * 6 >= gap, `${r.id} gate ${i}: ${gap.toFixed(0)} m in ${r.gap / 60} s`);
      }
    }
    lengths.set(r.id, length);
    for (const id of r.edges) assert.ok(roads.edges.some((e) => e.id === id && e.name === r.street), r.id + ': ' + id);
  }
  const km = (id) => lengths.get(id) / 1000;
  assert.ok(km('market') > 4.8 && km('market') < 5.4, 'Market St ' + km('market'));
  assert.ok(km('great-hwy') > 5.5 && km('great-hwy') < 6.2, 'Great Hwy ' + km('great-hwy'));
  assert.ok(km('embarcadero') > 3.8 && km('embarcadero') < 4.4, 'The Embarcadero ' + km('embarcadero'));
  assert.ok(km('hyde') > 1.6 && km('hyde') < 1.9, 'Hyde St ' + km('hyde'));
});

test('the steep blocks run downhill from their first gate, and start and end at their street\'s crossings', () => {
  for (const r of ROUTES.filter((x) => x.oneWay)) {
    const [a, b] = [r.gates[0], r.gates.at(-1)];
    const drop = ground(a[0], a[1]) - ground(b[0], b[1]);
    assert.ok(drop >= 20, `${r.id}: ${drop.toFixed(1)} m down`);
    assert.ok(r.clean, r.id + ' is a clean block');
    const ends = r.edges.map((id) => roads.edges.find((e) => e.id === id));
    assert.ok(Math.hypot(ends[0].points[0][0] - a[0], ends[0].points[0][1] - a[1]) < 2, r.id + ' starts at its block');
    assert.ok(Math.hypot(ends.at(-1).points.at(-1)[0] - b[0], ends.at(-1).points.at(-1)[1] - b[1]) < 2, r.id + ' ends at its block');
  }
  // (Filbert St from Hyde St is the city's steepest block, 31 %; the game's ground keeps it at 15 %, smoothed for the
  // Russian Hill race course that crosses it, while 22nd St and the crooked block keep 22 to 25 %)
  const grade = (id) => { const g = ROUTES.find((r) => r.id === id).gates; return (ground(...g[0]) - ground(...g.at(-1))) / Math.hypot(g.at(-1)[0] - g[0][0], g.at(-1)[1] - g[0][1]); };
  for (const [id, least] of [['filbert', 0.12], ['22nd', 0.2], ['lombard', 0.2]]) assert.ok(grade(id) > least, id + ' ' + grade(id).toFixed(3));
});

test('the sights sit on their roads, at the weathers of the game', () => {
  const coit = nearestRoad(SIGHTS[0].x, SIGHTS[0].z, { name: 'Telegraph Hill Blvd' });
  assert.ok(coit.d < 5);
  const bridge = car.filter((e) => e.id === 'c19205000' || e.id === 'c19256000');
  const gg = SIGHTS.find((s) => s.id === 'gg-south');
  assert.ok(nearestRoad(gg.x, gg.z, { edges: bridge }).d < 12, 'the bridge deck past the toll plaza');
  for (const s of SIGHTS) {
    assert.ok(s.weathers.length && s.weathers.every((w) => WEATHERS.includes(w)), s.id);
    assert.ok(nearestRoad(s.x, s.z).d < 12, s.id);
  }
  assert.deepEqual([...WEATHERS].sort(), Object.keys(WEATHER_CHOICES).sort());
  for (const w of WEATHERS) assert.equal(WEATHER_NAMES[w], WEATHER_CHOICES[w].label);
});
