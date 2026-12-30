// How light falls on a street wall (src/render/materials.ts), in the wall's own shader.
//
// Deep windows: the glass sits behind the wall face, so an oblique look shows one side of the opening, lit when it
// faces the sun, and the upper edge throws its shadow on the glass. The roof edge and the sills shade the wall
// under them, and the wall darkens where it meets the sidewalk.
//
// Glass: the panes reflect the sky that is up there now (art/sky.js), not one fixed blue, and more of it at a
// flat angle.
//
// Arithmetic on values the shader already has: no picture, no draw, no vertex data. Not installed at Low (phones).
// ?wallLight=0 leaves it out.
import { Vector3, Vector4 } from 'three';
import { SKY_FUNCS } from '../art/sky.js';

/** Metres the glass stands behind the wall face: stone, deco, brick, houses, curtain wall; then a wall of no known kind. */
export const DEPTHS = Object.freeze([0.32, 0.28, 0.24, 0.13, 0.12, 0.16]);
/** The street's own light on a wall in shade, against the sky's: red, green, blue. About the same brightness. */
export const BOUNCE = Object.freeze([1.25, 1.01, 0.73]);
/** Metres the roof edge and the sills stand out. */
export const EAVE = 0.42, SILL = 0.1;

const SKY_NAMES = Object.freeze(['uSunDir', 'uSunTint', 'uZenith', 'uMid', 'uHorizon', 'uHorizonSun', 'uHaze', 'uHazeSun', 'uSkyShape', 'uGlow']);
const uniforms = Object.fromEntries(SKY_NAMES.map((name) => [name, { value: name === 'uSkyShape' || name === 'uGlow' ? new Vector4() : new Vector3() }]));
uniforms.uWallSky = { value: 0 }; // 1 when a sky is bound

/** The live sky's uniforms (the 'atmosphere-sky' material's). The values are shared, so weather fades carry over. */
export function bindWallSky(sky) {
  const ok = !!sky && SKY_NAMES.every((name) => sky[name]?.value);
  if (ok) for (const name of SKY_NAMES) uniforms[name].value = sky[name].value;
  uniforms.uWallSky.value = ok ? 1 : 0;
  return ok;
}

const SKY_BASE = SKY_FUNCS.slice(0, SKY_FUNCS.indexOf('// The colour of the air itself'));
if (!SKY_BASE.includes('vec3 fcSkyBase(')) throw new Error('wall-light: the sky function moved');

const PARS = /* glsl */ `
${SKY_NAMES.map((name) => `uniform ${name === 'uSkyShape' || name === 'uGlow' ? 'vec4' : 'vec3'} ${name};`).join('\n')}
uniform float uWallSky;
${SKY_BASE}`;

/** For other glass that mirrors the live sky (city/one-market.mjs): `fcSkyBase( dir )` holds where `uWallSky` is 1. */
export const LIVE_SKY = Object.freeze({ pars: PARS, uniforms });

const DECLARE = /* glsl */ `
  float fcJamb = 0.0, fcSunIn = 1.0, fcFillIn = 1.0;
  vec2 fcGlassF = vec2( 0.0 );
  vec3 fcJambN = vec3( 0.0, 1.0, 0.0 );
  vec3 fcBare = vec3( 1.0 );`;

