// Dents in the drawn cars. A shader bends a car's body where a hit was (crash.mjs) and takes the paint off there, so a car with
// dents needs no shape, no picture and no draw of its own: every car of an instanced draw has its dents as numbers beside its place.
import * as T from 'three';
import { CRASH, WHOLE } from './crash.mjs';

const EACH = [...Array(CRASH.dent.most).keys()], each = (text) => EACH.map(text).join('\n');

// dentAt: how wide (m, 0: none), then the place in the car's own space; dentIn: the push (m), then how much of the paint is gone.
// A place p moves by push * w, and w falls from 1 in the middle to 0 at the rim. Sheet metal folds: the ripples `fold` lie across
// the dent. The normals turn with the slope of w, as those of a bent surface do.
const HEAD = `${each((i) => `attribute vec4 dentAt${i}; attribute vec4 dentIn${i};`)}
void dentBy( vec4 at, vec4 push, inout vec3 p, inout vec3 n, inout float bare ) {
  vec3 away = p - at.yzw; float left = at.x > 0. ? 1. - dot( away, away ) / ( at.x * at.x ) : 0.;
  if ( left <= 0. ) return;
  const vec3 k1 = vec3( 17., 23., 13. ), k2 = vec3( - 11., 15., 25. ); float a = dot( p, k1 ), b = dot( p, k2 ), w = left * left, fold = 1. + .34 * sin( a ) * sin( b );
  vec3 slope = - 4. * left / ( at.x * at.x ) * fold * away + .34 * w * ( cos( a ) * sin( b ) * k1 + sin( a ) * cos( b ) * k2 );
  p += push.xyz * w * fold; n = normalize( n - slope * dot( push.xyz, n ) / max( .45, 1. + dot( push.xyz, slope ) ) );
  bare = max( bare, push.w * smoothstep( 0., .55, left ) );
}`;
const BEND = `vec3 bent = position; float bare = 0.;\n${each((i) => `dentBy( dentAt${i}, dentIn${i}, bent, objectNormal, bare );`)}`;
/** The changes of a vertex shader for a body that can be bent. */
export const bendVertex = (text) => text.replace('#include <common>', `#include <common>\n${HEAD}`)
  .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${BEND}`).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = bent;');

const SCRATCHED = `varying vec4 vDent;
float dentHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float dentNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); return mix( mix( dentHash( i ), dentHash( i + vec2( 1., 0. ) ), f.x ), mix( dentHash( i + vec2( 0., 1. ) ), dentHash( i + 1. ), f.x ), f.y ); }`;
// (scratches run along the car; between them the paint comes off in flakes, down to the primer and the metal)
const GONE = `float gone = 0.;
if ( vDent.w > .02 ) {
  float along = vDent.z + vDent.x, scratch = dentNoise( vec2( vDent.y * 80., along * 3. ) ), flake = dentNoise( vec2( vDent.y * 15. + vDent.x * 8., vDent.z * 14. + vDent.x * 9. ) );
  gone = smoothstep( .5, .66, vDent.w * .7 + ( scratch * .55 + flake * .45 ) * .55 - .14 );
  diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( .035 ), vec3( .24, .25, .26 ), scratch * scratch ), gone );
}`;
/** Let hits bend a material's cars. `paint`: they scratch it too. */
export function bend(material, { paint = false } = {}) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey?.() ?? '';
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.vertexShader = bendVertex(shader.vertexShader);
    if (!paint) return;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec4 vDent;').replace('transformed = bent;', 'transformed = bent; vDent = vec4( position, bare );');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${SCRATCHED}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${GONE}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, .6, gone );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix( metalnessFactor, .3, gone );')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n\tmaterial.clearcoat *= 1. - gone;\n#endif');
  };
  material.customProgramCacheKey = () => `${key}|dents:${paint ? 'paint' : 'plain'}:1`;
  return material;
}

/** Room for the dents of `most` cars in an instanced shape: all of them whole. Every shape with such a material needs it. */
export function roomForDents(mesh, most = mesh.count) {
  for (const i of EACH) for (const name of ['dentAt', 'dentIn']) mesh.geometry.setAttribute(name + i, new T.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(T.DynamicDrawUsage));
  mesh.userData.dents = Array(most).fill(WHOLE);
  return mesh;
}
/** The dents of car `n` of that shape, as crash.dents gives them. (A list that is there already costs nothing.) */
export function putDents(mesh, n, list = WHOLE) {
  const { dents } = mesh.userData; if (dents[n] === list) return;
  dents[n] = list;
  for (const i of EACH) {
    const at = mesh.geometry.attributes[`dentAt${i}`], into = mesh.geometry.attributes[`dentIn${i}`], it = list[i];
    if (it) { at.setXYZW(n, it.wide, it.x, it.y, it.z); into.setXYZW(n, ...it.push, it.bare); } else { at.setXYZW(n, 0, 0, 0, 0); into.setXYZW(n, 0, 0, 0, 0); }
    at.needsUpdate = into.needsUpdate = true;
  }
}
