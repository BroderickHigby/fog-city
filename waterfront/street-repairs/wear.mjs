// Used-road look for the street repairs: drawn and procedural surfaces only (no image files).
//  - greenLaneMaterial: deeper green bike paint, paler along two wheel lines, chipped edges, darker kerb side.
//  - settsMaterial: granite setts from the uv (metres along, across): two stone sets, a tone per sett,
//    an irregular bond, no tile repeat; joints fade out with distance so the air view does not shimmer.
//  - decalMaterial: one mesh of road wear (asphalt patches, manholes, drain grates, oil lines, faded old paint).
//  - hedgeTexture: a leaf canvas for the Pier 5 hedge.
import * as T from 'three';
import { ROAD_OVERLAY_LIGHT_KEY, lightRoadOverlay } from '../night-lights/road-light.js';

export const NOISE = `
float srHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float srNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(srHash(i), srHash(i + vec2(1, 0)), f.x), mix(srHash(i + vec2(0, 1)), srHash(i + vec2(1, 1)), f.x), f.y);
}`;
export const worldVarying = (shader, extraVertex = '') => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vSrWorld;\nvarying vec2 vSrUv;\n${extraVertex}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\nvSrWorld = (modelMatrix * vec4(transformed, 1.)).xyz;\nvSrUv = uv;`);
};

/** SFMTA green. Repair round: '#4b8246' read 89,139,84 in r03 (photo 117,175,100); scaled per channel (not yet pictured). */
export const LANE_GREEN = '#62a453';

/** Green bike paint. uv.x = metres across from the stripe centre (+ toward the kerb), uv.y along; paintHalf.x = half width. */
export function greenLaneMaterial() {
  const m = new T.MeshStandardMaterial({ name: 'fc:bike-lane-green-worn', vertexColors: true, side: T.DoubleSide, transparent: true,
    roughness: 0.78, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  m.onBeforeCompile = (shader) => {
    worldVarying(shader, 'attribute vec2 paintHalf;\nvarying vec2 vSrHalf;');
    shader.vertexShader = shader.vertexShader.replace('vSrUv = uv;', 'vSrUv = uv; vSrHalf = paintHalf;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSrWorld;\nvarying vec2 vSrUv;\nvarying vec2 vSrHalf;\n${NOISE}`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
{
  vec2 w = vSrWorld.xz;
  float x = vSrUv.x, hw = max(vSrHalf.x, .05);
  float far = smoothstep(.01, .08, length(fwidth(w)));
  // Two wheel lines (cars drift over the paint): paler, grey asphalt shows through in spots.
  float q = (abs(x) - .42 * hw) / (.16 * hw); float wheel = exp(-q * q);
  float grain = srNoise(w * 6.1) * .6 + srNoise(w * 1.3 + 3.) * .4;
  float scuff = wheel * (.55 + .45 * srNoise(w * .7 + 11.));
  vec3 asphalt = vec3(.075, .075, .08);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.3, 1.12, 1.22) + .04, scuff * .85);
  float bare = smoothstep(.32, .62, scuff * grain + .18 * srNoise(w * 13.));
  diffuseColor.rgb = mix(diffuseColor.rgb, asphalt, bare * .85 * (1. - far * .6));
  // Kerb side: darker grime and wet streaks toward the gutter and drains.
  float kerb = smoothstep(.35 * hw, hw, x);
  float drain = smoothstep(.6, .9, srNoise(vec2(w.x + w.y, 0.) * .045));
  diffuseColor.rgb *= 1. - kerb * (.22 + .35 * drain) * (.6 + .4 * srNoise(w * 2.2));
  // Mottled film, slow variation along the block.
  diffuseColor.rgb *= .9 + .18 * srNoise(w * .31 + 5.) + .06 * (grain - .5);
  // Chipped edges: ragged near the sides, cleaner mid-lane.
  float edge = hw - abs(x);
  float chip = srNoise(w * 9.) * .07 + srNoise(w * 2.7) * .05;
  float aa = max(fwidth(edge), 1e-4);
  float keep = smoothstep(chip - aa, chip + aa, edge);
  keep = mix(keep, smoothstep(0., .02, edge), far);
  diffuseColor.a *= keep * mix(.95, .9, bare);
}`);
    lightRoadOverlay(shader, 'vSrWorld'); // lit by the street lamps as the asphalt under it is
  };
  m.customProgramCacheKey = () => 'fc-street-repairs-green-v2' + ROAD_OVERLAY_LIGHT_KEY;
  return m;
}

/** Granite setts; uv = (metres along the kerb, metres in from the kerb). Two sett sets, a tone per sett, no repeat. */
export function settsMaterial() {
  const m = new T.MeshStandardMaterial({ name: 'fc:jefferson-setts-v2', color: '#ffffff', roughness: 0.9, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  m.onBeforeCompile = (shader) => {
    worldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSrWorld;\nvarying vec2 vSrUv;\n${NOISE}`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
