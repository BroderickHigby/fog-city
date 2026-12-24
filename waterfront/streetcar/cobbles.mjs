// Stone paving between and beside the streetcar rails, as on the real Embarcadero: courses of small gray
// granite blocks across the track, in running bond, inside a concrete edge. Drawn from the trackway's own
// meters (track-view.js puts them in uv, zero on every other part), so it bends with the rails. No texture.
import {LAYOUT,SPEC} from './layout.mjs';

/** One block: across the track, along it, and the joint around it, in meters. */
export const BLOCK=Object.freeze({across:.21,along:.115,joint:.012,edge:.34});
const f=(v)=>Number(v).toFixed(4);

const PARS=/* glsl */`
varying vec2 vLane;
float laneHash( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1137 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x * 7.13 + p.y ); }`;
const FRAGMENT=/* glsl */`#include <color_fragment>
  if ( vLane.x < -1.0 ) {
    float edgeM = min( vLane.x - ${f(LAYOUT.sb-1.62)}, ${f(SPEC.slabEast)} - vLane.x );
    vec2 pixel = max( fwidth( vLane ), vec2( 0.0005 ) );
    float row = floor( vLane.y / ${f(BLOCK.along)} );
    vec2 at = vec2( vLane.x / ${f(BLOCK.across)} + 0.5 * mod( row, 2.0 ), vLane.y / ${f(BLOCK.along)} );
    vec2 cell = floor( at ), inM = ( 0.5 - abs( fract( at ) - 0.5 ) ) * vec2( ${f(BLOCK.across)}, ${f(BLOCK.along)} );
    // Each stone keeps its shade until it is smaller than a pixel, and its joints a little less far.
    float stones = 1.0 - smoothstep( 0.04, 0.11, max( pixel.x * 0.5, pixel.y ) );
    vec2 solid = smoothstep( vec2( ${f(BLOCK.joint*.35)} ) - pixel * 0.5, vec2( ${f(BLOCK.joint)} ) + pixel * 0.5, inM );
    float gaps = 1.0 - smoothstep( 0.015, 0.07, max( pixel.x * 0.5, pixel.y ) );
    float shade = mix( 0.94, 0.7 + 0.48 * laneHash( cell ), stones );
    float joint = mix( 0.86, mix( 0.42, 1.0, solid.x * solid.y ), gaps );
    float warm = laneHash( cell + 17.0 ) - 0.5;
    vec3 stone = diffuseColor.rgb * shade * joint * mix( vec3( 1.0 ), vec3( 1.0 + 0.1 * warm, 1.0, 1.0 - 0.12 * warm ), stones );
    diffuseColor.rgb = mix( diffuseColor.rgb, stone, smoothstep( ${f(BLOCK.edge)} - pixel.x, ${f(BLOCK.edge)} + pixel.x, edgeM ) );
  }`;

/** Patch the track material. Returns it. */
export function paveTrackway(material){
  material.onBeforeCompile=(shader)=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec2 vLane;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\n  vLane = uv;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>\n${PARS}`)
      .replace('#include <color_fragment>',FRAGMENT);
  };
  material.customProgramCacheKey=()=>'wf:trackway-stones:v1';
  return material;
}
