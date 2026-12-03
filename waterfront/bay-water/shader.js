// GLSL for the Bay's water, spliced into waterfront/art/water.js (one draw call, no new pass).
//   BAY_PARS   uniforms and the shore lookup
//   BAY_WAVES  breaks the wave tile's repeat: two macro fields (calm and rough patches that
//              drift), a long swell, and wind streaks along the westerly; adds the boat wakes'
//              slope. Defines bayRough (wave scale), bayPatch, bayShore (metres), bayWake.
//   BAY_BODY   the body colour by depth (distance from the shore stands in for depth: green-grey
//              over the shallows, blue-grey offshore) and by view angle.
//   BAY_FOAM   the surf line along the shore (stronger toward the ocean) and the wakes' foam.
// uBayMix 0 turns every part off (the Palace lagoon shares these uniforms).
export const BAY_BOATS = 26; // gg-air: 23 boats and the ferries module's 2 catamarans (was 12)

export const BAY_PARS = /* glsl */ `
#define BAY_BOATS ${BAY_BOATS}
uniform sampler2D tShore;
uniform vec4 uShoreField;          // x0, z0, size m, max distance m
uniform vec4 uBayDrift;            // wrapped macro offsets (tile units)
uniform vec2 uBayTime;             // seconds, unused
uniform float uBayMix;
uniform vec4 uBoatA[BAY_BOATS];    // x, z, bow direction x, z
uniform vec4 uBoatB[BAY_BOATS];    // length, speed m/s, beam, wake strength (0: no boat)
const mat2 ROT_C = mat2(0.6, 0.8, -0.8, 0.6);
const mat2 ROT_D = mat2(0.96, -0.28, 0.28, 0.96);
float bayShoreDistance(vec2 p) {
  vec2 uv = (p - uShoreField.xy) / uShoreField.z;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 1e4;
  float e = texture2D(tShore, uv).r;
  return e > 0.996 ? 1e4 : e * e * uShoreField.w;
}
`;

