// Cast concrete for harbor-grade: one MeshStandardMaterial with a procedural pour, no textures.
//
// Decks are scored into slabs about 1.8 m along the wall by 2.4 m across, the way a waterfront
// promenade is poured and saw-cut. Each joint is irregular: its position, a slight skew and its
// width vary per joint, every fifth joint is a wider sealed expansion joint, and some slabs carry
// a hairline crack. Each slab has its own tint and wear on top of a pour mottle, fine aggregate and
// a cross-broomed grain. Joint grooves and the grain also bend the surface normal. Detail finer
// than a pixel fades to its average, so distant paving does not shimmer.
// The coping is smoother precast in 2.4 m units. The wall face shows form panels, pour lifts and tie
// holes, with a dark wet tidal band and growth near the water and pale drip streaks under the coping.
// Lots use larger, darker, oil-stained slabs. Weather wetness darkens the concrete and lowers its
// roughness.
//
// Vertex inputs (geometry.mjs): slab (vec2: metres along / across), part (PART ids).
import * as T from 'three';

const NOISE = /* glsl */ `
float hgHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hgHash1(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
float hgNoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hgHash(i), hgHash(i + vec2(1, 0)), u.x), mix(hgHash(i + vec2(0, 1)), hgHash(i + vec2(1, 1)), u.x), u.y);
}
float hgFbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * hgNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// Antialiased dark line of half width w at distance d (fw: the distance's screen footprint).
float hgLine(float d, float w, float fw){ return 1.0 - smoothstep(w - fw, w + fw, d); }
// A joint of half width w at distance d, as the share of the pixel it covers (box filter over the
// pixel's footprint fw across the joint), faded to the joints' mean share of the slab (2w / spacing)
// once one pixel spans a fifth of the spacing. A joint seen end-on stays a crisp line far down the
// walk; one seen across thins with distance, as a mip-mapped texture with anisotropic filtering would.
float hgGroove(float d, float w, float fw, float spacing){
  float cover = clamp((w + 0.5 * fw - d) / fw, 0.0, min(1.0, 2.0 * w / fw));
  return mix(cover, 2.0 * w / spacing, smoothstep(0.12, 0.3, fw / spacing));
}
// The grime band of radius r along a joint (smooth falloff), widened by the footprint with its area kept.
float hgHalo(float d, float r, float fw, float spacing){
  float wide = r + fw;
  return mix(r / wide * (1.0 - smoothstep(0.0, wide, d)), r / spacing, smoothstep(0.12, 0.3, fw / spacing));
}
// The slab (pour) the last hgConcrete call shaded, for per-slab texture offsets.
vec2 hgCell;
`;

