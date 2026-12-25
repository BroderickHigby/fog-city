// An explosion's fire: the car that lands in the bay (water-crash-view.js) and the rocket blasts (race/rockets/view.js).
// Both were plain balls of one flat color.
//
// One draw for a blast. A square that faces the camera covers the fireball, and its shader walks each pixel's ray through
// a ball whose surface billows with the same moving noise volume as the exhaust fire (exhaust-fire.js): white and yellow
// in the first moments, orange in the folds, then dark smoke that breaks up. Over water, a crown of spray rises round it.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';
import { noiseTexture } from './exhaust-fire.js';

/** reach: how far the billows stand out, in radii; span: seconds from the flash to the last smoke. */
export const FIREBALL = Object.freeze({ reach: 1.4, span: 1.9 });
const STEPS = pageQuality.level === 'low' ? 14 : 38;
/** The sky's strength by day (main.js), against which smoke and spray are lit. */
const DAYLIGHT = .34;

/** A blast of `size` m at `age` s: its radius and height (m), heat 1 to 0, how much is `left`, and the space it needs. */
export function swell(age, size = 4, span = FIREBALL.span, water = 0) {
  const k = Math.min(1, Math.max(0, age / span)), ease = (a, b) => { const t = Math.min(1, Math.max(0, (k - a) / (b - a))); return t * t * (3 - 2 * t); };
  const radius = size * (.2 + .5 * (1 - Math.exp(-11 * k)) + .16 * k), height = size * (.3 + .62 * (1 - Math.exp(-2.6 * k)) + .2 * k);
  const heat = Math.exp(-3.4 * k) * (1 - ease(.6, 1)), left = 1 - ease(.6, 1);
  // (the spray: a crown that is thrown up, falls back and runs outward)
  const crown = water * size * (.42 + .75 * k), spray = water * size * Math.max(0, 3.6 * k - 4 * k * k);
  const top = Math.max(height + radius * FIREBALL.reach, spray * 1.25), side = Math.max(radius * FIREBALL.reach, water ? crown + size * .2 : 0);
  return { radius, height, heat, left, crown, spray, top, side, bound: Math.hypot(side, top / 2) };
}

/** How strong the daylight is on smoke and spray: 1 at noon, about .2 at night. */
export const daylight = (scene) => Math.min(1, Math.max(.12, ((scene.environmentIntensity ?? DAYLIGHT) / DAYLIGHT - .35) / .65));

