// Fire out of the exhaust pipes while a boost burns. Owner, 2026-12-24: "It should actually look like fire coming out
// of the engine. not just circles, blue circles", "the back NOS exhaust needs to look like flames".
//
// One box behind the car, one draw. Its shader walks each pixel's ray through the two jets: tongues torn by a moving
// noise volume, blue at the pipe, white and yellow in the core, orange along the body, dark red where the tips break
// off. It has a shape from every side, also from straight behind, where cones and flat cards look like discs. The box
// is small on the screen and is drawn only while a boost burns. A pool of its light lies on the road.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';

/** Where a car's pipes end, in its body's own space (m): half their distance, height, how far back; and their radius. */
export const PIPES = Object.freeze({
  'foschia-spider': Object.freeze([.105, .3, 2.03, .05]), // (assets/cab/foschia/build_foschia.py, 'exhaust')
  other: Object.freeze([.42, .36, 2.28, .05]),
});
/** Seconds to light and to die out; the length (m) of a steady jet and of the first punch; the share of it that is blue. */
export const FIRE = Object.freeze({ light: .05, out: .22, length: 2.8, blue: .06, punch: 3.4, box: Object.freeze([.6, .66, 3.6]) });
const STEPS = pageQuality.level === 'low' ? 10 : 26;

/** How hard the jet burns after `dt`: `on` 0, 1 (a boost) or 2 (its first punch). */
export function burn(power, on, dt) {
  const target = on > 1 ? 1.45 : on ? 1 : 0;
  return power + (target - power) * (1 - Math.exp(-dt * 3 / (target > power ? FIRE.light : FIRE.out)));
}

/** A small repeating noise volume: two octaves in one byte. */
export function noiseVolume(n = 32) {
  const grid = (m, seed) => { let s = seed; return Float32Array.from({ length: m ** 3 }, () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; }); };
  const octave = (m, seed) => {
    const g = grid(m, seed), at = (x, y, z) => g[(x % m) + (y % m) * m + (z % m) * m * m], ease = (t) => t * t * (3 - 2 * t);
    return (x, y, z) => {
      const X = x / n * m, Y = y / n * m, Z = z / n * m, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z), u = ease(X - i), v = ease(Y - j), w = ease(Z - k);
      const l = (a, b, t) => a + (b - a) * t, row = (b, c) => l(at(i, b, c), at(i + 1, b, c), u);
      return l(l(row(j, k), row(j + 1, k), v), l(row(j, k + 1), row(j + 1, k + 1), v), w);
    };
  };
  const big = octave(6, 11), small = octave(13, 29), data = new Uint8Array(n ** 3);
  for (let z = 0, q = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[q++] = 255 * (.64 * big(x, y, z) + .36 * small(x, y, z));
  return data;
}
let volume = null;
/** The same volume as a picture for the graphics card, shared by every fire (fireball.js too). */
export function noiseTexture() {
  if (volume) return volume;
  volume = new T.Data3DTexture(noiseVolume(32), 32, 32, 32);
  volume.format = T.RedFormat;
  volume.wrapS = volume.wrapT = volume.wrapR = T.RepeatWrapping;
  volume.minFilter = volume.magFilter = T.LinearFilter;
  volume.unpackAlignment = 1;
  volume.needsUpdate = true;
  return volume;
}

const vertexShader = /* glsl */ `
  varying vec3 vP; varying vec3 vEye;
  void main() {
    vP = position;
    vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const fragmentShader = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D tNoise; uniform float uTime, uPower, uLength, uSeed; uniform vec4 uPipes; uniform vec3 uLow, uHigh;
  varying vec3 vP; varying vec3 vEye;
  void main() {
    vec3 dir = normalize(vP - vEye), inv = 1.0 / dir;
    vec3 a = (uLow - vEye) * inv, b = (uHigh - vEye) * inv, lo = min(a, b), hi = max(a, b);
    float near = max(max(lo.x, max(lo.y, lo.z)), 0.0), far = min(hi.x, min(hi.y, hi.z));
    float step = (far - near) / float(STEPS);
    // (each pixel starts at its own place in the first step: no bands)
    float s = near + step * .7 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    vec3 sum = vec3(0.0); float clear = 1.0;
    for (int i = 0; i < STEPS; i++, s += step) {
      vec3 p = vEye + dir * s;
      float side = p.x < 0.0 ? 0.0 : 0.37, back = p.z - uPipes.z;
      float jet = uLength * (.86 + .28 * texture(tNoise, vec3(uTime * 1.9, side + uSeed, .5)).r);
      float t = back / jet;
      if (t < 0.0 || t > 1.25) continue;
      // the gas runs back fast; the noise it carries tears the edge more the farther it is from the pipe
      vec3 q = vec3(p.x * 1.2 + side, p.y * 1.2 + uSeed, back * .3 - uTime * 2.2);
      float slow = texture(tNoise, q).r - .5, fine = texture(tNoise, q * 2.3 + .31).r - .5;
      vec2 off = vec2(abs(p.x) - uPipes.x, p.y - uPipes.y - .09 * t * jet);
      off += vec2(slow, fine) * (.04 * smoothstep(.02, .14, t) + .3 * t);
      float reach = mix(uPipes.w, .168, smoothstep(0.0, .2, t)) * (1.0 - t * .62);
      float body = reach + (slow * .42 + fine * .24) * (.16 * smoothstep(.02, .14, t) + t) * .7 - length(off) - .1 * t * t;
      float fire = smoothstep(0.0, .07, body);
      if (fire <= 0.0) continue;
      float heat = clamp(body / .13, 0.0, 1.0) * (1.0 - .72 * t) + .2 * (1.0 - t);
      heat = clamp(heat + (slow * 1.1 + fine * 1.5) * smoothstep(.03, .15, t), 0.0, 1.2); // (hot licks run down the jet)
      vec3 hue = mix(vec3(.75, .07, .01), vec3(1.0, .33, .035), smoothstep(.12, .42, heat));
      hue = mix(hue, vec3(1.0, .5, .1), smoothstep(.4, .72, heat));
      hue = mix(hue, vec3(1.0, .84, .58), smoothstep(.72, 1.0, heat));
      // blue where the gas leaves the pipe, still clean: only there, for the driving camera sees the first half metre of the jet
      hue = mix(vec3(.12, .38, 1.0) * (.7 + heat), hue, smoothstep(.0, BLUE_END, t + slow * .05));
      float thick = 1.0 - exp(-fire * step * mix(20.0, 9.0, t));
      // (only the white core is over 1: a bright orange loses its red to the screen's limit and glows green at night)
      sum += clear * thick * hue * (.62 + .3 * heat + 1.5 * smoothstep(.72, 1.0, heat));
      clear *= 1.0 - thick * .85;
      if (clear < .03) break;
    }
    if (clear > .995) discard;
    gl_FragColor = vec4(sum * uGain * min(uPower, 1.2), (1.0 - clear) * min(uPower, 1.0));
  }`;

