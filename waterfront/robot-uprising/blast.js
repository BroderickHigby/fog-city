// Smoke, sparks, beams of light and the robots' own shots of fire (ray-effects.js has the ray gun's tracers, fire and explosion). Four draws in all: every
// puff is one square that faces the camera, and the graphics chip moves it (nothing is sent to it but new puffs).
// No light is added to the scene (a change in the set of lights makes three.js rebuild every material): the flash and
// the warm patch on the ground are drawn.
import * as T from 'three';

const PUFFS = 900, MARKS = 40 /* of them for the marks on the ground: the smoke of a big fight does not wipe them away */, BEAMS = 96, FLAMES = 128 /* (six explosions within seconds: twelve pieces of each burn, and robots) */, SPARKS = 1500;
const KIND = Object.freeze({ fire: 0, smoke: 1, flash: 2, ring: 3, glow: 4, scorch: 5, wisp: 1.2, dust: 1.4, soot: .9, blueflash: 2.3, sheen: 4.2, greensheen: 6, bluesheen: 7 }); // (wisp: thin smoke; dust: off the street, it stays low; soot: off a fire, black; the sheens: a shot's light on the road)

const PUFF_VERT = /* glsl */`
attribute vec4 born;   // x y z, time
attribute vec4 move;   // velocity, life (what lies flat: how the street leans, lean.mjs)
attribute vec4 form;   // size at the start and the end, kind, seed
uniform float now;
varying vec2 vAt; varying float vAge, vKind, vSeed, vFar, vNear;
void main() {
  float age = (now - born.w) / max(move.w, .001);
  vAge = age; vKind = form.z; vSeed = form.w; vAt = position.xy * 2.;
  if (age < 0. || age >= 1.) { gl_Position = vec4(0., 0., 2., 1.); return; }
  float t = now - born.w, slow = (1. - exp(-3.2 * t)) / 3.2;
  vec3 at = born.xyz + (form.z > 2.5 ? vec3(0.) : move.xyz * slow);
  if (form.z < 1.5) at.y += (form.z < .5 ? .9 : form.z > 1.3 ? .1 : 1.5) * t * t * .55;
  float size = mix(form.x, form.y, form.z > 2.5 && form.z < 3.5 ? 1. - pow(1. - age, 3.) : sqrt(age));
  if (form.z > 1.3 && form.z < 1.5) at.y += size * .3; // (dust rolls on the street, not in it)
  vec4 eye;
  if (form.z > 2.5) eye = modelViewMatrix * vec4(at + vec3(position.x, move.x * position.x - move.z * position.y, -position.y) * size, 1.); // (flat on the ground)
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
vec3 heat(float t) { float r = smoothstep(.0, .5, t); return vec3(2.5, 1.55, .85) * vec3(r, max(smoothstep(.18, 1.1, t), .15 * r), smoothstep(.75, 1.5, t)); } // (fire cools to a dark orange, never to a plain red)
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
    // (soot is torn, never a round spot: a finer noise eats into it from its edge)
    float torn = vKind < .95 ? (texture2D(noise, vAt * .62 + vSeed * vec2(4.7, 9.1)).r - .5) * 2.6 - .28 : 0.;
    float body = (1. - r * r) * 1.15 + (n - .5) * 1.5 + torn - vAge * .75;
    float a = smoothstep(.0, .75, body) * smoothstep(1., .7, r) * min(1., vAge * 9.) * (1. - vAge) * (vKind > 1.3 ? .42 * smoothstep(1., .2, r) : vKind > 1.1 ? .42 * (1. - r) * (1. - r) : vKind < .95 ? .42 : .8);
    c = vec4((vKind > 1.3 ? vec3(.03, .028, .025) + vec3(.21, .195, .17) * day * (.45 + .7 * n) : vKind < .95 ? vec3(.02, .019, .018) + .055 * day * (n + .1) : vec3(.055, .052, .05) + .10 * day * (n + .2)) * a + vec3(1.9, .55, .1) * a * (vKind > 1.1 || vKind < .95 ? 0. : max(0., .22 - vAge)) * n * 1.4, a);
  } else if (vKind < 2.5) {
    float g = pow(1. - r, 2.2) + .9 * exp(-r * r * 26.);
    c = vec4((vKind > 2.2 ? vec3(.62, 1.05, 2.3) : vec3(1.9, 1.25, .62)) * g * smoothstep(1.5, 9., vNear) * (1. - vAge) * (1. - vAge), 0.);
  } else if (vKind < 3.5) {
    float edge = exp(-pow((r - .9) * 26., 2.)) * (.3 + n * n * 1.6);
    c = vec4(vec3(.24, .19, .14) * edge * n * (1. - vAge) * (1. - vAge), edge * .2 * (1. - vAge));
  } else if (vKind < 4.5 || vKind > 5.5) {
    c = vec4((vKind > 6.5 ? vec3(.05, .17, .52) : vKind > 5. ? vec3(.12, .7, .14) : vec3(.7, .3, .08)) * pow(1. - r, vKind > 6.5 ? 2.8 : 1.9) * (1. - vAge) * (1. - vAge * .6) * (.75 + .5 * n) * (vKind > 4.1 ? .5 - .38 * day : 1.), 0.);
  } else {
    // A burnt patch: black in the middle, thrown out in streaks, thin and broken at its edge.
    vec2 way = vAt / max(r, .001);
    float streak = texture2D(noise, way * .31 + vSeed * vec2(3.3, 8.1)).r * .55 + texture2D(noise, way * .8 + vSeed).r * .45;
    float grit = texture2D(noise, vAt * .9 + vSeed * vec2(5.3, 2.9)).r * .6 + texture2D(noise, vAt * 2.7 + vSeed).r * .4;
    float out_ = r / (.46 + .5 * smoothstep(.25, .75, streak));
    float a = smoothstep(-.12, .3, 1. - out_ + (grit - .5) * 1.1) * (.35 + .65 * smoothstep(1., .15, out_)) * (.55 + .7 * grit);
    a = min(a * .85, .74) * smoothstep(1., .78, r) * (1. - smoothstep(.65, 1., vAge)) * min(1., vAge * 30.);
    c = vec4(vec3(.014, .012, .010) * a, a);
  }
  gl_FragColor = c * vFar;
  if (max(gl_FragColor.a, max(gl_FragColor.r, gl_FragColor.b)) < .003) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // (firelight takes the place of the street's own color where it is strong, after the first hot moment: added to a white stripe it turns green)
  if (vKind > 3.5 && vKind < 4.5) gl_FragColor.a = gl_FragColor.r * mix(.35, .95, smoothstep(.12, .42, vAge));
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
  #ifdef FINE
  float w = max(from.w * .5, -mid.z * .0006) * 5.; // (sparks: threads of light, not sticks)
  #else
  float w = max(from.w, -mid.z * .0016) * 5.;
  #endif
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
  #ifdef FINE
  halo *= halo;
  #endif
  gl_FragColor = vec4(vTint * halo * .8 + (vTint * .3 + max(vTint.r, max(vTint.g, vTint.b)) * .6) * core, min(.85, halo * 1.5));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// A shot of fire that flies: a card from its tail to its head, turned to the camera round its own line. Its fire streams back
// from the head: white inside, orange, then dark red edges that tear off. green: the robots' own.
const FLAME_VERT = /* glsl */`
attribute vec4 from;  // the tail: x y z, half its width
attribute vec3 to;    // the head
attribute vec3 look;  // its own number 0..1, how hot, green
varying vec2 vAt; varying vec3 vLook; varying float vLong, vNear;
void main() {
  vec3 a = (modelViewMatrix * vec4(from.xyz, 1.)).xyz, b = (modelViewMatrix * vec4(to, 1.)).xyz;
  vec3 line = b - a; float l = max(length(line), 1e-4); line /= l;
  float w = max(from.w, -b.z * .006);
  // (seen from behind it is as long as it is wide: a ball of fire, not a dot)
  vec3 flat_ = vec3(line.xy + vec2(0., 1e-4), 0.); flat_ = normalize(flat_) * w * 1.3 * line.z * line.z;
  a -= flat_ + line * w * .3; b += flat_ + line * w * .3;
  vec3 mid = mix(a, b, position.y + .5), side = normalize(cross(b - a, mid) + vec3(1e-6, 0., 0.));
  vAt = vec2(position.x * 2., .5 - position.y); vLook = look; vLong = length(b - a) / w; vNear = -mid.z;
  gl_Position = projectionMatrix * vec4(mid + side * position.x * 2. * w, 1.);
}`;
const FLAME_FRAG = /* glsl */`
uniform sampler2D noise;
uniform float now;
varying vec2 vAt; varying vec3 vLook; varying float vLong, vNear;
vec3 heat(float t) { return vec3(2.9, 1.7, .95) * vec3(smoothstep(.0, .42, t), smoothstep(.2, .95, t), smoothstep(.62, 1.25, t)); }
void main() {
  float s = vAt.y, u = vAt.x, k = vLook.x * 17.;
  // (the noise runs from the head to the tail; the torn part is finer and faster)
  vec2 at = vec2(u * .16 + k, s * vLong * .075 + k * 1.7 - now * 1.9);
  float n = texture2D(noise, at).r, f = texture2D(noise, at * vec2(2.7, 2.3) - vec2(0., now * 1.5)).r;
  u += (n - .5) * (.35 + 1.5 * s);
  float wide = sqrt(clamp(s / .16, 0., 1.)) * mix(.66, .34, smoothstep(.12, 1., s)), d = 1. - abs(u) / max(wide, .02);
  float body = d * 1.25 + ((n - .5) * 1.7 + (f - .5) * 1.5) * smoothstep(.0, .5, s) - smoothstep(.45, 1., s) * .95 + .12;
  float a = smoothstep(.0, .42, body) * smoothstep(1., .82, abs(vAt.x)) * smoothstep(1., .9, s);
  if (a < .02) discard;
  float core = exp(-u * u * 34.) * (1. - smoothstep(.1, .62, s)) * smoothstep(.0, .05, s);
  float t = body * .44 + (f - .5) * .5 + core * 1.45 * vLook.y - s * .1;
  vec3 h = heat(t); h = mix(h, vec3(h.g * .5, h.r * .66, h.b * .95 + h.g * .12), vLook.z);
  vec3 soot = mix(vec3(.10, .02, .008), vec3(.01, .07, .02), vLook.z);
  gl_FragColor = vec4(mix(soot, h, smoothstep(.0, .22, t)) * a, a * mix(.94, .55, smoothstep(.5, 1.2, t))) * smoothstep(.12, .7, vNear);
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
  const light = new T.ShaderMaterial({ ...blend, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG }), beams = pool({ from: 4, to: 3, tint: 3 }, BEAMS, light, 'beams'), sparks = pool({ from: 4, to: 3, tint: 3 }, SPARKS, new T.ShaderMaterial({ ...blend, defines: { FINE: 1 }, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG }), 'sparks');
  const flames = pool({ from: 4, to: 3, look: 3 }, FLAMES, new T.ShaderMaterial({ ...blend, uniforms, vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG }), 'flames');
  puffs.mesh.renderOrder = 13; beams.mesh.renderOrder = sparks.mesh.renderOrder = flames.mesh.renderOrder = 14; sparks.mesh.visible = false;
  puffs.a.born.array.fill(-99); puffs.g.instanceCount = PUFFS;
  let now = 0, next = 0, mark = 0, until = 0, nb = 0, nf = 0, dirty = false;
  function puff(kind, x, y, z, { vx = 0, vy = 0, vz = 0, life = .6, size = .5, to = 1.5, wait = 0 } = {}) {
    let i = next;
    if (KIND[kind] === KIND.scorch) { i = PUFFS - MARKS + mark; mark = (mark + 1) % MARKS; } else next = (next + 1) % (PUFFS - MARKS);
    puffs.a.born.setXYZW(i, x, y, z, now + wait); puffs.a.move.setXYZW(i, vx, vy, vz, life); puffs.a.form.setXYZW(i, size, to, KIND[kind], random());
    until = Math.max(until, now + wait + life); dirty = true;
  }
  return {
    group, puff,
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
    /** A flying flame for this frame alone, from its tail to its head. `own`: a number 0..1 that it keeps, so that it is no other's twin. */
    flame(tail, head, wide, own, { hot = 1, green = false } = {}) {
      if (nf >= FLAMES) return;
      flames.a.from.setXYZW(nf, tail.x, tail.y, tail.z, wide); flames.a.to.setXYZ(nf, head.x, head.y, head.z); flames.a.look.setXYZ(nf++, own, hot, green ? 1 : 0);
    },
    get live() { return until > now; },
    set day(v) { uniforms.day.value = v; },
    frame(dt) {
      now += dt; uniforms.now.value = now;
      if (dirty) { for (const k in puffs.a) puffs.a[k].needsUpdate = true; dirty = false; }
      puffs.mesh.visible = until > now;
      beams.g.instanceCount = nb; beams.mesh.visible = nb > 0; if (nb) for (const k in beams.a) beams.a[k].needsUpdate = true;
      flames.g.instanceCount = nf; flames.mesh.visible = nf > 0; if (nf) for (const k in flames.a) flames.a[k].needsUpdate = true;
      nb = nf = 0;
    },
    clear() { puffs.a.born.array.fill(-99); dirty = true; until = 0; },
    dispose() { uniforms.noise.value.dispose(); for (const p of [puffs, beams, sparks, flames]) { p.g.dispose(); p.mesh.material.dispose(); } group.removeFromParent(); },
  };
}
