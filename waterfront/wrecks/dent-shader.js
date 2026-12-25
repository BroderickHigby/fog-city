// Draws the bent metal of dents.mjs on one car's paint: the vertices go in where the crash was, and the light breaks on
// the folds. No texture, no extra draw. Not on Low (phones), like the paint's reflections (car-finish/street-shine.js).
import * as T from 'three';
import { shineOn } from '../car-finish/street-shine.js';
import { DENT } from './dents.mjs';

const N = DENT.marks, reach = DENT.reach.map((v) => v.toFixed(3)).join(', ');
const SHARED = /* glsl */ `
uniform mat4 wkToCar;
uniform vec4 wkDent[${N}];
varying vec3 wkCar;
float wkIn(vec3 p, vec4 dent) { vec3 q = (p - dent.xyz) / vec3(${reach}); float k = max(0.0, 1.0 - dot(q, q)); return dent.w * k * k; }
float wkFold(vec3 p) { return 0.5 * sin(p.x * 15.0 + p.y * 11.0 + 2.0 * sin(p.z * 7.0)) + 0.5 * sin(p.z * 17.0 - p.y * 19.0 + p.x * 4.0); }
`;
const VERTEX = /* glsl */ `
{
  mat4 wkM = wkToCar * modelMatrix;
  wkCar = (wkM * vec4(transformed, 1.0)).xyz;
  vec3 wkMove = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    float k = wkIn(wkCar, wkDent[i]);
    if (k <= 0.0) continue;
    vec3 way = abs(wkDent[i].z) / 2.25 > abs(wkDent[i].x) / 0.96 ? vec3(0.0, 0.25, -sign(wkDent[i].z)) : vec3(-sign(wkDent[i].x), 0.1, 0.0);
    wkMove += way * k * (0.8 + 0.3 * wkFold(wkCar));
  }
  if (dot(wkMove, wkMove) > 0.0) transformed += inverse(mat3(wkM)) * wkMove;
}
#include <project_vertex>`;
const NORMAL = /* glsl */ `
{
  vec3 wkG = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    if (wkDent[i].w <= 0.0 || wkIn(wkCar, wkDent[i]) <= 0.0) continue;
    const float e = 0.012;
    float h = wkIn(wkCar, wkDent[i]) * wkFold(wkCar);
    wkG += vec3(wkIn(wkCar + vec3(e, 0, 0), wkDent[i]) * wkFold(wkCar + vec3(e, 0, 0)) - h,
                wkIn(wkCar + vec3(0, e, 0), wkDent[i]) * wkFold(wkCar + vec3(0, e, 0)) - h,
                wkIn(wkCar + vec3(0, 0, e), wkDent[i]) * wkFold(wkCar + vec3(0, 0, e)) - h) / e;
  }
  if (dot(wkG, wkG) > 0.0) {
    vec3 wkV = mat3(viewMatrix) * (transpose(mat3(wkToCar)) * wkG) * 0.55;
    normal = normalize(normal - (wkV - dot(wkV, normal) * normal));
    #ifdef USE_CLEARCOAT
    clearcoatNormal = normalize(clearcoatNormal - (wkV - dot(wkV, clearcoatNormal) * clearcoatNormal));
    #endif
  }
}`;

export const dentUniforms = () => ({ wkToCar: { value: new T.Matrix4() }, wkDent: { value: Array.from({ length: N }, () => new T.Vector4()) } });

/** Finish one paint material of the player's car in place. Before streetShine(), which keeps what is there. */
export function dentPaint(material, uniforms) {
  if (!shineOn || material.userData.wkDent) return material;
  material.userData.wkDent = true;
  const own = Object.hasOwn(material, 'onBeforeCompile'), before = material.onBeforeCompile, key = own ? material.customProgramCacheKey() : '';
  material.onBeforeCompile = function (shader, renderer) {
    if (own) before.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + SHARED).replace('#include <project_vertex>', VERTEX);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + SHARED)
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n' + NORMAL);
  };
  material.customProgramCacheKey = () => key + '|dents';
  return material;
}

/** Each frame: the car's marks and where it stands. */
export function setDents(uniforms, dents, body) {
  if (dents.list.length) { body.updateWorldMatrix(true, false); uniforms.wkToCar.value.copy(body.matrixWorld).invert(); }
  uniforms.wkDent.value.forEach((v, i) => { const d = dents.list[i]; if (d) v.set(d.x, d.y, d.z, d.depth); else v.w = 0; });
}
