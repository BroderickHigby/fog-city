// What one sees of the rockets (rockets.mjs): the launcher on the rear deck of the player's car, the rocket on its way with a trail of
// smoke, and the ball of fire where it hits (rocket-fire.mjs). Two draws with a fixed number of pieces, made before the race: the
// rockets have the finish of the cars (one-shape.js), and all fire and smoke of a blast is one shader. The launcher is a part of the
// car's own shape. No file more and no lamp: a lamp would make three.js build every material anew, so the light is drawn.
import * as T from 'three';
import { oneShape } from './one-shape.js';
import { roomForDents } from './dents.js';
import { BURN, blast, burning, fizzle, GO, KIND, launch, PIECES } from './rocket-fire.mjs';

const finish = (name, color, roughness, metalness, glow = 0) => ({ name, color: new T.Color(color), roughness, metalness, ...(glow ? { emissive: new T.Color(color), emissiveIntensity: glow } : {}) });
const STEEL = finish('steel', '#2b2f34', .4, .7), RING = finish('ring', '#a9adb0', .3, .9), DARK = finish('dark', '#0c0d0e', .8, .1);
const WHITE = finish('white', '#ece8df', .35, .05), RED = finish('red', '#c8201a', .35, .05), HOT = finish('hot', '#ff6a1c', .6, 0, 3.2);

/** The launcher in the car's own space (x to the right, z to the back, m): the middle of its tube, how far it looks up, and its size. */
export const TUBE = Object.freeze({ y: 1.2, z: 1.16, up: .075, long: 1.24, wide: .125 });
/**
 * The rocket: `wide` at its body. On its way it is drawn `large` times that size: it is far away soon. It climbs to `high` m over the road
 * within `climb` s, so that one sees it over the car, and comes down to `low` on the last `dive` m before the car that it is after.
 */
const ROCKET = Object.freeze({ long: 1.02, wide: .078, large: 1.9, high: 3.1, climb: .32, low: .75, dive: 22 });
const ease = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

const pose = (x, y, z, turn = 0) => new T.Matrix4().makeRotationX(turn).setPosition(x, y, z), LIE = Math.PI / 2;
/** A round piece that lies along z: `a` its radius at the front, `b` at the back, `z` its middle. */
const round = (a, b, long, z, material, { open = false, sides = 14, at = null } = {}) => ({ geometry: new T.CylinderGeometry(a, b, long, sides, 1, open), material, at: (at ?? new T.Matrix4()).clone().multiply(pose(0, 0, z, -LIE)) });

/** The launcher, as parts for the shape of the car's body (cars.js). `paint`: the color of the car. */
export function launcherParts(paint) {
  const { y, z, up, long, wide } = TUBE, at = pose(0, y, z, up), part = (a, b, l, where, material, more) => round(a, b, l, where, material, { at, ...more }), band = finish('band', '#ffffff', .3, .3); band.color.copy(paint);
  return [
    part(wide, wide, long, 0, STEEL, { open: true, sides: 18 }), part(wide * .9, wide * .9, long, 0, DARK, { open: true, sides: 18 }),
    part(wide * 1.13, wide * 1.13, .07, -long / 2 + .035, RING, { open: true, sides: 18 }), part(wide, wide * 1.34, .13, long / 2 + .05, STEEL, { open: true, sides: 18 }), part(wide * 1.36, wide * 1.36, .035, long / 2 + .115, RING, { open: true, sides: 18 }),
    part(wide * 1.03, wide * 1.03, .15, -long / 2 + .2, band, { open: true, sides: 18 }),
    // (it stands on the deck between the two humps)
    ...[[-.3, .36], [.32, .3]].flatMap(([along, high]) => [
      { geometry: new T.BoxGeometry(.13, high, .075), material: STEEL, at: at.clone().multiply(pose(0, -wide - high / 2 + .03, along)) }, part(wide * 1.09, wide * 1.09, .06, along, STEEL, { open: true, sides: 18 }),
    ]),
    { geometry: new T.BoxGeometry(.03, .06, .2), material: DARK, at: at.clone().multiply(pose(0, wide + .03, -.12)) },
  ];
}

