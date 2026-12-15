// The finishing passes of the shared look (waterfront/look/index.js): screen-space ambient occlusion
// from the depth buffer, a depth-aware blur, then one composite pass to the screen that applies the
// occlusion (faded by the scene fog), sharpens, grades and dithers (the last three: look/grade.mjs).
//
// The occlusion is sky occlusion, as in a modern engine: it dims the sky and bounce light but not the sun's
// share of a sunlit face (found from the sun's shadow map and angle, settings ao.direct), passes a crevice's
// own colour back in (multi-bounce, ao.bounce), and reaches the screen through a depth-aware upsample.
//
// The scene itself renders into `picture`, an 8-bit multisampled target that three treats as the
// screen (isXRRenderTarget: tone mapping on, output colour space sRGB), so every material, the fog and
// the sky come out exactly as they would on the canvas, display-ready; the passes here only finish it.
import * as T from 'three';
import { GRADE_GLSL } from './grade.mjs';
import { HAZE_LAYER_GLSL, HAZE_UNIFORM } from './haze.js';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// view-space position from the depth buffer (a perspective camera, ordinary depth)
const DEPTH = /* glsl */`
uniform sampler2D tDepth;
uniform vec2 uClip;     // near, far
uniform vec2 uTan;      // tan(fov/2) * aspect, tan(fov/2)
float viewZAt(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return (uClip.x * uClip.y) / ((uClip.y - uClip.x) * d - uClip.y);
}
vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uTan * -z, z); }
vec3 viewPosAt(vec2 uv) { return viewPos(uv, viewZAt(uv)); }`;

/**
 * The occlusion taps of one pixel, [cos, sin, t] per tap, t = i/n the share of the radius before the pixel's
 * own jitter: a golden-ratio lattice. Tap i turns g/n of a circle from the one before (g the whole number
 * nearest n/phi^2 that shares no factor with n), so the n taps take n evenly spaced directions, each at its
 * own radius, and neighbours in radius point well apart. Each pixel turns the set by interleaved gradient
 * noise and slides every radius by up to one step; the blur averages the rest.
 */
export function aoKernel(n) {
  const count = Math.max(1, Math.round(n)), ideal = count / ((1 + Math.sqrt(5)) / 2) ** 2;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let g = 1;
  for (let k = 1; k < count; k++) if (gcd(k, count) === 1 && Math.abs(k - ideal) < Math.abs(g - ideal)) g = k;
  return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * ((i * g) % count)) / count;
    return [Math.cos(a), Math.sin(a), i / count];
  });
}

// The AO texture: r the occlusion, g the share of the light it leaves alone (the sun's, below), ba the
// texel's distance as 16 bits of log depth, so the blur and the upsample weigh by depth without the depth buffer.
// Depth weights compare codes: a code step de is a relative distance step of ln(far/near) * de, so
// |dz| / (3 % of z + 5 cm) is |de| * aoTolerance(z) (exact for the small steps where a weight matters).
const AO_DEPTH_CODE = /* glsl */`
float aoCodeOf(float dist) { return clamp(log2(max(dist, uClip.x) / uClip.x) / log2(uClip.y / uClip.x), 0.0, 1.0); }
vec2 aoPackDist(float dist) { float e = aoCodeOf(dist) * 255.0; return vec2(floor(e) / 255.0, fract(e)); }
float aoCode(vec4 t) { return dot(t.ba, vec2(1.0, 1.0 / 255.0)); }
float aoTolerance(float dist) { return 0.6931472 * log2(uClip.y / uClip.x) * dist / (0.03 * dist + 0.05); }`;

