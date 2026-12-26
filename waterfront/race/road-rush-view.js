// Draws the streaks of the road that rushes past (road-rush.mjs): flat strips on the street, one draw call, made at the first fast drive.
import * as T from 'three';
import { ROAD_RUSH, createRoadRush, rushAt, stepRoadRush } from './road-rush.mjs';

export function createRoadRushView(scene, ground) {
  const state = createRoadRush(), way = { x: 0, z: -1 };
  let mesh = null, places = null, level = 0;
  function make() {
    const n = state.marks.length, geo = new T.InstancedBufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array([-.5, 0, 0, .5, 0, 0, -.5, 0, 1, .5, 0, 1]), 3));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    places = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4); places.setUsage(T.DynamicDrawUsage);
    geo.setAttribute('place', places); geo.instanceCount = n;
    const mat = new T.ShaderMaterial({
      uniforms: { uWay: { value: new T.Vector2() }, uCar: { value: new T.Vector2() }, uLong: { value: 0 }, uLevel: { value: 0 }, uLight: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 place; uniform vec2 uWay, uCar; uniform float uLong; varying float vA; varying float vEnd; varying float vTone;
        void main() {
          float w = 0.028 * place.w, l = uLong * (0.6 + 0.6 * place.w);
          vec2 p = place.xz + vec2(-uWay.y, uWay.x) * position.x * w + uWay * (position.z - 0.5) * l;
          float a = dot(place.xz - uCar, uWay);
          vA = smoothstep(${ROAD_RUSH.ahead.toFixed(1)}, ${(ROAD_RUSH.ahead * .45).toFixed(1)}, a); vEnd = position.z; vTone = fract(place.w * 7.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x, place.y + ${ROAD_RUSH.up}, p.y, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLevel, uLight; varying float vA, vEnd, vTone;
        void main() { float e = vEnd * (1.0 - vEnd) * 4.0; gl_FragColor = vec4(vec3(vTone > 0.35 ? 0.86 * uLight : 0.03), vA * e * uLevel); }`,
      transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    mesh = new T.Mesh(geo, mat);
    mesh.name = 'race:road-rush'; mesh.frustumCulled = false; mesh.visible = false; mesh.castShadow = mesh.receiveShadow = false;
    scene.add(mesh);
  }
  const moved = (i, m) => { places.setXYZW(i, m.x, m.y, m.z, m.size); places.needsUpdate = true; };
  return {
    /** Each drawn frame: the player's car as drawn (null on foot), how much of it is wanted (0 to 1), `night` 0 to 1. */
    frame(dt, car, share = 1, night = 0) {
      const f = car ? { x: Math.sin(car.heading), z: -Math.cos(car.heading) } : null, side = car?.lateral ?? 0, v = car ? Math.hypot(car.speed, side) : 0;
      const want = car && car.grounded !== false && car.speed > 0 ? rushAt(v) * share : 0;
      level += (want - level) * (1 - Math.exp(-dt * 6));
      if (level < .01 && want === 0) { if (mesh) mesh.visible = false; state.fresh = true; return; }
      if (!car || v < 5) return;
      if (!mesh) make();
      way.x = (f.x * car.speed - f.z * side) / v; way.z = (f.z * car.speed + f.x * side) / v;
      stepRoadRush(state, car, way, ground, moved);
      const u = mesh.material.uniforms;
      u.uWay.value.set(way.x, way.z); u.uCar.value.set(car.x, car.z); u.uLong.value = v * ROAD_RUSH.shutter; u.uLevel.value = level * ROAD_RUSH.most; u.uLight.value = 1 - .55 * night;
      mesh.visible = true;
    },
    info: () => ({ level, made: Boolean(mesh) }),
  };
}
