// node --test waterfront/south-waterfront/pier-finish.spec-node.mjs
// The pier-front finish (pier-finish.mjs): finish codes, the far fallback means, the shader source
// invariants (Low byte-compatible, no uniforms, derivatives outside branches), one program for the
// ferry zone's metal and solid draws on the shipped SF files, Pier 7 on the shared timber set, and
// a GLSL ES 3.00 compile of both stages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { Builder } from './models.js';
import { createSouthWaterfront } from './index.js';
import { applyPierGlazing } from './central-bulkheads.js';
import { DECK_MEAN } from './pier-seven.js';
import { deckMaterial, tintOf } from '../deck-surfaces/index.js';
import {
  PANE, NO_EDGE, GLASS_TONES, MIN_WALL_HEIGHT, STREAK, STREAK_MEAN,
  weatherCode, pierFinishCodes, pierFinishKey, pierFinishShader, weatherGlsl,
} from './pier-finish.mjs';

const TILES = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, TILES));
const { world, roads } = prepareWorld(new Uint8Array(read('world.colliders.bin')), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const byName = (scene, name) => { let found = null; scene.traverse((o) => { if (o.name === name) found = o; }); return found; };

test('weather codes carry the element top edge in 0.1 m steps and stay clear of the pane code', () => {
  assert.equal(weatherCode(0), 2);
  assert.equal(weatherCode(10.15), 2 + 102);
  assert.equal(weatherCode(-3), 2);
  assert.equal(weatherCode(99), 255);
  for (const top of [0.5, 3.07, 12.86, 23.4]) assert.ok(Math.abs((weatherCode(top) - 2) * 0.1 - top) <= 0.05 + 1e-9);
  assert.ok(weatherCode(0) > PANE + 0.5);
});

test('finish codes: glass anywhere, tall walls in the front ranges, wet feet anywhere, the rest plain', () => {
  const b = new Builder();
  const wall = (x0, y0, x1, y1, col, z = 0) => b.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], col);
  wall(0, 3, 10, 13, [0.58, 0.54, 0.45]);          // 0..5   a shed front, 10 m tall
  wall(0, 13, 10, 13.3, [0.72, 0.69, 0.59]);        // 6..11  a 0.3 m trim band
  wall(2, 6, 4, 8, GLASS_TONES[0]);                 // 12..17 a pane
  b.polygon([[0, 0], [5, 0], [5, 5], [0, 5]], 3, [0.5, 0.5, 0.5]); // 18..23 a floor
  const frontsEnd = b.p.length / 3;
  wall(20, 0.2, 30, 3, [0.7, 0.7, 0.68]);           // a float side, outside the fronts
  wall(40, 4, 50, 9, [0.5, 0.48, 0.44]);            // a dry wall outside the fronts
  const g = b.geometry();
  const codes = pierFinishCodes(g.attributes.position.array, g.attributes.normal.array, g.attributes.color.array, {walls: [[0, frontsEnd]]});
  assert.deepEqual([...codes.slice(0, 6)], Array(6).fill(weatherCode(13)));
  assert.deepEqual([...codes.slice(6, 12)], Array(6).fill(0), 'bands lower than MIN_WALL_HEIGHT stay plain');
  assert.ok(0.3 < MIN_WALL_HEIGHT);
  assert.deepEqual([...codes.slice(12, 18)], Array(6).fill(PANE));
  assert.ok(codes.slice(18, frontsEnd).every((c) => c === 0), 'floors stay plain');
  assert.ok(codes.slice(frontsEnd, frontsEnd + 6).every((c) => c === NO_EDGE), 'a float side gets the tide line only');
  assert.ok(codes.slice(frontsEnd + 6).every((c) => c === 0));
});

// A JS port of pierHash/pierNoise for the far fallback means.
const fract = (v) => v - Math.floor(v);
function hash(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const m = (p, q, t) => p + (q - p) * t;
  return m(m(hash(ix, iy), hash(ix + 1, iy), fx), m(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx), fy);
}
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

