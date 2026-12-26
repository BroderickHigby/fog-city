// Shared materials, the San Francisco fog, and the day/night switch.
//
// Fog: three's fog chunks are replaced once, globally, with a height fog: density falls off
// exponentially with altitude (thick at street level and over the water, thin on hilltops)
// plus a distance term so everything past ~1.5 km dissolves (which also hides tile
// streaming). It tints toward the sun's colour when looking into the sun. Every material
// gets the extra uniforms through Material.prototype.onBeforeCompile; a material compiled
// without them (all zeros) degrades to plain exponential fog, never to an error.
//
// Night: one uniform (fcNight, 0..1) drives lit windows in the building shader; lamp and
// window materials read it too. Changing it never recompiles anything.

import * as THREE from "three";
import { WINDOW_PROFILE_GLSL } from "./building-window-profile.ts";
import { SHOP_DAY_LEVEL, SHOP_INTERIOR_GLSL } from "./shop-interior.ts";

export interface FogSettings {
  /** Base density at ground level (1/m). */
  density: number;
  /** Height falloff (1/m): density halves every ln(2)/falloff metres up. */
  falloff: number;
  /** Altitude where density equals `density`. */
  baseY: number;
  /** Distance term: optical depth grows as (d * distK)^2. */
  distK: number;
}

/** Shared uniforms injected into every material (values are mutated, never replaced). */
export const fcUniforms = {
  /** x falloff, y baseY, z unused, w distK */
  fcFogParams: { value: new THREE.Vector4(0.012, 0, 0, 1 / 1500) },
  /** xyz direction towards the sun (world), w inscatter strength */
  fcSunDir: { value: new THREE.Vector4(-0.9, 0.12, -0.2, 0.75) },
  /** Display-space colour of fog lit by the sun. */
  fcSunFog: { value: new THREE.Vector3(1, 0.8, 0.6) },
  /** Composer targets are linear; direct screen rendering keeps legacy display-space tint. */
  fcLinearOutput: { value: 0 },
  fcNight: { value: 0 },
  fcTime: { value: 0 },
  /** Road and ground wetness 0..1 from the sim's rain (weather.ts). */
  fcWet: { value: 0 },
};

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFcFogRel;
#endif
`;

const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
  // World-space vector from the camera to this vertex (view rotation is orthonormal).
  vFcFogRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif
`;

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFcFogRel;
  uniform vec4 fcFogParams;
  uniform vec4 fcSunDir;
  uniform vec3 fcSunFog;
  uniform float fcLinearOutput;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  float fcFogAmount( vec3 rel, float camY ) {
    float dist = length( rel );
    #ifdef FOG_EXP2
      float b = fcFogParams.x;
      float h = camY - fcFogParams.y;
      float t = b * rel.y;
      float base = fogDensity * exp( - clamp( b * h, -20.0, 20.0 ) );
      float optical = abs( t ) > 1e-4 ? base * ( 1.0 - exp( - t ) ) / t * dist : base * dist;
      float dk = dist * fcFogParams.w;
      optical += dk * dk;
      return 1.0 - exp( - max( optical, 0.0 ) );
    #else
      return smoothstep( fogNear, fogFar, dist );
    #endif
  }
  vec3 fcFogTint( vec3 dir ) {
    float s = pow( max( dot( dir, fcSunDir.xyz ), 0.0 ), 6.0 ) * fcSunDir.w;
    vec3 tint = fcLinearOutput > 0.5 ? sRGBTransferEOTF( vec4( fcSunFog, 1.0 ) ).rgb : fcSunFog;
    return mix( fogColor, tint, clamp( s, 0.0, 1.0 ) );
  }
#endif
`;

const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  float fogFactor = fcFogAmount( vFcFogRel, cameraPosition.y );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fcFogTint( normalize( vFcFogRel ) ), fogFactor );
#endif
`;

let patched = false;

/** Replace three's fog chunks and give every material the shared uniforms. Idempotent. */
export function installFog(): void {
  if (patched) return;
  patched = true;
  THREE.ShaderChunk.fog_pars_vertex = FOG_PARS_VERTEX;
  THREE.ShaderChunk.fog_vertex = FOG_VERTEX;
  THREE.ShaderChunk.fog_pars_fragment = FOG_PARS_FRAGMENT;
  THREE.ShaderChunk.fog_fragment = FOG_FRAGMENT;
  THREE.Material.prototype.onBeforeCompile = function (shader: THREE.WebGLProgramParametersWithUniforms) {
    injectUniforms(shader);
  };
}

export function injectUniforms(shader: { uniforms: Record<string, THREE.IUniform> }): void {
  Object.assign(shader.uniforms, fcUniforms);
}

export function setFog(f: FogSettings, fog: THREE.FogExp2): void {
  fog.density = f.density;
  fcUniforms.fcFogParams.value.set(f.falloff, f.baseY, 0, f.distK);
}

// ---------------------------------------------------------------------------------------
// Buildings: vertex colours, procedural windows from (uv, _facade), lit at night.
//
// _facade (vec4, normalized bytes): x storey height / 8 m, y glazing 0..1, z (year - 1840)
// / 190 or 0, w roof flag. fcGrid mirrors facadeGrid() in tile-geometry.ts (the offline
// builder snaps wall u to whole columns with it). A geometry without _facade reads
// (0, 0, 0, 1): no windows.

const BUILDING_VERTEX_PARS = /* glsl */ `
attribute vec4 _facade;
// Per-building identity/base/height/family supplied once when a tile loads.
// Keep identity bit-stable: interpolating even equal Float32 seeds can perturb the
// room hash by one ULP, producing speckled light/blind colors and relief normals.
attribute highp vec4 _building;
attribute vec4 _frontage;
// Ground height over the building's base at this wall vertex (building-character.ts); absent reads 0.
attribute vec4 _ground;
flat varying highp vec4 vFcBuilding;
flat varying highp vec4 vFcFrontage;
varying vec2 vFcUv;
varying vec4 vFcFacade;
varying vec3 vFcBuildingWorld;
varying float vFcGround;
`;

