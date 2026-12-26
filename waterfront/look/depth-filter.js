// Three's BasicShadowMap supplies an ordinary nearest-filtered depth texture.
// Smooth its single comparison with a separable quadratic B-spline. The three
// weights per axis add to one and move continuously across texel boundaries.
// Keep Three's frustum, receiver bias, reversed-depth convention and intensity.
const singleTap = /float depth = texture2D\( shadowMap, shadowCoord\.xy \)\.r;\s*#ifdef USE_REVERSED_DEPTH_BUFFER\s*shadow = step\( depth, shadowCoord\.z \);\s*#else\s*shadow = step\( shadowCoord\.z, depth \);\s*#endif/;

export function filterDepthComparisons(source, fade = '') {
  return source.replace(singleTap, `
    vec2 p = shadowCoord.xy * shadowMapSize;
    vec2 f = fract(p);
    vec2 leftWeight = 0.5 * (1.0 - f) * (1.0 - f);
    vec2 rightWeight = 0.5 * f * f;
    vec2 centerWeight = 1.0 - leftWeight - rightWeight;
    vec3 wx = vec3(leftWeight.x, centerWeight.x, rightWeight.x);
    vec3 wy = vec3(leftWeight.y, centerWeight.y, rightWeight.y);
    vec2 center = floor(p) + 0.5;
    shadow = 0.0;
    for (int y = 0; y < 3; ++y) {
      for (int x = 0; x < 3; ++x) {
        vec2 uv = (center + vec2(x, y) - 1.0) / shadowMapSize;
        float depth = texture2D(shadowMap, uv).r;
        #ifdef USE_REVERSED_DEPTH_BUFFER
          float lit = step(depth, shadowCoord.z);
        #else
          float lit = step(shadowCoord.z, depth);
        #endif
        shadow += wx[x] * wy[y] * lit;
      }
    }
    ${fade}`);
}

// Three's PCF filter takes five taps on a disc turned by a noise per pixel: under a low sun the edge of a shadow
// stretches over metres of road and the noise shows as fine dots. Four taps placed for a cubic B-spline over 4 x 4
// texels (the card blends each tap from four comparisons) give a smooth edge without noise, one tap cheaper.
export const NOISY_PCF = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/;
/** The four taps along one axis at `x` texels: where the two pairs sit and how much each weighs. */
export function splineTaps(x) {
  const at = Math.floor(x - 0.5), f = x - 0.5 - at, g = 1 - f;
  const w = [g ** 3 / 6, (4 - 6 * f * f + 3 * f ** 3) / 6, (4 - 6 * g * g + 3 * g ** 3) / 6, f ** 3 / 6];
  const low = w[0] + w[1], high = w[2] + w[3];
  return [{ x: at - 0.5 + w[1] / low, weight: low }, { x: at + 1.5 + w[3] / high, weight: high }];
}
export function smoothShadowEdges(source) {
  return source.replace(NOISY_PCF, `
    vec2 sp = shadowCoord.xy * shadowMapSize - 0.5, sf = fract( sp ), sg = 1.0 - sf;
    vec2 s1 = ( 4.0 - 6.0 * sf * sf + 3.0 * sf * sf * sf ) / 6.0, s3 = sf * sf * sf / 6.0;
    vec2 low = sg * sg * sg / 6.0 + s1, high = 1.0 - low;
    vec2 a = ( floor( sp ) - 0.5 + s1 / low ) * texelSize, b = ( floor( sp ) + 1.5 + s3 / high ) * texelSize;
    shadow = low.y * ( low.x * texture( shadowMap, vec3( a, shadowCoord.z ) ) + high.x * texture( shadowMap, vec3( b.x, a.y, shadowCoord.z ) ) )
      + high.y * ( low.x * texture( shadowMap, vec3( a.x, b.y, shadowCoord.z ) ) + high.x * texture( shadowMap, vec3( b, shadowCoord.z ) ) );`);
}
