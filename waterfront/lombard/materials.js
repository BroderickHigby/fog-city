// Materials for the Lombard Street block. The surface detail is drawn in the shader from the pattern id and the
// pattern coordinates (metres) that mesher.js stores per vertex, so the block needs no image files and stays
// sharp from 5 m: red brick pavers in running bond, board-marked concrete, clipped box leaves, mulch, stucco,
// half-timbering, slate, clay tile. Each pattern bends the normal a little and shades the colour; both fade out
// when a pixel covers more than a few centimetres, so nothing shimmers from the air.
// Night: the shared fcNight (src/render/materials.ts) lights the rooms and the lamp pools. Rain: fcWet darkens
// the pavers and makes them glossy.
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';

export const PAT = Object.freeze({
  plain: 0, paver: 1, concrete: 2, mulch: 3, hedge: 4, asphalt: 5, stucco: 6, brick: 7, timber: 8, gravel: 9,
  slate: 10, tile: 11, panel: 12, herringbone: 13, siding: 14, ivy: 15, bark: 16, shingle: 17, blossom: 18,
});

/** World positions of the street lamp heads (set by lamps.js); a lamp at y < -1000 is off. */
export const LAMPS = { value: Array.from({ length: 8 }, () => new T.Vector3(0, -1e4, 0)) };
export function setLamps(points) { LAMPS.value.forEach((v, i) => { const p = points[i]; if (p) v.set(p[0], p[1], p[2]); else v.set(0, -1e4, 0); }); }

const COMMON = /* glsl */ `
float lbHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lbHash3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float lbNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lbHash(i), lbHash(i + vec2(1, 0)), f.x), mix(lbHash(i + vec2(0, 1)), lbHash(i + vec2(1, 1)), f.x), f.y);
}
float lbFbm(vec2 p){ return lbNoise(p) * 0.55 + lbNoise(p * 2.3 + 7.1) * 0.3 + lbNoise(p * 5.9 + 3.3) * 0.15; }
// Nearest feature point of a jittered grid: xy = offset to it, z = its random number.
vec3 lbCell(vec2 p){
  vec2 i = floor(p), f = fract(p); float best = 9.0; vec3 out3 = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); float h = lbHash(i + g);
    vec2 o = g + vec2(h, fract(h * 57.31)) * 0.8 + 0.1 - f; float d = dot(o, o);
    if (d < best) { best = d; out3 = vec3(o, h); }
  }
  return out3;
}
// The same in space (for round things): xyz = offset to the nearest point, w = its random number.
vec4 lbCell3(vec3 p){
  vec3 i = floor(p), f = fract(p); float best = 9.0; vec4 o = vec4(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)); float h = lbHash3(i + g);
    vec3 r = g + vec3(h, fract(h * 57.31), fract(h * 113.7)) * 0.8 + 0.1 - f; float d = dot(r, r);
    if (d < best) { best = d; o = vec4(r, h); }
  }
  return o;
}
vec3 lbBump(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir){
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos), n = surfNorm;
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * n - grad);
}
uniform vec3 lbLamps[8];
// Warm pools under the street lamps at night (the block has no real lights).
float lbPool(vec3 w){
  float pool = 0.0;
  for (int i = 0; i < 8; i++) { vec3 d = w - lbLamps[i]; float h = max(0.0, -d.y); pool += step(-900.0, lbLamps[i].y) * (h / (h + 2.0)) / (1.0 + dot(d.xz, d.xz) / 46.0 + dot(d.xz, d.xz) * dot(d.xz, d.xz) / 9000.0); }
  return pool;
}
`;

