// The fog bank as one soft volume (S05 v2, trailer notes v3 item C: "no blocky fog edges and nothing white
// showing through the fog"). The sliced bank (fog-bank.js) shows its slices from a low drone and steps where it
// meets the hills; this one is ray-marched per pixel through the same lumpy top (value-noise fbm, `top` m plus or
// minus `amp`):
//  - the density rises over the first `soft` m under the top and is solid from `floor` m down, so roofs under the
//    bank never show through and the billows have soft, round edges;
//  - at the cinema level it is drawn in the late layer (look/late.js) and stops each ray at the main picture's depth:
//    where a hill, Twin Peaks or the tower's foot stands in the bank, the fog thins onto it with no step;
//  - the top is lit by the scene's own sun (its direction and colour, read each frame): warm on the billows that
//    face a low sun, cool lavender grey in their lee and underneath; far fog takes the haze colour.
// Below the cinema level (no depth picture) it draws in the main pass without the depth stop.
// The proxy is a box that follows the camera (inside the camera's far plane), drawn from inside (back faces).
// Off unless a preset or an angle asks for it (fog.volume).
import * as T from 'three';
import { markLate, lateUniforms, LATE_GLSL } from '../look/late.js';

const VERT = `
varying vec3 vWorld;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const FRAG = `
uniform float uBillow, uFace, uLump, uWisp, uWarm, uShadeGain, uSelf, uShadow, uCrease, uBury, uSpread, uCotton, uFine, uTanHalf;
uniform float uTime, uTop, uAmp, uSoft, uFloor, uDensity, uRadius, uSteps, uHazeDist, uSunGain;
uniform vec2 uCentre, uWind, uTowerXZ, uTowerSpan, uSpillXZ;
uniform vec4 uSpill; // radius, top, density, on
uniform vec3 uSun, uSunColor, uLit, uShade, uHaze;
uniform float uFluff, uHorizon, uFarFlat, uRound, uSoftSun, uFuzz;
uniform mat2 uTurn; // sutro-s05-5: each finer size of noise is turned (no rows along the axes); identity: v2 to v4
uniform vec4 uMound[2]; // x, z, radius, top (m); radius 0: none
varying vec3 vWorld;
${LATE_GLSL}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float noise3(vec3 p){
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), u.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), u.x), u.y);
  float b = mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), u.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
