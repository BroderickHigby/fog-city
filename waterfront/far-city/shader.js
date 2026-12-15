// The far city's surface: what a building hull and the ground between hulls look like past the
// streamed tiles (700 m), where a whole building is one flat-coloured convex hull.
//
// It wraps the far material's onBeforeCompile (as ground-cover.js and city-air do) and edits
// only anchors it finds exactly; a missing anchor leaves the material as it was and warns once.
//  - walls: window rows and columns from the wall's own coordinates (hulls.mjs: metres along
//    the wall, depth below the roof line), every opening box-filtered per axis so nothing
//    shimmers. Towers (60 m and up) get one of four finishes: blue-green curtain wall, dark
//    bronze glass, pale precast with punched windows, white bands with ribbon windows. A low
//    cluster hull (a row of houses) is split into lots, each with its own paint.
//  - roofs: towers get a parapet rim and a dark plant box; a cluster's roof is split into the
//    same lots (white, silver, grey and tar finishes) and shows the yards the mask knows.
//  - ground: streets as dark bands, sidewalks, parked-car specks at the kerb, street trees and
//    yards, from the baked city mask (bake-mask.mjs).
//  - shade: a few steps toward the sun through the mask's roof heights darken the direct sun
//    only (streets and the lee side of towers), and deep streets lose some sky light.
//  - night: lit windows from a small mip-mapped pattern, so they hold still far away.
//  - air: past the near tiles the hulls stand in the far land's air, as the hills behind them do (air.mjs).
import * as THREE from 'three';
import { MASK } from './mask-layout.mjs';
import { farAirUniforms, landAirPresent, patchFarAirFragment } from './air.mjs';

/** Exact anchors in the far fragment and vertex shaders (three r186 chunk includes). */
export const FAR_CITY_ANCHORS = Object.freeze({
  common: '#include <common>',
  beginVertex: '#include <begin_vertex>',
  color: '#include <roughnessmap_fragment>',
  surface: '#include <normal_fragment_begin>',
  emissive: '#include <emissivemap_fragment>',
  lights: '#include <lights_fragment_begin>',
  sun: 'getDirectionalLightInfo( directionalLight, directLight );',
  /** far-layer.ts declares these; the hull code reuses them. */
  farNormal: 'vec3 fn = normalize(cross(dFdx(vFarWorld), dFdy(vFarWorld)));',
});