// The sun's share of a pixel's light. Ambient occlusion is the sky's: it dims the sky and bounce light, not
// the sunlight (the shadow map shades that), so a sunlit face keeps the sun's share. uLight.w: how much
// of that share is let off (1 - ao.direct). AO_SUN_COMPARE: the sun's map uses hardware comparison (PCF).
const AO_SUN = /* glsl */`
#if AO_SUN_COMPARE
uniform sampler2DShadow tSun;
#else
uniform sampler2D tSun;
#endif
uniform mat4 uSunMatrix;  // view space to the sun's shadow map (uv, depth)
uniform vec3 uSunDir;     // toward the sun, view space
uniform vec3 uUp;         // world up, view space
uniform vec4 uLight;      // sky light from above, from below, sunlight (luminance; 0: no sun), share let off
uniform vec4 uSunShadow;  // normal bias (m), depth bias, border fade, shadow intensity (0: no shadow test)
float aoSunKeep(vec3 P, vec3 N) {
  float ndl = dot(N, uSunDir);
  if (uLight.z <= 0.0 || ndl <= 0.0) return 0.0;
  float lit = 1.0;
  if (uSunShadow.w > 0.0) {
    vec3 c = (uSunMatrix * vec4(P + N * uSunShadow.x, 1.0)).xyz;
    c.z += uSunShadow.y;
    float edge = min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y));
    if (edge > 0.0 && c.z <= 1.0) {
#if AO_SUN_COMPARE
      float s = texture(tSun, c);
#else
      float s = step(c.z, texture2D(tSun, c.xy).r);
#endif
      // (the materials fade the shadow out at the map's border the same way: look/index.js)
      lit = mix(1.0, s, uSunShadow.w * smoothstep(0.0, uSunShadow.z, edge));
    }
  }
  float sun = uLight.z * ndl * lit;
  float sky = mix(uLight.y, uLight.x, 0.5 + 0.5 * dot(N, uUp));
  return uLight.w * sun / (sun + sky + 1e-4);
}`;

const aoFragment = (n) => /* glsl */`
${DEPTH}
uniform vec2 uTexel;      // one depth texel
uniform vec2 uAoTexel;    // one AO texel
uniform float uProj;      // AO pixels per metre at 1 m
uniform vec4 uRadius;     // radius, per metre, max, bias
uniform vec2 uStrength;   // intensity, fade distance
${AO_DEPTH_CODE}
${AO_SUN}
const vec3 AO_KERNEL[AO_SAMPLES] = vec3[AO_SAMPLES](${aoKernel(n).map((k) => `vec3(${k.map((v) => v.toFixed(6)).join(', ')})`).join(', ')});
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  // At half resolution the AO sample lies on the corner of four depth
  // texels. Anchor its neighbourhood to a single texel centre. Rounding
  // otherwise selects the same depth twice and tilts a flat floor's normal.
  vec2 centre = (floor(gl_FragCoord.xy * (uAoTexel / uTexel)) + .5) * uTexel;
  float d = texture2D(tDepth, centre).x;
  if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  float z = viewZAt(centre);
  vec3 P = viewPos(centre, z);
  float dist = -z;
  // normal from the nearer neighbour on each axis (keeps silhouettes clean)
  vec3 px = viewPosAt(centre + vec2(uTexel.x, 0.0)) - P, nx = P - viewPosAt(centre - vec2(uTexel.x, 0.0));
  vec3 py = viewPosAt(centre + vec2(0.0, uTexel.y)) - P, ny = P - viewPosAt(centre - vec2(0.0, uTexel.y));
  vec3 dx = abs(px.z) < abs(nx.z) ? px : nx, dy = abs(py.z) < abs(ny.z) ? py : ny;
  vec3 N = normalize(cross(dx, dy));
  float r = min(uRadius.z, uRadius.x + uRadius.y * dist);
  float rpx = min(r * uProj / dist, 90.0);
  if (rpx < 1.0) { gl_FragColor = vec4(1.0, 0.0, aoPackDist(dist)); return; }
  float a0 = ign(gl_FragCoord.xy) * 6.2831853, jitter = ign(gl_FragCoord.yx) / float(AO_SAMPLES);
  mat2 spin = mat2(cos(a0), sin(a0), -sin(a0), cos(a0));
  float sum = 0.0, r2 = r * r;
  for (int i = 0; i < AO_SAMPLES; i++) {
    vec3 k = AO_KERNEL[i];
    // at least 1.5 AO texels out: a tap on the pixel's own surface only measures depth noise
    vec2 uv = centre + spin * k.xy * mix(1.5, rpx, k.z + jitter) * uAoTexel;
    vec3 v = viewPosAt(uv) - P;
    float vv = dot(v, v);
    float w = max(1.0 - vv / r2, 0.0) * smoothstep(0.0004, 0.01, vv / r2);
    sum += w * w * max(dot(v, N) * inversesqrt(vv + 1e-4) - uRadius.w, 0.0);
  }
  float ao = clamp(1.0 - uStrength.x * 2.0 * sum / float(AO_SAMPLES), 0.0, 1.0);
  ao = mix(ao, 1.0, smoothstep(uStrength.y * 0.5, uStrength.y, dist));
  gl_FragColor = vec4(ao, aoSunKeep(P, N), aoPackDist(dist));
}`;

