// The color of San Francisco's lawns, shared by every lawn shader: olive, not green. Read in photographs in sun:
// 130 136 80 on JFK Drive with dry patches of 128 123 79, 120 142 81 on a bank, 130 120 75 on the Alamo Square slope.
export const LAWN_OLIVE_GLSL = /* glsl */ `
/** Takes a green lawn color (linear) most of the way to the olive of the same lightness; earth and straw stay. dry: 0..1. */
vec3 lawnOlive( vec3 c, float dry ) {
  float isGreen = smoothstep( 1.0, 1.25, c.g / max( c.r, 1e-4 ) );
  vec3 olive = mix( vec3( 1.0, 1.05, 0.4 ), vec3( 1.14, 1.0, 0.42 ), dry );
  return mix( c, 1.12 * dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) * olive, 0.74 * isGreen );
}
`;
