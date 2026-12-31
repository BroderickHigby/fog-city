// The finishing passes of the shared look (waterfront/look/index.js): screen-space ambient occlusion
// from the depth buffer, a depth-aware blur, then one composite pass to the screen that applies the
// occlusion (faded by the scene fog), adds the air (light scattered toward the sun, drifting mist) and the
// lamps' glow (bloom.js), sharpens and grades.
//
// The scene itself renders into `picture`, an 8-bit multisampled target that three treats as the
// screen (isXRRenderTarget: tone mapping on, output colour space sRGB), so every material, the fog and
// the sky come out exactly as they would on the canvas, display-ready; the passes here only finish it.
import * as T from 'three';
import { createBloom } from './bloom.js';
import { createSpeedBlur } from './speed-blur.js';
import { GATE_FOG_GLSL } from './gate-fog.js';
import { FAR_SHADOW_GLSL } from './far-shadow.js';
import { EYE_GLSL, OPEN_AIR_GLSL, OPEN_SKY_GLSL } from './open-air.js';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMPOSITE_VERT = /* glsl */`
${EYE_GLSL}
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; eye(); gl_Position = vec4(position.xy, 0.0, 1.0); }`;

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

// The occlusion picture carries its own distance in two of its 8-bit channels (log scale, about 0.02 % a step),
// so the blur reads one texture a tap instead of two.
const PACK = /* glsl */`
vec2 packDist(float dist) { float t = clamp(log2(1.0 + dist) / 15.0, 0.0, 1.0) * 255.0; float hi = floor(t); return vec2(hi / 255.0, t - hi); }
float unpackDist(vec2 p) { return exp2((p.x * 255.0 + p.y) / 255.0 * 15.0) - 1.0; }`;

const AO_FRAG = /* glsl */`
${PACK}
${DEPTH}
uniform vec2 uTexel;      // one depth texel
uniform vec2 uAoTexel;    // one AO texel
uniform float uProj;      // AO pixels per metre at 1 m
uniform vec4 uRadius;     // radius, per metre, max, bias
uniform vec2 uStrength;   // intensity, fade distance
${OPEN_SKY_GLSL}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  // At half resolution the AO sample lies on the corner of four depth
  // texels. Anchor its neighbourhood to a single texel centre. Rounding
  // otherwise selects the same depth twice and tilts a flat floor's normal.
  vec2 centre = (floor(gl_FragCoord.xy * (uAoTexel / uTexel)) + .5) * uTexel;
  float d = texture2D(tDepth, centre).x;
  if (d >= 0.99999) { gl_FragColor = vec4(1.0, packDist(30000.0), 1.0); return; }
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
  float spin = ign(gl_FragCoord.xy), open = 1.0;
  if (uOpenSky > 0.5 && dist < 800.0) open = openSky(uSkyEye + uSkyToWorld * P, uSkyToWorld * N, spin);
  if (rpx < 1.0) { gl_FragColor = vec4(1.0, packDist(dist), open); return; }
  float a0 = spin * 6.2831853;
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
  gl_FragColor = vec4(ao, packDist(dist), open);
}`;