/** The rocket, nose to -z, its middle at 0. */
function rocketShape() {
  const { long, wide } = ROCKET, fin = (turn) => ({ geometry: new T.BoxGeometry(.012, .062, .2), material: RED, at: new T.Matrix4().makeRotationZ(turn).multiply(pose(0, wide + .018, long / 2 - .13)) });
  return oneShape([
    round(wide, wide, long * .7, .06, WHITE, { sides: 12 }), round(wide * .45, wide, .13, -long * .35 + .06 - .065, RED, { sides: 12 }), round(.002, wide * .45, .07, -long * .35 + .06 - .165, RED, { sides: 12 }),
    round(wide * 1.02, wide * 1.02, .05, -.12, RED, { sides: 12, open: true }), round(wide * .6, wide * .86, .1, long * .35 + .1, DARK, { sides: 12, open: true }), round(wide * .72, wide * .72, .01, long * .35 + .13, HOT, { sides: 12 }),
    ...[0, 1, 2, 3].map((i) => fin(Math.PI / 4 + i * Math.PI / 2)),
  ]);
}

/** A number of a piece says what it is (its whole part) and how high over the road it was born (its share of so many m). */
const HIGH = 16;
const VERTEX = /* glsl */`#define HIGH ${HIGH.toFixed(1)}
attribute vec4 from; attribute vec4 go; attribute vec4 how; uniform float now;
varying vec2 vAt; varying vec3 vLife; varying float vKind; varying float vHigh; varying float vNear;
void main() {
  float t = now - from.w, life = how.z, age = t / life, kind = floor( how.w ), road = from.y - fract( how.w ) * HIGH, soft = 1. - exp( - 5. * t );
  vAt = position.xy * 2.; vKind = kind; vHigh = 1.; vNear = 1.; vLife = vec3( clamp( age, 0., 1. ), go.w, smoothstep( .3, 1.7, how.y ) ); // (small flames are not as hot as the ball)
  gl_Position = vec4( 2., 2., 2., 1. ); if ( from.w <= 0. || t < 0. || age > 1. ) return;
  vec3 p = from.xyz + go.xyz * soft * ${GO.far.toFixed(3)};
  if ( kind > ${(KIND.light - .5).toFixed(1)} ) { // (it lies on the road, which is drawn up to some cm higher or lower: it counts as 4 % nearer to the camera, as a car's shadow does)
    float size = mix( how.x, how.y, 1. - pow( 1. - age, 2.5 ) ); vec4 seen = viewMatrix * vec4( p.x + vAt.x * size, p.y + .03, p.z + vAt.y * size, 1. ); float nearer = seen.z * .96;
    gl_Position = projectionMatrix * seen; gl_Position.z = - ( projectionMatrix[ 2 ][ 2 ] * nearer + projectionMatrix[ 3 ][ 2 ] ) / nearer * gl_Position.w; return;
  }
  float size = mix( how.x, how.y, sqrt( clamp( age, 0., 1. ) ) ); p.y += ${(GO.rise / 2).toFixed(2)} * t * t * step( .5, kind );
  vec4 seen = viewMatrix * vec4( p, 1. ); float far = - seen.z;
  // (nobody drives through a wall of fire: a piece gets smaller and goes out before the camera is in it. So the fire never covers more
  // than two or three screens in one frame: six and a half were too much work for a tablet of 2018.)
  vNear = smoothstep( 4., 11., far ); if ( vNear <= 0. ) return; size *= .45 + .55 * vNear;
  vHigh = p.y + vAt.y * size - road; // (it fades out where it would cut the road)
  seen.xy += vAt * size; gl_Position = projectionMatrix * seen;
}`;

/**
 * Clouds as a picture of `size` x `size` points, made here in a few ms (32 kB on the graphics chip): red: round lumps with dark creases between
 * them, as smoke and fire have; green: soft noise that bends them. Both go on at the other edge.
 */
