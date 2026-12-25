// The ground of Sutro Tower's hill, Mount Sutro and Twin Peaks, for city/ground-cover.js.
//
// sutro-ground.png (baked by make-sutro-forest.mjs, 2 m a pixel over REGION) says what each
// square metre is: road and sidewalk (left as the tile draws them), planted ground, forest floor,
// open grassland. The shader turns that into colour before the city's ground cover adds its grass
// scans and hillshade:
//   - planted ground between the houses is lawn and verge green, never the pipeline's flat grey;
//   - open grassland (Twin Peaks, bare hillside) is dry straw with green hollows and dark drifts of
//     coyote brush, the drifts where make-sutro-forest.mjs stands the scrub mounds;
//   - under the gum and cypress crowns the ground is dark bark and leaf litter, so no bright
//     ground shows between the trees from any distance;
//   - on the far lattice, which has no road ribbons, the roads are drawn dark.
// Cost: four texture reads and four noise reads per ground pixel inside the region, none outside.
import * as THREE from 'three';
import { REGION } from './region.mjs';
import { grassNoiseGLSL } from '../../src/render/grass-noise.ts';
import { DRIFT_AT } from '../twin-peaks/plan.mjs';

const [X0, Z0, X1, Z1] = REGION;
const f = (v) => Number(v).toFixed(5);

let mask = null;
/** Uniforms for a ground material that includes SUTRO_GROUND_GLSL (the mask loads on first use). */
export function sutroGroundUniforms() {
  if (!mask) {
    mask = new THREE.TextureLoader().load(new URL('./sutro-ground.png', import.meta.url).href);
    mask.colorSpace = THREE.NoColorSpace;
    mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping;
    mask.flipY = false; // row 0 is the region's north edge
    mask.anisotropy = 4;
  }
  return { fcSutroMask: { value: mask } };
}