export const BAY_WAVES = /* glsl */ `
  float bayShore = bayShoreDistance(p);
  // Macro fields: kilometre-scale patches of calm and rough water, drifting with the wind.
  vec2 m1 = texture2D(tWater, ROT_C * p * (1.0 / 1730.0) + uBayDrift.xy).rg * 2.0 - 1.0;
  vec2 m2 = texture2D(tWater, ROT_D * p * (1.0 / 610.0) + uBayDrift.zw).ba * 2.0 - 1.0;
  float bayPatch = clamp(0.5 + 1.6 * (m1.x * 0.6 + m2.y * 0.4), 0.0, 1.0);
  // Wind streaks: long lanes along the westerly, a few tens of metres apart.
  float bayStreak = texture2D(tWater, vec2(p.x * (1.0 / 1500.0), p.y * (1.0 / 170.0)) + uBayDrift.xy * vec2(2.0, 0.3)).g * 2.0 - 1.0;
  // A second swell tile, rotated and scaled, cross-faded by a macro field: the 63 m tile no
  // longer lines up into a lattice from the air.
  vec2 s1b = (texture2D(tWater, ROT_C * p * (1.0 / 81.0) + uWaterOff.yx * 0.77).ba * 2.0 - 1.0) * ROT_C;
  float swap = smoothstep(-0.25, 0.25, m2.x + m1.y * 0.5);
  s1 = mix(s1, mix(s1, s1b, swap) * (1.0 + 0.35 * abs(swap - 0.5)), uBayMix);
  // A long swell (190 m), rotated off the wind.
  vec2 s0 = (texture2D(tWater, ROT_D * p * (1.0 / 190.0) + uBayDrift.yx * 1.9).rg * 2.0 - 1.0) * ROT_D;
  s1 += s0 * 0.55 * uBayMix;
  float bayRough = mix(1.0, mix(0.55, 1.4, bayPatch) * (1.0 + 0.32 * bayStreak), uBayMix);
  // Wakes: each boat's Kelvin arms (19.5 degrees off its track), its stern wash and bow wave.
  float bayWake = 0.0;
  vec2 bayWakeSlope = vec2(0.0);
  for (int i = 0; i < BAY_BOATS; i++) {
    vec4 ba = uBoatA[i], bb = uBoatB[i];
    if (bb.w <= 0.0) continue;
    vec2 d = p - ba.xy;
    float ahead = dot(d, ba.zw);
    vec2 sideDir = vec2(-ba.w, ba.z);
    float side = dot(d, sideDir), as = abs(side);
    float L = bb.x, beam = bb.z, v = bb.y;
    float back = L * 0.5 - ahead;                       // metres behind the bow
    float reach = L * (3.0 + 1.6 * v) + 40.0;
    if (back < -2.0 || back > reach || as > back * 0.42 + beam * 1.5) continue;
    float fade = 1.0 - back / reach; fade *= fade;
    float sp = clamp(v / 6.0, 0.15, 1.2);
    float stern = back - L;
    float halfW = beam * 0.5 * (1.0 + max(stern, 0.0) * 0.012);
    float wash = step(-0.15 * L, stern) * (1.0 - smoothstep(halfW * 0.55, halfW * 1.15, as)) * exp(-max(stern, 0.0) / (L * (3.0 + 1.0 * v)));
    float armW = 2.0 + back * 0.06;
    float ridge = (as - back * 0.34 - beam * 0.35) / armW;
    float arm = exp(-ridge * ridge) * step(0.0, back);
    float bow = exp(-pow((as - beam * 0.5) / (beam * 0.3), 2.0)) * exp(-pow((back - L * 0.1) / (L * 0.12 + 1.0), 2.0));
    // gg-air: a ship's arms were bright 30 m bands for kilometres. Foam on an arm thins as the arm
    // widens and dies out over some 400 m; the stern wash whitens for about 1 km and then only
    // roughens the water (the slope below still draws the wedge).
    float armFoam = arm * exp(-back / 420.0) / (1.0 + back * 0.006);
    float washFoam = wash * exp(-max(stern, 0.0) / 900.0);
    bayWake = max(bayWake, bb.w * fade * (washFoam * 1.2 * sp + armFoam * 0.8 * sp + bow * 0.85 * sp));
    // The arm is a ridge leaning outward; inside the wedge, transverse waves 2 pi v^2 / g apart.
    float lam = max(6.2832 * v * v / 9.81, 2.5);
    float wedge = (1.0 - smoothstep(back * 0.3, back * 0.36 + beam, as)) * step(L * 0.6, back);
    bayWakeSlope += sideDir * sign(side) * (-2.0 * ridge * arm) * 0.07 * bb.w * fade * sp;
    bayWakeSlope += ba.zw * cos(back * 6.2832 / lam) * wedge * 0.05 * bb.w * fade * sp;
  }
  bayWake *= uBayMix;
`;