const BUILDING_FRAGMENT_PARS = /* glsl */ `
flat varying highp vec4 vFcBuilding;
flat varying highp vec4 vFcFrontage;
varying vec2 vFcUv;
varying vec4 vFcFacade;
varying vec3 vFcBuildingWorld;
varying float vFcGround;
uniform float fcNight;
float fcHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float fcNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fcHash( i ), fcHash( i + vec2( 1.0, 0.0 ) ), u.x ),
              mix( fcHash( i + vec2( 0.0, 1.0 ) ), fcHash( i + 1.0 ), u.x ), u.y );
}
float fcBand( float lo, float hi, float x, float w ) {
  return smoothstep( lo - w, lo + w, x ) - smoothstep( hi - w, hi + w, x );
}
float fcLine( float centre, float x, float width, float filterWidth ) {
  return 1.0 - smoothstep( width, width + max( filterWidth, 0.0001 ), abs( x - centre ) );
}
// A shallow semicircular head inside the existing rectangular opening. Its radius is in
// metres, so a wide bay and a narrow sash do not acquire the same squashed arch.
float fcOpening( vec2 f, vec4 win, vec2 filterWidth, vec2 cell, float arch ) {
  float sides = fcBand( win.x, win.y, f.x, filterWidth.x );
  if ( arch < 0.5 ) return sides * fcBand( win.z, win.w, f.y, filterWidth.y );
  float rx = max( ( win.y - win.x ) * 0.5, 0.001 );
  float ry = min( ( win.w - win.z ) * 0.32, rx * cell.x / cell.y );
  float nx = clamp( ( f.x - ( win.x + win.y ) * 0.5 ) / rx, -1.0, 1.0 );
  float top = win.w - ry + ry * sqrt( max( 0.0, 1.0 - nx * nx ) );
  return sides * smoothstep( win.z - filterWidth.y, win.z + filterWidth.y, f.y )
               * ( 1.0 - smoothstep( top - filterWidth.y, top + filterWidth.y, f.y ) );
}
${WINDOW_PROFILE_GLSL}
${SHOP_INTERIOR_GLSL}
// x colW, y floorH, z lit fraction, w shop band height; win = window rect in the cell.
vec4 fcGrid( float storeyM, float g, out vec4 win ) {
  float floorH = clamp( storeyM, 2.6, 8.0 );
  floorH /= g < 0.35 ? ( floorH >= 7.8 ? 3.0 : ( floorH >= 5.2 ? 2.0 : 1.0 ) ) : ( floorH >= 6.6 ? 2.0 : 1.0 ); // storeyRow()
  float colW = g < 0.2 ? 6.0 : mix( 3.2, 1.7, smoothstep( 0.2, 0.9, g ) );
  float ww = mix( 0.42, 0.9, g );
  float wh = min( mix( 0.42, 0.82, g ), g < 0.8 ? ( g < 0.35 ? 1.9 : 2.5 ) / floorH : 1.0 );
  float y0 = 0.08 + 0.2 * ( 1.0 - g );
  win = vec4( 0.5 - ww * 0.5, 0.5 + ww * 0.5, y0, min( 0.96, y0 + wh ) );
  float shopH = g >= 0.8 ? 5.0 : ( g >= 0.35 ? max( floorH, 3.8 ) : 0.0 );
  return vec4( colW, floorH, mix( 0.36, 0.2, g ), shopH );
}
`;

