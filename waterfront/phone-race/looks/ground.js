// The open ground of the packed street (plazas, yards, lots, lawns) and the streets beside the race. The full city's ground program
// reads nine pictures, works out eight noises and tests six places far apart in every pixel, and may throw the pixel away.
// These read the looks' shared picture twice, and once from about 60 m on. The shore is cut into the shapes (scripts/assets/phone-ground-cut.mjs).
import * as T from 'three';
import { STONE, bands } from './concrete.mjs';
import { loadPicture, PLAIN_READ } from './picture.js';

const HEAD = /* glsl */ `#include <common>
varying vec3 vSpot; varying float vUp; uniform sampler2D groundMap;${PLAIN_READ}`;
const GROUND = /* glsl */ `#include <color_fragment>
{ vec3 ink = diffuseColor.rgb;
  // the pack's olive gray city land is weathered concrete
  float lot = ( 1. - smoothstep( .02, .06, length( ink / max( ink.g, .001 ) * .298 - vec3( .29, .298, .231 ) ) ) ) * smoothstep( .2, .25, ink.g ) * ( 1. - smoothstep( .35, .4, ink.g ) );
  ink *= mix( vec3( 1. ), vec3( 1.45, 1.38, 1.36 ), lot );
  float bright = dot( ink, vec3( .3, .55, .15 ) ), spread = max( ink.r, max( ink.g, ink.b ) ) - min( ink.r, min( ink.g, ink.b ) );
  float px = max( length( fwidth( vSpot.xz ) ), .002 ), close = 1. - smoothstep( .03, .14, px ), level = plainLevel( vSpot.xz ), broad = slow( vSpot.xz );
  vec3 wide = plain( groundMap, vSpot.zx, .043, level ), fine = vec3( .5 ); if ( close > 0. ) fine = plain( groundMap, vSpot.xz, .5, level );
  // grass: what is green, and every slope too steep to pave
  ink *= mix( vec3( 1. ), vec3( 1.045, 1.005, .94 ), 1. - smoothstep( .035, .12, spread ) ); // (sunlit concrete is a warm gray)
  float green = max( clamp( .4 + ( ink.g - ink.r ) / max( bright, .02 ) * 1.3, 0., 1. ), smoothstep( .991, .978, vUp ) ) * step( ink.b, ink.g * 1.02 );
  float grass = smoothstep( .42, .58, green + ( wide.g - .5 ) * .5 + ( fine.r - .5 ) * .35 * close ), dry = smoothstep( .44, .66, broad * .6 + wide.r * .4 );
  // concrete in slabs, along the street grid
  vec2 axis = vSpot.x > -1240. ? vec2( .5918, .8061 ) : vec2( .1575, .9875 ), q = vec2( dot( vSpot.xz, axis ), dot( vSpot.xz, vec2( - axis.y, axis.x ) ) ) / 1.52, slab = floor( q ), e = ( .5 - abs( fract( q ) - .5 ) ) * 1.52;
  float own = fract( sin( dot( slab, vec2( 12.99, 78.23 ) ) ) * 43758.5 ), joint = clamp( ( .016 - min( e.x, e.y ) ) / px + .5, 0., 1. ) * min( 1., .032 / px + .1 );
  vec3 stone = ${STONE} * ( .60 + .62 * wide.g + .5 * ( broad - .5 ) + ( fine.r - .5 ) * .34 * close ) * ( 1. - .12 * own * smoothstep( .8, .1, px ) ) * ( 1. - .62 * joint );${bands( 'q * 1.52', 'own' )}
  float pale = ( 1. - smoothstep( .42, .52, spread / max( bright, .01 ) ) ) * smoothstep( .16, .30, bright );
  vec3 blade = mix( vec3( .070, .108, .026 ), vec3( .165, .150, .060 ), dry * .55 ) * ( .72 + .56 * wide.g ) * ( 1. + ( fine.r - .5 ) * 2. * close );
  diffuseColor.rgb = mix( mix( ink * ( .92 + .16 * wide.g ), stone, pale * .92 ), blade, grass );
}`;

// The streets beside the race: the same worn gray asphalt as the race street. Paint and pale gutters keep their own color.
const STREET = /* glsl */ `#include <color_fragment>
{ vec3 ink = diffuseColor.rgb; float bright = dot( ink, vec3( .3, .55, .15 ) ), spread = max( ink.r, max( ink.g, ink.b ) ) - min( ink.r, min( ink.g, ink.b ) );
  float dark = ( 1. - smoothstep( .24, .34, spread / max( bright, .01 ) ) ) * ( 1. - smoothstep( .13, .26, bright ) );
  float close = 1. - smoothstep( .03, .12, max( length( fwidth( vSpot.xz ) ), .002 ) ), level = plainLevel( vSpot.xz ), broad = slow( vSpot.xz );
  vec3 wide = plain( groundMap, vSpot.zx, .043, level ), fine = vec3( .5 ); if ( close > 0. ) fine = plain( groundMap, vSpot.xz, .5, level );
  float tone = .098 * ( 1. + ( wide.g - .5 ) * .34 + ( broad - .5 ) * .42 + ( fine.r - .5 ) * .95 * close );
  tone *= 1. - .4 * ( 1. - smoothstep( .01, .10, wide.b ) ) * close * smoothstep( .42, .56, broad );
  diffuseColor.rgb = mix( ink, vec3( 1.10, 1., .87 ) * tone, dark );
}`;

function make(name, map, body, options) {
  const material = new T.MeshStandardMaterial({ name, vertexColors: true, roughness: .97, metalness: 0, ...options });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.groundMap = { value: map };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot; varying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position; vUp = abs( normal.y );');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', HEAD).replace('#include <color_fragment>', body);
  };
  material.customProgramCacheKey = () => `phone-look:${name}:3`;
  return material;
}

/** Put the light programs in the place of the full city's. shared: the city's surface materials (city/surface.js); call before loadStreet(). */
export async function lightGround(shared) {
  const map = await loadPicture();
  shared.ground = make('fc:ground', map, GROUND);
  // (flat: the sides come from the shapes themselves, so the pack carries none)
  shared.road = shared.roadUv = make('fc:road', map, STREET, { flatShading: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
}
