// The cinema finish of the shared look (level `cinema`, ?quality=cinema): the passes a trailer frame gets
// after the look's own occlusion, sharpening and grade (look/post.js), all in WebGL 2 on three r186.
//
//   bloom        a six-level mip chain (down 13 taps, up tent) from the light the display clipped or nearly
//                clipped, measured as scene light (the picture back through its ACES curve, capped), soft-kneed,
//                Karis-averaged in the first downsample and added back before the curve: halos round lamp heads,
//                clock faces, floodlit towers and sun glints, not round a lit stone front; strongest at night and in fog
//   sun shafts   the bright sky round the sun, smeared toward the sun on screen (two radial passes), so
//                buildings and trees cut rays into the fog or the low dusk sun
//   depth of field  focus on the middle of the frame (the cab in a chase view), a
//                32-tap gather that only takes taps whose own blur reaches the pixel; only for low cameras.
//                `dof.half` (a trailer profile, look/trailer-light.js): the gather runs at half size on a 2 x 2
//                averaged copy, with more taps turned per pixel, and comes back by a depth-aware upsample (no
//                saw-tooth on far edges at 4K)
//   motion blur  camera motion from the depth buffer (this frame's place against last frame's camera), a
//                fixed half-frame shutter, nothing nearer than 7 m (the chased cab stays sharp)
//   film grade   split tone (cool shade, warm light), a lifted black, a soft shoulder, a light vignette,
//                fine grain and a hint of lens fringe at the frame edge
//
// The picture coming in is display-referred (tone mapped, sRGB); light is added in linear and put back (the bloom in
// scene light: through the inverse of the ACES curve and forward again).
// Rules with numbers (bloom by night, shutter, focus blur, shaft fade) are in ./cinema-math.mjs.
import * as T from 'three';
import { bloomFor, dofShare, lensFor, shutterScale, shaftStrength } from './cinema-math.mjs';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = /* glsl */`
varying vec2 vUv;
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toDisp(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }`;

// The film curve the picture came through (three's ACES fit) and its exact inverse (cinema-math.mjs acesFit,
// acesFitInverse): display-linear light (0..1) to scene light and back. Safe at 0 and 1 (no division by ~0, no
// negative root).
const ACES = /* glsl */`
vec3 acesFit(vec3 v) {
  v = max(v, 0.0);
  return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
}
vec3 acesInv(vec3 y) {
  y = clamp(y, 0.0, 1.0);
  vec3 a = 1.0 - y * 0.983729, b = 0.0245786 - y * 0.4329510, c = -(0.000090537 + y * 0.238081);
  return (-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / (2.0 * a);
}`;

const DEPTH = /* glsl */`
uniform sampler2D tDepth;
uniform vec2 uClip;   // near, far
float viewDist(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return -(uClip.x * uClip.y) / ((uClip.y - uClip.x) * d - uClip.y);
}
uniform sampler2D tFocus;   // 1 x 1: the focus distance (metres), set by the focus pass
float focusDist() { return texture2D(tFocus, vec2(0.5)).r; }
uniform vec4 uDof;     // max blur (px of this picture), focal length (mm, from the fov), f-number, share x picture px per mm
// a thin lens on a 24 mm-high frame: a wide lens or a far focus gives a deep field, a long lens on a near
// subject a shallow one (the same rule as cocPx in cinema-math.mjs)
float cocPx(float d, float f) {
  float fl = uDof.y;
  float k = fl * fl / (uDof.z * max(f * 1000.0 - fl, 1.0));
  return min(k * abs(d - f) / max(d, 1e-3) * uDof.w, uDof.x);
}`;