const vertexShader = /* glsl */ `
  uniform vec4 uSpace; // half width, top, radius of all of it, unused
  varying vec3 vP; varying vec3 vEye;
  void main() {
    vec3 base = modelMatrix[3].xyz, mid = base + vec3(0.0, uSpace.y * .5, 0.0), to = mid - cameraPosition;
    float d = length(to), r = uSpace.z;
    vec3 look = to / d;
    // the square stands in front of the fire, so the ground does not cut it; close to it or inside, it fills the view
    // (the depth of a pixel is that of the first fire on its ray: a wall between the square and the fire hides the fire. It is
    // only tested, not written: written, the finish draws dark dots round the thin smoke)
    float at = max(d - r, .4), wide = d > r * 1.05 ? at * r / sqrt(d * d - r * r) : at * 4.0;
    vec3 right = normalize(vec3(-look.z, 0.0, look.x) + vec3(1e-5, 0.0, 0.0)), up = cross(right, look);
    vec3 world = cameraPosition + look * at + (right * position.x + up * position.y) * wide;
    vP = world - base; vEye = cameraPosition - base;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const fragmentShader = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D tNoise; uniform vec4 uSpace, uBall, uSpray; uniform float uAge, uSeed, uDay;
  uniform mat4 projectionMatrix; // (three.js sets it for the whole program)
  varying vec3 vP; varying vec3 vEye;
  float puff(vec3 q) { return abs(texture(tNoise, q).r - .5) * 3.2; } // round lobes with sharp folds between them
  void main() {
    vec3 dir = normalize(vP - vEye), inv = 1.0 / dir;
    vec3 a = (vec3(-uSpace.x, 0.0, -uSpace.x) - vEye) * inv, b = (vec3(uSpace.x, uSpace.y, uSpace.x) - vEye) * inv, lo = min(a, b), hi = max(a, b);
    float near = max(max(lo.x, max(lo.y, lo.z)), 0.0), far = min(hi.x, min(hi.y, hi.z));
    if (far <= near) discard;
    // (without water the steps are short and jump over the empty air round the ball)
    float step = (far - near) / float(STEPS), jump = uSpray.y > .02 ? 0.0 : .5 * uBall.x;
    if (jump > 0.0) step *= .72;
    float s = near + step * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    float radius = uBall.x, high = uBall.y, heat = uBall.z, left = uBall.w;
    vec3 sum = vec3(0.0); float clear = 1.0, front = -1.0;
    // (an eye inside the blast, the driver's in a car that is hit: the fire hides at most a third, so the road can still be seen)
    float veil = mix(.33, 1.0, smoothstep(.8, 1.5, length((vEye - vec3(0.0, high, 0.0)) / radius)));
    for (int i = 0; i < STEPS; i++, s += step) {
      if (s > far) break;
      vec3 p = vEye + dir * s, q = (p - vec3(0.0, high, 0.0)) / radius;
      float far1 = length(q * vec3(1.0, q.y < 0.0 ? .8 : 1.08, 1.0));
      float stalk = q.y < 0.0 ? 1.0 - length(q.xz) * (2.1 + .5 * q.y) : -9.0; // the neck under the ball
      float solid = max(1.0 - far1, stalk * .7);
      if (solid < -.5) s += jump * (-.42 - solid);
      if (solid > -.42) {
        // the noise is carried by the gas: it grows with the ball and boils up through it
        float roll = uAge * .16;
        vec3 v = q * .34 + vec3(uSeed, uSeed * .37 - roll, uSeed * .71);
        float big = puff(v), mid = puff(v * 2.3 + .37), fine = puff(v * 5.3 + vec3(.11, -uAge * .3, .53));
        float lobes = big * .5 + mid * .32 + fine * .18;
        float body = solid + (lobes - .44) * .85 - (1.0 - left) * .55;
        float thick = smoothstep(0.0, .26, body) * smoothstep(.6, 3.0, s);
        if (thick > 0.0) {
          // hot inside and in the folds, cold and dark where a lobe has met the air
          float patch1 = texture(tNoise, v * 1.4 + .71).r - .5;
          float hot = heat * 1.25 + (clamp(body, 0.0, .6) * .8 + (.4 - mid) * .75 + (.3 - fine) * .3 + patch1 * 1.5) * smoothstep(0.0, .3, heat) - far1 * .22;
          vec3 fire = mix(vec3(.5, .035, .004), vec3(1.0, .2, .015), smoothstep(.1, .45, hot));
          fire = mix(fire, vec3(1.0, .46, .075), smoothstep(.45, .95, hot));
          fire = mix(fire, vec3(1.0, .84, .5), smoothstep(1.0, 1.6, hot));
          fire *= smoothstep(.02, .5, hot) * (.75 + .75 * hot);
          float lit = clamp(.45 + .4 * q.y + .5 * (lobes - .4), .08, 1.0);
          vec3 smoke = vec3(.27, .25, .24) * lit * uDay + vec3(.3, .075, .012) * heat * (1.1 - lit);
          float stop = 1.0 - exp(-thick * step * mix(.25, 4.2, left) * 2.6 / max(radius * .35, .5));
          sum += clear * stop * (smoke + fire);
          clear *= 1.0 - stop;
        }
      }
      if (uSpray.y > .02) {
        // the crown of water: jets of their own height, torn into drops toward the tips
        float out1 = length(p.xz), up = p.y / uSpray.y;
        if (up < 1.25) {
          vec2 way = p.xz / max(out1, .01);
          float jet = texture(tNoise, vec3(way * .43 + uSeed, .21)).r * .7 + texture(tNoise, vec3(way * 1.37 + .4, uSeed)).r * .3;
          float tall = up / clamp((jet - .25) * 2.3, .25, 1.25);
          float wall = abs(out1 - uSpray.x * (.72 + .42 * up)) / (uSpray.x * (.1 + .16 * up));
          float drops = texture(tNoise, vec3(way * 2.1, p.y * .35 - uAge * 1.4)).r * .6 + texture(tNoise, p * 1.15 - vec3(0.0, uAge * 2.0, 0.0)).r * .4;
          float wet = (1.0 - wall) * .7 + (drops - .5) * 2.6 - tall * tall * .75 + .1;
          float stop = 1.0 - exp(-smoothstep(0.0, .5, wet) * smoothstep(.6, 3.0, s) * step * 2.6 * uSpray.z);
          vec3 white = vec3(.74, .82, .86) * (.62 + .38 * min(up, 1.0)) * uDay + vec3(.85, .36, .1) * heat * .55;
          sum += clear * stop * white;
          clear *= 1.0 - stop;
        }
      }
      if (front < 0.0 && clear < .97) front = s;
      if (clear < .02) break;
    }
    if (clear > .996) discard;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * (dir * (front < 0.0 ? near : front)), 1.0);
    gl_FragDepth = clamp(clip.z / clip.w * .5 + .5, 0.0, 1.0);
    gl_FragColor = vec4(sum * 1.15, 1.0 - clear) * veil;
  }`;

