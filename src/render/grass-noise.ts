// Stable value noise in ground metres. Hash the integer lattice directly.
// At the west edge of SF, fract(x * 123.34) loses all its fractional bits
// at blade scale and turns entire rows of the lawn into identical stripes.
export function grassNoiseGLSL(prefix: string): string {
  return /* glsl */ `
float ${prefix}Hash(vec2 cell) {
  uvec2 p = uvec2(ivec2(cell));
  uint h = (p.x * 0x27d4eb2du) ^ (p.y * 0x165667b1u);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu;
  return float(h ^ (h >> 13u)) * (1.0 / 4294967296.0);
}
float ${prefix}Noise(vec2 p) {
  vec2 i = floor(p), u = smoothstep(vec2(0.), vec2(1.), fract(p));
  return mix(mix(${prefix}Hash(i), ${prefix}Hash(i + vec2(1, 0)), u.x),
             mix(${prefix}Hash(i + vec2(0, 1)), ${prefix}Hash(i + 1.), u.x), u.y);
}
`;
}
