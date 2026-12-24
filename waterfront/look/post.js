// The finishing passes of the shared look (waterfront/look/index.js): screen-space ambient occlusion
// from the depth buffer, a depth-aware blur, then one composite pass to the screen that applies the
// occlusion (faded by the scene fog), sharpens and grades.
//
// The scene itself renders into `picture`, an 8-bit multisampled target that three treats as the
// screen (isXRRenderTarget: tone mapping on, output colour space sRGB), so every material, the fog and
// the sky come out exactly as they would on the canvas, display-ready; the passes here only finish it.
import * as T from 'three';
import { createSpeedBlur } from './speed-blur.js';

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

const AO_FRAG = /* glsl */`
${DEPTH}
uniform vec2 uTexel;      // one depth texel
uniform vec2 uAoTexel;    // one AO texel
uniform float uProj;      // AO pixels per metre at 1 m
uniform vec4 uRadius;     // radius, per metre, max, bias
uniform vec2 uStrength;   // intensity, fade distance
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
  if (rpx < 1.0) { gl_FragColor = vec4(1.0); return; }
  float a0 = ign(gl_FragCoord.xy) * 6.2831853;
  float sum = 0.0, r2 = r * r;
  for (int i = 0; i < AO_SAMPLES; i++) {
    float t = (float(i) + 0.5) / float(AO_SAMPLES);
    float ang = a0 + t * 6.2831853 * 7.0;
    // at least 1.5 AO texels out: a tap on the pixel's own surface only measures depth noise
    vec2 uv = centre + vec2(cos(ang), sin(ang)) * mix(1.5, rpx, t) * uAoTexel;
    vec3 v = viewPosAt(uv) - P;
    float vv = dot(v, v);
    float w = max(1.0 - vv / r2, 0.0) * smoothstep(0.0004, 0.01, vv / r2);
    sum += w * w * max(dot(v, N) * inversesqrt(vv + 1e-4) - uRadius.w, 0.0);
  }
  float ao = clamp(1.0 - uStrength.x * 2.0 * sum / float(AO_SAMPLES), 0.0, 1.0);
  ao = mix(ao, 1.0, smoothstep(uStrength.y * 0.5, uStrength.y, dist));
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
varying vec2 vUv;
${DEPTH}
uniform sampler2D tAo;
uniform vec2 uStep;   // one AO texel along the blur axis
void main() {
  float z0 = viewZAt(vUv);
  float sum = 0.0, wsum = 0.0;
  for (int i = -4; i <= 4; i++) {
    vec2 uv = vUv + uStep * float(i);
    float z = viewZAt(uv);
    float w = exp(-float(i * i) / 12.0) * exp(-abs(z - z0) / (0.03 * -z0 + 0.05));
    sum += texture2D(tAo, uv).r * w; wsum += w;
  }
  float ao = sum / max(wsum, 1e-4);
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
varying vec2 vUv;
${DEPTH}
uniform sampler2D tColor;
uniform sampler2D tAo;
uniform vec2 uTexel;
uniform vec4 uFinish;   // ao on (0/1), ao power, sharpen, fog density
uniform vec2 uGrade;    // contrast, saturation
uniform float uDebug;   // 1: show the occlusion alone
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toDisp(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  if (uFinish.z > 0.0) {
    vec3 n = texture2D(tColor, vUv + vec2(0.0, uTexel.y)).rgb, s = texture2D(tColor, vUv - vec2(0.0, uTexel.y)).rgb;
    vec3 e = texture2D(tColor, vUv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tColor, vUv - vec2(uTexel.x, 0.0)).rgb;
    vec3 mn = min(c, min(min(n, s), min(e, w))), mx = max(c, max(max(n, s), max(e, w)));
    // contrast-adaptive: less sharpening where the neighbourhood already has strong contrast
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-3), 0.0, 1.0));
    vec3 k = -amp * mix(0.125, 0.2, uFinish.z) * uFinish.z * 1.6;
    c = clamp((c + k * (n + s + e + w)) / (1.0 + 4.0 * k), 0.0, 1.0);
  }
  if (uFinish.x > 0.5) {
    float d = texture2D(tDepth, vUv).x;
    if (d < 0.99999) {
      float dist = -viewZAt(vUv);
      float fog = 1.0 - exp(-pow(uFinish.w * dist, 2.0));
      float ao = pow(texture2D(tAo, vUv).r, uFinish.y);
      c = toDisp(toLin(c) * mix(ao, 1.0, fog));
    }
  }
  if (uDebug > 0.5) { float a = pow(texture2D(tAo, vUv).r, uFinish.y); gl_FragColor = vec4(a, a, a, 1.0); return; }
  // contrast as an S-curve that keeps black and white where they are (no crushed shade)
  vec3 lo = 0.5 * pow(2.0 * c, vec3(uGrade.x)), hi = 1.0 - 0.5 * pow(2.0 - 2.0 * c, vec3(uGrade.x));
  c = mix(lo, hi, step(0.5, c));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uGrade.y);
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

/** The off-screen picture and the passes; resize(w, h) before render. */
export function createPost(renderer, settings) {
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let picture = null, aoA = null, aoB = null, aoPass = null, samples = -1;
  const depthUniforms = () => ({ tDepth: { value: null }, uClip: { value: new T.Vector2() }, uTan: { value: new T.Vector2() } });
  const blurPass = pass(BLUR_FRAG, { ...depthUniforms(), tAo: { value: null }, uStep: { value: new T.Vector2() } });
  const composite = pass(COMPOSITE_FRAG, { ...depthUniforms(), tColor: { value: null }, tAo: { value: null }, uTexel: { value: new T.Vector2() },
    uFinish: { value: new T.Vector4() }, uGrade: { value: new T.Vector2(1, 1) }, uDebug: { value: 0 } });
  const speedBlur = createSpeedBlur(renderer, pass, settings);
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
    rt.texture.minFilter = rt.texture.magFilter = T.LinearFilter;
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
    aoPass = pass(AO_FRAG, { ...depthUniforms(), uTexel: { value: new T.Vector2() }, uAoTexel: { value: new T.Vector2() }, uProj: { value: 1 },
      uRadius: { value: new T.Vector4() }, uStrength: { value: new T.Vector2() } }, { AO_SAMPLES: n });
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
    c.tColor.value = speedBlur.apply(picture, camera, w, h) ?? picture.texture;
    c.tAo.value = aoA.texture;
    c.uTexel.value.set(1 / w, 1 / h);
    c.uFinish.value.set(aoOn ? 1 : 0, s.ao.power, s.sharpen, fogDensity);
    c.uGrade.value.set(s.grade.contrast, s.grade.saturation);
    c.uDebug.value = s.debug === 'ao' ? 1 : 0;
    renderer.setRenderTarget(out);
    renderer.render(composite.scene, ortho);
  }

  function dispose() {
    picture?.depthTexture?.dispose(); picture?.dispose(); aoA?.dispose(); aoB?.dispose();
    speedBlur.dispose();
    for (const p of [aoPass, blurPass, composite]) if (p) { p.material.dispose(); p.mesh.geometry.dispose(); }
  }

  return { resize, finish, dispose, speedBlur, get picture() { return picture; } };
}