/** The soft pool of the fire's light on the road, strongest near the pipes. */
function poolMaterial() {
  return new T.ShaderMaterial({
    uniforms: { uLight: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uLight; varying vec2 vUv; void main() { float r = 1.0 - min(length(vUv * vec2(1.0, .9)), 1.0); gl_FragColor = vec4(vec3(1.0, .42, .1) * r * r * uLight, 1.0); }',
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

/** createExhaustFire(): { group, update(dt, on, pose, body, pipes) }. `body`: the drawn car, whose lean the fire follows. */
export function createExhaustFire(seed = 0) {
  const group = new T.Group(), [wide, tall, long] = FIRE.box;
  const uniforms = { tNoise: { value: noiseTexture() }, uTime: { value: 0 }, uPower: { value: 0 }, uLength: { value: 1 }, uSeed: { value: seed }, uGain: { value: 1.5 },
    uPipes: { value: new T.Vector4() }, uLow: { value: new T.Vector3() }, uHigh: { value: new T.Vector3() } };
  const box = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: 'uniform float uGain;\n' + fragmentShader, defines: { STEPS, BLUE_END: FIRE.blue.toFixed(3) }, transparent: true, depthWrite: false, toneMapped: false,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor }));
  const pool = new T.Mesh(new T.PlaneGeometry(3.4, 4.4).rotateX(-Math.PI / 2), poolMaterial());
  box.name = 'exhaust-fire'; pool.name = 'exhaust-fire:road';
  box.frustumCulled = pool.frustumCulled = false; // (they move with the car; the group is hidden while nothing burns)
  box.renderOrder = 6;
  group.add(box, pool);
  group.name = 'race:boost-flame';
  group.visible = false;
  let power = 0, time = seed * 10, fitted = null;
  /** The box round the jets: the shader works in the car's own metres. */
  function fit(pipes) {
    if (fitted === pipes) return;
    fitted = pipes;
    const [x, y, z] = pipes, low = uniforms.uLow.value.set(-x - wide / 2, Math.max(.03, y - .28), z - .01), high = uniforms.uHigh.value.set(x + wide / 2, y - .28 + tall + .2, z + long);
    uniforms.uPipes.value.fromArray(pipes);
    box.geometry.dispose();
    box.geometry = new T.BoxGeometry(high.x - low.x, high.y - low.y, high.z - low.z).translate((low.x + high.x) / 2, (low.y + high.y) / 2, (low.z + high.z) / 2);
    pool.position.set(0, .16, z + 1.1); // (high enough that a car squatting on its springs does not push it under the road)
  }
  return {
    group, box, pool,
    get power() { return power; },
    update(dt, on, pose, body = null, pipes = PIPES.other) {
      power = pose ? burn(power, on, dt) : 0;
      group.visible = power > .03;
      if (!group.visible) { power = on && pose ? power : 0; return; }
      time += dt;
      fit(pipes);
      if (body) { body.updateWorldMatrix(true, false); body.matrixWorld.decompose(group.position, group.quaternion, group.scale); } else {
        group.position.set(pose.x, pose.y, pose.z);
        group.rotation.set(0, -pose.heading, 0);
      }
      uniforms.uTime.value = time % 512;
      uniforms.uPower.value = power;
      uniforms.uLength.value = FIRE.length * Math.min(power, 1) + (FIRE.punch - FIRE.length) * Math.max(0, power - 1) / .45;
      pool.material.uniforms.uLight.value = .5 * power * (.8 + .2 * Math.sin(time * 47) * Math.sin(time * 31) + .1 * Math.sin(time * 91));
    },
  };
}