float srJoint = 0.;
{
  vec2 p = vSrUv;
  // Set A: long grey stones (0.21 x 0.11 m); set B: squarer, warmer, laid in the next zone of the street.
  float zone = step(.5, srNoise(vSrWorld.xz / 9.));
  vec2 size = mix(vec2(.21, .11), vec2(.16, .13), zone);
  float row = floor(p.y / size.y);
  float shift = srHash(vec2(row, 3.1 + zone)) * size.x;
  float col = floor((p.x + shift) / size.x);
  vec2 cell = vec2(col, row);
  vec2 f = vec2(fract((p.x + shift) / size.x) * size.x, fract(p.y / size.y) * size.y);
  float jw = .012 + .006 * srHash(cell + 7.);
  vec2 dEdge = min(f, size - f);
  float d = min(dEdge.x, dEdge.y);
  vec2 fw = fwidth(p);
  float aa = max(max(fw.x, fw.y), 1e-4);
  float stone = smoothstep(jw - aa, jw + aa, d);
  float far = smoothstep(.015, .06, aa);
  float tone = .6 + .75 * srHash(cell + zone * 13.);
  // Repair round: x1.9 on the round-2 tone (read 85,80,76; target 120-140,112-130,104-120 through ACES).
  vec3 greyA = vec3(.285, .266, .238), greyB = vec3(.342, .276, .209);
  vec3 c = mix(greyA, greyB, zone) * tone;
  c *= .92 + .12 * srNoise(p * 37.);
  // Worn crown of each stone is a little lighter; the joints hold dirt.
  c *= 1. + .08 * smoothstep(.02, .05, d);
  vec3 joint = vec3(.035, .033, .03);
  vec3 near = mix(joint, c, stone);
  vec3 mean = mix(greyA, greyB, zone) * .86;
  // Grime: oil and dirt pools, darker toward the kerb gutter.
  float grime = srNoise(vSrWorld.xz * .45) * .6 + srNoise(vSrWorld.xz * 1.7) * .4;
  diffuseColor.rgb = mix(near, mean, far) * (.82 + .3 * grime);
  srJoint = (1. - stone) * (1. - far);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .97, srJoint);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 dx = dFdx(vSrWorld), dy = dFdy(vSrWorld);
  float h = -srJoint * .004;
  vec3 g = normalize(cross(dx, dy));
  float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dy, g), r2 = cross(g, dx);
  float det = dot(dx, r1);
  vec3 grad = sign(det) * (hx * r1 + hy * r2);
  normal = normalize(normal - (mat3(viewMatrix) * grad) * 1.5);
}`);
  };
  m.customProgramCacheKey = () => 'fc-street-repairs-setts-v2';
  return m;
}

/**
 * Road wear decals, one mesh. Per vertex: color (rgba), uv (metres from the decal centre), decalHalf, decalShape:
 * 0 asphalt patch (ragged edge, mottled), 1 manhole cover, 2 drain grate, 3 oil line (soft across), 4 faded old paint.
 */
export function decalMaterial() {
  const m = new T.MeshStandardMaterial({ name: 'fc:road-wear', vertexColors: true, transparent: true, roughness: 0.86, metalness: 0,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (shader) => {
    worldVarying(shader, 'attribute vec2 decalHalf;\nattribute float decalShape;\nvarying vec2 vSrHalf;\nvarying float vSrShape;');
    shader.vertexShader = shader.vertexShader.replace('vSrUv = uv;', 'vSrUv = uv; vSrHalf = decalHalf; vSrShape = decalShape;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSrWorld;\nvarying vec2 vSrUv;\nvarying vec2 vSrHalf;\nvarying float vSrShape;\n${NOISE}`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