function cloudPicture(size = 128, seed = 9) {
  let rng = seed; const random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; }, lumps = new Float32Array(size * size), soft = new Float32Array(size * size);
  for (const [cells, much] of [[4, .5], [8, .27], [16, .15], [32, .08]]) for (const [out, shape] of [[lumps, (v) => Math.min(1, Math.abs(v) * 2.4)], [soft, (v) => .5 + v]]) {
    const way = Array.from({ length: cells * cells }, () => { const a = random() * 2 * Math.PI; return [Math.cos(a), Math.sin(a)]; }), k = cells / size;
    const at = (ix, iy, x, y) => { const g = way[(iy % cells) * cells + ix % cells]; return g[0] * x + g[1] * y; };
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = i * k, y = j * k, ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy, su = u * u * u * (u * (u * 6 - 15) + 10), sv = v * v * v * (v * (v * 6 - 15) + 10);
      const a = at(ix, iy, u, v), b = at(ix + 1, iy, u - 1, v), c = at(ix, iy + 1, u, v - 1), d = at(ix + 1, iy + 1, u - 1, v - 1);
      out[j * size + i] += much * shape(a + (b - a) * su + (c + (d - c) * su - a - (b - a) * su) * sv);
    }
  }
  const data = new Uint8Array(size * size * 2); for (let i = 0; i < size * size; i++) { data[i * 2] = Math.max(0, Math.min(255, lumps[i] * 255)); data[i * 2 + 1] = Math.max(0, Math.min(255, soft[i] * 255)); }
  const it = new T.DataTexture(data, size, size, T.RGFormat); it.wrapS = it.wrapT = T.RepeatWrapping; it.magFilter = T.LinearFilter; it.minFilter = T.LinearMipmapLinearFilter; it.generateMipmaps = true; it.needsUpdate = true;
  return it;
}

const FRAGMENT = /* glsl */`#include <common>
uniform float now; uniform sampler2D clouds; varying vec2 vAt; varying vec3 vLife; varying float vKind; varying float vHigh; varying float vNear;
void main() {
  float r = length( vAt ), age = vLife.x, seed = vLife.y; if ( r > 1. ) discard;
  float soft = ( 1. - r ) * ( 1. - r );
  if ( vKind < ${(KIND.glow + .5).toFixed(1)} ) { gl_FragColor = vec4( mix( vec3( 1., .5, .15 ), vec3( 1., .88, .62 ), soft * ( 1. - age ) ) * soft * ( 1. - age ) * ( 1. - age ) * vNear * 1.15, 0. ); return; }
  if ( vKind > ${(KIND.ring - .5).toFixed(1)} ) { float line = smoothstep( .78, .93, r ) * smoothstep( 1., .95, r ) * ( 1. - age ); gl_FragColor = vec4( vec3( .95, .88, .78 ) * line * .5, line * .4 ); return; }
  if ( vKind > ${(KIND.mark - .5).toFixed(1)} ) { float n = texture2D( clouds, vAt * .4 + seed ).g, burnt = smoothstep( .02, .5, 1. - r + ( n - .5 ) * 1.6 ) * smoothstep( 1., .62, r ) * smoothstep( 0., .02, age ) * ( 1. - smoothstep( .7, 1., age ) ); gl_FragColor = vec4( vec3( .012, .011, .010 ) * burnt, burnt * .78 ); return; }
  if ( vKind > ${(KIND.light - .5).toFixed(1)} ) { gl_FragColor = vec4( vec3( 1., .44, .12 ) * soft * ( 1. - age ) * ( .85 + .15 * sin( now * 57. + seed * 9. ) ) * .8, 0. ); return; }
  // Fire and smoke: lumps that roll up, hot in the middle and early, eaten away from the rim. In daylight their upper left side is lit.
  float fire = step( vKind, ${(KIND.fire + .5).toFixed(1)} ), old = smoothstep( 0., 1., age ); vec2 q = vAt * .3 + vec2( seed * 3.7, seed * 7.3 - age * .16 ), bent = ( texture2D( clouds, q * .8 - vec2( 0., age * .1 ) ).gg - .5 ) * vec2( .34, .3 );
  float big = texture2D( clouds, q + bent ).r, fine = texture2D( clouds, q * 2.9 + bent * 1.6 + .37 ).r, n = big * .68 + fine * .32, side = texture2D( clouds, q + bent + vec2( - .02, .03 ) ).r;
  float body = ( 1. - r ) * 1.9 + ( n - .5 ) * 1.5 - mix( .15 + age * .95, .25 + smoothstep( .3, 1., age ) * 1.35, fire ), cover = smoothstep( 0., .5, body );
  float hot = fire * ( mix( .72, 1.22, vLife.z ) - age * .95 ) + ( 1. - fire ) * ( .3 - age * 2.2 ) + ( n - .45 ) * mix( .6, 1.15, old ) - r * .22;
  float day = clamp( .62 + ( big - side ) * 1.9 + ( n - .5 ) * .7 + vAt.y * .22, .1, 1.3 );
  vec3 tone = mix( vec3( .05, .045, .042 ), vec3( .16, .152, .145 ), old ) * day;
  tone = mix( tone, vec3( .55, .07, .01 ), smoothstep( .1, .38, hot ) ); tone = mix( tone, vec3( 1.6, .4, .035 ), smoothstep( .3, .66, hot ) ); tone = mix( tone, vec3( 2.9, 1.02, .13 ), smoothstep( .66, 1.04, hot ) ); tone = mix( tone, vec3( 4.8, 3., 1.15 ), smoothstep( 1.04, 1.44, hot ) );
  float a = cover * vNear * smoothstep( 0., .45, vHigh ) * mix( .82, 1., fire );
  gl_FragColor = vec4( tone, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a; gl_FragColor.a = a * ( 1. - .45 * smoothstep( .5, 1., hot ) );
}`;

