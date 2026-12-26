// The street across one cable car track: dark steel rails and slot, worn bright only where wheels and grips rub, in a
// band of concrete poured in bays (photos of Hyde Street). One flat band follows the track; the shader draws the
// strips on it by the distance from the slot, each edge one pixel soft, so far rails thin out and do not flicker.
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { GAUGE } from './route.mjs';

export const BAND_M = 1.14;
const ACROSS = [-BAND_M, -GAUGE / 2, 0, GAUGE / 2, BAND_M];

/** P: the route's path { xs, zs, s }; legs: [[first, last], ...] samples; height(x, z): the street's surface. */
export function trackBand(P, legs, height) {
  const position = [], normal = [], across = [], index = [];
  for (const [i0, i1] of legs) for (let i = i0; i <= i1; i++) {
    const a = Math.max(i0, i - 1), b = Math.min(i1, i + 1);
    const dx = P.xs[b] - P.xs[a], dz = P.zs[b] - P.zs[a], l = Math.hypot(dx, dz) || 1, at = position.length / 3;
    for (const o of ACROSS) {
      const x = P.xs[i] - dz / l * o, z = P.zs[i] + dx / l * o;
      position.push(x, height(x, z), z); normal.push(0, 1, 0); across.push(o, P.s[i]);
    }
    if (i > i0) for (let k = 0; k < ACROSS.length - 1; k++) {
      const p = at + k, q = p - ACROSS.length;
      index.push(q, p + 1, p, q, q + 1, p + 1); // faces up
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  g.setAttribute('across', new T.Float32BufferAttribute(across, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

const PARS = /* glsl */ `
varying vec2 vAcross;
varying vec3 vFcWorld;
uniform float fcWet;
// (the line is 7 km long: without the mod the products run out of digits and the grain turns into streaks)
float ccHash( vec2 p ) { p = mod( p, 251.0 ); p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float ccNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f *= f * ( 3.0 - 2.0 * f );
  return mix( mix( ccHash( i ), ccHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( ccHash( i + vec2( 0.0, 1.0 ) ), ccHash( i + 1.0 ), f.x ), f.y );
}
float ccStrip( float x, float a, float b, float px ) { return clamp( ( min( x + 0.5 * px, b ) - max( x - 0.5 * px, a ) ) / px, 0.0, 1.0 ); }`;
const COLOR = /* glsl */ `
  float ccPx = max( fwidth( vAcross.x ), 1e-4 ), ccAlong = max( fwidth( vAcross.y ), 1e-4 ), ccX = abs( vAcross.x ), ccG = ${(GAUGE / 2).toFixed(4)};
  // Bays 9 m long, each its own mix, with a tarred joint between them; grime along the rails and at the curbside edge.
  float ccBay = floor( vAcross.y / 9.0 ), ccNear = 1.0 - smoothstep( 0.02, 0.12, max( ccPx, ccAlong ) );
  vec3 ccCol = vec3( 0.150, 0.140, 0.122 ) * ( 0.86 + 0.28 * ccHash( vec2( ccBay, sign( vAcross.x ) + 3.0 ) ) );
  // Fine stone, turned so that its grid never lines up with the rails; oil and tire rubber drawn out along the track.
  vec2 ccP = mat2( 0.79, 0.61, -0.61, 0.79 ) * vAcross;
  float ccFine = 1.0 - smoothstep( 0.006, 0.03, max( ccPx, ccAlong ) );
  ccCol *= 1.0 + ccNear * 0.20 * ( ccNoise( ccP * 31.0 ) - 0.5 ) + ccFine * ( 0.42 * ( ccNoise( ccP * 83.0 ) - 0.5 ) + 0.22 * ( ccNoise( ccP.yx * 170.0 ) - 0.5 ) );
  float ccOil = smoothstep( 0.35, 0.85, ccNoise( vec2( vAcross.x * 5.0, vAcross.y * 0.33 ) ) ) * ( 0.5 + 0.5 * ccNoise( vec2( vAcross.x * 14.0, vAcross.y * 1.9 ) ) );
  float ccDrip = 1.0 - smoothstep( 0.02, 0.09, length( ( fract( ccP * 1.4 ) - 0.5 ) / 1.4 ) + 0.05 * ccNoise( ccP * 11.0 ) );
  ccCol *= ( 1.0 - 0.34 * ccOil ) * ( 1.0 - 0.4 * ccNear * ccDrip * step( 0.62, ccHash( floor( ccP * 1.4 ) + 9.0 ) ) );
  ccCol *= 1.0 - 0.30 * exp( - 14.0 * abs( ccX - ccG ) ) - 0.22 * exp( - 12.0 * ccX );
  ccCol *= 1.0 - 0.45 * ccStrip( fract( vAcross.y / 9.0 ) * 9.0, 0.0, 0.03, ccAlong );
  float ccGap = ccStrip( ccX, -0.014, 0.014, ccPx ) + ccStrip( ccX, ccG - 0.085, ccG - 0.040, ccPx );
  float ccSteel = ccStrip( ccX, 0.014, 0.105, ccPx ) + ccStrip( ccX, ccG - 0.040, ccG + 0.045, ccPx );
  float ccWorn = ccStrip( ccX, 0.014, 0.032, ccPx ) + ccStrip( ccX, ccG - 0.040, ccG - 0.012, ccPx );
  float ccSeam = ccStrip( ccX, ccG + 0.045, ccG + 0.058, ccPx ) + ccStrip( ccX, ${(BAND_M - 0.02).toFixed(3)}, ${(BAND_M + 0.1).toFixed(3)}, ccPx );
  ccCol = mix( ccCol, vec3( 0.070, 0.064, 0.056 ) * ( 0.8 + 0.5 * ccNoise( vAcross * vec2( 20.0, 1.6 ) ) ), ccSteel );
  // The worn strip is gray, not white, and dirt breaks its shine every few feet.
  float ccShine = 0.45 + 0.55 * smoothstep( 0.3, 0.75, ccNoise( vec2( vAcross.x * 60.0, vAcross.y * 0.7 ) ) );
  ccWorn *= ccShine;
  ccCol = mix( ccCol, vec3( 0.27, 0.265, 0.255 ), ccWorn );
  ccCol = mix( ccCol, vec3( 0.045 ), min( 1.0, ccSeam ) * 0.8 );
  ccCol = mix( ccCol, vec3( 0.008 ), min( 1.0, ccGap ) );
  diffuseColor.rgb = ccCol * ( 1.0 - 0.42 * fcWet );`;

export function trackBandMaterial() {
  const m = new T.MeshStandardMaterial({ name: 'cable-car-band', roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.fcWet = fcUniforms.fcWet;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 across;\nvarying vec2 vAcross;\nvarying vec3 vFcWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAcross = across;\n  vFcWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>' + PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>' + COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix( mix( roughnessFactor, 0.55, min( 1.0, ccSteel ) ), 0.3, min( 1.0, ccWorn ) ) * ( 1.0 - 0.6 * fcWet );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = 0.6 * min( 1.0, ccWorn );');
  };
  m.customProgramCacheKey = () => 'cable-car-band-v2';
  return m;
}
