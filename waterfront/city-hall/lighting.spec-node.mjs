// City Hall lighting and far tier: node --test waterfront/city-hall/lighting.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALT, FAR_FROM_M, FAR_TO_M, ROLE_LEVEL, SCHEMES, altColor, roleColor, schemeFor, useFarTier } from './lighting.mjs';

test('most nights are warm white; colours only on the listed days', () => {
  let warm = 0;
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= 28; d++) if (schemeFor(m, d) === 'warm') warm++;
  assert(warm / (12 * 28) > 0.85, `warm on ${warm} of ${12 * 28} days`);
  assert.equal(schemeFor(11, 30), 'warm');
  assert.equal(schemeFor(12, 20), 'holiday');
  assert.equal(schemeFor(7, 4), 'independence');
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) assert(schemeFor(m, d) in SCHEMES);
});

test('warm white keeps the photographed balance: upper walls brighter than the rusticated base', () => {
  const wall = roleColor('warm', 'wall'), base = roleColor('warm', 'base');
  assert(wall[0] > base[0] && wall[1] > base[1]);
  assert(wall[0] > wall[2], 'warm, not blue');
  for (const role of Object.keys(ROLE_LEVEL)) for (const v of roleColor('holiday', role)) assert(v >= 0 && v <= 1);
  assert.deepEqual(roleColor('no-such-scheme', 'wall'), roleColor('warm', 'wall'));
});

test('the night is brightest on the dome and the gilding, as photographed', () => {
  assert(ROLE_LEVEL.dome > ROLE_LEVEL.wall && ROLE_LEVEL.drum > ROLE_LEVEL.wall && ROLE_LEVEL.gold > ROLE_LEVEL.wall);
  assert(ROLE_LEVEL.base < ROLE_LEVEL.wall);
});

test('December alternates red and green bays; other nights the marked bays match the rest', () => {
  const red = roleColor('holiday', 'wall'), green = altColor('holiday', 'wall');
  assert(red[0] > red[1] * 3, 'the first bays red');
  assert(green[1] > green[0] * 3, 'every other bay green');
  for (const scheme of Object.keys(SCHEMES)) {
    if (ALT[scheme]?.wall) continue;
    assert.deepEqual(altColor(scheme, 'wall'), roleColor(scheme, 'wall'), scheme);
  }
  assert.deepEqual(altColor('warm', 'base'), roleColor('warm', 'base'));
});

test('the far tier swaps with hysteresis', () => {
  assert.equal(useFarTier(false, FAR_FROM_M - 1), false);
  assert.equal(useFarTier(false, FAR_FROM_M + 1), true);
  assert.equal(useFarTier(true, (FAR_FROM_M + FAR_TO_M) / 2), true);
  assert.equal(useFarTier(true, FAR_TO_M - 1), false);
  assert.equal(useFarTier(true, NaN), true);
});

test('the model names a role for every flood material, and the far tier exists', () => {
  const glb = (f) => {
    const b = readFileSync(new URL(`../../public/models/${f}`, import.meta.url));
    return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  };
  for (const f of ['city-hall.glb', 'city-hall_far.glb']) {
    const j = glb(f);
    const root = j.nodes[j.scenes[0].nodes[0]];
    const flood = root.extras.flood;
    const names = j.materials.map((m) => m.name).filter((n) => n.startsWith('light_tower_flood'));
    assert(names.length >= 4, f);
    for (const n of names) assert(flood[n] in ROLE_LEVEL, `${f} ${n}`);
  }
});
