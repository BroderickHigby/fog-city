import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderLib, Texture, TextureLoader } from 'three';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { installNearCover } from './ground-cover.js';
import { bluffMargin } from './point-lobos.mjs';
import { createCityMaterials } from './surface.js';

test('Sutro Heights follows the back of the inner walk around Point Lobos Avenue', async t => {
  const { world, roads } = await loadRaceCity();
  const segments = [];
  const curbs = createNeighborhoodCurbs(roads, world, { onAdd: chunk => segments.push(...chunk.segments) });
  t.after(() => curbs.dispose());
  for (const [x,z] of [[-10558,1845], [-10420,1870], [-10410,2020]]) curbs.prime({ x,z });
  let checked = 0;
  for (const seg of segments) {
    if (seg.edge !== 'c10544000' || seg.side !== 1) continue;
    for (const p of [seg.a,seg.b]) {
      if (p.x >= -10385 || p.z >= 2038) continue;
      const distance = w => bluffMargin(p.x+p.nx*w, p.z+p.nz*w);
      assert.ok(distance(0) < -2);
      assert.ok(Math.abs(distance(p.width)) < .4);
      assert.ok(distance(p.width+1) > .6);
      checked++;
    }
  }
  assert.ok(checked > 300);
  assert.ok(bluffMargin(-10542,1861) > 7, 'the slope across from the taxi');
  assert.ok(bluffMargin(-10556,1846) < 0, 'taxi');
  assert.ok(bluffMargin(-10566,1837) < 0, 'stairs');
  assert.ok(bluffMargin(-10586,1706) < 0, 'baths');
});

test('the bluff is shaded on the ground before concrete joints and leaves road materials alone', t => {
  t.mock.method(TextureLoader.prototype, 'load', () => new Texture());
  const city = createCityMaterials();
  t.after(city.dispose);
  installNearCover(city.shared.ground);
  for (const m of [city.shared.ground,city.shared.road,city.shared.roadUv]) {
    const shader = { ...ShaderLib.standard, uniforms: {} };
    m.onBeforeCompile(shader, null);
    if (m === city.shared.ground) {
      assert.match(shader.fragmentShader, /float fcBluff = fcPointLobos[\s\S]+float fcPaved =/);
    } else assert.doesNotMatch(shader.fragmentShader, /fcPointLobos/);
  }
});
