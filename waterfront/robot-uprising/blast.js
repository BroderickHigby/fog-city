// Fire, smoke, shock rings and beams of light, for a robot that blows up. Three draws in all, whatever happens: every
// puff is one square that faces the camera, and the graphics chip moves it (nothing is sent to it but new puffs).
// No light is added to the scene (a change in the set of lights makes three.js rebuild every material): the flash and
// the warm patch on the ground are drawn. Anything else that explodes can use boom(): it knows nothing of robots.
import * as T from 'three';

const PUFFS = 320, BEAMS = 72, SPARKS = 720;
const KIND = Object.freeze({ fire: 0, smoke: 1, flash: 2, ring: 3, glow: 4, scorch: 5 });

const PUFF_VERT = /* glsl */`
attribute vec4 born;   // x y z, time
attribute vec4 move;   // velocity, life
attribute vec4 form;   // size at the start and the end, kind, seed
uniform float now;
varying vec2 vAt; varying float vAge, vKind, vSeed, vFar, vNear;
void main() {
  float age = (now - born.w) / max(move.w, .001);
  vAge = age; vKind = form.z; vSeed = form.w; vAt = position.xy * 2.;
  if (age < 0. || age >= 1.) { gl_Position = vec4(0., 0., 2., 1.); return; }
  float t = now - born.w, slow = (1. - exp(-3.2 * t)) / 3.2;
  vec3 at = born.xyz + move.xyz * slow;
  if (form.z < 1.5) at.y += (form.z < .5 ? .9 : 1.5) * t * t * .55;
  float size = mix(form.x, form.y, form.z > 2.5 && form.z < 3.5 ? 1. - pow(1. - age, 3.) : sqrt(age));
  vec4 eye;
  if (form.z > 2.5) eye = modelViewMatrix * vec4(at + vec3(position.x, 0., -position.y) * size, 1.); // (flat on the ground)
  else {
    float a = form.w * 6.283 + (form.z < 1.5 ? (form.w - .5) * t * 1.6 : 0.), c = cos(a), s = sin(a);
    eye = modelViewMatrix * vec4(at, 1.);
    eye.xy += mat2(c, s, -s, c) * position.xy * size;
    eye.z += size * (form.z > 1.5 ? .55 : .3); // (in front of what it wraps)
  }
  vNear = -eye.z; // (the flash is softer close by: never a white screen)
  vFar = form.z > 2.5 ? 1. : smoothstep(.7, 2.6, -eye.z); // (no puff fills the screen)
  gl_Position = projectionMatrix * eye;
}`;
const PUFF_FRAG = /* glsl */`
uniform sampler2D noise;
uniform float day;
varying vec2 vAt; varying float vAge, vKind, vSeed, vFar, vNear;
vec3 heat(float t) { return vec3(2.5, 1.55, .85) * vec3(smoothstep(.0, .5, t), smoothstep(.18, 1.1, t), smoothstep(.75, 1.5, t)); }
void main() {
  float r = length(vAt); if (r > 1.) discard;
  vec2 u = vAt * .21 + vSeed * vec2(7.1, 3.7);
  float n = texture2D(noise, u).r * .62 + texture2D(noise, u * 2.3 + vAge * .12).r * .38;
  vec4 c;
  if (vKind < .5) {
    float body = (1. - r * r) * 1.25 + (n - .5) * 1.9 - vAge * vAge * 1.35;
    float a = smoothstep(.02, .42, body) * smoothstep(1., .72, r), t = (body * .85 + (n - .5) * 1.1) * (1. - vAge * .85) + .12;
    vec3 soot = vec3(.035, .028, .024);
    c = vec4(mix(soot, heat(t), smoothstep(.0, .25, t)) * a, a * mix(.72, .95, smoothstep(.1, .6, vAge))); // (gives light at first, covers at the end)
  } else if (vKind < 1.5) {
    float body = (1. - r * r) * 1.15 + (n - .5) * 1.5 - vAge * .75;
    float a = smoothstep(.0, .75, body) * smoothstep(1., .7, r) * min(1., vAge * 9.) * (1. - vAge) * .8;
    c = vec4((vec3(.055, .052, .05) + .10 * day * (n + .2)) * a + vec3(1.9, .55, .1) * a * max(0., .22 - vAge) * n * 1.4, a);
  } else if (vKind < 2.5) {
    float g = pow(1. - r, 2.2) + .9 * exp(-r * r * 26.);
    c = vec4(vec3(1.9, 1.25, .62) * g * smoothstep(1.5, 9., vNear) * (1. - vAge) * (1. - vAge), 0.);
  } else if (vKind < 3.5) {
    float edge = exp(-pow((r - .9) * 26., 2.)) * (.3 + n * n * 1.6);
    c = vec4(vec3(.8, .62, .45) * edge * (1. - vAge) * (1. - vAge), edge * .22 * (1. - vAge));
  } else if (vKind < 4.5) {
    c = vec4(vec3(.7, .3, .08) * pow(1. - r, 1.9) * (1. - vAge) * (1. - vAge * .6) * (.75 + .5 * n), 0.);
  } else {
    float a = smoothstep(.0, .55, (1. - r) + (n - .5) * .9) * smoothstep(1., .75, r) * .62 * (1. - smoothstep(.65, 1., vAge)) * min(1., vAge * 40.);
    c = vec4(vec3(.012, .010, .009) * a, a);
  }
  gl_FragColor = c * vFar;
  if (gl_FragColor.a + gl_FragColor.r < .003) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const BEAM_VERT = /* glsl */`