/** GLSL for city/ground-cover.js: needs fcCoverNoise, fcCoverScrub and fcCoverBlades before it. */
export const SUTRO_GROUND_GLSL = /* glsl */ `
uniform sampler2D fcSutroMask;
${grassNoiseGLSL('fcWild')}
// p: world x/z in metres; wn: smooth world normal; far: 1 on the far lattice.
vec3 fcSutroGround( vec3 albedo, vec2 p, vec3 wn, float far ) {
  vec2 uv = ( p - vec2( ${f(X0)}, ${f(Z0)} ) ) * vec2( ${f(1 / (X1 - X0))}, ${f(1 / (Z1 - Z0))} );
  vec2 e = min( uv, 1.0 - uv );
  float fade = smoothstep( 0.0, 0.035, min( e.x, e.y ) );
  if ( fade <= 0.0 ) return albedo;
  vec3 m = texture2D( fcSutroMask, uv ).rgb;
  float hi = max( albedo.r, max( albedo.g, albedo.b ) ), lo = min( albedo.r, min( albedo.g, albedo.b ) );
  // water and painted surfaces keep their colour
  float keep = step( 0.3, ( hi - lo ) / max( hi, 0.001 ) ) * step( max( albedo.r, albedo.g ), albedo.b );
  float veg = smoothstep( 0.45, 0.85, m.r ) * fade * ( 1.0 - keep );
  if ( veg <= 0.001 ) {
    if ( far > 0.5 ) albedo = mix( albedo, vec3( 0.06, 0.06, 0.066 ), ( 1.0 - smoothstep( 0.03, 0.2, m.r ) ) * fade * 0.85 );
    return albedo;
  }
  // (the noise of twin-peaks/plan.mjs: the standing grass takes its color from the same patches)
  float n1 = fcWildNoise( p * 0.019 + 3.7 ), n2 = fcWildNoise( p * 0.071 + 9.1 ), n3 = fcWildNoise( p * 0.31 + 1.3 );
  float slope = 1.0 - clamp( wn.y, 0.0, 1.0 );
  float south = clamp( wn.z / max( length( wn.xz ), 0.05 ), -1.0, 1.0 ) * smoothstep( 0.01, 0.08, slope );
  float pixelM = max( length( dFdx( p ) ), length( dFdy( p ) ) );
  // the scrub scan at two turned scales, blended by a slow noise, so no repeat shows from the air
  vec3 scan = mix( texture2D( fcCoverScrub, p * ( 1.0 / 13.1 ) ).rgb, texture2D( fcCoverScrub, mat2( 0.8, -0.6, 0.6, 0.8 ) * p * ( 1.0 / 31.7 ) + vec2( 0.37, 0.61 ) ).rgb,
    smoothstep( 0.25, 0.75, fcCoverNoise( p * 0.037 + 5.5 ) ) ) / vec3( 0.1725, 0.1243, 0.0266 );
  float grain = mix( clamp( dot( scan, vec3( 0.3, 0.6, 0.1 ) ), 0.6, 1.5 ), 1.0, 0.6 * smoothstep( 0.4, 2.5, pixelM ) );
  float blades = texture2D( fcCoverBlades, p * ( 1.0 / 1.15 ) ).g / 0.2205 - 1.0;
  float fine = 1.0 + blades * 0.5 * ( 1.0 - smoothstep( 0.02, 0.12, pixelM ) );
  // lawn and verge between the houses: the city's cover green, a little varied
  vec3 lawn = mix( vec3( 0.098, 0.185, 0.045 ), vec3( 0.135, 0.2, 0.058 ), n2 );
  // open grassland: wild oats, straw nearly everywhere, olive in the hollows and on north slopes
  float dry = clamp( 0.86 + 0.8 * ( n1 - 0.5 ) + 0.5 * ( n2 - 0.5 ) + 0.22 * south, 0.0, 1.0 );
  // it grows in clumps: dark between them close by, a mottled hillside from far
  float tuft = fcWildNoise( p * 0.85 ), clump = mix( 0.62 + 0.72 * tuft, 1.0, smoothstep( 0.35, 1.6, pixelM ) );
  vec3 straw = mix( vec3( 0.345, 0.25, 0.104 ), vec3( 0.215, 0.152, 0.06 ), n3 ) * grain * fine * clump;
  vec3 open = mix( vec3( 0.12, 0.128, 0.046 ) * grain * fine * clump, straw, dry );
  // red-brown earth and broken chert where the slope is steep or the grass is thin
  float bare = smoothstep( 0.62, 0.86, n2 * 0.55 + tuft * 0.25 + slope * 1.4 );
  open = mix( open, mix( vec3( 0.2, 0.088, 0.052 ), vec3( 0.29, 0.17, 0.1 ), n3 ) * ( 0.7 + 0.6 * fcWildNoise( p * 2.9 ) ) * fine, 0.55 * bare );
  // coyote brush in drifts: the pattern make-sutro-forest.mjs plants the scrub mounds on
  float drift = smoothstep( ${f(DRIFT_AT + 0.1)}, ${f(DRIFT_AT + 0.9)}, sin( p.x * 0.021 + sin( p.y * 0.017 ) * 2.0 ) + sin( p.y * 0.013 - p.x * 0.009 ) );
  open = mix( open, vec3( 0.047, 0.06, 0.028 ) * ( 0.6 + 0.8 * n3 ) * grain, drift * smoothstep( 0.16, 0.5, n2 * 0.6 + tuft * 0.4 ) * 0.85 );
  vec3 col = mix( lawn, open, m.b );
  // forest floor: bark and leaf litter in the shade of the crowns
  vec3 litter = mix( vec3( 0.05, 0.039, 0.022 ), vec3( 0.03, 0.041, 0.021 ), n2 ) * ( 0.7 + 0.6 * n3 ) * grain * fine;
  col = mix( col, litter, smoothstep( 0.08, 0.7, m.g ) );
  return mix( albedo, col, veg );
}
`;
