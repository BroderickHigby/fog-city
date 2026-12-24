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
// Open ground: mown and dry grass with a ragged edge, in place of a green haze; every slope too steep to pave is grass.
const EARTH = /* glsl */ `{ vec3 ink = diffuseColor.rgb; float bright = dot( ink, vec3( .3, .55, .15 ) );
  vec3 fine = texture2D( wearMap, vWear.xz * .43 ).rgb, wide = texture2D( wearMap, vWear.zx * .061 ).rgb, broad = texture2D( wearMap, vWear.xz * .0137 + .31 ).rgb;
  float px = max( length( fwidth( vWear.xz ) ), .002 ), close = 1. - smoothstep( .03, .16, px );
  float green = max( clamp( .4 + ( ink.g - ink.r ) / max( bright, .02 ) * 1.3, 0., 1. ), smoothstep( .991, .978, vWearUp ) ) * step( ink.b, ink.g * 1.02 );
  float grass = smoothstep( .42, .58, green + ( wide.g - .5 ) * .5 + ( fine.r - .5 ) * .35 * close ), dry = smoothstep( .44, .66, broad.g * .6 + wide.r * .4 );
  vec3 blade = mix( vec3( .066, .098, .024 ), vec3( .185, .150, .066 ), dry * .8 ) * ( .72 + .56 * wide.g ) * ( 1. + ( fine.r - .5 ) * 1.5 * close );
  blade *= 1. + ( texture2D( wearMap, vWear.zx * 1.9 ).r - .5 ) * 1.6 * ( 1. - smoothstep( .008, .05, px ) );
  diffuseColor.rgb = mix( ink, blade, grass ); vGrass = grass;
}`;
const concrete = (plaza) => /* glsl */ `if ( vWearUp > .7 || distance( diffuseColor.rgb, vec3( .479, .413, .323 ) ) < .03 ) { // (the second: the pack's curb faces)
  vec3 ink = diffuseColor.rgb;${look('.42')}
  float pale = gray * smoothstep( .16, .30, bright );
  vec2 axis = vWear.x > -1240. ? vec2( .5918, .8061 ) : vec2( .1575, .9875 ); // the street grid here
  vec2 q = vec2( dot( vWear.xz, axis ), dot( vWear.xz, vec2( - axis.y, axis.x ) ) ) / SLAB, slab = floor( q ), e = ( .5 - abs( fract( q ) - .5 ) ) * SLAB;
  float own = fract( sin( dot( slab, vec2( 12.99, 78.23 ) ) ) * 43758.5 ), joint = clamp( ( .016 - min( e.x, e.y ) ) / px + .5, 0., 1. ) * min( 1., .032 / px + .1 );
  vec3 stone = vec3( .285, .268, .238 ) * ( .60 + .62 * wide.g + .5 * ( broad.g - .5 ) + ( fine.r - .5 ) * .30 * close ) * ( 1. - .12 * own * smoothstep( .8, .1, px ) );
${plaza ? `// the plaza at the Ferry Building: bands of light granite between fields of dark granite, as in the photos
  vec2 field = vec2( mod( q.x * SLAB, 9.12 ), mod( q.y * SLAB, 13.68 ) ); float light_ = max( step( field.x, 2.28 ), step( field.y, 1.52 ) ), here = step( -330., q.x * SLAB ) * step( q.x * SLAB, 330. ) * step( abs( q.y * SLAB ), 130. );
  stone *= mix( 1., mix( .50 + .16 * own, 1.02, light_ ), here );` : ''}
  float gum = smoothstep( .80, .86, texture2D( wearMap, vWear.zx * .83 + .4 ).r ) * close; stone *= 1. - .30 * gum;
  stone *= 1. - .62 * joint;
  diffuseColor.rgb = mix( ink, stone, pale * .92 );
} else if ( vWearUp < .3 ) { // painted walls (the pier fronts): rain marks, patches of old paint, dirt thrown up at the foot
  vec3 ink = diffuseColor.rgb; float bright = dot( ink, vec3( .3, .55, .15 ) ), along = dot( vWear.xz, vec2( .62, .78 ) ), px = max( length( fwidth( vWear ) ), .002 );
  vec3 patches = texture2D( wearMap, vec2( along, vWear.y ) * .037 ).rgb, runs = texture2D( wearMap, vec2( along * .19, vWear.y * .013 ) ).rgb, fine = texture2D( wearMap, vec2( along, vWear.y ) * .41 ).rgb;
  float wear = ( .90 + .18 * patches.g ) * ( 1. - .20 * smoothstep( .45, .8, runs.g ) ) * ( 1. + ( fine.r - .5 ) * .16 * ( 1. - smoothstep( .03, .12, px ) ) );
  if ( vWear.x > -1700. ) wear *= mix( .74, 1., smoothstep( 3.1, 5., vWear.y + patches.r * .8 ) );
  diffuseColor.rgb = ink * mix( vec3( 1. ), vec3( 1.02, 1., .95 ) * wear, smoothstep( .16, .34, bright ) );
}`;

function add(material, body, key) {
  const before = material.onBeforeCompile, name = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.uniforms.wearMap = add.map;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWear;' + (key !== 'road' ? ' varying float vWearUp;' : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = position;' + (key !== 'road' ? ' vWearUp = abs( normal.y );' : ''));
    const at = '#include <normal_fragment_begin>';
    if (!shader.fragmentShader.includes(at)) throw new Error(`no place for the wear in ${material.name}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', HEAD + (key !== 'road' ? ' varying float vWearUp;' : '')).replace(at, body.replaceAll('SLAB', key === 'plaza' ? '.76' : '1.52') + '\n' + at);
  };
  material.customProgramCacheKey = () => name() + ':phone-wear:4:' + key;
  material.needsUpdate = true;
}
add.map = { value: null };

/** shared: the city's surface materials (city/surface.js), as loadSurfaces() gives them. */
export async function weather(shared) {
  add.map.value = await loadPicture();
  for (const m of new Set([shared.road, shared.roadUv])) add(m, ASPHALT, 'road');
  add(shared.ground, 'float vGrass = 0.;\n' + EARTH + '\nif ( vGrass < .99 ) { vec3 lawn = diffuseColor.rgb;\n' + concrete(false) + '\ndiffuseColor.rgb = mix( diffuseColor.rgb, lawn, vGrass ); }', 'earth');
}

/** The curb walks and plazas that the street pack carries as plain shapes. street: loadStreet()'s group. */
export function weatherWalks(street) {
  const seen = new Set();
  street.traverse((o) => { const kind = /^phone:(solid2?|over)$/.exec(o.material?.name)?.[1]; if (kind && !seen.has(o.material)) { seen.add(o.material); add(o.material, concrete(kind === 'over'), kind === 'over' ? 'plaza' : 'ground'); } });
}
