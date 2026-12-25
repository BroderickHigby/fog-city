import * as T from 'three';
import { grain } from './weathering.js';
import { X, Y, Z } from './site.mjs';

// Hand-made panes between putty lines, all in one draw. The lines are drawn
// in the shader and fade to their average with distance: thousands of real
// bars thinner than a pixel would shimmer down the 110 m nave.
const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>
attribute vec3 side;
varying vec2 pane; varying vec3 local; varying vec3 out_;
void main() {
  pane = uv; local = position; out_ = side;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>
varying vec2 pane; varying vec3 local; varying vec3 out_;
uniform sampler2D stains;
uniform vec3 sunLight, skyLight, hall;
float hash(vec2 c) { return fract(sin(dot(c, vec2(41.3, 289.1))) * 4375.5); }
float putty(float x, float half_, float w) {
  float d = min(fract(x), 1. - fract(x));
  return mix(1. - smoothstep(half_ - .5 * w, half_ + .5 * w, d), 2. * half_, smoothstep(.25, .7, w));
}
void main() {
  #include <logdepthbuf_fragment>
  vec2 w = fwidth(pane), cell = floor(pane), f = fract(pane);
  float roof = smoothstep(.2, .5, abs(out_.y));
  float near_ = 1. - smoothstep(.22, .7, max(w.x, w.y));
  float cast_ = mix(.5, hash(cell), near_);
  float second = mix(.5, hash(cell + 17.), near_);
  vec2 at = roof > .5 ? local.xz : local.yz + local.xx;
  float stain = texture2D(stains, at * vec2(.063, .047)).r;
  float salt = texture2D(stains, at * .71).r;
  // Dirt gathers above the lower putty line of each pane, and in its corners.
  vec2 e = abs(f - .5) * 2.;
  float corner = near_ * smoothstep(.55, 1.5, dot(e, e)) + near_ * .55 * (1. - smoothstep(.0, .35, f.y));
  float grime = clamp(.55 * smoothstep(.42, .82, stain) + .35 * corner * (.4 + salt), 0., 1.);
  vec3 eye = cameraPosition - hall;
  bool inside = abs(eye.x) < 37. && abs(eye.z) < 55. && eye.y < 21.;
  float facing = abs(dot(normalize(eye - local), out_));
  float day = clamp(.72 * skyLight.g + .12 * sunLight.g, 0., 1.);
  // At night the panes let the dark sky through instead of shining themselves.
  vec3 sky = (skyLight * .66 + sunLight * .085) * mix(.30, 1., smoothstep(.12, .75, day));
  // Green-white antique glass scatters the sky; a few panes are newer and clear.
  vec3 color = sky * mix(vec3(.82, .89, .84), vec3(1., 1.01, .96), cast_);
  float alpha = mix(.15 + .13 * second * second, .52 + .24 * second, roof);
  color = mix(color, sky * vec3(.42, .39, .31), grime);
  alpha = mix(alpha, .80, .75 * grime);
  float sheen = .04 + .96 * pow(1. - facing, 5.);
  if (!inside) {
    // Each pane sits a little askew, so the reflected sky breaks up from pane to pane.
    color = mix(color, sky * (.72 + .5 * cast_), sheen);
    alpha = max(alpha, .30 + .10 * second + .6 * sheen);
    // Lamps behind dirty glass in the evening.
    float evening = 1. - smoothstep(.45, 1., day);
    float lamps = smoothstep(17., 3., local.y) * evening;
    color = mix(color, vec3(.86, .43, .15) * (.62 + .30 * second), .62 * lamps * (1. - sheen));
  }
  float line = max(putty(pane.x, .035, w.x), putty(pane.y, .026, w.y));
  color = mix(color, sky * vec3(.13, .17, .11), line);
  alpha = mix(alpha, .94, line);
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** `day` holds the weather's sunLight and skyLight uniforms (daylight.js). */
export function glazing(root, day) {
  const material = new T.ShaderMaterial({
    name: 'Sutro glass', vertexShader: VERTEX, fragmentShader: FRAGMENT, fog: true,
    transparent: true, depthWrite: false, side: T.DoubleSide,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), stains: { value: grain() }, hall: { value: new T.Vector3(X, Y, Z) },
      sunLight: day.sunLight, skyLight: day.skyLight },
  });
  material.forceSinglePass = true;
  const vertices = [], uv = [], sides = [], indices = [];
  const p = new T.Vector3(), q = new T.Vector3(), r = new T.Vector3();
  // u by v panes on the quad a, b, c, d.
  function panel(a, b, c, d, u, v) {
    const i = vertices.length / 3;
    vertices.push(...a, ...b, ...c, ...d);
    uv.push(0, 0, u, 0, u, v, 0, v);
    p.fromArray(a); q.fromArray(b).sub(p); r.fromArray(d).sub(p); q.cross(r).normalize();
    for (let k = 0; k < 4; k++) sides.push(q.x, q.y, q.z);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  // A triangle a, b with its top at c, its panes upright.
  function gable(a, b, c, u, v) {
    const i = vertices.length / 3;
    vertices.push(...a, ...b, ...c);
    uv.push(0, 0, u, 0, u / 2, v);
    for (let k = 0; k < 3; k++) sides.push(0, 0, 1);
    indices.push(i, i + 1, i + 2);
  }
  function finish() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setAttribute('side', new T.Float32BufferAttribute(sides, 3));
    g.setIndex(indices);
    const mesh = new T.Mesh(g, material);
    mesh.name = 'Sutro · glass';
    mesh.renderOrder = 2;
    root.add(mesh);
  }
  return { panel, gable, finish };
}
