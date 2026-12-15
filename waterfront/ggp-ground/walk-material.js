// Materials of the park's kerb dressing (kerbs.js): the walk, kerb face and chamfer; the road grime
// in the gutter; and the lawn for the verges and shoulders (the park ground material).
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { createParkGroundMaterial, groundTextures, GROUND_GLSL, LAWN_GLSL } from './ground-material.js';
import { CANOPY_SKY, SKY_VIEW_PARS, SKY_VIEW_LIGHT } from './sky-view.mjs';
import { MASK } from './mask-codec.mjs';
import { KERB } from './walk-profile.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

export function parkWalkMaterials(renderer) {
  return { lawn: createParkGroundMaterial(renderer, { name: 'ggp-verge', polygonOffsetFactor: 0 }), walk: walkMaterial(renderer), gutter: gutterMaterial(),
    walkFree: walkMaterial(renderer, true), panhandleLawn: panhandleVerge() };
}
/** The Panhandle's verges (kerbs.js): its mown lawn colour (panhandle/index.js draws the lawn itself). */
function panhandleVerge() {
  // tree-leaves (2026-11-30): the lawn's new base tone (panhandle/index.js), so the 2 m verge does not read as a dark band
  const mat = new T.MeshStandardMaterial({ color: new T.Color('#4a7230'), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  mat.name = 'panhandle-verge';
  return mat;
}

/** free: off the park mask (the Panhandle): leaf litter from noise in drifts under its tree bands. */
function walkMaterial(renderer, free = false) {
  const tex = groundTextures(renderer);
  const concrete = new T.TextureLoader().load(CITY_ASSET_ROOT + 'textures/surfaces/concrete_albedo.webp');
  concrete.wrapS = concrete.wrapT = T.RepeatWrapping; concrete.colorSpace = T.SRGBColorSpace; concrete.anisotropy = roleAnisotropy('ground',8);
  const mat = new T.MeshStandardMaterial({ roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  mat.name = free ? 'panhandle-walk' : 'ggp-walk';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      ggMask: { value: tex.mask }, ggOverview: { value: tex.overview }, ggTurf: { value: tex.turf }, ggAsphalt: { value: tex.asphalt }, ggConcrete: { value: concrete },
      ggFrame: { value: new T.Vector4(MASK.x0, MASK.z0, MASK.x1 - MASK.x0, MASK.z1 - MASK.z0) },
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 ggWalk; varying vec4 vGgWalk; varying vec3 vGgWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGgWalk = ggWalk; vGgWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vGgWalk; varying vec3 vGgWorld; uniform sampler2D ggConcrete; ${free ? '' : SKY_VIEW_PARS}
      ${GROUND_GLSL}
      ${LAWN_GLSL}`).replace('#include <map_fragment>', `#include <map_fragment>
      {
        // ggWalk: x metres along the street, y metres across from the kerb line, z kind (0 verge top, 1 walk, 2 kerb face), w strip width
        float s = vGgWalk.x, t = vGgWalk.y, kind = vGgWalk.z, width = vGgWalk.w;
        vec2 xz = vGgWorld.xz;
        ${free ? 'vec4 m = vec4(9.0, 9.0, 0.6 * smoothstep(0.42, 0.78, ggFbm(xz * 0.045)), 0.0);' : 'vec4 m = ggReadMask(xz);'}
        float foot = max(fwidth(s), fwidth(t)), fine = 1.0 - smoothstep(0.012, 0.09, foot);
        float n1 = ggFbm(xz * 0.35), n2 = ggNoise(xz * 2.3), grit = ggNoise(xz * 41.0) - 0.5;
        vec3 cTex = texture2D(ggConcrete, xz / 1.8).rgb / vec3(0.216, 0.178, 0.136);
        vec3 conc = vec3(0.235, 0.228, 0.21) * mix(vec3(1.0), clamp(cTex, 0.6, 1.4), 0.6 * fine);
        conc *= 0.9 + 0.16 * n1 + 0.06 * grit * fine;
        // old stains, gum spots and patched slabs
        conc *= 1.0 - 0.12 * smoothstep(0.6, 0.85, ggFbm(xz * 0.9 + 4.0)) - 0.25 * smoothstep(0.93, 0.97, ggNoise(xz * 9.0)) * fine;
        float lineW = 0.5 * foot + 0.004;
        // precast kerb band: 0.15 m, joints every 1.83 m, a lit rounded nose
        float kerbBand = 1.0 - smoothstep(0.15 - lineW, 0.15 + lineW, t);
        float kj = abs(fract(s / 1.83 + 0.5) - 0.5) * 1.83;
        vec3 kerb = vec3(0.27, 0.265, 0.25) * (0.95 + 0.08 * ggHash(vec2(floor(s / 1.83), 3.0)) + 0.06 * n1);
        kerb *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, lineW + 0.003, kj)) * fine;
        kerb *= 1.0 + 0.12 * (1.0 - smoothstep(0.0, 0.035, t));
        // scored panels 1.52 m along, split across when the walk is wide; a sealed joint every 6.1 m
        float along = s / 1.52, panel = floor(along);
        float js = abs(fract(along + 0.5) - 0.5) * 1.52;
        float exp6 = abs(fract(s / 6.08 + 0.5) - 0.5) * 6.08;
        float mid = abs(t - (0.15 + (width - 0.15) * 0.5));
        float joint = max(1.0 - smoothstep(lineW * 0.6, lineW + 0.004, js), (width > 2.0 ? 1.0 - smoothstep(lineW * 0.6, lineW + 0.004, mid) : 0.0));
        float expJ = 1.0 - smoothstep(0.006 + lineW * 0.5, 0.012 + lineW, exp6);
        float slab = ggHash(vec2(panel, step(0.15 + (width - 0.15) * 0.5, t)));
        vec3 walk = conc * (0.92 + 0.13 * slab);
        walk *= 1.0 - (0.28 * joint + 0.5 * expJ) * fine - 0.1 * (joint + expJ) * (1.0 - fine);
        // a worn line along the middle, darker edges, soil washed onto the back edge
        walk *= 1.0 + 0.05 * (1.0 - smoothstep(0.0, 0.6, abs(t - width * 0.55))) * n2;
        float back = smoothstep(width - 0.35 - 0.25 * n2, width, t);
        walk = mix(walk, vec3(0.13, 0.1, 0.07), back * 0.55);
        walk *= 1.0 - 0.1 * (1.0 - smoothstep(0.15, 0.35, t));
        // leaves and dirt under the trees: drifts toward the back and the kerb, single leaves on the open walk
        float under = smoothstep(0.08, 0.7, m.z);
        ${free ? '' : `ggSkyView = 1.0 - ${CANOPY_SKY.toFixed(2)} * m.z;`}
        float cell = ggNoise(xz * 7.0 + 11.0), drift = smoothstep(0.45, 0.85, ggFbm(xz * 1.7) + 0.35 * back + 0.25 * kerbBand);
        float leaves = under * max(drift * 0.8, smoothstep(0.86, 0.94, cell) * fine);
        vec3 leaf = mix(vec3(0.16, 0.085, 0.035), vec3(0.3, 0.2, 0.07), ggNoise(xz * 13.0));
        walk = mix(walk, leaf, leaves * 0.85);
        walk = mix(walk, walk * vec3(0.82, 0.8, 0.76), under * 0.35 * n1);
        vec3 top;
        if (kind < 0.5) {
          // no park sidewalk on this side: a planted verge behind the kerb band (paths still cross it)
          vec3 low = texture2D(ggOverview, vec2(ggUV(xz).x, 1.0 - ggUV(xz).y)).rgb;
          vec4 lawn = ggLawn(xz, low, m, fine, low);
          top = mix(lawn.rgb, kerb, kerbBand);
        } else top = mix(walk, kerb, kerbBand);
        // the kerb face: the same precast stone, grime and splash toward the gutter
        float y = vGgWorld.y;
        vec3 face = vec3(0.19, 0.186, 0.175) * (0.94 + 0.1 * n1) * (1.0 - 0.3 * (1.0 - smoothstep(0.0, lineW + 0.003, kj)) * fine);
        face = mix(face, vec3(0.1, 0.09, 0.075), (1.0 - smoothstep(0.0, 0.09, t)) * 0.0);
        diffuseColor.rgb = kind > 1.5 ? mix(face * 0.62, face, smoothstep(0.0, 0.16, width)) : top;
      }`).replace('#include <aomap_fragment>', free ? '#include <aomap_fragment>' : SKY_VIEW_LIGHT);
  };
  mat.customProgramCacheKey = () => (free ? 'ggp-walk-v1-free' : 'ggp-walk-v2');
  return mat;
}
function gutterMaterial() {
  const mat = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  mat.name = 'ggp-gutter';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float ggAcross; varying float vGgAcross; varying vec2 vGgXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGgAcross = ggAcross; vGgXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vGgAcross; varying vec2 vGgXZ;
      float gHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float gNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float g = 1.0 - smoothstep(0.0, ${KERB.gutter.toFixed(2)}, vGgAcross);
      diffuseColor.a = g * g * (0.32 + 0.22 * gNoise(vGgXZ * 1.7)) + (1.0 - smoothstep(0.0, 0.05, vGgAcross)) * 0.15;`);
  };
  mat.customProgramCacheKey = () => 'ggp-gutter-v1';
  return mat;
}