/** Metre-scaled wall relief and window reveals, filtered before they become subpixel. */
const BUILDING_FRAGMENT = /* glsl */ `
  float fcWin = 0.0;
  vec3 fcDayReflection = vec3( 0.0 );
  float fcLit = 0.0;
  float fcRelief = 0.0;
  float fcGlassVariation = 0.5;
  float fcFrameMetal = 0.0;
  float fcSeed = clamp( vFcBuilding.x, 0.0, 1.0 );
  float fcCharacter = step( 0.0, vFcBuilding.x ) * step( 0.0, vFcBuilding.w );
  float fcFamily = vFcBuilding.w;
  float fcStone = fcCharacter * ( 1.0 - step( 0.5, fcFamily ) );
  float fcDeco = fcCharacter * step( 0.5, fcFamily ) * ( 1.0 - step( 1.5, fcFamily ) );
  float fcBrick = fcCharacter * step( 1.5, fcFamily ) * ( 1.0 - step( 2.5, fcFamily ) );
  float fcHome = fcCharacter * step( 2.5, fcFamily ) * ( 1.0 - step( 3.5, fcFamily ) );
  float fcModern = fcCharacter * step( 3.5, fcFamily );
  float fcPixelM = max( length( dFdx( vFcUv ) ), length( dFdy( vFcUv ) ) );
  // Meters the ground climbs per meter along the wall. Both are linear in screen space together.
  vec2 fcAlongPx = vec2( dFdx( vFcUv.x ), dFdy( vFcUv.x ) );
  float fcRiseSlope = clamp( dot( vec2( dFdx( vFcGround ), dFdy( vFcGround ) ), fcAlongPx ) / max( dot( fcAlongPx, fcAlongPx ), 1e-9 ), -0.6, 0.6 );
  float fcArchitectureDetail = 1.0 - smoothstep( 0.08, 0.32, fcPixelM );
  float fcHasFinish = step( 0.001, dot( vFcFrontage.rgb, vec3( 1.0 ) ) ) * fcCharacter;
  if ( fcHasFinish > 0.5 && vFcFacade.w < 0.5 ) diffuseColor.rgb = vFcFrontage.rgb;
  vec3 fcTrimColor = mix( diffuseColor.rgb * 1.14, vec3( 0.53, 0.49, 0.42 ), 0.12 );
  fcTrimColor = mix( fcTrimColor, mix( diffuseColor.rgb * 1.15, vec3( 0.68, 0.67, 0.60 ), 0.58 ), fcHome );
  fcTrimColor = mix( fcTrimColor, mix( vec3( 0.105, 0.11, 0.098 ), fcTrimColor, step( 0.44, fcSeed ) ), fcHome * 0.72 );
  fcTrimColor = mix( fcTrimColor, vec3( 0.09, 0.096, 0.08 ), fcBrick * 0.78 );
  fcTrimColor = mix( fcTrimColor, mix( vec3( 0.085, 0.105, 0.115 ), vec3( 0.17, 0.14, 0.10 ), fcSeed * 0.45 ), fcModern );
  vec4 fcBaseWin;
  vec4 fcBaseGrid = fcGrid( vFcFacade.x * 8.0, vFcFacade.y, fcBaseWin );
  vec3 fcLightCol = vec3( 1.0, 0.72, 0.42 );
  float fcGlaze = vFcFacade.y;
  float fcWallDetail = 1.0;
  // The finish is parcel-stable. Leave the original roof and unclassified wall colors intact.
  diffuseColor.rgb *= mix( 1.0, 0.965 + fcSeed * 0.07, fcCharacter );
  if ( vFcFacade.w < 0.5 ) {
    float historic = step( 0.01, vFcFacade.z ) * ( 1.0 - step( 0.62, vFcFacade.z ) );
    float brick = max( fcBrick, historic * step( diffuseColor.g * 1.14, diffuseColor.r ) );
    vec2 blockM = mix( vec2( 1.1, 0.44 ), vec2( 0.29, 0.095 ), brick );
    vec2 block = vFcUv / blockM;
    block.x += mod( floor( block.y ), 2.0 ) * 0.5;
    vec2 bf = fract( block ), bw = max( fwidth( block ), vec2( 0.0001 ) );
    vec2 edge = min( bf, 1.0 - bf );
    vec2 groutWidth = vec2( 0.006 ) / blockM;
    float mortar = 1.0 - smoothstep( groutWidth.x, groutWidth.x + bw.x, edge.x )
                         * smoothstep( groutWidth.y, groutWidth.y + bw.y, edge.y );
    fcWallDetail = 1.0 - smoothstep( 0.22, 0.75, max( bw.x, bw.y ) );
    float masonry = ( 1.0 - smoothstep( 0.45, 0.8, fcGlaze ) ) * fcWallDetail * ( 1.0 - fcHome );
#ifdef FC_FACADE_KIT
    masonry *= 1.0 - fcCharacter; // the facade kit's scanned joints replace the painted ones
#endif
    float stoneTone = ( fcHash( floor( block ) ) - 0.5 ) * 0.065;
    diffuseColor.rgb *= 1.0 + masonry * ( stoneTone - mortar * 0.14 );
    float lowerWall = 1.0 - smoothstep( 0.15, 2.3, max( vFcUv.y, 0.0 ) );
    float rain = fcNoise( vec2( vFcUv.x * 1.3, vFcUv.y * 0.08 ) );
    diffuseColor.rgb *= 1.0 - lowerWall * 0.075 - ( rain - 0.4 ) * 0.04;
    fcRelief = -mortar * masonry * 0.003;
  }
  if ( vFcFacade.w < 0.5 && fcGlaze > 0.04 ) {
    vec4 win = fcBaseWin;
    vec4 grid = fcBaseGrid;
    if ( vFcFacade.z > 0.01 && vFcFacade.z < 0.37 ) win = vec4( 0.5 + ( win.xy - 0.5 ) * 0.78, win.z * 0.8, min( 0.95, win.w + 0.06 ) );
    win = fcCharacterWindowRect( win, fcFamily, fcSeed );
    vec2 cell = grid.xy;
    bool shop = grid.w > 0.0 && vFcUv.y < grid.w && vFcUv.y > 0.0;
    if ( shop ) { cell = vec2( grid.x * 2.0, grid.w ); win = vec4( 0.08, 0.92, 0.12, 0.8 ); }
    vec2 g = vFcUv / cell;
    vec2 f = fract( g );
    vec2 id = floor( g );
    // (from the wall's own coordinate: g jumps where the shop band meets the rows above it)
    vec2 fw = max( fwidth( vFcUv ) / cell, vec2( 0.0001 ) );
    // The rows are laid out from the building's lowest corner, so a hill would bury the first ones.
    // Each opening starts above the ground at its own uphill edge and steps up the street with it.
    float cellRise = vFcGround + fcRiseSlope * ( ( id.x + 0.5 ) * cell.x - vFcUv.x ) + abs( fcRiseSlope ) * cell.x * 0.5 * ( win.y - win.x );
    if ( cellRise > 0.15 ) {
      win.z = max( win.z, ( cellRise + ( shop ? 0.45 : 0.8 ) ) / cell.y - id.y );
      // Too little left for a window: plain wall.
      if ( ( win.w - win.z ) * cell.y < 0.7 ) win = vec4( 0.0, 0.0, 2.0, 2.0 );
    }
    float arch = ( fcStone * step( 0.35, fcSeed ) + fcHome * step( 0.72, fcSeed ) ) * ( shop ? 0.0 : 1.0 );
    float w = fcOpening( f, win, fw * 0.75, cell, arch );
    float rx = ( win.y - win.x ) * 0.5;
    float ry = min( ( win.w - win.z ) * 0.32, rx * cell.x / cell.y );
    float avg = ( win.y - win.x ) * ( win.w - win.z ) - arch * 0.429204 * rx * ry;
    float far = smoothstep( 0.3, 0.75, max( fw.x, fw.y ) );
    w = mix( w, avg, far );
    // From some 500 ft on a tower's panes are only a few pixels wide. A room, a blind and a tone for each
    // of them makes a gray quilt there. Real towers settle into whole floors and bays: so do these, well
    // before the panes themselves melt into an average.
    float tower = ( shop ? 0.0 : 1.0 ) * fcCharacter * smoothstep( 24.0, 45.0, vFcBuilding.z );
    float settled = tower * smoothstep( 0.07, 0.20, max( fw.x, fw.y ) );
    float floorMask = ( !shop && vFcUv.y < max( grid.w, 0.8 ) ) || vFcUv.y < 0.0 ? 0.0 : 1.0;
    w *= floorMask;
    fcWin = w;
    float h = fcHash( id + vec2( floor( fcGlaze * 31.0 ) * 17.0 + fcSeed * 79.0, fcSeed * 137.0 ) );
    // Open-plan offices share one lighting circuit along a run of bays. Keep
    // storefronts and residential rooms independent, with fewer lamps after dark.
    bool office = !shop && ( fcModern + fcDeco ) > 0.5 && vFcBuilding.z > 22.0;
    vec2 suite = office ? vec2( 4.0 + floor( fcSeed * 4.0 ), 1.0 ) : vec2( 5.0, 3.0 );
    float cluster = fcHash( floor( id / suite ) + 7.3 + fcSeed * 43.0 );
    float litFrac = shop ? 0.75 : grid.z * ( 0.2 + 0.9 * cluster );
    if ( office ) litFrac = mix( 0.03, 0.82, step( 1.0 - grid.z * 0.7, cluster ) );
    float litLevel = step( 1.0 - litFrac, h ) * mix( 0.4, 1.0, fract( h * 13.7 ) ) * ( office ? 0.47 : 1.0 );
    fcLit = mix( litLevel, ( shop ? 0.6 : grid.z ) * 0.14, far ) * w;
    float tone = fcHash( id * 1.7 + 3.1 + fcSeed * 29.0 );
    // One value for a run of floors and bays: tenants, plant floors, blinds drawn on the sunny side.
    float runs = 2.0 + floor( fcSeed * 5.0 );
    float shared = 0.5 + ( fcHash( vec2( floor( id.y / runs ), fcSeed * 61.0 + 2.0 ) ) - 0.5 ) * 0.7
                       + ( fcHash( vec2( floor( id.x / 6.0 ) + 9.0, fcSeed * 83.0 + 5.0 ) ) - 0.5 ) * 0.25;
    tone = mix( tone, shared, settled );
    fcGlassVariation = tone;
    fcLightCol = tone > 0.82 ? vec3( 0.75, 0.86, 1.0 ) : ( tone > 0.55 ? vec3( 1.0, 0.85, 0.6 ) : vec3( 1.0, 0.7, 0.4 ) );
    if ( shop ) fcLightCol = vec3( 1.0, 0.82, 0.55 );

    // Narrow frames and stone sills read at street distance, then fade to a smooth average.
    vec2 reveal = vec2( 0.065 ) / cell;
    float outer = fcOpening( f, win + vec4( -reveal.x, reveal.x, -reveal.y, reveal.y ), fw, cell, arch );
    float frame = max( outer - w, 0.0 ) * ( 1.0 - far ) * floorMask;
    float sill = fcBand( win.x - reveal.x * 1.7, win.y + reveal.x * 1.7, f.x, fw.x )
               * fcBand( win.z - reveal.y * 2.4, win.z - reveal.y * 0.5, f.y, fw.y )
               * ( 1.0 - far ) * floorMask * ( 1.0 - smoothstep( 0.7, 0.95, fcGlaze ) );
    vec3 frameColor = mix( diffuseColor.rgb * 0.54, fcTrimColor, fcCharacter );
    // Between the panes: about half of the newer towers run their piers up the wall with dark panels under the
    // windows, a third run their floors around it, and the rest keep a plain grid.
    float rhythm = fcDeco > 0.5 ? 0.0 : fract( fcSeed * 7.31 + 0.13 );   // the stone towers of the twenties: piers
    float between = rhythm < 0.52 ? fcBand( win.x, win.y, f.x, fw.x ) : ( rhythm < 0.84 ? fcBand( win.z, win.w, f.y, fw.y ) : 0.0 );
    float betweenShare = rhythm < 0.52 ? win.y - win.x : ( rhythm < 0.84 ? win.w - win.z : 0.0 );
    between = mix( between, betweenShare, far ) * tower * floorMask * ( fcModern * 0.52 + fcDeco * 0.2 );
    diffuseColor.rgb *= 1.0 - between;
    frameColor = mix( frameColor, diffuseColor.rgb * 0.82, settled );
    diffuseColor.rgb = mix( diffuseColor.rgb, frameColor, frame );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( diffuseColor.rgb * 1.13, fcTrimColor * 1.08, fcCharacter ), sill );

    // View-dependent room depth from the existing facade UV frame. No new textures or meshes.
    // In view space: kilometres from the origin, a world position has too few digits left for a pixel's
    // difference, and every edge inside the rooms came out dotted.
    vec3 px = dFdx( -vViewPosition ), py = dFdy( -vViewPosition );
    vec2 ux = dFdx( vFcUv ), uy = dFdy( vFcUv );
    float uvDet = ux.x * uy.y - ux.y * uy.x;
    vec3 tangent = abs( uvDet ) > 1e-9 ? normalize( ( px * uy.y - py * ux.y ) / uvDet ) : vec3( 1.0, 0.0, 0.0 );
    vec3 wallView = normalize( cross( px, py ) ), eyeView = normalize( vViewPosition );
    vec3 wallNormal = inverseTransformDirection( wallView, viewMatrix );
    vec3 eye = inverseTransformDirection( eyeView, viewMatrix );
    float facing = max( abs( dot( eyeView, wallView ) ), 0.28 );
    vec2 shift = clamp( vec2( dot( eyeView, tangent ), eye.y ) / facing, vec2( -1.5 ), vec2( 1.5 ) );
    vec2 roomUv = ( f - win.xz ) / max( win.yw - win.xz, vec2( 0.05 ) );
    roomUv -= shift * vec2( 0.09, 0.065 ) * ( 1.0 - far );
    float roomBack = smoothstep( 0.02, 0.18, roomUv.x ) * ( 1.0 - smoothstep( 0.82, 0.98, roomUv.x ) );
    float blindLevel = mix( 0.12, 0.9, h );
    float blind = smoothstep( blindLevel - 0.025, blindLevel + 0.025, roomUv.y ) * step( 0.62, tone ) * ( 1.0 - settled );
    float blindLines = 0.92 + 0.08 * cos( roomUv.y * 95.0 );
    blindLines = mix( blindLines, 0.96, smoothstep( 0.02, 0.055, fw.y ) );
    vec3 glass = mix( vec3( 0.038, 0.052, 0.065 ), vec3( 0.074, 0.087, 0.092 ), tone );
    glass = mix( glass, mix( vec3( 0.040, 0.075, 0.085 ), vec3( 0.085, 0.12, 0.14 ), tone ), fcModern * 0.65 );
    // Older glazing picks up bronze and smoke hues, painted flats and newer glazing
    // also use blue-grey or green tints. Every room in a parcel shares its glass stock.
    float tint = fract( fcSeed * 17.41 + fcSeed * fcSeed * 41.27 );
    vec3 glassTint = tint < 0.25 ? vec3( 0.105, 0.071, 0.048 ) :
                     ( tint < 0.52 ? vec3( 0.047, 0.104, 0.098 ) :
                     ( tint < 0.78 ? vec3( 0.057, 0.088, 0.143 ) : vec3( 0.087, 0.082, 0.091 ) ) );
    glass = mix( glass, glassTint * ( 0.7 + tone * 0.55 ), fcHasFinish * ( 0.64 + 0.13 * fcModern ) );
    glass *= mix( 0.65, 1.0, roomBack );
    vec3 blindColor = mix( vec3( 0.18, 0.17, 0.14 ), vec3( 0.25, 0.26, 0.25 ), h );
#ifndef FC_FACADE_KIT
    glass = mix( glass, blindColor * blindLines, blind * ( 1.0 - far ) * 0.72 );
#else
    // Room interior from the atlas: one cell per window, its back wall 0.4 to 1.0 m behind the
    // glass, so the picture slides against the frame as the camera moves. Lit rooms take their
    // night emission from the matching night cell. Shop bands keep the procedural display glass.
    vec2 fcRoomOpen = max( win.yw - win.xz, vec2( 0.05 ) );
    vec2 fcRoomScale = ( 1.0 - 2.0 * FC_ROOM_INSET ) / ( fcRoomGrid * fcRoomOpen );
    vec2 fcRoomDx = dFdx( vFcUv ) / cell * fcRoomScale, fcRoomDy = dFdy( vFcUv ) / cell * fcRoomScale;
    if ( !shop && far < 0.99 && settled < 0.99 && w > 0.001 ) {
      float rh = fcHash( id * 2.31 + vec2( fcSeed * 53.0 + 11.7, floor( fcGlaze * 31.0 ) * 5.0 ) );
      float cellIx = floor( rh * fcRoomGrid * fcRoomGrid * 0.9999 );
      float depthM = mix( 0.4, 1.0, fract( rh * 31.7 ) );
      vec2 ruv = ( f - win.xz ) / fcRoomOpen - shift * depthM / max( fcRoomOpen * cell, vec2( 0.2 ) );
      vec2 outside = max( -ruv, ruv - 1.0 );
      float sideShade = 1.0 - 0.6 * smoothstep( 0.0, 0.3, max( outside.x, outside.y ) );
      vec2 cuv = clamp( ruv, 0.0, 1.0 );
      if ( fract( rh * 7.3 ) > 0.5 ) cuv.x = 1.0 - cuv.x;
      vec2 tile = vec2( mod( cellIx, fcRoomGrid ), floor( cellIx / fcRoomGrid ) );
      vec2 auv = ( tile + FC_ROOM_INSET + cuv * ( 1.0 - 2.0 * FC_ROOM_INSET ) ) / fcRoomGrid;
      vec3 room = textureGrad( fcRoomDay, auv, fcRoomDx, fcRoomDy ).rgb * sideShade;
      // Indoor light is about a fifth of daylight; the parcel's glass stock tints it.
      vec3 stock = glass / max( max( glass.r, glass.g ), max( glass.b, 0.001 ) );
      glass = mix( glass, room * 0.2 * mix( vec3( 1.0 ), stock, 0.45 ), 0.92 * ( 1.0 - far ) * ( 1.0 - settled ) );
      if ( fcNight > 0.001 && fcLit > 0.001 ) {
        vec3 lamp = textureGrad( fcRoomNight, auv, fcRoomDx, fcRoomDy ).rgb / fcRoomNightMean;
        fcLightCol = lamp * sideShade * mix( vec3( 1.0 ), fcLightCol, 0.35 );
      }
    }
#endif
    if ( shop && far < 0.99 ) {
      vec2 shopSize = ( win.yw - win.xz ) * cell;
      vec3 shopRoom = fcShopRoom( ( f - win.xz ) * cell, shopSize, shift, fract( fcSeed * 7.77 + fcHash( id + 3.7 ) ), max( fw.x * cell.x, fw.y * cell.y ), vFcBuilding.z > 26.0 && fcSeed < 0.7 ? 0.0 : 0.7 );
      glass = mix( glass, shopRoom * ${SHOP_DAY_LEVEL.toFixed(2)}, 1.0 - far );
      fcLightCol = mix( fcLightCol, shopRoom * vec3( 2.1, 1.85, 1.5 ), 1.0 - far );
    }
    // Inner top/side reveals stay dark behind the pane.
    vec2 paneEdge = min( roomUv, 1.0 - roomUv );
    float revealShade = 1.0 - smoothstep( 0.0, 0.08, min( paneEdge.x, paneEdge.y ) );
    glass *= 1.0 - revealShade * ( 1.0 - far ) * 0.24;
    // The street blocks most of the sky near the ground. Above the roof line a
    // continuous reflection crosses many rooms. The existing PBR environment is
    // shared with vehicles (a sunset HDR), so use the live horizon for daylight.
    vec3 reflected = reflect( -eye, wallNormal );
    float skyline = smoothstep( 0.02, 0.42, reflected.y + ( vFcBuildingWorld.y - vFcBuilding.y ) * 0.002 );
    vec3 horizon = vec3( 0.58, 0.70, 0.85 );
#ifdef USE_FOG
    horizon = mix( horizon, fogColor, 0.55 );
#endif
    vec3 sky = mix( horizon, vec3( 0.25, 0.46, 0.75 ), smoothstep( 0.15, 0.78, reflected.y ) );
    float oblique = 1.0 - clamp( abs( dot( eye, wallNormal ) ), 0.0, 1.0 );
    float coating = fcModern * ( shop ? 0.35 : 1.0 );
    float veil = ( 0.053 + 0.16 * coating + 0.24 * oblique * oblique * oblique ) * ( 1.0 - fcNight );
    // High floors look over the roofs across the street and mirror more of the sky than low ones.
    float above = clamp( ( vFcBuildingWorld.y - vFcBuilding.y ) / 150.0, 0.0, 1.0 );
    veil += tower * ( 0.05 + 0.17 * above + 0.20 * oblique * oblique ) * ( 1.0 - fcNight );
    vec3 stockTint = mix( vec3( 1.0 ), glassTint * 10.0, 0.48 * coating );
    // Broad patches of sky stay coherent across floors. Small variations between
    // panes fade with the grid before they can sparkle at a distance.
    float skyLight = 0.72 + 0.49 * fcNoise( reflected.xz * 8.0 + reflected.y * 3.0 );
    float transmission = 1.0 + ( tone - 0.5 ) * mix( ( 1.0 - far ) * 0.16, 0.42, settled );
    fcDayReflection = sky * stockTint * mix( 0.22, skyLight, skyline ) * transmission * veil;
    glass *= 1.0 - min( 0.82, veil * 2.35 );
    // Steel warehouse lights, painted double-hung sash, slender deco transoms and
    // contemporary curtain-wall divisions share the same source column/floor rhythm.
    vec2 pane = ( f - win.xz ) / max( win.yw - win.xz, vec2( 0.05 ) );
    vec2 paneFw = fw / max( win.yw - win.xz, vec2( 0.05 ) );
    float mullion = 0.0;
    if ( fcCharacter > 0.5 && far < 0.99 ) {
      // Storefronts keep a broad display pane and an upper transom. Upper floors get
      // property-specific double-hung, divided-light, steel, or picture sash.
      float code = shop ? 57.0 : mix( 21.0, floor( vFcFrontage.w * 255.0 + 0.5 ), fcHasFinish );
      float bottomCols = 1.0 + mod( code, 4.0 );
      float upperCols = 1.0 + mod( floor( code / 4.0 ), 4.0 );
      float meeting = mod( floor( code / 16.0 ), 4.0 );
      float railY = meeting < 1.5 ? 0.48 : ( meeting < 2.5 ? 0.68 : 0.80 );
      float cols = meeting > 0.5 && pane.y > railY ? upperCols : bottomCols;
      float bar = floor( pane.x * cols + 0.5 );
      float width = mix( 0.011, 0.019, fcHome );
      if ( bar > 0.5 && bar < cols - 0.5 ) mullion = fcLine( bar / cols, pane.x, width, paneFw.x );
      if ( meeting > 0.5 ) mullion = max( mullion, fcLine( railY, pane.y, width * 1.2, paneFw.y ) );
      if ( mod( floor( code / 64.0 ), 2.0 ) > 0.5 )
        mullion = max( mullion, fcLine( ( 1.0 + railY ) * 0.5, pane.y, width, paneFw.y ) );
      if ( code > 127.5 ) mullion = max( mullion, fcLine( railY * 0.5, pane.y, width, paneFw.y ) );
      mullion *= ( 1.0 - far ) * fcArchitectureDetail;
      glass = mix( glass, frameColor, mullion );
    }
    fcWin *= 1.0 - mullion;
    fcLit *= 1.0 - mullion;
    fcFrameMetal = fcModern * max( frame, mullion * w );
    diffuseColor.rgb = mix( diffuseColor.rgb, glass, w * 0.94 );
    fcRelief += ( -w * 0.035 + frame * 0.007 + sill * 0.014 + mullion * w * 0.006 ) * ( 1.0 - far );
  }
  if ( fcCharacter > 0.5 && fcArchitectureDetail > 0.001 ) {
    if ( vFcFacade.w < 0.5 ) {
      float localY = vFcBuildingWorld.y - vFcBuilding.y;
      float floorY = mod( max( localY, 0.0 ), fcBaseGrid.y );
      float course = fcBand( 0.0, mix( 0.10, 0.18, fcDeco ), floorY, fcPixelM );
      float grouped = fcBaseGrid.x * ( 2.0 + step( 0.55, fcSeed ) );
      float bayX = mod( vFcUv.x, grouped );
      float pier = fcBand( 0.0, 0.15 + fcDeco * 0.08, bayX, fcPixelM );
      float top = vFcBuilding.z - localY;
      float cornice = fcBand( 0.0, 0.38 + fcStone * 0.18, top, fcPixelM );
      float plinth = fcBand( 0.0, 0.65, localY, fcPixelM );
      float ornament = max( course * ( fcStone * 0.55 + fcDeco * 0.8 + fcHome * 0.25 ), pier * ( fcStone * 0.3 + fcDeco * 0.75 ) );
      ornament = max( ornament, cornice * ( fcStone + fcDeco + fcHome * 0.5 ) );
      ornament *= fcArchitectureDetail;
      diffuseColor.rgb = mix( diffuseColor.rgb, fcTrimColor, clamp( ornament, 0.0, 1.0 ) );
      diffuseColor.rgb *= 1.0 - plinth * fcArchitectureDetail * ( 0.10 + fcBrick * 0.1 );
      // Some low residential facades are clapboard; others retain smooth painted stucco.
#ifndef FC_FACADE_KIT
      if ( fcHome > 0.5 && fcSeed > 0.55 && vFcBuilding.z / fcBaseGrid.y < 3.9 ) {
        float lap = fcBand( 0.0, 0.014, mod( max( localY, 0.0 ), 0.20 ), fcPixelM );
        diffuseColor.rgb *= 1.0 - lap * fcArchitectureDetail * ( 1.0 - fcWin ) * 0.09;
        fcRelief -= lap * fcArchitectureDetail * ( 1.0 - fcWin ) * 0.002;
      }
#endif
      fcRelief += ornament * 0.012;
      fcWin *= 1.0 - clamp( ornament, 0.0, 1.0 );
      fcLit *= 1.0 - clamp( ornament, 0.0, 1.0 );
    } else {
      // Roof expansion joints and muted gravel patches complement the actual roof equipment.
      vec2 roof = ( vFcUv + fcSeed * 11.0 ) / 3.2;
      vec2 edge = min( fract( roof ), 1.0 - fract( roof ) );
      vec2 filterWidth = max( fwidth( roof ), vec2( 0.0001 ) );
      float joint = 1.0 - smoothstep( 0.003, 0.003 + filterWidth.x, edge.x )
                        * smoothstep( 0.003, 0.003 + filterWidth.y, edge.y );
      float fcRoofPatchTone = fcHash( floor( roof ) + fcSeed * 31.0 );
      diffuseColor.rgb *= 1.0 + fcArchitectureDetail * ( ( fcRoofPatchTone - 0.5 ) * 0.055 - joint * 0.08 );
      fcRelief -= joint * fcArchitectureDetail * 0.004;
    }
  }
#ifdef FC_FACADE_KIT
  // Tileable wall set chosen by parcel family, in wall metres (u along the wall, v above the
  // base). Albedo / its mean keeps the parcel palette; two fetches, skipped on glass and far away.
  int fcKitIx = fcKitLayerFor( fcFamily, fcSeed, vFcBuilding.z / fcBaseGrid.y );
  vec4 fcKitSpec = fcKitLayer[ fcKitIx ];
  vec2 fcKitUv = vFcUv / fcKitSpec.w + vec2( fract( fcSeed * 7.13 ), 0.0 );
  vec2 fcKitDx = dFdx( fcKitUv ), fcKitDy = dFdy( fcKitUv );
  vec3 fcKitPx = dFdx( vFcBuildingWorld ), fcKitPy = dFdy( vFcBuildingWorld );
  vec2 fcKitUx = dFdx( vFcUv ), fcKitUy = dFdy( vFcUv );
  float fcKitDet = fcKitUx.x * fcKitUy.y - fcKitUx.y * fcKitUy.x;
  vec3 fcKitAlongU = abs( fcKitDet ) > 1e-9 ? ( fcKitPx * fcKitUy.y - fcKitPy * fcKitUx.y ) / fcKitDet : vec3( 1.0, 0.0, 0.0 );
  float fcKitWeight = fcCharacter * ( 1.0 - step( 0.5, vFcFacade.w ) ) * ( 1.0 - smoothstep( 0.22, 0.45, fcPixelM ) );
  float fcKitWall = 0.0;
  vec3 fcKitNormal = vec3( 0.0, 0.0, 1.0 );
  float fcKitRough = roughness;
  if ( fcKitWeight > 0.001 && fcWin < 0.995 ) {
    vec3 layerUv = vec3( fcKitUv, float( fcKitIx ) );
    vec3 kitAlbedo = textureGrad( fcKitAlbedo, layerUv, fcKitDx, fcKitDy ).rgb;
    vec3 kitDetail = textureGrad( fcKitDetail, layerUv, fcKitDx, fcKitDy ).rgb;
    fcKitWall = fcKitWeight * ( 1.0 - fcWin );
    diffuseColor.rgb *= mix( vec3( 1.0 ), clamp( kitAlbedo / fcKitSpec.xyz, vec3( 0.2 ), vec3( 2.5 ) ), fcKitWall );
    vec2 kitN = kitDetail.xy * 2.0 - 1.0;
    fcKitNormal = vec3( kitN * fcKitWall, sqrt( max( 1.0 - dot( kitN, kitN ), 0.0 ) ) );
    fcKitRough = kitDetail.z;
  }
#endif
`;

