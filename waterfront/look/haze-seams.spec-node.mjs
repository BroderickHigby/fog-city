// One air for every Medium/High custom fog (haze-seams): LC_ALL=C node --test waterfront/look/haze-seams.spec-node.mjs
//
// The scene fog (three's chunks, look/haze.js), the bay, the far land, the far city and the Golden Gate Bridge each
// mix their own air. These specs read each one's shader text as it is drawn and check that a sample ray gets the
// same numbers from all of them: the same layer, the same aerial perspective, the same fog.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import {
  HAZE_GLSL, AIR_GLSL, AIR_CLEAR_M, airAmount, waterAirAmount, fogAmount, hazeMean, writeHaze, patchWaterHaze, patchLandHaze,
  patchFogChunks,
} from './haze.js';
import { hazeLook, lookSettings, weatherLook } from './settings.js';
import { PRESETS } from '../art/presets.js';
import { resolvePreset } from '../atmosphere.js';
import { airAmount as farAirAmount, farHaze, landHaze, patchFarAirFragment } from '../far-city/air.mjs';
import { correctMarineDriveLandmark, syncBridgeAir } from '../marine-drive/render.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const src = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// ---- a small GLSL-to-JS reader for the scalar helpers, so the specs run the shader's own text
/** The text of `float name( ... ) { ... }` in a shader source (the first one), or null. */
function glslFunction(source, name) {
  const at = source.search(new RegExp(`float ${name}\\s*\\(`));
  if (at < 0) return null;
  let depth = 0, i = source.indexOf('{', at);
  for (let j = i; j < source.length; j++) {
    if (source[j] === '{') depth++;
    else if (source[j] === '}' && --depth === 0) return source.slice(at, j + 1);
  }
  return null;
}
const SWZ = { x: 0, y: 1, z: 2, w: 3 };
/** Compile a scalar GLSL function to JS (floats, vec4 arguments as arrays, a uniform array `wfHaze` in scope). */
function glslToJs(text, scope = {}) {
  const head = text.match(/^float (\w+)\s*\(([^)]*)\)/);
  const params = head[2].split(',').map((p) => p.trim().split(/\s+/).pop()).filter(Boolean);
  const body = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))
    .replace(/\b(float|vec4)\s+(\w+)\s*=/g, 'let $2 =')
    .replace(/\[\s*(\d+)\s*\]/g, '[$1]')
    .replace(/\.([xyzw])\b/g, (_, c) => `[${SWZ[c]}]`)
    .replace(/\b(exp|abs|sqrt)\(/g, 'Math.$1(');
  const lib = {
    max: Math.max, min: Math.min, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), mix: (a, b, t) => a + (b - a) * t,
    smoothstep: (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); },
    ...scope,
  };
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(lib), `return function (${params.join(', ')}) {${body}};`)(...Object.values(lib));
}
const vec4s = (u) => [0, 1, 2, 3, 4].map((i) => Array.from(u.slice(i * 4, i * 4 + 4)));

// ---- the users' shader text, as each is drawn on Medium and High
function users() {
  const land = patchLandHaze(src('../art/landforms.js'));
  const water = patchWaterHaze(src('../art/water.js'));
  // the far city: a far fragment with the far city's own edit, then the air (far-city/air.mjs)
  const farBase = `varying vec3 vFarWorld;\n#include <common>\nvoid main() {\n#include <tonemapping_fragment>\n#include <fog_fragment>\n}`;
  const fogged = patchFogChunks({ ...pristineFog }).fog_fragment;
  const far = patchFarAirFragment(farBase, fogged);
  // the bridge: its concrete (standInAir) and painted steel, as correctMarineDriveLandmark sets them up
  const concrete = new T.MeshStandardMaterial({ name: 'concrete_deck' });
  const steel = new T.MeshStandardMaterial({ name: 'paint_bridge_orange' });
  const model = new T.Group(); model.name = 'landmark:golden-gate-bridge';
  for (const m of [concrete, steel]) model.add(new T.Mesh(new T.BufferGeometry(), m));
  correctMarineDriveLandmark(model);
  const compile = (m) => {
    const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
    m.onBeforeCompile(shader);
    return shader;
  };
  return { land, water, far, concrete: compile(concrete), steel: compile(steel) };
}
const pristineFog = Object.freeze(Object.fromEntries(['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment'].map((k) => [k, T.ShaderChunk[k]])));

