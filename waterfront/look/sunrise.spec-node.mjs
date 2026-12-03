// LC_ALL=C node --test waterfront/look/sunrise.spec-node.mjs
// Trailer requests R5 (sunrise sky, low fog) and R6 (?day= for the sun model).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { applyDay, dayFromParams } from './day.js';
import { solarPosition, sunriseClock, utcOffsetFor } from './sun.js';
import { applySunrise, sunriseFromParams, lowFogFromParams, lowFogDepth, lowFogGlsl, installLowFog, SUNRISE, LOW_FOG } from './sunrise.js';
import { lookSettings } from './settings.js';
import { PRESETS } from '../art/presets.js';

const q = (s) => new URLSearchParams(s);
const fresh = () => structuredClone(PRESETS);

test('R6: ?day= picks the day; December under ?trailer; nothing changes without them', () => {
  assert.equal(dayFromParams(q('')), null);
  assert.equal(dayFromParams(q('day=172')), 172);
  assert.equal(dayFromParams(q('day=12-16')), 350);
  assert.equal(dayFromParams(q('trailer=cablecar-jump')), 350);
  assert.equal(dayFromParams(q('trailer=cablecar-jump&day=150')), 150);
  assert.equal(dayFromParams(q('day=400')), null);
  // normal play: the table's day 150, PDT, as before
  const s = lookSettings('high');
  const a = applyDay(fresh(), s.day), b = solarPosition({ day: 150, hours: 16.5 });
  assert.ok(Math.abs(a.clear.azimuth - b.azimuth) < 0.01 && a.clear.day === 150);
  // December at 07:45 PST: the sun rises in the east-southeast (about 120 degrees), behind the Ferry Building from the west
  const dec = applyDay(fresh(), s.day, { time: '07:45', dayOfYear: 350 });
  assert.ok(dec.clear.azimuth > 115 && dec.clear.azimuth < 128, JSON.stringify(dec.clear));
  assert.equal(utcOffsetFor(350), -8); assert.equal(utcOffsetFor(150), -7);
  const june = solarPosition({ day: 150, hours: sunriseClock(150, 1), utcOffset: -7 });
  assert.ok(june.azimuth < 70, 'late May sunrise bearing ' + june.azimuth.toFixed(1));
});

test('R5: ?sky=sunrise makes the clear weather a sunrise, sun 0.5 to 6 degrees, warm toward the sun', () => {
  assert.equal(sunriseFromParams(q('sky=sunrise')), true);
  assert.equal(sunriseFromParams(q('')), false);
  const p = fresh(), s = lookSettings('cinema');
  const clock = applySunrise(p, s.day, { dayOfYear: 350 });
  const day = applyDay(p, s.day, { dayOfYear: 350 });
  assert.match(clock, /^7:\d\d$/);
  assert.ok(day.clear.elevation >= 0.5 && day.clear.elevation <= 6, JSON.stringify(day.clear));
  assert.equal(p.clear.sky.horizonSun, SUNRISE.sky.horizonSun);
  const hex = (h) => parseInt(h.slice(1), 16);
  const warm = (h) => (hex(h) >> 16) - (hex(h) & 255);
  assert.ok(warm(p.clear.sky.horizonSun) > 100 && warm(p.clear.sky.zenith) < 0, 'warm horizon, blue zenith');
  assert.ok(warm(p.clear.sun.color) > 100);
  // a late ?time is held in the band
  const p2 = fresh(), s2 = lookSettings('cinema');
  applySunrise(p2, s2.day, { time: '10:00', dayOfYear: 350 });
  assert.equal(applyDay(p2, s2.day, { time: '10:00', dayOfYear: 350 }).clear.elevation, 6);
  // the shared table is not touched (lookSettings gives a copy)
  assert.equal(lookSettings('cinema').day.clear.time, '16:30');
});

test('R5: the low fog lies under 90 m, thins over its top, any weather; opt-in only', () => {
  assert.equal(lowFogFromParams(q('')), null);
  assert.equal(lowFogFromParams(q('lowFog=0')), null);
  assert.deepEqual(lowFogFromParams(q('lowFog=1')), { top: 90, soft: 35, density: LOW_FOG.density });
  assert.equal(lowFogFromParams(q('lowFog=120')).top, 120);
  const L = { top: 90, soft: 35 };
  // a street-level look 1 km along the ground: thick; the same 1 km at 150 m: none
  assert.ok(lowFogDepth(10, 10, 1000, L) === 1000);
  assert.equal(lowFogDepth(150, 150, 1000, L), 0);
  // from a drone at 300 m to the ground 500 m away: only the part of the ray under the top counts
  const down = lowFogDepth(300, 5, 500, L);
  assert.ok(down > 100 && down < 160, 'down ' + down.toFixed(1));
  // within the soft top the density falls off
  assert.ok(lowFogDepth(70, 70, 100, L) > lowFogDepth(80, 80, 100, L));
  // the shader text has the same numbers, and installs once onto the fog chunks
  const g = lowFogGlsl({ top: 90, soft: 35, density: 0.0016 });
  assert.match(g.parsFragment, /90\.00000/);
  const chunks = { fog_pars_vertex: 'A', fog_vertex: 'B', fog_pars_fragment: 'C', fog_fragment: 'D' };
  installLowFog({ top: 90, soft: 35, density: 0.0016 }, chunks);
  assert.ok(chunks.fog_fragment.startsWith('D') && chunks.fog_fragment.includes('lowFogAmount'));
  assert.ok(chunks.fog_vertex.includes('vLowFogRel'));
  installLowFog({ top: 50, soft: 10, density: 0.1 }, chunks);
  assert.equal(chunks.fog_fragment.split('lowFogAmount').length, 2, 'once');
  assert.ok(T.ShaderChunk.fog_fragment.includes('fogColor'), 'three still has its fog chunk to append to');
});