// Focus: the nearest thing that is not the ground in the middle 40 % of the frame (the cab in a chase view,
// even when it drifts off centre; the nearest subject in a still), else the middle of the frame. Eased over
// about a quarter second, like a focus puller.
const FOCUS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tDepth;
uniform sampler2D tPrev;
uniform vec2 uClip;
uniform mat4 uInvViewProj;
uniform vec3 uCam;        // camera position
uniform float uGroundY;   // ground height under the camera
uniform vec3 uFocusSet;   // fixed focus (m, 0: auto), ease (0..1), min focus
float viewDist(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return -(uClip.x * uClip.y) / ((uClip.y - uClip.x) * d - uClip.y);
}
void main() {
  float best = 1e9;
  for (int i = 0; i < 7; i++) for (int j = 0; j < 5; j++) {
    vec2 uv = vec2(0.3 + 0.4 * float(i) / 6.0, 0.25 + 0.35 * float(j) / 4.0);
    float d = texture2D(tDepth, uv).x;
    if (d >= 0.99999) continue;
    vec4 w = uInvViewProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    w /= w.w;
    float horiz = length(w.xz - uCam.xz);
    if (w.y < uGroundY + 0.45 + 0.06 * horiz) continue;   // the street itself is never the subject
    best = min(best, distance(w.xyz, uCam));
  }
  float target = best < 1e8 ? best : viewDist(vec2(0.5));
  if (uFocusSet.x > 0.0) target = uFocusSet.x;
  target = max(target, uFocusSet.z);
  float prev = texture2D(tPrev, vec2(0.5)).r;
  float f = prev > 0.0 ? exp(mix(log(prev), log(target), uFocusSet.y)) : target;
  gl_FragColor = vec4(f, f, f, 1.0);
}`;

// The first downsample, full size to half: 13 taps (each a bilinear 2 x 2 of the picture) in five boxes, as the later
// levels (DOWN), but on scene light: each tap's colour back through the film curve (a lamp head at display white is
// ten times a lit wall at display 0.93, not 1.1 times), capped, less a soft-kneed threshold (cinema-math.mjs bloomLight).
// The boxes are Karis-averaged (karisAverage): a lone hot pixel weighs less, so a glint does not flash a halo.
const PREFILTER = COMMON + ACES + /* glsl */`
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;     // one source texel
uniform vec4 uBloom;     // threshold, knee, cap (scene light), night
uniform float uKaris;
float skyKeep;
vec3 tapLight(vec2 o) {
  vec2 uv = vUv + o * uTexel;
  vec3 lin = min(toLin(texture2D(tColor, uv).rgb), 1.0);
  float m = max(lin.r, max(lin.g, lin.b));
  float v = min(acesInv(vec3(m)).x, uBloom.z);
  float rq = clamp(v - uBloom.x + uBloom.y, 0.0, 2.0 * uBloom.y);
  rq = rq * rq / (4.0 * uBloom.y + 1e-4);
  float e = max(rq, v - uBloom.x);
  // a bright day sky is not a light: keep its glow small by day, whole at night (the moon, the city glow)
  float sky = step(0.99999, texture2D(tDepth, uv).x);
  // (the display colour's hue at the light above the threshold: lin / m has a max channel of 1)
  return lin * (e / max(m, 1e-4)) * mix(1.0, skyKeep, sky);
}
float karisW(vec3 l, float share) { return share / (1.0 + uKaris * luma(l)); }
void main() {
  skyKeep = mix(0.1, 0.5, smoothstep(0.9, 1.0, uBloom.w));
  vec3 t0 = tapLight(vec2(-2.0, 2.0)), t1 = tapLight(vec2(0.0, 2.0)), t2 = tapLight(vec2(2.0, 2.0));
  vec3 t3 = tapLight(vec2(-2.0, 0.0)), t4 = tapLight(vec2(0.0)), t5 = tapLight(vec2(2.0, 0.0));
  vec3 t6 = tapLight(vec2(-2.0, -2.0)), t7 = tapLight(vec2(0.0, -2.0)), t8 = tapLight(vec2(2.0, -2.0));
  vec3 t9 = tapLight(vec2(-1.0, 1.0)), t10 = tapLight(vec2(1.0, 1.0)), t11 = tapLight(vec2(-1.0, -1.0)), t12 = tapLight(vec2(1.0, -1.0));
  vec3 b0 = (t9 + t10 + t11 + t12) * 0.25;
  vec3 b1 = (t0 + t1 + t3 + t4) * 0.25, b2 = (t1 + t2 + t4 + t5) * 0.25, b3 = (t3 + t4 + t6 + t7) * 0.25, b4 = (t4 + t5 + t7 + t8) * 0.25;
  float w0 = karisW(b0, 0.5), w1 = karisW(b1, 0.125), w2 = karisW(b2, 0.125), w3 = karisW(b3, 0.125), w4 = karisW(b4, 0.125);
  gl_FragColor = vec4((b0 * w0 + b1 * w1 + b2 * w2 + b3 * w3 + b4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.0);
}`;

const DOWN = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
vec3 s(vec2 o) { return texture2D(tSrc, vUv + o * uTexel).rgb; }
void main() {
  vec3 a = s(vec2(-2.0, 2.0)), b = s(vec2(0.0, 2.0)), c = s(vec2(2.0, 2.0));
  vec3 d = s(vec2(-2.0, 0.0)), e = s(vec2(0.0)), f = s(vec2(2.0, 0.0));
  vec3 g = s(vec2(-2.0, -2.0)), h = s(vec2(0.0, -2.0)), i = s(vec2(2.0, -2.0));
  vec3 j = s(vec2(-1.0, 1.0)), k = s(vec2(1.0, 1.0)), l = s(vec2(-1.0, -1.0)), m = s(vec2(1.0, -1.0));
  vec3 o = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(o, 1.0);
}`;

const UP = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;    // the smaller level (already summed)
uniform sampler2D tBase;   // this level's own downsample
uniform vec2 uTexel;       // one texel of the smaller level
uniform float uRadius;
vec3 s(vec2 o) { return texture2D(tSrc, vUv + o * uTexel * uRadius).rgb; }
void main() {
  vec3 o = s(vec2(0.0)) * 4.0 + (s(vec2(-1.0, 0.0)) + s(vec2(1.0, 0.0)) + s(vec2(0.0, -1.0)) + s(vec2(0.0, 1.0))) * 2.0
    + s(vec2(-1.0)) + s(vec2(1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, -1.0));
  gl_FragColor = vec4(texture2D(tBase, vUv).rgb + o / 16.0, 1.0);
}`;

const SHAFT_MASK = COMMON + /* glsl */`
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uSun;      // the sun on screen (uv)
uniform float uAspect;
uniform float uFog;     // 1 in fog: the whole sky is the source
void main() {
  float sky = step(0.99999, texture2D(tDepth, vUv).x);
  vec3 c = toLin(texture2D(tColor, vUv).rgb);
  vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
  float r2 = dot(d, d);
  float near = exp(-r2 * mix(9.0, 3.0, uFog));
  float src = sky * near * mix(max(luma(c) - 0.5, 0.0) * 2.0, luma(c), uFog);
  gl_FragColor = vec4(vec3(src), 1.0);
}`;

const SHAFT_BLUR = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSun;
uniform float uLength;
uniform float uSeed;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 stp = (uSun - vUv) * uLength / float(SAMPLES);
  vec2 uv = vUv + stp * ign(gl_FragCoord.xy + uSeed);
  float sum = 0.0, w = 1.0, wsum = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    sum += texture2D(tSrc, uv).r * w; wsum += w;
    w *= 0.965; uv += stp;
  }
  gl_FragColor = vec4(vec3(sum / wsum), 1.0);
}`;

const DOF = COMMON + DEPTH + /* glsl */`
uniform sampler2D tColor;
uniform vec2 uTexel;
uniform float uPxScale;   // picture height / 1080
float ignDof(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float f = focusDist();
  float dist0 = viewDist(vUv);
  float c0 = cocPx(dist0, f);
  vec3 sum = toLin(texture2D(tColor, vUv).rgb); float wsum = 1.0;
  float R = uDof.x;
#ifdef HALF
  // (alpha: this pixel's distance, for the depth-aware upsample in the final pass)
  if (R < 0.5) { gl_FragColor = vec4(toDisp(sum), dist0); return; }
  float spin = ignDof(gl_FragCoord.xy) * 6.2831853;
#else
  if (R < 0.5) { gl_FragColor = vec4(toDisp(sum), 1.0); return; }
  float spin = 0.0;
#endif
  for (int i = 1; i < TAPS; i++) {
    float t = sqrt(float(i) / float(TAPS));
    float a = float(i) * 2.39996323 + spin;
    vec2 o = vec2(cos(a), sin(a)) * t * R;
    vec2 uv = vUv + o * uTexel;
    float ci = cocPx(viewDist(uv), f);
    float r = t * R;
    // a tap counts when its own blur reaches this pixel; a sharp thing behind never bleeds forward
    float w = clamp(min(ci, c0 + 1.0) - r + 1.0, 0.0, 1.0);
    vec3 s = toLin(texture2D(tColor, uv).rgb);
    w *= 1.0 + 6.0 * max(luma(s) - 0.6, 0.0);   // bright points open into bokeh
    sum += s * w; wsum += w;
  }
#ifdef HALF
  gl_FragColor = vec4(toDisp(sum / wsum), dist0);
#else
  gl_FragColor = vec4(toDisp(sum / wsum), 1.0);
#endif
}`;

// dof.half: a 2 x 2 average of the picture at half size (one bilinear tap at the half texel's centre)
const HALVE = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
void main() { gl_FragColor = vec4(texture2D(tSrc, vUv).rgb, 1.0); }`;

const FINAL = COMMON + ACES + DEPTH + /* glsl */`
uniform sampler2D tColor;
uniform sampler2D tDof;
uniform sampler2D tBloom;
uniform sampler2D tShafts;
uniform sampler2D tLate;   // the late layer (look/late.js): premultiplied smoke, laid on after the depth passes
uniform float uLateOn;
uniform vec2 uRes;
uniform mat4 uInvViewProj;
uniform mat4 uPrevViewProj;
uniform vec4 uMotion;   // shutter, max px, near from, near to
uniform float uPxScale;
uniform vec2 uBloomI;   // intensity, on
uniform vec4 uShaft;    // colour (linear) * strength, on
uniform vec4 uFilm;     // vignette, grain, split, lift
uniform vec2 uFilm2;    // aberration px, saturation
uniform float uTime;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 sampleColor(vec2 uv, vec2 ca) {
  return vec3(texture2D(tColor, uv + ca).r, texture2D(tColor, uv).g, texture2D(tColor, uv - ca).b);
}
void main() {
  vec2 fromMid = vUv - 0.5;
  vec2 ca = fromMid * dot(fromMid, fromMid) * 4.0 * uFilm2.x / uRes;
  vec3 c = sampleColor(vUv, ca);
  float d = texture2D(tDepth, vUv).x;
  float dist = viewDist(vUv);
  // camera motion blur
  if (uMotion.x > 0.0) {
    vec4 w = uInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    w /= w.w;
    vec4 p = uPrevViewProj * w;
    vec2 prev = p.xy / p.w * 0.5 + 0.5;
    vec2 v = vUv - prev;
    float lenUv = length(v);
    vec2 vpx = v * uRes * uMotion.x;
    float lenPx = length(vpx);
    float near = smoothstep(uMotion.z, uMotion.w, dist);
    if (p.w > 0.0 && lenUv < 0.25 && lenPx * near > 0.75) {
      vpx *= min(1.0, uMotion.y * uPxScale / lenPx) * near;
      vec2 st = vpx / uRes / float(MB_SAMPLES);
      float j = hash(gl_FragCoord.xy + uTime) - 0.5;
      vec3 sum = c; float n = 1.0;
      for (int i = 1; i < MB_SAMPLES; i++) {
        float t = float(i) - float(MB_SAMPLES) * 0.5 + j;
        vec2 uv = vUv + st * t;
        // do not pull the near cab into the street behind it
        float wn = smoothstep(uMotion.z, uMotion.w, viewDist(uv));
        sum += texture2D(tColor, uv).rgb * wn; n += wn;
      }
      c = sum / n;
    }
  }
  // depth of field
  if (uDof.w > 0.001) {
    float coc = cocPx(dist, focusDist());
#ifdef HALF
    // the half-size blur back to full size: the nine nearest half texels, tent weights (a light smoothing of the
    // per-pixel tap turn) times a depth match (a blurred far wall never takes the colour of a sharp near edge, and
    // the edge is neither stepped nor beaded)
    vec2 hs = uRes * 0.5, hp = vUv * hs - 0.5, b = floor(hp + 0.5);
    vec3 acc = vec3(0.0); float aw = 0.0;
    for (int k = 0; k < 9; k++) {
      vec2 o = vec2(float(k - (k / 3) * 3 - 1), float(k / 3 - 1));
      vec2 q = b + o;
      vec4 s = texture2D(tDof, (q + 0.5) / hs);
      vec2 dq = abs(q - hp);
      float bw = max(0.0, 1.5 - dq.x) * max(0.0, 1.5 - dq.y);
      float dw = 1.0 / (0.02 + abs(s.a - dist) / max(dist, 1e-3) * 8.0);
      acc += s.rgb * bw * dw; aw += bw * dw;
    }
    vec3 blurred = aw > 1e-6 ? acc / aw : texture2D(tDof, vUv).rgb;
    c = mix(c, blurred, smoothstep(0.4, 1.6, coc));
#else
    c = mix(c, texture2D(tDof, vUv).rgb, smoothstep(0.4, 1.6, coc));
#endif
  }
  // the late layer (tyre smoke): over the blurred frame, so the blur and the motion blur never read the depth behind
  // it; four taps a texel apart soften it as a lens would (it has no hard edge of its own)
  float smokeA = 0.0;
  if (uLateOn > 0.5) {
    vec2 t = 0.75 / uRes;
    vec4 sm = 0.25 * (texture2D(tLate, vUv + vec2(-t.x, -t.y)) + texture2D(tLate, vUv + vec2(t.x, -t.y)) + texture2D(tLate, vUv + vec2(-t.x, t.y)) + texture2D(tLate, vUv + vec2(t.x, t.y)));
    c = c * (1.0 - sm.a) + sm.rgb;
    smokeA = sm.a;
  }
  vec3 l = toLin(c);
  // the bloom is scene light: added before the film curve, as a lens adds it before the film, so a halo over a bright
  // front rolls off instead of washing it flat (no bloom: the curve and its inverse give the pixel back unchanged)
  if (uBloomI.y > 0.5) l = acesFit(acesInv(l) + texture2D(tBloom, vUv).rgb * uBloomI.x * (1.0 - 0.5 * smokeA));
  if (uShaft.w > 0.0) l += texture2D(tShafts, vUv).r * uShaft.rgb;
  // a soft shoulder above 0.8 (added light rolls off instead of clipping flat)
  vec3 over = max(l - 0.8, 0.0);
  l = min(l, 0.8) + 0.2 * (1.0 - exp(-over / 0.2));
  c = toDisp(l);
  // film grade: cool shade, warm light, a lifted black, a touch more colour
  float y = luma(c);
  c += uFilm.z * (vec3(-0.018, 0.004, 0.026) * (1.0 - smoothstep(0.0, 0.45, y)) + vec3(0.03, 0.012, -0.022) * smoothstep(0.5, 1.0, y));
  c = uFilm.w + c * (1.0 - uFilm.w);
  c = mix(vec3(luma(c)), c, uFilm2.y);
  float v = length(fromMid * vec2(uRes.x / uRes.y, 1.0));
  c *= 1.0 - uFilm.x * smoothstep(0.45, 1.15, v);
  c += (hash(gl_FragCoord.xy + fract(uTime * 7.31) * 913.0) - 0.5) * uFilm.y * (1.0 - 0.6 * y);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function pass(fragmentShader, uniforms, defines = {}) {
  const material = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new T.Scene();
  scene.add(mesh);
  return { scene, material, mesh };
}

function target(w, h, type = T.UnsignedByteType) {
  const rt = new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type, depthBuffer: false });
  rt.texture.minFilter = rt.texture.magFilter = T.LinearFilter;
  rt.texture.generateMipmaps = false;
  rt.texture.wrapS = rt.texture.wrapT = T.ClampToEdgeWrapping;
  return rt;
}

