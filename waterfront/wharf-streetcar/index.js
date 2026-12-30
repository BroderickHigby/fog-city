// F-line streetcars on the Fisherman's Wharf loop (site.mjs): rails in the right-hand lane of Jefferson, Jones,
// Beach and one block of Powell, and two historic PCC cars (../streetcar/model.js, Muni green and cream) running
// the loop, stopping at the real stops. main.js:
//   const wharfCars = createWharfStreetcars(scene, { ground: terrainGround, quality });
//   step():  obstacles ...wharfCars.nearby(point)   traffic yields to wharfCars.yieldPoints()
//            wharfCars.update({ dt, vehicles, people })
//   frame(): wharfCars.view(camera)
// The service always runs (two cars, a few microseconds a tick). Nothing is built or drawn farther than WAKE_M
// from the loop. Near it: rails (one mesh) and the cars (four instanced meshes, plus doors and signs).
import * as T from 'three';
import { BOX, WAKE_M, HIDE_M, SERVICE, CARS } from './site.mjs';
import { buildLoop, pathAt, nearest } from './route.mjs';
import { initialState, stepService, carPose, HALF, HW } from './service.mjs';
import { SPEC } from '../streetcar/layout.mjs';
import { buildCarParts, signTexture, DOORS } from '../streetcar/model.js';
import { wireLine, poleCircles } from '../streetcar/overhead.mjs';
import { overheadGeometry } from '../streetcar/overhead-view.js';
import OVERHEAD_POLES from './overhead.json' with { type: 'json' }; // (make-overhead.mjs)

/** The overhead poles, baked by make-overhead.mjs: { s, x, z, u, hx, hz }. */
export const POLES = OVERHEAD_POLES.poles.map(([s, x, z, u, hx, hz]) => ({ s, x, z, u, hx, hz }));

// The drawn asphalt sits 0.15-0.2 m over the ground function: rails go just under the lane paint, as on Market St.
export const RAIL_LIFT = 0.272;
const GAUGE = SPEC.gauge / 2;

export function boxDistance(x, z) {
  const [x0, z0, x1, z1] = BOX;
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}