const PATTERN = /* glsl */ `
varying vec2 vPatUv;
varying float vPat;
varying vec3 vPatWorld;
float lbPix; // metres of the pattern in a pixel, set before lbSurface
// rgb tint (multiplies the vertex colour), a = height in metres.
vec4 lbSurface(int pat, vec2 q, vec3 w){
  vec3 t = vec3(1.0); float h = 0.0;
  if (pat == 1) {            // brick pavers, running bond along q.x: 20 cm x 10 cm, 7 mm joints, worn and stained
    float row = floor(q.y / 0.103); float fy = fract(q.y / 0.103);
    float bx = q.x / 0.206 + 0.5 * mod(row, 2.0); float col = floor(bx); float fx = fract(bx);
    float jy = smoothstep(0.0, 0.07, min(fy, 1.0 - fy)), jx = smoothstep(0.0, 0.035, min(fx, 1.0 - fx));
    float face = jy * jx;
    float r = lbHash(vec2(col, row)), r2 = lbHash(vec2(row, col) + 3.7);
    // the pavers of the photographs: dark red, some plum, some orange-red, a few nearly black
    vec3 brickCol = mix(vec3(0.27, 0.060, 0.045), vec3(0.40, 0.105, 0.070), r);
    brickCol = mix(brickCol, vec3(0.17, 0.045, 0.05), smoothstep(0.72, 1.0, r2) * 0.8);
    brickCol = mix(brickCol, vec3(0.46, 0.17, 0.10), smoothstep(0.9, 1.0, lbHash(vec2(col * 1.7, row * 0.3))) * 0.6);
    float grit = lbNoise(q * 60.0) * 0.5 + lbNoise(q * 190.0) * 0.5;
    brickCol *= 0.86 + 0.28 * grit;
    // tyre lines: the middle of each wheel track is darker and smoother
    float track = exp(-pow((abs(q.y) - 0.85) / 0.42, 2.0));
    brickCol *= 1.0 - 0.16 * track * (0.6 + 0.4 * lbNoise(vec2(q.x * 0.6, q.y * 3.0)));
    brickCol *= 0.90 + 0.2 * lbNoise(q * 0.9 + 11.0);
    vec3 joint = vec3(0.30, 0.26, 0.23) * (0.75 + 0.4 * lbNoise(q * 40.0));
    t = mix(joint, brickCol, face) / vec3(0.31, 0.078, 0.055);
    h = 0.004 * face + 0.0012 * grit * face - 0.0015 * (r - 0.5);
  } else if (pat == 13) {    // herringbone brick paving on the walks at the two ends: 20 cm x 10 cm
    vec2 p = q / 0.103; vec2 i = floor(p); vec2 f = fract(p);
    float m = mod(i.x + i.y, 4.0);
    // pairs along x on two phases, along y on the others: a 2 x 1 herringbone
    float along = step(m, 1.5);
    vec2 id = along > 0.5 ? vec2(floor((i.x - mod(i.x + i.y, 2.0)) ), i.y) : vec2(i.x, floor(i.y - mod(i.x + i.y, 2.0)));
    float e = along > 0.5 ? min(f.y, 1.0 - f.y) : min(f.x, 1.0 - f.x);
    float face = smoothstep(0.0, 0.07, e);
    float r = lbHash(id);
    vec3 brickCol = mix(vec3(0.29, 0.075, 0.055), vec3(0.40, 0.12, 0.08), r) * (0.85 + 0.3 * lbNoise(q * 70.0));
    t = mix(vec3(0.30, 0.27, 0.24), brickCol, face) / vec3(0.31, 0.078, 0.055);
    h = 0.003 * face;
  } else if (pat == 2) {     // cast concrete: sand grain, pour lines every 30 cm, drip stains, moss at the foot
    float n = lbFbm(q * 6.0), fine = lbNoise(q * 140.0);
    float line = 1.0 - smoothstep(0.0, 0.012, abs(fract(q.y / 0.30) - 0.5) * 0.30);
    float drip = smoothstep(0.55, 0.9, lbNoise(vec2(q.x * 7.0, q.y * 0.6)));
    t = vec3(0.84 + 0.22 * n + 0.08 * fine) * (1.0 - 0.10 * line) * (1.0 - 0.16 * drip);
    t = mix(t, t * vec3(0.78, 0.92, 0.70), 0.35 * smoothstep(0.6, 0.85, lbNoise(q * 2.1 + 5.0)));
    h = 0.0015 * fine - 0.002 * line;
  } else if (pat == 3) {     // bed ground under the shrubs: low leaves over dark mulch, fallen petals
    vec3 c = lbCell(q * 7.0); float leaf = 1.0 - smoothstep(0.18, 0.5, length(c.xy));
    float n = lbFbm(q * 1.6), fine = lbNoise(q * 45.0);
    vec3 soil = vec3(0.19, 0.14, 0.10) * (0.7 + 0.6 * fine);
    vec3 green = mix(vec3(0.07, 0.17, 0.05), vec3(0.20, 0.36, 0.10), c.z) * (0.7 + 0.6 * n);
    vec3 col = mix(soil, green, max(leaf, smoothstep(0.35, 0.7, n)));
    col = mix(col, vec3(0.85, 0.62, 0.72), step(0.985, lbHash(floor(q * 40.0))) * 0.8);
    t = col / vec3(0.13, 0.22, 0.08);
    h = 0.015 * leaf;
  } else if (pat == 4) {     // clipped box hedge: small leaves, lighter new growth on top
    vec3 c = lbCell(q * 38.0); float leaf = 1.0 - smoothstep(0.05, 0.42, length(c.xy));
    // the single leaves fade to their mean before a pixel covers one
    float sharp = 1.0 - smoothstep(0.12, 0.42, lbPix * 38.0); leaf = mix(0.32, leaf, sharp); c.z = mix(0.5, c.z, sharp);
    float clump = lbFbm(q * 5.0), big = lbNoise(q * 1.3);
    t = mix(vec3(0.45, 0.58, 0.36), vec3(1.25, 1.30, 0.95), leaf * (0.35 + 0.65 * c.z)) * (0.72 + 0.5 * clump) * (0.85 + 0.3 * big);
    h = 0.014 * leaf + 0.03 * clump;
  } else if (pat == 5) {     // asphalt
    float n = lbNoise(q * 90.0), m = lbFbm(q * 1.7);
    t = vec3(0.8 + 0.3 * n) * (0.88 + 0.24 * m); h = 0.002 * n;
  } else if (pat == 6) {     // painted stucco: soft trowel marks, a little weather under ledges
    float n = lbFbm(q * 3.5), fine = lbNoise(q * 80.0);
    t = vec3(0.93 + 0.10 * n + 0.04 * fine); h = 0.0012 * fine + 0.002 * n;
  } else if (pat == 7) {     // brick wall, 7.5 cm courses
    float row = floor(q.y / 0.075), fy = fract(q.y / 0.075);
    float bx = q.x / 0.215 + 0.5 * mod(row, 2.0); float fx = fract(bx);
    float face = smoothstep(0.0, 0.12, min(fy, 1.0 - fy)) * smoothstep(0.0, 0.04, min(fx, 1.0 - fx));
    float r = lbHash(vec2(floor(bx), row));
    t = mix(vec3(1.5, 1.5, 1.45), vec3(0.8 + 0.4 * r, 0.85 + 0.25 * r, 0.9 + 0.2 * r), face) * (0.9 + 0.2 * lbNoise(q * 50.0));
    h = 0.005 * face;
  } else if (pat == 8) {     // half-timbering: dark boards on plaster, posts every 0.95 m, rails every 1.5 m, braces
    vec2 p = vec2(q.x / 0.95, q.y / 1.5); vec2 f = fract(p); vec2 i = floor(p);
    float post = 1.0 - smoothstep(0.045, 0.06, min(f.x, 1.0 - f.x) * 0.95);
    float rail = 1.0 - smoothstep(0.05, 0.065, min(f.y, 1.0 - f.y) * 1.5);
    float dir = mod(i.x + i.y, 2.0) < 0.5 ? f.x : 1.0 - f.x;
    float brace = (1.0 - smoothstep(0.035, 0.05, abs(dir - f.y) * 0.75)) * step(0.5, lbHash(i + 2.0));
    float wood = max(max(post, rail), brace);
    t = mix(vec3(0.94 + 0.1 * lbFbm(q * 4.0)), vec3(0.23, 0.30, 0.52) * (0.85 + 0.3 * lbNoise(vec2(q.x * 40.0, q.y * 3.0))), wood);
    h = 0.012 * wood;
  } else if (pat == 9) {     // roof: gravel on tar, patches
    float n = lbNoise(q * 60.0), m = lbFbm(q * 0.6);
    t = vec3(0.82 + 0.3 * n) * (0.8 + 0.4 * m); h = 0.003 * n;
  } else if (pat == 10 || pat == 17) {  // slate (10) or wood shingles (17): 18 cm courses, 22 cm tabs
    float row = floor(q.y / 0.18), fy = fract(q.y / 0.18);
    float bx = q.x / 0.22 + 0.5 * mod(row, 2.0); float fx = fract(bx);
    float r = lbHash(vec2(floor(bx), row));
    float gap = 1.0 - smoothstep(0.0, 0.035, min(fx, 1.0 - fx));
    t = vec3(0.78 + 0.4 * r) * (1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.14, fy))) * (1.0 - 0.3 * gap);
    if (pat == 17) t *= vec3(1.0, 0.94, 0.86) * (0.85 + 0.3 * lbNoise(vec2(q.x * 60.0, q.y * 2.0)));
    h = 0.008 * fy;
  } else if (pat == 11) {    // clay barrel tile: 24 cm barrels, 38 cm courses
    float fx = fract(q.x / 0.24), row = floor(q.y / 0.38), fy = fract(q.y / 0.38);
    float barrel = sin(fx * 3.14159);
    float r = lbHash(vec2(floor(q.x / 0.24), row));
    t = vec3(0.72 + 0.4 * barrel) * (0.82 + 0.36 * r) * (1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.1, fy)));
    h = 0.03 * barrel + 0.01 * fy;
  } else if (pat == 12) {    // panelled doors: 60 cm x 45 cm raised panels
    vec2 f = vec2(fract(q.x / 0.60), fract(q.y / 0.45));
    float e = min(min(f.x, 1.0 - f.x) * 0.60, min(f.y, 1.0 - f.y) * 0.45);
    float bevel = smoothstep(0.012, 0.045, e);
    t = vec3(0.80 + 0.22 * bevel); h = 0.01 * bevel;
  } else if (pat == 14) {    // lapped siding, 14 cm
    float f = fract(q.y / 0.14);
    h = 0.010 * smoothstep(0.0, 0.12, f) * (1.0 - f);
    t = vec3(1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.14, f)));
  } else if (pat == 15) {    // ivy and low planting
    vec3 c = lbCell(q * 14.0); float leaf = 1.0 - smoothstep(0.10, 0.45, length(c.xy));
    t = mix(vec3(0.35, 0.42, 0.30), vec3(1.15, 1.25, 0.85), leaf * (0.4 + 0.6 * c.z)) * (0.75 + 0.5 * lbFbm(q * 2.0));
    h = 0.02 * leaf;
  } else if (pat == 18) {    // a mass of small blossom (bougainvillea bracts), a few leaves showing through
    vec3 c = lbCell(q * 30.0); float petal = 1.0 - smoothstep(0.08, 0.46, length(c.xy));
    float clump = lbFbm(q * 2.2);
    t = mix(vec3(0.42, 0.40, 0.46), vec3(1.25, 1.12, 1.22), petal * (0.4 + 0.6 * c.z)) * (0.7 + 0.55 * clump);
    t = mix(t, vec3(0.30, 0.75, 0.20), step(0.9, c.z) * petal * 0.8);
    h = 0.02 * petal + 0.05 * clump;
  } else if (pat == 16) {    // bark
    float n = lbNoise(vec2(q.x * 28.0, q.y * 5.0));
    t = vec3(0.75 + 0.5 * n); h = 0.006 * n;
  }
  return vec4(t, h);
}
`;

