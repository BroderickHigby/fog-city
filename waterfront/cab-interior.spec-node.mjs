import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import {
  CABIN_MODEL, CABIN_PROGRAM, CABIN_SCREEN_UV, CABIN_SURFACES, DISPLAY_TEXEL,
  cabinDisplayMaterial, cabinShader, finishCabinMaterial, finishCabinSurfaces, grainSeen, microShadow,
} from './cab-interior.js';

const count = (text, part) => text.split(part).length - 1;
const glbJson = (url) => {
  const glb = readFileSync(new URL(url, import.meta.url));
  return JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
};

test('every anchor of the cabin hook is in three\'s standard material shader exactly once', () => {
  const { vertex, fragment } = cabinShader();
  for (const anchor of Object.keys(vertex)) assert.equal(count(T.ShaderLib.standard.vertexShader, anchor), 1, anchor);
  for (const anchor of Object.keys(fragment)) assert.equal(count(T.ShaderLib.standard.fragmentShader, anchor), 1, anchor);
});

test('the hook patches each anchor once, keeps its own uniforms per material and shares one program', () => {
  const materials = ['interior', 'upholstery'].map((name) => new T.MeshStandardMaterial({ name }));
  const shaders = materials.map((material) => {
    finishCabinMaterial(material, material.name);
    const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader);
    return shader;
  });
  const { vertex, fragment } = cabinShader();
  for (const shader of shaders) {
    for (const [anchor, add] of Object.entries(vertex)) assert.equal(count(shader.vertexShader, anchor + '\n' + add), 1);
    for (const [anchor, add] of Object.entries(fragment)) assert.equal(count(shader.fragmentShader, anchor + '\n' + add), 1);
    // The lights use the cabin's direct-light function (micro-shadowing and sheen), defined after three's own.
    const f = shader.fragmentShader;
    assert.ok(f.indexOf('#define RE_Direct RE_Direct_FcCabin') > f.indexOf('#include <lights_physical_pars_fragment>'));
    assert.ok(f.indexOf('#define RE_Direct RE_Direct_FcCabin') < f.indexOf('#include <lights_fragment_begin>'));
    // Grain and roughness are set before the lights read them.
    assert.ok(f.indexOf('fcCabRoughExtra = ') < f.indexOf('material.roughness = min( sqrt('));
    assert.ok(f.indexOf('material.roughness = min( sqrt(') < f.indexOf('#include <lights_fragment_begin>'));
    assert.deepEqual(Object.keys(shader.uniforms).sort(), ['fcCabA', 'fcCabB', 'fcCabScreen']);
  }
  // Same source for both, so the same program: only the uniform values differ.
  assert.equal(shaders[0].fragmentShader, shaders[1].fragmentShader);
  assert.equal(shaders[0].vertexShader, shaders[1].vertexShader);
  assert.deepEqual(materials.map((m) => m.customProgramCacheKey()), [CABIN_PROGRAM, CABIN_PROGRAM]);
  assert.notEqual(shaders[0].uniforms.fcCabA, shaders[1].uniforms.fcCabA);
  // Only the plastics carry the screen; only the leather carries the sheen.
  assert.equal(shaders[0].uniforms.fcCabB.value.y, CABIN_SURFACES.interior.screen);
  assert.equal(shaders[1].uniforms.fcCabB.value.y, 0);
  assert.equal(shaders[0].uniforms.fcCabA.value.w, 0);
  assert.ok(shaders[1].uniforms.fcCabA.value.w > 0);
});

