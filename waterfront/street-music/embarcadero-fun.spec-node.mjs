// Is the first drive fun? The pass or fail tests of the Embarcadero, from the Ferry Building start to Pier 39 (owner,
// 2026-12-24: "the first like 10 minutes in Embarcadero Drive should be a lot more fun ... street performers ...
// farmers markets ... different types of music as you run by. So it's not just all Bay FM"). Written before the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { prepareWorld } from '../world.mjs';
import { pathPoint } from '../../src/sim/roads.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { placeGroups } from '../park-life/places.mjs';
import { TOWN } from '../park-life/town-places.mjs';
import { castGroup, ACTIVITIES } from '../park-life/activities.mjs';
import { createTrackLine } from '../embarcadero/track-line.mjs';
import { STYLES, bandsOf, createLiveMix, createStartle } from './bands.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(read(f));
const { route, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const FROM = 50, PIER_39 = 2280, SEEN_M = 45, DT = 1 / 60;
// (the people who fool around, silly.mjs, have their own tests)
const acts = placeGroups().filter((g) => g.act && !g.silly), bands = bandsOf(acts);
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
  const mix = createLiveMix(), startle = createStartle(), b = { id: 'a', tune: 'brass', x: 0, z: 0 };
  let jolted = 0, on = null;
  for (let t = 0; t < 8; t += DT) {
    const x = Math.max(3, 60 - 12 * t), r = mix.step({ x, z: 0, fx: -1, fz: 0, bands: [b], dt: DT });
    jolted += startle.step({ x, z: 0, fx: -1, fz: 0, speed: x > 3 ? 12 : 0 }, [b], DT).length;
    if (jolted && t > 6.5) on = r.voices[0].level;
  }
  assert.equal(jolted, 1);
  assert.ok(on > 0.8);
  // a car that passes on the road does not stop the music
  const calm = createStartle();
  for (let t = -4; t < 4; t += DT) assert.equal(calm.step({ x: 14, z: -15 * t, fx: 0, fz: -1, speed: 15 }, [b], DT).length, 0);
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

test('nobody stands on the streetcar bed or the median beside it, up to Pier 35', () => {
  const bed = createTrackLine(roads), wrong = [];
  for (const g of acts) {
    const at = bed.local(g.x, g.z);
    if (at && at.d > -g.radius && at.d < at.station.width + g.radius) wrong.push(`${g.activity} at ${g.x}, ${g.z}`);
  }
  assert.deepEqual(wrong, []);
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

// The tests of the task board (FOG-49, 2026-12-24)
test('Ferry Building to Fort Mason at 40 mph: something new to see or hear at least every 30 s', () => {
  const v = 40 * 0.44704, seen = new Set(), news = [FROM], FORT_MASON = 4674;
  for (let s = FROM; s < FORT_MASON; s += 1) { const p = pathPoint(route.path, s); for (const g of acts) if (!seen.has(g.id) && Math.hypot(g.x - p.x, g.z - p.z) < SEEN_M) { seen.add(g.id); news.push(s); } }
  const gaps = [...news.slice(1), FORT_MASON].map((s, i) => (s - news[i]) / v);
  assert.ok(Math.max(...gaps) <= 30, Math.max(...gaps).toFixed(1) + ' s');
});

test('a band is heard from 100 feet, louder as he comes near, from its own side; two sounds are never both at full level', () => {
  const mix = createLiveMix(), hear = (z, side = 12) => { let r; for (let i = 0; i < 300; i++) r = mix.step({ x: 0, z, fx: 0, fz: -1, bands: [{ id: 'a', tune: 'jazz', x: side, z: 0 }], dt: DT }); return r; };
  const far = hear(Math.sqrt(30.5 ** 2 - 144)), near = hear(0);
  assert.ok(far.voices[0].level > 0.3 && near.voices[0].level > far.voices[0].level + 0.2);
  assert.ok(far.radio < 0.6, 'the radio at 100 feet: ' + far.radio.toFixed(2));
  assert.ok(near.voices[0].pan > 0.2 && hear(0, -12).voices[0].pan < -0.2);
  const drive2 = createLiveMix();
  drive(15, (t, s, p) => {
    const { voices, radio } = drive2.step({ ...p, bands, dt: DT }), loud = [radio, ...voices.map((v) => v.level)].sort((a, b) => b - a);
    assert.ok(loud[0] < 0.75 || (loud[1] ?? 0) < 0.75, `at ${s.toFixed(0)} m: ${loud.map((l) => l.toFixed(2))}`);
  });
});

// "more fun things to especially like different boring parts" (owner, 2026-12-24): away from the waterfront too
test('26 places all over the city have live music and a second act near the street', () => {
  assert.ok(TOWN.length >= 26);
  const tunes = new Set();
  for (const { name, at: [x, z] } of TOWN) {
    const near = acts.filter((g) => Math.hypot(g.x - x, g.z - z) < 260), music = bandsOf(near);
    assert.ok(music.length >= 1 && near.length >= 2, `${name}: ${near.map((g) => g.activity)}`);
    for (const b of music) tunes.add(b.tune);
  }
  assert.ok(tunes.size >= 7, [...tunes].join(', '));
});

test('past Pier 39 the drive has at least 9 kinds of acts and 6 kinds of music, never the same twice in a row', () => {
  const s = (g) => route.nearest(g.x, g.z), rest = acts.filter((g) => { const n = s(g); return n.s > 2340 && n.dist < 45; }).sort((a, b) => s(a).s - s(b).s);
  assert.ok(new Set(rest.map((g) => g.activity)).size >= 9);
  const tunes = bandsOf(rest).map((b) => b.tune);
  assert.ok(new Set(tunes).size >= 6, tunes.join(', '));
  tunes.forEach((t, i) => i && assert.notEqual(t, tunes[i - 1]));
});

test('behind the loading photo no band is heard, and its music is not loaded: the files that the photo waits for go first', async () => {
  const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /streetMusic\?\.frame\(\{.* on: [^,]* && !photoHides\(\),/);
  // (the build takes in the tunes and their lengths as code)
  const hooks = registerHooks({ load: (url, context, next) => {
    const source = url.endsWith('.mp3?url') ? JSON.stringify(url.split('/').pop()) : url.endsWith('/lengths.json') ? fs.readFileSync(new URL(url), 'utf8') : null;
    return source === null ? next(url, context) : { format: 'module', shortCircuit: true, source: 'export default ' + source };
  } });
  const { createStreetMusic } = await import('./index.js').finally(() => hooks.deregister()), band = bands[0], asked = [], was = globalThis.fetch;
  const node = () => ({ gain: { value: 0, setTargetAtTime() {} }, connect: (next) => next }), ctx = { state: 'running', currentTime: 0, createGain: node, createDynamicsCompressor: node, createBiquadFilter: node };
  const music = createStreetMusic({ ctx, bus: node(), giveWay() {} }), at = { x: band.x + 5, z: band.z };
  const frame = (on) => music.frame({ listener: { ...at, fx: 0, fz: -1 }, mover: { ...at, heading: 0, speed: 0 }, life: { groups: acts }, on, dt: DT });
  globalThis.fetch = (url) => { asked.push(String(url)); return new Promise(() => {}); };
  try {
    for (let i = 0; i < 30; i++) frame(false);
    assert.deepEqual(asked, []);
    frame(true);
    assert.ok(asked.some((url) => url.includes(band.tune)), asked.join());
  } finally { globalThis.fetch = was; }
});
