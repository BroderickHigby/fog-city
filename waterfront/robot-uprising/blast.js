// Fire, smoke, shock rings and beams of light, for a robot that blows up. Three draws in all, whatever happens: every
// puff is one square that faces the camera, and the graphics chip moves it (nothing is sent to it but new puffs).
// No light is added to the scene (a change in the set of lights makes three.js rebuild every material): the flash and
// the warm patch on the ground are drawn. Anything else that explodes can use boom(): it knows nothing of robots.
import * as T from 'three';

const PUFFS = 640, BEAMS = 96, FLAMES = 64, PYRES = 40, SPARKS = 720;
const KIND = Object.freeze({ fire: 0, smoke: 1, flash: 2, ring: 3, glow: 4, scorch: 5, wisp: 1.2, soot: .9, blueflash: 2.3, sheen: 4.2, greensheen: 6, bluesheen: 7 }); // (wisp: thin smoke; soot: off a fire, black; the sheens: a shot's light on the road)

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
    float a = smoothstep(.0, .75, body) * smoothstep(1., .7, r) * min(1., vAge * 9.) * (1. - vAge) * (vKind > 1.1 ? .42 * (1. - r) * (1. - r) : .8);
    c = vec4((vec3(.055, .052, .05) + .10 * day * (n + .2)) * a + vec3(1.9, .55, .1) * a * (vKind > 1.1 || vKind < .95 ? 0. : max(0., .22 - vAge)) * n * 1.4, a);
  } else if (vKind < 2.5) {
    float g = pow(1. - r, 2.2) + .9 * exp(-r * r * 26.);
    c = vec4((vKind > 2.2 ? vec3(.62, 1.05, 2.3) : vec3(1.9, 1.25, .62)) * g * smoothstep(1.5, 9., vNear) * (1. - vAge) * (1. - vAge), 0.);
  } else if (vKind < 3.5) {
    float edge = exp(-pow((r - .9) * 26., 2.)) * (.3 + n * n * 1.6);
    c = vec4(vec3(.8, .62, .45) * edge * (1. - vAge) * (1. - vAge), edge * .22 * (1. - vAge));
  } else if (vKind < 4.5 || vKind > 5.5) {
    c = vec4((vKind > 6.5 ? vec3(.05, .17, .52) : vKind > 5. ? vec3(.12, .7, .14) : vec3(.7, .3, .08)) * pow(1. - r, vKind > 6.5 ? 2.8 : 1.9) * (1. - vAge) * (1. - vAge * .6) * (.75 + .5 * n) * (vKind > 4.1 ? .5 - .38 * day : 1.), 0.);
  } else {
    float a = smoothstep(.0, .55, (1. - r) + (n - .5) * .9) * smoothstep(1., .75, r) * .62 * (1. - smoothstep(.65, 1., vAge)) * min(1., vAge * 40.);
    c = vec4(vec3(.012, .010, .009) * a, a);
  }
  gl_FragColor = c * vFar;
  if (max(gl_FragColor.a, max(gl_FragColor.r, gl_FragColor.b)) < .003) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const BEAM_VERT = /* glsl */`
attribute vec4 from;  // x y z, width (under 0: a tracer, thick in front and thin behind)
attribute vec3 to;
attribute vec3 tint;
varying vec2 vAt; varying vec3 vTint; varying float vLong, vTracer;
void main() {
  vec3 a = (modelViewMatrix * vec4(from.xyz, 1.)).xyz, b = (modelViewMatrix * vec4(to, 1.)).xyz;
  vec3 line = b - a; float l = max(length(line), 1e-4); line /= l;
  vec3 mid = mix(a, b, position.y + .5), side = normalize(cross(line, mid) + vec3(1e-6, 0., 0.));
  // (never thinner than about a pixel, so a far bolt does not flicker)
  #ifdef FINE
  float w = max(from.w * .5, -mid.z * .0006) * 5.; // (sparks: threads of light, not sticks)
  #else
  float w = max(abs(from.w), -mid.z * .0016) * 5.;
  #endif
  vTracer = step(from.w, 0.);
  vAt = vec2(position.x * 2., position.y * 2.); vTint = tint; vLong = l / w;
  gl_Position = projectionMatrix * vec4(mid + side * position.x * w + line * position.y * w * .5, 1.);
}`;
const BEAM_FRAG = /* glsl */`
varying vec2 vAt; varying vec3 vTint; varying float vLong, vTracer;
void main() {
  if (vTracer > .5) {
    // (s: 0 behind, 1 in front. White hot in front, thinner and bluer toward the tail, and a soft glow round it)
    float s = clamp(vAt.y * .5 * (1. + .5 / vLong) + .5, 0., 1.), n = max(0., s - .88) / .12, thin = mix(.08, 1., pow(s, .8)) * sqrt(max(.0001, 1. - n * n)), nose = smoothstep(1., .985, s), x = abs(vAt.x);
    float core = smoothstep(.30 * thin, .14 * thin, x) * nose * smoothstep(.1, .55, s), edge = exp(-pow(x / (.42 * thin), 2.)) * nose * smoothstep(0., .25, s), glow = pow(max(0., 1. - x), 2.6) * smoothstep(0., .8, s) * smoothstep(1., .82, s);
    float bright = max(vTint.r, max(vTint.g, vTint.b));
    gl_FragColor = vec4(vTint * (edge * .85 + glow * .22) + bright * .9 * core, min(.9, edge + glow * .25));
    if (gl_FragColor.a < .01) discard;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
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

// A body on fire, head to foot: one card a layer that turns to the camera about the upright. Where the fire is comes out of a
// picture made once (pyreTexture: a standing body, and how far up its flames reach over it); noise that rises tears it into tongues.
// Two layers a body: one behind it (so that the body stands dark before its own fire), and before it only a few thin licks.
const PYRE_WIDE = 1.5, PYRE_LOW = -.1, PYRE_HIGH = 3.3;
const PYRE_VERT = /* glsl */`
attribute vec4 spot;  // x y z of its feet, how much of it burns 0..1
attribute vec4 look;  // its own number 0..1, 1 for the layer in front, and how far (m) the fire leans at the top (x z)
varying vec2 vAt; varying vec3 vLook; varying float vNear;
void main() {
  vAt = vec2(position.x * 2. * ${PYRE_WIDE.toFixed(2)}, mix(${PYRE_LOW.toFixed(2)}, ${PYRE_HIGH.toFixed(2)}, position.y + .5)); vLook = vec3(look.xy, spot.w);
  vec3 to = cameraPosition - spot.xyz; to.y = 0.; to = normalize(to + vec3(1e-5, 0., 0.));
  float up = max(0., vAt.y) / 2.; up *= up;
  vec3 at = spot.xyz + vec3(to.z, 0., -to.x) * vAt.x + vec3(look.z * up, vAt.y, look.w * up) + to * mix(-.24, .34, look.y);
  vec4 eye = viewMatrix * vec4(at, 1.); vNear = -eye.z;
  gl_Position = projectionMatrix * eye;
}`;
const PYRE_FRAG = /* glsl */`
uniform sampler2D noise, body;
uniform float now, day;
varying vec2 vAt; varying vec3 vLook; varying float vNear;
void main() {
  vec2 p = vAt, k = vec2(vLook.x * 7.3, vLook.x * 3.1);
  float a1 = texture2D(noise, p * vec2(.31, .17) + k - vec2(0., now * .42)).r - .5;
  float a2 = texture2D(noise, p * vec2(.83, .40) + k.yx - vec2(now * .05, now * 1.02)).r - .5;
  float a3 = texture2D(noise, p * vec2(1.9, .95) - k - vec2(0., now * 2.1)).r - .5;
  float up = clamp(p.y / 2.2, 0., 1.4);
  p.x += a1 * (.16 + .62 * up) + a2 * (.10 + .16 * up); p.y += a2 * .22 * min(1., max(0., vAt.y) * 3.);
  float reach = texture2D(body, vec2(p.x / ${(PYRE_WIDE * 2).toFixed(2)} + .5, (p.y - ${PYRE_LOW.toFixed(2)}) / ${(PYRE_HIGH - PYRE_LOW).toFixed(2)})).r;
  float d = reach * 1.55 + a2 * 1.25 + a3 * .95 + a1 * .5 - .52 - (1. - vLook.z) * .75 - vLook.y * 1.12;
  float a = smoothstep(0., .34, d) * smoothstep(.02, .10, reach) * smoothstep(.0, .2, vAt.y + a3 * .16);
  if (a < .01) discard;
  // (deep orange at the torn edges, yellow within; white only where it is thickest)
  vec3 c = mix(vec3(.30, .022, .002), vec3(.72, .135, .008), smoothstep(.0, .5, d)); c = mix(c, vec3(.92, .29, .025), smoothstep(.45, 1.2, d)); c = mix(c, vec3(1.02, .50, .10), smoothstep(1.3, 2.1, d));
  gl_FragColor = vec4(c * a, a * mix(.42, .74, day) * (1. - .45 * vLook.y)) * (1. - .35 * vLook.y) * smoothstep(.5, 1.5, vNear);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function pyreTexture() {
  const W = 64, H = 96, d = new Uint8Array(W * H), bones = [[0, 1.0, 0, 1.42, .15], [0, 1.62, 0, 1.70, .11], [-.17, 1.42, .17, 1.42, .08], [-.2, 1.4, -.34, 1.05, .06], [-.34, 1.05, -.36, .72, .05], [.2, 1.4, .34, 1.05, .06], [.34, 1.05, .36, .72, .05], [-.09, .95, -.15, .5, .08], [-.15, .5, -.17, .05, .06], [.09, .95, .15, .5, .08], [.15, .5, .17, .05, .06]];
  const away = (x, y) => { let best = 9; for (const [ax, ay, bx, by, r] of bones) { const vx = bx - ax, vy = by - ay, k = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1))); best = Math.min(best, Math.hypot(x - ax - vx * k, y - ay - vy * k) - r); } return best; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = ((i + .5) / W - .5) * 2 * PYRE_WIDE, y = PYRE_LOW + (j + .5) / H * (PYRE_HIGH - PYRE_LOW); let most = 0;
    // (what burns at h below sends its flame up here: less of it the higher, and drawn in to a point)
    for (let h = 0; h <= 1.5; h += .05) { const near = 1 - Math.max(0, away(x * (1 + h * .35), y - h)) / (.17 - .05 * h); if (near > 0) most = Math.max(most, Math.min(1, near) * (1 - h / 1.5)); }
    d[j * W + i] = most * 255;
  }
  const t = new T.DataTexture(d, W, H, T.RedFormat); t.minFilter = t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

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
  const uniforms = { now: { value: 0 }, noise: { value: noiseTexture() }, day: { value: 1 }, body: { value: pyreTexture() } };
  const puffs = pool({ born: 4, move: 4, form: 4 }, PUFFS, new T.ShaderMaterial({ ...blend, uniforms, vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG }), 'fire');
  const light = new T.ShaderMaterial({ ...blend, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG }), beams = pool({ from: 4, to: 3, tint: 3 }, BEAMS, light, 'beams'), sparks = pool({ from: 4, to: 3, tint: 3 }, SPARKS, new T.ShaderMaterial({ ...blend, defines: { FINE: 1 }, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG }), 'sparks');
  const flames = pool({ from: 4, to: 3, look: 3 }, FLAMES, new T.ShaderMaterial({ ...blend, uniforms, vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG }), 'flames');
  const pyres = pool({ spot: 4, look: 4 }, PYRES, new T.ShaderMaterial({ ...blend, uniforms, vertexShader: PYRE_VERT, fragmentShader: PYRE_FRAG }), 'pyres'); pyres.mesh.renderOrder = 13.5;
  puffs.mesh.renderOrder = 13; beams.mesh.renderOrder = sparks.mesh.renderOrder = flames.mesh.renderOrder = 14; sparks.mesh.visible = false;
  puffs.a.born.array.fill(-99); puffs.g.instanceCount = PUFFS;
  let now = 0, next = 0, until = 0, nb = 0, nf = 0, np = 0, dirty = false;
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
    /** A body on fire for this frame alone: its feet at (x, y, z), `k` 0..1 how much of it burns, (leanX, leanZ) m that the top of the fire trails. */
    pyre(x, y, z, k, own, leanX = 0, leanZ = 0) {
      for (let front = 0; front < 2 && np < PYRES; front++) { pyres.a.spot.setXYZW(np, x, y, z, k); pyres.a.look.setXYZW(np++, front ? (own + .37) % 1 : own, front, leanX, leanZ); }
    },
    /** A tracer round for this frame alone, from its tail to its head. */
    tracer(tail, head, wide, light) { if (nb < BEAMS) { beams.a.from.setXYZW(nb, tail.x, tail.y, tail.z, -wide); beams.a.to.setXYZ(nb, head.x, head.y, head.z); beams.a.tint.setXYZ(nb++, light[0], light[1], light[2]); } },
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
      pyres.g.instanceCount = np; pyres.mesh.visible = np > 0; if (np) for (const k in pyres.a) pyres.a[k].needsUpdate = true;
      nb = nf = np = 0;
    },
    clear() { puffs.a.born.array.fill(-99); dirty = true; until = 0; },
    dispose() { uniforms.noise.value.dispose(); uniforms.body.value.dispose(); for (const p of [puffs, beams, sparks, flames, pyres]) { p.g.dispose(); p.mesh.material.dispose(); } group.removeFromParent(); },
  };
}