const VERTEX_PARS = /* glsl */ `
attribute vec4 fcFarA;
attribute vec4 fcFarB;
attribute vec4 fcFarC;
varying vec4 vFcFarA;
varying vec4 vFcFarB;
varying vec4 vFcFarC;
`;
const VERTEX = /* glsl */ `
vFcFarA = fcFarA; vFcFarB = fcFarB; vFcFarC = fcFarC;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D fcFarMask;
uniform vec4 fcFarMaskRect;   // x0, z0, 1 / span, 1 when the mask has loaded
uniform sampler2D fcFarLit;
varying vec4 vFcFarA;
varying vec4 vFcFarB;
varying vec4 vFcFarC;
float fcFarHash( float n ) { return fract( sin( n * 12.9898 + 4.1414 ) * 43758.5453 ); }
float fcFarHash2( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float fcFarNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fcFarHash2( i ), fcFarHash2( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( fcFarHash2( i + vec2( 0.0, 1.0 ) ), fcFarHash2( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
// The periodic band from a to b (period 1) seen through a pixel footprint w wide, with a tent
// filter: the second difference of the band's second integral. A box filter leaves moire on
// window grids near one pixel a window; the tent's side lobes are about four times lower.
float fcFarBand2( float x, float a, float b ) {
  float n = floor( x ), f = x - n, d = b - a;
  float whole = 0.5 * d * d + d * ( 1.0 - b );
  float part = f < a ? 0.0 : f < b ? 0.5 * ( f - a ) * ( f - a ) : 0.5 * d * d + d * ( f - b );
  return 0.5 * d * n * ( n - 1.0 ) + n * whole + n * d * f + part;
}
float fcFarPulse( float x, float w, float a, float b ) {
  x = fract( x );
  if ( w < 0.02 ) return step( a, x ) * step( x, b );
  return clamp( ( fcFarBand2( x + w, a, b ) - 2.0 * fcFarBand2( x, a, b ) + fcFarBand2( x - w, a, b ) ) / ( w * w ), 0.0, 1.0 );
}
// 1 above the edge, 0 below, over one pixel footprint w.
float fcFarStep( float edge, float x, float w ) { return clamp( ( x - edge ) / max( w, 1e-4 ) + 0.5, 0.0, 1.0 ); }
vec4 fcFarMaskAt( vec2 p, float lod ) {
  vec2 uv = ( p - fcFarMaskRect.xy ) * fcFarMaskRect.z;
  vec4 m = textureLod( fcFarMask, uv, lod );
  float on = fcFarMaskRect.w * step( 0.0, uv.x ) * step( uv.x, 1.0 ) * step( 0.0, uv.y ) * step( uv.y, 1.0 );
  // road distance, built distance (metres), roof height (metres), tree cover
  return vec4( mix( 31.75, ( m.r * 255.0 - 128.0 ) * 0.25, on ), mix( 31.75, ( m.g * 255.0 - 128.0 ) * 0.25, on ),
               m.b * 255.0 * ${MASK.heightStep.toFixed(2)} * on, ( 1.0 - m.a ) * on );
}
// Direct sun reaching a point at height y: steps toward the sun through the mask's roof heights.
float fcFarSunlit( vec2 p, float y, vec3 sun, float pxLod, float soft ) {
  float run = length( sun.xz );
  if ( fcFarMaskRect.w < 0.5 || sun.y < 0.04 || run < 0.02 ) return 1.0;
  vec2 dir = sun.xz / run;
  float rise = sun.y / run, shade = 0.0;
  for ( int k = 0; k < 6; k ++ ) {
    float d = k == 0 ? 4.5 : k == 1 ? 10.0 : k == 2 ? 20.0 : k == 3 ? 38.0 : k == 4 ? 72.0 : 135.0;
    float lod = max( pxLod, k < 2 ? 0.0 : k == 2 ? 0.6 : k == 3 ? 1.4 : k == 4 ? 2.2 : 3.0 );
    vec4 m = fcFarMaskAt( p + dir * d, lod );
    // Near steps only count roofs the mask says are really there; the far steps read an area mean.
    float built = k < 3 ? 1.0 - smoothstep( 0.0, 2.5, m.y ) : 1.0;
    shade = max( shade, built * smoothstep( 0.0, 2.0 + 0.05 * d + soft * ( 10.0 + 0.3 * d ), m.z - ( y + rise * d ) ) );
  }
  return 1.0 - shade;
}
// Lots of a low cluster hull, the same for its walls and its roof. ab: metres in the hull's
// frame; box: its half sizes. Returns the lot's hash, metres from the lot's side, lot width, metres along the lot.
// alongB: 1 where the lots are counted along the short axis (the lots at a block's short ends).
vec4 fcFarLot( vec2 ab, vec2 box, float seed, float h, out float alongB ) {
  float w = ( h < 11.5 ? 7.62 : h < 19.0 ? 10.5 : 15.0 ) * ( 0.92 + 0.22 * fcFarHash( seed * 91.7 ) );
  float deep = step( 17.0, box.y );
  float endZone = deep * min( 24.0, box.x * 0.3 );
  float end = step( box.x - abs( ab.x ), endZone ) * deep;
  alongB = end;
  float q = mix( ab.x, ab.y, end );
  float row = mix( deep * step( 0.0, ab.y ), 2.0 + step( 0.0, ab.x ), end );
  float u = q / w + fcFarHash( seed * 13.1 + row * 7.7 );
  float f = fract( u );
  return vec4( fcFarHash2( vec2( floor( u ) + seed * 311.0, row * 17.0 + seed * 57.0 ) ), min( f, 1.0 - f ) * w, w, f * w );
}
// House paint by lot (linear colour).
vec3 fcFarPaint( float k ) {
  return k < 0.22 ? vec3( 0.56, 0.55, 0.51 )
       : k < 0.40 ? vec3( 0.52, 0.47, 0.36 )
       : k < 0.54 ? vec3( 0.37, 0.38, 0.38 )
       : k < 0.64 ? vec3( 0.40, 0.32, 0.23 )
       : k < 0.72 ? vec3( 0.26, 0.32, 0.38 )
       : k < 0.80 ? vec3( 0.32, 0.38, 0.28 )
       : k < 0.87 ? vec3( 0.55, 0.46, 0.25 )
       : k < 0.93 ? vec3( 0.52, 0.34, 0.29 )
                  : vec3( 0.18, 0.125, 0.09 );
}
// Roof finish by lot: white membrane, silver coat, light and aged cap sheet, tar, gravel, red-brown.
vec3 fcFarRoofTone( float k ) {
  return k < 0.21 ? vec3( 0.40, 0.405, 0.40 )
       : k < 0.36 ? vec3( 0.29, 0.30, 0.31 )
       : k < 0.58 ? vec3( 0.215, 0.212, 0.205 )
       : k < 0.78 ? vec3( 0.135, 0.133, 0.128 )
       : k < 0.92 ? vec3( 0.062, 0.062, 0.066 )
       : k < 0.98 ? vec3( 0.165, 0.138, 0.105 )
                  : vec3( 0.135, 0.068, 0.048 );
}
const vec3 FC_FAR_ROOF_MEAN = vec3( 0.222, 0.221, 0.217 );
const vec3 FC_FAR_PAINT_MEAN = vec3( 0.437, 0.408, 0.347 );
// Streets, sidewalks, kerb parking, street trees and yards on an upward surface.
vec3 fcFarStreets( vec3 ground, vec2 p, vec4 m, float px, float yardOnly ) {
  float aa = max( px, 0.7 );
  float n1 = fcFarNoise( p / 23.0 ), n2 = fcFarNoise( p / 4.3 );
  float road = ( 1.0 - fcFarStep( 0.0, m.x, aa ) ) * ( 1.0 - yardOnly );
  float walk = fcFarStep( 0.0, m.x, aa ) * ( 1.0 - fcFarStep( 3.5, m.x, aa ) ) * ( 1.0 - yardOnly );
  // Yards and courts: the land inside a block that is neither street, sidewalk nor roof.
  float yard = fcFarStep( 3.5, m.x, aa ) * fcFarStep( 0.6, m.y, aa ) * ( 1.0 - smoothstep( 12.0, 26.0, m.y ) );
  yard = max( yard, yardOnly );
  vec3 green = mix( vec3( 0.07, 0.118, 0.042 ), vec3( 0.13, 0.165, 0.07 ), n2 );
  vec3 court = mix( green, vec3( 0.13, 0.125, 0.115 ), smoothstep( 0.58, 0.74, fcFarNoise( p / 9.0 + 3.7 ) ) );
  vec3 c = mix( ground, court * ( 0.85 + 0.3 * n1 ), yard * 0.85 );
  vec3 concrete = vec3( 0.175, 0.17, 0.162 ) * ( 0.86 + 0.22 * n1 );
  c = mix( c, concrete, walk );
  vec3 asphalt = vec3( 0.050, 0.052, 0.057 ) * ( 0.8 + 0.32 * n1 + 0.14 * n2 );
  // Kerb parking: car-sized specks in the outer 2.3 m of the roadway, fading to their mean.
  float kerb = fcFarStep( -2.4, m.x, aa ) * ( 1.0 - fcFarStep( -0.25, m.x, aa ) );
  vec2 cell = floor( p / 2.6 );
  float pick = fcFarHash2( cell ), tone = fcFarHash2( cell + 31.0 );
  vec3 car = tone < 0.25 ? vec3( 0.55 ) : tone < 0.46 ? vec3( 0.03 ) : tone < 0.64 ? vec3( 0.16 ) : tone < 0.76 ? vec3( 0.33 )
           : tone < 0.85 ? vec3( 0.05, 0.09, 0.2 ) : tone < 0.93 ? vec3( 0.3, 0.04, 0.03 ) : vec3( 0.2, 0.17, 0.1 );
  float resolved = 1.0 - smoothstep( 1.3, 3.2, px );
  vec3 parked = mix( vec3( 0.19, 0.18, 0.18 ), mix( asphalt, car, step( 0.3, pick ) ), resolved );
  asphalt = mix( asphalt, parked, kerb * 0.8 );
  c = mix( c, asphalt, road );
  // Street trees: the surveyed canopy, broken into crowns while they still resolve.
  vec2 tq = p / 7.5, ti = floor( tq );
  vec2 tj = vec2( fcFarHash2( ti + 3.0 ), fcFarHash2( ti + 11.0 ) ) - 0.5;
  float crown = 1.0 - smoothstep( 0.24, 0.46, length( fract( tq ) - 0.5 - tj * 0.3 ) );
  float fine = 1.0 - smoothstep( 1.5, 5.0, px );
  float infill = step( 0.4, fcFarHash2( ti + 23.0 ) ) * fcFarStep( -0.9, m.x, aa ) * ( 1.0 - fcFarStep( 3.6, m.x, aa ) ) * ( 1.0 - yardOnly );
  float yardTree = step( 0.55, fcFarHash2( ti + 41.0 ) ) * yard * step( 4.0, m.y );
  float canopy = clamp( m.w * 2.6 + infill * 0.85 + yardTree * 0.8, 0.0, 1.0 );
  float tree = canopy * mix( 0.45, crown, fine );
  vec3 leaf = mix( vec3( 0.030, 0.062, 0.022 ), vec3( 0.062, 0.098, 0.034 ), fcFarHash2( ti + 7.0 ) );
  c = mix( c, leaf, clamp( tree, 0.0, 1.0 ) * 0.92 );
  // Open green land (parks, verges, the ground cover): clumps of trees, so it is not one flat green.
  float lawn = smoothstep( 0.015, 0.06, ground.g - max( ground.r, ground.b ) ) * ( 1.0 - yardOnly ) * ( 1.0 - road ) * ( 1.0 - walk ) * ( 1.0 - yard );
  // Golden Gate Park has its own far picture (golden-gate-park/terrain-material.js, the same rectangle).
  lawn *= 1.0 - step( -10320.0, p.x ) * step( p.x, -5220.0 ) * step( 2300.0, p.y ) * step( p.y, 3500.0 );
  float clump = smoothstep( 0.46, 0.62, fcFarNoise( p / 48.0 + 9.1 ) * 0.6 + fcFarNoise( p / 17.0 ) * 0.4 );
  vec2 gq = p / 9.5, gi = floor( gq );
  float grove = 1.0 - smoothstep( 0.26, 0.48, length( fract( gq ) - 0.5 - ( vec2( fcFarHash2( gi + 1.7 ), fcFarHash2( gi + 9.3 ) ) - 0.5 ) * 0.4 ) );
  c = mix( c, leaf * 0.9, lawn * clump * step( 0.25, fcFarHash2( gi + 4.4 ) ) * mix( 0.5, grove, fine ) * 0.85 );
  // A dark strip at each wall foot.
  c *= 1.0 - 0.3 * ( 1.0 - smoothstep( 0.0, 4.5, m.y ) ) * step( 0.0, m.y );
  return c;
}
`;

