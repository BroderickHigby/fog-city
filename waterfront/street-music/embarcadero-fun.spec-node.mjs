// Is the first drive fun? The pass or fail tests of the Embarcadero, from the Ferry Building start to Pier 39 (owner,
// 2026-12-24: "the first like 10 minutes in Embarcadero Drive should be a lot more fun ... street performers ...
// farmers markets ... different types of music as you run by. So it's not just all Bay FM"). Written before the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { pathPoint } from '../../src/sim/roads.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { placeGroups } from '../park-life/places.mjs';
import { castGroup, ACTIVITIES } from '../park-life/activities.mjs';
import { STYLES, bandsOf, createLiveMix } from './bands.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(read(f));
const { route, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const FROM = 50, PIER_39 = 2280, SEEN_M = 45, DT = 1 / 60;
const acts = placeGroups().filter((g) => g.act), bands = bandsOf(acts);
/** The drive at a steady speed (m/s): calls each(t, s, point) 60 times a second. */
function drive(speed, each) {
  for (let i = 0, s = FROM; s < PIER_39; i++, s += speed * DT) { const p = pathPoint(route.path, s); each(i * DT, s, { x: p.x, z: p.z, fx: p.tx, fz: p.tz }); }
}

test('something new to see or hear at least every 20 s, at 25 mph and at 45 mph', () => {
  for (const mph of [25, 45]) {
    const last = new Map(), news = [0];
    let end = 0;
    drive(mph * 0.44704, (t, s, p) => {
      end = t;
      for (const g of acts) if (Math.hypot(g.x - p.x, g.z - p.z) < SEEN_M && last.get(g.activity)?.id !== g.id) {
        // (new: not of a kind the player met in the last 40 s)
        if (!(t - (last.get(g.activity)?.t ?? -99) < 40)) news.push(t);
        last.set(g.activity, { id: g.id, t });
      }
    });
    const gaps = [...news.slice(1), end].map((t, i) => t - news[i]);
    assert.ok(Math.max(...gaps) <= 20, `${mph} mph: ${Math.max(...gaps).toFixed(1)} s with nothing new`);
  }
});

test('at least 8 kinds of acts and 5 kinds of live music before Pier 39, never the same music twice in a row', () => {
  const heard = [];
  const mix = createLiveMix(), kinds = new Set();
  drive(15, (t, s, p) => {
    for (const g of acts) if (Math.hypot(g.x - p.x, g.z - p.z) < SEEN_M) kinds.add(g.activity);
    const top = mix.step({ ...p, bands, dt: DT }).voices.sort((a, b) => b.level - a.level)[0];
    if (top?.level > 0.5 && heard.at(-1)?.id !== top.id) heard.push({ id: top.id, tune: top.tune });
  });
  assert.ok(kinds.size >= 8, [...kinds].join(', '));
  assert.ok(new Set(heard.map((h) => h.tune)).size >= 5, heard.map((h) => h.tune).join(', '));
  for (let i = 1; i < heard.length; i++) assert.notEqual(heard[i].tune, heard[i - 1].tune);
});

test('Bay FM steps back beside a band, and is back 3 s after it', () => {
  const mix = createLiveMix(), at = [{ id: 'a', tune: STYLES[Object.keys(STYLES)[0]], x: 12, z: 0 }], speed = 15;
  let low = 1, back = null;
  for (let t = -12; t < 14; t += DT) {
    const z = -speed * t, { radio } = mix.step({ x: 0, z, fx: 0, fz: -1, bands: at, dt: DT });
    if (t < -8) assert.ok(radio > 0.97, 'the radio plays as always far from a band');
    low = Math.min(low, radio);
    if (t > 0 && back === null && radio > 0.9) back = t;
  }
  assert.ok(low <= 0.35, 'at the band the radio is at ' + low.toFixed(2));
  // (the car has left the band 45 m behind after 3 s; the radio is back 3 s after that)
  assert.ok(back !== null && back <= 6, 'back after ' + back);
});

test('between two bands Bay FM has the air again: at least 35 % of the drive', () => {
  const mix = createLiveMix();
  let radioTime = 0, all = 0;
  drive(15, (t, s, p) => { all++; if (mix.step({ ...p, bands, dt: DT }).radio > 0.8) radioTime++; });
  assert.ok(radioTime / all > 0.35, (100 * radioTime / all).toFixed(0) + ' %');
  assert.ok(radioTime / all < 0.8, 'live music is heard for at least a fifth of the drive');
});

test('a band answers the car: it loses its beat when the car comes at it, and plays on', () => {
  const mix = createLiveMix(), b = { id: 'a', tune: 'brass', x: 0, z: 0 };
  let jolted = 0, on = null;
  for (let t = 0; t < 8; t += DT) {
    const x = Math.max(3, 60 - 12 * t), r = mix.step({ x, z: 0, fx: -1, fz: 0, speed: x > 3 ? 12 : 0, bands: [b], dt: DT });
    if (r.jolt) jolted++;
    if (jolted && t > 6.5) on = r.voices[0].level;
  }
  assert.equal(jolted, 1);
  assert.ok(on > 0.8);
  // a car that passes on the road does not stop the music
  const calm = createLiveMix();
  for (let t = -4; t < 4; t += DT) assert.ok(!calm.step({ x: 14, z: -15 * t, fx: 0, fz: -1, speed: 15, bands: [b], dt: DT }).jolt);
});

test('nothing stands on the road: every act keeps 0.4 m of sidewalk to every street', () => {
  const near = acts.filter((g) => { const n = route.nearest?.(g.x, g.z); return (n?.s ?? 0) < PIER_39; });
  assert.ok(near.length > 15);
  for (const g of near) for (const e of roads.edges) {
    if (e.tunnel) continue;
    const half = roadHalfWidth(e), at = (p) => (Array.isArray(p) ? [p[0], p.at(-1)] : [p.x, p.z]);
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = at(e.points[i - 1]), [bx, bz] = at(e.points[i]), dx = bx - ax, dz = bz - az;
      const k = Math.max(0, Math.min(1, ((g.x - ax) * dx + (g.z - az) * dz) / (dx * dx + dz * dz || 1)));
      assert.ok(Math.hypot(ax + dx * k - g.x, az + dz * k - g.z) - half > g.radius + 0.39, `${g.activity} at ${g.x}, ${g.z} is on ${e.name}`);
    }
  }
});

test('every band has its tune on file, small enough: all of them under 1.2 MB, and one step costs next to nothing', () => {
  const tunes = new Set(Object.values(STYLES));
  let bytes = 0;
  for (const tune of tunes) bytes += fs.statSync(new URL(`../assets/street-music/${tune}.mp3`, import.meta.url)).size;
  assert.ok(bytes < 1.2e6, bytes + ' bytes');
  const mix = createLiveMix(), t0 = performance.now();
  for (let i = 0; i < 20000; i++) mix.step({ x: i % 400, z: -i % 700, fx: 0, fz: -1, bands, dt: DT });
  assert.ok((performance.now() - t0) / 20000 < 0.05, 'ms a frame');
});

test('a band has the players its music needs, and they fit their place', () => {
  for (const activity of Object.keys(STYLES)) {
    const g = { id: 1, seed: 7, activity, x: 0, z: 0, heading: 0 }, ms = castGroup(g), spec = ACTIVITIES[activity];
    assert.ok(ms.length >= 8, activity);
    for (let t = 0; t < 50; t += 0.7) for (const m of spec.frame(g, t, ms).members) assert.ok(Math.hypot(m.x, m.z) < spec.radius + 0.6, `${activity} ${m.x} ${m.z}`);
  }
});
