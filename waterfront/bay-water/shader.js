// GLSL for the Bay's water, spliced into waterfront/art/water.js (one draw call, no new pass).
//   BAY_PARS   uniforms and the shore lookup
//   BAY_WAVES  breaks the wave tile's repeat: two macro fields (calm and rough patches that
//              drift), a long swell, and wind streaks along the westerly; adds the boat wakes'
//              slope. Defines bayRough (wave scale), bayPatch, bayShore (metres), bayWake.
//   BAY_BODY   the body colour by depth (distance from the shore stands in for depth: green-grey
//              over the shallows, blue-grey offshore) and by view angle.
//   BAY_FOAM   the surf line along the shore (stronger toward the ocean) and the wakes' foam.
//   BAY_FILTER filtered waves: the wave slope a pixel is too coarse to resolve becomes roughness
//              (the sun's glint widens instead of sparkling) and tilts the facets the viewer sees
//              toward the viewer (far water reflects the sky a few degrees up and less of it, so it
//              reads as wind-roughened water, not a pale mirror of the horizon). No texture taps.
// uBayMix 0 turns every part off (the Palace lagoon shares these uniforms).
export const BAY_BOATS = 26; // gg-air: 23 boats and the ferries module's 2 catamarans (was 12)

// The four slope tiles of the water (art/water.js and BAY_WAVES): swell 190 m, s1 63 m, chop 17 m,
// ripple 4.6 m; their weight^2 in the summed slope (s0 0.5 * 0.55, s1 0.5 with its cross-faded twin,
// s2 0.34, s3 0.24); the per-component variance of a tile's slopes (art/noise.js, 256 px fBm);
// LOST_GAIN: share of a tile's slope variance its mip chain has averaged away at footprint f metres,
// clamp(log2(f * LOST_GAIN / tile) / LOST_OCTAVES, 0, 1) (the fBm's five octaves, fitted to the mips).
export const WAVE_FILTER = Object.freeze({
  tiles: Object.freeze([190, 63, 17, 4.6]),
  weight2: Object.freeze([0.0756, 0.27, 0.1156, 0.0576]),
  texVar: 0.065,
  lostGain: 128,
  lostOctaves: 5,
  aniso: 8,          // the slope texture's anisotropic filter (atmosphere.js caps it at 8)
});

const glslVec4 = (a) => `vec4(${a.map((v) => Number(v).toFixed(4)).join(', ')})`;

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

// After N (art/water.js), before the reflection. In uniform control flow (no branch encloses it), so
// the derivatives are defined. Defines bayLost (slope variance per axis the pixel cannot resolve),
// bayA2 (the sun's GGX alpha^2 floor from it) and bayNr (the normal the reflection and Fresnel use).
export const BAY_FILTER = /* glsl */ `
  float bayLost = 0.0;
  float bayA2 = pow(uWater.y, 4.0);
  vec3 bayNr = N;
  {
    // The pixel's footprint on the water (m): the geometric mean of its two axes, and at least the
    // long axis over the anisotropic filter's reach. Grows with distance and toward grazing.
    vec2 fdx = dFdx(p), fdy = dFdy(p);
    float fArea = abs(fdx.x * fdy.y - fdx.y * fdy.x);
    float fLong = sqrt(max(dot(fdx, fdx), dot(fdy, fdy)));
    float foot = max(max(sqrt(fArea), fLong * ${(1 / WAVE_FILTER.aniso).toFixed(4)}), 1e-4);
    // Share of each tile's slope variance the texture filter has averaged away at this footprint.
    vec4 lost = clamp(log2(foot * ${WAVE_FILTER.lostGain.toFixed(1)} / ${glslVec4(WAVE_FILTER.tiles)}) * ${(1 / WAVE_FILTER.lostOctaves).toFixed(4)}, 0.0, 1.0);
    // What the pixel still draws: the mips' share, the ripple's own distance fade, the far flattening.
    vec4 w2 = ${glslVec4(WAVE_FILTER.weight2)};
    vec4 keep = (1.0 - lost) * vec4(1.0, 1.0, 1.0, (1.0 - far) * (1.0 - far));
    float flat2 = (1.0 - 0.55 * far) * (1.0 - 0.55 * far);
    float k = 0.16 * uWater.x * bayRough * (1.0 + 0.85 * gate);
    bayLost = max(k * k * ${WAVE_FILTER.texVar.toFixed(4)} * (dot(w2, vec4(1.0)) - dot(w2, keep) * flat2), 0.0) * uBayMix;
    // Toksvig: unresolved slope variance widens the GGX lobe (alpha^2 = 2 sigma^2).
    bayA2 += 2.0 * bayLost;
    // The facets a low viewer sees lean toward it (projected area; the far sides are hidden): mean
    // slope sigma^2 / (tan e + 0.8 sigma), from sigma^2 / tan e when looking down to 1.25 sigma at
    // grazing. sigma^2: the unresolved slope, at least the sun's own tuned roughness.
    float rough0 = mix(uWater.y, uWater.z, far) * mix(0.85, 1.15, bayPatch);
    float s2u = 0.5 * max(rough0 * rough0 * rough0 * rough0, bayA2) * uBayMix;
    float hl = length(V.xz);
    float lean = s2u / (max(V.y, 0.0) / max(hl, 1e-3) + 0.8 * sqrt(s2u) + 1e-4);
    bayNr = normalize(N + vec3(V.x, 0.0, V.z) / max(hl, 1e-3) * lean);
  }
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
