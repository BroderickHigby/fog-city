import { toLocal } from '../../src/geo/project.ts';

// The ground's scans and photographs look straight down, so on a steep face one of their pixels covers
// meters of rock and reads as a smear. The bluffs of the Presidio shore get their look from the side
// instead: the same scrub scan projected level, dry grass and soil, serpentine where the face is steepest
// and coyote brush in clumps. A shape keeps its size on any slope. No new texture, no extra draw.
// Install it after installNearCover (city/ground-cover.js), whose two scans it reads.
const PARS = /* glsl */ `
uniform vec4 fcSteepArea;
// rgb and a height in meters. p: along the face and up it; rocky: 0 on a bank .. 1 on a cliff.
vec4 fcSteepFace( vec2 p, float rocky, float pixelM ) {
  float fine = 1.0 - smoothstep( 0.02, 0.12, pixelM ), mid = 1.0 - smoothstep( 0.035, 0.2, pixelM );
  vec3 scan = texture2D( fcCoverScrub, p * 0.21 ).rgb, wide = texture2D( fcCoverScrub, mat2( 0.8, -0.6, 0.6, 0.8 ) * p * 0.047 + 0.31 ).rgb;
  float lit = dot( scan, vec3( 0.3, 0.6, 0.1 ) ) / 0.129, broad = dot( wide, vec3( 0.3, 0.6, 0.1 ) ) / 0.129;
  float grain = clamp( 0.3 + 0.7 * lit, 0.35, 1.9 ) * clamp( 0.45 + 0.55 * broad, 0.6, 1.5 );
  float leaf = texture2D( fcCoverBlades, p * 0.43 ).b * 1.99;
  // Runnels lead down the face; the beds of rock lie a little off level.
  float runnel = fcCoverNoise( vec2( p.x * 0.55 + 0.8 * fcCoverNoise( p * 0.2 ), p.y * 0.07 ) );
  float bed = fcCoverNoise( vec2( p.x * 0.09 + p.y * 0.12, p.y * 0.8 + 1.3 * fcCoverNoise( p * 0.13 ) ) );
  float patches = fcCoverNoise( p * 0.075 + 41.0 ) * 0.6 + fcCoverNoise( p * 0.31 + 7.0 ) * 0.4;
  float rock = smoothstep( 0.62, 0.78, patches * 0.62 + broad * 0.12 + rocky * 0.32 );
  vec3 soil = mix( vec3( 0.13, 0.095, 0.055 ), vec3( 0.235, 0.18, 0.105 ), runnel );
  vec3 dry = vec3( 0.215, 0.185, 0.078 ) * ( 0.8 + 0.4 * patches );
  vec3 stone = mix( vec3( 0.105, 0.112, 0.092 ), vec3( 0.235, 0.228, 0.185 ), bed );
  vec3 face = mix( soil, dry, smoothstep( 0.36, 0.6, fcCoverNoise( p * 0.23 + 3.0 ) + 0.18 * ( leaf - 1.0 ) ) );
  face = mix( face, stone, rock * 0.85 ) * grain;
  float clump = fcCoverNoise( p * 0.27 + 23.0 ) * 0.5 + fcCoverNoise( p * 0.83 + 3.0 ) * 0.3 + fcCoverNoise( p * 2.6 ) * 0.2;
  float brush = smoothstep( 0.42, 0.55, clump + 0.03 * ( leaf - 1.0 ) * fine - rock * 0.15 );
  // Each bush is lighter on its crown and dark where it meets the next one.
  float crown = smoothstep( 0.46, 0.74, clump );
  vec3 green = mix( vec3( 0.026, 0.043, 0.014 ), vec3( 0.088, 0.118, 0.036 ), crown ) * mix( 1.0, 0.35 + 0.65 * leaf, 0.35 + 0.65 * fine ) * clamp( 0.5 + 0.5 * lit, 0.6, 1.5 );
  float foot = smoothstep( 0.36, 0.46, clump ) * ( 1.0 - brush );
  face = mix( face * ( 1.0 - 0.4 * foot ), green, brush );
  return vec4( face, ( mix( bed * 0.25 * rock + runnel * 0.2, 0.12 + crown * 0.8, brush ) + ( lit - 1.0 ) * 0.03 * fine ) * mid );
}
`;
const FRAGMENT = /* glsl */ `{
  vec2 steepUv = ( vFcWorld.xz - fcSteepArea.xy ) / fcSteepArea.zw;
  vec3 steepN = ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz;
  if ( all( greaterThan( steepUv, vec2( 0.0 ) ) ) && all( lessThan( steepUv, vec2( 1.0 ) ) ) && dot( steepN, steepN ) > 1e-6 ) {
    steepN = normalize( steepN );
    float border = smoothstep( 0.0, 0.025, min( min( steepUv.x, 1.0 - steepUv.x ), min( steepUv.y, 1.0 - steepUv.y ) ) );
    // From 21 degrees; whole from 33.
    float steep = border * smoothstep( 0.935, 0.84, abs( steepN.y ) );
    if ( steep > 0.01 ) {
      vec2 side = pow( abs( steepN.xz ) + 1e-4, vec2( 4.0 ) );
      side /= side.x + side.y;
      float pixelM = length( fwidth( vFcWorld ) ) * 0.7, rocky = smoothstep( 0.84, 0.62, abs( steepN.y ) );
      // One height scale for all slopes: about 1:1 on a 42 degree bank.
      vec4 face = vec4( 0.0 );
      if ( side.x > 0.02 ) face += fcSteepFace( vec2( vFcWorld.z, vFcWorld.y * 1.5 ), rocky, pixelM ) * side.x;
      if ( side.y > 0.02 ) face += fcSteepFace( vec2( vFcWorld.x + 211.0, vFcWorld.y * 1.5 ), rocky, pixelM ) * side.y;
      diffuseColor.rgb = mix( diffuseColor.rgb, face.rgb, steep );
      // Paving joints and grass blades below the face are gone with it.
      normal = normalize( mix( normal, normalize( vNormal ), steep ) );
      normal = fcReliefNormal( -vViewPosition, normal, face.a * 0.4 * steep );
      roughnessFactor = mix( roughnessFactor, 0.97, steep );
    }
    // The low strip outside the seawall is beach, wet and dark at the waterline, not paving.
    float beach = border * ( 1.0 - steep ) * ( 1.0 - smoothstep( 1.7, 3.0, vFcWorld.y + 1.2 * fcCoverNoise( vFcWorld.xz * 0.22 ) ) );
    if ( beach > 0.01 ) {
      vec2 p = vFcWorld.xz;
      float dryM = smoothstep( 0.35, 1.7, vFcWorld.y + 0.5 * fcCoverNoise( p * 0.4 + 3.0 ) );
      float grains = 0.72 + 0.28 * texture2D( fcCoverBlades, p * 0.9 ).b * 1.99, cobble = fcCoverNoise( p * 2.1 ) * 0.5 + fcCoverNoise( p * 0.5 ) * 0.5;
      vec3 shore = mix( vec3( 0.105, 0.09, 0.068 ), vec3( 0.32, 0.262, 0.185 ), dryM ) * grains;
      shore = mix( shore, vec3( 0.07, 0.072, 0.062 ) * ( 0.7 + cobble ), smoothstep( 0.56, 0.7, cobble ) * 0.8 );
      diffuseColor.rgb = mix( diffuseColor.rgb, shore, beach );
      normal = normalize( mix( normal, normalize( vNormal ), beach ) );
      roughnessFactor = mix( roughnessFactor, mix( 0.45, 0.95, dryM ), beach );
    }
  }
}
#include <emissivemap_fragment>`;

/** Lat/long corners of the shore bluffs, Baker Beach to Crissy Field. */
export const STEEP_AREA = Object.freeze({ south: 37.7905, north: 37.8125, west: -122.486, east: -122.4655 });

/** Steep faces of the city ground drawn from the side. Computers only: Low keeps the plain ground. */
export function installSteepGround(material) {
  const a = toLocal(STEEP_AREA.north, STEEP_AREA.west), b = toLocal(STEEP_AREA.south, STEEP_AREA.east);
  const area = { value: { x: a.x, y: a.z, z: b.x - a.x, w: b.z - a.z, isVector4: true } };
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    if (!shader.fragmentShader.includes('fcCoverScrub')) return;
    shader.uniforms.fcSteepArea = area;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', () => `${PARS}\nvoid main() {`)
      .replace('#include <emissivemap_fragment>', () => FRAGMENT);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:steep-ground:v1`;
  material.needsUpdate = true;
}