// Before <roughnessmap_fragment>: after every <color_fragment> edit (far-layer, park overview,
// ground cover, city-air), so a hull fragment's finish replaces the flat tint they worked on.
const FRAGMENT_COLOR = /* glsl */ `
float fcFarKind = floor( vFcFarB.w / 4096.0 + 0.02 );
float fcFarRough = -1.0, fcFarMetal = 0.0, fcFarSunVis = 1.0;
vec3 fcFarEmit = vec3( 0.0 );
{
  vec2 fcCell = vec2( 0.0 );
  float fcLit = 0.0;
  vec2 fcP = vFarWorld.xz;
  vec2 fcMuv = ( fcP - fcFarMaskRect.xy ) * fcFarMaskRect.z;
  vec4 fcRaw = texture2D( fcFarMask, fcMuv );
  float fcOn = fcFarMaskRect.w * step( 0.0, fcMuv.x ) * step( fcMuv.x, 1.0 ) * step( 0.0, fcMuv.y ) * step( fcMuv.y, 1.0 );
  vec4 fcM = vec4( mix( 31.75, ( fcRaw.r * 255.0 - 128.0 ) * 0.25, fcOn ), mix( 31.75, ( fcRaw.g * 255.0 - 128.0 ) * 0.25, fcOn ),
                   fcRaw.b * 255.0 * ${MASK.heightStep.toFixed(2)} * fcOn, ( 1.0 - fcRaw.a ) * fcOn );
  float fcPx = max( length( dFdx( vFarWorld ) ), length( dFdy( vFarWorld ) ) );
  float fcPxLod = max( 0.0, log2( fcPx / ${(MASK.spanM / MASK.size).toFixed(3)} ) );
  float fcSeed = fract( vFcFarB.w / 4096.0 );
  float fcH = vFcFarB.z * 0.1;
  vec2 fcBox = abs( vFcFarB.xy ) * 0.1, fcAb = vFcFarA.xy * 0.1;
  float fcPier = step( vFcFarB.y, -0.5 );   // a hull with a corner over the water
  float fcS = vFcFarA.z * 0.1, fcT = vFcFarA.w * 0.1;
  vec2 fcDab = max( fwidth( fcAb ), vec2( 1e-3 ) );
  // The tent's half width: 0.7 of the pixel's reach on each wall axis (wider washes the windows out, narrower lets moire in).
  float fcDs = max( fwidth( fcS ), 1e-3 ) * 0.7, fcDt = max( fwidth( fcT ), 1e-3 ) * 0.7;
  float fcEdge = min( min( min( vFcFarC.x, vFcFarC.y ), min( vFcFarC.z, vFcFarC.w ) ), min( vFcFarA.z, vFcFarA.w ) ) * 0.1;
  float fcDe = max( fwidth( fcEdge ), 1e-3 );
  vec3 fcBase = vColor.rgb;
  vec3 fcSun = vec3( 0.0, 1.0, 0.0 );
  #if NUM_DIR_LIGHTS > 0
    fcSun = inverseTransformDirection( directionalLights[ 0 ].direction, viewMatrix );
  #endif
  float fcDay = 1.0 - fcNight;
  float fcShadeY = vFarWorld.y, fcWallLit = 1.0, fcLeeSide = 0.0, fcYard = 0.0;
  vec2 fcShadeP = fcP;

  if ( fcFarKind > 1.5 ) {
    // ------------------------------------------------------------ roofs
    vec3 c;
    if ( fcH >= 30.0 ) {
      // A tower or mid-rise: one finish, a parapet rim, a plant box and a few units.
      c = mix( FC_FAR_ROOF_MEAN, fcFarRoofTone( fract( fcSeed * 7.31 + 0.137 ) ), 0.75 ) * ( 0.88 + 0.24 * fcFarNoise( fcP / 6.0 + fcSeed * 40.0 ) );
      float small = min( fcBox.x, fcBox.y );
      vec2 off = ( vec2( fcFarHash( fcSeed * 3.3 ), fcFarHash( fcSeed * 5.9 ) ) - 0.5 ) * fcBox * 0.3;
      vec2 plantHalf = fcBox * mix( vec2( 0.34, 0.3 ), vec2( 0.55, 0.5 ), fcFarHash( fcSeed * 8.7 ) );
      vec2 pd = abs( fcAb - off ) - plantHalf;
      float inPlant = ( 1.0 - fcFarStep( 0.0, max( pd.x, pd.y ), max( fcDab.x, fcDab.y ) ) ) * fcFarStep( 2.2, fcEdge, fcDe ) * step( 7.0, small );
      // The box top is a lighter panel; its rim and its lee side are dark.
      float plantRim = 1.0 - fcFarStep( -1.6, max( pd.x, pd.y ), max( fcDab.x, fcDab.y ) );
      vec3 plant = mix( vec3( 0.032, 0.034, 0.037 ), vec3( 0.21, 0.21, 0.205 ) * mix( 0.3, 1.6, fcFarHash( fcSeed * 2.1 ) ), plantRim );
      // Louvre lines across the box while they resolve.
      plant *= 1.0 - 0.3 * fcFarPulse( ( fcAb.x - off.x ) / 1.6, fcDab.x / 1.6, 0.0, 0.3 ) * plantRim;
      c = mix( c, plant, inPlant );
      // Units and vents on the open roof.
      vec2 uc = floor( fcAb / 4.2 );
      float unit = step( 0.82, fcFarHash2( uc + fcSeed * 91.0 ) ) * ( 1.0 - smoothstep( 0.9, 2.6, fcPx ) );
      vec2 uf = abs( fract( fcAb / 4.2 ) - 0.5 );
      c = mix( c, vec3( 0.34, 0.35, 0.36 ), unit * step( max( uf.x, uf.y ), 0.24 ) * ( 1.0 - inPlant ) * fcFarStep( 2.4, fcEdge, fcDe ) );
      // Parapet: a pale cap with a dark line inside it.
      float cap = 1.0 - fcFarStep( 0.85, fcEdge, fcDe );
      float gutter = fcFarStep( 0.85, fcEdge, fcDe ) * ( 1.0 - fcFarStep( 1.7, fcEdge, fcDe ) );
      c = mix( c, c * 0.55, gutter * ( 1.0 - smoothstep( 1.2, 3.5, fcPx ) ) );
      c = mix( c, mix( fcBase * 1.5, vec3( 0.42, 0.41, 0.39 ), 0.6 ), cap );
      fcFarRough = 0.9;
    } else {
      // A row of houses or a block: lots, each with its own finish.
      float lotAlongB;
      vec4 lot = fcFarLot( fcAb, fcBox, fcSeed, fcH, lotAlongB );
      float keep = 1.0 - smoothstep( 0.55, 1.3, max( fcDab.x, fcDab.y ) / lot.z );
      vec3 tone = mix( FC_FAR_ROOF_MEAN, fcFarRoofTone( lot.x ), keep * 0.8 );
      tone *= 0.86 + 0.28 * fcFarNoise( fcP / 5.5 + lot.x * 17.0 );
      // Party parapets: a dark line between lots, a pale cap at the hull's edge.
      float fine = 1.0 - smoothstep( 0.7, 2.4, fcPx );
      tone *= 1.0 - 0.45 * ( 1.0 - fcFarStep( 0.32, lot.y, max( fcDab.x, fcDab.y ) ) ) * fine;
      // Skylights, vents and hatches.
      vec2 ic = floor( fcAb / 2.9 ), jf = abs( fract( fcAb / 2.9 ) - 0.5 );
      float item = fcFarHash2( ic + fcSeed * 37.0 );
      tone = mix( tone, item > 0.955 ? vec3( 0.5, 0.52, 0.55 ) : vec3( 0.04 ), step( 0.9, item ) * step( max( jf.x, jf.y ), 0.17 ) * fine );
      float cap = ( 1.0 - fcFarStep( 0.45, fcEdge, fcDe ) ) * fine;
      tone = mix( tone, vec3( 0.36, 0.355, 0.34 ), cap * 0.7 );
      // Where the mask says there is no building under the hull, the roof shows the yard.
      // Only the wide part of a yard (3.2 m or more from any wall): the narrow gaps the 7.3 m mask cannot
      // place would cross the lot lines as stray blotches.
      float open = fcOn * fcFarStep( 3.2, fcM.y, max( fcPx, 0.7 ) );
      fcYard = open;
      // A yard inland; on a pier the open part is its apron.
      vec3 apron = vec3( 0.165, 0.16, 0.15 ) * ( 0.78 + 0.4 * fcFarNoise( fcP / 11.0 ) );
      c = mix( tone, mix( fcFarStreets( vec3( 0.07, 0.085, 0.05 ), fcP, fcM, fcPx, 1.0 ) * 1.5, apron, fcPier ), open );
      // A member taller than the cluster's mean stands in its own light; a yard lies at the ground, in the row's shade.
      fcShadeY = mix( max( fcShadeY, fcM.z * ( 1.0 - smoothstep( 0.0, 2.0, fcM.y ) ) ), vFarWorld.y - fcH, open );
      fcFarRough = 0.9;
    }
    diffuseColor.rgb = c;
    farWall = 0.0; farGlass = 0.0; facade = vec2( 0.0 );
  } else if ( fcFarKind > 0.5 ) {
    // ------------------------------------------------------------ walls
    float len = vFcFarC.x * 0.1;
    // Shade is read 6 m outside the wall, so the wall's own building never shades it.
    vec2 wallN = vFcFarC.yz / 16384.0;
    fcShadeP = fcP + wallN * 6.0;
    fcWallLit = step( 0.03, dot( wallN, fcSun.xz ) );
    // The side away from the sun: the sky light there is weaker than the game's even fill gives.
    fcLeeSide = 1.0 - smoothstep( -0.12, 0.3, dot( wallN, fcSun.xz ) );
    float up = fcH - fcT;                        // metres above the hull's lowest ground
    float corner = 0.5 * len - abs( fcS );      // metres from the wall's end
    vec3 c; float glass = 0.0, lit = 0.0, shine = 0.0;
    vec2 cellUv = vec2( 0.0 );
    if ( fcH >= 60.0 ) {
      float k = fract( fcSeed * 5.77 + 0.31 );
      float crown = 1.0 - fcFarStep( 4.6, fcT, fcDt );
      float lobby = 1.0 - fcFarStep( 7.0, up, fcDt );
      if ( k < 0.34 ) {
        // Curtain wall: vision glass over a spandrel band, thin mullions, blue-green by tower.
        float floorH = 3.9, bay = 1.5;
        vec3 tint = mix( mix( vec3( 0.045, 0.085, 0.125 ), vec3( 0.04, 0.10, 0.095 ), fcFarHash( fcSeed * 17.0 ) ), vec3( 0.09, 0.115, 0.135 ), fcFarHash( fcSeed * 29.0 ) * 0.6 );
        float spandrel = fcFarPulse( fcT / floorH, fcDt / floorH, 0.0, 0.27 );
        float mullion = fcFarPulse( fcS / bay + 0.5, fcDs / bay, 0.0, 0.085 );
        c = mix( tint, tint * 1.9 + 0.02, spandrel );
        c = mix( c, vec3( 0.30, 0.32, 0.33 ), max( mullion * 0.8, 1.0 - fcFarStep( 0.45, corner, fcDs ) ) );
        c = mix( c, tint * 2.4 + 0.03, crown * 0.8 );
        c = mix( c, tint * 0.6, lobby * 0.7 );
        c *= mix( 0.62, 1.5, smoothstep( 0.28, 0.74, fcFarNoise( vec2( fcS / 19.0, fcT / 31.0 ) + fcSeed * 70.0 ) ) ) * mix( 0.8, 1.3, smoothstep( 0.0, fcH, up ) );
        glass = ( 1.0 - spandrel ) * ( 1.0 - mullion ) * ( 1.0 - crown ); shine = 0.75 + 0.25 * spandrel;
        cellUv = vec2( fcS / ( bay * 2.0 ), fcT / floorH );
      } else if ( k < 0.43 ) {
        // Dark bronze glass with bronze mullions.
        float floorH = 3.8, bay = 1.45;
        float spandrel = fcFarPulse( fcT / floorH, fcDt / floorH, 0.0, 0.3 );
        float mullion = fcFarPulse( fcS / bay + 0.5, fcDs / bay, 0.0, 0.12 );
        c = mix( vec3( 0.052, 0.044, 0.038 ), vec3( 0.095, 0.075, 0.057 ), spandrel );
        c = mix( c, vec3( 0.17, 0.13, 0.092 ), max( mullion, 1.0 - fcFarStep( 0.5, corner, fcDs ) ) );
        c = mix( c, vec3( 0.12, 0.095, 0.072 ), crown );
        c *= mix( 0.6, 1.55, smoothstep( 0.28, 0.74, fcFarNoise( vec2( fcS / 19.0, fcT / 31.0 ) + fcSeed * 70.0 ) ) ) * mix( 0.8, 1.3, smoothstep( 0.0, fcH, up ) );
        glass = ( 1.0 - spandrel ) * ( 1.0 - mullion ) * ( 1.0 - crown ); shine = 0.8;
        cellUv = vec2( fcS / ( bay * 2.0 ), fcT / floorH );
      } else if ( k < 0.78 ) {
        // Pale precast with punched windows between piers.
        float floorH = 3.7, bay = mix( 2.4, 3.3, fcFarHash( fcSeed * 41.0 ) );
        vec3 stone = mix( vec3( 0.50, 0.48, 0.43 ), vec3( 0.40, 0.395, 0.385 ), fcFarHash( fcSeed * 53.0 ) ) * ( 0.94 + 0.12 * fcFarNoise( vec2( fcS, fcT ) / 9.0 ) );
        float ribbed = step( 0.5, fcFarHash( fcSeed * 61.0 ) );
        float wx = fcFarPulse( fcS / bay + 0.5, fcDs / bay, 0.26, 0.74 );
        float wy = fcFarPulse( fcT / floorH, fcDt / floorH, mix( 0.3, 0.12, ribbed ), 0.8 );
        float body = fcFarStep( 0.9, corner, fcDs ) * ( 1.0 - crown ) * ( 1.0 - lobby );
        glass = wx * wy * body;
        // Ribbed towers: the spandrel between windows of one column sits back, darker.
        c = mix( stone, stone * 0.62, wx * ( 1.0 - wy ) * ribbed * body );
        c = mix( c, vec3( 0.035, 0.045, 0.055 ), glass );
        c = mix( c, stone * 0.8, crown * ( 1.0 - fcFarPulse( fcS / 1.1, fcDs / 1.1, 0.0, 0.4 ) * 0.5 ) );
        c = mix( c, vec3( 0.04, 0.05, 0.06 ), lobby * fcFarPulse( fcS / ( bay * 2.0 ) + 0.5, fcDs / ( bay * 2.0 ), 0.12, 0.88 ) * step( 0.6, up ) );
        shine = 0.7;
        cellUv = vec2( fcS / bay, fcT / floorH );
      } else {
        // White bands and ribbon windows.
        float floorH = 3.75;
        vec3 band = mix( vec3( 0.55, 0.54, 0.50 ), vec3( 0.36, 0.34, 0.30 ), fcFarHash( fcSeed * 71.0 ) );
        float wy = fcFarPulse( fcT / floorH, fcDt / floorH, 0.34, 0.82 );
        float post = fcFarPulse( fcS / 6.0 + 0.5, fcDs / 6.0, 0.0, 0.07 );
        float body = fcFarStep( 0.7, corner, fcDs ) * ( 1.0 - crown ) * ( 1.0 - lobby );
        glass = wy * ( 1.0 - post ) * body;
        c = mix( band, vec3( 0.04, 0.052, 0.062 ), glass );
        c = mix( c, band * 0.72, crown );
        c = mix( c, vec3( 0.045, 0.05, 0.055 ), lobby * step( 0.6, up ) * 0.85 );
        shine = 0.72;
        cellUv = vec2( fcS / 3.0, fcT / floorH );
      }
      // What still reads when the windows no longer do: a plant floor every dozen storeys, broad tone, a paler top.
      float plantFloor = fcFarPulse( ( fcT + 9.0 + 30.0 * fcFarHash( fcSeed * 83.0 ) ) / 52.0, fcDt / 52.0, 0.0, 0.075 ) * ( 1.0 - crown );
      c *= 1.0 - 0.3 * plantFloor;
      glass *= 1.0 - plantFloor;
      c *= ( 0.9 + 0.2 * fcFarNoise( vec2( fcS / 13.0, fcT / 21.0 ) + fcSeed * 50.0 ) ) * mix( 0.92, 1.07, smoothstep( 0.0, fcH, up ) );
      lit = 0.5;
    } else if ( fcH >= 30.0 ) {
      // Mid-rise with its own hull: glass where the survey says glass, else punched windows in its own colour.
      float blue = smoothstep( 0.01, 0.07, fcBase.b - fcBase.r );
      float floorH = mix( 3.3, 3.8, blue ), bay = mix( 2.7, 1.6, blue );
      vec3 wall = mix( mix( fcBase, fcFarPaint( fract( fcSeed * 3.17 ) ), 0.45 ) * 1.05, vec3( 0.07, 0.10, 0.125 ) * ( 0.8 + 0.6 * fcFarHash( fcSeed * 13.0 ) ), blue );
      float wx = fcFarPulse( fcS / bay + 0.5, fcDs / bay, mix( 0.27, 0.06, blue ), mix( 0.73, 0.94, blue ) );
      float wy = fcFarPulse( ( fcT - 1.0 ) / floorH, fcDt / floorH, mix( 0.24, 0.3, blue ), mix( 0.74, 1.0, blue ) );
      float body = fcFarStep( 0.7, corner, fcDs ) * fcFarStep( 1.0, fcT, fcDt ) * fcFarStep( 4.2, up, fcDt );
      glass = wx * wy * body;
      c = mix( wall, mix( vec3( 0.04, 0.048, 0.056 ), wall * 0.75, blue * 0.5 ), glass );
      // Cornice line, and a shopfront band at the street.
      c = mix( c, wall * 1.18, ( 1.0 - fcFarStep( 0.8, fcT, fcDt ) ) * ( 1.0 - blue ) );
      float shop = ( 1.0 - fcFarStep( 4.2, up, fcDt ) ) * step( 0.5, up );
      c = mix( c, vec3( 0.05, 0.055, 0.06 ), shop * fcFarPulse( fcS / 5.2 + 0.5, fcDs / 5.2, 0.1, 0.9 ) * 0.85 );
      shine = mix( 0.55, 0.75, blue );
      lit = 0.42;
      cellUv = vec2( fcS / bay, ( fcT - 1.0 ) / floorH );
    } else {
      // A row of houses: each lot its own paint, three windows wide, a garage or shop at the street.
      float lotAlongB;
      vec4 lot = fcFarLot( fcAb, fcBox, fcSeed, fcH, lotAlongB );
      // A corner lot's side wall runs across the lot count: one paint, windows from the wall's own metres.
      float side = abs( step( fcDab.x, fcDab.y ) - lotAlongB );
      lot.w = mix( lot.w, fcS + 0.5 * len, side );
      lot.y = mix( lot.y, 9.0, side );
      float keep = 1.0 - smoothstep( 0.55, 1.3, fcDs / lot.z );
      vec3 paint = mix( fcBase, fcFarPaint( lot.x ), 0.72 );
      vec3 wall = mix( mix( fcBase, FC_FAR_PAINT_MEAN, 0.72 ), paint, keep );
      float floorH = 3.15;
      float bays = max( 2.0, floor( lot.z / 2.5 + 0.5 ) ), bay = lot.z / bays;
      float wx = fcFarPulse( lot.w / bay, fcDs / bay, 0.27, 0.73 );
      float wy = fcFarPulse( ( fcT - 0.75 ) / floorH, fcDt / floorH, 0.2, 0.68 );
      float upper = fcFarStep( 0.75, fcT, fcDt ) * fcFarStep( 2.9, up, fcDt );
      glass = wx * wy * upper;
      c = mix( wall, vec3( 0.045, 0.05, 0.058 ), glass * 0.92 );
      // Window trim reads as a paler frame while it resolves.
      float fine = 1.0 - smoothstep( 0.25, 0.9, fcDs );
      float frame = fcFarPulse( lot.w / bay, fcDs / bay, 0.2, 0.8 ) * fcFarPulse( ( fcT - 0.75 ) / floorH, fcDt / floorH, 0.14, 0.74 ) * upper;
      c = mix( c, wall * 1.22 + 0.02, ( frame - glass ) * 0.6 * fine );
      // Cornice, the gap between houses, and the street floor (garage door and entry).
      c = mix( c, wall * 1.2 + 0.02, ( 1.0 - fcFarStep( 0.55, fcT, fcDt ) ) * 0.8 );
      c *= 1.0 - 0.4 * ( 1.0 - fcFarStep( 0.22, lot.y, fcDs ) ) * fine;
      float house = step( 5.0, fcH );
      float street = ( 1.0 - fcFarStep( 2.9, up, fcDt ) ) * step( 0.0, up ) * house;
      float door = fcFarPulse( lot.w / lot.z, fcDs / lot.z, 0.1, 0.46 ) * fcFarStep( 0.25, up, fcDt ) * ( 1.0 - fcFarStep( 2.45, up, fcDt ) ) * house;
      c = mix( c, wall * 0.8, street * 0.5 );
      c = mix( c, mix( vec3( 0.09, 0.085, 0.08 ), wall * 0.5, fcFarHash( lot.x * 9.0 ) ), door * 0.85 );
      c *= 1.0 - 0.3 * ( 1.0 - smoothstep( -1.0, 2.0, up ) ) * house;
      shine = 0.6;
      lit = 0.5;
      cellUv = vec2( ( lot.w / bay ) + floor( lot.x * 64.0 ) * 3.0, ( fcT - 0.75 ) / floorH );
    }
    // Walls lose light toward the street between tall neighbours.
    c *= mix( 1.0, 0.72 + 0.28 * smoothstep( 0.0, 18.0, up ), step( 30.0, fcH ) );
    diffuseColor.rgb = c;
    fcFarRough = mix( 0.88, 0.2, glass * shine );
    fcFarMetal = glass * shine * 0.55;
    fcCell = cellUv + vec2( fcSeed * 64.0, floor( fcSeed * 977.0 ) );
    fcLit = glass * lit;
    farWall = 0.0; farGlass = 0.0; facade = vec2( 0.0 );
  } else if ( abs( fn.y ) > 0.55 && fcOn > 0.5 ) {
    // ------------------------------------------------------------ ground
    diffuseColor.rgb = fcFarStreets( diffuseColor.rgb, fcP, fcM, fcPx, 0.0 );
  }
  // Night: rooms lit in runs along a floor, from a mip-mapped pattern (one texel a room).
  if ( fcNight > 0.002 ) {
    vec2 room = texture2D( fcFarLit, fcCell / 64.0 ).rg;
    fcFarEmit = mix( vec3( 1.0, 0.76, 0.46 ), vec3( 0.8, 0.9, 1.0 ), clamp( room.g / max( room.r, 0.02 ), 0.0, 1.0 ) * step( 30.0, fcH ) ) * room.r * fcLit * fcNight * 1.35;
  }
  if ( fcFarKind > 0.5 || abs( fn.y ) > 0.55 ) {
    float wallish = step( 0.5, fcFarKind ) * step( fcFarKind, 1.5 );
    if ( fcWallLit > 0.5 ) fcFarSunVis = mix( 1.0, fcFarSunlit( fcShadeP, fcShadeY, fcSun, fcPxLod, wallish * 0.6 ), fcDay );
    // Streets and courts see less sky: the mean roof height round the point (17 m and 60 m wide) against its own height.
    float near = clamp( ( fcFarMaskAt( fcP, max( 1.2, fcPxLod ) ).z - fcShadeY ) / 13.0, 0.0, 1.0 );
    float wide = clamp( ( fcFarMaskAt( fcP, max( 3.2, fcPxLod ) ).z - fcShadeY ) / 55.0, 0.0, 1.0 );
    float ground = 1.0 - step( 0.5, fcFarKind );
    diffuseColor.rgb *= ( 1.0 - mix( 0.34, 0.56, ground ) * near * ( 1.0 - wallish ) * ( 1.0 - 0.6 * fcYard ) ) * ( 1.0 - mix( 0.36, 0.46, ground ) * wide );
    // Hard sun: the game's fill light is even, so the far city gets its sun side and shade side here.
    float lit = fcFarSunVis * ( 1.0 - fcLeeSide );
    // The floor of the shade: a street 0.56, a wall 0.7 (it still sees half the sky), a yard 0.8 (a field of
    // black specks reads as noise two kilometres off).
    float shadeFloor = mix( mix( 0.56, 0.8, fcYard ), 0.7, wallish );
    diffuseColor.rgb *= mix( 1.0, mix( shadeFloor, 1.1, lit ), fcDay ) * mix( vec3( 1.0 ), vec3( 1.035, 1.01, 0.955 ), lit * fcDay );
  }
}
`;

