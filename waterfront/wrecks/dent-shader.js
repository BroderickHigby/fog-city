// The light on the bent metal of dents.mjs, on one car's paint: it breaks on the folds, finer than the body's own points
// (bend.js moves those). No texture, no extra draw. Not on Low (phones), like the paint's reflections (car-finish/street-shine.js).
import * as T from 'three';
import { shineOn } from '../car-finish/street-shine.js';
import { DENT } from './dents.mjs';

const N = DENT.marks;
const SHARED = /* glsl */ `
uniform mat4 wkToCar;
uniform vec4 wkDent[${N}];
uniform vec3 wkReach[${N}];
varying vec3 wkCar;
float wkIn(vec3 p, vec4 dent, vec3 reach) { vec3 q = (p - dent.xyz) / reach; float k = max(0.0, 1.0 - dot(q, q)); return dent.w * k * k; }
float wkFold(vec3 p) { return 0.55 * (1.0 - 2.0 * abs(sin(p.x * 7.5 + p.y * 5.5 + sin(p.z * 7.0)))) + 0.45 * (1.0 - 2.0 * abs(sin(p.z * 8.5 - p.y * 9.5 + p.x * 3.0))); }
`;
const VERTEX = /* glsl */ `
wkCar = (wkToCar * modelMatrix * vec4(transformed, 1.0)).xyz;
#include <project_vertex>`;
const NORMAL = /* glsl */ `
{
  vec3 wkG = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    if (wkDent[i].w <= 0.0 || wkIn(wkCar, wkDent[i], wkReach[i]) <= 0.0) continue;
    const float e = 0.012;
    float h = wkIn(wkCar, wkDent[i], wkReach[i]) * wkFold(wkCar);
    wkG += vec3(wkIn(wkCar + vec3(e, 0, 0), wkDent[i], wkReach[i]) * wkFold(wkCar + vec3(e, 0, 0)) - h,
                wkIn(wkCar + vec3(0, e, 0), wkDent[i], wkReach[i]) * wkFold(wkCar + vec3(0, e, 0)) - h,
                wkIn(wkCar + vec3(0, 0, e), wkDent[i], wkReach[i]) * wkFold(wkCar + vec3(0, 0, e)) - h) / e;
  }
  if (dot(wkG, wkG) > 0.0) {
    vec3 wkV = mat3(viewMatrix) * (transpose(mat3(wkToCar)) * wkG) * 0.55;
    normal = normalize(normal - (wkV - dot(wkV, normal) * normal));
    #ifdef USE_CLEARCOAT
    clearcoatNormal = normalize(clearcoatNormal - (wkV - dot(wkV, clearcoatNormal) * clearcoatNormal));
    #endif
  }
}`;

export const dentUniforms = () => ({ wkToCar: { value: new T.Matrix4() }, wkDent: { value: Array.from({ length: N }, () => new T.Vector4()) }, wkReach: { value: Array.from({ length: N }, () => new T.Vector3(1, 1, 1)) } });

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
  uniforms.wkDent.value.forEach((v, i) => { const d = dents.list[i]; if (d) { v.set(d.x, d.y, d.z, Math.min(d.depth, DENT.most)); uniforms.wkReach.value[i].fromArray(d.reach); } else v.w = 0; });
}
