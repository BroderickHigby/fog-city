// What the tires and the exhaust leave behind: smoke and rubber in a drift, a flame while a boost fires. Three draws with
// a fixed number of pieces, made before the race. Where a puff or a mark goes is the full game's own (tyre-smoke.mjs,
// skid-marks.mjs); only the drawing is lighter.
import * as T from 'three';
import { createSmoke, emitTyres, look, push, stepSmoke, stopTyres } from '../race/tyre-smoke.mjs';
import { shapesTexture } from '../race/tyre-smoke-view.js';
import { createSkids, layMarks, SKID } from '../drift-visuals/skid-marks.mjs';
import { markTexture } from '../drift-visuals/skid-marks-view.js';

const PUFFS = 220, MARKS = 700;

const FOG = { head: '#include <common>\n#include <fog_pars_vertex>', at: '#include <fog_vertex>' };
const SMOKE_VERTEX = /* glsl */ `${FOG.head}
attribute vec4 place; attribute vec4 how; varying vec2 vShape; varying float vAlpha; varying float vHigh;
void main() {
  vec2 corner = uv - .5; float turn = how.w, c = cos( turn ), s = sin( turn );
  vShape = ( vec2( mod( how.z, 2. ), floor( how.z * .5 ) ) + uv ) * .5; vAlpha = how.y; vHigh = uv.y;
  vec4 mvPosition = viewMatrix * vec4( place.xyz, 1. );
  mvPosition.xy += mat2( c, s, - s, c ) * corner * vec2( how.x, place.w );
  gl_Position = projectionMatrix * mvPosition;
  ${FOG.at}
}`;
const SMOKE_FRAGMENT = /* glsl */ `#include <common>
#include <fog_pars_fragment>
uniform sampler2D map; varying vec2 vShape; varying float vAlpha; varying float vHigh;
void main() {
  float a = texture2D( map, vShape ).a * vAlpha; if ( a < .004 ) discard;
  gl_FragColor = vec4( mix( vec3( .50, .51, .53 ), vec3( .92, .92, .90 ), vHigh ), a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

function smokeDraw(scene) {
  const plane = new T.PlaneGeometry(1, 1), geometry = new T.InstancedBufferGeometry();
  geometry.index = plane.index; geometry.setAttribute('position', plane.attributes.position); geometry.setAttribute('uv', plane.attributes.uv);
  const place = new T.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(T.DynamicDrawUsage), how = new T.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('place', place); geometry.setAttribute('how', how); geometry.instanceCount = 0;
  const material = new T.ShaderMaterial({ name: 'phone:smoke', vertexShader: SMOKE_VERTEX, fragmentShader: SMOKE_FRAGMENT, transparent: true, depthWrite: false, fog: true, uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), map: { value: shapesTexture() } } });
  const mesh = new T.Mesh(geometry, material);
  Object.assign(mesh, { name: 'phone:smoke', frustumCulled: false, renderOrder: 7, matrixAutoUpdate: false });
  scene.add(mesh);
  return { mesh, place, how, geometry };
}

function markDraw(scene) {
  const geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), age = new T.InstancedBufferAttribute(new Float32Array(MARKS * 2), 2).setUsage(T.DynamicDrawUsage), now = { value: 0 };
  geometry.setAttribute('age', age);
  const material = new T.MeshBasicMaterial({ name: 'phone:marks', color: '#0b0b0c', map: markTexture(), side: T.DoubleSide, transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -10 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcNow = now;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 age; uniform float fcNow; varying float vLeft;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLeft = age.y * ( 1. - smoothstep( ${SKID.hold.toFixed(1)}, ${SKID.life.toFixed(1)}, fcNow - age.x ) );`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLeft;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vLeft;');
  };
  material.customProgramCacheKey = () => 'phone-marks:1';
  const mesh = new T.InstancedMesh(geometry, material, MARKS);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  Object.assign(mesh, { name: 'phone:marks', count: 0, frustumCulled: false, renderOrder: 4.5 });
  scene.add(mesh);
  return { mesh, age, now };
}

