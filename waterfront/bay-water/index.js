// The Bay: water detail, surf line, boats and wakes.
//
// waterfront/art/water.js calls bayWaterUniforms() for its material and attachBayWater(mesh,
// uniforms) once. Nothing else is needed: on the water's first render the boats join the scene,
// and each render after that moves them and feeds their wakes to the water shader.
//   ?bayBoats=0   no boats (the water detail stays)
//   ?bayWater=0   the Bay as before this module (no detail, no surf, no boats)
//   ?bayTime=120 pins the boats' clock (seconds), for pictures
//   window.__bayWater.info()  boats, triangles, time; .setTime(seconds) pins the clock (pictures)
import * as T from 'three';
import { BAY_BOATS } from './shader.js';
import { createBoats } from './boats.js';
import { SHORE_FIELD } from './shore-field.js';

const shoreUrl = new URL('./shore-distance.png', import.meta.url).href;

function param(name) {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get(name); } catch { return null; }
}

export const bayEnabled = () => param('bayWater') !== '0';

function shoreTexture() {
  if (typeof document === 'undefined') { // Node specs: open water everywhere
    const t = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    t.needsUpdate = true;
    t.userData.ready = true;
    return t;
  }
  const t = new T.TextureLoader().load(shoreUrl);
  t.onUpdate = () => { t.userData.ready = true; };
  t.flipY = false; // the bake puts row 0 at the north edge; the shader reads v = (z - z0) / size
  t.colorSpace = T.NoColorSpace;
  t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.magFilter = T.LinearFilter;
  t.anisotropy = 4;
  return t;
}

/** The uniforms the water shader's bay code reads (shared objects). */
export function bayWaterUniforms() {
  const on = bayEnabled(), shore = shoreTexture();
  return {
    tShore: { value: shore },
    uShoreField: { value: new T.Vector4(SHORE_FIELD.x0, SHORE_FIELD.z0, SHORE_FIELD.size, SHORE_FIELD.dmax) },
    uBayDrift: { value: new T.Vector4() },
    uBayTime: { value: new T.Vector2() },
    // (an empty shore picture reads as "0 m from land" everywhere: until it is on the GPU the whole Bay was white surf)
    uBayMix: { value: on && shore.userData.ready ? 1 : 0 },
    uBoatA: { value: Array.from({ length: BAY_BOATS }, () => new T.Vector4()) },
    uBoatB: { value: Array.from({ length: BAY_BOATS }, () => new T.Vector4()) },
  };
}

const mod1 = (x) => ((x % 1) + 1) % 1;

/** Drive the bay uniforms and the boats from the water mesh's own render callback. */
export function attachBayWater(mesh, uniforms) {
  if (!bayEnabled()) return null;
  const withBoats = param('bayBoats') !== '0';
  const boats = withBoats ? createBoats() : null;
  let added = false, last = -1, clockStart = null;
  let pinned = Number.isFinite(Number(param('bayTime'))) && param('bayTime') !== null ? Number(param('bayTime')) : null;
  const others = [];       // other moving boats in the scene (the ferries module's catamarans)
  const tracked = new Map();
  const sun = new T.Vector3();

  function seconds() {
    if (pinned !== null) return pinned;
    const now = (globalThis.performance?.now?.() ?? Date.now()) / 1000;
    if (clockStart === null) clockStart = now;
    return now - clockStart;
  }

  function wakesFrom(states, t, dt) {
    const A = uniforms.uBoatA.value, B = uniforms.uBoatB.value;
    let n = 0;
    for (const s of states) {
      if (n >= BAY_BOATS) break;
      A[n].set(s.x, s.z, Math.sin(s.heading), -Math.cos(s.heading));
      B[n].set(s.length, s.speed, s.beam, s.wake);
      n++;
    }
    for (const o of others) {
      if (n >= BAY_BOATS) break;
      const prev = tracked.get(o);
      const x = o.matrixWorld.elements[12], z = o.matrixWorld.elements[14];
      tracked.set(o, { x, z, v: prev && dt > 0 ? prev.v * 0.8 + 0.2 * Math.hypot(x - prev.x, z - prev.z) / dt : 0 });
      const v = tracked.get(o).v;
      if (!o.visible || v < 0.4 || v > 30) continue;
      const fx = -o.matrixWorld.elements[8], fz = -o.matrixWorld.elements[10], fl = Math.hypot(fx, fz) || 1;
      A[n].set(x, z, fx / fl, fz / fl);
      B[n].set(41, v, 11.4, 1);
      n++;
    }
    for (; n < BAY_BOATS; n++) B[n].w = 0;
  }

  const previous = mesh.onBeforeRender;
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    previous?.call(this, renderer, scene, camera, geometry, material, group);
    if (!added && scene?.isScene) {
      added = true;
      if (boats) scene.add(boats.group);
      scene.traverse((o) => { if (o.name === 'Bay passenger catamaran' && !o.isInstancedMesh) others.push(o); });
    }
    const t = seconds();
    if (Math.abs(t - last) < 1e-4) return; // reflection and main passes in the same frame
    const dt = last < 0 ? 0 : Math.min(0.5, Math.max(0, t - last));
    last = t;
    if (uniforms.uBayMix.value < 1 && uniforms.tShore.value.userData.ready) uniforms.uBayMix.value = Math.min(1, uniforms.uBayMix.value + dt);
    uniforms.uBayTime.value.set(t, 0);
    // macro fields drift east-south-east with the westerly (m/s over the tile size)
    uniforms.uBayDrift.value.set(mod1(-t * 0.9 / 1730), mod1(-t * 0.25 / 1730), mod1(-t * 1.4 / 610), mod1(-t * 0.5 / 610));
    sun.copy(uniforms.uSunDir?.value ?? sun.set(0, 1, 0));
    const night = T.MathUtils.clamp((0.06 - sun.y) / 0.1, 0, 1);
    const states = boats ? boats.update(t, night, camera?.position) : [];
    wakesFrom(states, t, dt);
  };

  const api = {
    info: () => ({ boats: boats?.states.map((s) => ({ ...s })) ?? [], triangles: boats?.triangles ?? 0,
      others: others.length, time: seconds(), added }),
    setTime: (t) => { pinned = Number.isFinite(t) ? t : null; },
  };
  if (typeof window !== 'undefined') window.__bayWater = api;
  return api;
}
