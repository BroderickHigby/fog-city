// Sidewalks and plazas of the packed street: concrete with joints, stains and gum in place of one pale tone, and worn paint on
// the pier fronts. Added to the street's own materials; no new picture and no new shapes. Call before the first frame.
import { loadPicture, PLAIN_READ } from './picture.js';

const HEAD = /* glsl */ `#include <common>
varying vec3 vWear; varying float vWearUp; uniform sampler2D wearMap;${PLAIN_READ}`;
const look = (most) => /* glsl */ `
float bright = dot( ink, vec3( .3, .55, .15 ) ), gray = 1. - smoothstep( ${most}, ${most} + .1, ( max( ink.r, max( ink.g, ink.b ) ) - min( ink.r, min( ink.g, ink.b ) ) ) / max( bright, .01 ) );
float px = max( length( fwidth( vWear.xz ) ), .002 ), close = 1. - smoothstep( .03, .12, px ), level = plainLevel( vWear.xz ), broad = slow( vWear.xz );
vec3 wide = plain( wearMap, vWear.zx, .043, level ), fine = vec3( .5 ); if ( close > 0. ) fine = plain( wearMap, vWear.xz, .5, level );`;
const concrete = (plaza) => /* glsl */ `if ( vWearUp > .7 || distance( diffuseColor.rgb, vec3( .479, .413, .323 ) ) < .03 ) { // (the second: the pack's curb faces)
  vec3 ink = diffuseColor.rgb;${look('.42')}
  float pale = gray * smoothstep( .16, .30, bright );
  vec2 axis = vWear.x > -1240. ? vec2( .5918, .8061 ) : vec2( .1575, .9875 ); // the street grid here
  vec2 q = vec2( dot( vWear.xz, axis ), dot( vWear.xz, vec2( - axis.y, axis.x ) ) ) / SLAB, slab = floor( q ), e = ( .5 - abs( fract( q ) - .5 ) ) * SLAB;
  float own = fract( sin( dot( slab, vec2( 12.99, 78.23 ) ) ) * 43758.5 ), joint = clamp( ( .016 - min( e.x, e.y ) ) / px + .5, 0., 1. ) * min( 1., .032 / px + .1 );
  vec3 stone = vec3( .285, .268, .238 ) * ( .60 + .62 * wide.g + .5 * ( broad - .5 ) + ( fine.r - .5 ) * .30 * close ) * ( 1. - .12 * own * smoothstep( .8, .1, px ) );
${plaza ? `// the plaza at the Ferry Building: bands of light granite between fields of dark granite, as in the photos
  vec2 field = vec2( mod( q.x * SLAB, 9.12 ), mod( q.y * SLAB, 13.68 ) ); float light_ = max( step( field.x, 2.28 ), step( field.y, 1.52 ) ), here = step( -330., q.x * SLAB ) * step( q.x * SLAB, 330. ) * step( abs( q.y * SLAB ), 130. );
  stone *= mix( 1., mix( .50 + .16 * own, 1.02, light_ ), here );` : ''}
  stone *= 1. - .30 * smoothstep( .74, .80, fine.r ); // chewing gum
  stone *= 1. - .62 * joint;
  diffuseColor.rgb = mix( ink, stone, pale * .92 );
} else if ( vWearUp < .3 ) { // painted walls (the pier fronts): rain marks, patches of old paint, dirt thrown up at the foot
  vec3 ink = diffuseColor.rgb; float bright = dot( ink, vec3( .3, .55, .15 ) ), along = dot( vWear.xz, vec2( .62, .78 ) ), px = max( length( fwidth( vWear ) ), .002 );
  vec2 wall = vec2( along, vWear.y ); float level = plainLevel( wall ); vec3 patches = plain( wearMap, wall, .037, level ), runs = texture2D( wearMap, vec2( along * .19, vWear.y * .013 ) ).rgb, fine = plain( wearMap, wall, .41, level );
  float wear = ( .90 + .18 * patches.g ) * ( 1. - .20 * smoothstep( .45, .8, runs.g ) ) * ( 1. + ( fine.r - .5 ) * .16 * ( 1. - smoothstep( .03, .12, px ) ) );
  if ( vWear.x > -1700. ) wear *= mix( .74, 1., smoothstep( 3.1, 5., vWear.y + patches.r * .8 ) );
  diffuseColor.rgb = ink * mix( vec3( 1. ), vec3( 1.02, 1., .95 ) * wear, smoothstep( .16, .34, bright ) );
}`;

function add(material, body, key) {
  const before = material.onBeforeCompile, name = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.uniforms.wearMap = add.map;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWear; varying float vWearUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = position; vWearUp = abs( normal.y );');
    const at = '#include <normal_fragment_begin>';
    if (!shader.fragmentShader.includes(at)) throw new Error(`no place for the wear in ${material.name}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', HEAD).replace(at, body.replaceAll('SLAB', key === 'plaza' ? '.76' : '1.52') + '\n' + at);
  };
  material.customProgramCacheKey = () => name() + ':phone-wear:5:' + key;
  material.needsUpdate = true;
}
add.map = { value: null };

/** The curb walks and plazas that the street pack carries as plain shapes. street: loadStreet()'s group. */
export async function weatherWalks(street) {
  add.map.value = await loadPicture();
  const seen = new Set();
  street.traverse((o) => { const kind = /^phone:(solid2?|over)$/.exec(o.material?.name)?.[1]; if (kind && !seen.has(o.material)) { seen.add(o.material); add(o.material, concrete(kind === 'over'), kind === 'over' ? 'plaza' : 'ground'); } });
}