/** Rails and a darker trackway band along the loop, as flat triangles at the road's height. */
export function railGeometry(path, ground) {
  const pos = [], col = [];
  const band = [0.2, 0.2, 0.21], steel = [0.45, 0.44, 0.42];
  const strip = (u0, u1, lift, c) => {
    const n = path.pts.length;
    for (let k = 0; k < n; k += 4) {
      const a = pathAt(path, path.s[k]), b = pathAt(path, path.s[k] + path.step * 4);
      const P = (p, u) => { const x = p.x - p.tz * u, z = p.z + p.tx * u; return [x, ground(x, z) + RAIL_LIFT + lift, z]; };
      const q = [P(a, u0), P(a, u1), P(b, u1), P(b, u0)];
      for (const i of [0, 1, 2, 0, 2, 3]) /* wound to face up, so it is not culled from above */ { pos.push(...q[i]); col.push(...c); }
    }
  };
  strip(-1.05, 1.05, -0.003, band);
  for (const s of [-1, 1]) strip(s * GAUGE - 0.045, s * GAUGE + 0.045, 0.004, steel);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

export function createWharfStreetcars(scene, { ground, quality = 'high' } = {}) {
  const path = buildLoop();
  const railTop = (x, z) => ground(x, z) + RAIL_LIFT;
  let state = initialState(path, CARS), hold = null, viewer = null, frozen = false;
  const group = new T.Group(); group.name = 'Wharf F-line streetcars'; group.visible = false;
  scene.add(group);
  let built = null, triangles = 0;

  function build() {
    const high = quality !== 'low';
    const rails = new T.Mesh(railGeometry(path, ground), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    rails.name = 'wharf-streetcar-rails'; rails.receiveShadow = high; rails.matrixAutoUpdate = false;
    group.add(rails);
    const track = { length: path.length, at: (s) => pathAt(path, s) };
    const overhead = new T.Mesh(overheadGeometry(POLES, wireLine(track, { closed: true }), { base: ground, railTop }), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }));
    overhead.name = 'wharf-streetcar-overhead'; overhead.castShadow = high; overhead.matrixAutoUpdate = false;
    group.add(overhead);
    const parts = buildCarParts(), n = state.cars.length;
    const inst = (mesh, material, count, shadow) => {
      const m = new T.InstancedMesh(mesh.geometry(), material, count);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadow && high; m.receiveShadow = high;
      group.add(m); return m;
    };
    const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.08 });
    const meshes = {
      body: inst(parts.paint, paint, n, true),
      glass: inst(parts.glass, new T.MeshStandardMaterial({ color: '#4d6168', roughness: 0.06, metalness: 0.25, transparent: true, opacity: 0.55, depthWrite: false, side: T.DoubleSide }), n, false),
      metal: inst(parts.metal, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.55 }), n, true),
      lights: inst(parts.lights, new T.MeshBasicMaterial({ vertexColors: true }), n, false),
      doors: inst(parts.door, paint, n * DOORS.length * 2, true),
    };
    meshes.glass.renderOrder = 2;
    const sign = new T.InstancedMesh(new T.PlaneGeometry(...parts.signSize), new T.MeshBasicMaterial(typeof document === 'undefined' ? { color: 0x0d0d0c } : { map: signTexture('F', 'Fisherman\u2019s Wharf') }), n * 2);
    sign.frustumCulled = false; group.add(sign);
    triangles = (rails.geometry.getAttribute('position').count + overhead.geometry.getAttribute('position').count) / 3 + n * ([parts.paint, parts.glass, parts.metal, parts.lights].reduce((s, m) => s + m.triangles, 0) + parts.door.triangles * DOORS.length * 2);
    built = { meshes, sign, parts };
  }

  const carMatrix = new T.Matrix4(), local = new T.Matrix4(), tmp = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ'), pos = new T.Vector3(), one = new T.Vector3(1, 1, 1);
  function draw() {
    const { meshes, sign, parts } = built;
    state.cars.forEach((car, i) => {
      if (car.away) { // off the street while a race holds it: folded away out of sight
        carMatrix.makeScale(0, 0, 0);
        for (const k of ['body', 'glass', 'metal', 'lights']) meshes[k].setMatrixAt(i, carMatrix);
        for (let k = 0; k < DOORS.length * 2; k++) meshes.doors.setMatrixAt(i * DOORS.length * 2 + k, carMatrix);
        for (const j of [0, 1]) sign.setMatrixAt(i * 2 + j, carMatrix);
        return;
      }
      const p = carPose(path, car, railTop);
      e.set(p.pitch, -p.heading, 0, 'YXZ'); q.setFromEuler(e); pos.set(p.x, p.y, p.z);
      carMatrix.compose(pos, q, one);
      for (const k of ['body', 'glass', 'metal', 'lights']) meshes[k].setMatrixAt(i, carMatrix);
      // doors open on the right of travel (the kerb side): the model's +x side faces right when it runs toward +z
      const open = car.mode === 'dwell' ? car.door : 0;
      DOORS.forEach(([z0, z1, side], k) => {
        const angle = (side > 0 ? open : 0) * 1.45;
        for (const leaf of [0, 1]) {
          const turn = side > 0 ? (leaf ? Math.PI + angle : -angle) : leaf ? Math.PI - angle : angle;
          local.makeRotationY(turn).setPosition(side * (HW - 0.02), 0, leaf ? z1 : z0);
          meshes.doors.setMatrixAt((i * DOORS.length + k) * 2 + leaf, tmp.multiplyMatrices(carMatrix, local));
        }
      });
      for (const [j, end] of [-1, 1].entries()) {
        local.makeRotationY(end < 0 ? Math.PI : 0).setPosition(0, parts.signY, end * parts.signZ);
        sign.setMatrixAt(i * 2 + j, tmp.multiplyMatrices(carMatrix, local));
      }
    });
    for (const m of Object.values(meshes)) m.instanceMatrix.needsUpdate = true;
    sign.instanceMatrix.needsUpdate = true;
  }

  /** Each car as an ImpactBody for the cab's step: ten circles along its body. Rails hold it: it is not pushed. */
  function bodies() {
    return state.cars.filter((car) => !car.away).map((car) => {
      const p = carPose(path, car, railTop);
      const body = { key: car.id, mass: SPEC.car.mass, x: p.x, z: p.z, vx: p.tx * car.v, vz: p.tz * car.v, box: { heading: p.heading, hl: HALF, hw: HW }, y: p.y, kind: 'streetcar', height: SPEC.car.height };
      return { p, body };
    });
  }

  const api = {
    path,
    get state() { return state; },
    nearby(point) {
      if (boxDistance(point.x, point.z) > 60) return [];
      const out = poleCircles(POLES, point);
      for (const { p, body } of bodies()) {
        if (Math.hypot(point.x - p.x, point.z - p.z) > 40) continue;
        const span = HALF - HW;
        for (let i = 0; i < 10; i++) { const o = -span + (2 * span * i) / 9; out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: HW, person: false, body }); }
      }
      return out;
    },
    /** Points along each car that traffic gives way to (as the cable cars' yieldPoints). */
    yieldPoints() {
      const out = [];
      for (const { p } of bodies()) for (let o = -HALF; o <= HALF + 4; o += 3) out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: 1.4, streetcar: true });
      return out;
    },
    setHold(fn) { hold = typeof fn === 'function' ? fn : null; },
    /** One fixed tick. vehicles: [{ state: { x, z } }] or [{ x, z }]; people: [{ x, z }]. */
    update({ dt = 1 / 60, vehicles = [], people = [] } = {}) {
      const obstacles = [];
      for (const v of vehicles) { const s = v.state ?? v; if (s && Number.isFinite(s.x) && boxDistance(s.x, s.z) < 30) obstacles.push({ x: s.x, z: s.z, r: 1.0 }); }
      for (const p of people) if (p && boxDistance(p.x, p.z) < 30) obstacles.push({ x: p.x, z: p.z, r: 0.35 });
      if (frozen) return;
      state = stepService(path, state, { dt, obstacles, held: hold });
    },
    view(camera) {
      const c = camera.position, d = boxDistance(c.x, c.z);
      viewer = { x: c.x, z: c.z, d };
      if (!built && d < WAKE_M) build();
      if (!built) return;
      group.visible = d < HIDE_M;
      if (group.visible) draw();
    },
    /** Nearest point of the rails to (x, z): for tests and sounds. */
    trackDistance(x, z) { return nearest(path, x, z).dist; },
    reset() { if (!frozen) state = initialState(path, CARS); },
    /** ?perf captures: put the cars at these arc lengths and hold them there. */
    place(list) { frozen = true; state = { ...state, cars: state.cars.map((c, i) => ({ ...c, s: list[i] ?? c.s, v: 0, mode: 'run' })) }; },
    info() { return { built: Boolean(built), visible: group.visible, triangles, length: path.length, cars: state.cars.map((c) => ({ id: c.id, s: +c.s.toFixed(1), v: +c.v.toFixed(2), mode: c.mode })), stops: path.stops.map((s) => s.id), viewer }; },
  };
  if (typeof window !== 'undefined') window.__wharfStreetcars = api;
  return api;
}
export { SERVICE };