test('far away each weathering detail falls back to its own average (no brightness jump)', () => {
  let streak = 0, tone = 0, n = 0;
  for (let i = 0; i < 400; i++) for (let j = 0; j < 100; j++) {
    const s = -1200 + i * 3.71, y = 0.5 + j * 0.173;
    streak += smooth(STREAK.lo, STREAK.hi, 0.72 * noise(s * 1.9, y * 0.45) + 0.28 * noise(s * 6.3, y * 0.9 + 4.1));
    tone += 0.62 * noise(s * 0.19 + 31.1, y * 0.37 + 31.1) + 0.38 * noise(s * 0.71 + 7.7, y * 1.3 + 7.7);
    n++;
  }
  assert.ok(Math.abs(streak / n - STREAK_MEAN) < 0.03, `streak mean ${(streak / n).toFixed(3)}`);
  assert.ok(Math.abs(tone / n - 0.5) < 0.03, `tone mean ${(tone / n).toFixed(3)}`);
  // The mean tone multiplier is 1: walls keep their old average colour apart from streaks and damp.
  assert.ok(Math.abs(0.94 + 0.12 * (tone / n) - 1) < 0.005);
});

const standard = () => ({ vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader, uniforms: {} });

test('Low keeps the panes-only source; the weathered source adds no uniform, texture, loop or discard', () => {
  const panes = pierFinishShader(standard(), {weather: false});
  assert.match(panes.vertexShader, /^attribute float pierPane; varying float paneWeight;\n/);
  assert.match(panes.fragmentShader, /if \(paneWeight > 0\.5\) \{\s+float grazing/);
  assert.doesNotMatch(panes.fragmentShader, /dFdx|vPierWorld|pierNoise/);
  const weathered = pierFinishShader(standard(), {weather: true, waterY: 0});
  assert.doesNotMatch(weatherGlsl(0), /\buniform\b|texture|sampler|\bfor\b|\bwhile\b|discard|\bsin\(|\bpow\(|\blog\(|\bsqrt\(/);
  // Against the panes-only source (and both stages): nothing of these kinds is added.
  const count = (src, re) => (src.match(re) ?? []).length;
  for (const re of [/\buniform\b/g, /texture/g, /sampler/g, /\bfor\b/g, /\bwhile\b/g, /discard/g, /\bsin\(/g, /\bpow\(/g, /\bsqrt\(/g]) {
    assert.equal(count(weathered.fragmentShader, re), count(panes.fragmentShader, re), String(re));
    assert.equal(count(weathered.vertexShader, re), count(panes.vertexShader, re), String(re));
  }
  // Derivatives are taken once, before the per-triangle branches.
  const f = weathered.fragmentShader;
  assert.equal(f.match(/dFdx/g).length, 1);
  assert.ok(f.indexOf('dFdx') < f.indexOf('if (paneWeight > 0.5'));
  assert.ok(f.indexOf('pierPx') < f.indexOf('#include <lights_physical_fragment>'));
  // Every division and inversesqrt is guarded.
  assert.match(weatherGlsl(0), /inversesqrt\(max\(/);
  assert.match(weatherGlsl(0), /exp\(-below \/ \(1\.0 \+/);
  assert.notEqual(pierFinishKey({weather: true}), pierFinishKey({weather: false}));
  assert.equal(pierFinishKey({weather: true, waterY: 0}), pierFinishKey({weather: true, waterY: -0}));
});

test('Medium and High: the ferry zone solid joins the panes program; Low draws as before', () => {
  for (const quality of ['high', 'medium', 'low']) {
    const scene = new T.Scene();
    const sw = createSouthWaterfront(scene, {world, roads, quality, labels: false});
    const solid = byName(scene, 'south-waterfront-ferry-solid'), metal = byName(scene, 'south-waterfront-ferry-metal');
    const deck = byName(scene, 'pier-7-timber-deck');
    assert.ok(solid && metal && deck);
    const metalKey = metal.material.customProgramCacheKey();
    if (quality === 'low') {
      assert.equal(solid.material.name, 'south-waterfront-solid');
      assert.equal(solid.material.onBeforeCompile, T.Material.prototype.onBeforeCompile);
      assert.equal(solid.geometry.getAttribute('pierPane'), undefined);
      assert.equal(metalKey, pierFinishKey({weather: false}));
    } else {
      // One program: same key, same material type and the same defines (vertex colours, double sided, no maps).
      assert.equal(solid.material.customProgramCacheKey(), metalKey);
      assert.equal(metalKey, pierFinishKey({weather: true, waterY: 0}));
      for (const p of ['type', 'vertexColors', 'side', 'map', 'normalMap', 'transparent']) assert.equal(solid.material[p], metal.material[p], p);
      const codes = solid.geometry.getAttribute('pierPane'), pos = solid.geometry.getAttribute('position');
      assert.equal(codes.count, pos.count);
      assert.ok(codes.array instanceof Uint8Array);
      // Area by finish: about 9,700 m2 of glass and most of the fronts' wall area.
      const area = {pane: 0, wall: 0, wet: 0};
      const v = (i) => new T.Vector3().fromBufferAttribute(pos, i);
      for (let t = 0; t < pos.count; t += 3) {
        const a = v(t), e = v(t + 1).sub(a), f = v(t + 2).sub(a), A = e.cross(f).length() / 2, c = codes.getX(t);
        if (c === PANE) area.pane += A; else if (c === NO_EDGE) area.wet += A; else if (c > PANE) area.wall += A;
      }
      assert.ok(area.pane > 9000, `${area.pane.toFixed(0)} m2 of panes`);
      assert.ok(area.wall > 40000, `${area.wall.toFixed(0)} m2 of weathered wall`);
      assert.ok(solid.material.roughness === 0.82 && solid.material.metalness === 0, 'the solid keeps its own finish values');
    }
    // Draws are unchanged.
    assert.ok(sw.info().draws <= 26);
    // Pier 7 is drawn with the scanned timber set, in Fisherman's Wharf's timber deck program.
    const wharf = deckMaterial('timber');
    assert.equal(deck.material.name, 'deck-surface:timber');
    assert.equal(deck.material.customProgramCacheKey(), wharf.customProgramCacheKey());
    assert.equal(deck.material.vertexColors, wharf.vertexColors);
    assert.equal(deck.material.side, wharf.side);
    assert.ok(deck.geometry.getAttribute('uv') && deck.geometry.getAttribute('color'));
    const tint = tintOf(DECK_MEAN, 'timber'), col = deck.geometry.getAttribute('color');
    assert.deepEqual([col.getX(0), col.getY(0), col.getZ(0)].map((x) => +x.toFixed(4)), tint.map((x) => +x.toFixed(4)));
    assert.equal(deck.material.map, null, 'no generated texture: the shared maps arrive with the loader');
    sw.dispose();
  }
});

test('the old pane flags are unchanged by default', () => {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(30), 3));
  const m = applyPierGlazing(g, new T.MeshStandardMaterial({vertexColors: true}), 3, 6);
  assert.deepEqual([...g.getAttribute('pierPane').array], [0, 0, 0, 1, 1, 1, 0, 0, 0, 0]);
  assert.equal(m.customProgramCacheKey(), pierFinishKey({weather: false}));
});

// Compile both stages as WebGL2 does (GLSL ES 3.00), vertex colours, double sided, with fog, shadows and an env map.
const glslang = (() => { try { execFileSync('glslangValidator', ['--version'], {stdio: 'ignore'}); return true; } catch { return false; } })();
test('the finish compiles as GLSL ES 3.00 (both levels, both stages, with and without a sun)', {skip: !glslang && 'glslangValidator not installed'}, () => {
  const expand = (src) => src.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => expand(T.ShaderChunk[name]));
  const unroll = (src) => src.replace(/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g,
    (_, start, end, snippet) => { let out = ''; for (let i = +start; i < +end; i++) out += snippet.replace(/\[\s*i\s*\]/g, `[ ${i} ]`).replace(/UNROLLED_LOOP_INDEX/g, i); return out; });
  const lights = (src, sun) => src.replace(/NUM_DIR_LIGHT_SHADOWS/g, sun).replace(/NUM_DIR_LIGHTS/g, sun).replace(/NUM_HEMI_LIGHTS/g, 1)
    .replace(/NUM_(SUN|SPOT|RECT_AREA|POINT)_LIGHT\w*/g, 0).replace(/NUM_CLIPPING_PLANES|UNION_CLIPPING_PLANES/g, 0);
  const defines = ['#define USE_COLOR', '#define DOUBLE_SIDED', '#define USE_FOG', '#define FOG_EXP2', '#define USE_SHADOWMAP', '#define SHADOWMAP_TYPE_PCF_SOFT',
    '#define USE_ENVMAP', '#define ENVMAP_TYPE_CUBE_UV', '#define ENVMAP_MODE_REFLECTION', '#define ENVMAP_BLENDING_NONE',
    '#define CUBEUV_TEXEL_WIDTH 0.0013', '#define CUBEUV_TEXEL_HEIGHT 0.0039', '#define CUBEUV_MAX_MIP 8.0', '#define OPAQUE', '#define STANDARD'];
  const head = ['#version 300 es', 'precision highp float;', 'precision highp int;', 'precision highp sampler2D;', 'precision highp samplerCube;',
    'precision highp sampler2DShadow;', '#define HIGH_PRECISION', ...defines, 'uniform mat4 viewMatrix;', 'uniform vec3 cameraPosition;', 'uniform bool isOrthographic;'];
  const dir = mkdtempSync(join(tmpdir(), 'pier-finish-'));
  try {
    for (const weather of [false, true]) for (const sun of [1, 0]) {
      const shader = pierFinishShader(standard(), {weather, waterY: 0});
      const frag = [...head, '#define TONE_MAPPING', T.ShaderChunk.tonemapping_pars_fragment, 'vec3 toneMapping( vec3 color ) { return ACESFilmicToneMapping( color ); }',
        T.ShaderChunk.colorspace_pars_fragment, 'vec4 linearToOutputTexel( vec4 value ) { return sRGBTransferOETF( value ); }',
        'float luminance( const in vec3 rgb ) { return dot( rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); }',
        'layout(location = 0) out highp vec4 pc_fragColor;', '#define gl_FragColor pc_fragColor', '#define texture2D texture', '#define textureCube texture',
        '#define average fcAverage', '#define varying in', unroll(lights(expand(shader.fragmentShader), sun))].join('\n');
      const vert = [...head, 'uniform mat4 modelMatrix;', 'uniform mat4 modelViewMatrix;', 'uniform mat4 projectionMatrix;', 'uniform mat3 normalMatrix;',
        '#define average fcAverage', '#define attribute in', '#define varying out', '#define texture2D texture', 'attribute vec3 position;', 'attribute vec3 normal;', 'attribute vec2 uv;', 'attribute vec3 color;',
        unroll(lights(expand(shader.vertexShader), sun))].join('\n');
      for (const [stage, source] of [['frag', frag], ['vert', vert]]) {
        const file = join(dir, `${weather ? 'weather' : 'panes'}-${sun}.${stage}`);
        writeFileSync(file, source);
        try { execFileSync('glslangValidator', [file], {encoding: 'utf8'}); }
        catch (err) { assert.fail(`${weather ? 'weather' : 'panes'} ${stage}, ${sun} sun: ${err.stdout}`); }
      }
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
