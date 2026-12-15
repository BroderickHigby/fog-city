import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as T from 'three';
import { installFog } from '../../src/render/materials.ts';
import { solarPosition } from '../look/sun.js';
import { FERRY_STONE, FERRY_STONE_KEY, STONE_CHROMA, STONE_MAX_ALBEDO, calibrate, ferryStone, patchStoneShader, stoneAlbedo, stoneHash, stoneTone, towerFillShare } from './ferry-stone.mjs';
import { ferryTransform } from './plan.mjs';

installFog(); // the game's global hook: fog chunks and the shared uniforms on every material

const LUMA = [0.2126, 0.7152, 0.0722];
const luma = (c) => c.reduce((s, v, i) => s + v * LUMA[i], 0);
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} vs ${b}`);

test('every stone part is one calibrated buff sandstone, in the authored lightness order', () => {
  const wings = 0.4402; // the reference: the wings' photographic ashlar (colusa-stone), left as authored
  for (const name of Object.keys(FERRY_STONE)) {
    const albedo = stoneAlbedo(name), lum = luma(albedo);
    for (let i = 0; i < 3; i++) near(albedo[i] / lum, STONE_CHROMA[i] / luma(STONE_CHROMA), 0.03, `${name} chroma ${i}`);
    assert.ok(albedo.every((v) => v > 0 && v < 0.6), `${name} albedo is physical`);
    const [gain, toChroma] = FERRY_STONE[name].cal;
    assert.ok(gain > 0.8 && gain < 2.6 && toChroma > 0.5 && toChroma <= 1, `${name} calibration`);
  }
  // Walls and portico within a tenth of the wings; dressed limestone lighter than its ashlar; tower darker.
  for (const name of ['sandstone', 'sandstone_trim', 'west_portico_ashlar']) near(luma(stoneAlbedo(name)), wings, 0.045, name);
  assert.ok(luma(stoneAlbedo('west_portico_dressed_limestone')) > luma(stoneAlbedo('west_portico_ashlar')));
  assert.ok(luma(stoneAlbedo('tower_sandstone')) < luma(stoneAlbedo('sandstone')));
  // The two shade photographs come up to the tower's own stone (they were 0.14, half of it).
  for (const name of ['clock-surround', 'tower-arcade-band']) near(luma(stoneAlbedo(name)), luma(stoneAlbedo('tower_sandstone')), 0.002, name);
  // The sheltered portico stays as dark as authored (only its hue moves).
  near(luma(stoneAlbedo('west_portico_sheltered_stone')), 0.0602, 0.0005);
  // Only the tower and its photographs take the daylight fill.
  assert.deepEqual(Object.keys(FERRY_STONE).filter((n) => FERRY_STONE[n].fill).sort(),
    ['clock-surround', 'tower-arcade-band', 'tower_sandstone', 'tower_sandstone_trim']);
});

test('a photograph is exposed up without its highlights passing white plaster or its shadows going gold', () => {
  const white = calibrate('clock-surround', [0.6, 0.6, 0.62]);
  assert.ok(white.every((v) => v <= STONE_MAX_ALBEDO));
  const shadow = calibrate('tower-arcade-band', [0.0658, 0.0595, 0.0518]); // the band's warm cornice shadow
  assert.ok(shadow[0] / shadow[2] < 1.45, `not gold: ${shadow}`);
  // A grey texel of a grey tile lands exactly on the stone's chroma.
  const grey = calibrate('sandstone', [0.4, 0.4, 0.4]);
  for (let i = 0; i < 3; i++) near(grey[i] / luma(grey), STONE_CHROMA[i], 0.002);
});

test('block and course tones average out and stay within a few per cent', () => {
  for (const name of ['sandstone', 'tower_sandstone', 'sandstone_trim', 'west_portico_ashlar', 'west_portico_dressed_limestone']) {
    const [, , course, block] = FERRY_STONE[name].grid;
    let sum = 0, n = 0, lo = Infinity, hi = -Infinity;
    for (let row = -40; row < 40; row++) for (let col = -40; col < 40; col++) {
      const t = stoneTone(name, (col + 0.3) / 4, (row + 0.5) / 8);
      const l = luma(t);
      sum += l; n++; lo = Math.min(lo, l); hi = Math.max(hi, l);
      assert.ok(t.every((v) => Math.abs(v - 1) <= course + block * 1.6 + 1e-9), `${name} bounded`);
    }
    near(sum / n, 1, 0.006, `${name} mean`);
    if (block || course) assert.ok(hi - lo > 1.4 * (course + block), `${name} spread ${hi - lo}`);
    else assert.equal(hi - lo, 0);
  }
  // Running bond: the joint of an odd course sits half a block over, so a block spans u 0.125..0.375 there.
  const odd = (u) => stoneTone('sandstone', u, 1.5 / 8)[1];
  assert.equal(odd(0.13), odd(0.37));
  assert.notEqual(odd(0.12), odd(0.13));
  // The hash spreads over [0, 1) without obvious bias.
  let hashSum = 0;
  for (let i = 0; i < 4000; i++) { const h = stoneHash(i % 63 - 31, Math.floor(i / 63) - 31); assert.ok(h >= 0 && h < 1); hashSum += h; }
  near(hashSum / 4000, 0.5, 0.02);
});

test('the tower fill goes to faces turned away from the sun, not to a face the sun grazes', () => {
  assert.equal(towerFillShare(-1), 1);
  assert.equal(towerFillShare(-0.5), 1);
  assert.equal(towerFillShare(0.25), 0);
  assert.equal(towerFillShare(1), 0);
  for (let f = -1; f < 1; f += 0.05) assert.ok(towerFillShare(f + 0.05) <= towerFillShare(f) + 1e-12, 'never more fill toward the sun');
  // The tower's faces from the model's heading (front faces the heading's compass direction).
  const front = ferryTransform().headingDeg, rad = Math.PI / 180;
  const facing = (faceDeg, sunDeg) => Math.cos((faceDeg - sunDeg) * rad);
  const afternoon = solarPosition({ day: 150, hours: 15 }).azimuth;  // the first race's postcard
  const morning = solarPosition({ day: 150, hours: 9 }).azimuth;
  assert.ok(towerFillShare(facing(front + 90, afternoon)) < 0.05, 'north-west face, grazed at 15:00, keeps its shade');
  assert.equal(towerFillShare(facing(front, afternoon)), 0, 'sunlit front');
  assert.ok(towerFillShare(facing(front, morning)) > 0.99, 'west front in the morning keeps the full fill (2026-12-12)');
  assert.ok(towerFillShare(facing(front + 180, afternoon)) > 0.99, 'back face in the afternoon');
});

function standardShader(defines = '') {
  const lib = T.ShaderLib.standard;
  return { uniforms: T.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: defines + lib.fragmentShader };
}

test('one shader source for every part: numbers are uniforms, under one cache key, no new samplers', () => {
  const sources = new Set();
  const night = { value: 0 };
  for (const name of Object.keys(FERRY_STONE)) {
    const source = new T.MeshStandardMaterial({ name, map: new T.Texture() });
    const mesh = new T.Mesh(new T.BufferGeometry(), source);
    const model = new T.Group().add(mesh);
    assert.equal(ferryStone(model, night), 1);
    assert.notEqual(mesh.material, source, 'a clone: the registry prototype keeps its material');
    assert.equal(mesh.material.map, source.map);
    assert.equal(mesh.material.customProgramCacheKey(), FERRY_STONE_KEY);
    const shader = standardShader();
    mesh.material.onBeforeCompile(shader, null);
    sources.add(shader.fragmentShader);
    assert.equal(shader.uniforms.fcNight, night, 'the shared night uniform');
    assert.deepEqual(shader.uniforms.fcStoneCal.value, [...FERRY_STONE[name].cal]);
    assert.deepEqual(shader.uniforms.fcStoneGrid.value, [...FERRY_STONE[name].grid]);
    assert.equal(shader.uniforms.fcStoneFill.value, FERRY_STONE[name].fill);
    assert.ok(shader.uniforms.fcWet, 'the global fog/uniform hook still ran');
    const stock = new Set(standardShader().fragmentShader.split('\n'));
    assert.ok(!shader.fragmentShader.split('\n').some((line) => !stock.has(line) && /sampler|texture/.test(line)), 'no new texture');
    for (const anchor of ['#include <color_fragment>', '#include <lights_fragment_end>']) assert.equal(shader.fragmentShader.split(anchor).length, 2, anchor);
  }
  assert.equal(sources.size, 1, 'identical source under one cache key');
  // Not a stone: left alone (the wings' photographic ashlar is the reference, the recess black stays black).
  const others = ['south_market_gray_ashlar', 'recess_dark', 'tower_sandstone_shade', 'light_clock_face'].map((name) => new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial({ name })));
  const before = others.map((m) => m.material);
  assert.equal(ferryStone(new T.Group().add(...others), night), 0);
  others.forEach((m, i) => assert.equal(m.material, before[i]));
  assert.equal(patchStoneShader({ fragmentShader: 'void main() {}' }), false, 'a foreign shader is left as it is');
});

// Compile the edited standard shader as WebGL2 does (GLSL ES 3.00) for the parameter sets the hook meets.
const glslang = (() => { try { execFileSync('glslangValidator', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('the edited shader compiles as GLSL ES 3.00 (full model, preview, double-sided panel, no sun)', { skip: !glslang && 'glslangValidator not installed' }, () => {
  const expand = (src) => src.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => expand(T.ShaderChunk[name]));
  // three's unrollLoops (WebGLProgram.js)
  const unroll = (src) => src.replace(/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g,
    (_, start, end, snippet) => { let out = ''; for (let i = +start; i < +end; i++) out += snippet.replace(/\[\s*i\s*\]/g, `[ ${i} ]`).replace(/UNROLLED_LOOP_INDEX/g, i); return out; });
  const dir = mkdtempSync(join(tmpdir(), 'ferry-stone-'));
  try {
    const common = ['#define USE_FOG', '#define FOG_EXP2', '#define USE_SHADOWMAP', '#define SHADOWMAP_TYPE_PCF_SOFT',
      '#define USE_ENVMAP', '#define ENVMAP_TYPE_CUBE_UV', '#define ENVMAP_MODE_REFLECTION', '#define ENVMAP_BLENDING_NONE',
      '#define CUBEUV_TEXEL_WIDTH 0.0013', '#define CUBEUV_TEXEL_HEIGHT 0.0039', '#define CUBEUV_MAX_MIP 8.0', '#define OPAQUE'];
    const sets = {
      full: ['#define USE_MAP', '#define MAP_UV uv', '#define USE_NORMALMAP', '#define USE_NORMALMAP_TANGENTSPACE', '#define NORMALMAP_UV uv', '#define USE_TANGENT'],
      preview: ['#define USE_MAP', '#define MAP_UV uv'],
      panel: ['#define USE_MAP', '#define MAP_UV uv', '#define DOUBLE_SIDED'],
    };
    for (const [label, defines] of Object.entries(sets)) for (const dirLights of [1, 0]) {
      const shader = standardShader();
      const material = new T.MeshStandardMaterial({ name: 'tower_sandstone', map: new T.Texture() });
      const mesh = new T.Mesh(new T.BufferGeometry(), material);
      ferryStone(new T.Group().add(mesh), { value: 0 });
      mesh.material.onBeforeCompile(shader, null);
      const body = expand(shader.fragmentShader)
         // three's replaceLightNums order
        .replace(/NUM_SUN_LIGHTS/g, 0).replace(/NUM_DIR_LIGHTS/g, dirLights).replace(/NUM_SPOT_LIGHTS/g, 0)
        .replace(/NUM_SPOT_LIGHT_MAPS/g, 0).replace(/NUM_SPOT_LIGHT_COORDS/g, 0).replace(/NUM_RECT_AREA_LIGHTS/g, 0)
        .replace(/NUM_POINT_LIGHTS/g, 0).replace(/NUM_HEMI_LIGHTS/g, 1).replace(/NUM_SUN_LIGHT_SHADOWS/g, 0)
        .replace(/NUM_DIR_LIGHT_SHADOWS/g, dirLights).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g, 0)
        .replace(/NUM_SPOT_LIGHT_SHADOWS/g, 0).replace(/NUM_POINT_LIGHT_SHADOWS/g, 0)
        .replace(/NUM_CLIPPING_PLANES/g, 0).replace(/UNION_CLIPPING_PLANES/g, 0);
      const unrolled = unroll(body);
      const source = ['#version 300 es', 'precision highp float;', 'precision highp int;', 'precision highp sampler2D;', 'precision highp samplerCube;',
        'precision highp sampler2DShadow;', '#define HIGH_PRECISION', '#define SHADER_TYPE MeshStandardMaterial', '#define SHADER_NAME ferry-stone', '#define STANDARD',
        ...common, ...defines, 'uniform mat4 viewMatrix;', 'uniform vec3 cameraPosition;', 'uniform bool isOrthographic;',
        '#define TONE_MAPPING', T.ShaderChunk.tonemapping_pars_fragment, 'vec3 toneMapping( vec3 color ) { return ACESFilmicToneMapping( color ); }',
        T.ShaderChunk.colorspace_pars_fragment, 'vec4 linearToOutputTexel( vec4 value ) { return sRGBTransferOETF( value ); }',
        'float luminance( const in vec3 rgb ) { return dot( rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); }',
        'layout(location = 0) out highp vec4 pc_fragColor;', '#define gl_FragColor pc_fragColor', '#define texture2D texture', '#define textureCube texture',
        '#define texture2DLodEXT textureLod', '#define textureCubeLodEXT textureLod', '#define texture2DGradEXT textureGrad', '#define textureCubeGradEXT textureGrad',
        // glslang 15 reserves the name of three's average() helper; WebGL compilers do not.
        '#define average fcAverage', '#define varying in', unrolled].join('\n');
      const file = join(dir, `${label}-${dirLights}.frag`);
      writeFileSync(file, source);
      try { execFileSync('glslangValidator', [file], { encoding: 'utf8' }); }
      catch (err) { assert.fail(`${label}, ${dirLights} sun: ${err.stdout}`); }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