const FRAGMENT_SURFACE = /* glsl */ `
if ( fcFarRough >= 0.0 ) { roughnessFactor = fcFarRough; metalnessFactor = fcFarMetal; }
`;
const FRAGMENT_EMISSIVE = /* glsl */ `
totalEmissiveRadiance += fcFarEmit;
`;
const SUN_SHADE = /* glsl */ `
		directLight.color *= fcFarSunVis;
`;

/** Vertex edit. Pure: null unless every anchor is present. */
export function patchFarCityVertex(src) {
  const a = FAR_CITY_ANCHORS;
  if (!src.includes(a.common) || !src.includes(a.beginVertex)) return null;
  return src.replace(a.common, `${a.common}\n${VERTEX_PARS}`).replace(a.beginVertex, `${a.beginVertex}\n${VERTEX}`);
}

/**
 * Fragment edit. Pure: null unless every anchor is present. `lightsChunk` is three's
 * lights_fragment_begin source; with it the shade dims the direct sun only, without it the
 * shade is left out.
 */
export function patchFarCityFragment(src, lightsChunk = null) {
  const a = FAR_CITY_ANCHORS;
  for (const anchor of [a.common, a.color, a.surface, a.emissive, a.farNormal]) if (!src.includes(anchor)) return null;
  if (!src.includes('varying vec3 vFarWorld;') || !src.includes('uniform float fcNight;')) return null;
  let out = src
    .replace(a.common, `${a.common}\n${FRAGMENT_PARS}`)
    .replace(a.color, `${FRAGMENT_COLOR}\n${a.color}`)
    .replace(a.surface, `${FRAGMENT_SURFACE}\n${a.surface}`)
    .replace(a.emissive, `${a.emissive}\n${FRAGMENT_EMISSIVE}`);
  if (typeof lightsChunk === 'string' && lightsChunk.includes(a.sun) && out.includes(a.lights)) {
    out = out.replace(a.lights, lightsChunk.replace(a.sun, `${a.sun}\n${SUN_SHADE}`));
  }
  return out;
}

