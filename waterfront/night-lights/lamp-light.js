// What the street lamps and the cars' lamps light besides the road's own pools (road-light.js), without one light,
// mesh or draw more:
//
// - The road's shine. A lamp over worn asphalt draws a long streak on it toward the eye, a car ahead draws two red
//   ones. The road's shader adds the highlight of the nearest lamps and cars itself (ROAD_SHINE_GLSL).
// - Walls, trees, people and cars near a lamp. The finish (look/post.js) knows where every point of the picture is,
//   so it warms what stands near a lamp and cools the gaps between lamps (STREET_GLSL). It reads a map of the lamps
//   round the camera: how near the next lamp is, and how high its street lies.
//
// Not on phones (quality low): they keep the shorter road shader and have no finish.
import { DataTexture, LinearFilter, RGFormat, Vector2, Vector3 } from 'three';
import { HEAD_POOLS } from './head-pools.mjs';
import { LAMP_CELL, LAMP_HEIGHT, LAMP_REACH, lampLit } from './plan.mjs';
import { pageQuality } from '../load-time/quality.js';

export const SHINE_LAMPS = 8;
const SIZE = 256, STEP = 16, REACH = 21, RANGE = 105, AHEAD = 24, HEIGHTS = 128;

/** Shared by the road's shader and the finish. */
export const lampLight = {
  on: pageQuality.level !== 'low',
  map: null, origin: new Vector2(), base: 0,
  /** 0 by day, 1 at night (plan.mjs nightLevel). */
  level: { value: 0 },
  /** The low sky's light in the road (linear), and the way to the sun it is brightest on: look/index.js sets both. */
  sky: { value: new Vector3() }, sun: { value: new Vector2(0, 1) },
  /** How strong a lamp's streak in the road is: weak while the sky is still bright (look/settings.js `street.shine`). */
  shine: { value: 1 },
  /** x, y, z of the lamp's lens and its share (0..1). */
  lamps: new Float32Array(SHINE_LAMPS * 4),
};

/** How much a lamp lights a wall or a tree `away` metres from its foot (0..1). */
export function wallShare(away) {
  const r2 = (away / REACH) ** 2;
  return r2 >= 1 ? 0 : (1 - r2) ** 2 / (1 + 2 * r2);
}

/** The lamps of the cells round (x, z), `reach` metres to each side. */
function* lampsNear(cells, x, z, reach) {
  for (let i = Math.floor((x - reach) / LAMP_CELL); i <= Math.floor((x + reach) / LAMP_CELL); i++)
    for (let j = Math.floor((z - reach) / LAMP_CELL); j <= Math.floor((z + reach) / LAMP_CELL); j++)
      yield* cells.get(i + ',' + j) ?? [];
}

/** Draws the lamps' map (pixels: Uint8Array, two bytes a square metre: nearness, height of the street over `base`). */
export function drawLampMap(pixels, cells, left, top, base, standing = null) {
  pixels.fill(0);
  for (let i = 1; i < pixels.length; i += 2) pixels[i] = 128;
  const best = new Uint8Array(SIZE * SIZE), half = SIZE / 2;
  for (const lamp of lampsNear(cells, left + half, top + half, half + REACH)) {
    const x = lamp.x - LAMP_REACH * lamp.nx - left, z = lamp.z - LAMP_REACH * lamp.nz - top;
    if (x < -REACH || z < -REACH || x > SIZE + REACH || z > SIZE + REACH || !lampLit(lamp, standing)) continue;
    const height = Math.max(1, Math.min(255, Math.round(((lamp.y - base) / HEIGHTS + 0.5) * 255)));
    for (let j = Math.max(0, Math.floor(z - REACH)); j < Math.min(SIZE, z + REACH); j++) {
      for (let i = Math.max(0, Math.floor(x - REACH)); i < Math.min(SIZE, x + REACH); i++) {
        const share = Math.round(200 * wallShare(Math.hypot(i + 0.5 - x, j + 0.5 - z))), at = j * SIZE + i;
        if (!share) continue;
        pixels[at * 2] += Math.round((255 - pixels[at * 2]) * share / 255);
        if (share > best[at]) { best[at] = share; pixels[at * 2 + 1] = height; }
      }
    }
  }
}

