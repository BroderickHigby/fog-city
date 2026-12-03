// The taxi under the stunt layer (stunt-taxi.mjs) and the landing tunes of stunt-fx.js (stunt verdict 1, notes 1 to 3).
// A flight like the S08 jump's: 48 m/s up a 5 % climb, 1.42 s of air (the game's height is kept, so is the air time).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createTaxiStunt, TAXI_STUNT } from './stunt-taxi.mjs';
import { stuntParticles, STUNT_FX } from './stunt-fx.js';
import { STUNT_LAYER } from './stunt.mjs';

const DEG = Math.PI / 180, slope = 0.05, v = 48, T = 1.42, ta = 1.0;
const ground = (x, z) => -z * slope;
const vy0 = (T * 9.81) / 2 + slope * v;
function fly(fps = 120) {
  const S = createTaxiStunt({ ground }), out = [];
  for (let f = 0; f < fps * 4; f++) {
    const t = f / fps, s = t - ta, z = -v * t;
    let y = ground(0, z), vy = 0, grounded = true;
    if (s > 0 && s < T) { y = ground(0, -v * ta) + vy0 * s - (9.81 * s * s) / 2; vy = vy0 - 9.81 * s; grounded = false; }
    out.push({ t, y, g: ground(0, z), st: S.update(t, { x: 0, y, z, heading: 0, pitch: Math.atan(slope), speed: v, vy, grounded }) });
  }
  return { S, out };
}

test('the taxi: drawn by the game on the road; in the air the game height, the nose drops, the wheels hang', () => {
  const { out } = fly();
  assert.ok(out.filter((q) => q.t < ta).every((q) => q.st === null), 'road: the game draws it');
  const air = out.filter((q) => q.st?.air);
  assert.ok(air.length > 1.2 * 120, 'air frames ' + air.length);
  for (const q of air) assert.equal(q.st.y, q.y, 'the game height in the air (the air time and the clearance stay)');
  const late = air.filter((q) => q.t > ta + 0.2);
  for (const q of late) assert.ok(q.st.wheels.every((w) => Math.abs(w + STUNT_LAYER.droop) < 1e-9), 'full droop');
  const drop = (air[0].st.pitch - air[air.length - 1].st.pitch) / DEG;
  assert.ok(drop > 3 && drop < 10, 'nose drop ' + drop.toFixed(1));
});

test('the taxi lands front wheels first, the springs to the stops, one or two smaller bounces, then settles', () => {
  const { S, out } = fly();
  const ev = S.events(), touches = ev.filter((e) => e.kind === 'touch');
  assert.ok(touches.length >= 4);
  assert.ok(touches[0].corner < 2 && touches[1].corner < 2, 'front first: ' + touches.map((e) => e.corner).join(','));
  const land = S.landing();
  assert.ok(land && Math.abs(land.t - (ta + T)) < 0.08, 'touch near the game landing ' + land?.t);
  const after = out.filter((q) => q.st && !q.st.air && q.t > land.t);
  assert.ok(after.some((q) => q.st.wheels.slice(0, 2).every((w) => w >= STUNT_LAYER.bump - 1e-6)), 'front to the stops');
  // (the body's height over the road: below ride height (compressed), then up past it, smaller each time)
  const rel = after.map((q) => q.st.y - q.g);
  const peaks = [];
  for (let i = 1; i < rel.length - 1; i++) if (rel[i] > rel[i - 1] && rel[i] >= rel[i + 1] && rel[i] > 0.008) peaks.push(rel[i]);
  assert.ok(peaks.length >= 1 && peaks.length <= 3, 'bounces ' + peaks.map((p) => p.toFixed(3)));
  for (let i = 1; i < peaks.length; i++) assert.ok(peaks[i] < peaks[i - 1], 'each smaller');
  assert.ok(Math.min(...rel) < -0.08, 'compression ' + Math.min(...rel).toFixed(3));
  assert.ok(Math.abs(rel[rel.length - 1]) < 0.02, 'settled');
  assert.ok(ev.some((e) => e.kind === 'floor' || e.kind === 'scrape'), 'a hard landing: the floor');
  assert.ok(TAXI_STUNT.land > 0);
});

test('landing tunes: low soft dust, half the amount; sparks bright, short, thrown back and up', () => {
  const { S } = fly();
  const events = S.events().filter((e) => e.kind !== 'off');
  const land = stuntParticles(events, { heading: () => 0, speedOf: () => v, dust: 'land' }), wreck = stuntParticles(events, { heading: () => 0, speedOf: () => v });
  assert.ok(land.puffs.length > 0 && land.puffs.length * 2 <= wreck.puffs.length, `puffs ${land.puffs.length} / ${wreck.puffs.length}`);
  const touch = events.find((e) => e.kind === 'touch' && e.speed >= STUNT_FX.land.least);
  for (const p of land.puffs) {
    assert.ok(p.shape <= 1 && Math.abs(p.rot) < 0.15 && p.s0 >= 0.6 && p.vy < 0.2 && p.up <= 0.06, 'one low soft puff');
    assert.ok(p.s1 * 0.36 + p.s1 / 2 < 1.3, 'at wheel height');
  }
  assert.ok(land.puffs.some((p) => Math.abs(p.t0 - touch.t) < 0.015), 'born in the contact frame');
  assert.ok(land.sparks.length > 0, 'sparks');
  for (const s of land.sparks) {
    assert.ok(s.life >= 0.2 && s.life <= 0.4, 'life ' + s.life);
    assert.ok(s.v[1] >= STUNT_FX.sparks.up[0], 'thrown up');
    assert.ok(-s.v[2] < v * 0.75, 'thrown back from the car (slower than it)');
  }
  assert.ok(Math.max(...STUNT_FX.sparks.hot) > 1, 'over the bloom threshold');
  // (yellow-orange, not white flakes: red over green over blue, blue well under; thin streaks stretched along their flight)
  const [r, g, b] = STUNT_FX.sparks.hot;
  assert.ok(r > g && g > b && b < 0.2 * r, 'yellow-orange head');
  assert.ok(STUNT_FX.sparks.width <= 0.01 && STUNT_FX.sparks.trail >= 0.05, 'thin and stretched');
});

test('scope: the taxi stunt only behind &stunt=1 in the California preset', () => {
  const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(src('../../california-jump/index.js'), /stuntAll \? createTaxiStuntView/);
  assert.doesNotMatch(src('../../main.js'), /trailer\/stunt\//);
});