test('the shader takes no derivative inside a branch and guards its divisions, roots and normalisations', () => {
  const { fragment } = cabinShader();
  const grain = fragment['#include <normal_fragment_maps>'];
  assert.ok(grain.indexOf('fwidth(') < grain.indexOf('if ('), 'fwidth before any branch');
  assert.equal(count(grain, 'fwidth('), 1);
  const all = Object.values(fragment).join('\n').replace(/\/\/.*$/gm, '');
  for (const name of ['dFdx', 'dFdy']) assert.equal(count(all, name), 0);
  // every division is by a max() or a positive constant; inversesqrt and pow of guarded arguments
  for (const [, divisor] of all.matchAll(/\/\s*([^\s;),]+)/g)) assert.match(divisor, /^(max\(|\(|2\.0|1\.0|PI)/, divisor);
  assert.match(all, /inversesqrt\( max\(/);
  assert.match(all, /pow\( sin2h/);
  assert.match(all, /sin2h = max\(/);
  // no loops, no discard
  assert.doesNotMatch(all, /\bfor\s*\(|\bwhile\s*\(|\bdiscard\b/);
});

test('micro-shadowing leaves open surfaces alone and darkens only occluded ones', () => {
  for (let i = 0; i <= 10; i++) {
    const nl = i / 10;
    assert.equal(microShadow(nl, 1), 1);
    assert.equal(microShadow(nl, 0.2, 0), 1);
    let last = 0;
    for (let k = 0; k <= 10; k++) {
      const m = microShadow(nl, k / 10, 0.8);
      assert.ok(m >= last - 1e-12 && m >= 0 && m <= 1);
      last = m;
    }
  }
  // a closed cavity under grazing light gets none; the same cavity lit square-on keeps part
  assert.equal(microShadow(0.2, 0), 0);
  assert.ok(microShadow(1, 0.4) > 0);
});

test('grain is drawn only where a cell covers a few pixels', () => {
  assert.equal(grainSeen(0.5), 0);
  assert.equal(grainSeen(1.5), 0);
  assert.equal(grainSeen(4), 1);
  assert.equal(grainSeen(40), 1);
  for (let p = 1; p < 6; p += 0.25) assert.ok(grainSeen(p + 0.25) >= grainSeen(p));
  // the cabin's own grain sizes: under 3 mm, so from the chase camera (5 m and more) it is only roughness
  for (const { grain } of Object.values(CABIN_SURFACES).filter((s) => s.grain[0] > 0)) {
    assert.ok(1 / grain[0] < 0.003 && 1 / grain[0] > 0.0008);
    const pixelAt5m = 5 * 2 * Math.tan((56 / 2) * Math.PI / 180) / 900;
    assert.equal(grainSeen(1 / (grain[0] * pixelAt5m)), 0);
  }
});

test('the crossover carries the two cabin materials on one textured atlas, and the screen lies inside it', () => {
  const json = glbJson('./assets/cab/cab-cross-open-web.glb');
  const cab = json.nodes.find((n) => n.name === 'cab');
  assert.equal(cab.extras.fcModel, CABIN_MODEL);
  const [interior, upholstery] = ['interior', 'upholstery'].map((name) => json.materials.find((m) => m.name === name));
  for (const m of [interior, upholstery]) {
    assert.ok(m.pbrMetallicRoughness.baseColorTexture && m.normalTexture && m.occlusionTexture, m.name);
    assert.equal(m.occlusionTexture.index, m.pbrMetallicRoughness.metallicRoughnessTexture.index, 'ORM atlas');
  }
  assert.equal(interior.pbrMetallicRoughness.baseColorTexture.index, upholstery.pbrMetallicRoughness.baseColorTexture.index);
  const [u0, v0, u1, v1] = CABIN_SCREEN_UV;
  assert.ok(u0 > 0 && v0 > 0 && u1 < 1 && v1 < 1 && u1 - u0 > 0.1 && v1 - v0 > 0.03 && (u1 - u0) / (v1 - v0) > 3);
});

function fakeCab(fcModel, { maps = true } = {}) {
  const root = new T.Group();
  const cab = new T.Group();
  cab.name = 'cab';
  cab.userData.fcModel = fcModel;
  root.add(cab);
  const texture = new T.Texture();
  for (const name of ['interior', 'upholstery', 'paint', 'tyre']) {
    const material = new T.MeshStandardMaterial({ name, ...(maps ? { map: texture, normalMap: texture, aoMap: texture } : {}) });
    cab.add(new T.Mesh(new T.BufferGeometry(), material), new T.Mesh(new T.BufferGeometry(), material));
  }
  return root;
}

test('only the crossover\'s textured cabin materials are hooked, and never on Low', () => {
  const crossover = fakeCab(CABIN_MODEL);
  assert.deepEqual([...finishCabinSurfaces(crossover, 'medium').keys()].sort(), ['interior', 'upholstery']);
  const hooked = new Set();
  crossover.traverse((o) => { if (o.isMesh && o.material.userData.cabin) hooked.add(o.material.name); });
  assert.deepEqual([...hooked].sort(), ['interior', 'upholstery']);
  for (const [model, level, options] of [[CABIN_MODEL, 'low', {}], ['waterfront-cab', 'high', {}], ['waterfront-sports-car', 'high', {}], [CABIN_MODEL, 'high', { maps: false }]]) {
    const root = fakeCab(model, options);
    assert.equal(finishCabinSurfaces(root, level).size, 0, model + ' ' + level);
    root.traverse((o) => { if (o.isMesh) { assert.equal(o.material.onBeforeCompile, T.Material.prototype.onBeforeCompile); assert.equal(o.material.userData.cabin, undefined); } });
  }
  assert.equal(finishCabinSurfaces(null, 'high').size, 0);
});

test('the display planes are lit glass on the cabin program: same maps, a flat atlas spot, the whole picture', () => {
  const crossover = fakeCab(CABIN_MODEL);
  const interior = finishCabinSurfaces(crossover, 'high').get('interior');
  const canvas = new T.Texture();
  const geometry = new T.PlaneGeometry(0.34, 0.108);
  const before = Array.from(geometry.attributes.uv.array);
  const display = cabinDisplayMaterial(interior, canvas, geometry);
  assert.equal(display.customProgramCacheKey(), CABIN_PROGRAM);
  for (const key of ['normalMap', 'aoMap', 'roughnessMap', 'metalnessMap', 'side', 'transparent', 'vertexColors', 'fog', 'toneMapped'])
    assert.equal(display[key], interior[key], key);
  assert.equal(display.map, canvas);
  assert.notEqual(interior.map, canvas);
  assert.equal(interior.userData.cabin.kind, 'interior');
  const { fcCabA, fcCabB, fcCabScreen } = display.userData.cabin.uniforms;
  assert.deepEqual([fcCabA.value.x, fcCabA.value.w, fcCabB.value.x], [0, 0, 0]);
  assert.ok(fcCabB.value.y > 0 && fcCabScreen.value.x < 0 && fcCabScreen.value.z > 1);
  // the plane's uv sits within one texel of the flat spot, and the picture's transform maps it back to 0..1
  canvas.updateMatrix();
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    assert.ok(Math.abs(uv.getX(i) - DISPLAY_TEXEL[0]) <= 1 / 2048 && Math.abs(uv.getY(i) - DISPLAY_TEXEL[1]) <= 1 / 2048);
    const back = new T.Vector2(uv.getX(i), uv.getY(i)).applyMatrix3(canvas.matrix);
    assert.ok(Math.abs(back.x - before[2 * i]) < 1e-6 && Math.abs(back.y - before[2 * i + 1]) < 1e-6);
  }
  // the spot is on the centre screen's glass in the atlas
  const [u0, v0, u1, v1] = CABIN_SCREEN_UV;
  assert.ok(DISPLAY_TEXEL[0] > u0 + 0.01 && DISPLAY_TEXEL[0] < u1 - 0.01 && DISPLAY_TEXEL[1] > v0 + 0.01 && DISPLAY_TEXEL[1] < v1 - 0.01);
});