// After the window's own coverage: f 0..1 in its cell, win the opening, cell metres, w coverage.
const RECESS = /* glsl */ `
    fcGlassF = f;
    fcBare = diffuseColor.rgb;
    {
      vec3 rx3 = dFdx( vFcBuildingWorld ), ry3 = dFdy( vFcBuildingWorld );
      vec2 ru = dFdx( vFcUv ), rv = dFdy( vFcUv );
      float rdet = ru.x * rv.y - ru.y * rv.x;
      vec3 rT = abs( rdet ) > 1e-9 ? normalize( ( rx3 * rv.y - ry3 * ru.y ) / rdet ) : vec3( 1.0, 0.0, 0.0 );
      vec3 rEye = normalize( cameraPosition - vFcBuildingWorld ), rN = normalize( cross( rx3, ry3 ) );
      if ( dot( rN, rEye ) < 0.0 ) rN = -rN;
      float deep = fcCharacter < 0.5 ? ${DEPTHS[5].toFixed(3)} : fcStone * ${DEPTHS[0].toFixed(3)} + fcDeco * ${DEPTHS[1].toFixed(3)} + fcBrick * ${DEPTHS[2].toFixed(3)} + fcHome * ${DEPTHS[3].toFixed(3)} + fcModern * ${DEPTHS[4].toFixed(3)};
      if ( shop ) deep = max( deep, 0.3 );
      // Gone before it is finer than a pixel.
      float near = ( 1.0 - smoothstep( deep * 0.6, deep * 1.8, fcPixelM ) ) * floorMask * ( 1.0 - far );
      if ( near > 0.001 ) {
        vec2 sight = clamp( vec2( dot( rEye, rT ), rEye.y ) / max( dot( rEye, rN ), 0.18 ), vec2( -4.0 ), vec2( 4.0 ) );
        vec2 back = f - sight * deep / cell;
        float open = fcOpening( back, win, fw * 0.75, cell, arch );
        fcJamb = clamp( w * ( 1.0 - open ), 0.0, 1.0 ) * near;
        fcGlassF = mix( f, clamp( back, win.xz, win.yw ), near );
        // The look meets the side whose edge it crosses first.
        vec2 past = max( win.xz - back, back - win.yw ) * cell / max( abs( sight ), vec2( 0.001 ) );
        fcJambN = past.x > past.y ? rT * ( back.x < win.x ? 1.0 : -1.0 ) : vec3( 0.0, back.y < win.z ? 1.0 : -1.0, 0.0 );
        float sunN = dot( uSunDir, rN );
        if ( sunN > 0.01 ) {
          vec2 slant = clamp( vec2( dot( uSunDir, rT ), uSunDir.y ) / sunN, vec2( -6.0 ), vec2( 6.0 ) );
          vec2 soft = fw + 0.03 / cell;
          fcSunIn = mix( 1.0, fcOpening( back + slant * deep / cell, win, soft, cell, 0.0 ), w * ( 1.0 - fcJamb ) * near );
          // A sill's shadow on the wall below it.
          vec2 under = f + slant * ${SILL.toFixed(2)} / cell;
          float shade = fcBand( win.x - 0.1 / cell.x, win.y + 0.1 / cell.x, under.x, fw.x ) * step( f.y, win.z ) * smoothstep( win.z - 0.16 / cell.y - fw.y, win.z - 0.16 / cell.y + fw.y, under.y );
          fcSunIn *= 1.0 - shade * near * ( 1.0 - w ) * ( 1.0 - smoothstep( 0.7, 0.95, fcGlaze ) );
        }
        // Less sky reaches the sides of a deep opening.
        fcFillIn = 1.0 - 0.45 * fcJamb;
      }
    }`;

const JAMB = /* glsl */ `
    fcWin *= 1.0 - fcJamb;
    fcLit *= 1.0 - fcJamb;
    fcFrameMetal *= 1.0 - fcJamb;
    diffuseColor.rgb = mix( diffuseColor.rgb, glass, w * 0.94 );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( fcBare, fcTrimColor, 0.35 * fcCharacter ), fcJamb );`;

const WALL = /* glsl */ `
  if ( vFcFacade.w < 0.5 ) {
    vec3 wN = normalize( cross( dFdx( vFcBuildingWorld ), dFdy( vFcBuildingWorld ) ) );
    if ( dot( wN, cameraPosition - vFcBuildingWorld ) < 0.0 ) wN = -wN;
    float under = vFcBuilding.z - ( vFcBuildingWorld.y - vFcBuilding.y ), sunN = dot( uSunDir, wN );
    float seen = 1.0 - smoothstep( 0.25, 0.9, fcPixelM );
    if ( sunN > 0.01 && under > 0.0 ) {
      float reach = min( ${EAVE.toFixed(2)} * uSunDir.y / sunN, 3.0 );
      fcSunIn *= 1.0 - fcCharacter * ( 1.0 - fcModern ) * seen * step( 0.45, under ) * ( 1.0 - smoothstep( 0.45 + reach, 0.45 + reach + fcPixelM + 0.05, under ) );
    }
    float up = max( vFcUv.y - vFcGround, 0.0 );
    fcFillIn *= 1.0 - 0.32 * exp( -up / 0.55 ) * seen;
    fcFillIn *= 1.0 - 0.3 * fcCharacter * ( 1.0 - fcModern ) * seen * step( 0.45, under ) * exp( -max( under - 0.45, 0.0 ) / 0.5 );
  }
`;