// the far land's air and the scene fog of a weather, as the game sets them
function weather(id) {
  const look = lookSettings('high');
  const l = { ...PRESETS[id].land, ...(look.day[id]?.land ?? {}) };
  const w = { ...PRESETS[id].water, ...(look.day[id]?.water ?? {}) };
  return {
    land: [l.visibility, l.hazeHeight, l.lowBoost, l.fogScale], waterHaze: w.haze,
    fog: resolvePreset(PRESETS[id]).fogDensity * weatherLook(look, id).haze, layer: hazeLook(id),
  };
}

test('every custom air carries the same function, declared once, with the same arguments', () => {
  const u = users();
  const air = glslFunction(AIR_GLSL, 'wfAirAmount');
  assert.ok(air && AIR_GLSL.includes(`${AIR_CLEAR_M.toFixed(1)}`));
  for (const [name, text] of [['land', u.land], ['far city', u.far], ['bridge concrete', u.concrete.fragmentShader], ['bridge steel', u.steel.fragmentShader]]) {
    assert.ok(text, `${name}: patched`);
    assert.equal(text.split('float wfAirAmount(').length, 2, `${name}: declared once`);
    assert.equal(glslFunction(text, 'wfAirAmount'), air, `${name}: the shared text`);
  }
  // the land: its distance, its height, the layer along the ray, its own air
  assert.ok(u.land.includes('float wfHazeM = wfHazeMean(cameraPosition.y, cameraPosition.y + vRel.y);\n  float ap = wfAirAmount(dist, vHeight, wfHazeM, uLandAir);'));
  assert.ok(u.land.includes('float fd = fogDensity * uLandAir.w * dist * wfHazeM;'), 'its share of the fog takes the same layer');
  // the far city: the same, read from the land's uniforms (far-city/air.mjs farAirUniforms)
  assert.ok(u.far.includes('wfAirAmount( fcDist, vFarWorld.y, fcLayer, fcFarAirA )'));
  assert.ok(u.far.includes('fcLayer = wfHazeMean( cameraPosition.y, vFarWorld.y );'));
  // the bridge: the fog chunk's own ray (the camera-to-fragment offset in world space), the land's air copied
  for (const s of [u.concrete, u.steel]) {
    assert.ok(s.fragmentShader.includes('wfAirAmount(length(vWfHazeRel), cameraPosition.y + vWfHazeRel.y,\n        wfHazeMean(cameraPosition.y, cameraPosition.y + vWfHazeRel.y), ggLand) * ggAir.y'));
    assert.ok(s.uniforms.ggLand && s.uniforms.ggAir && s.uniforms.ggHorizon);
    assert.ok(s.fragmentShader.indexOf('#ifdef WF_HAZE') > s.fragmentShader.indexOf('#include <fog_pars_fragment>'), 'read after the fog chunk defines it');
  }
  const land = { uHorizon: { value: new T.Vector3(0.4, 0.5, 0.6) }, uLandAir: { value: new T.Vector4(42000, 160, 0.8, 0.5) } };
  const out = { ggHorizon: { value: new T.Vector3() }, ggAir: { value: new T.Vector3() }, ggLand: { value: new T.Vector4() } };
  assert.deepEqual(syncBridgeAir(land, out).ggLand.value.toArray(), [42000, 160, 0.8, 0.5], 'the land\'s own numbers');
  // the bay: its own haze distance, along the same layer, in its air and its fog
  assert.ok(u.water.includes('float wfHazeM = wfHazeMean(cameraPosition.y, vWorld.y);\n  col = mix(col, fcAir(-V), 1.0 - exp(-dist * wfHazeM / uWater2.x));'));
  assert.ok(u.water.includes('dist * dist * wfHazeM * wfHazeM'));
  assert.equal(u.water.split('float wfHazeM =').length, 2);
  // the scene fog chunk and the patched custom shaders share one layer function
  const mean = glslFunction(HAZE_GLSL, 'wfHazeMean');
  for (const text of [u.land, u.water, patchFogChunks({ ...pristineFog }).fog_pars_fragment]) assert.equal(glslFunction(text, 'wfHazeMean'), mean);
  assert.ok(patchFogChunks({ ...pristineFog }).fog_pars_fragment.includes('#define WF_HAZE'), 'the flag the far city and bridge read');
});

