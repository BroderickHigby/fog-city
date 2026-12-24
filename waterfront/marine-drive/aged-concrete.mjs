// Flat concrete by the sea: salt bloom, water stains and grit, from noise in world meters. No texture.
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
  material.customProgramCacheKey = () => 'wf:aged-concrete:v1';
  return material;
}