const RELIEF_NORMAL_PARS = /* glsl */ `
vec3 fcReliefNormal( vec3 positionView, vec3 surfaceNormal, float height ) {
  vec3 px = dFdx( positionView ), py = dFdy( positionView );
  vec3 n = normalize( surfaceNormal );
  vec3 rx = cross( py, n ), ry = cross( n, px );
  float determinant = dot( px, rx );
  if ( abs( determinant ) < 1e-12 ) return n;
  vec3 gradient = sign( determinant ) * ( dFdx( height ) * rx + dFdy( height ) * ry );
  return normalize( abs( determinant ) * n - gradient );
}
`;

const BUILDING_ROUGHNESS = /* glsl */ `
#ifdef FC_FACADE_KIT
  roughnessFactor = mix( roughnessFactor, fcKitRough, fcKitWall );
#endif
  roughnessFactor = mix( roughnessFactor, mix( 0.13, 0.25, fcGlassVariation ), fcWin );
  roughnessFactor = mix( roughnessFactor, 0.32, fcFrameMetal );
`;

/** Facade-kit wall normal (facade-textures.ts defines FC_FACADE_KIT): tangent = wall +u, bitangent = world up. */
const BUILDING_KIT_NORMAL = /* glsl */ `
#ifdef FC_FACADE_KIT
  if ( fcKitWall > 0.001 ) {
    vec3 kitT = mat3( viewMatrix ) * fcKitAlongU;
    kitT -= normal * dot( normal, kitT );
    kitT /= max( length( kitT ), 0.00001 );
    vec3 kitB = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );
    kitB -= normal * dot( normal, kitB ) + kitT * dot( kitT, kitB );
    kitB /= max( length( kitB ), 0.00001 );
    normal = normalize( kitT * fcKitNormal.x + kitB * fcKitNormal.y + normal * max( fcKitNormal.z, 0.2 ) );
  }
#endif
`;

