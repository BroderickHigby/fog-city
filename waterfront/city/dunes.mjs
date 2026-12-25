// The dunes of Ocean Beach: mats of ice plant, green, orange and red together, with bare sand between them (photo of
// the Great Highway, 2026-12-24: median about sRGB 119 122 76, dunes redder, 134 106 68, sand 153 155 137). Until then
// the ground cover drew them as mown lawn, and the strip between the two roads as concrete.
/** The middle between the Great Highway's two roads, north to south: [x, z] (world metres, from roads.json). */
export const GREAT_HIGHWAY = Object.freeze([[-10354, 2520], [-10315, 2880], [-10275, 3140], [-10269, 3280], [-10276, 3480], [-9958, 6580], [-9957, 6720], [-9983, 6880], [-9988, 6960], [-9977, 7100], [-9961, 7200], [-9929, 7500], [-9911, 7560], [-9890, 7600], [-9862, 7640], [-9822, 7680], [-9754, 7720], [-9695, 7760]]);
/** East of the road the strip to the lower road runs between these distances from the road's middle, for these z (m). */
export const STRIP = Object.freeze({ from: 13, to: 31, z0: 3540, z1: 6640 });

const f = (v) => v.toFixed(4);
const line = () => {
  const [first, ...rest] = GREAT_HIGHWAY;
  let at = first, glsl = f(first[0]);
  for (const p of rest) { glsl = `${glsl} + ${f((p[0] - at[0]) / (p[1] - at[1]))} * clamp( z - ${f(at[1])}, 0.0, ${f(p[1] - at[1])} )`; at = p; }
  return glsl;
};
/** x of the road's middle at z, as the shader has it. */
export const highwayX = (z) => GREAT_HIGHWAY.slice(1).reduce((x, p, i) => { const a = GREAT_HIGHWAY[i]; return x + (p[0] - a[0]) / (p[1] - a[1]) * Math.min(p[1] - a[1], Math.max(0, z - a[1])); }, GREAT_HIGHWAY[0][0]);

/** fcDuneMask(xz): x the dunes west of the road, y the strip east of it. fcDunes(...): their colour. Uses fcCoverNoise. */
export const DUNES_GLSL = /* glsl */ `
float fcHighwayX( float z ) { return ${line()}; }
vec2 fcDuneMask( vec2 p ) {
  if ( p.x > -9560.0 || p.x < -10700.0 || p.y < 2520.0 || p.y > 7800.0 ) return vec2( 0.0 );
  float d = p.x - fcHighwayX( p.y ), along = smoothstep( 2520.0, 2590.0, p.y ) * ( 1.0 - smoothstep( 7700.0, 7790.0, p.y ) );
  return vec2( ( 1.0 - smoothstep( -12.0, -11.0, d ) ) * along,
    smoothstep( ${f(STRIP.from - 1)}, ${f(STRIP.from)}, d ) * ( 1.0 - smoothstep( ${f(STRIP.to)}, ${f(STRIP.to + 1)}, d ) ) * step( ${f(STRIP.z0)}, p.y ) * step( p.y, ${f(STRIP.z1)} ) );
}
vec3 fcDunes( vec2 p, float redder, float pixelM ) {
  float mats = fcCoverNoise( p * 0.13 ) * 0.5 + fcCoverNoise( p * 0.41 + 5.0 ) * 0.32 + fcCoverNoise( p * 1.7 + 9.0 ) * 0.18;
  float tone = fcCoverNoise( p * 0.23 + 21.0 ) * 0.6 + fcCoverNoise( p * 0.9 + 3.0 ) * 0.4;
  float leaf = ( 1.0 - smoothstep( 0.03, 0.18, pixelM ) ) * ( fcCoverNoise( p * 11.0 ) - 0.5 ) + ( 1.0 - smoothstep( 0.1, 0.6, pixelM ) ) * 0.7 * ( fcCoverNoise( p * 3.7 ) - 0.5 );
  vec3 plant = mix( vec3( 0.105, 0.128, 0.044 ), vec3( 0.225, 0.150, 0.056 ), smoothstep( 0.36, 0.62, tone + 0.10 * redder ) );
  plant = mix( plant, vec3( 0.200, 0.066, 0.038 ), 0.6 * smoothstep( 0.60, 0.80, tone + 0.12 * redder + 0.12 * leaf ) );
  plant = mix( plant, vec3( 0.200, 0.220, 0.135 ), 0.8 * smoothstep( 0.66, 0.78, fcCoverNoise( p * 0.31 + 40.0 ) ) ); // gray-green scrub
  plant *= vec3( 0.66, 0.60, 0.50 ) * ( 1.0 + 1.1 * leaf ); // to the photo's average, in the game's light
  vec3 sand = vec3( 0.270, 0.245, 0.180 ) * ( 0.90 + 0.2 * fcCoverNoise( p * 0.7 ) + 0.10 * leaf );
  return mix( sand, plant, smoothstep( 0.31, 0.39, mats + 0.06 * leaf ) );
}
`;
