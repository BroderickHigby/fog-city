// Ocean Beach and Baker Beach in the city's own ground shaders (city/ground-cover.js): dry and wet sand, dunes under grass and ice plant.
// No mesh, no picture of its own (it reads the cover's scrub and blades scans), no draw call; ground outside the beach's box leaves at the first test.
import { BAKER_BOUNDS, BAKER_FOOT, BANK_EAST, BOUNDS, DUNES, EDGE, ROAD_M } from './plan.mjs';
import { grassNoiseGLSL } from '../../src/render/grass-noise.ts';

const f = (v) => v.toFixed(2);
/** A line x(z) as a sum of clamps, the same as plan.mjs lineAt. */
export const lineGLSL = (nodes) => [f(nodes[0][1]), ...nodes.slice(1).map(([z, x], i) => `${((x - nodes[i][1]) / (z - nodes[i][0])).toFixed(6)} * clamp( z - ${f(nodes[i][0])}, 0.0, ${f(z - nodes[i][0])} )`)].join('\n    + ');

export const OCEAN_BEACH_GLSL = /* glsl */ `
${grassNoiseGLSL('fcOb')}
float fcObEdge( float z ) { return ${lineGLSL(EDGE)}; }
float fcObBaker( float z ) { return ${lineGLSL(BAKER_FOOT)}; }
bool fcObAtBaker( vec2 p ) { return p.x > ${f(BAKER_BOUNDS[0])} && p.x < ${f(BAKER_BOUNDS[2])} && p.y > ${f(BAKER_BOUNDS[1])} && p.y < ${f(BAKER_BOUNDS[3])}; }
float fcObBankEast( float z ) { return ${lineGLSL(BANK_EAST)}; }
/** x: how much is beach or dune; y: the planted bank's share (plan.mjs cover). */
vec2 fcOceanBeach( vec3 p ) {
  if ( fcObAtBaker( p.xz ) ) {
    float w = 3.0 * ( fcObNoise( p.xz * 0.23 ) - 0.5 );
    return vec2( smoothstep( -12.0, -9.0, fcObBaker( p.z ) - p.x + w ) * ( 1.0 - smoothstep( 3.9, 5.6, p.y + w * 0.5 ) ) * smoothstep( -1645.0, -1610.0, p.z ) * ( 1.0 - smoothstep( 620.0, 655.0, p.z ) ), 0.0 );
  }
  if ( p.x > ${f(BOUNDS[2])} || p.x < ${f(BOUNDS[0])} || p.z < ${f(BOUNDS[1])} || p.z > ${f(BOUNDS[3])} ) return vec2( 0.0 );
  float d = fcObEdge( p.z ) - p.x;
  if ( d < -90.0 ) return vec2( 0.0 );
  float wob = 3.0 * ( fcObNoise( p.xz * 0.23 ) - 0.5 );
  float ends = smoothstep( 2090.0, 2130.0, p.z ) * ( 1.0 - smoothstep( 9840.0, 9890.0, p.z ) ), cliffs = smoothstep( 7520.0, 7640.0, p.z );
  float beach = smoothstep( -0.5, 1.5, d + wob * cliffs + 8.0 * cliffs ) * ( 1.0 - cliffs * smoothstep( 4.2, 6.4, p.y + wob * 0.5 ) ) * ends;
  float bank = smoothstep( ${f(ROAD_M - 1)}, ${f(ROAD_M)}, -d ) * ( 1.0 - smoothstep( -1.0, 0.0, p.x - fcObBankEast( p.z ) ) ) * smoothstep( 3520.0, 3532.0, p.z ) * ( 1.0 - smoothstep( 6625.0, 6637.0, p.z ) );
  return vec2( max( beach, bank ), bank );
}
/** Fort Funston's cliffs behind the beach, and the Presidio's behind Baker Beach: scrub with bare sandstone where it is steep (its bluff share). */
float fcCoastBluff( vec3 p, float beach ) {
  if ( fcObAtBaker( p.xz ) ) return smoothstep( -1645.0, -1600.0, p.z ) * ( 1.0 - smoothstep( 600.0, 655.0, p.z ) ) * ( 1.0 - beach ) * ( 1.0 - smoothstep( 70.0, 150.0, p.x - fcObBaker( p.z ) ) );
  if ( p.x > ${f(BOUNDS[2])} || p.x < ${f(BOUNDS[0])} || p.z < 7520.0 || p.z > ${f(BOUNDS[3])} ) return 0.0;
  return smoothstep( 7520.0, 7640.0, p.z ) * ( 1.0 - beach ) * ( 1.0 - smoothstep( 50.0, 110.0, p.x - fcObEdge( p.z ) ) );
}
/** The ground's color there; wet: how wet the sand is, for its shine. px: metres a pixel; n: the ground's normal. */
vec3 fcOceanBeachGround( vec3 p, vec3 n, float px, float bank, out float wet ) {
  float fine = 1.0 - smoothstep( 0.03, 0.14, px ), mid = 1.0 - smoothstep( 0.25, 1.2, px );
  float broad = fcObNoise( p.xz * 0.043 + 3.1 ), patch1 = fcObNoise( p.xz * 0.17 + 7.3 );
  // The cover's scans at two scales (their mean is about .135 and .5): stems, litter and pockets up close.
  vec3 weights = vec3( 0.3, 0.6, 0.1 );
  float scanA = dot( texture2D( fcCoverScrub, p.xz * ( 1.0 / 3.1 ) ).rgb, weights ) / 0.135, scanB = dot( texture2D( fcCoverScrub, vec2( p.z, -p.x ) * ( 1.0 / 7.7 ) ).rgb, weights ) / 0.135;
  float scan = clamp( 0.6 * scanA + 0.4 * scanB, 0.3, 2.0 ), stems = ( texture2D( fcCoverBlades, p.xz * ( 1.0 / 1.15 ) ).b * 1.99 - 1.0 ) * ( 1.0 - smoothstep( 0.02, 0.12, px ) );
  float lumps = mix( 0.5, fcObNoise( p.xz * 1.3 + 2.0 ), mid ), grit = mix( 0.5, fcObNoise( p.xz * 9.0 ), fine );
  // Dry sand is pale and gray, trodden into small hollows; below the tide line it is dark, smooth and wet.
  float tide = p.y + 0.5 * ( fcObNoise( vec2( p.x * 0.02, p.z * 0.035 ) ) - 0.5 ) + 0.16 * ( patch1 - 0.5 );
  wet = 1.0 - smoothstep( 0.55, 1.15, tide );
  vec3 dry = mix( vec3( 0.31, 0.262, 0.185 ), vec3( 0.375, 0.325, 0.24 ), broad ) * ( 0.86 + 0.2 * lumps + 0.1 * grit ) * ( 0.87 + 0.13 * scan );
  // Feet and wind: shallow dents a foot across, each with a lit and a shaded side.
  vec2 dent = p.xz * 2.7 + 1.4 * vec2( lumps, broad );
  dry *= 1.0 + 0.42 * fine * ( fcObNoise( dent ) - fcObNoise( dent + vec2( 0.34, -0.3 ) ) );
  float wrack = smoothstep( 0.1, 0.0, abs( tide - 1.35 ) ) * smoothstep( 0.52, 0.72, mix( 0.5, fcObNoise( p.xz * vec2( 1.1, 0.5 ) + 31.0 ), mid ) );
  vec3 color = mix( mix( dry, vec3( 0.06, 0.05, 0.036 ), 0.6 * wrack ), vec3( 0.12, 0.103, 0.078 ) * ( 0.94 + 0.12 * lumps ), wet );
  float high = smoothstep( 4.4, 7.4, p.y + 3.2 * ( broad - 0.5 ) ), hollow = smoothstep( 0.38, 0.56, 0.62 * broad + 0.38 * patch1 );
  float grown = max( high * hollow, bank * ( 0.35 + 0.65 * hollow ) ) * smoothstep( ${f(DUNES[0])}, ${f(DUNES[0] + 60)}, p.z ) * ( 1.0 - smoothstep( ${f(DUNES[1] - 80)}, ${f(DUNES[1])}, p.z ) );
  if ( grown > 0.0 ) {
    float dryer = smoothstep( 0.3, 0.75, fcObNoise( p.xz * 0.11 + 21.0 ) ), tuft = mix( 0.5, fcObNoise( p.xz * 2.6 + 5.0 ), mid );
    vec3 grass = mix( vec3( 0.112, 0.124, 0.058 ), vec3( 0.205, 0.172, 0.088 ), dryer ) * ( 0.7 + 0.6 * tuft ) * ( 0.35 + 0.65 * scan ) * ( 1.0 + 0.6 * stems );
    // Mats of ice plant: dark green, red where they are old.
    float mat1 = smoothstep( 0.6, 0.68, 0.7 * fcObNoise( p.xz * 0.075 + 40.0 ) + 0.3 * lumps );
    vec3 ice = mix( vec3( 0.05, 0.078, 0.028 ), vec3( 0.11, 0.066, 0.034 ), 0.75 * smoothstep( 0.4, 0.85, 0.55 * fcObNoise( p.xz * 0.31 + 12.0 ) + 0.45 * fcObNoise( p.xz * 1.9 + 3.0 ) ) ) * ( 0.7 + 0.6 * tuft ) * ( 0.4 + 0.6 * scan );
    grass = mix( grass, ice, mat1 );
    // Between the clumps the sand shows.
    color = mix( color, grass, smoothstep( 0.2, 0.62, grown + 0.5 * ( tuft - 0.5 ) + 0.25 * ( lumps - 0.5 ) + 0.16 * ( scan - 1.0 ) ) );
  }
  float shade = clamp( dot( n, normalize( vec3( -0.55, 0.62, -0.56 ) ) ) / 0.62, 0.45, 1.3 );
  return color * mix( 1.0, shade, 0.4 );
}
`;
