// What cars, glass and metal mirror (scene.environment): the street of the reflection picture under the sky that
// is up there now.
//
// The picture (vehicle.js, REFLECTION_URL) is a street on a gray day, and it stood in every weather. Here its
// trees, houses and ground stay, and its gray sky is cut out for the live one (art/sky.js, the same values the
// haze and the fog color come from). The new sky is brought to the mean brightness of the gray one, so the fill
// light that was balanced against it stays as it was; only its color and its bright side change.
//
// It is written into the environment map that every material already holds, so nothing is swapped and no shader
// is built again. Nothing to download. Only when the sky has changed: two small pictures and three's own filter.
// Medium and above (phones have no live sky). ?skyMirror=0 leaves the gray day in.
import * as T from 'three';
import { SKY_FUNCS, SKY_PARS } from '../art/sky.js';

export const SIZE = Object.freeze([512, 256]);
/** Brightness of the picture where its street ends and its sky begins (linear). */
export const CUT = Object.freeze([0.45, 0.85]);
/** How much of the sky's own color it keeps: the balance was set under a gray sky, and all of it turned the
 * shade on a clear day deep blue (photos of The Embarcadero: about 81 100 141 on asphalt). */
export const COLOR = 0.4;
/** Seconds between two pictures while a weather fades. */
export const EVERY = 0.7;

const VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const HEAD = /* glsl */ `
#include <common>
varying vec2 vUv;
uniform sampler2D tStreet;
// three's own layout of an equirectangular picture
vec3 wayOf(vec2 uv) { float a = (uv.x - 0.5) * 6.2831853, h = (uv.y - 0.5) * 3.1415927; return vec3(cos(a) * cos(h), sin(h), sin(a) * cos(h)); }
float openAt(vec3 street, float up) { return smoothstep(${CUT[0].toFixed(2)}, ${CUT[1].toFixed(2)}, dot(street, vec3(0.2126, 0.7152, 0.0722))) * smoothstep(0.0, 0.03, up); }`;
/** rgb: the live sky where the street leaves it open; a: the gray sky there. Both by the size of the texel in the round. */
const SHARE_FRAG = /* glsl */ `
${HEAD}
${SKY_PARS}
${SKY_FUNCS}
void main() {
  vec3 d = wayOf(vUv), street = texture2D(tStreet, vUv).rgb;
  float open = openAt(street, d.y);
  vec3 col = fcSkyBase(d);
  vec4 hi = fcHighClouds(d); col = mix(col, hi.rgb, hi.a);
  vec4 lo = fcLowClouds(d, 1.0); col = mix(col, lo.rgb, lo.a);
  float round = max(cos((vUv.y - 0.5) * 3.1415927), 0.02);
  gl_FragColor = vec4(min(col, vec3(12.0)), dot(street, vec3(0.2126, 0.7152, 0.0722))) * open * round;
}`;
const JOIN_FRAG = /* glsl */ `
${HEAD}
uniform sampler2D tShare;
void main() {
  vec3 d = wayOf(vUv), street = texture2D(tStreet, vUv).rgb;
  float open = openAt(street, d.y), round = max(cos((vUv.y - 0.5) * 3.1415927), 0.02);
  vec4 mean = textureLod(tShare, vec2(0.5), ${Math.log2(SIZE[0]).toFixed(1)});
  float now = max(dot(mean.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-5);
  vec3 sky = textureLod(tShare, vUv, 0.0).rgb / round;
  sky = mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), sky, ${COLOR.toFixed(2)});
  // the street takes half of the sky's tint
  vec3 tint = sqrt(mix(vec3(1.0), max(mean.rgb / now, vec3(0.02)), ${COLOR.toFixed(2)}));
  gl_FragColor = vec4(street * (1.0 - open) * tint + sky * (mean.a / now), 1.0);
}`;

/** The parts of the sky a mirror shows, as one list, to see whether it has changed. */
const KEYS = ['uSunDir', 'uZenith', 'uMid', 'uHorizon', 'uHorizonSun', 'uHazeSun', 'uLow', 'uHigh'];
export function skySignature(sky) {
  const out = KEYS.flatMap((k) => sky[k]?.value?.toArray?.() ?? []);
  out.push(sky.uStrip?.value?.x ?? 0);
  return out;
}
export const sameSky = (a, b, by = 1e-4) => !!a && !!b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by * Math.max(1, Math.abs(v)));

/**
 * env: the render target from addReflection, with the decoded street render target (`street`) and the filter that made
 * it (`filter`: three fills a given target only with the filter that has made one of that size).
 */
export function createLiveReflection(renderer, env) {
  const { street, filter } = env;
  let made = null, last = null, since = Infinity, parts = null, count = 0;
  const target = (mips) => new T.WebGLRenderTarget(SIZE[0], SIZE[1], { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: mips,
    minFilter: mips ? T.LinearMipmapLinearFilter : T.LinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping });
  function build(sky) {
    const pass = (fragmentShader, uniforms) => new T.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new T.Mesh(geometry); mesh.frustumCulled = false;
    const scene = new T.Scene(); scene.add(mesh);
    const share = target(true), join = target(false);
    join.texture.mapping = T.EquirectangularReflectionMapping;
    return { share, join, mesh, scene, geometry, camera: new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      sky: pass(SHARE_FRAG, { ...sky, tStreet: { value: street.texture } }), both: pass(JOIN_FRAG, { tStreet: { value: street.texture }, tShare: { value: share.texture } }) };
  }
  function make(sky) {
    parts ??= build(sky);
    const before = renderer.getRenderTarget(), xr = renderer.xr.enabled, auto = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false;
    try {
      for (const [material, to] of [[parts.sky, parts.share], [parts.both, parts.join]]) {
        parts.mesh.material = material;
        renderer.setRenderTarget(to); renderer.render(parts.scene, parts.camera);
      }
      filter.fromEquirectangular(parts.join.texture, env);
    } finally { renderer.setRenderTarget(before); renderer.xr.enabled = xr; renderer.shadowMap.autoUpdate = auto; }
    count++; since = 0;
  }
  return {
    /** Once a frame, before the picture. sky: the uniforms of the 'atmosphere-sky' material. True when it drew. */
    update(sky, dt = 0) {
      if (!sky) return false;
      since += dt;
      const now = skySignature(sky), still = sameSky(now, last);
      last = now;
      if (sameSky(now, made) || (made && !still && since < EVERY)) return false;
      make(sky); made = now;
      return true;
    },
    info: () => ({ count }),
    dispose() {
      if (parts) { parts.share.dispose(); parts.join.dispose(); parts.geometry.dispose(); parts.sky.dispose(); parts.both.dispose(); parts = null; }
      street.dispose(); filter.dispose();
    },
  };
}