/** Where the car's two exhausts end, in its body's own space (m). */
const PIPES = Object.freeze({ x: [-.12, .12], y: .36, z: 2.24 });
/** The flame behind a pipe is a row of soft discs that face the camera: how far behind it (m), how wide (m), how blue. */
const GLOW = Object.freeze([[0, .32, 0], [.06, .33, .15], [.13, .32, .35], [.21, .30, .6], [.30, .27, .8], [.40, .24, .95], [.51, .20, 1], [.63, .16, 1], [.76, .11, 1]]);

/** The boost's two flames, in the space of the car's body: they lean with it. */
function flameDraw(body) {
  const at = [], corner = [], index = [];
  for (const x of PIPES.x) for (const [back, wide, blue] of GLOW) {
    const n = at.length / 4;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { at.push(x, back, wide, blue); corner.push(u, v); }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const geometry = new T.BufferGeometry().setIndex(index);
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(at.length / 4 * 3), 3)); // (three wants one; the shader places the corners)
  geometry.setAttribute('at', new T.BufferAttribute(new Float32Array(at), 4)); geometry.setAttribute('corner', new T.BufferAttribute(new Float32Array(corner), 2));
  const material = new T.ShaderMaterial({
    name: 'phone:flame', transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { now: { value: 0 }, power: { value: 0 } },
    vertexShader: `attribute vec4 at; attribute vec2 corner; uniform float now, power; varying vec2 vCorner; varying float vBlue;
void main() {
  vCorner = corner; vBlue = at.w;
  float beat = 1. + .16 * sin( now * 61. + at.y * 19. + at.x * 40. );
  vec4 seen = modelViewMatrix * vec4( at.x, ${PIPES.y.toFixed(2)}, ${PIPES.z.toFixed(2)} + at.y * ( .3 + .7 * power ) * beat, 1. );
  seen.xy += corner * at.z * .5 * ( .55 + .45 * power ) * beat; gl_Position = projectionMatrix * seen;
}`,
    fragmentShader: `uniform float power; varying vec2 vCorner; varying float vBlue;
void main() {
  float r = length( vCorner ); if ( r > 1. ) discard;
  float soft = ( 1. - r ) * ( 1. - r ), core = smoothstep( .55, 0., r );
  vec3 color = mix( vec3( 1., .62, .26 ), vec3( .16, .42, 1. ), vBlue ) * soft + vec3( 1., .95, .86 ) * core * ( 1. - .8 * vBlue );
  gl_FragColor = vec4( color * power * .72, 1. );
}`,
  });
  const mesh = new T.Mesh(geometry, material);
  Object.assign(mesh, { name: 'phone:flame', visible: false, renderOrder: 8, frustumCulled: false });
  body.add(mesh);
  return mesh;
}

/** The drawn road lies this much (m) over the driven one, where the marks and the foot of the smoke are. */
const ROAD = .2;