const BUILDING_EMISSIVE = /* glsl */ `
  totalEmissiveRadiance += fcDayReflection * fcWin;
  totalEmissiveRadiance += fcLightCol * fcLit * fcNight * 1.1;
`;

function patchBuildingShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  injectUniforms(shader);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${BUILDING_VERTEX_PARS}`)
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vFcUv = uv;\n  vFcFacade = _facade;\n  vFcBuilding = _building;\n  vFcFrontage = _frontage;\n  vFcGround = _ground.x * 25.5;")
    .replace("#include <project_vertex>", "#include <project_vertex>\n  vFcBuildingWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${BUILDING_FRAGMENT_PARS}\n${RELIEF_NORMAL_PARS}`)
    .replace("#include <color_fragment>", `#include <color_fragment>\n${BUILDING_FRAGMENT}`)
    .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${BUILDING_ROUGHNESS}`)
    .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n  metalnessFactor = max( metalnessFactor, fcFrameMetal * 0.55 );")
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${BUILDING_EMISSIVE}`)
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n  normal = fcReliefNormal( -vViewPosition, normal, fcRelief );\n${BUILDING_KIT_NORMAL}`);
}

/** Metre-scaled surface detail. High frequencies fade before becoming shimmering pixels. */
const GRAIN_PARS = /* glsl */ `
varying vec3 vFcWorld;
uniform float fcWet;
float fcRand( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float fcN( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fcRand( i ), fcRand( i + vec2( 1.0, 0.0 ) ), u.x ),
              mix( fcRand( i + vec2( 0.0, 1.0 ) ), fcRand( i + 1.0 ), u.x ), u.y );
}
`;

/**
 * Rain on the ground (weather.ts sets fcWet): it darkens and turns glossy, patchily as it
 * dries. After every roughness patch (scanned surfaces included), before the lighting reads it.
 */
const WET_FRAGMENT = /* glsl */ `
  {
    float fcWetAmt = fcWet * mix( 0.7, 1.0, fcN( fcP * 0.23 ) );
    diffuseColor.rgb *= 1.0 - 0.32 * fcWetAmt;
    roughnessFactor = mix( roughnessFactor, 0.14, 0.85 * fcWetAmt );
  }
  #include <lights_physical_fragment>`;

