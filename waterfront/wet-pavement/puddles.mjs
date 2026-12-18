// One lattice for the painted water and the wheel contacts. Transcendental GPU
// hashes can disagree with JavaScript by entire puddles across a city-sized map.
import { puddleField, smoothstep, wetMasks } from '../../src/render/road-water.ts';

export function puddleHash(x, z) {
  let bits = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return ((bits ^ (bits >>> 16)) >>> 8) / 16777216;
}

// Keep the upper 24 bits: the conversion to a highp float is exact on both sides.
export const puddleHashGLSL = `float fcWpHash( vec2 p ) {
  uvec2 cell = uvec2( ivec2( p ) );
  uint h = (cell.x * 0x9e3779b1u) ^ (cell.y * 0x85ebca77u);
  h = (h ^ (h >> 16u)) * 0x7feb352du;
  h = (h ^ (h >> 15u)) * 0x846ca68bu;
  return float( (h ^ (h >> 16u)) >> 8u ) / 16777216.0;
}`;

export function standingWater(x, z, wet) {
  return wetMasks(puddleField(x, z, 0, puddleHash), wet).puddle;
}

export function asphaltCoverage(r, g, b) {
  const top = Math.max(r, g, b);
  const chroma = (top - Math.min(r, g, b)) / Math.max(top, 0.001);
  return (1 - smoothstep(0.12, 0.19, top)) * (1 - smoothstep(0.25, 0.5, chroma));
}
