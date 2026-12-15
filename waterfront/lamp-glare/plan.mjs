// Roadside lamp glare and turn-on (lamp-glare), pure (no three.js), so the specs can read it.
//
// The route's cobra heads, Marina lanterns and the Ferry Building's twin pendants each get a glare sprite at the lens,
// all in ONE THREE.Points draw (lamp-glare/index.js). It is the far street-light heads' soft core and halo, with their
// fog (night-lights/plan.mjs lampGlow, GLOW_GLSL: the same code):
//  - core: the lens and its glare, a size in metres, at least GLARE_PX.min and at most GLARE_PX.max pixels;
//  - halo: a fixed angle on screen (HEAD_HALO), the eye's glare plus the light the air scatters once;
//  - fog: the core is Beer-Lambert dimmed on the way (never below 0.15), the halo grows with the scattered light.
// Distance: a core drawn larger than it is (the GLARE_PX.min floor) keeps its light, not its brightness
// (glareEnergy: (true size / drawn size)^2), so a lamp dims smoothly into the distance instead of staying a bright dot.
// The sprite is drawn a little toward the camera (glarePull), clear of its own lamp head: it used to sit inside the
// head, and from a few hundred metres the depth test between them flickered (the glare popped on and off).
//
// Turn-on: lampLight(night) gives every roadside lamp part its level from the shared night uniform (fcNight,
// src/render/materials.ts), which the city eases toward each weather's value (city/surface.js WEATHER_LOOKS). Those
// values follow the sun: clear (sun 36 deg) 0.04 and morning (17 deg) 0.08, lamps off; marine fog (9 deg, under a
// thick overcast) 0.6, a share, as photocells trip in the gloom; wet dusk (2.4 deg) 0.86, on; blue hour (-4.2 deg)
// 0.99 and night 1, on. So the lamps come on with the sky's darkness through dusk, eased (smoothstep between those
// knots), instead of switching when the weather is picked. At each weather's own value the levels are the ones the
// lamps had before.
import { GLOW_GLSL, HEAD_HALO } from '../night-lights/plan.mjs';

/** fcNight knots: lamps are off at `day` and below, reach their fog share at `fog` and are full from `dusk` up. */
export const TURN_ON = Object.freeze({ day: 0.08, fog: 0.6, dusk: 0.86 });

/**
 * Each roadside lamp part's [fog, dusk] level (the old per-weather values: 0 by day, fog, then dusk, blue hour and
 * night). glare: the glare sprites (1 at dusk); lens: the cobra and lantern lens emissive (street-lamp-models.js);
 * emitMast, emitLantern: the additive lens emitters; wash: the pool under each lamp (roadside.js); ferryGlass: the
 * pendants' glass emissive (embarcadero/ferry-lamps.js).
 */
export const LAMP_LIGHT = Object.freeze({
  glare: Object.freeze([0.625, 1]),
  lens: Object.freeze([0.55, 1]),
  emitMast: Object.freeze([0.55, 0.94]),
  emitLantern: Object.freeze([0.42, 0.86]),
  wash: Object.freeze([0.23, 0.4]),
  ferryGlass: Object.freeze([0.48, 2.4]),
});

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A part's level at `night` (fcNight 0..1) from its [fog, dusk] levels: eased between the TURN_ON knots. */
export function turnOn(night, [fog, dusk]) {
  const n = Number.isFinite(night) ? night : 0;
  return fog * smooth(TURN_ON.day, TURN_ON.fog, n) + (dusk - fog) * smooth(TURN_ON.fog, TURN_ON.dusk, n);
}

/** Every LAMP_LIGHT part's level at `night`. */
export function lampLight(night) {
  const out = {};
  for (const [part, levels] of Object.entries(LAMP_LIGHT)) out[part] = turnOn(night, levels);
  return out;
}

/** The night value for a lamps id (art/presets.js WEATHER_CHOICES[...].lamps): clear, fog, dusk; any other id is on. */
export function lampsNight(id) {
  return id === 'clear' ? 0 : id === 'fog' ? TURN_ON.fog : TURN_ON.dusk;
}

/**
 * The glare of each kind of roadside lamp: `color` (display hex, the old sprites' and the pendants' glass), `core`
 * (the core's diameter in metres: the old sprites' hot centre, 2.6 m and 2.0 m sprites whose texture fell to 1/e at a
 * sixth of their width), `strength` (the core's centre at dusk is about the old 0.8), `index` (its slot in the shader).
 */