function patchGrainShader(amount: number, scale: number, road = false) {
  const detail = road ? /* glsl */ `
  // Aggregate, old repairs and sparse hairline cracks; painted lines remain clean and legible.
  float fcAsphalt = 1.0 - smoothstep( 0.22, 0.5, max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) );
  vec2 warped = ( fcP + vec2( fcN( fcP * 0.21 ), fcN( fcP * 0.21 + 31.7 ) ) * 1.7 ) * 0.19;
  vec2 wf = fract( warped ), wa = vec2( max( 0.25 * fcPixelM, 0.0001 ) );
  vec2 we = min( wf, 1.0 - wf );
  float crack = ( 1.0 - smoothstep( 0.001, 0.0025 + max( wa.x, wa.y ), min( we.x, we.y ) ) )
              * step( 0.7, fcRand( floor( warped ) ) ) * smoothstep( 0.28, 0.65, fcN( fcP * 0.7 ) );
  crack *= 1.0 - smoothstep( 0.035, 0.12, max( wa.x, wa.y ) );
  diffuseColor.rgb *= 1.0 + fcAsphalt * ( fcFine * 0.12 * fcFineVisible - crack * 0.24 );
  fcRelief += fcAsphalt * ( fcFine * 0.0012 * fcFineVisible - crack * 0.002 );
  fcSurfaceRoughness = mix( 0.78, 0.92, fcN( fcP * 0.32 ) );
  ` : /* glsl */ `
  // The tiles store city land between the sidewalk and the walls as one dark olive grey (0.29, 0.298,
  // 0.231). Beside the pale sidewalk that read as mint-green paving: show it as weathered concrete.
  float fcLot = 1.0 - smoothstep( 0.02, 0.06, length( diffuseColor.rgb / max( diffuseColor.g, 0.001 ) * 0.298 - vec3( 0.29, 0.298, 0.231 ) ) );
  fcLot *= smoothstep( 0.2, 0.25, diffuseColor.g ) * ( 1.0 - smoothstep( 0.35, 0.4, diffuseColor.g ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.47, 1.36, 1.55 ), fcLot );
  // Paving joints only on neutral pavement. Park and dirt vertex colours keep their own surface.
  float fcRange = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) - min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
  float fcPaved = 1.0 - smoothstep( 0.035, 0.12, fcRange );
  // Sunlit city concrete is a warm grey. Warm neutral pavement a few percent (luminance +1 %).
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.045, 1.005, 0.94 ), fcPaved );
  vec2 slab = fcP / vec2( 1.5, 2.0 );
  slab.x += mod( floor( slab.y ), 2.0 ) * 0.5;
  vec2 sf = fract( slab ), sa = max( fwidth( slab ), vec2( 0.0001 ) );
  vec2 se = min( sf, 1.0 - sf );
  float joint = 1.0 - smoothstep( 0.002, 0.004 + sa.x, se.x ) * smoothstep( 0.002, 0.004 + sa.y, se.y );
  float slabVisible = 1.0 - smoothstep( 0.15, 0.6, max( sa.x, sa.y ) );
  float slabTone = ( fcRand( floor( slab ) ) - 0.5 ) * 0.07;
  // The concrete scan is joint-free, so plazas, pier aprons and inner walks get their paving
  // joints here: 1.5 x 2.0 m running-bond slabs, each with its own tone and (surface-textures.ts)
  // its own patch of the scan, so no two neighbours repeat.
  float fcSlabJoints = 1.0;
  diffuseColor.rgb *= 1.0 + fcPaved * slabVisible * fcSlabJoints * ( slabTone - joint * 0.12 ) + fcFine * 0.065 * fcFineVisible;
  fcRelief += fcPaved * slabVisible * ( fcFine * 0.0007 - fcSlabJoints * joint * 0.003 );
  fcSurfaceRoughness = mix( 0.87, 0.98, fcN( fcP * 0.75 ) );
  `;
  return (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    injectUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFcWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vFcWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${GRAIN_PARS}\n${RELIEF_NORMAL_PARS}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
  vec2 fcP = vFcWorld.xz;
  float fcPixelM = max( length( dFdx( vViewPosition ) ), length( dFdy( vViewPosition ) ) );
  float fcFineVisible = 1.0 - smoothstep( 0.012, 0.055, fcPixelM );
  float fcFine = fcN( fcP * 48.0 ) - 0.5;
  float fcG = fcN( fcP * ${scale.toFixed(3)} ) * 0.6 + fcN( fcP * ${(scale * 7.3).toFixed(3)} ) * 0.4;
  diffuseColor.rgb *= 1.0 + ( fcG - 0.5 ) * ${amount.toFixed(3)};
  float fcRelief = 0.0;
  float fcSurfaceRoughness = roughness;
  ${detail}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = min( roughnessFactor, fcSurfaceRoughness );")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n  normal = fcReliefNormal( -vViewPosition, normal, fcRelief );")
      .replace("#include <lights_physical_fragment>", WET_FRAGMENT);
  };
}

