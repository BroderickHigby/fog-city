// The big explosion of a beaten robot. Its fire and smoke are a real simulation of burning gas, made ahead of time
// (make-explosions.py) and kept as sheets of 48 pictures, one sheet for each kind: this file only shows the right picture of
// the sheet, facing the camera, and mixes it with the next. Its light is one spot light that takes a place that
// air-perf/light-balance.js already counts, so no shader is ever built for it.
//
// A sheet holds, times the cover: red the heat, green the light of the sky on the smoke, blue the cover.
import * as T from 'three';
import { lightBalanceAllowed, registerSpot } from '../air-perf/light-balance.js';
import { waitForSurfaceMaps } from '../air-perf/texture-gate.js';
import { skyOnSmoke } from './sky-light.mjs';

/** The kinds: a ball that rolls up, a tower, and a burst that shoots out to the sides. */
export const KINDS = Object.freeze(['ball', 'tower', 'burst']);
const SHEETS = { ball: new URL('./boom-ball.webp', import.meta.url), tower: new URL('./boom-tower.webp', import.meta.url), burst: new URL('./boom-burst.webp', import.meta.url) };
/** As in make-explosions.py: the box of the simulation (m), its length (s), its pictures and how they crowd at the start. */
export const SHEET = Object.freeze({ wide: 7, tall: 8.75, time: 2.7, frames: 48, across: 8, down: 6, crowd: 1.75 });
/** The burst's box is wider (its `wide` in make-explosions.py, over SHEET.wide): it shoots out to the sides, and at a side of the box the fire would end in a straight line. */
export const ROOM = Object.freeze({ ball: 1, tower: 1, burst: 9.6 / SHEET.wide });
/** How long the last smoke hangs and thins out after the sheet's end (s). */
const LINGER = 1.9;
const MOST = 6;
/** Its light hangs in the middle of the fire (`up` m high for a size of 1) and goes up with it (`rise` m a second for `rises` s): from there it shines on the walls beside it, not on
 * the street alone. How strong: at `night`, and `more` by day, for a size of 1. It fades with the fire; under `least` it gives its place back to the headlights. */
export const FIRE = Object.freeze({ up: 4.4, rise: 5, rises: .7, power: 130, fades: 2.4, least: .04 });

/** Which explosion comes next: never the kind before, each of its own size, and about one in eight is huge. */
export function createPicker(random = Math.random) {
  let last = -1, since = 0;
  return () => {
    const kind = last < 0 ? Math.floor(random() * KINDS.length) : (last + 1 + Math.floor(random() * (KINDS.length - 1))) % KINDS.length;
    last = kind;
    const huge = ++since >= 4 && random() < .22 || since >= 13; if (huge) since = 0;
    return { kind, huge, size: huge ? 2.3 : 1.42 + random() * .3, mirror: random() < .5 };
  };
}
/** The picture shown `t` s after the start: its number and how far it has gone over into the next one. */
export function pictureAt(t) {
  const at = Math.min(1, Math.max(0, (t - .017) / SHEET.time)) ** (1 / SHEET.crowd) * (SHEET.frames - 1), i = Math.min(SHEET.frames - 2, Math.floor(at));
  return { i, mix: Math.min(1, at - i) };
}

