// The fog bank that pours in from the ocean through the Golden Gate, under the bridge deck: the towers and the
// deck stand above it. Drawn in the finishing pass (post.js) from the depth picture, so the headlands, the piers
// and the ships cut it the way they should. It is a low slab of fog in one part of the map: a pixel whose view
// ray misses that part pays for one box test.
//
// World frame: metres, +x east, +z south. The strait runs east to west at about z = -2800.
export const GATE = {
  west: -11500, east: -4300,       // the bank reaches in from the ocean and thins out over the Bay
  north: -6200, south: -1000,
  axis: -2850,                     // the middle of the strait
  narrow: 760, wide: 2600,         // half width at the bridge, and out over the ocean
  bridge: -7500,
  steps: 18, reach: 4200,          // samples along the ray, and how far into the bank they go (m)
};
const f = (v) => Number(v).toFixed(1);

/** The bank is too small to see from the far side of the city. */
export const nearGate = (p) => Math.hypot(p.x - GATE.bridge, p.z - GATE.axis) < 14000;

/** Needs tNoise, uViewToWorld and toLin's linear colours. */
export const GATE_FOG_GLSL = /* glsl */`
uniform vec4 uGate;       // how thick (0 off), top (m), wrapped drift xz
uniform vec3 uGateLit, uGateShade; // linear
// xz to the height of the bank's top there (0: none)
float gateTop(vec2 p) {
  float out_ = clamp((${f(GATE.bridge)} - p.x) / 2400.0, 0.0, 1.0);
  float side = (p.y - ${f(GATE.axis)}) / mix(${f(GATE.narrow)}, ${f(GATE.wide)}, out_);
  float n = textureLod(tNoise, p / 2400.0 + uGate.zw, 0.0).r * 0.75 + textureLod(tNoise, p / 900.0 + uGate.zw * 2.0, 0.0).g * 0.25;
  n = smoothstep(0.22, 0.7, n);
  float cover = smoothstep(${f(GATE.east)}, ${f(GATE.bridge)}, p.x) * exp(-side * side) * smoothstep(${f(GATE.west)}, ${f(GATE.west + 1500)}, p.x);
  return uGate.y * smoothstep(0.1, 0.7, cover * (0.5 + n)) * (0.45 + 0.75 * n);
}
// ray: not normalised, one metre deep in view space; reach: how deep the picture is there
vec3 gateFog(vec3 lin, vec3 eye, vec3 ray, float reach, float haze, vec3 hazeColor) {
  vec3 lo = vec3(${f(GATE.west)}, -2.0, ${f(GATE.north)}), hi = vec3(${f(GATE.east)}, uGate.y * 1.2, ${f(GATE.south)});
  vec3 safe = mix(ray, vec3(1e-5), step(abs(ray), vec3(1e-5)));
  vec3 a = (lo - eye) / safe, b = (hi - eye) / safe, near3 = min(a, b), far3 = max(a, b);
  float t0 = max(max(near3.x, max(near3.y, near3.z)), 0.0), t1 = min(min(far3.x, min(far3.y, far3.z)), reach);
  if (t1 <= t0) return lin;
  t1 = min(t1, t0 + ${f(GATE.reach)});
  float stepLength = (t1 - t0) / ${f(GATE.steps)}, metres = stepLength * length(ray);
  // Each step takes the mean of its two ends, so the edges come out smooth without a dither.
  float through = 1.0, t = t0, before = 0.0;
  vec3 sum = vec3(0.0);
  for (int i = 0; i <= ${GATE.steps}; i++) {
    vec3 p = eye + ray * t;
    float top = gateTop(p.xz), here = smoothstep(0.0, 1.0, (top - p.y) / (top * 0.9 + 8.0)); // thins out all the way up: hills fade, no hard strips
    float inside = i == 0 ? 0.0 : (before + here) * 0.5;
    before = here;
    if (inside > 0.0) {
      float hold = exp(-inside * uGate.x * 0.011 * metres);
      vec3 col = mix(uGateShade, uGateLit, smoothstep(0.1, 1.0, p.y / max(top, 1.0)));
      col = mix(hazeColor, col, exp(-pow(haze * t, 2.0)));
      sum += col * through * (1.0 - hold);
      through *= hold;
    }
    t += stepLength;
  }
  return lin * through + sum;
}`;
