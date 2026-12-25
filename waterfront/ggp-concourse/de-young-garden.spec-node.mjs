// The de Young's front lawn (de-young-garden.js): where the palms, the sculpture and the stepping stones stand,
// and which materials take the lawn's bounce light.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { PALMS, PALM_TIER_M, BOUNCE, BOUNCE_MATERIALS, SCULPTURE_AT, STONES, fromModel, palmTierKey, addBounce } from './de-young-garden.js';
import { toLocal } from '../../src/geo/project.ts';

const doc = JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url), 'utf8'));
const entry = doc.landmarks.find((l) => l.id === 'de-young');
// de_young.py: the front wall is at z = -37.97, the forecourt paving reaches z = -47, the Pool of Enchantment
// is an oval round (-46, -59) (15 x 7.5 m, its planted berm 1.3 and 1.42 times that), the kerb of the park road
// is near z = -70.
const FRONT = -37.97, PAVING = -47, POOL = [-46, -59, 15 * 1.3, 7.5 * 1.42];
const inPool = (x, z, margin = 0) => ((x - POOL[0]) / (POOL[2] + margin)) ** 2 + ((z - POOL[1]) / (POOL[3] + margin)) ** 2 < 1;

test('the model frame of the lawn is the landmark placement', () => {
  const o = toLocal(entry.lat, entry.lon);
  assert.deepEqual(fromModel(0, 0), [o.x, o.z]);
  // -z of the model is the heading of the landmark (toward the Music Concourse)
  const h = (entry.headingDeg * Math.PI) / 180, [x, z] = fromModel(0, -10);
  assert.ok(Math.hypot(x - (o.x + 10 * Math.sin(h)), z - (o.z - 10 * Math.cos(h))) < 1e-9);
});

test('the date palms stand on the lawn with uneven spacing and height', () => {
  assert.ok(PALMS.length >= 9 && PALMS.length <= 14);
  const heights = PALMS.map((p) => p[2]);
  assert.ok(Math.min(...heights) >= 9 && Math.max(...heights) <= 14.5);
  assert.ok(new Set(heights).size >= PALMS.length - 2, 'heights repeat');
  for (const [x, z] of PALMS) {
    assert.ok(z < PAVING - 2.5 || x < -80, `palm on the forecourt at ${x}, ${z}`);
    assert.ok(z > -67, `palm at the kerb at ${x}, ${z}`);
    assert.ok(!inPool(x, z, 1.5), `palm in the pool at ${x}, ${z}`);
    assert.ok(x < -26 || x > -4 || z < -62, `palm on the entrance walk at ${x}, ${z}`);
  }
  const gaps = [];
  for (let i = 0; i < PALMS.length; i++) for (let j = i + 1; j < PALMS.length; j++) gaps.push(Math.hypot(PALMS[i][0] - PALMS[j][0], PALMS[i][1] - PALMS[j][1]));
  assert.ok(Math.min(...gaps) > 7, 'two palms closer than their crowns');
  // not a stiff row: the palms do not share one line or one spacing
  const zs = PALMS.map((p) => p[1]);
  assert.ok(Math.max(...zs) - Math.min(...zs) > 6);
});

test('each palm takes its tier from its own distance to the eye', () => {
  const [x, z] = fromModel(PALMS[0][0], PALMS[0][1]);
  const near = palmTierKey({ x, z });
  assert.equal(near.length, PALMS.length);
  assert.equal(near[0], '0');
  assert.ok(near.includes('1'), 'the far end of the lawn is beyond the near tier');
  assert.equal(palmTierKey({ x: x + 5000, z }), '2'.repeat(PALMS.length));
  assert.deepEqual([...PALM_TIER_M], [45, 260]);
});

test('the sculpture and the stepping stones are on the grass, clear of the palms and the pool', () => {
  assert.ok(SCULPTURE_AT[1] < PAVING - 3 && SCULPTURE_AT[1] > -66);
  assert.ok(!inPool(...SCULPTURE_AT, 2.4));
  for (const [x, z] of PALMS) assert.ok(Math.hypot(x - SCULPTURE_AT[0], z - SCULPTURE_AT[1]) > 5);
  assert.ok(STONES.length >= 10);
  for (let i = 0; i < STONES.length; i++) {
    const [x, z] = STONES[i];
    assert.ok(z <= PAVING - 0.4 && z >= -70.5, `stone ${i} off the lawn at ${z}`);
    assert.ok(!inPool(x, z), `stone ${i} in the pool`);
    assert.ok(Math.hypot(x - SCULPTURE_AT[0], z - SCULPTURE_AT[1]) > 2.6, `stone ${i} under the plinth`);
    for (const [px, pz] of PALMS) assert.ok(Math.hypot(x - px, z - pz) > 1.5, `stone ${i} at a palm`);
    if (i) assert.ok(Math.hypot(x - STONES[i - 1][0], z - STONES[i - 1][1]) > 1.2 && Math.hypot(x - STONES[i - 1][0], z - STONES[i - 1][1]) < 3.2, `stride at stone ${i}`);
  }
  assert.ok(FRONT > PAVING);
});

test('the lawn light goes on the copper and the glazing only, once, and into the shader', () => {
  const uniform = { value: new T.Color(0, 0, 0) };
  for (const name of ['de_young_copper', 'de_young_copper_soffit', 'de_young_copper_screen', 'light_office_glass', 'light_office_glass.002', 'light_office_glass.003', 'light_office_glass.004']) {
    assert.ok(BOUNCE_MATERIALS.includes(name));
    const m = new T.MeshStandardMaterial({ name });
    const before = m.customProgramCacheKey();
    assert.equal(addBounce(m, uniform), true);
    assert.equal(addBounce(m, uniform), false, 'added twice');
    assert.notEqual(m.customProgramCacheKey(), before);
    const shader = { uniforms: {}, fragmentShader: T.ShaderLib.standard.fragmentShader };
    m.onBeforeCompile(shader, null);
    assert.equal(shader.uniforms.dyBounce, uniform);
    assert.ok(shader.fragmentShader.includes('uniform vec3 dyBounce;'));
    assert.ok(shader.fragmentShader.includes('reflectedLight.indirectDiffuse += dyBounce * BRDF_Lambert( material.diffuseContribution )'));
    assert.ok(shader.fragmentShader.indexOf('dyBounce * BRDF_Lambert') > shader.fragmentShader.indexOf('#include <lights_fragment_end>'));
  }
  for (const name of ['de_young_copper_roof', 'de_young_skylight', 'de_young_paving', 'light_tower_flood.004', 'academy_glass'])
    assert.equal(addBounce(new T.MeshStandardMaterial({ name }), uniform), false, name);
  assert.equal(addBounce(null, uniform), false);
  // a fill, not a second sun: under a third of the clear afternoon's sun (3.4), warm, and red over green over blue
  assert.ok(BOUNCE[0] > BOUNCE[1] && BOUNCE[1] > BOUNCE[2] && BOUNCE[0] <= 0.8 && BOUNCE[2] >= 0.3);
});
