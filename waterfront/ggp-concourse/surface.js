// The bowl floor at walking height: the paved walks, the ring and the fountain plazas in scored
// concrete, the decomposed granite under the plane-tree grid and the benches. The walks and
// plazas are drawn from the layout in the shader, so their edges stay crisp at any distance;
// lawn is left to the park's concourse patch underneath (discarded here).
import * as T from 'three';
import {BOWL, CENTRE, CROSS_U, FOUNTAINS, AXIS, ACROSS, toWorld} from './layout.mjs';

export const CONCOURSE_LIFT = .12;

export function createConcourseFloor(ground) {
  const du = 2, dv = 2;
  const nu = Math.ceil((BOWL.u1 - BOWL.u0) / du), nv = Math.ceil((2 * BOWL.half_width) / dv);
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3), idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = BOWL.u0 + i * du, v = -BOWL.half_width + j * dv;
    const [x, z] = toWorld(u, v);
    pos.set([x, ground(x, z) + CONCOURSE_LIFT, z], (i * (nv + 1) + j) * 3);
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * (nv + 1) + j, b = a + nv + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const fountains = FOUNTAINS.map(([u, , r]) => new T.Vector2(u, r));
  const mat = new T.MeshStandardMaterial({roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4});
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      cCentre: {value: new T.Vector2(...CENTRE)}, cAxis: {value: new T.Vector2(...AXIS)}, cAcross: {value: new T.Vector2(...ACROSS)},
      cHalf: {value: BOWL.half_width}, cCross: {value: new T.Vector4(...CROSS_U)}, cFount: {value: fountains},
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 cWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ncWorld = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 cWorld;
      uniform vec2 cCentre, cAxis, cAcross; uniform float cHalf; uniform vec4 cCross; uniform vec2 cFount[3];
      float cHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(cHash(i), cHash(i+vec2(1,0)), f.x), mix(cHash(i+vec2(0,1)), cHash(i+vec2(1,1)), f.x), f.y); }
      float cBand(float d, float w){ float a = fwidth(d) * 0.75 + 0.02; return 1.0 - smoothstep(w - a, w + a, d); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec2 cd = cWorld - cCentre; float cu = dot(cd, cAxis), cv = dot(cd, cAcross);
      float walk = cBand(abs(cv), 4.2);
      walk = max(walk, cBand(abs(cu - cCross.x), 2.4)); walk = max(walk, cBand(abs(cu - cCross.y), 2.4));
      walk = max(walk, cBand(abs(cu - cCross.z), 2.4)); walk = max(walk, cBand(abs(cu - cCross.w), 2.4));
      walk = max(walk, cBand(abs(abs(cv) - (cHalf - 3.0)), 2.2));
      float r0 = length(vec2(cu, cv));
      walk = max(walk, cBand(abs(r0 - 12.0), 3.0));
      for (int k = 0; k < 3; k++) walk = max(walk, cBand(length(vec2(cu - cFount[k].x, cv)), cFount[k].y));
      float dg = (1.0 - smoothstep(-0.6, 0.6, cu)) * (1.0 - cBand(r0, 9.0));
      float keep = max(walk, dg);
      if (keep < 0.5) discard;
      float fine = 1.0 - smoothstep(0.015, 0.12, length(fwidth(cWorld)));
      // scored concrete: 3 m bays along the walks, a darker joint, faint staining
      float joint = cBand(abs(fract(cu / 3.0 + 0.5) - 0.5) * 3.0, 0.02) * fine;
      vec3 concrete = vec3(0.37, 0.36, 0.34) * (0.92 + 0.10 * cNoise(cWorld * 0.7) + 0.06 * cNoise(cWorld * 9.0) * fine);
      concrete *= 1.0 - 0.22 * joint;
      // decomposed granite: warm tan, fine grit and darker trodden patches
      float g1 = cNoise(cWorld * 22.0), g2 = cNoise(cWorld * 3.1), g3 = cNoise(cWorld * 0.35);
      vec3 granite = vec3(0.62, 0.52, 0.37) * (0.86 + 0.16 * g3 + 0.10 * g2) * (1.0 + (g1 - 0.5) * 0.30 * fine);
      diffuseColor.rgb = mix(granite, concrete, step(0.5, walk));`);
  };
  mat.customProgramCacheKey = () => 'ggp-concourse-floor-v1';
  const mesh = new T.Mesh(geo, mat);
  mesh.name = 'Music Concourse floor';
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The Academy of Sciences forecourt at walking height: the plaza between the foot of the broad
 * stair and the drive, in 1.5 m square concrete pavers with crisp joints, a granite band along
 * the stair foot and the drive, and the axis walk lined up with the entrance. `frame` is the
 * landmark's placement ({x, z, heading} in radians); model z runs back from the canopy edge.
 */
export function createAcademyForecourt(ground, frame, {x0 = -70, x1 = 70, z0 = -70.5, z1 = -55.2} = {}) {
  const c = Math.cos(frame.heading), s = Math.sin(frame.heading);
  const world = (mx, mz) => [frame.x + mx * c - mz * s, frame.z + mx * s + mz * c];
  const step = 2;
  const nu = Math.ceil((x1 - x0) / step), nv = Math.ceil((z1 - z0) / step);
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3), loc = new Float32Array((nu + 1) * (nv + 1) * 2), idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const mx = x0 + (x1 - x0) * i / nu, mz = z0 + (z1 - z0) * j / nv;
    const [x, z] = world(mx, mz);
    const k = i * (nv + 1) + j;
    pos.set([x, ground(x, z) + 0.1, z], k * 3);
    loc.set([mx, mz], k * 2);
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * (nv + 1) + j, b = a + nv + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('plazaUV', new T.BufferAttribute(loc, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if (geo.getAttribute('normal').getY(0) < 0) { geo.setIndex(idx.map((_, n) => idx[n - (n % 3) + [0, 2, 1][n % 3]])); geo.computeVertexNormals(); }
  geo.computeBoundingSphere();
  const mat = new T.MeshStandardMaterial({roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4});
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {pZ: {value: new T.Vector2(z0, z1)}});
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 plazaUV; varying vec2 pUV;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\npUV = plazaUV;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 pUV; uniform vec2 pZ;
      float pHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float pNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(pHash(i), pHash(i+vec2(1,0)), f.x), mix(pHash(i+vec2(0,1)), pHash(i+vec2(1,1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec2 g = pUV / 1.5; vec2 cell = floor(g); vec2 f = abs(fract(g) - 0.5) * 1.5;
      float w = max(fwidth(pUV.x), fwidth(pUV.y)) * 0.75 + 0.004;
      float joint = 1.0 - smoothstep(0.745 - w, 0.745, max(f.x, f.y));
      float fine = 1.0 - smoothstep(0.03, 0.15, w);
      vec3 paver = vec3(0.33, 0.32, 0.30) * (0.93 + 0.08 * pHash(cell) + 0.05 * pNoise(pUV * 0.6));
      paver *= 1.0 + (pNoise(pUV * 11.0) - 0.5) * 0.10 * fine;
      vec3 jointC = vec3(0.20, 0.19, 0.18);
      vec3 col = mix(paver, jointC, (1.0 - joint) * fine);
      float band = step(pZ.y - 1.2, pUV.y) + step(pUV.y, pZ.x + 1.0);
      col = mix(col, vec3(0.26, 0.26, 0.27) * (0.95 + 0.06 * pNoise(pUV * 2.0)), clamp(band, 0.0, 1.0));
      float axis = 1.0 - smoothstep(3.8, 4.0, abs(pUV.x));
      col = mix(col, col * 1.06, axis);
      diffuseColor.rgb = col;`);
  };
  mat.customProgramCacheKey = () => 'ggp-academy-forecourt-v1';
  const mesh = new T.Mesh(geo, mat);
  mesh.name = 'Academy of Sciences forecourt';
  mesh.receiveShadow = true;
  return mesh;
}
