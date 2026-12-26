// The yard in front of Fort Point is old asphalt: vertices with this exact color get stone grain, repaved
// rectangles with tar seams and oil marks in place of the salt and stains.
export const YARD_ASPHALT = '#6f706c';
// Flat concrete by the sea: salt bloom, water stains and grit, from noise in world meters. No texture.
const linear = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const YARD = [1, 3, 5].map((i) => linear(parseInt(YARD_ASPHALT.slice(i, i + 2), 16)).toFixed(5)).join(', ');
const PARS = /* glsl */ `
varying vec3 vShoreWorld;
varying float vShoreUp;
float shoreHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float shoreNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( shoreHash( i ), shoreHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( shoreHash( i + vec2( 0.0, 1.0 ) ), shoreHash( i + 1.0 ), f.x ), f.y );
}`;
const FRAGMENT = /* glsl */ `#include <color_fragment>
  {
    vec2 p = vShoreWorld.xz;
    float up = smoothstep( 0.7, 0.95, vShoreUp ), pixelM = length( fwidth( p ) );
    float broad = shoreNoise( p * 0.33 ), patches = shoreNoise( p * 1.3 + 7.0 );
    float grit = mix( 0.5, shoreNoise( p * 34.0 ), 1.0 - smoothstep( 0.01, 0.05, pixelM ) );
    float stain = smoothstep( 0.52, 0.78, broad * 0.6 + patches * 0.4 );
    float bloom = smoothstep( 0.6, 0.85, shoreNoise( p * 0.7 + 31.0 ) );
    vec3 aged = diffuseColor.rgb * ( 0.8 + 0.28 * patches ) * ( 0.84 + 0.32 * grit );
    aged *= mix( vec3( 1.0 ), vec3( 0.66, 0.64, 0.6 ), stain );
    aged *= 1.0 + 0.16 * bloom;
    vec3 off = abs( vColor.rgb - vec3( ${YARD} ) );
    if ( max( off.r, max( off.g, off.b ) ) < 0.008 ) {
      vec2 lot = vec2( p.x * 0.82 + p.y * 0.57, p.y * 0.82 - p.x * 0.57 ), tile = floor( lot / vec2( 9.0, 5.5 ) );
      float pick = shoreHash( tile + 3.0 );
      vec2 size = vec2( 1.4, 0.9 ) + vec2( 2.2, 1.2 ) * shoreHash( tile + 11.0 );
      vec2 away = abs( lot - ( tile + 0.5 ) * vec2( 9.0, 5.5 ) ) - size;
      float inside = step( 0.55, pick ) * ( 1.0 - smoothstep( -pixelM, pixelM, max( away.x, away.y ) ) );
      float seam = step( 0.55, pick ) * ( 1.0 - smoothstep( 0.03, 0.05 + pixelM, abs( max( away.x, away.y ) ) ) ) * ( 1.0 - smoothstep( 0.05, 0.25, pixelM ) );
      float crackle = abs( shoreNoise( p * 0.55 + shoreNoise( p * 2.1 ) * 0.5 ) - 0.5 );
      float crack = ( 1.0 - smoothstep( 0.0015, 0.005 + pixelM * 0.15, crackle ) ) * ( 1.0 - smoothstep( 0.02, 0.12, pixelM ) );
      float speck = mix( 0.5, shoreNoise( p * 90.0 ), 1.0 - smoothstep( 0.004, 0.02, pixelM ) );
      float oil = smoothstep( 0.74, 0.9, shoreNoise( p * 0.9 + 53.0 ) );
      aged = diffuseColor.rgb * ( 0.9 + 0.2 * broad ) * ( 0.9 + 0.2 * grit ) * ( 0.78 + 0.44 * speck );
      aged *= mix( 1.0, 0.74, inside ) * mix( 1.0, 0.45, max( seam, crack * 0.8 ) ) * mix( 1.0, 0.72, oil );
    }
    diffuseColor.rgb = mix( diffuseColor.rgb, aged, up );
  }`;

/** Patch a MeshStandardMaterial that draws vertex-colored concrete. Returns it. */
export function ageConcrete(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShoreWorld;\nvarying float vShoreUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vShoreWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vShoreUp = normalize( mat3( modelMatrix ) * normal ).y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <color_fragment>', FRAGMENT);
  };
  material.customProgramCacheKey = () => 'wf:aged-concrete:v2';
  return material;
}