// Road ribbons that carry TEXCOORD_0 = (0 at the left kerb .. 1 at the right kerb, metres
// along the edge), as the pipeline writes them: kerb strips and dashed lines are drawn from
// the UVs, since such tiles have no marking geometry.
const ROAD_UV_FRAGMENT = (freeway: boolean): string => /* glsl */ `
  {
    vec2 ruv = vFcRoadUv;
    // Metres per unit of u (the ribbon's width) from screen-space derivatives: solve
    // dP = P_u du + P_v dv for P_u. Clamped, since it is noisy at grazing angles.
    // (from the camera: at 5 km from the origin a world position has steps of half a millimetre, and the
    // width came out so noisy that every line drawn from it had a torn edge)
    vec3 dpx = dFdx( vViewPosition );
    vec3 dpy = dFdy( vViewPosition );
    vec2 dux = dFdx( ruv );
    vec2 duy = dFdy( ruv );
    float det = dux.x * duy.y - duy.x * dux.y;
    float widthM = abs( det ) > 1e-9 ? length( ( dpx * duy.y - dpy * dux.y ) / det ) : 12.0;
    widthM = clamp( widthM, 4.0, 60.0 );
    float fu = fwidth( ruv.x ) * 0.8 + 1e-4;
    float kerbU = 0.35 / widthM;
    float kerb = 1.0 - smoothstep( kerbU - fu, kerbU + fu, min( ruv.x, 1.0 - ruv.x ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.25, 0.245, 0.235 ), kerb * 0.85 );
    float dash = step( fract( ruv.y / ${freeway ? "12.0" : "9.0"} ), 0.42 );
    float halfU = 0.07 / widthM;
    float line = 0.0;
    ${
      freeway
        ? "for ( int k = 1; k < 3; k++ ) { float c = float( k ) / 3.0; line = max( line, 1.0 - smoothstep( halfU, halfU + fu, abs( ruv.x - c ) ) ); }"
        : "line = widthM > 7.0 ? 1.0 - smoothstep( halfU, halfU + fu, abs( ruv.x - 0.5 ) ) : 0.0;"
    }
    float far = smoothstep( 0.02, 0.06, fu );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.72, 0.71, 0.66 ), line * dash * ( 1.0 - far ) );
  }
`;

