// What the tires and the exhaust leave behind: smoke and rubber in a drift, a flame while a boost fires. Three draws with
// a fixed number of pieces, made before the race. Where a puff or a mark goes is the full game's own (tyre-smoke.mjs,
// skid-marks.mjs); only the drawing is lighter.
import * as T from 'three';
import { createSmoke, emitTyres, look, stepSmoke, stopTyres } from '../race/tyre-smoke.mjs';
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
  Object.assign(mesh, { name: 'phone:marks', count: 0, frustumCulled: false, renderOrder: 4 });
  scene.add(mesh);
  return { mesh, age, now };
}

/** Two flames behind the exhausts, in the car's own space. */
function flameDraw(chassis) {
  const one = (x) => { const cone = new T.ConeGeometry(.085, 1.15, 10, 1, true).translate(0, .575, 0).rotateX(Math.PI / 2); return cone.translate(x, .36, 2.22); };
  const [a, b] = [one(-.12), one(.12)], geometry = new T.BufferGeometry(), join = (key, size) => new T.BufferAttribute(new Float32Array([...a.attributes[key].array, ...b.attributes[key].array]), size);
  geometry.setAttribute('position', join('position', 3)); geometry.setAttribute('uv', join('uv', 2));
  geometry.setIndex([...a.index.array, ...Array.from(b.index.array, (i) => i + a.attributes.position.count)]);
  const material = new T.ShaderMaterial({
    name: 'phone:flame', transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { now: { value: 0 }, power: { value: 0 } },
    vertexShader: 'uniform float power; varying float vAlong; void main() { vAlong = uv.y; vec3 p = position; p.z = 2.22 + ( p.z - 2.22 ) * ( .35 + .65 * power ); gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1. ); }',
    fragmentShader: 'uniform float now, power; varying float vAlong; void main() { float knots = .74 + .26 * sin( vAlong * 24. - now * 41. ); float a = pow( 1. - vAlong, 1.6 ) * knots * power; gl_FragColor = vec4( mix( vec3( 1., .94, .82 ), vec3( .20, .52, 1. ), smoothstep( 0., .45, vAlong ) ) * a * 1.5, 1. ); }',
  });
  const mesh = new T.Mesh(geometry, material);
  Object.assign(mesh, { name: 'phone:flame', visible: false, renderOrder: 8, frustumCulled: false });
  chassis.add(mesh);
  return mesh;
}

/** The drawn road lies this much (m) over the driven one, where the marks and the foot of the smoke are. */
const ROAD = .2;

/** The effects of the player's car. chassis: the drawn car; ground(x, z): the driven road's height. */
export function createEffects(scene, chassis, ground) {
  const smoke = createSmoke(11), skids = createSkids(), puffs = smokeDraw(scene), marks = markDraw(scene), flame = flameDraw(chassis);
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
    /** A new race: a clean road. */
    clear() { smoke.list.length = 0; stopTyres(smoke, 'player'); skids.last.clear(); marks.mesh.count = 0; next = 0; power = 0; },
  };
}