// The depth-aware blur reads the depth packed in the AO texels (the same texel the occlusion was found
// at), not the depth buffer: no depth reads, and no mismatch at edges between the two.
const BLUR_FRAG = /* glsl */`
varying vec2 vUv;
uniform vec2 uClip;   // near, far
uniform sampler2D tAo;
uniform vec2 uStep;   // one AO texel along the blur axis
${AO_DEPTH_CODE}
void main() {
  vec4 c = texture2D(tAo, vUv);
  float e0 = aoCode(c), k = aoTolerance(uClip.x * exp2(e0 * log2(uClip.y / uClip.x)));
  vec2 sum = vec2(0.0);
  float wsum = 0.0;
  for (int i = -4; i <= 4; i++) {
    vec4 t = texture2D(tAo, vUv + uStep * float(i));
    float w = exp(-float(i * i) / 12.0) * exp(-abs(aoCode(t) - e0) * k);
    sum += t.rg * w; wsum += w;
  }
  gl_FragColor = vec4(sum / max(wsum, 1e-4), c.ba);
}`;

// The composite's occlusion at one screen pixel: upsampled from the four AO texels around it with weights
// for depth (no dark rim where a near edge meets occluded ground behind it; none of the four on this
// surface: the nearest in depth), then the light that bounces inside a crevice (Jimenez et al. 2016,
// "Practical real-time strategies for accurate indirect occlusion": bright surfaces stay brighter and keep
// their own colour; the albedo is guessed from the pixel), then the sunlight's share left alone (AO_SUN).
const AO_RESOLVE = /* glsl */`
uniform vec4 uAoSize;   // AO texels: width, height, 1/width, 1/height
uniform float uBounce;  // 0: grey occlusion, 1: the pixel's colour passes light on in a crevice
${AO_DEPTH_CODE}
vec3 aoFactor(vec2 uv, float dist, vec3 albedo, float power) {
  vec2 p = uv * uAoSize.xy - 0.5, f = fract(p), b = (floor(p) + 0.5) * uAoSize.zw;
  vec4 t0 = texture2D(tAo, b), t1 = texture2D(tAo, b + vec2(uAoSize.z, 0.0));
  vec4 t2 = texture2D(tAo, b + vec2(0.0, uAoSize.w)), t3 = texture2D(tAo, b + uAoSize.zw);
  vec4 dz = abs(vec4(aoCode(t0), aoCode(t1), aoCode(t2), aoCode(t3)) - aoCodeOf(dist)) * aoTolerance(dist);
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y) * exp(-dz);
  if (dot(w, vec4(1.0)) < 1e-3) w = step(dz, vec4(min(min(dz.x, dz.y), min(dz.z, dz.w))));
  vec2 o = (w.x * t0.rg + w.y * t1.rg + w.z * t2.rg + w.w * t3.rg) / dot(w, vec4(1.0));
  float x = pow(o.x, power);
  vec3 a = clamp(albedo * uBounce, 0.0, 1.0);
  vec3 bounced = max(vec3(x), ((x * (2.0404 * a - 0.3324) + (0.6417 - 4.7951 * a)) * x + (2.7552 * a + 0.6903)) * x);
  return mix(bounced, vec3(1.0), o.y);
}`;