/**
 * The lamps whose shine the road shows: the nearest to a point ahead of the camera take the places. A lamp that loses
 * its place goes out in a third of a second and one that gets a place comes on as slowly, so nothing appears in one step.
 */
export function createLampChoice(out = lampLight.lamps) {
  const slots = Array.from({ length: SHINE_LAMPS }, () => ({ lamp: null, share: 0 }));
  return {
    update(cells, eye, way, seconds, standing = null) {
      const x = eye.x + way.x * AHEAD, z = eye.z + way.z * AHEAD, near = [];
      for (const lamp of lampsNear(cells, x, z, RANGE)) {
        const away = Math.hypot(lamp.x - x, lamp.z - z);
        if (away < RANGE && lampLit(lamp, standing)) near.push({ lamp, away });
      }
      near.sort((a, b) => a.away - b.away);
      const chosen = new Map(near.slice(0, SHINE_LAMPS).map((n) => [n.lamp, n.away])), step = Math.min(1, seconds * 3);
      for (const s of slots) {
        if (s.lamp && !chosen.has(s.lamp)) s.share = s.lamp.out ? 0 : Math.max(0, s.share - step);
        if (s.share === 0 && !chosen.has(s.lamp)) s.lamp = null;
      }
      const held = new Set(slots.map((s) => s.lamp));
      for (const lamp of chosen.keys()) {
        if (held.has(lamp)) continue;
        const free = slots.find((s) => !s.lamp);
        if (!free) break;
        free.lamp = lamp; free.share = 0;
      }
      slots.forEach(({ lamp, share }, i) => {
        if (!lamp) { out[i * 4 + 3] = 0; return; }
        if (chosen.has(lamp)) slots[i].share = share = Math.min(1, share + step);
        const edge = 1 - Math.min(1, Math.max(0, (Math.hypot(lamp.x - x, lamp.z - z) - RANGE + 25) / 25));
        out.set([lamp.x - LAMP_REACH * lamp.nx, lamp.y + LAMP_HEIGHT - 0.1, lamp.z - LAMP_REACH * lamp.nz, share * edge], i * 4);
      });
    },
  };
}

export function createLampLight() {
  const pixels = new Uint8Array(SIZE * SIZE * 2);
  const map = new DataTexture(pixels, SIZE, SIZE, RGFormat);
  map.minFilter = map.magFilter = LinearFilter;
  const choice = createLampChoice(), way = new Vector3();
  let valid = false, last = 0;
  return {
    redraw() { valid = false; },
    update(cells, camera, level, standing = null) {
      lampLight.level.value = cells && lampLight.on ? level : 0;
      if (!(lampLight.level.value > 0)) return;
      const { x, y, z } = camera.position, now = performance.now();
      camera.getWorldDirection(way); way.y = 0; way.normalize();
      choice.update(cells, camera.position, way, last ? Math.min(1, (now - last) / 1000) : 1, standing);
      last = now;
      const left = Math.floor(x / STEP) * STEP - SIZE / 2, top = Math.floor(z / STEP) * STEP - SIZE / 2;
      if (valid && left === lampLight.origin.x && top === lampLight.origin.y && Math.abs(y - lampLight.base) < 24) return;
      valid = true;
      lampLight.origin.set(left, top); lampLight.base = Math.round(y);
      drawLampMap(pixels, cells, left, top, lampLight.base, standing);
      map.needsUpdate = true;
      lampLight.map = map;
    },
    dispose() { map.dispose(); if (lampLight.map === map) { lampLight.map = null; lampLight.level.value = 0; } },
  };
}

