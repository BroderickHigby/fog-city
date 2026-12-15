// The bank between the Lower Great Highway and the Great Highway, Irving Street to Judah Street.
//
// The pipeline's ground here is flat grey. Ground cover (ground-cover.js) greens a vertex of the 10 m
// ground lattice only when none of its triangles touches a road or a sidewalk, and this bank is a
// 17 m strip between two roads: every triangle on it touches one of them (28 of 28 vertices sampled
// on it had no vegetation tint, 2026-12-14). So the strip is marked in the ground shader instead,
// as Point Lobos is (point-lobos.mjs): no mask texture, no mesh, no draw call. Fragments outside
// the strip's box leave at the first test.
//
// Local frame: metres along DataSF c8509000 (the Lower Great Highway, Irving to Judah) from its
// Irving end, and metres west of its centre line. Its roadway ends 5.7 m west and the 3 m sidewalk
// zone the ground cover keeps for a collector ends 8.7 m west (src/render/roads.ts). The Great
// Highway's northbound roadway (c6436101) runs parallel, 38.2 to 38.3 m west on this block: its kerb
// is 30.9 m west and the back of its drawn walk (2.35 m, curbs.mjs) 28.5 m west. The bank climbs
// to that walk, so the cover runs up to 0.6 m short of it.
export const BANK = Object.freeze({
  /** c8509000's ends, world x/z (public/tiles/sf/roads.json). */
  a: Object.freeze([-10209.9, 3704.1]), b: Object.freeze([-10188.8, 3910.1]),
  /** Metres west of the centre line: nothing at `west[0]`, full by `west[1]`, fading from `west[2]`, nothing at `west[3]`. */
  west: Object.freeze([9.0, 9.6, 27.3, 27.9]),
  /** World z: nothing at `z[0]`, full by `z[1]`, fading from `z[2]`, nothing at `z[3]`. Clear of the Irving and Judah corners. */
  z: Object.freeze([3720, 3730, 3880, 3890]),
});

const length = Math.hypot(BANK.b[0] - BANK.a[0], BANK.b[1] - BANK.a[1]);
/** Unit vector toward the bank, across the road: west and a little south. */
export const BANK_WEST = Object.freeze([-(BANK.b[1] - BANK.a[1]) / length, (BANK.b[0] - BANK.a[0]) / length]);

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Metres west of c8509000's centre line at world (x, z). */
export function bankWest(x, z) {
  return (x - BANK.a[0]) * BANK_WEST[0] + (z - BANK.a[1]) * BANK_WEST[1];
}

/** How much of the bank's cover world (x, z) gets, 0..1 (the shader's own formula). */
export function bankCover(x, z) {
  const d = bankWest(x, z), { west, z: along } = BANK;
  return smoothstep(west[0], west[1], d) * (1 - smoothstep(west[2], west[3], d))
    * smoothstep(along[0], along[1], z) * (1 - smoothstep(along[2], along[3], z));
}

const f = (n) => n.toFixed(4);
const rgb = (c) => `vec3( ${c.map((v) => v.toFixed(3)).join(', ')} )`;
/** Linear colours: dune grass, low scrub (coyote brush, lupine) and the sand that shows between them. */
export const BANK_GRASS = Object.freeze([0.135, 0.175, 0.062]);
export const BANK_SCRUB = Object.freeze([0.052, 0.088, 0.036]);
export const BANK_SAND = Object.freeze([0.33, 0.28, 0.19]);

// Needs fcCoverNoise (ground-cover.js COVER_PARS) before it.
export const GREAT_HIGHWAY_BANK_GLSL = /* glsl */ `
float fcGreatHighwayBank( vec2 world ) {
  if ( world.y <= ${f(BANK.z[0])} || world.y >= ${f(BANK.z[3])} ) return 0.0;
  float d = dot( world - vec2( ${f(BANK.a[0])}, ${f(BANK.a[1])} ), vec2( ${BANK_WEST[0].toFixed(6)}, ${BANK_WEST[1].toFixed(6)} ) );
  if ( d <= ${f(BANK.west[0])} || d >= ${f(BANK.west[3])} ) return 0.0;
  return smoothstep( ${f(BANK.west[0])}, ${f(BANK.west[1])}, d ) * ( 1.0 - smoothstep( ${f(BANK.west[2])}, ${f(BANK.west[3])}, d ) )
    * smoothstep( ${f(BANK.z[0])}, ${f(BANK.z[1])}, world.y ) * ( 1.0 - smoothstep( ${f(BANK.z[2])}, ${f(BANK.z[3])}, world.y ) );
}
// The bank's ground before the cover's grass shading: dune grass, darker clumps of low scrub a few
// metres across, and open sand between them. sand: how bare this spot is (the cover leaves it alone).
vec3 fcBankGround( vec3 albedo, vec2 p, float bank, out float sand ) {
  sand = 0.0;
  if ( bank <= 0.0 ) return albedo;
  float open = fcCoverNoise( p * 0.105 ) * 0.62 + fcCoverNoise( p * 0.41 + 3.1 ) * 0.38;
  float clump = smoothstep( 0.5, 0.66, fcCoverNoise( p * 0.19 + 11.7 ) * 0.7 + fcCoverNoise( p * 0.83 ) * 0.3 );
  sand = smoothstep( 0.58, 0.76, open ) * ( 1.0 - clump );
  vec3 plants = mix( ${rgb(BANK_GRASS)}, ${rgb(BANK_SCRUB)}, clump );
  vec3 bare = ${rgb(BANK_SAND)} * ( 0.82 + 0.3 * fcCoverNoise( p * 2.7 ) );
  return mix( albedo, mix( plants, bare, sand ), bank );
}
// After the cover: coastal plants are grey-green and straw, not lawn green.
vec3 fcBankTone( vec3 lit, float bank, float sand ) {
  vec3 dune = dot( lit, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 1.06, 1.0, 0.7 );
  return mix( lit, dune, 0.62 * bank * ( 1.0 - sand ) );
}
`;