const depthUniforms = () => ({ tDepth: { value: null }, uClip: { value: new T.Vector2() }, tFocus: { value: null }, uDof: { value: new T.Vector4() } });

/** The cinema passes. settings(): the look's settings (its `cinema` group). */
export function createCinema(renderer, settings) {
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const c0 = () => settings().cinema;
  let graded = null, dofRt = null, halfRt = null, down = [], up = [], shaftA = null, shaftB = null, size = [0, 0], sizeHalf = false;
  const halve = pass(HALVE, { tSrc: { value: null } });
  const prefilter = pass(PREFILTER, { tColor: { value: null }, tDepth: { value: null }, uTexel: { value: new T.Vector2() }, uBloom: { value: new T.Vector4() }, uKaris: { value: 1 } });
  const downPass = pass(DOWN, { tSrc: { value: null }, uTexel: { value: new T.Vector2() } });
  const upPass = pass(UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new T.Vector2() }, uRadius: { value: 1 } });
  const focusPass = pass(FOCUS, { tDepth: { value: null }, tPrev: { value: null }, uClip: { value: new T.Vector2() }, uInvViewProj: { value: new T.Matrix4() },
    uCam: { value: new T.Vector3() }, uGroundY: { value: 0 }, uFocusSet: { value: new T.Vector3() } });
  const focusRt = [0, 1].map(() => { const rt = target(1, 1, T.HalfFloatType); rt.texture.minFilter = rt.texture.magFilter = T.NearestFilter; return rt; });
  let focusIx = 0, focusFresh = true;
  const mask = pass(SHAFT_MASK, { tColor: { value: null }, tDepth: { value: null }, uSun: { value: new T.Vector2() }, uAspect: { value: 1 }, uFog: { value: 0 } });
  let shaftBlur = null, dofPass = null, finalPass = null, compiledFor = '';
  const prevViewProj = new T.Matrix4(), viewProj = new T.Matrix4(), invViewProj = new T.Matrix4();
  let hasPrev = false, lastT = 0;
  const sunNdc = new T.Vector3(), fwd = new T.Vector3(), lin = new T.Color();
  const state = { bloom: 0, shafts: 0, dof: 0, shutter: 0 };

  function ensurePasses(c) {
    const half = Boolean(c.dof.half);
    const key = [c.shafts.samples, c.dof.taps, c.motion.samples, half].join(',');
    if (key === compiledFor) return;
    for (const p of [shaftBlur, dofPass, finalPass]) if (p) { p.material.dispose(); p.mesh.geometry.dispose(); }
    shaftBlur = pass(SHAFT_BLUR, { tSrc: { value: null }, uSun: { value: new T.Vector2() }, uLength: { value: 1 }, uSeed: { value: 0 } }, { SAMPLES: c.shafts.samples });
    dofPass = pass(DOF, { ...depthUniforms(), tColor: { value: null }, uTexel: { value: new T.Vector2() }, uPxScale: { value: 1 } }, half ? { TAPS: c.dof.taps, HALF: 1 } : { TAPS: c.dof.taps });
    finalPass = pass(FINAL, { ...depthUniforms(), tColor: { value: null }, tDof: { value: null }, tBloom: { value: null }, tShafts: { value: null }, tLate: { value: null }, uLateOn: { value: 0 },
      uRes: { value: new T.Vector2() }, uInvViewProj: { value: new T.Matrix4() }, uPrevViewProj: { value: new T.Matrix4() },
      uMotion: { value: new T.Vector4() }, uPxScale: { value: 1 }, uBloomI: { value: new T.Vector2() }, uShaft: { value: new T.Vector4() },
      uFilm: { value: new T.Vector4() }, uFilm2: { value: new T.Vector2() }, uTime: { value: 0 } }, half ? { MB_SAMPLES: c.motion.samples, HALF: 1 } : { MB_SAMPLES: c.motion.samples });
    compiledFor = key;
  }

  function resize(w, h) {
    const half = Boolean(c0().dof?.half);
    if (size[0] === w && size[1] === h && sizeHalf === half) return;
    disposeTargets();
    size = [w, h]; sizeHalf = half;
    graded = target(w, h);
    if (half) {
      // (half float: the alpha carries each half texel's distance in metres for the upsample)
      dofRt = target(Math.ceil(w / 2), Math.ceil(h / 2), T.HalfFloatType);
      halfRt = target(Math.ceil(w / 2), Math.ceil(h / 2));
    } else dofRt = target(w, h);
    const levels = c0().bloom.levels ?? 6;
    let bw = Math.ceil(w / 2), bh = Math.ceil(h / 2);
    for (let i = 0; i < levels; i++) {
      down.push(target(bw, bh, T.HalfFloatType));
      up.push(target(bw, bh, T.HalfFloatType));
      bw = Math.max(1, Math.ceil(bw / 2)); bh = Math.max(1, Math.ceil(bh / 2));
    }
    shaftA = target(Math.ceil(w / 4), Math.ceil(h / 4)); shaftB = target(Math.ceil(w / 4), Math.ceil(h / 4));
    hasPrev = false;
  }

  function draw(p, rt) { renderer.setRenderTarget(rt); renderer.render(p.scene, ortho); }

  function setDepth(u, camera, depth, c, share) {
    u.tDepth.value = depth;
    u.uClip.value.set(camera.near, camera.far);
    u.tFocus.value = focusRt[focusIx].texture;
    const L = lensFor(c.dof, camera.fov, size[1], share);
    u.uDof.value.set(L.maxPx, L.focal, L.fNumber, L.pxPerMm);
  }

  /**
   * Finish `graded` (the look's own output) to the screen.
   * frame: { night 0..1, weather id, fog (exp2 density), sunDir (Vector3), sunColor (Color), height (camera m above ground) }
   */
  function finish(camera, depth, frame) {
    const c = c0();
    ensurePasses(c);
    const [w, h] = size;
    const pxScale = h / 1080;
    const now = performance.now() / 1000;
    const dt = lastT ? now - lastT : 0;
    lastT = now;
    const isFog = frame.weather === 'fog';

    // bloom
    const b = bloomFor(c.bloom, frame.night, isFog);
    state.bloom = b.intensity;
    if (b.intensity > 1e-6) {
      const u = prefilter.material.uniforms;
      u.tColor.value = graded.texture; u.tDepth.value = depth;
      u.uTexel.value.set(1 / w, 1 / h); u.uBloom.value.set(b.threshold, b.knee, b.cap, frame.night); u.uKaris.value = b.karis;
      draw(prefilter, down[0]);
      for (let i = 1; i < down.length; i++) {
        const d = downPass.material.uniforms;
        d.tSrc.value = down[i - 1].texture; d.uTexel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
        draw(downPass, down[i]);
      }
      let src = down[down.length - 1];
      for (let i = down.length - 2; i >= 0; i--) {
        const uu = upPass.material.uniforms;
        uu.tSrc.value = src.texture; uu.tBase.value = down[i].texture;
        uu.uTexel.value.set(1 / src.width, 1 / src.height); uu.uRadius.value = isFog ? 1.4 : 1.0;
        draw(upPass, up[i]);
        src = up[i];
      }
    }

    // sun shafts
    let shaft = 0;
    if (frame.sunDir) {
      camera.getWorldDirection(fwd);
      sunNdc.copy(frame.sunDir).multiplyScalar(1000).add(camera.position).project(camera);
      shaft = shaftStrength(c.shafts, frame.weather, { x: sunNdc.x, y: sunNdc.y, facing: fwd.dot(frame.sunDir) > 0.05, sunUp: frame.sunDir.y });
    }
    state.shafts = shaft;
    if (shaft > 0.001) {
      const sun = new T.Vector2(sunNdc.x * 0.5 + 0.5, sunNdc.y * 0.5 + 0.5);
      const m = mask.material.uniforms;
      m.tColor.value = graded.texture; m.tDepth.value = depth; m.uSun.value.copy(sun); m.uAspect.value = w / h; m.uFog.value = isFog ? 1 : 0;
      draw(mask, shaftA);
      const r = shaftBlur.material.uniforms;
      r.uSun.value.copy(sun);
      r.tSrc.value = shaftA.texture; r.uLength.value = 0.9; r.uSeed.value = 0; draw(shaftBlur, shaftB);
      r.tSrc.value = shaftB.texture; r.uLength.value = 0.25; r.uSeed.value = 17; draw(shaftBlur, shaftA);
    }

    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    invViewProj.copy(viewProj).invert();

    // depth of field (low cameras only)
    const share = camera.isPerspectiveCamera ? dofShare(c.dof, frame.height) : 0;
    state.dof = share;
    if (share > 0.01) {
      const fu = focusPass.material.uniforms;
      fu.tDepth.value = depth; fu.tPrev.value = focusRt[focusIx].texture;
      fu.uClip.value.set(camera.near, camera.far); fu.uInvViewProj.value.copy(invViewProj);
      fu.uCam.value.copy(camera.position); fu.uGroundY.value = camera.position.y - (frame.height || 0);
      fu.uFocusSet.value.set(state.focusFixed ?? 0, focusFresh || !(dt > 0) ? 1 : 1 - Math.exp(-dt / 0.25), c.dof.minFocus);
      focusIx ^= 1;
      draw(focusPass, focusRt[focusIx]);
      focusFresh = false;
      const u = dofPass.material.uniforms;
      setDepth(u, camera, depth, c, share);
      if (sizeHalf) {
        // the gather on a half-size copy: taps a half texel apart in the copy, the same blur size on the picture
        halve.material.uniforms.tSrc.value = graded.texture; draw(halve, halfRt);
        u.tColor.value = halfRt.texture; u.uTexel.value.set(1 / w, 1 / h); u.uPxScale.value = pxScale;
      } else {
        u.tColor.value = graded.texture; u.uTexel.value.set(1 / w, 1 / h); u.uPxScale.value = pxScale;
      }
      draw(dofPass, dofRt);
    }

    else focusFresh = true;
    // motion: this frame's camera against the last
    const shutter = hasPrev ? shutterScale(c.motion, dt) : 0;
    state.shutter = shutter;

    const f = finalPass.material.uniforms;
    setDepth(f, camera, depth, c, share);
    f.tLate.value = frame.late ?? null; f.uLateOn.value = frame.late ? 1 : 0;
    f.tColor.value = graded.texture; f.tDof.value = dofRt.texture; f.tBloom.value = up[0].texture; f.tShafts.value = shaftA.texture;
    f.uRes.value.set(w, h);
    f.uInvViewProj.value.copy(invViewProj); f.uPrevViewProj.value.copy(prevViewProj);
    f.uMotion.value.set(shutter, c.motion.maxPx, c.motion.nearFrom, c.motion.nearTo);
    f.uPxScale.value = pxScale;
    f.uBloomI.value.set(b.intensity, b.intensity > 1e-6 ? 1 : 0);
    lin.copy(frame.sunColor ?? lin.setRGB(1, 0.85, 0.65));
    f.uShaft.value.set(lin.r * shaft, lin.g * shaft, lin.b * shaft, shaft > 0.001 ? 1 : 0);
    f.uFilm.value.set(c.film.vignette, c.film.grain, c.film.split, c.film.lift);
    f.uFilm2.value.set(c.film.aberration * pxScale, c.film.saturation);
    f.uTime.value = now % 1000;
    draw(finalPass, null);
    prevViewProj.copy(viewProj); hasPrev = true;
  }

  function disposeTargets() {
    for (const rt of [graded, dofRt, halfRt, shaftA, shaftB, ...down, ...up]) rt?.dispose();
    down = []; up = []; graded = dofRt = halfRt = shaftA = shaftB = null;
  }

  return {
    resize, finish,
    get graded() { return graded; },
    /** A set focus distance in metres for a shot (0: focus on the middle of the frame). */
    setFocus(m) { state.focusFixed = Math.max(0, Number(m) || 0); },
    info: () => ({ ...state, dofHalf: sizeHalf }),
    /** The focus distance now (metres): reads one pixel back from the GPU, so for tests and pictures only. */
    readFocus() { const b = new Uint16Array(4); renderer.readRenderTargetPixels(focusRt[focusIx], 0, 0, 1, 1, b); return T.DataUtils.fromHalfFloat(b[0]); },
    dispose() {
      disposeTargets();
      for (const rt of focusRt) rt.dispose();
      for (const p of [prefilter, downPass, upPass, focusPass, mask, shaftBlur, dofPass, finalPass, halve]) if (p) { p.material.dispose(); p.mesh.geometry.dispose(); }
    },
  };
}