export const GLARE_KINDS = Object.freeze({
  mast: Object.freeze({ index: 0, color: '#fff0d8', core: 1.3, strength: 0.62 }),
  lantern: Object.freeze({ index: 1, color: '#ffd9a6', core: 1.0, strength: 0.62 }),
  ferry: Object.freeze({ index: 2, color: '#ffcf90', core: 0.9, strength: 0.5 }),
});

/** The core's drawn size in pixels: at least `min` (as the far heads), at most `max` (as the old sprites). */
export const GLARE_PX = Object.freeze({ min: 2.2, max: 150 });

/** A core `rawPx` pixels wide drawn at least GLARE_PX.min wide keeps its light: the share of its brightness it keeps. */
export function glareEnergy(rawPx) {
  const k = rawPx / GLARE_PX.min;
  return Number.isFinite(k) ? Math.min(1, k * k) : 1;
}

/**
 * How far toward the camera the sprite is drawn (metres along the view ray, at view depth `d`): clear of its own lamp
 * head (a cobra head is about 0.8 m long, a pendant's cap 0.5 m wide) and twice the depth buffer's step there
 * (near plane 0.15 m: d^2 / (0.15 * 2^24) for a 24-bit or 32-bit float buffer, about 4e-7 d^2), never past half way.
 */
export const GLARE_PULL = Object.freeze({ m: 0.6, k: 8e-7 });
export function glarePull(d) {
  return Math.min(GLARE_PULL.m + GLARE_PULL.k * d * d, 0.5 * d);
}

/** The sprite of a `kind` lamp at view depth `d` (the vertex shader's rule): its size, core ratio and energy. */
export function glareSprite(kind, d, scale, halo = HEAD_HALO) {
  const k = GLARE_KINDS[kind] ?? GLARE_KINDS.mast;
  const raw = (k.core * scale) / Math.max(d, 0.1);
  const core = Math.min(GLARE_PX.max, Math.max(GLARE_PX.min, raw));
  const size = Math.max(core, Math.min(2 * halo.angle * scale, halo.maxPx));
  return { size, coreRatio: size / core, energy: glareEnergy(raw) };
}

const num = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(+v.toFixed(6)));

/** The glare material's GLSL (a THREE.ShaderMaterial; uniforms in lamp-glare/index.js). */
export function glareShaders() {
  const vertexShader = /* glsl */ `
    attribute float kind;
    uniform float uScale, uLevel;
    uniform vec4 uHalo;
    uniform vec3 uColors[3];
    uniform vec4 uKinds[3];
    varying vec3 vColor; varying float vCore; varying float vDist;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vColor = vec3(0.0); vCore = 1.0; vDist = 0.0;
      // an empty slot (a lamp not yet modelled, or fallen) is parked far below the city: no sprite
      if (w.y < -1.0e4) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
      // (constant indices only: ANGLE on Metal)
      vec4 k = kind < 0.25 ? uKinds[0] : (kind < 0.75 ? uKinds[1] : uKinds[2]);
      vec3 col = kind < 0.25 ? uColors[0] : (kind < 0.75 ? uColors[1] : uColors[2]);
      vec4 mv = viewMatrix * w;
      float d = max(-mv.z, 0.1);
      // the core (k.x metres) between GLARE_PX.min and .max pixels, inside a sprite wide enough for the halo's fixed angle
      float raw = k.x * uScale / d;
      float core = clamp(raw, ${num(GLARE_PX.min)}, ${num(GLARE_PX.max)});
      float size = max(core, min(2.0 * uHalo.x * uScale, ${num(HEAD_HALO.maxPx)}));
      gl_PointSize = size;
      vCore = size / core;
      vDist = length(w.xyz - cameraPosition);
      // a core drawn wider than it is keeps its light, not its brightness: far lamps dim smoothly (glareEnergy)
      float energy = min(1.0, raw * raw / ${num(GLARE_PX.min * GLARE_PX.min)});
      vColor = col * (k.y * energy * uLevel);
      // drawn a little toward the camera, clear of its own lamp head (glarePull): same place and size on screen
      float pull = min(${num(GLARE_PULL.m)} + ${GLARE_PULL.k.toExponential()} * d * d, 0.5 * d);
      mv.xyz *= (d - pull) / d;
      gl_Position = projectionMatrix * mv;
    }`;
  const fragmentShader = GLOW_GLSL + /* glsl */ `
    uniform float uFog;
    uniform vec4 uHalo;
    varying vec3 vColor; varying float vCore; varying float vDist;
    void main() {
      vec2 c = gl_PointCoord * 2.0 - 1.0; float q = dot(c, c);
      vec2 g = nlGlow(q, vCore, vDist, uFog, uHalo);
      gl_FragColor = vec4(vColor * (g.x + g.y), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  return { vertexShader, fragmentShader };
}
