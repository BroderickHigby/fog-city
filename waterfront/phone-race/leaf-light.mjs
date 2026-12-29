// The light on leaves, worked out at the corners of a leaf card and not in every pixel. A crown is lit as one round volume,
// so its light changes slowly over a card, and a tree draws every pixel three to four times. What stays in the pixel: the
// leaf picture, the shadow of the street, the color curve of the camera and the mist.
// The sums are those of the leaf look (src/render/leaf-look.ts) with the plain light of looks/even-light.mjs.
import * as T from 'three';

const WRAP = .6, BACK = .8, BACK_TINT = 'vec3( 1.12, 1.22, .5 )'; // (light around the edge, light through the leaf: leafLook's numbers)
const SKY_TINT = 'vec3( 1.42, 1.5, 1.68 )', DUST = .036; // (more sky in the shade; what a leaf throws back without coloring it)

/** The sky formula that evenLight() put into three's light, or null when it is off (`?even=0`). */
export function skyText(chunk = T.ShaderChunk.envmap_physical_pars_fragment) {
  const from = chunk.indexOf('vec3 evenSky( vec3 n )'), to = chunk.indexOf('\n}', from);
  return from < 0 || to < 0 ? null : chunk.slice(from, to + 2);
}

const vertexLight = /* glsl */ `
{
  vec3 n = normalize( transformedNormal ), sun = directionalLights[ 0 ].direction;
  float nl = dot( n, sun ), edge = max( pow2( .5 * nl + .5 ) - saturate( nl ), 0. ), behind = saturate( dot( normalize( mvPosition.xyz ), sun ) );
  vLeafSun.rgb = RECIPROCAL_PI * directionalLights[ 0 ].color * ( .95 * saturate( nl ) + ${WRAP} * edge + ${BACK} * ( .5 * saturate( - nl ) + .6 * pow4( behind ) ) * ${BACK_TINT} );
  vec3 sky = evenSky( transformNormalByInverseViewMatrix( n, viewMatrix ) ) * envMapIntensity;
  float up = .5 * dot( n, hemisphereLights[ 0 ].direction ) + .5;
  vLeafSky.rgb = ${SKY_TINT} * ( .96 * RECIPROCAL_PI * ( ambientLightColor + mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, up ) ) + ${1 - DUST} * sky ) + .3 * RECIPROCAL_PI * hemisphereLights[ 0 ].skyColor;
  vLeafSky.a = ${DUST} * 1.5 * dot( sky, vec3( .3333 ) );
  vLeafSun.a = 1. - exp( - fogDensity * fogDensity * mvPosition.z * mvPosition.z );
}`;

/** The leaf's fragment shader around the kit's picture reads (`reads`: varyings and fcLayer). */
const pixel = (reads) => /* glsl */ `
#define STANDARD
uniform vec3 diffuse; uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <alphatest_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
uniform vec3 fogColor;
varying vec4 vLeafSun, vLeafSky;
${reads}
void main() {
  vec4 diffuseColor = vec4( diffuse, opacity );
  vec4 fcTint = vColor; fcTint.rgb *= fcTint.rgb * ( fcTint.rgb * .305306011 + .682171111 ) + .012522878;
  diffuseColor *= fcTint * fcLayer( floor( vFcMat.x * 255. + .5 ), fcLevel() );
  #include <alphatest_fragment>
  float lit = 1.;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow sunShadow = directionalLightShadows[ 0 ];
    if ( receiveShadow ) lit = getShadow( directionalShadowMap[ 0 ], sunShadow.shadowMapSize, sunShadow.shadowIntensity, sunShadow.shadowBias, sunShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
  #endif
  gl_FragColor = vec4( diffuseColor.rgb * ( vLeafSun.rgb * lit + vLeafSky.rgb ) + vLeafSky.a, diffuseColor.a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, vLeafSun.a );
}`;

/** Give a leaf material its light at the corners, once it is matte and the sky formula is there. `reads`: the shader text for its pictures. */
export function cornerLight(material, reads) {
  const before = material.onBeforeCompile, name = material.customProgramCacheKey.bind(material), ready = () => 'MATTE' in (material.defines ?? {}) && skyText() !== null;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    if (!ready()) return;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', () => `#include <common>\n#include <lights_pars_begin>\nuniform float envMapIntensity, fogDensity; varying vec4 vLeafSun, vLeafSky;\n${skyText()}`)
      .replace('#include <fog_vertex>', () => `#include <fog_vertex>${vertexLight}`);
    if (!shader.vertexShader.includes('vLeafSun.rgb')) throw new Error('three.js changed its vertex shader: leaves');
    shader.fragmentShader = pixel(reads);
  };
  material.customProgramCacheKey = () => name() + (ready() ? '|corners' : '');
  return material;
}