const VERT = /* glsl */`
attribute vec4 place;  // the foot: x y z, its size
attribute vec4 play;   // picture, mix into the next, mirrored, how far it has thinned out
varying vec2 vAt; varying vec4 vPlay; varying float vNear;
void main() {
  // (it stands upright: turned to the camera round its own foot, and a little toward it, in front of what it swallowed)
  vec3 way = cameraPosition - place.xyz; way.y = 0.; way = normalize(way + vec3(1e-5, 0., 0.));
  vec3 side = vec3(way.z, 0., -way.x), at = place.xyz + side * position.x * ${SHEET.wide.toFixed(2)} * place.w + vec3(0., (position.y + .5) * ${SHEET.tall.toFixed(2)} * place.w + play.w * 1.6, 0.);
  at += way * min(1.1 * place.w, .35 * distance(cameraPosition, place.xyz));
  vAt = vec2(mix(position.x, -position.x, play.z) + .5, position.y + .5); vPlay = play;
  vec4 eye = viewMatrix * vec4(at, 1.); vNear = -eye.z;
  gl_Position = projectionMatrix * eye;
}`;
const FRAG = /* glsl */`
uniform sampler2D sheet;
uniform float day;
varying vec2 vAt; varying vec4 vPlay; varying float vNear;
const vec2 GRID = vec2(${SHEET.across.toFixed(1)}, ${SHEET.down.toFixed(1)});
vec3 cell(float n, vec2 at) {
  float i = floor(n + .5); // (a number that comes over the quad is not quite whole: without this, lines of the next row)
  vec2 c = vec2(mod(i, GRID.x), GRID.y - 1. - floor(i / GRID.x));
  return texture2D(sheet, (c + clamp(at, .008, .992)) / GRID).rgb;
}
void main() {
  // (the fire goes on moving between two pictures: each is swollen a little toward the next)
  vec2 mid = vec2(.5, .22), off = vAt - mid;
  float grow = .035 * (1. - vPlay.x / 47.);
  vec3 s = mix(cell(vPlay.x, mid + off * (1. - grow * vPlay.y)), cell(vPlay.x + 1., mid + off * (1. + grow * (1. - vPlay.y))), vPlay.y);
  float a = s.b;
  if (a < .004) discard;
  float heat = max(0., clamp(s.r / max(a, .05), 0., 1.) * 1.6 - .05 - .16 * smoothstep(34., 44., vPlay.x)), sky = clamp(s.g / a, 0., 1.);
  float t = heat * .92;
  // (yellow in its middle, orange all round: never a white sheet)
  vec3 fire = vec3(3.3, 1.72, .8) * vec3(smoothstep(.10, .66, t), smoothstep(.18, 1.16, t) , smoothstep(.8, 1.6, t));
  fire *= mix(.55, 1., smoothstep(.2, .7, t));
  // (black smoke: the fire inside lights it from below while there is some)
  vec3 smoke = vec3(.012, .011, .011) + vec3(.155, .148, .142) * pow(sky, 1.4) * (.05 + .95 * day) + vec3(.16, .045, .01) * smoothstep(.02, .22, heat);
  float thin = 1. - smoothstep(.0, 1., vPlay.w);
  // (late smoke that has spread to the side of its box ends in its own billows, not in a straight line)
  thin *= smoothstep(.02, .15, min(vAt.x, 1. - vAt.x) + .14 * (sky - .35));
  // (smoke that hangs right before the eye thins out: he sees through it to what comes; its fire stays)
  a = min(1., a * 1.12) * thin * mix(smoothstep(2.5, 9., vNear) * .92 + .08, smoothstep(.5, 3., vNear), smoothstep(.12, .5, t));
  gl_FragColor = vec4((fire + smoke) * a, a * mix(1., .86, smoothstep(.5, 1.1, t)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createExplosions(group, scene, random = Math.random) {
  const quad = new T.PlaneGeometry(1, 1), day = { value: 1 }, live = [], pick = createPicker(random), sheets = [];
  const layers = KINDS.map((id, k) => {
    const g = new T.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = 0;
    const place = new T.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(T.DynamicDrawUsage), play = new T.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(T.DynamicDrawUsage);
    g.setAttribute('place', place); g.setAttribute('play', play);
    const mesh = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: { sheet: { value: null }, day }, vertexShader: VERT, fragmentShader: FRAG }));
    mesh.name = 'uprising:boom-' + id; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 12; group.add(mesh);
    return { mesh, g, place, play, k, n: 0 };
  });
  // One light for all of them: in the brightest one's fire, warm, and gone with it.
  let lamp = null;
  if (typeof location === 'undefined' || lightBalanceAllowed(new URLSearchParams(location.search))) {
    lamp = registerSpot(new T.SpotLight(0xff8a3c, 0, 46, 1.5, .2, 1.1)); lamp.name = 'uprising:boom-light'; lamp.visible = false; scene.add(lamp, lamp.target);
  }
  let told = null, asked = false, there = false, left = KINDS.length, primed = 0; const PRIME = 30;
  /** The sheets come once the drive runs quietly, never with the first load. Like every picture of the page they then wait for their turn to go to the graphics chip
   *  (air-perf/texture-gate.js), and a picture that waits draws nothing: `there` once all of them are on it. */
  function fetchSheets(renderer) {
    if (asked) return; asked = true;
    KINDS.forEach((id, k) => new T.TextureLoader().load(SHEETS[id].href, (t) => {
      t.colorSpace = T.NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = T.LinearFilter; layers[k].mesh.material.uniforms.sheet.value = sheets[k] = t;
      renderer?.initTexture?.(t);
      if (!--left) Promise.resolve(waitForSurfaceMaps(sheets)).then((all) => { there = all; });
    }));
  }
  return {
    fetch: fetchSheets,
    /** How much the sky lights the smoke, 0..1, instead of what sky-light.mjs says (tests). */
    set day(v) { told = v; },
    /** An explosion with its foot at (x, y, z): returns what it is ({ kind, huge, size }). One that starts before the sheets are there has the older fire (effects.js), to its end. */
    start(x, y, z) {
      const e = { ...pick(), x, y: y - .12, z, t: 0, older: !there };
      if (live.length >= MOST) live.shift();
      live.push(e); return e;
    },
    active: () => live.length > 0 || (primed < PRIME && there),
    get ready() { return there; },
    live,
    /** eye: where the camera is: what is farther away is drawn first, and of two at one place the older one. */
    frame(dt, eye = null) {
      for (const l of layers) l.n = 0;
      day.value = told ?? skyOnSmoke(); let glow = 0, best = null;
      for (let i = live.length - 1; i >= 0; i--) { const e = live[i]; e.t += dt; if (e.t > SHEET.time * Math.sqrt(e.size) + LINGER) live.splice(i, 1); }
      for (const e of live) e.far = eye ? Math.hypot(e.x - eye.x, e.y - eye.y, e.z - eye.z) : 0;
      const order = live.slice().sort((a, b) => (Math.abs(a.far - b.far) > 1.5 ? b.far - a.far : b.t - a.t));
      for (const [i, e] of order.entries()) layers[e.kind].mesh.renderOrder = 12 + i * .01;
      for (const e of order) {
        const long = SHEET.time * Math.sqrt(e.size), { i, mix } = pictureAt(e.t / Math.sqrt(e.size)), l = layers[e.kind]; // (a larger one is slower)
        if (!e.older) { l.place.setXYZW(l.n, e.x, e.y, e.z, e.size * ROOM[KINDS[e.kind]]); l.play.setXYZW(l.n++, i, mix, e.mirror ? 1 : 0, Math.max(0, (e.t - long) / LINGER)); }
        const g = e.t < .05 ? 1 : Math.exp(-(e.t - .05) * FIRE.fades) * (.86 + .14 * Math.sin(e.t * 47 + e.x)) * Math.sqrt(e.size); if (g > glow) { glow = g; best = e; }
      }
      // (drawn once, too small to see, as soon as the sheets are there: the first explosion then waits for no shader and no picture)
      if (!live.length && primed < PRIME && there) { primed++; for (const l of layers) { l.place.setXYZW(0, eye?.x ?? 0, (eye?.y ?? 0) - 1, eye?.z ?? 0, 1e-5); l.play.setXYZW(0, 0, 0, 0, 1); l.n = 1; } }
      for (const l of layers) {
        const shown = l.n > 0 && Boolean(l.mesh.material.uniforms.sheet.value);
        l.g.instanceCount = l.n; l.mesh.visible = shown; if (shown) l.place.needsUpdate = l.play.needsUpdate = true;
      }
      if (lamp) {
        lamp.visible = glow > FIRE.least;
        if (best) { lamp.position.set(best.x, best.y + FIRE.up * best.size + FIRE.rise * Math.min(best.t, FIRE.rises), best.z); lamp.target.position.set(best.x, best.y, best.z); lamp.target.updateMatrixWorld(); lamp.intensity = FIRE.power * glow * best.size; }
      }
    },
    clear() { live.length = 0; if (lamp) lamp.visible = false; },
    dispose() { quad.dispose(); for (const l of layers) { l.g.dispose(); l.mesh.material.dispose(); } for (const t of sheets) t?.dispose(); lamp?.target?.removeFromParent(); lamp?.removeFromParent(); lamp?.dispose(); },
  };
}