function patterned(material, key, { wet = false } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.uniforms.fcWet = fcUniforms.fcWet;
    shader.uniforms.lbLamps = LAMPS;
    shader.vertexShader = 'attribute vec2 patUv;\nattribute float pat;\nvarying vec2 vPatUv;\nvarying float vPat;\nvarying vec3 vPatWorld;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPatUv = patUv; vPat = pat;\nvPatWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'uniform float fcNight;\nuniform float fcWet;\n' + COMMON + PATTERN + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        int patId = int(vPat + 0.5);
        float patPix = max(length(fwidth(vPatUv)), 1e-5);
        float patNear = 1.0 - smoothstep(0.012, 0.05, patPix);
        float patMid = 1.0 - smoothstep(0.04, 0.22, patPix);
        lbPix = patPix;
        vec4 patS = lbSurface(patId, vPatUv, vPatWorld);
        float patH = patS.a * patNear;
        // far away a pattern becomes its mean tint (about 1), so the colour does not change with distance
        diffuseColor.rgb *= mix(vec3(1.0), patS.rgb, max(patNear, 0.75 * patMid));
`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ${wet ? 'float lbWet = fcWet * ((patId == 1 || patId == 13 || patId == 5 || patId == 2) ? 1.0 : 0.0) * (0.7 + 0.3 * lbNoise(vPatWorld.xz * 0.4)); diffuseColor.rgb *= 1.0 - 0.3 * lbWet; roughnessFactor = mix(roughnessFactor, 0.16, 0.85 * lbWet);' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float patNight = smoothstep(0.15, 0.9, fcNight);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.66, 0.34) * patNight * min(lbPool(vPatWorld), 1.3) * 0.85;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (patNear > 0.0) {
          vec2 patD = vec2(dFdx(patH), dFdy(patH));
          float patLim = 0.6 * length(fwidth(-vViewPosition)) * 0.7071;
          patD = clamp(patD, -vec2(patLim), vec2(patLim));
          normal = lbBump(-vViewPosition, normal, patD, faceDirection);
        }`);
  };
  material.customProgramCacheKey = () => 'lombard-pattern-' + key;
  return material;
}