const COMPOSITE_FRAG = /* glsl */`
varying vec2 vUv;
${DEPTH}
uniform sampler2D tColor;
uniform sampler2D tAo;
${AO_RESOLVE}
uniform vec2 uTexel;
uniform vec4 uFinish;   // ao on (0/1), ao power, sharpen, fog density
uniform vec4 uHazeView; // the camera's height (m), the world's up in view space (the haze layer, look/haze.js)
${HAZE_LAYER_GLSL}
uniform vec4 uGrade;    // contrast, saturation, roll-off, dither codes (look/grade.mjs)
uniform float uDebug;   // 1: show the occlusion alone
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toDisp(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
${GRADE_GLSL}
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  if (uFinish.z > 0.0) {
    vec3 n = texture2D(tColor, vUv + vec2(0.0, uTexel.y)).rgb, s = texture2D(tColor, vUv - vec2(0.0, uTexel.y)).rgb;
    vec3 e = texture2D(tColor, vUv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tColor, vUv - vec2(uTexel.x, 0.0)).rgb;
    c = lookSharpen(c, n, s, e, w, uFinish.z);
  }
  vec3 occlusion = vec3(1.0);
  if (uFinish.x > 0.5) {
    float d = texture2D(tDepth, vUv).x;
    if (d < 0.99999) {
      float dist = -viewZAt(vUv);
      // the fog as the scene's chunk takes it (look/haze.js): along the ray, at the layer's mean density
      vec3 vp = viewPos(vUv, -dist);
      float hazeD = uFinish.w * length(vp) * wfHazeMean(uHazeView.x, uHazeView.x + dot(vp, uHazeView.yzw));
      float fog = 1.0 - exp(-hazeD * hazeD);
      vec3 lin = toLin(c);
      // (?lookDebug=ao shows the grey occlusion as applied, without the colour bounce)
      occlusion = aoFactor(vUv, dist, uDebug > 0.5 ? vec3(0.0) : lin, uFinish.y);
      c = toDisp(lin * mix(occlusion, vec3(1.0), fog));
    }
  }
  if (uDebug > 0.5) { gl_FragColor = vec4(occlusion, 1.0); return; }
  // tone on the brightness only (hue kept), roll-off toward white, saturation; then dither before 8 bits
  c = lookDither(lookGrade(c, uGrade.xyz), gl_FragCoord.xy, uGrade.w);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const luminance = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const _target = new T.Vector3();

/**
 * The numbers the occlusion pass needs for the sun's share (AO_SUN), from this frame's lights:
 *   light   { sun, hemi, env } (post.setLight) or null; camera: the view (its matrices as last rendered)
 *   direct  share of the occlusion still applied to sunlight (settings ao.direct, 0..1)
 *   compare the pass samples a comparison texture (PCF); a map of the other kind is not read
 * Writes into `out` (made once; no garbage per frame) and returns it: { light: [sky above, sky below, sun,
 * share let off], toSun, up (view space), map, matrix (view to shadow map), shadow: [normal bias, depth bias,
 * border fade, intensity] }. light[2] = 0: no sun share; map null: no shadow test (light[2] still counts).
 */
export function aoSunState(light, camera, { direct = 1, edge = 0.06, compare = true, shadows = true, reversed = false } = {}, out = aoSunOff()) {
  out.light.fill(0); out.shadow.fill(0); out.map = null;
  const sun = light?.sun, hemi = light?.hemi;
  const keep = 1 - Math.min(1, Math.max(0, Number(direct)));
  const sunLight = sun?.isDirectionalLight && sun.visible !== false ? luminance(sun.color) * sun.intensity : 0;
  if (!(keep > 0) || !(sunLight > 0)) return out;
  out.toSun.setFromMatrixPosition(sun.matrixWorld).sub(_target.setFromMatrixPosition(sun.target.matrixWorld));
  if (out.toSun.lengthSq() < 1e-12) return out;
  out.toSun.transformDirection(camera.matrixWorldInverse);
  out.up.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
  // the sky light: the hemisphere light plus the sky's reflection (the same sky, scaled by its strength)
  const env = 1 + Math.max(0, Number(light.env) || 0);
  const sky = hemi ? luminance(hemi.color) * hemi.intensity * env : 0, ground = hemi ? luminance(hemi.groundColor) * hemi.intensity * env : 0;
  out.light[0] = sky; out.light[1] = ground; out.light[2] = sunLight; out.light[3] = keep;
  const map = shadows && sun.castShadow ? sun.shadow?.map?.depthTexture : null;
  // (reversed depth flips the comparison; the occlusion's own depth reads assume ordinary depth too)
  if (map && Boolean(map.compareFunction) === Boolean(compare) && !reversed) {
    out.map = map;
    out.matrix.multiplyMatrices(sun.shadow.matrix, camera.matrixWorld);
    out.shadow[0] = sun.shadow.normalBias; out.shadow[1] = sun.shadow.bias;
    out.shadow[2] = Math.max(1e-3, Number(edge) || 0.06); out.shadow[3] = sun.shadow.intensity ?? 1;
  }
  return out;
}
const aoSunOff = () => ({ light: [0, 0, 0, 0], toSun: new T.Vector3(), up: new T.Vector3(0, 1, 0), map: null, matrix: new T.Matrix4(), shadow: [0, 0, 0, 0] });

const sunUniforms = () => ({ tSun: { value: null }, uSunMatrix: { value: new T.Matrix4() }, uSunDir: { value: new T.Vector3() },
  uUp: { value: new T.Vector3(0, 1, 0) }, uLight: { value: new T.Vector4() }, uSunShadow: { value: new T.Vector4() } });

function setSun(u, state) {
  u.uLight.value.fromArray(state.light);
  u.uSunDir.value.copy(state.toSun);
  u.uUp.value.copy(state.up);
  u.tSun.value = state.map;
  u.uSunMatrix.value.copy(state.matrix);
  u.uSunShadow.value.fromArray(state.shadow);
}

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

/** The off-screen picture and the passes; resize(w, h) before render. */
export function createPost(renderer, settings) {
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let picture = null, aoA = null, aoB = null, aoPass = null, samples = -1;
  const depthUniforms = () => ({ tDepth: { value: null }, uClip: { value: new T.Vector2() }, uTan: { value: new T.Vector2() } });
  const blurPass = pass(BLUR_FRAG, { ...depthUniforms(), tAo: { value: null }, uStep: { value: new T.Vector2() } });
  const composite = pass(COMPOSITE_FRAG, { ...depthUniforms(), tColor: { value: null }, tAo: { value: null }, uTexel: { value: new T.Vector2() },
    uFinish: { value: new T.Vector4() }, uGrade: { value: new T.Vector4(1, 1, 0, 0) }, uDebug: { value: 0 },
    uHazeView: { value: new T.Vector4(0, 0, 1, 0) }, wfHaze: HAZE_UNIFORM });
  Object.assign(composite.material.uniforms, { uAoSize: { value: new T.Vector4(1, 1, 1, 1) }, uBounce: { value: 0 } });
  let size = [0, 0, 0, 0];

  function makePicture(w, h, msaa) {
    const depthTexture = new T.DepthTexture(w, h, T.UnsignedInt248Type);
    depthTexture.format = T.DepthStencilFormat;
    const rt = new T.WebGLRenderTarget(w, h, { type: T.UnsignedByteType, samples: msaa, depthBuffer: true, stencilBuffer: true, depthTexture });
    // three draws into it as into the canvas: tone mapping and sRGB output (see the header)
    rt.isXRRenderTarget = true;
    rt.texture.colorSpace = T.SRGBColorSpace;
    rt.texture.internalFormat = 'RGBA8'; // holds the display values as they are (no second sRGB step)
    rt.texture.generateMipmaps = false;
    rt.texture.minFilter = rt.texture.magFilter = T.LinearFilter;
    return rt;
  }
  function makeAo(w, h) {
    const rt = new T.WebGLRenderTarget(w, h, { type: T.UnsignedByteType, depthBuffer: false });
    // (nearest: every read lands on a texel centre, and a blend would break the packed depth in ba)
    rt.texture.minFilter = rt.texture.magFilter = T.NearestFilter;
    rt.texture.generateMipmaps = false;
    return rt;
  }

  function resize(w, h) {
    const s = settings();
    const aw = Math.max(1, Math.round(w * s.ao.scale)), ah = Math.max(1, Math.round(h * s.ao.scale));
    if (size[0] === w && size[1] === h && size[2] === aw && size[3] === ah && samples === s.msaa) return;
    picture?.depthTexture?.dispose(); picture?.dispose(); aoA?.dispose(); aoB?.dispose();
    picture = makePicture(w, h, s.msaa);
    aoA = makeAo(aw, ah); aoB = makeAo(aw, ah);
    samples = s.msaa;
    size = [w, h, aw, ah];
  }

  function ensureAoPass(n) {
    if (aoPass?.material.defines.AO_SAMPLES === n) return;
    aoPass?.material.dispose();
    // the sampler matches the sun's map (PCF: a comparison texture); one program for the session
    const compare = renderer.shadowMap?.type !== T.BasicShadowMap ? 1 : 0;
    aoPass = pass(aoFragment(n), { ...depthUniforms(), uTexel: { value: new T.Vector2() }, uAoTexel: { value: new T.Vector2() }, uProj: { value: 1 },
      uRadius: { value: new T.Vector4() }, uStrength: { value: new T.Vector2() }, ...sunUniforms() }, { AO_SAMPLES: n, AO_SUN_COMPARE: compare });
  }

  function setDepth(u, camera) {
    u.tDepth.value = picture.depthTexture;
    u.uClip.value.set(camera.near, camera.far);
    const ty = Math.tan((camera.fov * Math.PI) / 360);
    u.uTan.value.set(ty * camera.aspect, ty);
  }

  /** Finish the picture to the screen (or to `out`, for the cinema passes). fogDensity: the scene's FogExp2 density (0 without fog). */
  function finish(camera, fogDensity, out = null) {
    const s = settings();
    const [w, h, aw, ah] = size;
    const aoOn = s.ao.on && s.ao.samples > 0 && camera.isPerspectiveCamera;
    if (aoOn) {
      ensureAoPass(Math.round(s.ao.samples));
      const u = aoPass.material.uniforms;
      setDepth(u, camera);
      u.uTexel.value.set(1 / w, 1 / h);
      u.uAoTexel.value.set(1 / aw, 1 / ah);
      u.uProj.value = ah / (2 * Math.tan((camera.fov * Math.PI) / 360));
      u.uRadius.value.set(s.ao.radius, s.ao.radiusPerMetre, s.ao.maxRadius, s.ao.bias);
      u.uStrength.value.set(s.ao.intensity, s.ao.fade);
      setSun(u, aoSunState(light, camera, { direct: s.ao.direct, edge: s.shadow?.edge, compare: aoPass.material.defines.AO_SUN_COMPARE === 1,
        shadows: renderer.shadowMap?.enabled === true, reversed: renderer.capabilities?.reversedDepthBuffer === true }, sunState));
      renderer.setRenderTarget(aoA); renderer.render(aoPass.scene, ortho);
      const b = blurPass.material.uniforms;
      setDepth(b, camera);
      b.tAo.value = aoA.texture; b.uStep.value.set(1 / aw, 0);
      renderer.setRenderTarget(aoB); renderer.render(blurPass.scene, ortho);
      b.tAo.value = aoB.texture; b.uStep.value.set(0, 1 / ah);
      renderer.setRenderTarget(aoA); renderer.render(blurPass.scene, ortho);
    }
    const c = composite.material.uniforms;
    setDepth(c, camera);
    c.tColor.value = picture.texture;
    c.tAo.value = aoA.texture;
    c.uAoSize.value.set(aw, ah, 1 / aw, 1 / ah);
    c.uBounce.value = s.ao.bounce ?? 0;
    c.uTexel.value.set(1 / w, 1 / h);
    c.uFinish.value.set(aoOn ? 1 : 0, s.ao.power, s.sharpen, fogDensity);
    const vm = camera.matrixWorldInverse.elements;   // (its second column: the world's up in view space)
    c.uHazeView.value.set(camera.matrixWorld.elements[13], vm[4], vm[5], vm[6]);
    // (no dither into the cinema passes: they add their own grain)
    c.uGrade.value.set(s.grade.contrast, s.grade.saturation, s.grade.rolloff ?? 0, out ? 0 : s.grade.dither ?? 0);
    c.uDebug.value = s.debug === 'ao' ? 1 : 0;
    renderer.setRenderTarget(out);
    renderer.render(composite.scene, ortho);
  }

  function dispose() {
    picture?.depthTexture?.dispose(); picture?.dispose(); aoA?.dispose(); aoB?.dispose();
    for (const p of [aoPass, blurPass, composite]) if (p) { p.material.dispose(); p.mesh.geometry.dispose(); }
  }

  let light = null;
  const sunState = aoSunOff();
  /** This frame's sun, sky light (hemisphere) and reflection strength (look/index.js, each frame). Without them
   * the occlusion dims every light alike, as before. */
  function setLight(sun, hemi, env = 0) { light = sun || hemi ? { sun, hemi, env } : null; }

  return { resize, finish, dispose, setLight, get picture() { return picture; } };
}