/** All pieces of fire and smoke, each flying by itself in the shader. The first `LIVE` of them are the light of the rockets on their way. */
const LIVE = 4;
function fireDraw(scene, seed) {
  const all = LIVE + PIECES, quad = new T.PlaneGeometry(1, 1), geometry = new T.InstancedBufferGeometry(), now = { value: 0 }; geometry.index = quad.index; geometry.setAttribute('position', quad.attributes.position);
  const [from, go, how] = ['from', 'go', 'how'].map((name) => { const it = new T.InstancedBufferAttribute(new Float32Array(all * 4), 4).setUsage(T.DynamicDrawUsage); geometry.setAttribute(name, it); return it; }); geometry.instanceCount = all;
  const material = new T.ShaderMaterial({ name: 'phone:fire', transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { now, clouds: { value: cloudPicture() } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor }); // (light, and what covers the light behind it)
  const mesh = new T.Mesh(geometry, material); Object.assign(mesh, { name: 'phone:fire', visible: false, frustumCulled: false, renderOrder: 9, matrixAutoUpdate: false }); scene.add(mesh);
  let next = 0, clock = 1, end = 0, rng = seed, changed = false;
  const random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  const write = (i, { at, go: v, first, last, life, kind, after = 0 }, x, y, z, road) => { from.setXYZW(i, x + at[0], y + at[1], z + at[2], clock + after); go.setXYZW(i, ...v, random()); how.setXYZW(i, first, last, life, kind + Math.max(0, Math.min(.99, (y + at[1] - road) / HIGH))); end = Math.max(end, clock + after + life); changed = true; };
  return {
    random,
    /** Pieces born now at (x, y, z), over the road at height `road`. */
    burst(pieces, x, y, z, road = y) { for (const it of pieces) { write(LIVE + next, it, x, y, z, road); next = (next + 1) % PIECES; } },
    /** The light behind a rocket on its way, for this frame. */
    lamp(i, x, y, z, beat) { for (const [n, size] of [[0, .34], [1, .95]]) write(i * 2 + n, { at: [0, 0, 0], go: [0, 0, 0], first: size * beat, last: size * beat, life: 1, kind: KIND.glow }, x, y, z, y); },
    dark(i) { for (const n of [0, 1]) if (from.getW(i * 2 + n) > 0) { from.setW(i * 2 + n, 0); changed = true; } },
    step(dt) { clock += dt; now.value = clock; },
    show() { mesh.visible = clock < end; if (changed) from.needsUpdate = go.needsUpdate = how.needsUpdate = true; changed = false; },
    clear() { for (let i = 0; i < all; i++) from.setW(i, 0); changed = true; end = 0; mesh.visible = false; },
  };
}

const POOL = 3, EACH = 1.1; // (rockets that are drawn: one in the tube and two on their way; a puff of smoke for so many metres)

/**
 * coat: the material of the cars' parts without a picture; body: the drawn body of the player's car; ground(x, z): the drawn road's
 * height; smoke(puffs): the trail (effects.js).
 */
export function createRocketView({ scene, coat, body, ground, smoke, seed = 5 }) {
  const mesh = roomForDents(new T.InstancedMesh(rocketShape(), coat, POOL)), fire = fireDraw(scene, seed);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); Object.assign(mesh, { name: 'phone:rockets', count: 0, visible: false, frustumCulled: false, castShadow: false, receiveShadow: true }); scene.add(mesh);
  const m = new T.Matrix4(), own = new T.Matrix4(), p = new T.Vector3(), q = new T.Quaternion(), turn = new T.Euler(0, 0, 0, 'YXZ'), size = new T.Vector3(), seat = pose(0, TUBE.y, TUBE.z, TUBE.up);
  const trails = new Map(), heights = new Map(), burns = new Map(); let had = 0, slid = 1;
  const speedOf = (c) => { const s = Math.sin(c.heading), k = Math.cos(c.heading), w = c.lateral ?? 0; return [s * c.speed + k * w, -k * c.speed + s * w]; };
  return {
    /** What happened in the last tick of the race (race.events). */
    tell(race) {
      for (const e of race.events) {
        const it = race.rivals.find(({ key }) => key === e.key);
        if (e.type === 'launch') { const { car } = race, back = [-Math.sin(car.heading), Math.cos(car.heading)], far = TUBE.z + TUBE.long / 2, x = car.x + back[0] * far, z = car.z + back[1] * far, road = ground(x, z); fire.burst(launch(fire.random, speedOf(car), back), x, road + TUBE.y, z, road); slid = 0; }
        else if (e.type === 'blast') { fire.burst(blast(fire.random, it ? speedOf(it.d.car) : undefined), e.x, ground(e.x, e.z), e.z); if (it) burns.set(it.key, { left: BURN.for, next: BURN.from }); }
        else if (e.type === 'fizz') { const road = ground(e.x, e.z); fire.burst(fizzle(fire.random), e.x, road + .8, e.z, road); }
      }
    },
    /** One drawn frame, after the cars have their places. `alpha`: how far it is from the last tick to the next. */
    frame(race, alpha, dt) {
      const { rocket: { list, loaded, load }, course: { route } } = race; fire.step(dt);
      let n = 0; const puffs = [];
      // In the tube: the next one slides in from behind when it is loaded.
      slid = loaded ? Math.min(1, slid + dt / .22) : 0;
      if (loaded) { body.updateWorldMatrix(true, false); const back = (1 - slid) * (1 - slid) * .9; m.multiplyMatrices(body.matrixWorld, own.copy(seat).multiply(pose(0, 0, .08 + back))); mesh.setMatrixAt(n++, m); }
      list.slice(0, POOL - 1).forEach((it, i) => {
        const s = it.was[0] + (it.s - it.was[0]) * alpha, d = it.was[1] + (it.d - it.was[1]) * alpha, { x, z, heading } = route.at(s, d), next = route.at(s + 2, d), low = ground(x, z), to = race.rivals.find(({ key }) => key === it.key), gap = to ? to.d.progress.s - s : 99;
        const y = low + ROCKET.low + (TUBE.y - ROCKET.low) * Math.exp(-it.t * 5) + (ROCKET.high - ROCKET.low) * ease(it.t / ROCKET.climb) * ease(gap / ROCKET.dive), was = heights.get(it.id) ?? { s, y }, rise = s > was.s ? (y - was.y) / (s - was.s) : 0; heights.set(it.id, { s, y });
        const way = heading + Math.atan2(it.side, 100), large = 1 + (ROCKET.large - 1) * Math.min(1, it.t / .25), beat = .88 + .24 * fire.random();
        turn.set(Math.atan(rise), -way, it.t * 7); mesh.setMatrixAt(n++, m.compose(p.set(x, y, z), q.setFromEuler(turn), size.setScalar(large)));
        const tail = ROCKET.long / 2 * large; fire.lamp(i, x - Math.sin(way) * tail, y, z + Math.cos(way) * tail, beat);
        const trail = trails.get(it.id) ?? { s: s - .5 }; trails.set(it.id, trail);
        for (; trail.s < s - tail; trail.s += EACH) { const at = route.at(trail.s, d), r = fire.random(); puffs.push({ x: at.x, z: at.z, y: y - low - .2, r }); }
      });
      for (let i = list.length; i < POOL - 1; i++) fire.dark(i);
      for (const id of trails.keys()) if (!list.some((it) => it.id === id)) { trails.delete(id); heights.delete(id); }
      if (puffs.length) smoke(puffs);
      // The car that was hit burns while it flies.
      for (const [key, it] of burns) {
        const rival = race.rivals.find((r) => r.key === key); it.left -= dt; it.next -= dt; if (!rival || it.left <= 0) { burns.delete(key); continue; }
        if (it.next <= 0) { it.next = BURN.each; const { x, y, z } = rival.d.car; fire.burst(burning(fire.random, speedOf(rival.d.car)), x, y, z, ground(x, z)); }
      }
      mesh.count = n; mesh.visible = n > 0; if (n || had) mesh.instanceMatrix.needsUpdate = true; had = n;
      fire.show(); return load;
    },
    /** A new race. */
    clear() { fire.clear(); trails.clear(); heights.clear(); burns.clear(); slid = 0; mesh.count = 0; mesh.visible = false; },
  };
}