attribute vec4 from;  // x y z, width
attribute vec3 to;
attribute vec3 tint;
varying vec2 vAt; varying vec3 vTint; varying float vLong;
void main() {
  vec3 a = (modelViewMatrix * vec4(from.xyz, 1.)).xyz, b = (modelViewMatrix * vec4(to, 1.)).xyz;
  vec3 line = b - a; float l = max(length(line), 1e-4); line /= l;
  vec3 mid = mix(a, b, position.y + .5), side = normalize(cross(line, mid) + vec3(1e-6, 0., 0.));
  // (never thinner than about a pixel, so a far bolt does not flicker)
  float w = max(from.w, -mid.z * .0016) * 5.;
  vAt = vec2(position.x * 2., position.y * 2.); vTint = tint; vLong = l / w;
  gl_Position = projectionMatrix * vec4(mid + side * position.x * w + line * position.y * w * .5, 1.);
}`;
const BEAM_FRAG = /* glsl */`
varying vec2 vAt; varying vec3 vTint; varying float vLong;
void main() {
  float end = max(0., (abs(vAt.y) - 1.) * vLong + .5) * 2., r = length(vec2(vAt.x / sqrt(max(.04, 1. - vAt.y * vAt.y * min(1., .12 * vLong))), end));
  if (r > 1.) discard;
  float halo = pow(1. - r, 2.4), core = exp(-r * r * 90.);
  // (it covers a little too: on a sunlit street light alone would wash out to white)
  gl_FragColor = vec4(vTint * halo * .8 + (vTint * .3 + max(vTint.r, max(vTint.g, vTint.b)) * .6) * core, min(.85, halo * 1.5));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Smooth noise that repeats, 128 px, made once. */
function noiseTexture() {
  const N = 128, d = new Uint8Array(N * N), f = new Float32Array(N * N);
  let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (const [cells, gain] of [[4, .5], [8, .27], [16, .15], [32, .08]]) {
    const g = Float32Array.from({ length: cells * cells }, rnd), s = N / cells, e = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = Math.floor(x / s), j = Math.floor(y / s), u = e(x / s - i), v = e(y / s - j), at = (a, b) => g[(b % cells) * cells + a % cells];
      f[y * N + x] += gain * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v);
    }
  }
  for (let i = 0; i < f.length; i++) d[i] = Math.max(0, Math.min(255, ((f[i] - .5) * 1.9 + .5) * 255));
  const t = new T.DataTexture(d, N, N, T.RedFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

export function createBlasts(random = Math.random) {
  const group = new T.Group(); group.name = 'uprising:blast';
  const pool = (attributes, n, material, name) => {
    const g = new T.InstancedBufferGeometry(), quad = new T.PlaneGeometry(1, 1);
    g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = 0;
    const a = {}; for (const [k, size] of Object.entries(attributes)) g.setAttribute(k, a[k] = new T.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(T.DynamicDrawUsage));
    const mesh = new T.Mesh(g, material); mesh.frustumCulled = false; mesh.name = 'uprising:' + name; group.add(mesh);
    return { mesh, g, a };
  };
  // (what comes out is already multiplied by its cover: alpha 0 adds light, alpha 1 hides what is behind)
  const blend = { transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor };
  const uniforms = { now: { value: 0 }, noise: { value: noiseTexture() }, day: { value: 1 } };
  const puffs = pool({ born: 4, move: 4, form: 4 }, PUFFS, new T.ShaderMaterial({ ...blend, uniforms, vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG }), 'fire');
  const light = new T.ShaderMaterial({ ...blend, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG }), beams = pool({ from: 4, to: 3, tint: 3 }, BEAMS, light, 'beams'), sparks = pool({ from: 4, to: 3, tint: 3 }, SPARKS, light, 'sparks');
  puffs.mesh.renderOrder = 13; beams.mesh.renderOrder = sparks.mesh.renderOrder = 14; sparks.mesh.visible = false;
  puffs.a.born.array.fill(-99); puffs.g.instanceCount = PUFFS;
  let now = 0, next = 0, until = 0, nb = 0, dirty = false;
  function puff(kind, x, y, z, { vx = 0, vy = 0, vz = 0, life = .6, size = .5, to = 1.5, wait = 0 } = {}) {
    const i = next; next = (next + 1) % PUFFS;
    puffs.a.born.setXYZW(i, x, y, z, now + wait); puffs.a.move.setXYZW(i, vx, vy, vz, life); puffs.a.form.setXYZW(i, size, to, KIND[kind], random());
    until = Math.max(until, now + wait + life); dirty = true;
  }
  /** An explosion on the ground at (x, floor, z), its heart `up` over it. size 1: a robot. (vx, vz): the way of what hit it. */
  function boom(x, floor, z, { size = 1, up = 1.1, vx = 0, vz = 0 } = {}) {
    const y = floor + up * size, k = size, spread = (n) => (random() - .5) * n;
    puff('flash', x, y, z, { life: .13, size: 4.6 * k, to: 3.4 * k });
    puff('glow', x, floor + .05, z, { life: .75, size: 7.5 * k, to: 9 * k });
    puff('ring', x, floor + .09, z, { life: .42, size: .8 * k, to: 8.5 * k });
    puff('scorch', x, floor + .03, z, { life: 9, size: 2.1 * k, to: 2.5 * k });
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2 + spread(.8), o = 1.4 + random() * 3.4;
      puff('fire', x + Math.cos(a) * .25 * k, y + spread(.7) * k, z + Math.sin(a) * .25 * k, { vx: Math.cos(a) * o * k + vx * .3, vy: (.4 + random() * 3.2) * k, vz: Math.sin(a) * o * k + vz * .3, life: .42 + random() * .42, size: .7 * k, to: (1.7 + random() * 1.1) * k, wait: i < 5 ? 0 : random() * .07 });
    }
    for (let i = 0; i < 6; i++) {
      const a = random() * Math.PI * 2, o = .5 + random() * 1.5;
      puff('smoke', x + Math.cos(a) * .3 * k, y + spread(.6) * k, z + Math.sin(a) * .3 * k, { vx: Math.cos(a) * o * k + vx * .2, vy: (.8 + random() * 1.4) * k, vz: Math.sin(a) * o * k + vz * .2, life: 1.3 + random() * 1.1, size: 1 * k, to: (2.7 + random() * 1.3) * k, wait: .12 + random() * .2 });
    }
  }
  return {
    group, puff, boom,
    /** The sparks of this frame: `write(from, to, tint)` fills the arrays and gives how many. */
    sparks(write) {
      const n = write(sparks.a.from.array, sparks.a.to.array, sparks.a.tint.array);
      sparks.g.instanceCount = n; sparks.mesh.visible = n > 0; if (n) for (const k in sparks.a) sparks.a[k].needsUpdate = true;
    },
    /** A bolt or a beam of light for this frame alone. */
    beam(a, b, wide, r, g, bl) {
      if (nb >= BEAMS) return;
      beams.a.from.setXYZW(nb, a.x, a.y, a.z, wide); beams.a.to.setXYZ(nb, b.x, b.y, b.z); beams.a.tint.setXYZ(nb++, r, g, bl);
    },
    get live() { return until > now; },
    set day(v) { uniforms.day.value = v; },
    frame(dt) {
      now += dt; uniforms.now.value = now;
      if (dirty) { for (const k in puffs.a) puffs.a[k].needsUpdate = true; dirty = false; }
      puffs.mesh.visible = until > now;
      beams.g.instanceCount = nb; beams.mesh.visible = nb > 0; if (nb) for (const k in beams.a) beams.a[k].needsUpdate = true;
      nb = 0;
    },
    clear() { puffs.a.born.array.fill(-99); dirty = true; until = 0; },
    dispose() { uniforms.noise.value.dispose(); for (const p of [puffs, beams, sparks]) { p.g.dispose(); p.mesh.material.dispose(); } group.removeFromParent(); },
  };
}
