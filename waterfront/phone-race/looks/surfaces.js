// Side streets, sidewalks and plazas of the packed street, weathered to match the race street: the same worn gray asphalt,
// and concrete with joints, stains and gum in place of one pale tone. Added to the city's own materials; no new picture
// and no new shapes. Call before the first frame.
import { loadPicture } from './picture.js';

const HEAD = /* glsl */ `#include <common>
varying vec3 vWear; uniform sampler2D wearMap;`;
const look = (most) => /* glsl */ `
float bright = dot( ink, vec3( .3, .55, .15 ) ), gray = 1. - smoothstep( ${most}, ${most} + .1, ( max( ink.r, max( ink.g, ink.b ) ) - min( ink.r, min( ink.g, ink.b ) ) ) / max( bright, .01 ) );
vec3 fine = texture2D( wearMap, vWear.xz * .5 ).rgb, wide = texture2D( wearMap, vWear.zx * .043 ).rgb, broad = texture2D( wearMap, vWear.xz * .0117 + .31 ).rgb;
float px = max( length( fwidth( vWear.xz ) ), .002 ), close = 1. - smoothstep( .03, .12, px );`;
const ASPHALT = /* glsl */ `{ vec3 ink = diffuseColor.rgb;${look('.24')}
  float dark = gray * ( 1. - smoothstep( .13, .26, bright ) ), tone = .118 * ( 1. + ( wide.g - .5 ) * .34 + ( broad.g - .5 ) * .42 + ( fine.r - .5 ) * .95 * close );
  tone *= 1. - .4 * ( 1. - smoothstep( .01, .10, texture2D( wearMap, vWear.xz * .071 ).b ) ) * close * smoothstep( .42, .56, broad.g );
  diffuseColor.rgb = mix( ink, vec3( 1.10, 1., .87 ) * tone, dark );
}`;
const CONCRETE = /* glsl */ `if ( vWearUp > .7 || distance( diffuseColor.rgb, vec3( .479, .413, .323 ) ) < .03 ) { // (the second: the pack's curb faces)
  vec3 ink = diffuseColor.rgb;${look('.42')}
  float pale = gray * smoothstep( .16, .30, bright );
  vec2 axis = vWear.x > -1240. ? vec2( .5918, .8061 ) : vec2( .1575, .9875 ); // the street grid here
  vec2 q = vec2( dot( vWear.xz, axis ), dot( vWear.xz, vec2( - axis.y, axis.x ) ) ) / 1.52, slab = floor( q ), e = ( .5 - abs( fract( q ) - .5 ) ) * 1.52;
  float own = fract( sin( dot( slab, vec2( 12.99, 78.23 ) ) ) * 43758.5 ), joint = clamp( ( .016 - min( e.x, e.y ) ) / px + .5, 0., 1. ) * min( 1., .032 / px + .1 );
  vec3 stone = vec3( .285, .268, .238 ) * ( .60 + .62 * wide.g + .5 * ( broad.g - .5 ) + ( fine.r - .5 ) * .30 * close ) * ( 1. - .12 * own * smoothstep( .8, .1, px ) );
  float gum = smoothstep( .80, .86, texture2D( wearMap, vWear.zx * .83 + .4 ).r ) * close; stone *= 1. - .30 * gum;
  stone *= 1. - .62 * joint;
  diffuseColor.rgb = mix( ink, stone, pale * .92 );
}`;

function add(material, body, key) {
  const before = material.onBeforeCompile, name = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.uniforms.wearMap = add.map;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWear;' + (key === 'ground' ? ' varying float vWearUp;' : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = position;' + (key === 'ground' ? ' vWearUp = abs( normal.y );' : ''));
    const at = '#include <normal_fragment_begin>';
    if (!shader.fragmentShader.includes(at)) throw new Error(`no place for the wear in ${material.name}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', HEAD + (key === 'ground' ? ' varying float vWearUp;' : '')).replace(at, body + '\n' + at);
  };
  material.customProgramCacheKey = () => name() + ':phone-wear:1';
  material.needsUpdate = true;
}
add.map = { value: null };

/** shared: the city's surface materials (city/surface.js), as loadSurfaces() gives them. */
export async function weather(shared) {
  add.map.value = await loadPicture();
  for (const m of new Set([shared.road, shared.roadUv])) add(m, ASPHALT, 'road');
  add(shared.ground, CONCRETE, 'ground');
}

/** The curb walks and plazas that the street pack carries as plain shapes. street: loadStreet()'s group. */
export function weatherWalks(street) {
  const seen = new Set();
  street.traverse((o) => { if (/^phone:solid2?$/.test(o.material?.name) && !seen.has(o.material)) { seen.add(o.material); add(o.material, CONCRETE, 'ground'); } });
}