/** For the road's shader, after head-pools.mjs POOL_UNIFORMS. world: the point; n: its normal (world). */
export const ROAD_SHINE_GLSL = /* glsl */ `
uniform float lampShine;
uniform vec4 lampAt[${SHINE_LAMPS}];
uniform vec3 roadSky;
uniform vec2 roadSun;
uniform float roadShineLevel;
float roadGrain(vec2 p) {
  vec2 i = mod(floor(p), 289.), f = fract(p); f *= f * (3. - 2. * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1., 0.), vec2(127.1, 311.7)), dot(i + vec2(0., 1.), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.55);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
float shineOf(vec3 to, vec3 v, vec3 n, float nv, float a2) {
  float d2 = dot(to, to);
  vec3 l = to * inversesqrt(d2);
  float nl = dot(n, l);
  if (nl <= 0.) return 0.;
  vec3 h = normalize(l + v);
  float nh = max(dot(n, h), 0.), k = nh * nh * (a2 - 1.) + 1.;
  float f = .04 + .96 * pow(1. - max(dot(v, h), 0.), 5.);
  return a2 / (3.1416 * k * k) * f * nl * .5 / (mix(2. * nl * nv, nl + nv, sqrt(a2)) + 1e-4) / d2;
}
vec3 roadShine(vec3 world, vec3 n, float rough) {
  vec3 to = cameraPosition - world, sum = vec3(0.);
  float far = 1. - smoothstep(70., 110., length(to));
  vec3 v = normalize(to);
  float nv = max(dot(n, v), .02);
  // a sunset lies in the road: most far ahead, where the eye skims it, and toward the sun
  float ahead = max(dot(normalize(-v.xz), roadSun), 0.);
  vec3 sheen = roadSky * (pow(1. - nv, 9.) * mix(.35, 1., ahead * ahead));
  if (far <= 0.) return sheen;
  float a = rough * rough, a2 = a * a;
  for (int i = 0; i < ${SHINE_LAMPS}; i++)
    if (lampAt[i].w > 0.) sum += vec3(120., 82., 46.) * lampAt[i].w * shineOf(lampAt[i].xyz - world, v, n, nv, a2);
  for (int i = 0; i < ${HEAD_POOLS}; i++) {
    if (i >= headCount) break;
    vec3 way = vec3(headWay[i].x, headWay[i].z, headWay[i].y);   // (x, slope, z)
    vec3 front = headAt[i].xyz - world, back = front - way * 4.5 + vec3(0., .15, 0.);
    // the end of the car that faces this piece of road
    sum += vec3(150., 142., 126.) * headAt[i].w * pow(max(dot(normalize(-front), way), 0.), 6.) * shineOf(front, v, n, nv, a2);
    sum += vec3(22., 1., .5) * (i == 0 ? .3 : min(1., headAt[i].w * 2.)) * smoothstep(0., .5, dot(normalize(back), way)) * shineOf(back, v, n, nv, a2);
  }
  // worn asphalt breaks a streak up: polished and coarse patches, and its grain
  float worn = .35 + .8 * roadGrain(world.xz * 1.7) + .5 * roadGrain(world.xz * 7.3);
  sum *= far * lampShine * roadShineLevel * worn;
  return sheen + sum / (1. + .35 * max(sum.r, max(sum.g, sum.b))); // (a mirror of a lamp is no brighter than the picture can hold)
}`;

/** For the finish: `lin` display colour (linear), at: world point, n: its normal, dist: metres from the eye. */
export const STREET_GLSL = /* glsl */ `
uniform sampler2D tStreet;
uniform vec4 uStreet;       // corner of the map x, z; height of the camera's street; light (0: off)
uniform vec4 uStreetDim;    // what the gaps between lamps keep (rgb), a: how warm a lamp's light is
vec3 streetLight(vec3 lin, vec3 at, vec3 n, float dist) {
  vec2 near = texture2D(tStreet, (at.xz + n.xz * 1.6 - uStreet.xy) / ${SIZE.toFixed(1)}).rg;
  float high = at.y - uStreet.z - (near.g - ${(128 / 255).toFixed(5)}) * ${HEIGHTS.toFixed(1)};
  float lit = near.r * (1.0 - smoothstep(3.5, 12.0, high));
  // the road carries its own pools, and their gaps
  float road = smoothstep(0.8, 0.96, n.y) * (1.0 - smoothstep(1.0, 2.0, abs(high)));
  lit = mix(lit, 0.33, smoothstep(70.0, 115.0, dist));
  // a lit window or a lamp has light enough of its own
  float room = 1.0 - smoothstep(0.16, 0.5, max(lin.r, max(lin.g, lin.b)));
  vec3 gap = mix(uStreetDim.rgb, vec3(1.0), clamp(max(lit * 2.0, road), 0.0, 1.0));
  vec3 warm = mix(vec3(1.0), vec3(1.25, 0.96, 0.62), uStreetDim.a);
  return lin * mix(vec3(1.0), gap, room) + (lin + 0.006) * warm * (uStreet.w * lit * room * (1.0 - 0.7 * road));
}`;