float srMetal = 0.;
{
  vec2 u = vSrUv, h = vSrHalf, w = vSrWorld.xz;
  vec2 e = h - abs(u);
  float aa = max(fwidth(min(e.x, e.y)), 1e-4);
  float a = 1.;
  if (vSrShape < .5) {
    float rag = srNoise(w * 2.3) * .35 + srNoise(w * 7.) * .12;
    float d = min(e.x, e.y) - rag * min(h.x, h.y) * .6;
    a = smoothstep(0., .06 + aa, d);
    diffuseColor.rgb *= .85 + .3 * srNoise(w * 3.1) + .08 * srNoise(w * 19.);
  } else if (vSrShape < 1.5) {
    float r = length(u) / h.x;
    a = 1. - smoothstep(1. - aa / h.x * 2., 1., r);
    float rim = smoothstep(.84, .88, r);
    vec2 g = fract(u * 9.) - .5;
    float stud = smoothstep(.18, .12, length(g)) * (1. - rim);
    diffuseColor.rgb *= mix(.75 + .5 * stud, 1.45, rim) * (.85 + .3 * srNoise(w * 11.));
    srMetal = .55;
  } else if (vSrShape < 2.5) {
    float frame = step(min(e.x, e.y), .05);
    float slot = step(.45, fract(u.x / (2. * h.x) * 9.));
    diffuseColor.rgb *= mix(mix(1.4, .25, slot), 1.6, frame);
    a = smoothstep(0., aa, min(e.x, e.y));
    srMetal = .45;
  } else if (vSrShape < 3.5) {
    float across = abs(u.x) / h.x;
    a = (1. - smoothstep(.2, 1., across)) * (.45 + .55 * srNoise(vec2(w.x + w.y, w.x - w.y) * .35));
    a *= .6 + .4 * srNoise(w * 4.);
  } else {
    float d = min(e.x, e.y);
    a = smoothstep(0., .03 + aa, d) * smoothstep(.35, .75, srNoise(w * 3.3) * .7 + srNoise(w * 11.) * .3);
  }
  diffuseColor.a *= a;
}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\nmetalnessFactor = max(metalnessFactor, srMetal);`);
    lightRoadOverlay(shader, 'vSrWorld'); // a patch under a street lamp is lit as the asphalt round it is
  };
  m.customProgramCacheKey = () => 'fc-street-repairs-wear-v1' + ROAD_OVERLAY_LIGHT_KEY;
  return m;
}

/** Clipped privet/boxwood leaf face, 2 m square tile, drawn once. Colour sampled from the Pier 5 west frame. */
export function hedgeTexture() {
  if (typeof document === 'undefined') return null;
  const size = 256, cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#2e3a20'; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * size, y = rnd() * size, r = 1.6 + rnd() * 3.2, lit = rnd();
    const v = 0.55 + lit * 0.75;
    g.fillStyle = `rgb(${(84 * v) | 0},${(104 * v) | 0},${(56 * v) | 0})`;
    g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2); g.fill();
    if (lit > 0.75) { g.fillStyle = 'rgba(190,210,120,0.28)'; g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.45, r * 0.25, 0, 0, Math.PI * 2); g.fill(); }
  }
  // A few dark holes in the clipped face.
  for (let i = 0; i < 70; i++) { g.fillStyle = 'rgba(10,16,6,0.55)'; g.beginPath(); g.arc(rnd() * size, rnd() * size, 1 + rnd() * 2.5, 0, Math.PI * 2); g.fill(); }
  const tex = new T.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
