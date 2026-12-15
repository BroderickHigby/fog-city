// Compile a patched MeshStandardMaterial shader the way three.js's WebGL2 renderer assembles it (version line,
// prefix, chunk includes, light counts, unrolled light loops), with the Khronos reference compiler
// (glslangValidator) as GLSL ES 3.00. For the node specs of the lawn shaders: a typo or a type error in a
// patch fails here instead of as a blank lawn in the browser. Returns null when glslangValidator is missing.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from 'three';

const DIR_LIGHTS = 1;

function hasValidator() {
  try { execFileSync('glslangValidator', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
}
export const canCompile = hasValidator();

function resolve(source) {
  return source.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => {
    const chunk = T.ShaderChunk[name];
    if (chunk === undefined) throw new Error('no shader chunk ' + name);
    return resolve(chunk);
  });
}

function lightNums(source, shadows) {
  return source
    .replace(/NUM_SUN_LIGHTS/g, 0).replace(/NUM_DIR_LIGHTS/g, DIR_LIGHTS).replace(/NUM_SPOT_LIGHTS/g, 0)
    .replace(/NUM_SPOT_LIGHT_MAPS/g, 0).replace(/NUM_SPOT_LIGHT_COORDS/g, 0).replace(/NUM_RECT_AREA_LIGHTS/g, 0)
    .replace(/NUM_POINT_LIGHTS/g, 0).replace(/NUM_HEMI_LIGHTS/g, 1).replace(/NUM_SUN_LIGHT_SHADOWS/g, 0)
    .replace(/NUM_DIR_LIGHT_SHADOWS/g, shadows ? DIR_LIGHTS : 0).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g, 0)
    .replace(/NUM_SPOT_LIGHT_SHADOWS/g, 0).replace(/NUM_POINT_LIGHT_SHADOWS/g, 0)
    .replace(/NUM_CLIPPING_PLANES/g, 0).replace(/UNION_CLIPPING_PLANES/g, 0);
}

function unroll(source) {
  return source.replace(/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g,
    (_, start, end, body) => {
      let out = '';
      for (let i = Number(start); i < Number(end); i++) out += body.replace(/\[\s*i\s*\]/g, '[ ' + i + ' ]').replace(/UNROLLED_LOOP_INDEX/g, i);
      return out;
    });
}

// glslang reserves the name of three's average() helper; ANGLE does not.
const PRECISION = '#define average threeAverage\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp samplerCube;\nprecision highp sampler2DShadow;\n#define HIGH_PRECISION\n';

/**
 * The full vertex and fragment GLSL of a MeshStandardMaterial `shader` ({vertexShader, fragmentShader})
 * with one sun (with its shadow map when `shadows`), exponential fog, and as asked vertex colours
 * (`color`), double sides (`doubleSided`), a colour map on uv (`map`) and an alpha test (`alphaTest`).
 */
export function assemble(shader, { shadows = true, color = true, doubleSided = true, map = false, alphaTest = false, defines = {} } = {}) {
  const common = [
    PRECISION, '#define SHADER_TYPE MeshStandardMaterial', '#define SHADER_NAME check',
    ...Object.entries(defines).map(([k, v]) => `#define ${k} ${v}`),
    '#define USE_FOG', '#define FOG_EXP2',
    ...(color ? ['#define USE_COLOR'] : []), ...(doubleSided ? ['#define DOUBLE_SIDED'] : []),
    ...(map ? ['#define USE_MAP', '#define MAP_UV uv'] : []), ...(alphaTest ? ['#define USE_ALPHATEST'] : []),
    ...(shadows ? ['#define USE_SHADOWMAP', '#define SHADOWMAP_TYPE_PCF'] : []),
  ].join('\n');
  const vertexPrefix = ['#version 300 es', '#define attribute in', '#define varying out', '#define texture2D texture', common,
    'uniform mat4 modelMatrix;', 'uniform mat4 modelViewMatrix;', 'uniform mat4 projectionMatrix;', 'uniform mat4 viewMatrix;',
    'uniform mat3 normalMatrix;', 'uniform vec3 cameraPosition;', 'uniform bool isOrthographic;',
    'attribute vec3 position;', 'attribute vec3 normal;', 'attribute vec2 uv;', 'attribute vec3 color;', ''].join('\n');
  const fragmentPrefix = ['#version 300 es', '#define varying in', 'layout(location = 0) out highp vec4 pc_fragColor;',
    '#define gl_FragColor pc_fragColor', '#define texture2D texture', '#define textureCube texture', common,
    'uniform mat4 viewMatrix;', 'uniform vec3 cameraPosition;', 'uniform bool isOrthographic;',
    '#define TONE_MAPPING', T.ShaderChunk.tonemapping_pars_fragment,
    'vec3 toneMapping( vec3 color ) { return ACESFilmicToneMapping( color ); }',
    T.ShaderChunk.colorspace_pars_fragment,
    'vec4 linearToOutputTexel( vec4 value ) { return sRGBTransferOETF( value ); }',
    'float luminance( const in vec3 rgb ) { const vec3 weights = vec3( 0.2126729, 0.7151522, 0.0721750 ); return dot( weights, rgb ); }', ''].join('\n');
  const body = (s) => unroll(lightNums(resolve(s), shadows));
  return { vertex: vertexPrefix + body(shader.vertexShader), fragment: fragmentPrefix + body(shader.fragmentShader) };
}

/** Compile both stages; returns '' when they compile, else the compiler's messages. null without a compiler. */
export function compile(shader, options) {
  if (!canCompile) return null;
  const { vertex, fragment } = assemble(shader, options);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawn-glsl-'));
  let out = '';
  try {
    for (const [stage, source] of [['vert', vertex], ['frag', fragment]]) {
      const file = path.join(dir, 'shader.' + stage);
      fs.writeFileSync(file, source);
      try { execFileSync('glslangValidator', [file], { encoding: 'utf8' }); } catch (e) { out += stage + ':\n' + (e.stdout || e.message) + '\n'; }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

/** A fresh copy of three's MeshStandardMaterial shader sources, as onBeforeCompile receives them. */
export function standardShader() {
  return { uniforms: T.UniformsUtils.clone(T.ShaderLib.standard.uniforms), vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
}