test('a sample ray gets the same numbers from every user, and street views are as they were', () => {
  const air = glslToJs(glslFunction(AIR_GLSL, 'wfAirAmount'));
  const uniform = new Float32Array(20);
  const H = [[], [], [], [], []];   // the uniform array as the shader sees it (vec4s), filled per weather
  const F = glslToJs(glslFunction(HAZE_GLSL, 'wfHazeF'));
  const mean = glslToJs(glslFunction(HAZE_GLSL, 'wfHazeMean'), { wfHaze: H, wfHazeF: F });
  for (const id of ['morning', 'clear', 'dusk', 'blue-hour', 'fog']) {
    const w = weather(id);
    writeHaze(uniform, { layer: w.layer });
    vec4s(uniform).forEach((v, i) => { H[i] = v; });
    // camera heights: a street, Coit Tower's top, the bridge deck, a high air view; points: shore, ridge, tower top
    for (const camY of [2, 67, 155, 600]) {
      for (const [dist, h] of [[900, 0], [3000, 0], [5200, 40], [8000, 120], [12000, 300], [20000, 0]]) {
        const layer = mean(camY, h);
        near(layer, hazeMean(camY, h, w.layer), 2e-6, `${id}: the shader's layer is the CPU's`);
        const land = air(dist, h, layer, w.land);
        near(land, airAmount(dist, h, w.land, layer), 1e-9, `${id} ${camY}->${dist},${h}: land`);
        near(land, farAirAmount(dist, h, w.land, layer), 1e-12, `${id}: the far city is the land`);
        // a far hull beside the hill: the same air, and (the far city's knee) never clearer, along the same layer
        assert.ok(farHaze(dist, h, w.land, w.fog, 1, layer) >= landHaze(dist, h, w.land, w.fog, 1, layer) - 1e-12, `${id}: hull and hill`);
        if (layer === 1) {
          // a street view: nothing changed
          near(land, airAmount(dist, h, w.land), 0, 'street');
          near(waterAirAmount(dist, w.waterHaze, layer), 1 - Math.exp(-dist / w.waterHaze), 1e-12, 'street water');
        } else {
          // above the layer's floor the air thins: never more than before, and in step with the scene fog
          assert.ok(land <= airAmount(dist, h, w.land) + 1e-12 && layer < 1);
          assert.ok(fogAmount(w.fog, dist, layer) <= fogAmount(w.fog, dist, 1));
          assert.ok(waterAirAmount(dist, w.waterHaze, layer) < waterAirAmount(dist, w.waterHaze, 1));
        }
        assert.ok(Number.isFinite(land) && land >= 0 && land <= 1);
      }
    }
    // the marine fog has no layer: every user keeps its own tuned air
    if (id === 'fog') near(mean(600, 0), 1, 0, 'fog: no layer');
  }
  // the old land formula, exactly, when the layer is 1 (art/landforms.js before)
  const old = (d, h, L) => Math.min(1, Math.max(0, (1 - Math.exp(-Math.max(d - 1400, 0) / (L[0] * 0.5))) * (1 + L[2] * Math.exp(-Math.max(h, 0) / L[1]) * (d <= 1200 ? 0 : d >= 9000 ? 1 : ((t) => t * t * (3 - 2 * t))((d - 1200) / 7800)))));
  for (const d of [1000, 1500, 4000, 9000, 30000]) near(air(d, 50, 1, [42000, 160, 0.8, 0.5]), old(d, 50, [42000, 160, 0.8, 0.5]), 1e-12, `${d} m`);
  // guards: no NaN for zero visibility or haze height, a point under the sea, a zero layer
  for (const L of [[0, 0, 1, 1], [42000, 0, 0.8, 0.5]]) assert.ok(Number.isFinite(air(5000, -3, 0, L)) && Number.isFinite(air(5000, 10, 1, L)));
  for (const guard of ['/ max( land.y, 1.0 )', '/ max( 0.5 * land.x, 1.0 )']) assert.ok(AIR_GLSL.includes(guard), guard);
});