export const BAY_BODY = /* glsl */ `
  {
    float shallow = 1.0 - smoothstep(0.0, 240.0, bayShore);
    float deepW = smoothstep(260.0, 900.0, bayShore);
    vec3 tint = mix(vec3(1.0), vec3(0.98, 1.12, 0.9) * 1.25, shallow);   // green-grey shallows
    tint = mix(tint, vec3(0.9, 0.96, 1.07) * 0.9, deepW);                  // blue-grey offshore
    // Looking down you see into the turbid water; at a low angle the colour cools.
    tint *= mix(vec3(0.95, 0.98, 1.04), vec3(1.04, 1.03, 0.95), clamp(NdV * 1.6, 0.0, 1.0));
    tint *= mix(0.86, 1.12, bayPatch) * (1.0 + 0.07 * bayStreak * far);
    body *= mix(vec3(1.0), tint, uBayMix);
    // Move the hue, not only the level: green-grey near shore, blue-grey far. Luminance-based, so
    // dusk and night keep their balance.
    float lum = dot(body, vec3(0.3, 0.55, 0.15));
    vec3 nearC = lum * vec3(0.84, 1.0, 0.86) * 1.08;
    vec3 farC = lum * vec3(0.80, 0.93, 1.02);
    body = mix(body, mix(nearC, farC, smoothstep(40.0, 700.0, bayShore)), 0.55 * uBayMix);
    // gg-air: the strait is a dark blue-green from the air (tide-scoured, deep), and the water
    // within 150 m of the shore is green-brown with silt. Hue only, so dusk and night keep their
    // balance.
    float lum2 = dot(body, vec3(0.3, 0.55, 0.15));
    body = mix(body, lum2 * vec3(0.66, 0.98, 1.0) * 0.84, 0.6 * gate * uBayMix);
    float silt = (1.0 - smoothstep(10.0, 150.0, bayShore)) * smoothstep(-2600.0, -5200.0, p.x);
    body = mix(body, lum2 * vec3(1.0, 1.04, 0.74) * 1.05, 0.45 * silt * uBayMix);
  }
`;

export const BAY_FOAM = /* glsl */ `
  {
    // Surf: the swell comes in through the Golden Gate, so the west shore breaks hardest; along
    // the sea walls and piers east of Aquatic Park it is a thin lapping line.
    float expo = mix(0.3, 1.0, smoothstep(-2600.0, -6200.0, p.x));
    float fn = texture2D(tWater, p * (1.0 / 7.3) + uBayDrift.zw * 9.0).g;
    float fn2 = texture2D(tWater, ROT_C * p * (1.0 / 23.0) - uBayDrift.xy * 6.0).r;
    float broken = smoothstep(0.38, 0.62, fn * 0.55 + fn2 * 0.55);
    float wobble = (fn - 0.5) * 6.0 + (fn2 - 0.5) * 4.0;
    float edge = 1.0 - smoothstep(1.5, 4.0 + 7.0 * expo, bayShore + wobble);
    float surge = 0.5 + 0.5 * sin(uBayTime.x * 0.5 + bayShore * 0.09 + fn2 * 4.0);
    float outer = (3.0 + 9.0 * expo) * surge + 3.0;
    float line = exp(-pow((bayShore + wobble * 0.5 - outer) / (1.4 + 1.6 * expo), 2.0)) * expo;
    float shoreFoam = clamp(edge * (0.35 + 0.65 * broken) + line * broken * 0.8, 0.0, 1.0) * (1.0 - far * 0.7);
    float wakeFoam = clamp(bayWake * (0.45 + 0.75 * smoothstep(0.3, 0.6, fn)), 0.0, 1.0);
    // gg-air: whitecaps that read from the air. Breaking crests a few metres across, scattered
    // where the wind patches are rough and thick in the Gate's tide rip; they drift with the wind.
    float wc1 = texture2D(tWater, ROT_D * p * (1.0 / 29.0) + uBayDrift.xy * 14.0).r;
    float wc2 = texture2D(tWater, ROT_C * p * (1.0 / 11.0) - uBayDrift.zw * 7.0).b;
    float caps = smoothstep(0.66, 0.8, wc1 * wc2 * 1.55) * (0.25 + 0.75 * gate) * smoothstep(0.45, 0.85, bayPatch + 0.35 * gate)
      * smoothstep(60.0, 220.0, bayShore) * smoothstep(150.0, 600.0, dist); // read from the air, not at the sea wall
    float foam = max(max(shoreFoam, caps * 0.85) * uBayMix, wakeFoam);
    vec3 foamLight = vec3(0.7, 0.73, 0.74) * clamp(length(uSunLight) * 0.3, 0.05, 1.0);
    col = mix(col, foamLight, foam * 0.8);
  }
`;