const FRAGMENT_SURFACE = /* glsl */ `
// Returns the albedo multiplier in .rgb and the bump height in .a, for the current fragment.
vec4 hgConcrete(vec2 slab, float part, vec3 local, float wet, out float rough){
  float fpA = max(fwidth(slab.x), 1e-4), fpB = max(fwidth(slab.y), 1e-4);
  float foot = max(fpA, fpB);                 // metres per pixel on this surface
  hgCell = vec2(0.0);
  if (part < -3.5 && part > -4.5) {
    // Mixed grey setts on the Embarcadero reservation, laid across the walk in
    // staggered courses. The narrow kerbstone is a separate piece at the lip.
    vec2 split = slab + .009 * (vec2(hgNoise(slab * 9.), hgNoise(slab * 12. + 8.)) - .5);
    float row = floor(split.x / .14);
    vec2 cell = vec2(split.x / .14, split.y / .22 + .5 * mod(row, 2.) + .17*hgHash1(row));
    vec2 id = floor(cell);
    float grain = hgNoise(slab * 41.) - .5;
    vec2 edge = min(fract(cell), 1. - fract(cell)) * vec2(.14, .22);
    vec2 pixels = max(vec2(fpA, fpB), vec2(.0005));
    vec2 seams = min(clamp((.003 + .5*pixels - edge)/pixels, 0., 1.), .006/pixels);
    float detail = 1. - smoothstep(.035, .16, foot);
    float joint = mix(.066, max(seams.x, seams.y), detail);
    float shoulder = 1. - smoothstep(.002, .011 + .4*foot, min(edge.x,edge.y));
    float tint = (hgHash(id + 4.19) - .5) * detail;
    vec3 stone = mix(vec3(.40,.42,.46), vec3(.69,.63,.56), hgHash(id + 2.) * detail + .5*(1. - detail));
    stone *= 1. + .38*tint + (.32*grain - .15*shoulder)*detail + .17*(hgNoise(local.xz*.75) - .5);
    vec3 setts = mix(stone, vec3(.22,.23,.24), joint);
    float inside = smoothstep(.16 - .5*fpB, .16 + .5*fpB, slab.y);
    rough = .91;
    return vec4(mix(vec3(.60,.57,.54), setts, inside), inside*detail*(.0035*grain - .0045*shoulder - .002*joint));
  }
  float fine = 1.0 - smoothstep(0.012, 0.05, foot);
  float mid = 1.0 - smoothstep(0.05, 0.22, foot);
  vec3 tint = vec3(1.0);
  float h = 0.0;
  rough = 0.9;
  bool isLot = part > 3.5 && part < 4.5;
  bool isWall = part > 1.5 && part < 2.5;
  bool isCoping = (part > 0.5 && part < 1.5) || part > 4.5;
  bool isEdge = part > 2.5 && part < 3.5;
  // Pour mottle (world-scale) and fine aggregate.
  float mottle = hgFbm(local.xz * 0.35) - 0.5;
  float mottle2 = hgFbm(local.xz * 2.1 + 7.0) - 0.5;
  float grit = (hgNoise(slab * 41.0) - 0.5) * fine + (hgNoise(slab * 97.0 + 3.0) - 0.5) * fine * 0.6;
  // Surface pitting: small air voids left in the pour.
  float pit = smoothstep(0.84, 0.95, hgNoise(slab * 38.0 + 17.0)) * fine;
  tint *= (1.0 + mottle * 0.16 + mottle2 * 0.07 + grit * 0.13) * (1.0 - pit * 0.12);
  h += grit * 0.0009 - pit * 0.0012;
  if (isWall) {
    float along = slab.x, y = local.y;
    // Form panels 3.0 m wide, pour lifts every 1.2 m, tie holes on a 0.6 m grid.
    float pa = along / 3.0, pk = floor(pa + 0.5);
    float panelJ = abs(along - (pk * 3.0 + (hgHash1(pk) - 0.5) * 0.04));
    float lift = abs(fract((y + 2.4) / 1.2 + 0.5) - 0.5) * 1.2;
    float fy = max(fwidth(y), 1e-4);
    float seam = max(hgLine(panelJ, 0.004, fpA) * 0.5, hgLine(lift, 0.003, fy) * 0.35) * mid;
    vec2 tie = abs(fract(vec2(along / 0.6, (y + 2.4) / 0.6)) - 0.5) * 0.6;
    float hole = (1.0 - smoothstep(0.012, 0.012 + max(fpA, fy), length(tie))) * 0.45 * mid;
    float panel = 1.0 + (hgHash(vec2(pk, floor((y + 2.4) / 1.2))) - 0.5) * 0.08;
    tint *= panel * (1.0 - seam) * (1.0 - hole);
    // Rain streaks under the coping: pale vertical drips fading downward.
    float drip = smoothstep(0.55, 0.9, hgNoise(vec2(along * 3.1, 0.0))) * smoothstep(0.6, 2.6, y) * 0.10 * mid;
    tint *= 1.0 + drip;
    // Tidal band: wet dark concrete with green-brown growth, darker toward the water.
    float tidal = 1.0 - smoothstep(0.15, 1.05, y);
    float growth = smoothstep(0.35, 0.75, hgFbm(vec2(along * 0.9, y * 2.6))) * (1.0 - smoothstep(-0.2, 0.7, y));
    tint = mix(tint, tint * vec3(0.55, 0.57, 0.50), tidal * 0.75);
    tint = mix(tint, vec3(0.30, 0.33, 0.24), growth * 0.55);
    tint *= mix(1.0, 0.6, 1.0 - smoothstep(-0.6, 0.05, y));
    rough = mix(0.86, 0.55, tidal);
    h += seam * -0.004 - hole * 0.006;
    return vec4(tint, h);
  }
  if (isCoping) {
    // Precast coping units 2.4 m long with a pencil-edge chamfer line.
    float k = floor(slab.x / 2.4 + 0.5);
    float j = abs(slab.x - k * 2.4);
    float joint = hgLine(j, 0.005, fpA) * mid;
    tint *= (1.0 + (hgHash1(k + 31.0) - 0.5) * 0.06) * 1.05 * (1.0 - joint * 0.55);
    rough = 0.8;
    h += -joint * 0.004;
    return vec4(tint, h);
  }
  // Decks, curb faces, lots and paint: saw-cut slabs.
  bool isPaint = part > 5.5;
  bool widePanels = part < -1.5 && part > -4.5;
  float SA = widePanels ? 3.65 : (isLot || isPaint ? 3.0 : 1.83), SB = widePanels ? 3.05 : (isLot || isPaint ? 3.0 : 2.44), B0 = isLot || isPaint ? 0.0 : 0.5;
  float a = slab.x, b = slab.y - B0;
  float kc = floor(a / SA + 0.5);
  float dA = 1e3, kNear = kc, cut = 0.0, expansion = 0.0;
  for (int i = -1; i <= 1; i++) {
    float k = kc + float(i);
    float jitter = (hgHash1(k) - 0.5) * 0.22, skew = (hgHash1(k + 7.7) - 0.5) * 0.035;
    float wob = (hgNoise(vec2(k * 3.1, b * 0.6)) - 0.5) * 0.025;
    float jointX = k * SA + jitter + b * skew + wob;
    float d = abs(a - jointX);
    if (d < dA) { dA = d; kNear = k; cut = jointX; expansion = mod(k, 5.0) < 0.5 ? 1.0 : 0.0; }
  }
  float jb = floor(b / SB + 0.5);
  float wobB = (hgNoise(vec2(a * 0.45, jb * 5.3)) - 0.5) * 0.03 + (hgHash1(jb + 91.0) - 0.5) * 0.08;
  float dB = isEdge ? 1e3 : abs(b - (jb * SB + wobB));
  if (!isLot && !isPaint && slab.y < 0.6) dB = min(dB, abs(slab.y - 0.5)); // the deck's joint against the coping
  float wA = mix(0.0045, 0.0095, expansion) * (0.75 + hgHash1(kNear + 3.3) * 0.5);
  float wB = 0.0042 * (0.75 + hgHash1(jb + 5.5) * 0.5);
  // Each joint family is filtered over the pixel's footprint along its own axis (hgGroove), so the
  // cuts that run away from the eye stay crisp down the whole walk and no joint shimmers. A kerb face
  // (isEdge) has no cross joints.
  float hasB = isEdge ? 0.0 : 1.0;
  float lineA = hgGroove(dA, wA, fpA, SA), lineB = hgGroove(dB, wB, fpB, SB) * hasB;
  // Grime gathers a few centimetres either side of a joint; it is what makes joints read from afar.
  float grime = max(hgHalo(dA, 0.05, fpA, SA), hgHalo(dB, 0.04, fpB, SB) * hasB);
  float joints = clamp(max(lineA * mix(0.55, 0.7, expansion), lineB * 0.5), 0.0, 1.0);
  // Per slab tint: each pour cured a little lighter or darker, warmer or cooler.
  vec2 cell = vec2(floor(a / SA + 0.5), jb);
  // At the Ferry Building, change pour tone at the cut itself, not halfway across a slab.
  if (part < -4.5) cell = vec2(kNear - step(a, cut), jb - step(b, jb * SB + wobB));
  hgCell = cell;
  float s1 = hgHash(cell + 0.31), s2 = hgHash(cell + 4.7), s3 = hgHash(cell + 8.2);
  vec3 slabTint = vec3(1.0 + (s1 - 0.5) * 0.2) * vec3(1.0 + (s2 - 0.5) * 0.05, 1.0 + (s3 - 0.5) * 0.02, 1.0 - (s2 - 0.5) * 0.05);
  // A few slabs were replaced (paler, smoother) and a few soaked up stains (darker).
  float repair = step(0.94, hgHash(cell + 13.3)), soaked = step(0.95, hgHash(cell + 21.7));
  slabTint *= (1.0 + repair * 0.13) * (1.0 - soaked * 0.14);
  // Weathering over tens of metres: a broad light and dark wash and a warm or cool cast.
  float big = hgFbm(local.xz * 0.045 + 3.0) - 0.5, hueVariation = hgFbm(local.xz * 0.07 + 41.0) - 0.5;
  slabTint *= (1.0 + big * 0.32) * vec3(1.0 + hueVariation * 0.08, 1.0, 1.0 - hueVariation * 0.08);
  // Aggregate: dark and pale grains a few millimetres across.
  float dark = smoothstep(0.8, 0.97, hgNoise(vec2(a, slab.y) * 150.0)) * fine, pale = smoothstep(0.86, 0.98, hgNoise(vec2(a, slab.y) * 120.0 + 9.0)) * fine;
  slabTint *= (1.0 - dark * 0.22) * (1.0 + pale * 0.16);
  // Within a slab: a trowel-swirl cloud, cross-broomed grain, water stains and dark spots.
  float cloud = hgFbm(vec2(a, slab.y) * 0.9 + cell * 3.7) - 0.5;
  float broom = (hgNoise(vec2(a * 55.0, b * 1.8 + cell.x)) - 0.5) * fine;
  float stain = smoothstep(0.6, 0.82, hgFbm(local.xz * 0.16 + 11.0)) * 0.16;
  float spots = smoothstep(0.86, 0.93, hgNoise(local.xz * 2.3 + 5.0)) * 0.12 * fine;
  float crack = 0.0;
  if (hgHash(cell + 9.1) < 0.16) {
    vec2 o = vec2(cell.x * SA, cell.y * SB + B0);
    float ang = hgHash(cell + 2.2) * 3.14159;
    vec2 dir = vec2(cos(ang), sin(ang));
    vec2 q = vec2(a, slab.y) - o;
    float off = dot(q, vec2(-dir.y, dir.x)) + (hgNoise(vec2(dot(q, dir) * 3.0, cell.y)) - 0.5) * 0.12;
    float lenMask = 1.0 - smoothstep(0.3, 0.9, abs(dot(q, dir)) / max(SA, SB));
    crack = hgLine(abs(off), 0.0016, max(fpA, fpB)) * lenMask * mid;
  }
  tint *= slabTint * (1.0 + cloud * 0.11 + broom * 0.07) * (1.0 - joints) * (1.0 - grime * 0.16) * (1.0 - crack * 0.5) * (1.0 - stain) * (1.0 - spots);
  // The grooves bend the normal only while they span pixels (a sub-pixel bump would sparkle).
  h += (-lineA * mix(0.004, 0.008, expansion) - lineB * 0.004) * mid + broom * 0.0007 + cloud * 0.0006 - crack * 0.0015;
  // Dirt-filled joints are rough; feet polish broad patches of the walk a little smoother.
  float polish = smoothstep(0.55, 0.85, hgNoise(local.xz * 0.21 + 23.0));
  rough = 0.9 + (s1 - 0.5) * 0.06 - stain * 0.2 - repair * 0.08 + joints * 0.08 - polish * 0.07;
  if (part > -1.5 && part < 0.5 || part < -4.5) {
    // Sidewalk tops (route strips, harbor decks, the Ferry apron; slab.y metres from the kerb line):
    // road dust and tyre splash darken the first half metre in streaks, and the worn, rounded arris
    // of the kerb is a pale smooth line.
    float kerbside = (1.0 - smoothstep(0.03, 0.55, slab.y)) * step(-0.001, slab.y) * (0.45 + 0.75 * hgNoise(vec2(a * 0.9, 2.7)));
    float arris = hgGroove(slab.y, 0.012, fpB, 1e3) * step(-0.001, slab.y);
    tint *= (1.0 - 0.12 * kerbside) * (1.0 + 0.14 * arris);
    rough = mix(rough, 0.74, arris);
  }
  if (isLot || isPaint) {
    // Weathered lot slabs: darker, with oil drips where cars stand.
    tint *= vec3(0.74, 0.74, 0.75);
    float oil = smoothstep(0.6, 0.86, hgFbm(local.xz * 0.55 + 31.0)) * 0.3;
    tint *= 1.0 - oil;
    rough -= oil * 0.25;
  }
  if (isPaint) {
    // Stall paint: worn white, the slab showing through where tyres scrub it.
    float wear = smoothstep(0.35, 0.75, hgFbm(local.xz * 3.1 + 2.0));
    tint = mix(vec3(3.2, 3.15, 2.95) * (0.85 + cloud * 0.1), tint, wear * 0.55);
    rough = 0.7;
  }
  if (isEdge) tint *= 0.9;
  if (isEdge && slab.y < 0.001) {
    // The road face of a sidewalk kerb (curbs.mjs unfoldCurbFaces: slab.y is minus the depth below
    // the arris). A worn pale arris on top; splash and runoff from the gutter darken the face toward
    // the road in streaks along the kerb, darkest in the line where the face meets the gutter.
    float depth = -slab.y, fy = max(fpB, 1e-4);
    float arris = hgGroove(depth, 0.012, fy, 1e3);
    float streak = hgNoise(vec2(a * 1.7, 4.0)) * 0.6 + hgNoise(vec2(a * 7.3, depth * 6.0)) * 0.4;
    float splash = smoothstep(0.03, 0.15, depth) * (0.55 + 0.6 * streak);
    float gutter = smoothstep(0.125, 0.155 + fy, depth);
    tint *= (1.0 + 0.18 * arris) * (1.0 - 0.24 * splash) * (1.0 - 0.22 * gutter);
    rough = mix(rough, 0.74, arris);
  }
  return vec4(tint, h);
}
// Bump: the screen-space derivative of a height, as three.js perturbNormalArb.
vec3 hgBump(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDirection){
  vec3 vSigmaX = normalize(dFdx(surfPos.xyz)), vSigmaY = normalize(dFdy(surfPos.xyz)), vN = surfNorm;
  vec3 R1 = cross(vSigmaY, vN), R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surfNorm - vGrad);
}
`;

