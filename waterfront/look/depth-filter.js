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
