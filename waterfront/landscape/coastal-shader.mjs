import {sandShader} from './sand-detail.js';
// The coastal ground shader: three.js MeshStandardMaterial chunks for the photographed
// ground (ground.js). A separate module, so the node tests can check that every patch point
// still exists in the installed three.js.
//
// Uniforms: blades (the packed Poly Haven blade scan: normal x and y, luminance), turfMap (the
// turf raster, north row first), grassFocus and grassKeep (the blade field's cab and keep rule),
// grassWet (the city's surface wetness).

const FRAGMENT_PARS = /* glsl */ `
${sandShader}
varying float beach;
uniform sampler2D blades;
uniform sampler2D turfMap;
uniform vec4 grassFocus;
uniform vec3 grassKeep;
uniform float grassWet;
varying vec2 coastXZ;
varying vec3 coastWorld;
varying float meadow;
float coastHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float coastNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( coastHash( i ), coastHash( i + vec2( 1.0, 0.0 ) ), u.x ),
              mix( coastHash( i + vec2( 0.0, 1.0 ) ), coastHash( i + 1.0 ), u.x ), u.y );
}
`;
const FRAGMENT_TURF = /* glsl */ `
  float turf = texture2D( turfMap, vec2( vMapUv.x, 1.0 - vMapUv.y ) ).r;
  vec3 photo = diffuseColor.rgb;
  float luma = dot( photo, vec3( 0.2126, 0.7152, 0.0722 ) );
  // The aerial photograph is hazy: give the turf back some of its colour.
  photo = max( mix( vec3( luma ), photo, 1.0 + 0.3 * turf ), 0.0 );
  // Metres of ground per screen pixel. Each layer fades before its texels shimmer. Along the
  // view, the 8x anisotropic filter resolves up to eight texels per pixel.
  float footprintA = length( dFdx( coastXZ ) ), footprintB = length( dFdy( coastXZ ) );
  float footprint = max( min( footprintA, footprintB ), max( footprintA, footprintB ) / 8.0 );
  float fine = 1.0 - smoothstep( 0.012, 0.06, footprint );
  float broad = 1.0 - smoothstep( 0.1, 0.55, footprint );
  // Paths, plazas, sand and bare ground: the soil of the same scan, larger and turned. The
  // palest ground loses some glare and the photograph's warm cast. Dark marsh water keeps the
  // photograph.
  float bare = ( 1.0 - turf ) * smoothstep( 0.06, 0.18, luma );
  float grainA = clamp( texture2D( blades, mat2( 0.6, 0.8, -0.8, 0.6 ) * coastXZ * 0.31 + 0.53 ).b * 1.992, 0.55, 1.5 );
  float grainB = clamp( texture2D( blades, mat2( -0.28, 0.96, -0.96, -0.28 ) * coastXZ * 0.083 + 0.17 ).b * 1.992, 0.7, 1.3 );
  float glare = smoothstep( 0.22, 0.5, luma );
  vec3 bareTone = mix( photo, vec3( luma ) * vec3( 1.0, 0.99, 0.95 ), 0.35 * glare ) * ( 1.0 - 0.2 * glare );
  photo = mix( photo, bareTone * mix( 1.0, grainA, fine * 0.5 ) * mix( 1.0, grainB, broad * 0.55 ), bare );
  float shore = smoothstep(.28,.80,beach);
  vec3 sand = beachSample(coastXZ);
  float wetSand = 1.-smoothstep(.15,1.05,coastWorld.y);
  vec3 sandBase = mix(vec3(.53,.42,.275),vec3(.28,.215,.15),wetSand);
  photo = mix(photo, mix(sandBase,photo,.28) * beachTone(sand), shore);
  vec3 bladeA = texture2D( blades, coastXZ * 0.5 ).rgb;
  vec3 bladeB = texture2D( blades, mat2( 0.79, -0.61, 0.61, 0.79 ) * coastXZ * 0.137 + 0.37 ).rgb;
  float tone = mix( 1.0, clamp( bladeA.b * 1.992, 0.42, 1.72 ), fine * 0.78 )
             * mix( 1.0, clamp( bladeB.b * 1.992, 0.62, 1.45 ), broad * 0.42 );
  // Patchy growth from 4 m to 40 m: greener hollows and drier rises.
  float patchy = coastNoise( coastXZ / 4.3 ) * 0.3 + coastNoise( coastXZ / 13.0 ) * 0.42 + coastNoise( coastXZ / 37.0 ) * 0.28;
  vec3 varied = mix( photo * vec3( 0.86, 1.07, 0.9 ), photo * vec3( 1.13, 1.03, 0.84 ), smoothstep( 0.3, 0.72, patchy ) );
  photo = mix( photo, varied * ( 0.88 + 0.24 * patchy ), turf );
  diffuseColor.rgb = photo * mix( 1.0, tone, turf );
  // At grazing angles a lawn shows the sides of its blades, not soil: lighter and richer.
  vec3 toEye = normalize( cameraPosition - coastWorld );
  float graze = smoothstep( 0.55, 0.97, 1.0 - abs( toEye.y ) );
  vec3 sides = max( mix( vec3( luma ), diffuseColor.rgb, 1.3 ), 0.0 ) * vec3( 1.08, 1.07, 0.94 );
  diffuseColor.rgb = mix( diffuseColor.rgb, sides, turf * graze * 0.36 );
  // Among the drawn blades, the thatch between them is in their shade.
  float amongBlades = 1.0 - smoothstep( grassKeep.z * 0.35, grassKeep.z, distance( coastXZ, grassFocus.xy ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.7, 0.76, 0.66 ), turf * amongBlades );
  // Rain darkens turf a little and bare soil and sand more.
  diffuseColor.rgb *= 1.0 - grassWet * ( 0.16 * turf + 0.22 * bare );
`;
const FRAGMENT_RELIEF = /* glsl */ `
  vec2 slope = ( vec2( bladeA.r, 1.0 - bladeA.g ) - 0.5 ) * fine + ( vec2( bladeB.r, 1.0 - bladeB.g ) - 0.5 ) * broad * 0.5;
  vec3 relief = ( viewMatrix * vec4( slope.x, 0.0, slope.y, 0.0 ) ).xyz;
  vec2 sandSlope = sand.rg*2.-1.;
  vec3 sandRelief = (viewMatrix*vec4(sandSlope.x,0.,-sandSlope.y,0.)).xyz;
  normal = normalize( normal + relief * turf * 0.42 + sandRelief * shore * .52 );
`;

const VERTEX_PARS = 'attribute float turf; attribute float sandMask; varying float beach; varying vec2 coastXZ; varying vec3 coastWorld; varying float meadow;';
const VERTEX_BEGIN = 'coastXZ = position.xz; coastWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz; meadow = turf; beach = sandMask;';

function patch(source, target, add) {
  if (!source.includes(target)) throw new Error('coastal ground shader: ' + target + ' not found');
  return source.replace(target, target + '\n' + add);
}

/** Patch a MeshStandardMaterial shader ({vertexShader, fragmentShader}) in place. */
export function patchCoastalGround(shader) {
  shader.vertexShader = patch(patch(shader.vertexShader, '#include <common>', VERTEX_PARS), '#include <begin_vertex>', VERTEX_BEGIN);
  shader.fragmentShader = patch(
    patch(patch(shader.fragmentShader, '#include <common>', FRAGMENT_PARS), '#include <map_fragment>', FRAGMENT_TURF),
    '#include <normal_fragment_maps>', FRAGMENT_RELIEF,
  );
  return shader;
}
