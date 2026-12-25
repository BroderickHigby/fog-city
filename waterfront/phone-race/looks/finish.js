// The finish arch on Marina Boulevard, and a checkered line on the road at every start and finish. The way back begins behind
// the same arch and ends at another one before the Ferry Building, which only stands there on that way. Two draws, no pictures of its own: the checks, the cloth and the wear come from the shader and the shared 512 px picture.
import * as T from 'three';
import { arch, line } from './finish-shape.mjs';
import { curbTop } from './barrier-shape.mjs';
import { backFinish } from '../way-back.mjs';
import { loadPicture } from './picture.js';

const LIFT_M = .2, CHECK_M = .5;
const CHECKS = /* glsl */ `
float checks( vec2 p ) { // black and white squares, smoothed over one pixel and gray in the distance
  vec2 w = max( fwidth( p ), 1e-4 ), i = 2. * ( abs( fract( ( p - .5 * w ) * .5 ) - .5 ) - abs( fract( ( p + .5 * w ) * .5 ) - .5 ) ) / w;
  return .5 - .5 * i.x * i.y;
}`;
const ARCH = /* glsl */ `#include <color_fragment>
{ vec3 worn = texture2D( grainMap, vAt.xy * .21 ).rgb;
  vec3 metal = vec3( .56, .57, .58 ), check = mix( vec3( .02 ), vec3( .80 ), checks( vec2( vAt.x, vAt.y - ${(4.9).toFixed(1)} ) / .22 ) );
  // printed cloth: soft folds between the ties
  float fold = sin( vAt.x * 5.1 + sin( vAt.x * 1.7 ) * 2. ) * .5 + .5;
  vec3 cloth = vec3( .62, .085, .018 );
  diffuseColor.rgb = vKind < .5 ? metal : vKind < 1.5 ? check : vKind < 2.5 ? cloth : vKind < 3.5 ? vec3( .86, .85, .82 ) : vec3( .40, .385, .355 ) * ( .7 + .5 * worn.g );
  if ( vKind > .5 && vKind < 3.5 ) diffuseColor.rgb *= .88 + .12 * fold;
}`;
const LINE = /* glsl */ `#include <color_fragment>
{ vec2 p = vAt.xz;
  vec3 fine = texture2D( grainMap, p * .5 ).rgb, wide = texture2D( grainMap, p.yx * .13 ).rgb;
  float worn = mix( .86, smoothstep( .30, .60, .62 + ( fine.r - .5 ) * 1.1 - ( wide.g - .5 ) * .5 ), 1. - smoothstep( 12., 45., abs( vViewPosition.z ) ) );
  diffuseColor.rgb = mix( vec3( .115, .105, .092 ), mix( vec3( .028 ), vec3( .62, .605, .565 ), checks( p / ${CHECK_M.toFixed(2)} ) ), worn );
}`;

function paint(name, body, grain, options) {
  const m = new T.MeshStandardMaterial({ name, metalness: 0, ...options });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: grain };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind; attribute vec3 local; varying float vKind; varying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = kind; vAt = local;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKind; varying vec3 vAt; uniform sampler2D grainMap;' + CHECKS).replace('#include <color_fragment>', body);
  };
  m.customProgramCacheKey = () => `phone-look:${name}:1`;
  return m;
}

/** Add them. Returns { group, update(), turn(back), dispose(), info() }. */
export async function build({ scene, data, ground, shadows = true }) {
  const grain = await loadPicture(), group = new T.Group(), { start, finish, points, step } = data.race, top = curbTop(data.curbs.segments), drop = function () { this.array = null; };
  group.name = 'phone-finish'; let triangles = 0;
  const place = (at, x, z) => { const s = Math.sin(at.heading), c = Math.cos(at.heading); return [at.x + x * c - z * s, at.z + x * s + z * c]; };
  const add = (name, parts, material) => {
    const position = [], normal = [], local = [], kind = [], index = [];
    for (const { shape, at, y } of parts) {
      const base = position.length / 3;
      for (let i = 0; i < shape.position.length; i += 3) {
        const [px, py, pz] = shape.position.slice(i, i + 3), [x, z] = place(at, px, pz), [nx, ny, nz] = shape.normal ? shape.normal.slice(i, i + 3) : [0, 1, 0], s = Math.sin(at.heading), c = Math.cos(at.heading);
        position.push(x, py + y, z); normal.push(nx * c - nz * s, ny, nx * s + nz * c); local.push(px, py, pz); kind.push(shape.kind?.[i / 3] ?? 0);
      }
      for (const i of shape.index) index.push(base + i);
    }
    const g = new T.BufferGeometry(), set = (key, a) => { a.onUpload(drop); g.setAttribute(key, a); };
    set('position', new T.BufferAttribute(new Float32Array(position), 3)); g.computeBoundingSphere();
    set('normal', new T.BufferAttribute(Int8Array.from(normal, (v) => Math.round(v * 127)), 3, true)); set('local', new T.BufferAttribute(new Float32Array(local), 3)); set('kind', new T.BufferAttribute(new Uint8Array(kind), 1));
    const list = new T.BufferAttribute(new Uint16Array(index), 1); list.onUpload(drop); g.setIndex(list);
    const mesh = new T.Mesh(g, material); mesh.name = 'phone-finish:' + name; mesh.matrixAutoUpdate = false; mesh.receiveShadow = shadows; group.add(mesh); triangles += index.length / 3;
    return mesh;
  };
  // the towers stand on the walk, behind the curb
  const archAt = (at) => { const half = Math.max(at.left, at.right) + .85; return { shape: arch(half), at, y: Math.min(...[-1, 1].map((side) => { const [x, z] = place(at, side * half, 0); return top(x, z) ?? ground(x, z) + LIFT_M; })) }; };
  const cloth = paint('finish-arch', ARCH, grain, { roughness: .55, envMapIntensity: 1.1 }), checks = paint('finish-line', LINE, grain, { roughness: .8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), theirs = backFinish(data.race);
  add('arch', [archAt(finish)], cloth).castShadow = shadows;
  const lineAt = (at) => { const p = points[Math.round(at.s / step)], wide = at.left ?? p[4]; return { shape: line(wide - .45, (x, z) => ground(...place(at, x, z)) + LIFT_M + .012), at, y: 0 }; };
  add('lines', [lineAt(start), lineAt(finish)], checks).renderOrder = 2;
  const back = [add('arch-back', [archAt(theirs)], cloth), add('line-back', [lineAt(theirs), ...(data.race.backStart ? [lineAt(backFinish(data.race, data.race.backStart))] : [])], checks)];
  back[0].castShadow = shadows; back[1].renderOrder = 2;
  const turn = (on) => { for (const mesh of back) mesh.visible = on; };
  turn(false); scene.add(group);
  return { group, update() {}, turn, dispose() { group.removeFromParent(); for (const mesh of group.children) { mesh.geometry.dispose(); mesh.material.dispose(); } }, info: () => ({ draws: 2, triangles }) };
}