const BLUR_FRAG = /* glsl */`
${PACK}
uniform sampler2D tAo;
uniform ivec2 uStep;   // one AO texel along the blur axis
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(tAo, 0) - 1;
  vec4 here = texelFetch(tAo, at, 0);
  float z0 = unpackDist(here.gb), soft = 1.0 / (0.03 * z0 + 0.05);
  vec2 sum = here.ra; float wsum = 1.0;
  for (int i = -4; i <= 4; i++) {
    if (i == 0) continue;
    vec4 t = texelFetch(tAo, clamp(at + uStep * i, ivec2(0), last), 0);
    float w = exp(-float(i * i) / 12.0 - abs(unpackDist(t.gb) - z0) * soft);
    sum += t.ra * w; wsum += w;
  }
  sum /= wsum;
  gl_FragColor = vec4(sum.x, here.gb, sum.y);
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
uniform sampler2D tBloom;
uniform float uBloom;
uniform vec4 uSunAir;   // the sun's light in the air: colour (linear), strength
uniform vec4 uSunView;  // toward the sun in view space, how tightly the light gathers round it
uniform sampler2D tNoise;
uniform mat3 uViewToWorld;
uniform vec3 uEye;
uniform vec4 uMist;     // extra fog a metre, wrapped drift xz, height it thins over (m)
uniform vec3 uMistColor; // display colour: the scene fog's
uniform vec3 uCloudShade; // cloud shadows on the ground: strength, wrapped drift xz
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toDisp(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
${GATE_FOG_GLSL}
${FAR_SHADOW_GLSL}
${OPEN_AIR_GLSL}
// The way a surface faces, from depth. Neighbouring pixels do near by; far off, the steps of a 24-bit depth are
// as large as the slope between two pixels, and the shade of a far wall broke up into bricks. There it takes
// pixels three apart where they lie on one plane. On a thin face both may land on a wall behind it.
// Keep the one-pixel slope there unless it too crosses a deeper edge than the nearer wide sample.
vec3 slope(vec3 P, vec2 to, vec3 fine) {
  vec3 a = viewPosAt(vUv + to) - P, b = P - viewPosAt(vUv - to);
  if (abs(a.z - b.z) < 0.25 * abs(a.z + b.z) + 0.004 * -P.z) return a + b;
  if (abs(fine.z) <= min(abs(a.z), abs(b.z))) return fine;
  return abs(a.z) < abs(b.z) ? a : b;
}
vec3 facingAt(vec3 P, vec3 across, vec3 up) {
  if (P.z > -90.0) return uViewToWorld * normalize(cross(across, up));
  vec3 dx = slope(P, vec2(3.0 * uTexel.x, 0.0), across);
  vec3 dy = slope(P, vec2(0.0, 3.0 * uTexel.y), up);
  return uViewToWorld * normalize(cross(dx, dy));
}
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
  float d = texture2D(tDepth, vUv).x;
  vec3 lin = toLin(c);
  vec3 P = viewPos(vUv, viewZAt(vUv)), across = dFdx(P), up = dFdy(P);
  if (d < 0.99999) {
    float dist = -P.z;
    float fog = 1.0 - exp(-pow(uFinish.w * dist, 2.0));
    if (uFinish.x > 0.5) lin *= mix(pow(texture2D(tAo, vUv).r, uFinish.y), 1.0, fog);
    vec3 facing = uCast.w > 0.0 || uOpen > 0.0 ? facingAt(P, across, up) : vec3(0.0, 1.0, 0.0);
    if (uCast.w > 0.0) lin = castShade(lin, uEye + uViewToWorld * P, facing, 1.0 - fog);
    if (uOpen > 0.0) lin = openShade(lin, texture2D(tAo, vUv).a, uEye + uViewToWorld * P, facing, dist);
    if (uCloudShade.x > 0.0) {
      // The clouds' shadows cross the city with the wind: a third darker and a little bluer.
      vec2 at = (uEye + uViewToWorld * P).xz / 3400.0 + uCloudShade.yz;
      float under = smoothstep(0.5, 0.64, texture2D(tNoise, at).r);
      lin *= mix(vec3(1.0), vec3(0.64, 0.69, 0.77), under * uCloudShade.x * (1.0 - fog));
    }
    if (uVeil.x > 0.0) lin = veil(lin, uViewToWorld * P, dist);
    if (uSunAir.w > 0.0) {
      // Looking toward the sun the air itself is lit: streets fade into warm light, away from it they stay clear.
      float mu = max(dot(normalize(P), uSunView.xyz), 0.0);
      lin = mix(lin, uSunAir.rgb, uSunAir.w * pow(mu, uSunView.w) * (1.0 - exp(-dist / 420.0)));
    }
    if (uMist.x > 0.0) {
      // Banks of thicker fog that drift down the street, thickest near the ground.
      vec3 ray = uViewToWorld * P;
      float reach = min(dist, 260.0);
      vec3 mid = uEye + ray * (reach / dist) * 0.7;
      float bank = texture2D(tNoise, mid.xz / 620.0 + uMist.yz).r * 0.65 + texture2D(tNoise, mid.xz / 170.0 - uMist.zy * 2.0).g * 0.35;
      float low = exp(-max(mid.y - uEye.y + 2.0, 0.0) / uMist.w);
      lin = mix(lin, toLin(uMistColor), 1.0 - exp(-uMist.x * smoothstep(0.38, 0.72, bank) * low * max(reach - 8.0, 0.0)));
    }
  }
  if (uGate.x > 0.0) {
    vec3 V = viewPos(vUv, -1.0);
    float reach = d < 0.99999 ? -viewZAt(vUv) : 30000.0;
    lin = gateFog(lin, uEye, uViewToWorld * V, reach, uFinish.w, toLin(uMistColor));
  }
  if (d < 0.99999) lin = openEye(lin);
  if (uBloom > 0.0) {
    vec3 glow = texture2D(tBloom, vUv).rgb * uBloom;
    lin += glow / (1.0 + 4.0 * max(glow.r, max(glow.g, glow.b))); // a quarter of full white at most
  }
  c = toDisp(min(lin, vec3(1.0)));
  if (uDebug > 0.5) { float a = pow(texture2D(tAo, vUv).r, uFinish.y); gl_FragColor = vec4(a, a, a, 1.0); return; }
  // contrast as an S-curve that keeps black and white where they are (no crushed shade)
  vec3 lo = 0.5 * pow(2.0 * c, vec3(uGrade.x)), hi = 1.0 - 0.5 * pow(2.0 - 2.0 * c, vec3(uGrade.x));
  c = mix(lo, hi, step(0.5, c));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uGrade.y);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function pass(fragmentShader, uniforms, defines = {}, vertexShader = VERT) {
  const material = new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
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
  const blurPass = pass(BLUR_FRAG, { tAo: { value: null }, uStep: { value: new T.Vector2() } });
  const composite = pass(COMPOSITE_FRAG, { ...depthUniforms(), tColor: { value: null }, tAo: { value: null }, uTexel: { value: new T.Vector2() },
    uFinish: { value: new T.Vector4() }, uGrade: { value: new T.Vector2(1, 1) }, uDebug: { value: 0 },
    tBloom: { value: null }, uBloom: { value: 0 }, uSunAir: { value: new T.Vector4() }, uSunView: { value: new T.Vector4(0, 1, 0, 8) },
    tNoise: { value: null }, uViewToWorld: { value: new T.Matrix3() }, uEye: { value: new T.Vector3() }, uMist: { value: new T.Vector4(0, 0, 0, 30) }, uMistColor: { value: new T.Vector3() },
    uCloudShade: { value: new T.Vector3() }, tCast: { value: null }, uCast: { value: new T.Vector4() }, uCastNear: { value: new T.Matrix4() }, uCastEdge: { value: 0.06 },
    uOpen: { value: 0 }, uVeil: { value: new T.Vector4(0, 100, 1, 1) }, uVeilAway: { value: new T.Vector3() }, uVeilSun: { value: new T.Vector3() }, uVeilDir: { value: new T.Vector3(0, 1, 0) },
    uGate: { value: new T.Vector4() }, uGateLit: { value: new T.Vector3() }, uGateShade: { value: new T.Vector3() },
    tRoofs: { value: null }, uOpenSky: { value: 0 }, uSkyEye: { value: new T.Vector3() } }, {}, COMPOSITE_VERT);
  const bloom = createBloom(renderer), sunView = new T.Vector3(), rgb = {};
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
      uRadius: { value: new T.Vector4() }, uStrength: { value: new T.Vector2() },
      tRoofs: { value: null }, uOpenSky: { value: 0 }, uSkyToWorld: { value: new T.Matrix3() }, uSkyEye: { value: new T.Vector3() } }, { AO_SAMPLES: n, SKY_LOOKS: n >= 12 ? 6 : 4 });
  }

  function setDepth(u, camera) {
    u.tDepth.value = picture.depthTexture;
    u.uClip.value.set(camera.near, camera.far);
    const ty = Math.tan((camera.fov * Math.PI) / 360);
    u.uTan.value.set(ty * camera.aspect, ty);
  }

  /** Finish the picture to the screen (or to `out`, for the cinema passes). fogDensity: the scene's FogExp2 density (0 without fog).
   * air: { bloom, sunAir: { color, strength, tight }, sunDir, mist: { amount, height, drift }, clouds: { strength, drift },
   * gate: { amount, top, drift, lit, shade }, open: { roofs, strength }, veil: { density, height, reach, warm, away, sun }, noise, fogColor }, each part optional; the last three need the noise. */
  function finish(camera, fogDensity, out = null, air = null) {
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
      u.uOpenSky.value = air?.open ? 1 : 0;
      if (air?.open) {
        u.tRoofs.value = air.open.roofs;
        u.uSkyToWorld.value.setFromMatrix4(camera.matrixWorld);
        u.uSkyEye.value.setFromMatrixPosition(camera.matrixWorld);
      }
      renderer.setRenderTarget(aoA); renderer.render(aoPass.scene, ortho);
      const b = blurPass.material.uniforms;
      b.tAo.value = aoA.texture; b.uStep.value.set(1, 0);
      renderer.setRenderTarget(aoB); renderer.render(blurPass.scene, ortho);
      b.tAo.value = aoB.texture; b.uStep.value.set(0, 1);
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
    const glow = air?.bloom ? bloom.render(picture, air.bloom) : null;
    c.tBloom.value = glow; c.uBloom.value = glow ? air.bloom.intensity : 0;
    const sunAir = air?.sunDir && air.sunAir?.strength > 0 ? air.sunAir : null;
    c.uSunAir.value.w = sunAir ? sunAir.strength : 0;
    if (sunAir) {
      c.uSunAir.value.set(sunAir.color.r, sunAir.color.g, sunAir.color.b, sunAir.strength);
      sunView.copy(air.sunDir).transformDirection(camera.matrixWorldInverse);
      c.uSunView.value.set(sunView.x, sunView.y, sunView.z, sunAir.tight);
    }
    const noise = air?.noise ?? null, mist = noise && air.mist, clouds = noise && air.clouds, gate = noise && air.gate;
    c.uMist.value.x = mist ? mist.amount : 0;
    c.uCloudShade.value.x = clouds ? clouds.strength : 0;
    c.uGate.value.x = gate ? gate.amount : 0;
    if (mist) c.uMist.value.set(mist.amount, mist.drift.x, mist.drift.y, mist.height);
    if (clouds) c.uCloudShade.value.set(clouds.strength, clouds.drift.x, clouds.drift.y);
    if (gate) {
      c.uGate.value.set(gate.amount, gate.top, gate.drift.x, gate.drift.y);
      c.uGateLit.value.set(gate.lit.r, gate.lit.g, gate.lit.b);
      c.uGateShade.value.set(gate.shade.r, gate.shade.g, gate.shade.b);
    }
    const cast = air?.cast ?? null;
    c.uCast.value.w = cast ? cast.strength : 0;
    if (cast) {
      c.tCast.value = cast.texture;
      c.uCast.value.set(cast.sun.x, cast.sun.y, cast.sun.z, cast.strength);
      c.uCastNear.value.copy(cast.near); c.uCastEdge.value = s.shadow.edge;
    }
    const veil = air?.veil ?? null, open = aoOn ? air?.open : null;
    c.uOpen.value = c.uOpenSky.value = open ? open.strength : 0;
    if (open) { c.tRoofs.value = open.roofs; c.uSkyEye.value.setFromMatrixPosition(camera.matrixWorld); }
    c.uVeil.value.x = veil ? veil.density : 0;
    if (veil) {
      c.uVeil.value.set(veil.density, veil.height, veil.reach, veil.warm);
      c.uVeilAway.value.copy(veil.away); c.uVeilSun.value.copy(veil.sun);
    }
    if (veil || open) c.uVeilDir.value.copy(air.sunDir);
    if (mist || clouds || gate || cast || veil || open) {
      c.uViewToWorld.value.setFromMatrix4(camera.matrixWorld);
      c.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    }
    if (mist || clouds || gate) {
      c.tNoise.value = noise;
      air.fogColor.getRGB(rgb, T.SRGBColorSpace);
      c.uMistColor.value.set(rgb.r, rgb.g, rgb.b);
    }
    renderer.setRenderTarget(out);
    renderer.render(composite.scene, ortho);
  }

  /**
   * The programs of these passes, asked for before the city's: the graphics process links programs two at a time and in the order of
   * asking, and the first picture of a first visit stood still for 4 s (Mac) at its last step, behind 230 others. No wait here.
   */
  function warm(w, h) {
    const s = settings(), before = renderer.getRenderTarget();
    resize(w, h);
    const ask = (scene, target) => { renderer.setRenderTarget(target); renderer.compile(scene, ortho); };
    ask(composite.scene, null);
    if (s.ao.on && s.ao.samples > 0) { ensureAoPass(Math.round(s.ao.samples)); ask(aoPass.scene, aoA); ask(blurPass.scene, aoA); }
    bloom.warm(w, h);
    renderer.setRenderTarget(before);
  }

  function dispose() {
    picture?.depthTexture?.dispose(); picture?.dispose(); aoA?.dispose(); aoB?.dispose();
    bloom.dispose();
    speedBlur.dispose();
    for (const p of [aoPass, blurPass, composite]) if (p) { p.material.dispose(); p.mesh.geometry.dispose(); }
  }

  return { resize, finish, warm, dispose, speedBlur, get picture() { return picture; } };
}