/**
 * The hydrangea shader, on the instanced shrub domes and the flower heads. Object space: the dome is a unit
 * sphere. The instance colour is the plant's flower colour; leaves are drawn green whatever it is.
 * heads = false: the dome (big leaves, and painted flower heads that stand in for the modelled ones far away).
 * heads = true: one mophead (florets).
 */
function hydrangea(material, heads) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.uniforms.lbLamps = LAMPS;
    shader.vertexShader = 'varying vec3 vObj;\nvarying vec3 vPatWorld;\nvarying float vSeed;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vObj = position;
        #ifdef USE_INSTANCING
          vPatWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vSeed = fract(instanceMatrix[3].x * 0.731 + instanceMatrix[3].z * 0.377);
        #else
          vPatWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vSeed = 0.0;
        #endif`);
    shader.fragmentShader = 'uniform float fcNight;\nvarying vec3 vObj;\nvarying vec3 vPatWorld;\nvarying float vSeed;\n' + COMMON + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 hyFlower = diffuseColor.rgb;
        float hyPix = length(fwidth(vObj));
        float hyH = 0.0;
        vec3 hyRuffle = vec3(0.0);
        ${heads ? `
        // a mophead: florets a quarter of its radius across, each with four petals and a pale eye
        vec3 hp = normalize(vObj);
        vec4 hc = lbCell3(hp * HY_FREQ + vSeed * 17.0);
        float hr = length(hc.xyz);
        float floret = 1.0 - smoothstep(0.26, 0.5, hr);
        float petal = 0.6 + 0.4 * cos(atan(hc.y, hc.x + hc.z) * 4.0 + hc.w * 6.0);
        float hyNear = 1.0 - smoothstep(0.03, 0.11, hyPix * HY_FREQ / 4.3);
        vec3 hyCol = hyFlower * mix(vec3(0.50, 0.48, 0.54), vec3(1.12, 1.10, 1.08), floret * petal * (0.65 + 0.35 * hc.w));
        hyCol = mix(hyCol, mix(hyFlower, vec3(0.95, 0.95, 0.80), 0.6), (1.0 - smoothstep(0.0, 0.11, hr)) * 0.7);
        // heads go green and cream toward the underside, where the florets are young
        float hyUnder = (HY_FREQ > 10.0 ? 0.18 : 0.6) * smoothstep(0.05, -0.75, hp.y);
        vec3 hyUnderCol = HY_FREQ > 10.0 ? hyFlower * vec3(0.5, 0.62, 0.5) : vec3(0.42, 0.52, 0.24);
        hyCol = mix(hyCol, hyUnderCol, hyUnder);
        vec3 hyFlat = mix(hyFlower * 0.86, hyUnderCol, 0.75 * hyUnder);
        hyRuffle = normalize(hc.xyz + 1e-4) * (HY_FREQ > 10.0 ? 0.85 : 0.3) * (0.4 + 0.6 * hyNear);
        diffuseColor.rgb = mix(hyFlat, hyCol, hyNear) * (0.80 + 0.26 * smoothstep(-0.6, 0.9, hp.y));
        hyH = 0.09 * floret * hyNear * 4.3 / HY_FREQ;
        ` : `
        // the shrub: leaves the size of a hand, darker toward the inside and the ground; and, painted, the
        // flower heads that are not modelled (all of them from far away)
        vec3 dp = normalize(vObj);
        vec4 lc = lbCell3(dp * 6.6 + vSeed * 9.0);
        // a leaf is longer than it is wide, each turned its own way
        vec3 la = normalize(vec3(lc.w - 0.5, fract(lc.w * 7.3) - 0.3, fract(lc.w * 3.1) - 0.5));
        float lAlong = dot(lc.xyz, la); float lr = length(lc.xyz - la * lAlong * 0.55);
        float leaf = 1.0 - smoothstep(0.24, 0.40, lr);
        float vein = 1.0 - smoothstep(0.0, 0.035, length(lc.xyz - la * lAlong));
        vec3 leafCol = mix(vec3(0.035, 0.10, 0.03), vec3(0.15, 0.31, 0.065), leaf * (0.4 + 0.6 * lc.w));
        leafCol = mix(leafCol, vec3(0.24, 0.42, 0.12), vein * leaf * 0.45);
        leafCol *= 0.5 + 0.65 * smoothstep(-0.5, 0.9, dp.y);
        // near the car the modelled leaves lie over this: it is the shade between them
        leafCol *= mix(0.5, 1.0, smoothstep(0.012, 0.05, hyPix));
        vec4 fc2 = lbCell3(dp * 2.35 + vSeed * 31.0 + 4.0);
        float fr = length(fc2.xyz);
        float flowerMask = (1.0 - smoothstep(0.27, 0.36, fr)) * step(0.16, fc2.w) * smoothstep(-0.30, 0.2, dp.y);
        float hyFar = smoothstep(0.012, 0.05, hyPix);
        vec4 floretC = lbCell3(dp * 15.0);
        vec3 paint = hyFlower * mix(0.66, 1.10, (1.0 - smoothstep(0.22, 0.5, length(floretC.xyz))) * (0.5 + 0.5 * floretC.w));
        // each painted head a little off its plant's colour, paler at its middle
        paint = mix(paint, vec3(0.93, 0.92, 0.84), 0.35 * step(0.82, fc2.w) + 0.18 * (1.0 - fr / 0.33));
        diffuseColor.rgb = mix(leafCol, paint, flowerMask * mix(float(HY_PAINT), 1.0, hyFar));
        hyH = (0.07 * leaf + 0.12 * flowerMask) * (1.0 - smoothstep(0.02, 0.1, hyPix));
        `}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.66, 0.34) * smoothstep(0.15, 0.9, fcNight) * min(lbPool(vPatWorld), 1.3) * 0.55;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 hyD = vec2(dFdx(hyH), dFdy(hyH));
          float hyLim = 0.6 * length(fwidth(-vViewPosition)) * 0.7071;
          normal = lbBump(-vViewPosition, normal, clamp(hyD * 0.5, -vec2(hyLim), vec2(hyLim)), faceDirection);
          normal = normalize(normal + hyRuffle * 0.55);
        }`);
  };
  material.customProgramCacheKey = () => 'lombard-hydrangea-' + (heads ? 'head-' + material.defines.HY_FREQ : 'dome-' + material.defines.HY_PAINT);
  return material;
}

/** Glass: dark and reflective by day; at night the panes with light = 1 are lit rooms (each its own warmth). */
function glassMaterial() {
  const m = new T.MeshStandardMaterial({ name: 'lombard:glass', vertexColors: true, roughness: 0.07, metalness: 0.2, envMapIntensity: 1.5, emissive: new T.Color(0xffa24e), emissiveIntensity: 1 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.vertexShader = 'attribute vec2 patUv;\nattribute float light;\nvarying vec2 vLitUv;\nvarying float vLitK;\nvarying vec3 vLitW;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLitUv = patUv;\nvLitK = light;\nvLitW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'uniform float fcNight;\nvarying vec2 vLitUv;\nvarying float vLitK;\nvarying vec3 vLitW;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float litNight = smoothstep(0.15, 0.9, fcNight);
      // light: 0 dark pane, 1..2 a lit room (the fraction picks its warmth and brightness)
      float litOn = step(0.5, vLitK);
      float litR = fract(vLitK * 7.31);
      vec3 litTint = litR > 0.82 ? vec3(0.55, 0.85, 1.6) : mix(vec3(1.0, 0.70, 0.42), vec3(1.0, 0.95, 0.80), litR);
      float litPane = 0.9 + 0.1 * sin(vLitUv.x * 9.0) * sin(vLitUv.y * 7.0);
      totalEmissiveRadiance *= litOn * litNight * 2.3 * (0.45 + 0.9 * litR) * litPane * litTint;`);
  };
  m.customProgramCacheKey = () => 'lombard-glass';
  return m;
}

