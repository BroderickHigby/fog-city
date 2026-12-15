// Chestnut Street restaurant signs: the venue names stay as the city and the venues give them,
// the round Little Original Joe's sign is a closed can, and dusk lights signs, lamps and rooms
// part of the way to night while day and night keep their old values.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Builder } from '../marina-landmarks/geometry.js';
import { EVENING, JOES_SIGN, restaurantGlow, signBand } from './index.js';
import { RESTAURANT_SITES } from './sites.mjs';

test('the restaurant names and painted sign words are unchanged', () => {
  assert.deepEqual(RESTAURANT_SITES.map(s => [s.name, s.address]), [
    ['Little Original Joe’s', '2301 Chestnut Street'],
    ['Bar Darling', '2263 Chestnut Street'],
    ['Ristobar (former)', '2300 Chestnut Street'],
  ]);
  const source = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  for (const words of ["'Little'", "'O R I G I N A L'", "'Joe’s'", "textArt('Bar Darling'", "textArt('R I S T O B A R'",
    "textArt('RISTOBAR'", "textArt('mamanoko'", "'M A R I N A'", "'SUPERMARKET'"]) assert.ok(source.includes(words), words);
});

test('day and night keep their sign, lamp and room light; dusk sits most of the way to night', () => {
  const day = { litSign: .28, sign: .055, lamp: .45, interiors: .26 }, night = { litSign: 1, sign: .25, lamp: 1.6, interiors: .9 };
  for (const id of ['clear', 'morning', 'unknown']) assert.deepEqual(restaurantGlow(id), day, id);
  for (const id of ['night', 'blue-hour']) assert.deepEqual(restaurantGlow(id), night, id);
  const dusk = restaurantGlow('dusk'), fog = restaurantGlow('fog');
  for (const k of Object.keys(day)) {
    assert.ok(day[k] < fog[k] && fog[k] < dusk[k] && dusk[k] < night[k], k);
    assert.ok((dusk[k] - day[k]) / (night[k] - day[k]) >= .6, k);
  }
  assert.ok(Object.values(EVENING).every(t => t >= 0 && t <= 1));
});

test('the round sign band closes the can between its two painted faces and faces outward', () => {
  const batch = new Builder(), f = { point: (u, y, d) => [u, y, d] };
  signBand(batch, f, JOES_SIGN, [1, .8, .4]);
  assert.equal(batch.triangles, 2 * JOES_SIGN.segments);
  for (let i = 0; i < batch.p.length; i += 9) {
    const v = [0, 3, 6].map(k => batch.p.slice(i + k, i + k + 3));
    for (const [u, y, d] of v) {
      assert.ok(Math.abs(Math.hypot(u - JOES_SIGN.u, y - JOES_SIGN.y) - JOES_SIGN.radius) < 1e-9);
      assert.ok(Math.abs(Math.abs(d) - JOES_SIGN.half) < 1e-9);
    }
    const [a, b, c] = v, e1 = b.map((x, k) => x - a[k]), e2 = c.map((x, k) => x - a[k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const mid = [0, 1].map(k => (a[k] + b[k] + c[k]) / 3 - [JOES_SIGN.u, JOES_SIGN.y][k]);
    assert.ok(n[0] * mid[0] + n[1] * mid[1] > 0, 'band faces out');
  }
  // The painted disc (roundJoes: radius 0.46 of the 1.6 m face plus its rim stroke) ends at the band.
  assert.ok(Math.abs(.46 * 1.6 + 4 / 320 * 1.6 - JOES_SIGN.radius) < .01);
});
