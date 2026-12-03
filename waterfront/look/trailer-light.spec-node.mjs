// LC_ALL=C node --test waterfront/look/trailer-light.spec-node.mjs
// Trailer request D: the cable car scene's own light, by URL only.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { trailerLightFromParams, trailerSettings, trailerSunrise, softShadowChunk } from './trailer-light.js';
import { applySunrise } from './sunrise.js';
import { applyDay } from './day.js';
import { lookSettings } from './settings.js';
import { PRESETS } from '../art/presets.js';

const q = (s) => new URLSearchParams(s);

test('only ?trailer=california-jump has a profile; trailerLight=0 turns it off', () => {
  assert.equal(trailerLightFromParams(q('')), null);
  assert.equal(trailerLightFromParams(q('quality=cinema&sky=sunrise')), null);
  assert.equal(trailerLightFromParams(q('trailer=cablecar-jump')), null);
  assert.equal(trailerLightFromParams(q('trailer=california-jump&trailerLight=0')), null);
  assert.equal(trailerLightFromParams(q('trailer=california-jump')).id, 'california-jump');
});

test('settings: finer, softer, lighter shadow; more fill; less cool grade; the table is not changed', () => {
  const base = lookSettings('cinema');
  const s = trailerSettings(base, trailerLightFromParams(q('trailer=california-jump')));
  assert.ok(s.shadow.mapSize > base.shadow.mapSize && s.shadow.radius > base.shadow.radius);
  assert.ok(s.shadow.intensity < base.shadow.intensity && s.shadow.distance >= 300);
  assert.ok(s.weather.clear.hemi > base.weather.clear.hemi && s.weather.morning.hemi === base.weather.morning.hemi);
  assert.ok(s.cinema.film.split < base.cinema.film.split);
  assert.equal(s.shadowTaps, 16);
  assert.deepEqual(lookSettings('cinema'), base);
  assert.equal(lookSettings('high').shadow.mapSize, 3072);
});

test('sunrise: the sun 8.5 degrees up on 16 December, warmer; the shared presets copy is the only one changed', () => {
  const p = structuredClone(PRESETS), s = lookSettings('cinema');
  applySunrise(p, s.day, { dayOfYear: 350 });
  const clock = trailerSunrise(p, s.day, trailerLightFromParams(q('trailer=california-jump')), { dayOfYear: 350 });
  assert.match(clock, /^8:\d\d$/);
  const day = applyDay(p, s.day, { dayOfYear: 350 });
  assert.ok(day.clear.elevation > 8 && day.clear.elevation < 9.5, JSON.stringify(day.clear));
  assert.equal(p.clear.__lookSun.color, '#ffa060');
  // ?time wins
  const p2 = structuredClone(PRESETS), s2 = lookSettings('cinema');
  applySunrise(p2, s2.day, { dayOfYear: 350 });
  assert.equal(trailerSunrise(p2, s2.day, trailerLightFromParams(q('trailer=california-jump')), { time: '08:10', dayOfYear: 350 }), '08:10');
});

test('soft shadow chunk: 5 PCF taps become N in a loop', () => {
  const src = T.ShaderChunk.shadowmap_pars_fragment;
  const out = softShadowChunk(src, 16);
  assert.notEqual(out, src);
  assert.match(out, /vogelDiskSample\( i, 16, phi \)/);
  assert.ok(out.includes('return mix( 1.0, shadow, shadowIntensity );'));
});

test('focus blur at 4K: the profile asks for the half-size gather with more taps; the blur size and the table stay', () => {
  const base = lookSettings('cinema');
  const s = trailerSettings(base, trailerLightFromParams(q('trailer=california-jump')));
  assert.equal(s.cinema.dof.half, true);
  assert.ok(s.cinema.dof.taps > base.cinema.dof.taps);
  assert.equal(s.cinema.dof.maxPx, base.cinema.dof.maxPx);
  assert.equal(base.cinema.dof.half, undefined);
  assert.equal(trailerSettings(base, null).cinema.dof.half, undefined);
});

test('drift-takes-2: the Ferry Building takes are two thirds of a stop darker; by preset or by &trailerLight=ferry', () => {
  for (const qs of ['trailer=race-start-ferry', 'trailer=drift-ferry', 'trailer=rig&trailerLight=ferry']) {
    const p = trailerLightFromParams(q(qs));
    assert.equal(p.id, 'ferry', qs);
    assert.ok(Math.abs(Math.log2(p.exposure) + 2 / 3) < .01, qs);
  }
  assert.equal(trailerLightFromParams(q('trailer=drift-ferry&trailerLight=0')), null);
  assert.equal(trailerLightFromParams(q('trailer=drift-coit')), null);
  const base = lookSettings('cinema');
  const s = trailerSettings(base, trailerLightFromParams(q('trailer=drift-ferry')));
  assert.equal(s.exposure, .63);
  assert.deepEqual(s.shadow, { ...base.shadow, maxDistance: Math.max(base.shadow.maxDistance ?? 0, base.shadow.distance) });
  assert.equal(base.exposure, undefined);
});
