// Grass blades near the cab on the mapped coastal meadows (turf.mjs places them).
//
// One instanced draw: every tuft is a clump of six tapered, curved blades. The tufts come from 8 m
// chunks that are built once, nearest first, within a small time budget per frame, and kept
// while the cab is near. Each chunk's tufts are sorted by rank, so a chunk farther away
// contributes a prefix of its list.
//
// The shader fades every tuft with the same distance rule before the list drops it, so tufts
// never pop. Blades widen with camera distance to stay about a pixel wide (thin geometry
// shimmers), and lie down under the cab's body. Colours are the photographed ground colour
// under each tuft, darker at the root, in the coastal turf's growth patch (turf.mjs turfPatch).
import * as T from 'three';
import { TURF_COLOR } from './coastal-shader.mjs';
import { fcUniforms } from '../../src/render/materials.ts';
import { LAWN_SUN_GLSL, lawnLightGLSL } from '../../src/render/lawn-look.ts';
import { CHUNK_M, TUFT_STRIDE, chunkTufts, chunkDistance, keepAt, keptCount, boxWithin } from './turf.mjs';

export const BLADE_QUALITY = Object.freeze({
  high: Object.freeze({ radius: 40, near: 4.5, power: 1.9, capacity: 14000, budgetMs: 2.5 }),
  low: Object.freeze({ radius: 24, near: 3, power: 2.1, capacity: 4000, budgetMs: 1.5 }),
});
/** The cab moves this far before the instance list is rebuilt; the shader fade has this slack. */
const REBUILD_M = 1;
/** Chunks are dropped this far beyond the blade radius. */
const KEEP_M = 48;

/**
 * One tuft: six tapered blades of three segments (42 vertices, 30 triangles) spread over
 * about 10 cm, fanned outward, and of different lengths, as a clump of turf grows.
 */