const NORMAL = '#include <clearcoat_normal_fragment_begin>', LIGHTS = '#include <lights_fragment_end>', ROUGH = '#include <roughnessmap_fragment>';
const EDITS = [
  ['#include <common>', `#include <common>\n${PARS}`],
  ['#include <color_fragment>', `#include <color_fragment>${DECLARE}`],
  ['    fcWin = w;\n', `    fcWin = w;\n${RECESS}\n`],
  ['    vec2 pane = ( f - win.xz )', '    vec2 pane = ( fcGlassF - win.xz )'],
  ['    diffuseColor.rgb = mix( diffuseColor.rgb, glass, w * 0.94 );', JAMB],
  // The room's light on the glass stays; the sky it mirrors is the live one.
  ['    vec3 sky = mix( horizon, vec3( 0.25, 0.46, 0.75 ), smoothstep( 0.15, 0.78, reflected.y ) );',
    `    vec3 sky = mix( horizon, vec3( 0.25, 0.46, 0.75 ), smoothstep( 0.15, 0.78, reflected.y ) );
    if ( uWallSky > 0.5 ) {
      sky = min( fcSkyBase( normalize( vec3( reflected.x, max( reflected.y, 0.03 ), reflected.z ) ) ), vec3( 4.0 ) );
      // Real panes are a little grey, and the low ones mirror the pale fronts across the street.
      sky = mix( dot( sky, vec3( 0.2126, 0.7152, 0.0722 ) ) * vec3( 1.06, 1.0, 0.93 ), sky, 0.12 + 0.4 * skyline );
    }`],
  ['    float veil = ( 0.053 + 0.16 * coating + 0.24 * oblique * oblique * oblique ) * ( 1.0 - fcNight );',
    `    float veil = ( 0.053 + 0.16 * coating + 0.24 * oblique * oblique * oblique ) * ( 1.0 - fcNight );
    if ( uWallSky > 0.5 ) veil = 0.10 + 0.13 * coating + 0.45 * oblique * oblique * oblique * oblique;`],
  [ROUGH, `${WALL}${ROUGH}`],
  [NORMAL, `if ( fcJamb > 0.001 ) normal = normalize( mix( normal, mat3( viewMatrix ) * fcJambN, fcJamb ) );\n${NORMAL}`],
  [LIGHTS, `${LIGHTS}
  reflectedLight.directDiffuse *= fcSunIn;
  reflectedLight.directSpecular *= fcSunIn;
  reflectedLight.indirectDiffuse *= fcFillIn;
  if ( vFcFacade.w < 0.5 && uWallSky > 0.5 ) {
    // Half of what lights a wall in shade is the street and the sunlit fronts across it, not the blue sky: without
    // that warm half every paint turned to the same blue-gray. Only as strong as the sky is blue and the sun is up.
    float skyBlue = clamp( ( uZenith.b - uZenith.r ) / max( uZenith.b, 0.01 ), 0.0, 1.0 );
    reflectedLight.indirectDiffuse *= mix( vec3( 1.0 ), vec3( ${BOUNCE.join(', ')} ), skyBlue * smoothstep( 0.05, 0.3, uSunDir.y ) * ( 1.0 - fcNight ) );
  }`],
];

/** Light a building wall material (src/render/materials.ts). Call before the facade kit wraps it. */
export function installWallLight(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    let source = shader.fragmentShader;
    for (const [anchor, text] of EDITS) {
      if (source.split(anchor).length !== 2) throw new Error(`wall-light: expected one "${anchor.trim()}"`);
      source = source.replace(anchor, () => text);
    }
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = source;
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:wall-light-v1`;
}
