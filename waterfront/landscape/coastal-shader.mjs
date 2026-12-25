import {sandShader} from './sand-detail.js';
import { LAWN_OLIVE_GLSL } from './lawn-olive.mjs';
import { grassNoiseGLSL } from '../../src/render/grass-noise.ts';
// The coastal ground shader: three.js MeshStandardMaterial chunks for the photographed
// ground (ground.js). A separate module, so the node tests can check that every patch point
// still exists in the installed three.js.
//
// Uniforms: blades (the packed Poly Haven blade scan: normal x and y, luminance), turfMap (the
// turf raster, north row first), grassFocus and grassKeep (the blade field's cab and keep rule),
// grassWet (the city's surface wetness).

// Keep the shadows and thin patches in the photograph, but give the summer
// grass a live green base (keep list, issue 529: not olive). Both the turf and its near blades use linear RGB.
export const TURF_COLOR = /* glsl */ `${LAWN_OLIVE_GLSL}
vec3 turfColor( vec3 photo, float luma ) {
  float dry = smoothstep( -0.09, 0.055, photo.r - photo.g );
  vec3 leaf = mix( vec3( 0.32, 0.94, 0.21 ), vec3( 0.42, 0.83, 0.185 ), dry );
  return mix( leaf * min( luma, 0.26 ), photo, 0.34 );
}
`;
const FRAGMENT_PARS = /* glsl */ `
${sandShader}
${TURF_COLOR}
varying float beach;
uniform sampler2D blades;
uniform sampler2D turfMap;
uniform vec4 grassFocus;
uniform vec3 grassKeep;
uniform float grassWet;
varying vec2 coastXZ;
varying vec3 coastWorld;
varying float meadow;
${grassNoiseGLSL('coast')}
`;
const FRAGMENT_TURF = /* glsl */ `
  float shore = smoothstep(.28,.80,beach);
  float turf = texture2D( turfMap, vec2( vMapUv.x, 1.0 - vMapUv.y ) ).r * ( 1.0 - shore );
  // One texel of the outline is 0.75 m: end the turf at a line, frayed by clumps, not in a smear.
  float outline = max( length( dFdx( coastXZ ) ), length( dFdy( coastXZ ) ) );
  float fray = ( coastNoise( coastXZ / 0.9 ) - 0.5 ) * 0.34 + ( coastNoise( coastXZ / 0.27 ) - 0.5 ) * 0.24;
  float soft = clamp( outline * 0.6, 0.07, 0.5 );
  turf = smoothstep( 0.45 - soft, 0.45 + soft, turf + fray * ( 1.0 - smoothstep( 0.2, 0.9, outline ) ) * step( 0.02, turf ) );
  vec3 photo = diffuseColor.rgb;
  float luma = dot( photo, vec3( 0.2126, 0.7152, 0.0722 ) );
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
  vec3 sand = beachSample(coastXZ);
  float wetSand = 1.-smoothstep(.15,1.05,coastWorld.y);
  vec3 sandBase = mix(vec3(.53,.42,.275),vec3(.28,.215,.15),wetSand);
  // Beach grass and dune scrub: where the photographed sand is dark above the wet line (turf.mjs stands tufts there).
  float duneGrass = shore * ( 1.0 - smoothstep( 0.18, 0.27, luma + ( coastNoise( coastXZ / 1.3 ) - 0.5 ) * 0.11 + ( coastNoise( coastXZ / 0.31 ) - 0.5 ) * 0.06 * fine ) )
    * smoothstep( 1.3, 1.9, coastWorld.y );
  vec3 duneTone = mix( vec3( 0.105, 0.115, 0.045 ), vec3( 0.25, 0.225, 0.105 ), coastNoise( coastXZ / 2.1 ) ) * mix( 1.0, grainA, fine * 0.8 );
  photo = mix(photo, mix( mix(sandBase,photo,.28) * beachTone(sand), duneTone, duneGrass * 0.88 ), shore);
  // Warp the scan gently between clumps so its grain stays sharp but doesn't line up.
  vec2 growth = vec2( coastNoise( coastXZ / 1.8 ), coastNoise( coastXZ / 5.3 ) );
  vec3 bladeB = texture2D( blades, mat2( 0.79, -0.61, 0.61, 0.79 ) * coastXZ * 0.137 + 0.37 ).rgb;
  vec3 bladeA = texture2D( blades, coastXZ * 0.71 + 0.24 * growth ).rgb;
  float tone = mix( 1.0, clamp( bladeA.b * 1.992, 0.42, 1.72 ), fine )
             * mix( 1.0, clamp( bladeB.b * 1.992, 0.62, 1.45 ), broad * 0.68 );
  float patchy = growth.x * 0.28 + growth.y * 0.36 + coastNoise( coastXZ / 23.0 ) * 0.36;
  vec3 varied = turfColor( photo, luma ) * mix( vec3( 0.76, 0.86, 0.91 ), vec3( 1.28, 1.12, 0.84 ), smoothstep( 0.22, 0.78, patchy ) );
  // At grazing angles a lawn shows the sides of its blades, not soil: lighter and richer.
  vec3 toEye = normalize( cameraPosition - coastWorld );
  float graze = smoothstep( 0.55, 0.97, 1.0 - abs( toEye.y ) );
  diffuseColor.rgb = mix( photo, varied * tone * ( 1.0 + graze * 0.035 ), turf );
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