function tuftGeometry() {
  const rows = [0, 0.38, 0.72, 1];
  const blades = [];
  for (let k = 0; k < 6; k++) {
    const angle = k * 2.39996 + 0.4;
    const radius = 0.018 + 0.075 * Math.sqrt((k + 0.5) / 6);
    blades.push({
      ox: Math.cos(angle) * radius, oz: Math.sin(angle) * radius,
      // Facing outward from the clump centre, so each blade leans away from it.
      yaw: Math.PI / 2 - angle + 0.35 * Math.sin(k * 7.1),
      h: 1 - 0.42 * ((k * 0.618) % 1),
      lean: 0.12 + 0.3 * ((k * 0.382 + 0.2) % 1),
    });
  }
  const position = [], blade = [], lean = [], index = [];
  for (const b of blades) {
    const base = position.length / 3;
    rows.forEach((t, k) => {
      const taper = 1 - 0.85 * Math.pow(t, 1.3);
      const n = k < rows.length - 1 ? 2 : 1;
      if (n === 2) position.push(-0.5 * taper, t, 0, 0.5 * taper, t, 0);
      else position.push(0, t, 0);
      for (let v = 0; v < n; v++) {
        blade.push(b.ox, b.oz, b.yaw, b.h);
        lean.push(b.lean);
      }
    });
    for (let k = 0; k < rows.length - 2; k++) {
      const a = base + k * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const last = base + (rows.length - 2) * 2;
    index.push(last, last + 1, last + 2);
  }
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('blade', new T.Float32BufferAttribute(blade, 4));
  g.setAttribute('bladeLean', new T.Float32BufferAttribute(lean, 1));
  // The shader sets each blade's normal. three.js draws geometry without one flat-shaded.
  g.setAttribute('normal', new T.Float32BufferAttribute(new Float32Array(position.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  return g;
}

const VERTEX_PARS = /* glsl */ `
attribute vec4 blade;
attribute float bladeLean;
attribute vec4 tuftA;
attribute vec4 tuftB;
attribute vec3 tuftC;
attribute float tuftD;
uniform vec4 grassFocus;
uniform vec3 grassKeep;
varying vec3 vGrass;
varying float vGrassT;
varying float vGrassVar;
varying vec3 vGrassPatch;
varying float vGrassCanopy;
`;
const VERTEX_NORMAL = /* glsl */ `
float grassYaw = tuftA.w + blade.z;
vec3 objectNormal = normalize( vec3( sin( grassYaw ), 1.7, cos( grassYaw ) ) );
`;
const VERTEX_BEGIN = /* glsl */ `
vec3 root = tuftA.xyz;
float dCar = length(vec3(root.xz - grassFocus.xy, max(0.0, cameraPosition.y - root.y - 3.0)));
float keep = min( 2.0, 1.25 * pow( grassKeep.x / max( dCar, 0.01 ), grassKeep.y ) );
float alive = ( 1.0 - smoothstep( keep * 0.8, keep, tuftB.z ) ) * ( 1.0 - smoothstep( grassKeep.z * 0.82, grassKeep.z, dCar ) );
vec2 rel = root.xz - grassFocus.xy;
vec2 ahead = vec2( sin( grassFocus.z ), - cos( grassFocus.z ) );
vec2 across = vec2( - ahead.y, ahead.x );
float under = ( 1.0 - smoothstep( 2.1, 2.6, abs( dot( rel, ahead ) ) ) ) * ( 1.0 - smoothstep( 0.8, 1.1, abs( dot( rel, across ) ) ) );
float bladeH = tuftB.x * blade.w * alive * ( 1.0 - 0.75 * under );
float dCam = distance( cameraPosition, root );
float bladeW = tuftB.y * max( 0.55, dCam / 9.0 ) * step( 0.002, bladeH );
// Clumps of taller grass spread wider.
float spread = clamp( 0.85 + tuftB.x * 2.2, 0.9, 1.5 ) * min( 1.0, alive * 3.0 );
float t = position.y;
float cy = cos( grassYaw ), sy = sin( grassYaw );
float lean = bladeLean * ( 0.6 + tuftB.x * 2.0 ) + tuftB.w * 0.5 + under * 1.4;
vec3 local = vec3( position.x * bladeW, t * bladeH, lean * t * t * bladeH );
local.y *= inversesqrt( 1.0 + lean * lean * t * t );
// Wind: two slow travelling waves from the west-northwest, stronger at the tips of tall grass.
float wave = sin( dot( root.xz, vec2( 0.23, 0.09 ) ) - grassFocus.w * 1.7 ) * 0.6
           + sin( dot( root.xz, vec2( 0.06, 0.31 ) ) - grassFocus.w * 2.9 + blade.z ) * 0.4;
vec2 sway = vec2( 0.93, 0.36 ) * ( 0.35 + 0.65 * wave ) * t * t * bladeH * 0.32;
float ct = cos( tuftA.w ), st = sin( tuftA.w );
vec2 offset = vec2( ct * blade.x + st * blade.y, - st * blade.x + ct * blade.y ) * spread;
vec3 transformed = root + vec3( offset.x, 0.0, offset.y )
  + vec3( cy * local.x + sy * local.z + sway.x, local.y, - sy * local.x + cy * local.z + sway.y );
vGrass = tuftC;
vGrassT = t;
vGrassVar = fract( tuftB.z * 37.0 + blade.z * 0.61 );
// The coastal turf's own growth patch at the tuft (coastal-shader.mjs FRAGMENT_TURF's tint, weighted by
// turf.mjs turfPatch), so near blades and the turf beyond them share the lush and thin patches instead of
// meeting in a ring. A planted bed (-1) stands on another lawn: no patch, plain sunlight.
vGrassCanopy = step( 0.0, tuftD );
vGrassPatch = mix( vec3( 1.0 ), mix( vec3( 0.76, 0.86, 0.91 ), vec3( 1.28, 1.12, 0.84 ), clamp( tuftD, 0.0, 1.0 ) ), vGrassCanopy );
`;
const FRAGMENT_PARS = /* glsl */ `
${TURF_COLOR}
${LAWN_SUN_GLSL}
uniform float grassWet;
varying vec3 vGrass;
varying float vGrassT;
varying float vGrassVar;
varying vec3 vGrassPatch;
varying float vGrassCanopy;
`;
// The photographed ground colour under a tuft averages blades, soil and shade. A blade is
// lighter: green-grey and shaded at the root, sunlit toward the tip. Each blade varies.
const FRAGMENT_COLOR = /* glsl */ `
vec3 leafColor = turfColor( vGrass, dot( vGrass, vec3( 0.2126, 0.7152, 0.0722 ) ) ) * vGrassPatch;
vec3 grassRoot = leafColor * vec3( 0.72, 0.79, 0.71 );
vec3 grassTip = leafColor * mix( vec3( 1.08, 1.28, 0.98 ), vec3( 1.62, 1.44, 0.88 ), vGrassVar );
diffuseColor.rgb = mix( grassRoot, grassTip, smoothstep( 0.0, 0.85, vGrassT ) ) * ( 0.86 + 0.28 * vGrassVar ) * ( 1.0 - 0.14 * grassWet );
`;
// Grass is a diffuse surface. With mostly upward normals seen from the side, the sky's Fresnel
// reflection turned every blade grey. On the coastal turf the sun's light goes through the canopy response
// of every lawn (src/render/lawn-look.ts), as on the turf itself: lighter down-sun, glowing yellow-green
// toward a low sun.
const FRAGMENT_LIGHT = /* glsl */ `
#include <lights_fragment_end>
${lawnLightGLSL('vGrassCanopy')}
reflectedLight.directSpecular *= 0.0;
reflectedLight.indirectSpecular *= 0.0;
`;
// Both faces take the same, mostly upward normal: a blade is thin and lets light through.
const FRAGMENT_NORMAL = /* glsl */ `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
vec3 normal = normalize( vNormal );
vec3 nonPerturbedNormal = normal;
`;

function swap(source, target, replacement) {
  if (!source.includes(target)) throw new Error('grass blade shader: ' + target + ' not found');
  return source.replace(target, replacement);
}

/** Patch a MeshStandardMaterial shader ({vertexShader, fragmentShader}) in place. */
export function patchBladeShader(shader) {
  let v = shader.vertexShader, f = shader.fragmentShader;
  v = swap(v, '#include <common>', '#include <common>\n' + VERTEX_PARS);
  v = swap(v, '#include <beginnormal_vertex>', VERTEX_NORMAL);
  v = swap(v, '#include <begin_vertex>', VERTEX_BEGIN);
  f = swap(f, '#include <common>', '#include <common>\n' + FRAGMENT_PARS);
  f = swap(f, '#include <color_fragment>', '#include <color_fragment>\n' + FRAGMENT_COLOR);
  f = swap(f, '#include <normal_fragment_begin>', FRAGMENT_NORMAL);
  f = swap(f, '#include <lights_fragment_end>', FRAGMENT_LIGHT);
  shader.vertexShader = v;
  shader.fragmentShader = f;
  return shader;
}

/**
 * The coastal turf's share of the canopy response (ground.js, after coastal-shader.mjs's patch): the same
 * sun response as the blades, weighted by the shader's turf cover so sand, paths and pavement keep Lambert.
 */
export function patchTurfLight(shader) {
  shader.fragmentShader = swap(shader.fragmentShader, '#include <common>', '#include <common>\n' + LAWN_SUN_GLSL);
  shader.fragmentShader = swap(shader.fragmentShader, '#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + lawnLightGLSL('turf'));
  return shader;
}

export function createBladeField(scene, { ground, quality = 'high', wet = { value: 0 } }) {
  const spec = BLADE_QUALITY[quality] ?? BLADE_QUALITY.high;
  const uniforms = {
    // Surface wetness 0..1, shared with the city's road and ground materials.
    grassWet: wet,
    // Night 0..1: the canopy's sun response fades out.
    fcNight: fcUniforms.fcNight,
    grassFocus: { value: new T.Vector4(0, 0, 0, 0) },
    grassKeep: { value: new T.Vector3(spec.near, spec.power, spec.radius) },
  };
  const geometry = tuftGeometry();
  const storage = new Float32Array(spec.capacity * TUFT_STRIDE);
  const buffer = new T.InstancedInterleavedBuffer(storage, TUFT_STRIDE, 1).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('tuftA', new T.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('tuftB', new T.InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('tuftC', new T.InterleavedBufferAttribute(buffer, 3, 8));
  geometry.setAttribute('tuftD', new T.InterleavedBufferAttribute(buffer, 1, 11));
  geometry.instanceCount = 0;
  const material = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0, side: T.DoubleSide });
  material.name = 'coastal-grass-blades';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchBladeShader(shader);
  };
  material.customProgramCacheKey = () => 'coastal-grass-blades:v5';
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Coastal grass blades';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.visible = false;
  scene.add(mesh);

  const rasters = [];
  const chunks = new Map();
  let built = { x: Infinity, z: Infinity }, dirty = false, instances = 0, generated = 0;

  function wanted(x, z) {
    const out = [];
    const r = spec.radius + CHUNK_M;
    for (const raster of rasters) {
      if (!boxWithin(raster.bounds, x, z, r)) continue;
      const [x0, z0, x1, z1] = raster.bounds;
      for (let cx = Math.floor(Math.max(x0, x - r) / CHUNK_M); cx <= Math.floor(Math.min(x1, x + r) / CHUNK_M); cx++)
        for (let cz = Math.floor(Math.max(z0, z - r) / CHUNK_M); cz <= Math.floor(Math.min(z1, z + r) / CHUNK_M); cz++) {
          const d = chunkDistance(cx, cz, x, z);
          if (d <= spec.radius + REBUILD_M) out.push({ key: raster.site.id + ':' + cx + ',' + cz, raster, cx, cz, d });
        }
    }
    return out.sort((a, b) => a.d - b.d);
  }

  // Copy each chunk's kept tufts into the instance buffer. A chunk inside the full-density
  // disc is copied whole; farther ones are filtered tuft by tuft with the shader's own rule
  // (eased by REBUILD_M, since the cab moves before the next rebuild).
  function assemble(x, z, list) {
    let n = 0;
    for (const want of list) {
      const chunk = chunks.get(want.key);
      if (!chunk || !chunk.data.length) continue;
      const data = chunk.data;
      const prefix = keptCount(data, keepAt(Math.max(0, want.d - REBUILD_M), spec.near, spec.power));
      if (keepAt(want.d + CHUNK_M * Math.SQRT2 + REBUILD_M, spec.near, spec.power) >= 1) {
        const count = Math.min(prefix, spec.capacity - n);
        storage.set(data.subarray(0, count * TUFT_STRIDE), n * TUFT_STRIDE);
        n += count;
      } else {
        for (let i = 0; i < prefix && n < spec.capacity; i++) {
          const o = i * TUFT_STRIDE;
          const d = Math.hypot(data[o] - x, data[o + 2] - z);
          if (data[o + 6] >= keepAt(Math.max(0, d - REBUILD_M), spec.near, spec.power) || d > spec.radius + REBUILD_M) continue;
          storage.set(data.subarray(o, o + TUFT_STRIDE), n * TUFT_STRIDE);
          n++;
        }
      }
      if (n >= spec.capacity) break;
    }
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, n * TUFT_STRIDE);
    buffer.needsUpdate = true;
    geometry.instanceCount = n;
    mesh.visible = n > 0;
    instances = n;
    built = { x, z };
  }

  return {
    mesh,
    uniforms,
    /** Add a site's turf raster (turf.mjs turfRaster). */
    addSite(raster) {
      rasters.push(raster);
      dirty = true;
    },
    /** Once per frame with the cab ({x, z, heading}) and the time in seconds. */
    update(focus, seconds, eyeY) {
      uniforms.grassFocus.value.set(focus.x, focus.z, focus.heading ?? 0, seconds);
      if (!rasters.length) return;
      if (Number.isFinite(eyeY) && eyeY - ground(focus.x, focus.z) > spec.radius + 8) {
        mesh.visible = false;
        return;
      }
      mesh.visible = instances > 0;
      const list = wanted(focus.x, focus.z);
      const start = performance.now();
      for (const want of list) {
        if (chunks.has(want.key)) continue;
        if (performance.now() - start > spec.budgetMs) break;
        chunks.set(want.key, { data: chunkTufts(want.raster, want.cx, want.cz, want.raster.ground ?? ground), cx: want.cx, cz: want.cz });
        generated++;
        dirty = true;
      }
      for (const [key, chunk] of chunks)
        if (chunkDistance(chunk.cx, chunk.cz, focus.x, focus.z) > spec.radius + KEEP_M) chunks.delete(key);
      if (dirty || Math.hypot(focus.x - built.x, focus.z - built.z) > REBUILD_M) {
        dirty = false;
        assemble(focus.x, focus.z, list);
      }
    },
    info: () => ({ tufts: instances, chunks: chunks.size, generated, capacity: spec.capacity, radius: spec.radius }),
  };
}