/**
 * A 64 x 64 pattern of lit rooms, mip-mapped. Red: how bright the room is (runs of rooms on a
 * floor share a tenant, some floors are dark, a few are lit from end to end). Green: the same
 * light where the lamps are cool white (an office floor), 0 where they are warm.
 */
export function litRoomsTexture() {
  const size = 64, bytes = new Uint8Array(size * size * 2);
  let state = 90211;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  for (let floor = 0; floor < size; floor++) {
    const f = random(), floorOn = f < 0.3 ? -0.25 : f > 0.9 ? 0.5 : 0, cool = random() < 0.4;
    let zone = 0;
    for (let room = 0; room < size; room++) {
      if (room % 5 === 0) zone = random();
      const on = random() * 0.35 + zone * 0.65 + floorOn > 0.66;
      const level = on ? Math.round(255 * (0.45 + random() * 0.55)) : Math.round(255 * random() * 0.02);
      bytes[2 * (floor * size + room)] = level;
      bytes[2 * (floor * size + room) + 1] = cool ? level : 0;
    }
  }
  const texture = new THREE.DataTexture(bytes, size, size, THREE.RGFormat);
  texture.name = 'far-city-lit-rooms';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Install on the far skyline material (a MeshStandardMaterial; the GPU node path is left alone).
 * `uniforms`: { fcFarMask, fcFarMaskRect, fcFarLit } value holders shared with the caller.
 * `airSource`: the far land's uniforms (art/air.js LAND_AIR); without them (Low's light sky) the far
 * city keeps the scene fog alone and its program is the one it had.
 */
