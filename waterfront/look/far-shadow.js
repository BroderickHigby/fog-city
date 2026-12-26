// Building shadows past the sun's shadow map (look/index.js, look/post.js).
//
// The shadow map covers the ground near the camera; past its box the loaded streets had no shadow at all, and
// only the far city (700 m on) shaded itself. Here one picture of the whole city says how high the shade
// stands: a point lower than `height(x, z)` cannot see the sun. It is made on the graphics card from the roof
// heights in the far city's mask (far-city/bake-mask.mjs, already loaded), in ten small passes that double
// their reach each time, one pass a frame, and only again when the sun has moved. The finish then reads it once
// a pixel. Nothing to download; about 8 MB of graphics memory while it stands.
import * as T from 'three';
import { MASK } from '../far-city/mask-layout.mjs';

export const CELL = MASK.spanM / MASK.size;
export const PASSES = 10;           // reach: 2^(PASSES - 1) steps, about 3.7 km along the sun
const MIN_SUN = 0.03, MOVED = Math.cos((0.4 * Math.PI) / 180);

/** One step toward the sun: texels (the longer side is one whole texel) and how far the ray climbs over it (m). */
export function sunStep(dir) {
  const run = Math.hypot(dir.x, dir.z), long = Math.max(Math.abs(dir.x), Math.abs(dir.z));
  if (!(dir.y > MIN_SUN) || long < 1e-3) return null;
  return { x: dir.x / long, z: dir.z / long, climb: ((run / long) * CELL * dir.y) / run };
}

/** The same sweep on plain numbers (the spec checks the passes with it): heights along one line toward the sun. */
export function sweepLine(roofs, climb, passes = PASSES) {
  const at = (l, i) => l[Math.min(l.length - 1, i)];
  let h = roofs.map((_, i) => at(roofs, i + 1) - climb);
  for (let k = 0; k < passes - 1; k++) h = h.map((v, i) => Math.max(v, at(h, i + 2 ** k) - climb * 2 ** k));
  return h;
}

const VERT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAG = /* glsl */ `
uniform sampler2D tFrom; uniform vec3 uStep; uniform float uFirst;
const float SIZE = ${MASK.size.toFixed(1)};
void main() {
  vec4 there = textureLod(tFrom, (gl_FragCoord.xy + uStep.xy) / SIZE, 0.0);
  // the first pass reads the mask: roofs in steps of ${MASK.heightStep} m, 0 for none
  float h = uFirst > 0.5 ? there.b * ${(255 * MASK.heightStep).toFixed(1)} - uStep.z
    : max(texelFetch(tFrom, ivec2(gl_FragCoord.xy), 0).r, there.r - uStep.z);
  gl_FragColor = vec4(h, 0.0, 0.0, 1.0);
}`;

/** GLSL for the finish: takes the sun's share off a point in shade past the shadow map. `n`: the surface's normal. */
export const FAR_SHADOW_GLSL = /* glsl */ `
uniform sampler2D tCast;      // how high the shade stands (m)
uniform vec4 uCast;           // toward the sun (world), strength
uniform mat4 uCastNear;       // the shadow map's own box
uniform float uCastEdge;
vec3 castShade(vec3 lin, vec3 at, vec3 n, float clearAir) {
  float facing = dot(n, uCast.xyz);
  if (facing <= 0.02) return lin;
  vec3 box = (uCastNear * vec4(at, 1.0)).xyz;
  float edge = min(min(box.x, 1.0 - box.x), min(box.y, 1.0 - box.y));
  float past = 1.0 - smoothstep(0.0, uCastEdge, edge);
  if (past <= 0.0) return lin;
  // read a little outside a wall, so that a building does not shade itself
  vec2 uv = (at.xz + n.xz * ${(CELL * 0.9).toFixed(2)} - vec2(${MASK.x0.toFixed(1)}, ${MASK.z0.toFixed(1)})) / ${MASK.spanM.toFixed(1)};
  float shade = smoothstep(0.8, 3.2, texture2D(tCast, uv).r - at.y);
  // what is left is the light of the sky: the share the sun gave falls as the surface turns from it
  vec3 left = vec3(0.30, 0.345, 0.43) / (vec3(0.30, 0.345, 0.43) + facing);
  return lin * mix(vec3(1.0), left, shade * past * uCast.w * clearAir);
}`;

