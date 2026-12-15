import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderLib, Texture, TextureLoader } from 'three';
import { roadHalfWidth, sidewalkWidth } from '../../src/render/roads.ts';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { installNearCover } from './ground-cover.js';
import { BANK, BANK_WEST, GREAT_HIGHWAY_BANK_GLSL, bankCover, bankWest } from './great-highway-bank.mjs';
import { createCityMaterials } from './surface.js';

const LOWER = 'c8509000', UPPER = 'c6436101';

test('the bank covers the strip between the two roads and nothing outside its block', () => {
  for (const z of [3740, 3800, 3870]) {
    for (const west of [10, 14, 18, 22, 26]) {
      const t = (z - BANK.a[1]) / (BANK.b[1] - BANK.a[1]);
      const x = BANK.a[0] + t * (BANK.b[0] - BANK.a[0]) + BANK_WEST[0] * west, zz = z + BANK_WEST[1] * west;
      assert.ok(Math.abs(bankWest(x, zz) - west) < 0.3);
      assert.equal(bankCover(x, zz), 1, `full at ${west} m west, z ${z}`);
    }
  }
  // The review pose's camera stands on the Lower Great Highway and looks along it.
  assert.equal(bankCover(-10209.1, 3733.9), 0, 'camera, on the road');
  assert.equal(bankCover(-10206.56, 3758.53), 0, 'its target, on the road');
  for (const [x, z] of [[-10225, 3719], [-10225, 3891], [-10225, 3600], [-10225, 4000], [-10200, 3800], [-10245, 3800], [0, 0]]) {
    assert.equal(bankCover(x, z), 0, `nothing at ${x}, ${z}`);
  }
});

test('the bank stays off both roads, their sidewalk zones and their drawn walks', async t => {
  const { world, roads } = await loadRaceCity();
  const edges = new Map(roads.edges.map(e => [e.id, e]));
  const lower = edges.get(LOWER), upper = edges.get(UPPER);
  assert.ok(lower && upper);
  assert.ok(Math.hypot(lower.points[0][0] - BANK.a[0], lower.points[0][1] - BANK.a[1]) < 0.2
    || Math.hypot(lower.points.at(-1)[0] - BANK.a[0], lower.points.at(-1)[1] - BANK.a[1]) < 0.2, 'the frame is still on the road');
  // The ground cover's own pavement: roadway and sidewalk zone, both sides, every half metre along.
  let paved = 0;
  for (const edge of roads.edges) {
    const reach = roadHalfWidth(edge) + sidewalkWidth(edge);
    for (let i = 1; i < edge.points.length; i++) {
      const [ax, az] = edge.points[i - 1], [bx, bz] = edge.points[i];
      if (Math.max(az, bz) < 3700 || Math.min(az, bz) > 3910 || Math.max(ax, bx) < -10300 || Math.min(ax, bx) > -10150) continue;
      const len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let s = 0; s <= len; s += 0.5) {
        const x = ax + (bx - ax) * s / len, z = az + (bz - az) * s / len;
        // The Great Highway's 4 m zone is wider than its drawn walk; the bank climbs to the walk's back.
        const limit = edge.id === UPPER ? roadHalfWidth(edge) + 2.4 : reach;
        for (let w = -limit; w <= limit; w += 0.3) {
          assert.equal(bankCover(x + nx * w, z + nz * w), 0, `${edge.id} ${w.toFixed(1)} m off its centre at z ${z.toFixed(0)}`);
          paved++;
        }
      }
    }
  }
  assert.ok(paved > 20000);

  const segments = [];
  const curbs = createNeighborhoodCurbs(roads, world, { onAdd: chunk => segments.push(...chunk.segments) });
  t.after(() => curbs.dispose());
  for (let z = 3700; z <= 3910; z += 30) for (const x of [-10200, -10240]) curbs.prime({ x, z });
  const walks = { [LOWER]: 0, [UPPER]: 0 };
  for (const seg of segments) {
    if (!(seg.edge in walks)) continue;
    for (const p of [seg.a, seg.b]) {
      for (let w = 0; w <= p.width; w += 0.1) assert.equal(bankCover(p.x + p.nx * w, p.z + p.nz * w), 0, `${seg.edge} walk, ${w.toFixed(1)} m in`);
      walks[seg.edge]++;
    }
  }
  assert.ok(walks[LOWER] > 40 && walks[UPPER] > 40, JSON.stringify(walks));
});

test('the shader carries the same strip, on the ground only, with no new texture', t => {
  const n = v => v.toFixed(4);
  for (const v of [...BANK.a, ...BANK.west, ...BANK.z]) assert.ok(GREAT_HIGHWAY_BANK_GLSL.includes(n(v)), n(v));
  assert.doesNotMatch(GREAT_HIGHWAY_BANK_GLSL, /texture2D|uniform /);

  t.mock.method(TextureLoader.prototype, 'load', () => new Texture());
  const city = createCityMaterials();
  t.after(city.dispose);
  const before = city.shared.ground.customProgramCacheKey();
  installNearCover(city.shared.ground);
  assert.match(city.shared.ground.customProgramCacheKey(), /\|great-highway-bank:v1$/);
  assert.notEqual(city.shared.ground.customProgramCacheKey(), before);
  for (const m of [city.shared.ground, city.shared.road, city.shared.roadUv]) {
    const shader = { ...ShaderLib.standard, uniforms: {} };
    m.onBeforeCompile(shader, null);
    if (m === city.shared.ground) {
      assert.match(shader.fragmentShader, /float fcBank = fcGreatHighwayBank[\s\S]+float fcPaved =[\s\S]+fcBankTone\( diffuseColor\.rgb, fcBank, fcBankSand \)/);
      assert.equal(shader.fragmentShader.split('fcGreatHighwayBank(').length, 3, 'defined once, called once');
    } else assert.doesNotMatch(shader.fragmentShader, /fcGreatHighwayBank|fcBankGround|fcBankTone/);
  }
});
