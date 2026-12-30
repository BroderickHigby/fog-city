// Granite riprap and the surf line along the Marine Drive and Fort Point seawall.
//
// Each boulder is a once-subdivided icosahedron pushed out to a set of random cutting planes, so it
// has the broken, flat-faced but rounded-edged shape of quarried armour stone, not a ball. The
// shader adds grain, a dark wet band and green weed below the high-water line, pale salt above it
// and orange lichen on the top faces. The surf is a lace of moving foam on the water at the foot
// of the stones, strongest against them and thinning seaward.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

let unit = null;
/** The ball that every boulder is cut from: the directions of its 42 corners, and its faces. */
function unitStone() {
  if (unit) return unit;
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 1).deleteAttribute('normal').deleteAttribute('uv')), p = g.attributes.position, v = new THREE.Vector3();
  const dirs = new Float64Array(3 * p.count);
  for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).normalize().toArray(dirs, 3 * i);
  return (unit = { dirs, faces: Uint16Array.from(g.index.array) });
}

/**
 * All boulders [x, y, z, r, seed] as one geometry, radius r about (x, y, z), each with smooth normals of its own.
 * In plain numbers: a seawall has a thousand of them.
 */
function pile(stones) {
  const { dirs, faces } = unitStone(), size = dirs.length, corners = size / 3, planes = new Float64Array(9 * 4);
  const position = new Float32Array(stones.length * size), normal = new Float32Array(position.length);
  const index = new (stones.length * corners > 65535 ? Uint32Array : Uint16Array)(stones.length * faces.length);
  stones.forEach(([x, y, z, r, seed], n) => {
    let at = Math.floor(seed * 7919) % 2147483646 + 1;
    const next = () => { at = (at * 16807) % 2147483647; return (at - 1) / 2147483646; };
    for (let k = 0; k < planes.length; k += 4) {
      const u = next() * 2 - 1, a = next() * Math.PI * 2, s = Math.sqrt(1 - u * u), nx = s * Math.cos(a), ny = u * .8, nz = s * Math.sin(a), one = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      planes[k] = nx * one; planes[k + 1] = ny * one; planes[k + 2] = nz * one; planes[k + 3] = .72 + .22 * next();
    }
    const wide = 1 + .35 * next(), high = .62 + .2 * next(), deep = .9 + .3 * next(), half = next() * Math.PI / 2, sin = Math.sin(half), cos = Math.cos(half), from = n * size, first = n * corners;
    for (let i = 0; i < size; i += 3) {
      const dx = dirs[i], dy = dirs[i + 1], dz = dirs[i + 2];
      let t = 1.08;
      for (let k = 0; k < planes.length; k += 4) { const c = dx * planes[k] + dy * planes[k + 1] + dz * planes[k + 2]; if (c > 1e-3) t = Math.min(t, planes[k + 3] / c); }
      // (turned about the upright axis, as a quaternion does it)
      const vx = dx * t * wide, vz = dz * t * deep, tx = 2 * (sin * vz), tz = -2 * (sin * vx);
      position[from + i] = x + (vx + cos * tx + sin * tz) * r;
      position[from + i + 1] = y + dy * t * high * r;
      position[from + i + 2] = z + (vz + cos * tz - sin * tx) * r;
    }
    for (let f = 0, to = n * faces.length; f < faces.length; f += 3, to += 3) {
      const a = from + 3 * faces[f], b = from + 3 * faces[f + 1], c = from + 3 * faces[f + 2];
      const ux = position[c] - position[b], uy = position[c + 1] - position[b + 1], uz = position[c + 2] - position[b + 2];
      const vx = position[a] - position[b], vy = position[a + 1] - position[b + 1], vz = position[a + 2] - position[b + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { normal[k] += nx; normal[k + 1] += ny; normal[k + 2] += nz; }
      index[to] = first + faces[f]; index[to + 1] = first + faces[f + 1]; index[to + 2] = first + faces[f + 2];
    }
    for (let i = from; i < from + size; i += 3) {
      const nx = normal[i], ny = normal[i + 1], nz = normal[i + 2], one = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      normal[i] = nx * one; normal[i + 1] = ny * one; normal[i + 2] = nz * one;
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  if (index.length) g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

function rockMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0x6c6961, roughness: .93, name: 'riprap-granite' });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 vRkPos;\nvarying vec3 vRkNrm;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vRkPos = (modelMatrix * vec4(position, 1.0)).xyz;\n vRkNrm = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = `varying vec3 vRkPos;
varying vec3 vRkNrm;
float rkHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rkNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rkHash(i), rkHash(i + vec3(1,0,0)), f.x), mix(rkHash(i + vec3(0,1,0)), rkHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(rkHash(i + vec3(0,0,1)), rkHash(i + vec3(1,0,1)), f.x), mix(rkHash(i + vec3(0,1,1)), rkHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 p = vRkPos;
        float big = rkNoise(p * .45), grain = rkNoise(p * 7.0) * .55 + rkNoise(p * 19.0) * .45;
        vec3 c = diffuseColor.rgb * (.78 + .38 * big) * (.86 + .26 * grain);
        // per stone tone: granite greys from blue-grey to warm buff
        c *= mix(vec3(.92, .96, 1.02), vec3(1.08, 1.0, .9), rkNoise(floor(p * .6) + .5));
        float wet = 1.0 - smoothstep(.15, 1.1, p.y + .35 * rkNoise(p * 1.3));
        c = mix(c, c * vec3(.42, .45, .4), wet);
        c = mix(c, vec3(.14, .17, .1), wet * smoothstep(.55, .8, rkNoise(p * 2.3)) * .8);
        float salt = smoothstep(1.0, 1.8, p.y) * (1.0 - smoothstep(3.5, 5.0, p.y));
        c = mix(c, c * 1.12 + .03, salt * .5);
        float lichen = smoothstep(.68, .8, rkNoise(p * 3.1 + 7.0)) * smoothstep(.3, .8, vRkNrm.y) * smoothstep(.9, 1.6, p.y);
        c = mix(c, vec3(.62, .44, .18), lichen * .55);
        diffuseColor.rgb = c;
      }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(.93, .38, 1.0 - smoothstep(.1, .8, vRkPos.y));`);
  };
  material.customProgramCacheKey = () => 'riprap-granite-v1';
  return material;
}