float fbm(vec2 p){
  float a = .5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = uTurn * p * 2.03 + vec2(17.3, 9.1); a *= .5; }
  return s;
}
// rounded lumps with creases between them (cauliflower tops: |2n - 1| over three sizes: round domes, sharp creases)
// look-fix-4: gFoot is the size of a pixel on the bank's top (m) for this pixel's ray; the small lumps fade out where a
// pixel is wider than they are (far off and at a grazing look they alias to stipple). 0 keeps every size (v2, v3).
float gFoot = 0.0;
float lumps(vec2 p){
  float a = .55, s = 0.0;
  for (int i = 0; i < 3; i++) {
    float keep = i == 2 ? 1.0 - smoothstep(.9, 3.0, gFoot) : i == 1 ? 1.0 - smoothstep(3.0, 9.0, gFoot) : 1.0;
    float v = 2.0 * noise(p) - 1.0; s += a * mix(.5, sqrt(v * v + uRound * uRound) - uRound, keep); p = uTurn * p * 2.3 + vec2(5.2, 1.7); a *= .5;
  }
  return s;
}
// the top of the bank at (x, z): the same surface as fog-bank.js, with billows (~250 m, uBillow m) and lumps (~110 m and
// ~45 m, uLump m) that drift with the wind
float baseTopAt(vec2 xz){
  vec2 p = xz * .00062 + uWind * uTime;
  return uTop + (fbm(p) - .5) * 2.2 * uAmp + (fbm(p * 2.6 + 4.0) - .5) * uAmp * .35
    + (fbm(xz * .0042 + uWind * uTime * 5.0 + 31.0) - .5) * 2.0 * uBillow
    + (lumps(xz * .009 + uWind * uTime * 9.0 + 7.0) - .48) * uLump * mix(.3 + 1.2 * noise(xz * .0013 + 51.0), .75 + .5 * noise(xz * .0013 + 51.0), uSpread);
}
// sutro-s05-5: the bank swells over a ridge (the marine layer lifts over Mount Sutro and its eucalyptus grove): inside a
// mound's radius the top is at least the mound's height, with half of its own lumps kept (a soft swell, no dome, no kink)
float surfaceAt(vec2 xz){
  float s = baseTopAt(xz);
  for (int i = 0; i < 2; i++) {
    vec4 m = uMound[i];
    if (m.z <= 0.0) continue;
    vec2 d = (xz - m.xy) / m.z;
    float g = exp(-2.0 * dot(d, d));
    if (g < .004) continue;
    float want = m.w + .5 * (s - uTop), k = s - want;
    s = mix(s, .5 * (s + want + sqrt(k * k + 64.0)), g);
  }
  return s;
}
// sutro-s05-5: cotton in the bank itself (not only its shading): round puffs of about 43 m and 19 m push the top in and
// out by uFluff m, so a billow's edge against the next one is ragged and soft like cloud, not a smooth dune. Each size fades
// where a pixel is wider than it (gFoot), so the far bank and the 4K picture stay clean. (Smaller puffs than these are in
// the shading only, puffsAt: in the top itself the march steps over them and their light speckles.)
float fluffAt(vec3 p){
  if (uFluff <= 0.0) return 0.0;
  vec3 q = vec3(p.x - uTime * 4.0, p.y * 1.5, p.z) * .023 + uWind.xyx * uTime * 20.0;
  float k1 = 1.0 - smoothstep(5.0, 16.0, gFoot), k2 = 1.0 - smoothstep(2.0, 7.0, gFoot);
  float n1 = noise3(q), n = .62 * mix(.5, mix(n1, abs(2.0 * n1 - 1.0), .5), k1) + .38 * mix(.5, abs(2.0 * noise3(q * 2.3 + 7.3) - 1.0), k2);
  return (n - .47) * 2.0 * uFluff;
}
// look-fix-4: small puffs (~20 m and ~9 m) on the lumps, for the shading only (the march keeps the smooth top, no grain)
float puffsAt(vec2 xz){
  vec2 p = xz * .048 + uWind * uTime * 30.0 + 3.0;
  return (.55 * abs(2.0 * noise(p) - 1.0) + .275 * abs(2.0 * noise(p * 2.3 + vec2(5.2, 1.7)) - 1.0) - .4) * 3.2 * uCotton;
}
float rimAt(vec2 xz){ return 1.0 - smoothstep(.8, 1.0, length(xz - uCentre) / uRadius); }
// thin wisps that spill over the ridge (Twin Peaks and the tower's hill): streaks along the wind, flowing east
float spillAt(vec3 p){
  if (uSpill.w < .5) return 0.0;
  float r = length(p.xz - uSpillXZ) / uSpill.x;
  if (r > 1.0 || p.y > uSpill.y) return 0.0;
  vec3 q = vec3((p.x - uTime * 7.0) * .0045, p.y * .07, p.z * .016);
  float n = noise3(q) * .65 + noise3(q * 2.7 + 3.1) * .35;
  float h = 1.0 - smoothstep(uTop - 10.0, uSpill.y, p.y);
  return uSpill.z * smoothstep(.5, .8, n) * h * (1.0 - smoothstep(.45, 1.0, r));
}
// the low sun across the lumpy top: how much of it reaches p (the billows toward the sun shade their lee)
float sunOver(vec3 p){
  vec2 h = normalize(uSun.xz + vec2(1e-5));
  float tanE = uSun.y / max(length(uSun.xz), 1e-3), occ = 0.0, s = 14.0;
  for (int k = 0; k < 7; k++) {
    float d = surfaceAt(p.xz + h * s) - (p.y + s * tanE);
    occ = max(occ, smoothstep(-3.0 - uSoftSun, 7.0 + 3.0 * uSoftSun, d) * (1.0 - float(k) * .07));
    s *= 1.9;
  }
  return 1.0 - uSelf * occ;
}
// the tower's shadow on the bank: the ray from p toward the sun passes the tower (legs, deck, three masts: open lattice,
// so it only dims the sun), soft by the sun's own disc at that distance
float towerShadow(vec3 p){
  if (uShadow <= 0.0) return 1.0;
  vec2 h = normalize(uSun.xz + vec2(1e-5));
  float tanE = uSun.y / max(length(uSun.xz), 1e-3);
  vec2 d = uTowerXZ - p.xz;
  float along = dot(d, h);
  if (along < 0.0) return 1.0;
  float lat = abs(d.x * h.y - d.y * h.x);
  float u = (p.y + along * tanE - uTowerSpan.x) / (uTowerSpan.y - uTowerSpan.x);
  if (u < 0.0 || u > 1.0) return 1.0;
  float hw = u < .7 ? mix(26.0, 9.0, u / .7) : u < .78 ? 30.0 : 19.0;
  float op = u < .7 ? .85 : u < .78 ? .95 : .6;
  float pen = 3.0 + along * .0046;
  float sh = (1.0 - smoothstep(hw - pen, hw + pen, lat)) * op * min(1.0, 2.0 * hw / (2.0 * hw + pen));
  return 1.0 - uShadow * sh * smoothstep(1.0, .95, u);
}
// the bank's light at one place on its top (the march sums how much sky light and sunlight a pixel takes there):
// the lump's own slope (the low sun lights the faces toward it), the shade of the lumps toward the sun and of the tower,
// darker creases
vec3 bankLight(vec3 p, float surf, float tAt, float rdy, float aSky, float aSun, vec3 sunCol){
  vec2 sh = normalize(uSun.xz + vec2(1e-5));
  // (a puff's edge can lie under the smooth top that the sun's shade is worked out on: take the light on that top)
  if (uFluff > 0.0) p.y = max(p.y, surf);
  float e = 4.0;
  vec3 nrm = normalize(vec3(surfaceAt(p.xz - vec2(e, 0.0)) - surfaceAt(p.xz + vec2(e, 0.0)), 2.0 * e, surfaceAt(p.xz - vec2(0.0, e)) - surfaceAt(p.xz + vec2(0.0, e))));
  if (uCotton > 0.0) {
    // fade the puffs where a pixel covers too much of the top (far off and at a grazing look they alias to stipple)
    float fp = 1.0 - smoothstep(.5, 2.0, tAt * .0003 / max(-rdy, .03)), ep = 2.0;
    vec3 dn = vec3(puffsAt(p.xz - vec2(ep, 0.0)) - puffsAt(p.xz + vec2(ep, 0.0)), 0.0, puffsAt(p.xz - vec2(0.0, ep)) - puffsAt(p.xz + vec2(0.0, ep))) / (2.0 * ep);
    nrm = normalize(nrm + dn * fp);
  }
  if (uFluff > 0.0) {
    float ef = 3.0;
    vec3 df = vec3(fluffAt(p - vec3(ef, 0.0, 0.0)) - fluffAt(p + vec3(ef, 0.0, 0.0)), 0.0, fluffAt(p - vec3(0.0, 0.0, ef)) - fluffAt(p + vec3(0.0, 0.0, ef))) / (2.0 * ef);
    nrm = normalize(nrm + df);
  }
  float sunVis = sunOver(p) * towerShadow(p);
  float r = 26.0, mean = .25 * (surfaceAt(p.xz + vec2(r, 0.0)) + surfaceAt(p.xz - vec2(r, 0.0)) + surfaceAt(p.xz + vec2(0.0, r)) + surfaceAt(p.xz - vec2(0.0, r)));
  float crease = mix(1.0 - uCrease, 1.0, smoothstep(-7.0, 4.0, surf - mean));
  float face = clamp(.55 + uFace * dot(nrm.xz, sh) + .8 * uSun.y, .1, 1.8);
  return (uShade * aSky * (.75 + .25 * nrm.y) * uShadeGain + sunCol * aSun * face * uSunGain * sunVis) * crease;
}
// the main picture's depth along the ray (m), or a long way where it shows the sky; 1e9 outside the late layer
float sceneDistance(vec3 rd){
  if (fcLateOn < .5) return 1e9;
  float d = texture2D(fcLateDepth, gl_FragCoord.xy / fcLateRes).x;
  if (d >= 0.99999) return 1e9;
  float z = (fcLateClip.x * fcLateClip.y) / (fcLateClip.y - (fcLateClip.y - fcLateClip.x) * d);
  vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  return z / max(1e-4, dot(rd, fwd));
}
void main(){
  vec3 ro = cameraPosition, rd = normalize(vWorld - cameraPosition);
  float yHigh = max(uTop + uAmp * 1.35 + uBillow + uLump * .65 + 2.0 + uFluff + 3.0 * uFuzz, uSpill.w > .5 ? uSpill.y : 0.0);
  for (int i = 0; i < 2; i++) if (uMound[i].z > 0.0) yHigh = max(yHigh, uMound[i].w + .5 * (uAmp * 1.35 + uBillow + uLump * .65) + uFluff + 3.0 * uFuzz + 2.0);
  // sutro-s05-5: a thin veil of haze over the far bank, up into the sky (the horizon is a soft band, not a line). Only
  // where the picture shows the sky; the far bank below takes the same haze in full, so the two meet with no edge.
  float tScene = sceneDistance(rd);
  float veil = tScene > 1e8 ? uHorizon * exp(-max(rd.y, 0.0) / .008) : 0.0;
  // the slab [floor, yHigh] along the ray; under the floor the bank is solid
  float t0 = 0.0, t1 = length(vWorld - cameraPosition);
  if (abs(rd.y) > 1e-5) {
    float ta = (yHigh - ro.y) / rd.y, tb = (uFloor - ro.y) / rd.y;
    t0 = max(t0, min(ta, tb)); t1 = min(t1, max(ta, tb));
  } else if (ro.y > yHigh || ro.y < uFloor) t1 = -1.0;
  bool solidEnd = rd.y < 0.0 && t1 >= (uFloor - ro.y) / rd.y - 1.0;
  bool sceneEnd = false;
  if (tScene < t1) { t1 = tScene; solidEnd = false; sceneEnd = true; }
  // past the proxy box: the bank goes on to the horizon (its far top in the haze, no band of sky under it; S05 v3)
  float tBox = length(vWorld - cameraPosition);
  if (rd.y < -1e-4 && tScene > 1e8 && (uTop - ro.y) / rd.y > tBox) {
    // (the flat top's light, as the march gives it, faded into the haze the same way)
    vec3 sc = uLit * mix(vec3(1.0), uSunColor / max(max(uSunColor.r, uSunColor.g), max(uSunColor.b, 1e-3)), uWarm);
    vec3 flatTop = uShade * .8 * uShadeGain + sc * uSunGain * clamp(.55 + .8 * uSun.y, .1, 1.8);
    gl_FragColor = vec4(mix(flatTop, uHaze, mix(.7, 1.0, uHorizon) * (1.0 - exp(-((uTop - ro.y) / rd.y) / uHazeDist))), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  if (t1 <= t0) {
    // (above the bank: only the veil)
    if (veil < .003 || rd.y < 0.0) discard;
    gl_FragColor = vec4(uHaze, veil);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  // two passes (S05 v3: one jittered march left grain on the far bank): first find where the ray meets the bank (or a
  // wisp) with coarse steps that grow with distance and a few halvings, then march finely from there
  float n = uSteps, L = t1 - t0, jitter = hash(gl_FragCoord.xy);
  if (uCotton > 0.0 || uFluff > 0.0) {
    // one pixel's angle (the lens and the picture's height), times the distance to the top, spread by the grazing look
    float pixel = 2.0 * uTanHalf / (fcLateOn > .5 ? fcLateRes.y : 1080.0);
    gFoot = max(t0, (uTop - ro.y) / min(rd.y, -1e-3)) * pixel / max(-rd.y, .03);
  }
  float tA = t0, tB = -1.0;
  for (int i = 0; i < 96; i++) {
    if (float(i) >= n) break;
    float u = (float(i) + 1.0) / n, t = t0 + L * u * u;
    vec3 p = ro + rd * t;
    if (surfaceAt(p.xz) - p.y > -1.0 - uFluff - 3.0 * uFuzz || spillAt(p) > 0.0) { tB = t; break; }
    tA = t;
  }
  float trans = 1.0;
  vec3 light = vec3(0.0);
  bool hit = false, seen = false;
  // the bank's light is summed along the march and shaded once after it (the slope, the sun over the lumps and the crease
  // are one value at a place): acc* from where the ray meets the bank (pS), acc0* for the thin edge it crossed before (pF)
  float tHit = t1, accSky = 0.0, accSun = 0.0, acc0Sky = 0.0, acc0Sun = 0.0, surfS = 0.0, tS = 0.0, surfF = 0.0, tF = 0.0;
  vec3 pS = vec3(0.0), pF = vec3(0.0);
  // the sun on white fog: its colour, softened toward white (uWarm)
  vec3 sunCol = uLit * mix(vec3(1.0), uSunColor / max(max(uSunColor.r, uSunColor.g), max(uSunColor.b, 1e-3)), uWarm);
  // where the ray "meets" the bank: its first metre (v2 to v4), or with puffs (sutro-s05-5) some metres in, where the fog is
  // thick enough to be seen. A ray that only grazes a crest's faint edge then takes the light of the lump behind it; the
  // edge's own light counts by how much of it there is. (Met at the first metre, a faint edge set the light of the whole
  // pixel, by the jitter of the march: speckle in every shaded hollow.)
  float skin = uFluff > 0.0 ? .12 * uSoft : -1.0;
  if (tB > 0.0) {
    for (int k = 0; k < 6; k++) {
      float tm = .5 * (tA + tB);
      vec3 p = ro + rd * tm;
      if (surfaceAt(p.xz) - p.y > -1.0 - uFluff - 3.0 * uFuzz || spillAt(p) > 0.0) tB = tm; else tA = tm;
    }
    float tStart = tA;
    if (uFluff > 0.0) {
      // sutro-s05-5: with puffs the ray first crosses open air, mist and thin edges under the puffs' highest reach. Walk
      // that in longer steps (it is thin and smooth) to where it meets the bank, halve back to that place, and start the
      // fine march there with its short first steps: the bank's edge is drawn where it is, with no torn line.
      float t = tA, dtA = max(1.0, tA * .002), ta = tA, tb = -1.0;
      for (int i = 0; i < 96; i++) {
        if (t >= t1 || trans < .006) break;
        float tt = t + dtA * jitter;
        vec3 p = ro + rd * tt;
        float surf = surfaceAt(p.xz), depth = surf - p.y + fluffAt(p);
        if (depth > skin) { tb = tt; break; }
        float dens = uDensity * smoothstep(-1.0, uSoft, depth) + (uFuzz > 0.0 && depth < 0.0 ? uDensity * .05 * exp(depth / uFuzz) : 0.0);
        if (dens > 0.0) {
          float ext = exp(-dens * rimAt(p.xz) * min(dtA, t1 - t)), w = trans * (1.0 - ext);
          acc0Sky += w; acc0Sun += w; trans *= ext;
          if (!seen && w > 0.0) { seen = true; pF = p; surfF = surf; tF = tt; }
        }
        ta = tt; t += dtA; dtA = min(dtA * 1.07, max(2.0, t * .006));
      }
      tStart = t;
      if (tb > 0.0) {
        for (int k = 0; k < 7; k++) {
          float tm = .5 * (ta + tb);
          vec3 pm = ro + rd * tm;
          if (surfaceAt(pm.xz) - pm.y + fluffAt(pm) > skin) tb = tm; else ta = tm;
        }
        tStart = ta;
        hit = true; tS = tb; pS = ro + rd * tb; surfS = surfaceAt(pS.xz);
      }
    }
    float t = tStart, dt = max(.8, tStart * .0016) * uFine;
    for (int i = 0; i < 120; i++) {
      if (t >= t1 || trans < .006) break;
      float tt = t + dt * jitter;
      vec3 p = ro + rd * tt;
      float surf = surfaceAt(p.xz), depth = surf - p.y + fluffAt(p);
      float dens = uDensity * smoothstep(-1.0, uSoft, depth) * rimAt(p.xz);
      // wispy texture in the top metres of the bank (the edge breaks into strands, not a smooth skin)
      if (dens > 0.0 && depth < uSoft * 1.6 && uWisp > 0.0) dens *= mix(1.0, .35 + 1.3 * noise3(vec3(p.x - uTime * 5.0, p.y * 2.5, p.z) * .018), uWisp);
      float core = dens;
      // sutro-s05-5: a thin mist over the top (it thins by e each uFuzz m up): a lump's edge is a soft glow, not a cut line
      if (uFuzz > 0.0 && depth < 0.0) dens += uDensity * .05 * exp(depth / uFuzz) * rimAt(p.xz);
      float sp = spillAt(p), bank = dens;
      dens += sp;
      if (dens > 0.0) {
        float ext = exp(-dens * min(dt, t1 - t)), w = trans * (1.0 - ext);
        if (bank > 0.0) {
          // (the bank's own surface sets the slope and the shading: a wisp in front of it does not)
          if (!hit && core > 0.0 && depth > skin) { hit = true; pS = p; surfS = surf; tS = tt; }
          else if (!hit && !seen) { seen = true; pF = p; surfF = surf; tF = tt; }
          // sky light and sunlight: strong in the top metres, falling into the bank
          float aSky = w * (.6 + .4 * exp(-max(depth, 0.0) * .02)), aSun = w * exp(-max(depth, 0.0) * .05);
          if (hit) { accSky += aSky; accSun += aSun; } else { acc0Sky += aSky; acc0Sun += aSun; }
        } else {
          // a wisp over the ridge: lit by the open sun and sky
          light += w * (uShade * uShadeGain * .9 + sunCol * uSunGain * .85);
        }
        trans *= ext;
      }
      t += dt; dt = min(dt * 1.09, max(1.5, t * .012));
    }
    // (the march ran out of steps inside thin fog over the bank: what is left is the bank)
    if (uFluff > 0.0 && rd.y < 0.0 && trans > .006 && t < t1) {
      if (!hit) { hit = true; pS = ro + rd * t; surfS = surfaceAt(pS.xz); tS = t; }
      accSky += trans * .8; accSun += trans * .5; trans = 0.0;
    }
    if (hit) { tHit = tS; light += bankLight(pS, surfS, tS, rd.y, accSky, accSun, sunCol); }
    if (seen) {
      light += bankLight(pF, surfF, tF, rd.y, acc0Sky, acc0Sun, sunCol);
      if (!hit) { hit = true; tHit = tF; }
    }
  }
  // the ray ends in the solid bank under the floor
  if (solidEnd && trans > .006) { light += trans * uShade * uShadeGain * .7; trans = 0.0; if (!hit) tHit = t1; }
  // sutro-s05-5: a ray that leaves the box through a hollow (under the flat far top, over the local one) ends in the far
  // bank, not in the sky (thin slivers of sky showed along the box's edge)
  if (uFarFlat > 0.0 && !sceneEnd && !solidEnd && rd.y < 0.0 && trans > .006 && t1 >= tBox - 2.0) {
    light += trans * (uShade * .8 * uShadeGain + sunCol * uSunGain * clamp(.55 + .8 * uSun.y, .1, 1.8)); trans = 0.0;
    if (!hit) tHit = t1;
  }
  // look-fix-4: a hill, a roof or the tower's legs under the bank's top are buried: the fog closes over them within
  // uBury m of the surface (a soft line where a slope leaves the bank, nothing seen through the lumps)
  if (uBury > 0.0 && sceneEnd && trans > .006) {
    vec3 ps = ro + rd * t1;
    float d = surfaceAt(ps.xz) - ps.y;
    float b = smoothstep(-.6 * uBury, uBury, d) * rimAt(ps.xz);
    if (b > 0.0) {
      vec3 cb = uShade * uShadeGain * (.75 + .25 * exp(-max(d, 0.0) * .03)) + sunCol * uSunGain * .55 * exp(-max(d, 0.0) * .06) * sunOver(ps);
      light += trans * b * cb; trans *= 1.0 - b;
      if (!hit) tHit = t1;
    }
  }
  float a = 1.0 - trans;
  if (a < .003 && (veil < .003 || rd.y < 0.0)) discard;
  vec3 col = light / max(a, 1e-4);
  // sutro-s05-5: toward the proxy box's edge the lumps' light goes to the flat top's (what the bank past the box takes):
  // no line where the lumps end
  if (uFarFlat > 0.0) {
    vec3 flatTop = uShade * .8 * uShadeGain + sunCol * uSunGain * clamp(.55 + .8 * uSun.y, .1, 1.8);
    col = mix(col, flatTop, smoothstep(.35, .97, tHit / uFarFlat));
  }
  // far fog takes the haze (the sky's colour low down)
  float far = 1.0 - exp(-tHit / uHazeDist);
  col = mix(col, uHaze, far * mix(.7, 1.0, uHorizon));
  if (rd.y >= 0.0 && veil > 0.0) { float v = (1.0 - a) * veil; col = (col * a + uHaze * v) / max(a + v, 1e-4); a += v; }
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const VOLUME_DEFAULTS = Object.freeze({
  soft: 14, // m: the density rises over this depth under the top
  density: 0.16, // per m, inside
  steps: 72,
  box: 9000, // m: half the proxy box's side (inside the camera's far plane, 14 km)
  haze: 9000, // m
  billow: 12, // m: the height of the ~250 m billows
  face: 5.5, // how much a billow's slope toward the sun lights it
  lit: '#ffd6a6', shade: '#8e9dbf', hazeColor: '#c3b9c4', sunGain: 1.0,
  // S05 v3 (all off by default, the v2 look): lumps (m, the ~110 m and ~45 m cauliflower tops), wisps (0..1, strands in
  // the top metres), warm (0..1: 1 takes the sun's own colour, 0 white light), shadeGain (sky light in the lee), self
  // (0..1, the lumps shade each other from a low sun), crease (0..1, darker creases between the lumps), tower ({ at: [x, z], base, top, strength }: its shadow on the
  // bank), spill ({ at: [x, z], radius, top, density }: thin wisps over the ridge, up to `top` m)
  lump: 0, wisp: 0, warm: 1, shadeGain: 0.62, self: 0, crease: 0, tower: null, spill: null,
  // look-fix-4 (all off by default): bury (m: a hill, roof or leg under the bank's top is wholly hidden this far under it),
  // spread (0..1: the lumps cover the whole bank, not patches), cotton (0..1: small puffs in the shading of the top, near the camera)
  bury: 0, spread: 0, cotton: 0,
  // sutro-s05-5 (all off by default): fluff (m: round puffs in the bank's own top, a ragged soft edge), horizon (0..1: the
  // far bank goes wholly into the haze and a thin veil of it stands over the horizon), farFlat (true: the lumps' light
  // eases to the flat far bank's before the box ends), mounds ([{ at: [x, z], radius, top }], at most 2: the bank swells
  // over a ridge to at least `top` m)
  fluff: 0, horizon: 0, farFlat: false, mounds: null,
  fuzz: 0, // m: a thin mist over the top, thinner by e each this many m up (0: none)
  softSun: 0, // m: a wider edge to the shade one lump lays on the next (0: v3, v4)
  round: 0, // 0..0.5: the creases between the lumps are rounded hollows, not sharp lines (0: v3, v4)
  turn: 0, // rad: each finer size of the top's noise is turned by this (0: the v2 to v4 top; the lumps then line up in rows)
  fine: 1, // the first step of the fine march, as a share of the v3 step (a dense bank wants shorter steps: no stipple)
});

/**
 * createFogVolume(scene, { centre: [x, z], radius, top, amp, floor?, soft?, density?, steps?, lit?, shade?, hazeColor? }).
 * Returns { group, update(seconds, camera?), dispose(), info() } like createFogBank.
 */
export function createFogVolume(scene, options) {
  const o = { ...VOLUME_DEFAULTS, ...options };
  const { centre, radius, top, amp = 16 } = o;
  const floor = Number.isFinite(o.floor) ? o.floor : top - amp * 1.25 - o.soft;
  const U = {
    uTime: { value: 0 }, uTop: { value: top }, uAmp: { value: amp }, uSoft: { value: o.soft }, uFloor: { value: floor },
    uDensity: { value: o.density }, uRadius: { value: radius }, uSteps: { value: o.steps }, uHazeDist: { value: o.haze }, uSunGain: { value: o.sunGain }, uBillow: { value: o.billow }, uFace: { value: o.face },
    uLump: { value: o.lump }, uWisp: { value: o.wisp }, uWarm: { value: o.warm }, uShadeGain: { value: o.shadeGain }, uSelf: { value: o.self }, uCrease: { value: o.crease }, uBury: { value: o.bury }, uSpread: { value: o.spread }, uCotton: { value: o.cotton }, uFine: { value: o.fine }, uFluff: { value: o.fluff }, uRound: { value: o.round }, uSoftSun: { value: o.softSun }, uFuzz: { value: o.fuzz }, uTurn: { value: new T.Matrix2().set(Math.cos(o.turn), -Math.sin(o.turn), Math.sin(o.turn), Math.cos(o.turn)) }, uHorizon: { value: o.horizon }, uFarFlat: { value: o.farFlat ? o.box : 0 },
    uMound: { value: [0, 1].map((i) => { const m = o.mounds?.[i]; return m ? new T.Vector4(m.at[0], m.at[1], m.radius, m.top) : new T.Vector4(0, 0, 0, 0); }) }, uTanHalf: { value: Math.tan(Math.PI / 12) },
    uShadow: { value: o.tower ? (o.tower.strength ?? 1) : 0 },
    uTowerXZ: { value: new T.Vector2(...(o.tower?.at ?? [0, 0])) }, uTowerSpan: { value: new T.Vector2(o.tower?.base ?? 0, o.tower?.top ?? 1) },
    uSpillXZ: { value: new T.Vector2(...(o.spill?.at ?? [0, 0])) },
    uSpill: { value: new T.Vector4(o.spill?.radius ?? 1, o.spill?.top ?? 0, o.spill?.density ?? 0, o.spill ? 1 : 0) },
    uCentre: { value: new T.Vector2(centre[0], centre[1]) }, uWind: { value: new T.Vector2(.0021, .0009) },
    uSun: { value: new T.Vector3(.85, .05, .5).normalize() }, uSunColor: { value: new T.Color(1, 1, 1) },
    uLit: { value: new T.Color(o.lit) }, uShade: { value: new T.Color(o.shade) }, uHaze: { value: new T.Color(o.hazeColor) },
  };
  const material = new T.ShaderMaterial({
    uniforms: { ...U, ...lateUniforms }, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, depthTest: false, side: T.BackSide, fog: false,
  });
  const relief = amp * 1.35 + o.billow + o.lump * .65;
  // (with a horizon veil the box stands over the camera, so the rays into the sky get the veil too)
  const yLow = floor - 4, yHigh = Math.max(top + relief + o.fluff + 3 * o.fuzz + 6, o.spill ? o.spill.top + 4 : 0, ...(o.mounds ?? []).map((m) => m.top + relief * .5 + o.fluff + 3 * o.fuzz + 6), o.horizon > 0 ? top + 1600 : 0);
  const geometry = new T.BoxGeometry(o.box * 2, yHigh - yLow, o.box * 2);
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'trailer:fog-volume';
  mesh.position.set(centre[0], (yLow + yHigh) / 2, centre[1]);
  mesh.renderOrder = 40;
  mesh.frustumCulled = false;
  const group = new T.Group();
  group.name = 'trailer:fog-bank';
  group.add(mesh);
  scene.add(group);
  markLate(mesh);
  let sun = null;
  const tmp = new T.Vector3();
  return {
    group,
    update(seconds, camera = null) {
      U.uTime.value = seconds;
      // the box follows the camera (its far faces stay inside the far plane)
      if (camera) mesh.position.set(camera.position.x, (yLow + yHigh) / 2, camera.position.z);
      if (camera?.isPerspectiveCamera) U.uTanHalf.value = Math.tan(T.MathUtils.degToRad(camera.fov) / 2) / (camera.zoom || 1);
      if (!sun || !sun.parent) { sun = null; scene.traverse((l) => { if (!sun && l.isDirectionalLight && l.castShadow) sun = l; }); }
      if (sun) {
        tmp.copy(sun.position).sub(sun.target.position);
        if (tmp.lengthSq() > 1e-6) U.uSun.value.copy(tmp.normalize());
        U.uSunColor.value.copy(sun.color);
      }
    },
    info: () => ({ kind: 'volume', top, amp, floor, radius, soft: o.soft, density: o.density, steps: o.steps, lump: o.lump, wisp: o.wisp, bury: o.bury, cotton: o.cotton, fluff: o.fluff, horizon: o.horizon, mounds: o.mounds?.length ?? 0, self: o.self, towerShadow: U.uShadow.value, spill: Boolean(o.spill), sun: U.uSun.value.toArray().map((v) => +v.toFixed(3)), visible: group.visible }),
    dispose() { scene.remove(group); geometry.dispose(); material.dispose(); },
  };
}
