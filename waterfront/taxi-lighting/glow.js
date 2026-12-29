// A restrained glow round lit lamps: the soft flare a camera records round a stop lamp at
// dusk or in fog. One additive point per lamp, one draw call per glow set. A lamp glows only
// toward the side it faces, so a stop lamp never shows through the front of its own car.
import * as T from 'three';

const vertexShader = /* glsl */ `
attribute vec3 lampNormal;
attribute vec3 lampColor;
attribute float lampSize;
attribute float lampLevel;
uniform float uScale;
uniform float uGain;
uniform float uSpread;
uniform float uFogDensity;
uniform float uPull;
uniform float uMaxSize;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(0.2, -mv.z);
  vec3 n = normalize(normalMatrix * lampNormal);
  float facing = smoothstep(-0.05, 0.5, dot(n, normalize(-mv.xyz)));
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  float a = lampLevel * facing * uGain * (1.0 - 0.55 * fog);
  vColor = lampColor * a;
  float px = clamp(lampSize * uSpread * uScale / d, 2.0, uMaxSize);
  gl_PointSize = a > 0.004 ? px : 0.0;
  // Draw the flare a little toward the camera so the lamp's own bumper does not cut it.
  mv.xyz += normalize(-mv.xyz) * min(uPull, d * 0.5);
  gl_Position = projectionMatrix * mv;
}`;
const fragmentShader = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 >= 1.0) discard;
  float g = (exp(-r2 * 10.0) * 0.85 + exp(-r2 * 3.0) * 0.2) * (1.0 - r2);
  gl_FragColor = vec4(vColor * g, 1.0);
}`;

export const GLOW_COLORS = Object.freeze({
  red: Object.freeze([1, 0.09, 0.04]),
  white: Object.freeze([1, 0.9, 0.76]),
  amber: Object.freeze([1, 0.55, 0.12]),
});

/** A set of up to `capacity` glows. Positions and normals are in the parent object's frame. */
export function createGlow(capacity, { pull = 0.22, maxSize = 420 } = {}) {
  const geometry = new T.BufferGeometry();
  const attr = (name, size) => {
    const a = new T.BufferAttribute(new Float32Array(capacity * size), size);
    a.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const position = attr('position', 3),
    normal = attr('lampNormal', 3),
    color = attr('lampColor', 3),
    size = attr('lampSize', 1),
    level = attr('lampLevel', 1);
  geometry.setDrawRange(0, 0);
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
  const uniforms = {
    uScale: { value: 600 },
    uGain: { value: 1 },
    uSpread: { value: 1 },
    uFogDensity: { value: 0 },
    uPull: { value: pull },
    uMaxSize: { value: maxSize },
  };
  const material = new T.ShaderMaterial({
    // not "lamp"/"light": the wet-pavement mirror keeps only lamp materials of excluded cars
    name: 'glow-flare',
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const points = new T.Points(geometry, material);
  points.name = 'lamp-glow';
  points.frustumCulled = false;
  points.renderOrder = 4;
  points.castShadow = points.receiveShadow = false;
  const buffer = new T.Vector2();
  points.onBeforeRender = (renderer, scene, camera) => {
    renderer.getDrawingBufferSize(buffer);
    const target = renderer.getRenderTarget?.();
    if (target?.isWebGLCubeRenderTarget) buffer.y = target.height; // (the mirror of the player's car; its cameras have a negative angle)
    uniforms.uScale.value = camera.isPerspectiveCamera
      ? (buffer.y * (camera.zoom || 1)) / (2 * Math.tan(T.MathUtils.degToRad(Math.abs(camera.fov)) / 2))
      : buffer.y;
    const fog = scene.fog;
    uniforms.uFogDensity.value = fog?.isFogExp2 ? fog.density : fog?.isFog ? 1.6 / Math.max(1, fog.far) : 0;
  };
  let count = 0;
  return {
    points,
    uniforms,
    get count() {
      return count;
    },
    /** Start a new frame of glows. */
    clear() {
      count = 0;
    },
    /** Add one glow; returns its slot or -1 when full. */
    push(p, n, rgb, sizeM, lvl) {
      if (count >= capacity) return -1;
      const i = count++;
      position.setXYZ(i, p.x, p.y, p.z);
      normal.setXYZ(i, n.x, n.y, n.z);
      color.setXYZ(i, rgb[0], rgb[1], rgb[2]);
      size.setX(i, sizeM);
      level.setX(i, lvl);
      return i;
    },
    /** Change one glow's level in place. */
    setLevel(i, lvl) {
      level.setX(i, lvl);
    },
    /** Upload what changed since the last frame. */
    commit({ moved = true } = {}) {
      geometry.setDrawRange(0, count);
      level.needsUpdate = true;
      if (moved) position.needsUpdate = normal.needsUpdate = color.needsUpdate = size.needsUpdate = true;
    },
    setWeather({ glow, spread }) {
      uniforms.uGain.value = glow;
      uniforms.uSpread.value = spread;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