function patchRoadUvShader(freeway: boolean) {
  const grain = patchGrainShader(0.10, 0.35, true);
  return (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    grain(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFcRoadUv;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vFcRoadUv = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFcRoadUv;")
      .replace("#include <color_fragment>", `#include <color_fragment>\n${ROAD_UV_FRAGMENT(freeway)}`);
  };
}

export interface SharedMaterials {
  building: THREE.MeshStandardMaterial;
  /** For building meshes shipped without normals (flat shading from screen derivatives). */
  buildingFlat: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  road: THREE.MeshStandardMaterial;
  /** Road and freeway ribbons with kerb-to-kerb UVs (pipeline tiles). */
  roadUv: THREE.MeshStandardMaterial;
  freewayUv: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  lampPole: THREE.MeshStandardMaterial;
  lampHead: THREE.MeshStandardMaterial;
  /** Every shared material, for disposal. */
  all: THREE.Material[];
}

function roadMaterial(name: string, patch: (s: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  // Baked road ribbons omit NORMAL. Derive the road plane from its triangles
  // before applying scanned normals and environment reflections.
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true, name });
  m.onBeforeCompile = patch;
  m.customProgramCacheKey = () => `${name}:v2`;
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -2;
  return m;
}

export function createSharedMaterials(): SharedMaterials {
  installFog();
  const building = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0, name: "fc:building" });
  Object.assign(building, { defaultAttributeValues: { _facade: [0, 0, 0, 1], _building: [-1, 0, 0, -1], _frontage: [0, 0, 0, 0] } });
  building.onBeforeCompile = patchBuildingShader;
  building.customProgramCacheKey = () => "fc:building:v12";
  const buildingFlat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0, flatShading: true, name: "fc:building-flat" });
  Object.assign(buildingFlat, { defaultAttributeValues: { _facade: [0, 0, 0, 1], _building: [-1, 0, 0, -1], _frontage: [0, 0, 0, 0] } });
  buildingFlat.onBeforeCompile = patchBuildingShader;
  buildingFlat.customProgramCacheKey = () => "fc:building:v12";

  const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0, name: "fc:ground" });
  ground.onBeforeCompile = patchGrainShader(0.12, 0.16);
  ground.customProgramCacheKey = () => "fc:ground:v3";

  const road = roadMaterial("fc:road", patchGrainShader(0.10, 0.35, true));
  const roadUv = roadMaterial("fc:road-uv", patchRoadUvShader(false));
  const freewayUv = roadMaterial("fc:freeway-uv", patchRoadUvShader(true));

  const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true, name: "fc:foliage" });
  const lampPole = new THREE.MeshStandardMaterial({ color: 0xdbdfda, vertexColors: true, roughness: 0.4, metalness: 0.51, name: "fc:lamp-pole" });
  const lampHead = new THREE.MeshStandardMaterial({ color: 0xfff4dd, vertexColors: true, roughness: 0.24, metalness: 0.12, emissive: 0xffb466, emissiveIntensity: 0, name: "fc:lamp-head" });
  return {
    building,
    buildingFlat,
    ground,
    road,
    roadUv,
    freewayUv,
    foliage,
    lampPole,
    lampHead,
    all: [building, buildingFlat, ground, road, roadUv, freewayUv, foliage, lampPole, lampHead],
  };
}

export type TileLayer = "building" | "ground" | "road" | "freeway" | "foliage";

/**
 * Which layer a mesh in a tile glb belongs to, from its material name or its node name
 * ("buildings", "ground"/"terrain", "roads"/"streets", "freeways", "foliage"/"trees").
 * Tiles from this repo's dev-city builder and from the pipeline both use these names.
 */
export function tileLayer(materialName: string, nodeName: string): TileLayer | null {
  for (const n of [materialName.toLowerCase(), nodeName.toLowerCase()]) {
    if (/^buildings?(?![a-z])/.test(n)) return "building";
    if (/^(ground|terrain)(?![a-z])/.test(n)) return "ground";
    if (/^(freeways?|ramps?)(?![a-z])/.test(n)) return "freeway";
    if (/^(roads?|streets?)(?![a-z])/.test(n)) return "road";
    if (/^(foliage|trees?)(?![a-z])/.test(n)) return "foliage";
  }
  return null;
}

/** The shared material for a tile mesh of a given layer, chosen by what its geometry carries. */
export function materialFor(m: SharedMaterials, layer: TileLayer, geo: { hasNormals: boolean; hasUv: boolean }): THREE.Material {
  switch (layer) {
    case "building":
      return geo.hasNormals ? m.building : m.buildingFlat;
    case "ground":
      return m.ground;
    case "road":
      return geo.hasUv ? m.roadUv : m.road;
    case "freeway":
      return geo.hasUv ? m.freewayUv : m.road;
    case "foliage":
      return m.foliage;
  }
}