const FOAM_VS = `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
attribute float aOut;
varying float vOut;
varying vec3 vFoamPos;
void main() {
  vOut = aOut;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vFoamPos = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
const FOAM_FS = `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform vec3 uFoam;
varying float vOut;
varying vec3 vFoamPos;
float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fNoise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fHash(i), fHash(i + vec2(1, 0)), f.x), mix(fHash(i + vec2(0, 1)), fHash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  #include <logdepthbuf_fragment>
  vec2 p = vFoamPos.xz;
  // A swash that washes in and out against the stones, and a lace that drifts.
  float swash = .5 + .5 * sin(uTime * .9 + p.x * .05 + p.y * .07);
  float edge = 1.0 - smoothstep(.0, .35 + .4 * swash, vOut);
  float lace = fNoise(p * 1.7 + vec2(uTime * .23, -uTime * .17)) * .6 + fNoise(p * 5.3 - vec2(uTime * .4, uTime * .31)) * .4;
  float cells = smoothstep(.42, .62, lace);
  float a = clamp(edge * (.55 + .45 * cells) + (1.0 - smoothstep(.0, 1.0, vOut)) * cells * .35, 0.0, 1.0) * .85;
  gl_FragColor = vec4(uFoam, a);
  #include <fog_fragment>
}`;

/**
 * Collects boulders and shoreline points; build() returns { rocks, foam } meshes.
 * add(x, y, z, r, seed): one boulder. shore(x, z, nx, nz): a point on the foot of the armour with
 * the unit normal pointing to sea.
 */
export function createRiprap() {
  const stones = [], line = [];
  return {
    add(x, y, z, r, seed) { stones.push([x, y, z, r, seed]); },
    shore(x, z, nx, nz) { line.push([x, z, nx, nz]); },
    build() {
      const geometry = pile(stones);
      const rocks = new THREE.Mesh(geometry, rockMaterial());
      rocks.name = 'riprap boulders';
      rocks.receiveShadow = true;
      // surf ribbon: from the foot of the stones out to 5 m, at the water surface
      const pos = [], out = [], idx = [];
      line.forEach(([x, z, nx, nz], i) => {
        pos.push(x - nx * .6, .05, z - nz * .6, x + nx * 5.0, .05, z + nz * 5.0);
        out.push(0, 1);
        if (i) { const a = 2 * i - 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      });
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      fg.setAttribute('aOut', new THREE.Float32BufferAttribute(out, 1));
      fg.setIndex(idx);
      const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uFoam: { value: new THREE.Color(0xf2f4f1) } }]);
      const fm = new THREE.ShaderMaterial({ name: 'riprap-surf', uniforms, vertexShader: FOAM_VS, fragmentShader: FOAM_FS,
        transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
      const foam = new THREE.Mesh(fg, fm);
      foam.name = 'riprap surf';
      foam.renderOrder = 1002;
      foam.onBeforeRender = () => { uniforms.uTime.value = performance.now() / 1000; };
      return { rocks, foam, stones: stones.length, triangles: (geometry.index?.count ?? 0) / 3 };
    },
  };
}

/**
 * Armour stone and surf at the foot of Fort Point's seawall: along the fort's channel faces (every
 * edge of the surveyed ring except the gorge and the east flank on the lot, `skip`), 2 to 6 m out.
 * Returns { rocks, foam } in world metres.
 */
export function fortPointArmour(ring, skip = [10, 11, 12]) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const out = area > 0 ? 1 : -1, rip = createRiprap();
  let n = 0;
  ring.forEach((a, i) => {
    if (skip.includes(i)) return;
    const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, nx = tz * out, nz = -tx * out;
    for (let s = 0; s < L; s += 2.2) {
      const x = a[0] + tx * s, z = a[1] + tz * s, k = n++ * 1.618;
      rip.add(x + nx * 2.4, .9 + .3 * Math.sin(k), z + nz * 2.4, 1.0 + .3 * Math.sin(k * 2.1), 500 + k);
      rip.add(x + nx * 4.4 + tx * .9, .1 + .2 * Math.sin(k * 1.3), z + nz * 4.4 + tz * .9, .85 + .3 * Math.sin(k * 3.3), 500 + k + .21);
      if (n % 2) rip.add(x + nx * 6.0 - tx * .6, -.3, z + nz * 6.0 - tz * .6, .7 + .2 * Math.sin(k * 5.7), 500 + k + .43);
      rip.shore(x + nx * 5.4, z + nz * 5.4, nx, nz);
    }
  });
  const built = rip.build();
  built.rocks.name = 'Fort Point seawall armour';
  built.foam.name = 'Fort Point surf';
  return built;
}