test('the bridge and the headland beside it stand in one air (morning, from the Ferry Building)', () => {
  // the Golden Gate's south tower is about 7.9 km off; mid-tower 120 m up. Before, the bridge took
  // 1 - exp(-d / visibility) and the hill beside it the land's air: half the haze at the same distance.
  const w = weather('morning'), d = 7900, h = 120;
  const layer = hazeMean(5, h, w.layer);
  const bridgeBefore = 1 - Math.exp(-d / w.land[0]);
  const hill = airAmount(d, h, w.land, layer);
  assert.ok(hill > 1.5 * bridgeBefore, `hill ${hill.toFixed(3)} vs bridge before ${bridgeBefore.toFixed(3)}`);
  // now the bridge is the hill (the same function and numbers: the first test)
  near(airAmount(d, h, w.land, layer), hill, 0, 'bridge');
});

test('the ambient occlusion fades with the same haze the scene fog takes (look/post.js)', async () => {
  const { createPost } = await import('./post.js');
  const { HAZE_UNIFORM, HAZE_LAYER_GLSL } = await import('./haze.js');
  const made = [];
  const renderer = { shadowMap: { type: T.PCFShadowMap, enabled: true }, capabilities: {}, setRenderTarget() {}, render(sc) { made.push(sc.children[0].material); } };
  const s = lookSettings('high');
  const post = createPost(renderer, () => s);
  post.resize(320, 200);
  // Coit Tower's top, looking down toward the Ferry Building
  const camera = new T.PerspectiveCamera(50, 1.6, 1, 30000);
  camera.position.set(-1045, 155, -735); camera.lookAt(-420, 40, 520); camera.updateMatrixWorld();
  post.finish(camera, 0.0002);
  const composite = made.at(-1);
  assert.equal(composite.uniforms.wfHaze, HAZE_UNIFORM, 'the one haze uniform every fogged material shares');
  assert.ok(composite.fragmentShader.includes(HAZE_LAYER_GLSL) && !composite.fragmentShader.includes('wfHazeColour'), 'the layer alone');
  assert.ok(!/pow\(uFinish\.w \* dist, 2\.0\)/.test(composite.fragmentShader), 'not the old depth-only fog');
  const [camY, ux, uy, uz] = composite.uniforms.uHazeView.value.toArray();
  near(camY, 155, 1e-9, 'camera height');
  // a world point, in view space: the pass's height offset is the world's, its length the ray
  const p = new T.Vector3(-300, 8, 900), vp = p.clone().applyMatrix4(camera.matrixWorldInverse);
  near(vp.x * ux + vp.y * uy + vp.z * uz, p.y - camY, 1e-6, 'height offset');
  near(vp.length(), p.distanceTo(camera.position), 1e-6, 'ray distance');
  // the fade's fog is the chunk's: the same density, ray and layer (look/haze.js hazeMean)
  const layer = hazeLook('morning');
  writeHaze(HAZE_UNIFORM.value, { layer });
  const fade = fogAmount(0.0002, vp.length(), hazeMean(camY, camY + (p.y - camY), layer));
  const chunk = fogAmount(0.0002, p.distanceTo(camera.position), hazeMean(camera.position.y, p.y, layer));
  near(fade, chunk, 1e-9, 'AO fade = scene fog');
  assert.ok(fade < fogAmount(0.0002, -vp.z), 'from the tower the old depth-only fade took more occlusion away than the haze does');
  HAZE_UNIFORM.value.fill(0);
});
