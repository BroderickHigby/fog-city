import * as T from 'three';
import { createFireball, daylight } from './car-finish/fireball.js';

/** m: how big the blast is; s: how long it lasts (the view goes back to land after 1.05 s, by then it is smoke: water-crash.mjs). */
const BLAST = Object.freeze({ size: 4.4, span: 1.5 });

/** m: a camera nearer than `eye` to the crash is the driver's; the blast then stands `ahead` of it, over the water. */
const NEAR = Object.freeze({ eye: 5, ahead: 11 });

/** Where the blast stands for this eye: where the car hit the water, or farther on when the eye is inside the car. */
export function blastPlace(hit, eye) {
  if (!eye || Math.hypot(hit.x - eye.x, hit.z - eye.z) >= NEAR.eye) return { x: hit.x, y: hit.y, z: hit.z };
  // (along the car, not toward the hit: that is often a corner of the bumper. Behind it when it went in backward)
  const way = (hit.direction ?? 1) * NEAR.ahead, h = hit.heading ?? 0;
  return { x: eye.x + Math.sin(h) * way, y: hit.y, z: eye.z - Math.cos(h) * way };
}

// The car lands in the water: a fireball in a crown of spray (car-finish/fireball.js), and on the water a ring of foam
// that runs outward and the light of the fire. Two draws, and none at rest.
export function createWaterCrashView(scene) {
  const root = new T.Group(), ball = createFireball(.37);
  root.visible = false; root.name = 'Water impact'; scene.add(root);
  const foam = new T.Mesh(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    uniforms: { uRing: { value: new T.Vector4() }, uDay: ball.mesh.material.uniforms.uDay, tNoise: ball.mesh.material.uniforms.tNoise },
    vertexShader: 'varying vec2 vAt; uniform vec4 uRing; void main() { vAt = position.xz * uRing.w; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // (ring: its radius, how much foam is left, the fire's heat, half the width of the square in m)
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      uniform sampler3D tNoise; uniform vec4 uRing; uniform float uDay; varying vec2 vAt;
      void main() {
        float r = length(vAt), torn = texture(tNoise, vec3(vAt * .16, .3)).r - .5, fine = texture(tNoise, vec3(vAt * .23, .7)).r - .5;
        // (lace: thin threads of foam round open water)
        float lace = 1.0 - abs(texture(tNoise, vec3(vAt * .41 + torn * .5, .5)).r - .5) * 7.0, thread = texture(tNoise, vec3(vAt * 1.7, .1)).r - .5;
        float edge = r + torn * 1.5, front = 1.0 - smoothstep(uRing.x - .1, uRing.x + .25, edge);
        float band = front * smoothstep(uRing.x * .35, uRing.x, edge);
        float white = clamp(band * band * .95 + front * (max(lace, 0.0) * .5 + fine * 1.3 + thread * 1.1) - .22, 0.0, 1.0) * uRing.y;
        float glow = max(0.0, 1.0 - r / uRing.w);
        vec3 fire = vec3(1.0, .36, .07) * glow * glow * uRing.z * 1.3;
        gl_FragColor = vec4(vec3(.72, .8, .84) * uDay * white + fire * (.35 + white), white * .9);
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
  }));
  foam.name = 'Water impact: foam'; foam.renderOrder = 5;
  root.add(ball.mesh, foam);
  let placed = null, at = null;
  return function draw({ event, age }, eye = null) {
    root.visible = Boolean(event) && age < BLAST.span;
    if (!root.visible) return;
    if (placed !== event) { placed = event; at = blastPlace(event.hit, eye); } // (once a crash: it does not move with the camera)
    root.position.set(at.x, at.y + .16, at.z);
    const { heat } = ball.set(age, BLAST.size, { span: BLAST.span, water: 1, day: daylight(scene) });
    const half = 9;
    foam.scale.set(half, 1, half);
    foam.material.uniforms.uRing.value.set(1 + 6.2 * (1 - Math.exp(-1.6 * age)), Math.min(1, Math.max(0, (BLAST.span - age) / .8)), heat, half);
  };
}