export function createMaterials() {
  const surface = (name, o, opts) => patterned(new T.MeshStandardMaterial({ name, vertexColors: true, metalness: 0, ...o }), name, opts);
  // The paving sits on the plane the tyres run on, 22 cm over the terrain mesh; the offset keeps it over the
  // city's own road ribbon where that pokes up at a terrain crease.
  const paving = surface('lombard:paving', { roughness: 0.82, envMapIntensity: 0.45, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, { wet: true });
  const stone = surface('lombard:stone', { roughness: 0.9, envMapIntensity: 0.3 }, { wet: true });
  const planting = surface('lombard:planting', { roughness: 0.95, envMapIntensity: 0.25 });
  const wall = surface('lombard:wall', { roughness: 0.82, envMapIntensity: 0.4 });
  const roof = surface('lombard:roof', { roughness: 0.92, envMapIntensity: 0.3 });
  const metal = new T.MeshStandardMaterial({ name: 'lombard:metal', vertexColors: true, roughness: 0.42, metalness: 0.6, envMapIntensity: 0.8 });
  const dome = (paint) => { const m = new T.MeshStandardMaterial({ name: 'lombard:hydrangea', roughness: 0.9, metalness: 0, envMapIntensity: 0.25 }); m.defines = { HY_PAINT: paint ? 1 : 0 }; return hydrangea(m, false); };
  const headOf = (name, freq) => { const m = new T.MeshStandardMaterial({ name, roughness: 0.85, metalness: 0, envMapIntensity: 0.3 }); m.defines = { HY_FREQ: freq }; return hydrangea(m, true); };
  // leaf: the single leaves of the hydrangeas near the car
  const leaf = new T.MeshStandardMaterial({ name: 'lombard:leaf', roughness: 0.72, metalness: 0, envMapIntensity: 0.3, side: T.DoubleSide });
  // head: a hydrangea mophead; blossom: a mass of small bracts or leaves (the bougainvillea, the garden shrubs)
  const head = headOf('lombard:hydrangea-head', '4.3'), blossom = headOf('lombard:blossom', '15.0');
  return { paving, stone, planting, wall, roof, metal, glass: glassMaterial(), domePlain: dome(false), head, leaf, blossom };
}