/** The effects of the player's car. body: the drawn car's body; ground(x, z): the driven road's height. */
export function createEffects(scene, body, ground) {
  const smoke = createSmoke(11), skids = createSkids(), puffs = smokeDraw(scene), marks = markDraw(scene), flame = flameDraw(body);
  const matrix = new T.Matrix4(), along = new T.Vector3(), up = new T.Vector3(), side = new T.Vector3();
  const road = (x, z) => ground(x, z) + ROAD, mark = (x, z) => ground(x, z) + ROAD + .03 - SKID.lift;
  let next = 0, clock = 0, power = 0;
  function lay(m) {
    along.set(m.ax, m.ay, m.az); side.set(-m.az, 0, m.ax).normalize(); up.crossVectors(side, along).normalize(); if (up.y < 0) up.negate();
    const e = matrix.elements;
    e[0] = side.x * m.width; e[1] = side.y * m.width; e[2] = side.z * m.width; e[3] = 0; e[4] = up.x; e[5] = up.y; e[6] = up.z; e[7] = 0;
    e[8] = along.x * m.len; e[9] = along.y * m.len; e[10] = along.z * m.len; e[11] = 0; e[12] = m.x; e[13] = m.y; e[14] = m.z; e[15] = 1;
    marks.mesh.setMatrixAt(next, matrix); marks.age.setXY(next, m.born, m.strength);
    next = (next + 1) % MARKS; marks.mesh.count = Math.max(marks.mesh.count, next || MARKS);
  }
  return {
    /** One drawn frame. car: { x, y, z, heading, speed, lateral }. */
    update(car, { drifting, boosting, dt, camera }) {
      clock += dt;
      if (drifting) emitTyres(smoke, 'player', car, { smoking: true, ground: road, dt }); else stopTyres(smoke, 'player');
      while (smoke.list.length > PUFFS) smoke.list.shift();
      stepSmoke(smoke, dt);
      const fresh = layMarks(skids, 'player', car, { drifting, now: clock, ground: mark });
      for (const m of fresh) lay(m);
      if (fresh.length) { marks.mesh.instanceMatrix.needsUpdate = true; marks.age.needsUpdate = true; }
      marks.now.value = clock;
      const { position } = camera;
      // (the farthest puff first)
      const list = smoke.list.map((p) => [(p.x - position.x) ** 2 + (p.z - position.z) ** 2, p]).sort((a, b) => b[0] - a[0]);
      list.forEach(([far, p], i) => {
        const at = look(p), near = Math.min(1, Math.max(0, (Math.sqrt(far) - 1.5) / 5));
        puffs.place.setXYZW(i, p.x, p.floor + at.mid, p.z, at.size);
        puffs.how.setXYZW(i, at.width * (p.flip ? -1 : 1), at.alpha * near, p.shape, (p.rot ?? 0) * .15);
      });
      puffs.geometry.instanceCount = list.length; puffs.mesh.visible = list.length > 0;
      if (list.length) puffs.place.needsUpdate = puffs.how.needsUpdate = true;
      power += ((boosting ? 1 : 0) - power) * (1 - Math.exp(-dt * 14));
      flame.visible = power > .03; flame.material.uniforms.power.value = power; flame.material.uniforms.now.value = clock;
    },
    /** What a hit raises (crash.mjs): [{ x, y, z, vx, vz, r }], y over the road, r: a number of its own from 0 to 1. */
    dust(list) {
      for (const { x, y, z, vx, vz, r } of list) push(smoke, { kind: 'smoke', owner: 'crash', x, z, floor: road(x, z), y, vx, vz, vy: .5 + r, rot: r * 6.28, spin: r - .5, up: .1 + .3 * r, lift: .3 + .5 * r, age: 0, life: .9 + 1.1 * r, s0: .35 + .3 * r, s1: 1.5 + 1.3 * r, tau: .28,
        a0: .42, hole: .6 + .4 * r, shape: Math.floor(r * 3.99), flip: r > .5, aspect: .9 + .5 * r, dirx: 0, dirz: 0 });
    },
    /** The smoke behind a rocket (rocket-view.js): [{ x, z, y, r }], y over the road, r: a number of its own from 0 to 1. It is thin, so that one sees the road. */
    trail(list) {
      for (const { x, y, z, r } of list) smoke.list.push({ kind: 'smoke', owner: 'rocket', x: x + (r - .5) * .2, z: z + (r * 7 % 1 - .5) * .2, floor: road(x, z), y: y + (r * 3 % 1 - .5) * .15, vx: 0, vz: 0, vy: .3 + .4 * r, rot: r * 6.28, spin: r - .5, up: .25, lift: 0, age: 0, life: .6 + .5 * r, s0: .34 + .15 * r, s1: 1.2 + .8 * r, tau: .35,
        a0: .85, hole: 1, shape: Math.floor(r * 3.99), flip: r > .5, aspect: .9 + .3 * r, dirx: 0, dirz: 0 });
    },
    /** A new race: a clean road. */
    clear() { smoke.list.length = 0; stopTyres(smoke, 'player'); skids.last.clear(); marks.mesh.count = 0; next = 0; power = 0; },
  };
}