export function installFarCityShader(material, uniforms, { airSource } = {}) {
  if (!material?.isMeshStandardMaterial || typeof material.onBeforeCompile !== 'function') return false;
  const before = material.onBeforeCompile, cache = material.customProgramCacheKey;
  const air = farAirUniforms(airSource);   // (undefined: the far land's own, art/air.js)
  const airOn = () => landAirPresent(airSource);
  let warned = false, airWarned = false;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    const vertex = patchFarCityVertex(shader.vertexShader);
    let fragment = vertex === null ? null : patchFarCityFragment(shader.fragmentShader, THREE.ShaderChunk.lights_fragment_begin);
    if (fragment === null) {
      if (!warned) { warned = true; console.warn('[far-city] shader anchor not found; the far city is left as it was'); }
      return;
    }
    if (airOn()) {
      const aired = patchFarAirFragment(fragment);
      if (aired === null) {
        if (!airWarned) { airWarned = true; console.warn('[far-city] air anchor not found; the far city keeps the scene fog alone'); }
      } else {
        fragment = aired;
        Object.assign(shader.uniforms, air);
      }
    }
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = vertex;
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `${cache.call(material)}|wf:far-city:v2${airOn() ? '+air' : ''}`;
  material.needsUpdate = true;
  return true;
}
