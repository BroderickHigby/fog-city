// The splash of a dive: drops thrown up in a crown and a jet, and rings with a patch of foam on the water.
// Two small draws, placed by the clock alone (dive.mjs), so nothing has to be stepped.
import * as T from 'three';
import { daylight } from './daylight.js';

const LEVEL = -.34, LASTS = 6.5, WIDE = 4.5, DROPS = 560;

const LIGHT = /* glsl */ `
uniform vec3 sunLight, skyLight;
float daylight() { return clamp(.72 * skyLight.g + .12 * sunLight.g, .14, 1.15); }
`;
const DROP_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>
attribute vec4 fling; // velocity, delay
attribute float size;
uniform float age, force, height;
varying float show;
void main() {
  float t = age - fling.w;
  vec3 v = fling.xyz * pow(force, .35);
  // Spray is slowed by the air, the finer the more.
  float drag = size > .1 ? 2.6 : .5;
  float run = (1. - exp(-drag * max(0., t))) / drag;
  vec3 at = position * force + vec3(v.x * run, v.y * run - 4.4 * t * t, v.z * run);
  show = t > 0. && at.y > -.03 ? 1. : 0.;
  if (size > .1) show *= min(.3, .16 * force) * exp(-2. * t);
  vec4 mvPosition = modelViewMatrix * vec4(at, 1.);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = show > 0. ? clamp(size * sqrt(force) * (size > .1 ? 1. + 2. * t : 1.) * height * projectionMatrix[1][1] / max(.1, -mvPosition.z), 1., 220.) : 0.;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
const DROP_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>
${LIGHT}
varying float show;
void main() {
  if (show <= 0.) discard;
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord * 2. - 1.;
  float r = dot(c, c);
  if (r > 1.) discard;
  gl_FragColor = vec4(mix(vec3(.62, .80, .78), vec3(1.), .5 - .5 * c.y) * daylight(), show * (show < .5 ? 1. - r : .85 * (1. - r * r)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
const RING_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>
varying vec2 p;
void main() {
  p = position.xz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
const RING_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>
${LIGHT}
uniform sampler2D slopes;
uniform float age, force;
varying vec2 p;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(p), front = .25 + 1.05 * age;
  vec2 n = texture2D(slopes, p * .43 + age * .02).rg - .5, fine = texture2D(slopes, p * 1.7 - age * .05).ba - .5;
  // A train of waves behind the first one, longer and flatter as it spreads.
  float back = front - r + .25 * n.x;
  float train = back > 0. ? sin(back * 11.) * exp(-1.1 * back) : 0.;
  train *= smoothstep(0., .25, back) * exp(-.42 * age) * (1. - smoothstep(${(WIDE - 1.2).toFixed(1)}, ${WIDE.toFixed(1)}, r)) * min(1.3, force);
  float patch_ = .35 + .55 * force * (1. - exp(-2.5 * age));
  float foam = (1. - smoothstep(patch_ * .45, patch_, r + .7 * n.y)) * smoothstep(-.12, .22, fine.x + .5 * n.x + .25 - .11 * age) * exp(-.45 * age);
  float light = daylight();
  float crest = max(0., train), hollow = max(0., -train);
  float alpha = clamp(.9 * foam + .55 * crest + .42 * hollow, 0., .95);
  vec3 color = (.9 * foam * vec3(.80, .93, .90) + .55 * crest * vec3(.62, .82, .80) + .42 * hollow * vec3(.03, .09, .06)) / max(.001, .9 * foam + .55 * crest + .42 * hollow);
  gl_FragColor = vec4(color * light, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// A fixed scatter: the same drops for every dive.
const roll = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

export function addSplash(root, low) {
  const day = daylight(root, low), group = new T.Group(), size = new T.Vector2();
  group.name = 'Sutro splash';
  group.visible = false;
  root.add(group);
  const uniforms = { ...T.UniformsUtils.clone(T.UniformsLib.fog), age: { value: 0 }, force: { value: 1 }, height: { value: 700 },
    sunLight: day.sunLight, skyLight: day.skyLight, slopes: day.slopes ?? { value: null } };
  const count = low ? 120 : DROPS, at = [], fling = [], sizes = [];
  for (let i = 0; i < count; i++) {
    const a = 2 * Math.PI * roll(i, 1), mist = i % 12 === 0, jet = !mist && i % 3 === 0, b = roll(i, 2), c = roll(i, 3);
    const out = jet ? .5 * b : .9 + 1.3 * b, up = mist ? 2.5 + 2 * c : jet ? 2.6 + 3.2 * c : 1.7 + 2.3 * c * (1 - .4 * b), r = jet ? .10 : .30;
    at.push(r * Math.cos(a), 0, r * Math.sin(a));
    fling.push(out * Math.cos(a), up, out * Math.sin(a), jet ? .12 + .10 * b : .07 * c);
    sizes.push(mist ? .22 + .2 * b : .009 + .022 * roll(i, 4) ** 2);
  }
  const drops = new T.BufferGeometry();
  drops.setAttribute('position', new T.Float32BufferAttribute(at, 3));
  drops.setAttribute('fling', new T.Float32BufferAttribute(fling, 4));
  drops.setAttribute('size', new T.Float32BufferAttribute(sizes, 1));
  const points = new T.Points(drops, new T.ShaderMaterial({ name: 'Sutro drops', uniforms, fog: true, transparent: true, depthWrite: false, vertexShader: DROP_VERTEX, fragmentShader: DROP_FRAGMENT }));
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.onBeforeRender = renderer => { uniforms.height.value = renderer.getDrawingBufferSize(size).y / 2; };
  const quad = new T.PlaneGeometry(2 * WIDE, 2 * WIDE).rotateX(-Math.PI / 2);
  const rings = new T.Mesh(quad, new T.ShaderMaterial({ name: 'Sutro rings', uniforms, fog: true, transparent: true, depthWrite: false, vertexShader: RING_VERTEX, fragmentShader: RING_FRAGMENT }));
  rings.position.y = .006;
  rings.renderOrder = 1;
  group.add(points, rings);
  /** `splash` as dive.mjs gives it. */
  return ({ age, x, z, size: force }) => {
    group.visible = age < LASTS;
    if (!group.visible) return;
    group.position.set(x, LEVEL, z);
    uniforms.age.value = age;
    uniforms.force.value = force;
    points.visible = age < 2;
  };
}

/** How a splash sounds from the camera: { level, pan }, or null beyond hearing. */
export function heard({ x, z, size }, camera) {
  const dx = x - camera.position.x, dz = z - camera.position.z, far = Math.hypot(dx, dz), e = camera.matrixWorld.elements;
  if (far > 90) return null;
  return { level: Math.min(.8, .5 * size / (1 + (far / 14) ** 1.5)), pan: .7 * (dx * e[0] + dz * e[2]) / Math.max(1, far) };
}
