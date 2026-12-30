// Speed blur in normal play: the street smears along its own movement on the screen from about 35 mph, whole at
// 80 mph; the player's car and the rivals round it stay sharp. High quality only.
//
// One full-screen step between the scene picture and the composite (look/post.js), run only while it shows: each
// pixel's place comes from the depth buffer, last frame's camera says where it was, and six taps along that way
// are averaged. The picture it writes is made the first time it is needed.
// Off: ?speedBlur=0, the "Speed blur" setting in the drive menu, or the system's reduced-motion setting (?speedBlur=1
// or the setting On overrides that). Cinematic has its own (look/cinema.js).
import * as T from 'three';
import { speedState, blurShare, BLUR_CARS, carScreenBox } from './speed-state.mjs';

const KEY = 'fogcity.speedBlur';
const FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tDepth;
uniform vec2 uClip, uTan, uRes;
uniform mat3 uCam;          // view to world directions
uniform mat4 uPrev;         // a place relative to this frame's camera, to last frame's clip space
uniform float uShare, uMost;
uniform vec4 uCarA[${BLUR_CARS}];  // x, y, z from the camera; grade
uniform vec4 uCarB[${BLUR_CARS}];  // forward x, z; 1 when used
uniform vec4 uCarR[${BLUR_CARS}];  // the car's box on the screen (uv min x, min y, max x, max y): no tap outside them needs the depth
bool nearCar(vec2 uv) {
  for (int i = 0; i < ${BLUR_CARS}; i++) {
    if (uCarB[i].z < 0.5) break;
    if (uv.x >= uCarR[i].x && uv.y >= uCarR[i].y && uv.x <= uCarR[i].z && uv.y <= uCarR[i].w) return true;
  }
  return false;
}
vec3 relAt(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  float z = (uClip.x * uClip.y) / ((uClip.y - uClip.x) * d - uClip.y);
  return uCam * vec3((uv * 2.0 - 1.0) * uTan * -z, z);
}
bool onCar(vec3 p) {
  for (int i = 0; i < ${BLUR_CARS}; i++) {
    if (uCarB[i].z < 0.5) break;
    vec3 d = p - uCarA[i].xyz;
    float along = dot(d.xz, uCarB[i].xy), side = d.x * -uCarB[i].y + d.z * uCarB[i].x, up = d.y - along * uCarA[i].w;
    if (abs(along) < 2.75 && abs(side) < 1.3 && up > 0.05 && up < 2.4) return true;
  }
  return false;
}
void main() {
  vec4 c = texture2D(tColor, vUv);
  gl_FragColor = vec4(c.rgb, 1.0);
  vec3 p = relAt(vUv);
  vec4 q = uPrev * vec4(p, 1.0);
  if (q.w <= 0.0) return;
  vec2 way = (vUv - (q.xy / q.w * 0.5 + 0.5)) * uRes;
  float len = length(way) * uShare;
  if (len < 0.8 || nearCar(vUv) && onCar(p)) return;
  way *= uShare * min(1.0, uMost / len) / uRes;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 sum = c.rgb; float n = 1.0;
  for (int i = 0; i < 6; i++) {
    vec2 uv = vUv + way * ((float(i) + j) / 6.0 - 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || nearCar(uv) && onCar(relAt(uv))) continue;
    sum += texture2D(tColor, uv).rgb; n += 1.0;
  }
  gl_FragColor = vec4(clamp(sum / n, 0.0, 1.0), 1.0);
}`;

const wish = () => {
  if (typeof window === 'undefined') return false;
  const flag = new URLSearchParams(location.search).get('speedBlur');
  if (flag !== null) return flag !== '0';
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  if (saved) return saved === 'on';
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
};
let on = wish();

/** The setting in the drive menu, next to Quality; no reload. */
function installSetting() {
  const place = () => {
    const anchor = (document.getElementById('weather-quality') ?? document.getElementById('weather'))?.closest('label');
    if (!anchor || document.getElementById('speed-blur')) return;
    const label = document.createElement('label'), span = document.createElement('span'), select = document.createElement('select');
    label.className = 'opt-field'; span.textContent = 'Speed blur';
    select.id = 'speed-blur'; select.title = 'Blur the street at speed'; select.setAttribute('aria-label', 'Speed blur');
    select.append(new Option('On', 'on', false, on), new Option('Off', 'off', false, !on));
    select.addEventListener('change', () => { on = select.value === 'on'; try { localStorage.setItem(KEY, select.value); } catch {} });
    label.append(span, select);
    anchor.after(label);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', place, { once: true }); else place();
}

/** makePass: post.js's full-screen pass maker. */
export function createSpeedBlur(renderer, makePass, settings) {
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const viewProj = new T.Matrix4(), corner = new T.Vector4();
  const project = (x, y, z) => { corner.set(x, y, z, 1).applyMatrix4(viewProj); return corner.w > 0 ? [corner.x / corner.w * .5 + .5, corner.y / corner.w * .5 + .5] : null; };
  const prevView = new T.Matrix4(), prevProj = new T.Matrix4(), prevAt = new T.Vector3(), at = new T.Vector3(), shift = new T.Matrix4();
  let step = null, rt = null, seen = false, runs = 0, offered = false;
  // (the frame-rate watch turns the occlusion off on a slow machine: the blur goes with it)
  const allowed = (s) => (s.level === 'high' || s.level === 'ultra') && s.ao.on && !s.cinema?.on;

  function remember(camera) {
    prevView.copy(camera.matrixWorldInverse); prevProj.copy(camera.projectionMatrix); prevAt.copy(at); seen = true;
  }
  /** The blurred picture's texture, or null when there is nothing to blur (the composite then reads the picture). */
  function apply(picture, camera, w, h) {
    const s = settings();
    if (!allowed(s) || !camera.isPerspectiveCamera) { seen = false; return null; }
    if (!offered) { offered = true; installSetting(); }
    at.setFromMatrixPosition(camera.matrixWorld);
    const share = on && seen && at.distanceTo(prevAt) < 6 ? blurShare(speedState) : 0;
    if (share < .02) { remember(camera); return null; }
    step ??= makePass(FRAG, { tColor: { value: null }, tDepth: { value: null }, uClip: { value: new T.Vector2() }, uTan: { value: new T.Vector2() }, uRes: { value: new T.Vector2() },
      uCam: { value: new T.Matrix3() }, uPrev: { value: new T.Matrix4() }, uShare: { value: 0 }, uMost: { value: 0 },
      uCarA: { value: Array.from({ length: BLUR_CARS }, () => new T.Vector4()) }, uCarR: { value: Array.from({ length: BLUR_CARS }, () => new T.Vector4()) }, uCarB: { value: Array.from({ length: BLUR_CARS }, () => new T.Vector4()) } });
    if (!rt || rt.width !== w || rt.height !== h) {
      rt?.dispose();
      rt = new T.WebGLRenderTarget(w, h, { type: T.UnsignedByteType, depthBuffer: false });
      rt.texture.generateMipmaps = false;
      rt.texture.minFilter = rt.texture.magFilter = T.LinearFilter;
    }
    const u = step.material.uniforms, ty = Math.tan(camera.fov * Math.PI / 360);
    u.tColor.value = picture.texture; u.tDepth.value = picture.depthTexture;
    u.uClip.value.set(camera.near, camera.far); u.uTan.value.set(ty * camera.aspect, ty); u.uRes.value.set(w, h);
    u.uCam.value.setFromMatrix4(camera.matrixWorld);
    u.uPrev.value.copy(prevProj).multiply(prevView).multiply(shift.makeTranslation(at.x, at.y, at.z));
    u.uShare.value = share; u.uMost.value = 26 * h / 1080;
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const pad = 2 / Math.min(w, h);
    for (let i = 0; i < BLUR_CARS; i++) {
      const c = speedState.cars[i];
      const box = c && carScreenBox(c, project, pad);
      if (c) u.uCarR.value[i].set(...box);
      if (!c) { u.uCarB.value[i].set(0, 0, 0, 0); continue; }
      u.uCarA.value[i].set(c.x - at.x, (c.y ?? 0) - at.y, c.z - at.z, c.pitch ? Math.tan(c.pitch) : 0);
      u.uCarB.value[i].set(Math.sin(c.heading), -Math.cos(c.heading), 1, 0);
    }
    renderer.setRenderTarget(rt); renderer.render(step.scene, ortho);
    remember(camera);
    runs++;
    return rt.texture;
  }
  return { apply, info: () => ({ on, runs }), dispose() { rt?.dispose(); step?.material.dispose(); step?.mesh.geometry.dispose(); } };
}