/** Linear base colours (from sRGB): a warm light promenade grey and the darker lot grey. */
export const CONCRETE_SRGB = Object.freeze({ deck: '#b8ac9a', wall: '#a39d92' });

/**
 * The cast-concrete material. `origin` keeps the shader's world-scale noise in small numbers.
 * Returns the material; material.userData.setWet(0..1) eases its wetness.
 */
export function createConcreteMaterial({ origin = [-4000, 0, -1200], name = 'harbor-grade-concrete', brick = null, concrete = null } = {}) {
  const uniforms = { uHgWet: { value: 0 }, uHgOrigin: { value: new T.Vector3(...origin) }, uHgWall: { value: new T.Color(CONCRETE_SRGB.wall) } };
  const mat = new T.MeshStandardMaterial({ name, color: new T.Color(CONCRETE_SRGB.deck), roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if(concrete) shader.uniforms.uMarinaConcrete={value:concrete};
    if(brick) shader.uniforms.uSidewalkBrick={value:brick};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 slab;
attribute float part;
uniform vec3 uHgOrigin;
varying vec2 vHgSlab;
varying float vHgPart;
varying vec3 vHgLocal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vHgSlab = slab;
vHgPart = part;
vHgLocal = (modelMatrix * vec4(transformed, 1.0)).xyz - uHgOrigin;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uHgWet;
${concrete ? 'uniform sampler2D uMarinaConcrete;' : ''}
${brick ? 'uniform sampler2D uSidewalkBrick;' : ''}
uniform vec3 uHgWall;
varying vec2 vHgSlab;
varying float vHgPart;
varying vec3 vHgLocal;
${NOISE}
${FRAGMENT_SURFACE}
float hgRough;
float hgHeight;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec4 hgC = hgConcrete(vHgSlab, vHgPart, vHgLocal, uHgWet, hgRough);
hgHeight = hgC.a;
vec3 hgBase = (vHgPart > 1.5 && vHgPart < 2.5) ? uHgWall : diffuseColor.rgb;
// Wet concrete darkens; growth and the tidal band are already dark.
float hgWet = uHgWet * (vHgLocal.y > 0.9 ? 1.0 : 0.6);
diffuseColor.rgb = hgBase * hgC.rgb * mix(1.0, 0.62, hgWet);
${concrete ? `if (vHgPart < -4.5) {
  // Ferry plaza. Continuous metre coordinates follow the curved curb onto the slope. Each pour reads
  // its own patch of the joint-free scan, so the 2.85 m tile never repeats slab to slab; gradients come
  // from the continuous coordinate (no mip seam at a joint).
  vec2 fUv = vHgSlab / 2.85;
  vec2 fOff = fract(sin(vec2(dot(hgCell, vec2(127.1, 311.7)), dot(hgCell, vec2(269.5, 183.3)))) * 43758.5453);
  vec3 scan = textureGrad(uMarinaConcrete, fUv + fOff * 5., dFdx(fUv), dFdy(fUv)).rgb;
  float tone = dot(scan, vec3(.21,.72,.07)) - .35;
  float wear = texture2D(uMarinaConcrete, vHgLocal.zx / 7.1).g - .35;
  float curb = 1. - smoothstep(.0, .18, vHgSlab.y);
  diffuseColor.rgb *= vec3(.92,.96,.99) * clamp(.98 + tone * .98 + wear * .36 - .13 * curb, .63, 1.28);
  hgHeight += tone * .0016;
} else if (vHgPart > -3.5 && vHgPart < -2.5) {
  // The concrete scan is joint-free: score the walk across its width every 1.52 m (SF sidewalk
  // flags), give each flag its own patch of the scan and its own cure tone, so it neither repeats
  // nor reads as one flat pour. Gradients come from the continuous coordinate (no mip seam).
  vec2 mUv = vHgSlab/3.4;
  float mFlag = floor(vHgSlab.x/1.52 + .5);
  vec2 mOff = fract(sin(vec2(mFlag*127.1 + 3.1, mFlag*269.5 + 7.7))*43758.5453);
  float mDist = abs(vHgSlab.x - mFlag*1.52), mFw = max(fwidth(vHgSlab.x), 1e-4);
  float mJoint = 1. - smoothstep(.004, .004 + 1.5*mFw, mDist);
  mJoint *= 1. - smoothstep(.04, .12, mFw);
  vec3 scan = textureGrad(uMarinaConcrete, mUv + mOff*5., dFdx(mUv), dFdy(mUv)).rgb;
  diffuseColor.rgb *= (1. + (mOff.y - .5)*.08) * (1. - mJoint*.42);
  hgHeight -= mJoint*.003;
  float tone = dot(scan,vec3(.21,.72,.07));
  float other = texture2D(uMarinaConcrete, vHgLocal.zx/6.8).g;
  float wear = clamp(.70 + tone*.84 + other*.20,.69,1.28);
  diffuseColor.rgb *= vec3(.93,.96,1.0)*wear;
  hgHeight += (tone-.35)*.0018;
}` : ''}
${brick ? `if (vHgPart > -1.5 && vHgPart < -.5 && vHgSlab.y > .22){
  // Continuous world coordinates preserve the brick bond over streamed joints.
  vec3 paver=texture2D(uSidewalkBrick,vHgLocal.xz/3.2).rgb;
  diffuseColor.rgb=paver*vec3(.94,.72,.62)*mix(1.,.64,hgWet);
  hgHeight=.004*dot(paver,vec3(.3,.59,.11));
  hgRough=.93;
}` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(mix(hgRough, 0.38, hgWet * 0.85), 0.12, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = hgBump(-vViewPosition, normal, vec2(dFdx(hgHeight), dFdy(hgHeight)) * 2.0, faceDirection);`);
  };
  mat.customProgramCacheKey = () => name+(brick?'|brick':'');
  let target = 0;
  mat.userData.setWet = (w) => { target = Math.max(0, Math.min(1, w)); };
  mat.userData.step = (dt) => { uniforms.uHgWet.value += (target - uniforms.uHgWet.value) * (1 - Math.exp(-dt / 1.2)); };
  mat.userData.snap = () => { uniforms.uHgWet.value = target; };
  mat.userData.uniforms = uniforms;
  return mat;
}

/** Galvanised steel for the railing: smooth-shaded so the thin boxes read as round tube. */
export function createRailingMaterial() {
  return new T.MeshStandardMaterial({ name: 'harbor-grade-railing', color: new T.Color('#5d6467'), roughness: 0.46, metalness: 0.62, envMapIntensity: 0.8, side: T.DoubleSide });
}