/** Read by the far city's shader: 0 while the finish casts these shadows, so nothing is shaded twice. */
export const farCastUniform = { value: 1 };
let mask = null;
/** The far city hands over its mask when it has loaded (null when it goes). */
export function setCityMask(texture) { mask = texture; }

export function createFarShadow(renderer) {
  let work = null, front = null, pass = null, step = null, done = 0, supported = null, from = null;
  const madeFor = new T.Vector3(), want = new T.Vector3();
  const target = () => {
    const rt = new T.WebGLRenderTarget(MASK.size, MASK.size, { type: T.HalfFloatType, format: T.RedFormat, depthBuffer: false,
      minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false });
    rt.texture.colorSpace = T.NoColorSpace;
    return rt;
  };
  function makePass() {
    const material = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { tFrom: { value: null }, uStep: { value: new T.Vector3() }, uFirst: { value: 0 } } });
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new T.Mesh(geometry, material); mesh.frustumCulled = false;
    const scene = new T.Scene(); scene.add(mesh);
    return { scene, material, geometry, camera: new T.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }
  function draw(source, to, k) {
    const u = pass.material.uniforms, n = k === 0 ? 1 : 2 ** (k - 1);
    u.tFrom.value = source; u.uFirst.value = k === 0 ? 1 : 0;
    u.uStep.value.set(step.x * n, step.z * n, step.climb * n);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(to);
    renderer.render(pass.scene, pass.camera);
    renderer.setRenderTarget(before);
  }
  /** Is the pass's graphics program made? It is asked for here and made beside the game. A draw would wait for it, behind all the
   *  programs of the city that are on their way: 0.9 s in the middle of a drive after an update, 2.7 s on a first visit (Mac app, 2026-12-25). */
  function programReady(to) {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(to); // (what it draws into is a part of a program)
    renderer.compile?.(pass.scene, pass.camera);
    renderer.setRenderTarget(before);
    return renderer.properties?.get(pass.material)?.currentProgram?.isReady?.() !== false;
  }
  return {
    /** Once a frame. dir: toward the sun. Returns the shade's picture and the sun it was made for, or null. */
    update(dir) {
      supported ??= Boolean(renderer.extensions?.has('EXT_color_buffer_float') || renderer.extensions?.has('EXT_color_buffer_half_float'));
      // (version 0: the texture gate still holds the mask back, a draw would read an empty picture)
      if (!supported || !mask?.version || !dir) return front && dir?.y > MIN_SUN ? { texture: front.texture, sun: madeFor } : null;
      if (!work && (!front || madeFor.dot(dir) < MOVED) && sunStep(dir)) {
        want.copy(dir).normalize(); step = sunStep(want); done = 0; from = mask;
        pass ??= makePass(); work = [target(), target()];
      }
      if (work && programReady(work[done % 2])) {
        const to = work[done % 2];
        draw(from.isTexture ? from : from.texture, to, done);
        from = to; done++;
        if (done === PASSES) {
          front?.dispose(); front = to; work[done % 2].dispose(); work = null; madeFor.copy(want);
        }
      }
      return front && dir.y > MIN_SUN ? { texture: front.texture, sun: madeFor } : null;
    },
    info: () => ({ mask: Boolean(mask), supported, ready: Boolean(front), making: Boolean(work), sun: madeFor.toArray() }),
    dispose() { front?.dispose(); work?.forEach((rt) => rt.dispose()); front = work = null; pass?.material.dispose(); pass?.geometry.dispose(); },
  };
}