const square = () => new T.PlaneGeometry(2, 2);
function material(seed) {
  return new T.ShaderMaterial({
    uniforms: { tNoise: { value: noiseTexture() }, uSpace: { value: new T.Vector4() }, uBall: { value: new T.Vector4() }, uSpray: { value: new T.Vector4() }, uAge: { value: 0 }, uSeed: { value: seed }, uDay: { value: 1 } },
    vertexShader, fragmentShader, defines: { STEPS }, transparent: true, depthWrite: false, toneMapped: false, side: T.DoubleSide,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
  });
}

/** One fireball: set(age, size, { span, water, day }) shapes it; `water` 0 to 1 is the spray round it. */
export function createFireball(seed = .13, geometry = square()) {
  const mesh = new T.Mesh(geometry, material(seed)), u = mesh.material.uniforms;
  mesh.name = 'fireball';
  mesh.frustumCulled = false; // (the shader places it)
  mesh.renderOrder = 13;
  mesh.visible = false;
  return {
    mesh,
    set(age, size, { span = FIREBALL.span, water = 0, day = 1 } = {}) {
      const s = swell(age, size, span, water);
      mesh.visible = age < span;
      u.uSpace.value.set(s.side, s.top, s.bound, 0);
      u.uBall.value.set(s.radius, s.height, s.heat, s.left);
      u.uSpray.value.set(s.crown, s.spray, Math.min(1, s.left * 1.4), 0);
      u.uAge.value = age;
      u.uDay.value = day;
      return s;
    },
    dispose() { mesh.material.dispose(); },
  };
}

/** A fixed pool of blasts: burst({ x, y, z, size, span }), frame(dt), dispose(). */
export function createFireballs({ scene, count = 6 }) {
  const geometry = square();
  const pool = Array.from({ length: count }, (_, i) => { const ball = createFireball((i * .381966 + .13) % 1, geometry); scene.add(ball.mesh); return { ball, age: Infinity, size: 1, span: 1 }; });
  return {
    burst({ x, y, z, size = 4, span = FIREBALL.span }) {
      const b = pool.find((p) => p.age === Infinity) ?? pool.reduce((a, p) => (p.age / p.span > a.age / a.span ? p : a));
      b.age = 0; b.size = size; b.span = span;
      b.ball.mesh.position.set(x, y, z);
      b.ball.mesh.updateMatrixWorld();
      b.ball.set(0, size, { span, day: daylight(scene) });
    },
    frame(dt) {
      for (const b of pool) {
        if (b.age === Infinity) continue;
        b.age += dt;
        if (b.age >= b.span) { b.age = Infinity; b.ball.mesh.visible = false; continue; }
        b.ball.set(b.age, b.size, { span: b.span, day: daylight(scene) });
      }
    },
    live: () => pool.filter((b) => b.age !== Infinity).length,
    dispose() { for (const b of pool) { scene.remove(b.ball.mesh); b.ball.dispose(); } geometry.dispose(); },
  };
}
