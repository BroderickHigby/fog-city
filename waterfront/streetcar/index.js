// F line streetcars in front of the Ferry Building: track, overhead line, two double-ended
// cars and their deterministic service. See README.md for the API, sources and limits.
//
//   const streetcars=createStreetcars(scene,{world,roads,muni,quality});
//   step():   obstacles ...streetcars.nearby(car)   then   streetcars.update(contacts,car,traffic.vehicles)
//   frame():  streetcars.view(car)   then, after publishRiders(...):   streetcars.passengers(transitPeople, camera)
//   restart:  streetcars.reset()
// The passenger cabin (floor, step wells, seats, rails and the riders inside) is cabin/.
import * as T from 'three';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { buildAlignment, frameLocal } from './alignment.mjs';
import { LAYOUT, SPEC } from './layout.mjs';
import {
  CAB_KEY,
  initialState,
  stepStreetcars,
  carPose,
  vehicleBox,
  serviceInfo,
  nearbyBodies,
  personBox,
} from './service.mjs';
import { bellsOf } from './bell.mjs';
import { buildCarParts, signTexture, DOORS } from './model.js';
import { paveTrackway } from './cobbles.mjs';
import { buildTrackGeometry, buildOverheadGeometry } from './track-view.js';
import { createCabin, CABIN_M, CABIN_LOW_M } from './cabin/index.js';

const HW = SPEC.car.width / 2;
const ISLAND_RAMP = 0.24;
/** How far from a car (m, along x and z) the people are looked at: more than its braking distance and its length. */
const PEOPLE_M = 60;

/** Height above the road of the Washington St boarding island (0 elsewhere), for tyre contact. */
export function islandContact(alignment, x, z) {
  const I = LAYOUT.island;
  const p = alignment.frameWorld((I.a0 + I.a1) / 2, (I.inner + I.outer) / 2);
  if (Math.abs(x - p.x) > 16 || Math.abs(z - p.z) > 16) return 0;
  const { a, d } = frameLocal(alignment.ref, x, z, (I.a0 + I.a1) / 2);
  const inA = Math.min(a - I.a0, I.a1 - a),
    inD = Math.min(I.inner - d, d - I.outer);
  const inside = Math.min(inA, inD);
  if (inside < -ISLAND_RAMP / 2) return 0;
  return I.height * Math.min(1, (inside + ISLAND_RAMP / 2) / ISLAND_RAMP);
}

export function createStreetcars(scene, options) {
  const { world, roads, muni, quality = 'high', assetRoot = '/', renderer = null } = options;
  const ground = options.ground ?? ((x, z) => meshGroundHeight(world, x, z));
  const alignment = buildAlignment(roads, muni, ground);
  let railHold = null;
  let bells = [], lastRails = {}, bellCount = 0;
  let state = initialState(alignment),
    bodies = {},
    stepMs = 0,
    peakStepMs = 0;
  const midpoint = alignment.frameWorld((LAYOUT.south + LAYOUT.north) / 2, (LAYOUT.nb + LAYOUT.sb) / 2);
  const viewRadius = (LAYOUT.north - LAYOUT.south) / 2 + 900;
  const group = new T.Group();
  group.name = 'streetcars';
  scene.add(group);
  const high = quality !== 'low';

  // Track and overhead line: two static draw calls.
  const trackMaterial = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.08,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  paveTrackway(trackMaterial);
  const track = new T.Mesh(buildTrackGeometry(alignment, ground).geometry(), trackMaterial);
  track.receiveShadow = high;
  track.name = 'streetcar-track';
  group.add(track);
  const overheadMaterial = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.45,
    side: T.DoubleSide,
  });
  const overhead = new T.Mesh(buildOverheadGeometry(alignment).geometry(), overheadMaterial);
  overhead.castShadow = high;
  overhead.name = 'streetcar-overhead';
  group.add(overhead);

  // Cars: one instanced mesh per material, shared by every car.
  const parts = buildCarParts(),
    n = state.cars.length;
  const paintMaterial = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.08,
  });
  // Clear, lightly tinted glass: the cabin and its riders show through both sides of the car.
  // Drawn after the opaque body and cabin, without depth writes, so the near and far panes
  // both tint what is behind them and never hide each other.
  const glassMaterial = new T.MeshStandardMaterial({
    color: '#4d6168',
    roughness: 0.06,
    metalness: 0.25,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: T.DoubleSide,
    emissive: '#ffd9a2',
    emissiveIntensity: 0,
  });
  const metalMaterial = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.55,
  });
  const lightMaterial = new T.MeshBasicMaterial({ vertexColors: true });
  const instanced = (mesh, material, count, shadow) => {
    const m = new T.InstancedMesh(mesh.geometry(), material, count);
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = shadow && high;
    m.receiveShadow = high;
    group.add(m);
    return m;
  };
  const body = instanced(parts.paint, paintMaterial, n, true),
    glass = instanced(parts.glass, glassMaterial, n, false);
  const metal = instanced(parts.metal, metalMaterial, n, true),
    lights = instanced(parts.lights, lightMaterial, n, false);
  const doors = instanced(parts.door, paintMaterial, n * DOORS.length * 2, true);
  const signPlane = new T.PlaneGeometry(...parts.signSize);
  const signs = {};
  for (const leg of Object.values(alignment.legs)) {
    const material = new T.MeshBasicMaterial({ map: signTexture('F', leg.destination) });
    const m = new T.InstancedMesh(signPlane, material, n * 2);
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
    signs[leg.id] = m;
  }
  const triangles =
    [parts.paint, parts.glass, parts.metal, parts.lights].reduce((s, m) => s + m.triangles, 0) +
    parts.door.triangles * DOORS.length * 2;
  glass.renderOrder = 2;
  const cabin = createCabin(group, { cars: n, high, assetRoot, renderer });
  const cabinRange = high ? CABIN_M : CABIN_LOW_M;
  const matrices = state.cars.map(() => new T.Matrix4()),
    poses = state.cars.map(() => null),
    near = state.cars.map(() => false);
  let viewer = null,
    lastPassengers = 0;

  const carMatrix = new T.Matrix4(),
    local = new T.Matrix4(),
    tmp = new T.Matrix4(),
    q = new T.Quaternion(),
    e = new T.Euler(0, 0, 0, 'YXZ'),
    pos = new T.Vector3(),
    one = new T.Vector3(1, 1, 1);
  function draw() {
    const signCount = { nb: 0, sb: 0 };
    state.cars.forEach((car, i) => {
      const p = carPose(alignment, car);
      e.set(p.pitch, -p.heading, 0, 'YXZ');
      q.setFromEuler(e);
      pos.set(p.x, p.y, p.z);
      carMatrix.compose(pos, q, one);
      matrices[i].copy(carMatrix);
      poses[i] = p;
      near[i] = !!viewer && Math.hypot(viewer.x - p.x, viewer.z - p.z) < cabinRange;
      for (const m of [body, glass, metal, lights]) m.setMatrixAt(i, carMatrix);
      // Doors open on the platform side, which is the right side of the departure.
      const open = car.mode === 'dwell' ? car.door : 0;
      DOORS.forEach(([z0, z1, side], k) => {
        const angle = (side > 0 ? open : 0) * 1.45;
        for (const leaf of [0, 1]) {
          const turn = side > 0 ? (leaf ? Math.PI + angle : -angle) : leaf ? Math.PI - angle : angle;
          local.makeRotationY(turn).setPosition(side * (HW - 0.02), 0, leaf ? z1 : z0);
          doors.setMatrixAt((i * DOORS.length + k) * 2 + leaf, tmp.multiplyMatrices(carMatrix, local));
        }
      });
      const sign = signs[car.leg];
      for (const end of [-1, 1]) {
        local.makeRotationY(end < 0 ? Math.PI : 0).setPosition(0, parts.signY, end * parts.signZ);
        sign.setMatrixAt(signCount[car.leg]++, tmp.multiplyMatrices(carMatrix, local));
      }
    });
    for (const m of [body, glass, metal, lights, doors]) m.instanceMatrix.needsUpdate = true;
    cabin.draw(matrices, near);
    for (const [id, m] of Object.entries(signs)) {
      m.count = signCount[id];
      m.instanceMatrix.needsUpdate = true;
    }
  }

  const api = {
    alignment,
    get state() {
      return state;
    },
    /** Circles for the cab's step: each nearby car as an ImpactBody (rail-bound), plus fixed poles and bumpers. */
    nearby(car) {
      const near = nearbyBodies(alignment, state, car);
      bodies = near.bodies;
      return near.circles;
    },
    /** One fixed tick, after the cab's step: contacts from advanceCab, the cab, and traffic.vehicles. */
    /** A race holds the track where held(x, z) is true (null: no hold): race/rail-hold.mjs. */
    setHold(fn) { railHold = typeof fn === 'function' ? fn : null; },
    /** people: those on foot ({x, z}) a car must not run into. The ones near a car are read, the others skipped. */
    update(contacts = [], car = null, traffic = [], driven = null, people = []) {
      const t0 = performance.now();
      const vehicles = [];
      if (car) vehicles.push(vehicleBox(CAB_KEY, car));
      for (const v of traffic)
        if (v?.state) vehicles.push(vehicleBox(v.id, v.state, v.model?.dimensions));
      if (people.length) {
        const at = state.cars.map((c) => carPose(alignment, c));
        for (const p of people)
          if (at.some((c) => Math.abs(p.x - c.x) < PEOPLE_M && Math.abs(p.z - c.z) < PEOPLE_M)) vehicles.push(personBox('person', p));
      }
      const before = state;
      state = stepStreetcars(alignment, state, { contacts, bodies, vehicles, driven, held: railHold });
      for (const b of bellsOf(alignment, before, state, lastRails)) { bells.push(b); bellCount++; }
      if (bells.length > 8) bells = bells.slice(-8);
      bodies = {};
      stepMs = performance.now() - t0;
      peakStepMs = Math.max(peakStepMs, stepMs);
    },
    /** The bells since the last call, for the cable car's bell sound: [{ kind, streetcar, id, x, y, z, count }]. */
    events() {
      const out = bells.map(({ id, why }) => {
        const p = carPose(alignment, state.cars.find((c) => c.id === id));
        return { kind: 'bell', streetcar: true, id, why, x: p.x, y: p.y, z: p.z, count: why === 'rails' ? 3 : 2 };
      });
      bells = [];
      return out;
    },
    view(observer) {
      group.visible =
        !observer || Math.hypot(observer.x - midpoint.x, observer.z - midpoint.z) < viewRadius;
      if (observer) viewer = { x: observer.x, z: observer.z };
      if (group.visible) draw();
    },
    /**
     * Once per rendered frame, after view(): the riders inside the cars. people is
     * publishRiders() output (read only); camera (optional, anything with position.x/z or x/z)
     * sets the interior's range test, else the last view() observer does.
     */
    passengers(people = [], camera = null) {
      const now = performance.now(),
        dt = lastPassengers ? Math.min(0.1, (now - lastPassengers) / 1000) : 0;
      lastPassengers = now;
      const c = camera?.position ?? camera;
      if (c && Number.isFinite(c.x)) {
        viewer = { x: c.x, z: c.z };
        state.cars.forEach((_, i) => {
          near[i] = !!poses[i] && Math.hypot(viewer.x - poses[i].x, viewer.z - poses[i].z) < cabinRange;
        });
        cabin.draw(matrices, near);
      }
      if (!poses[0]) draw();
      if (!group.visible) {
        cabin.hide();
        cabin.passengers(people, state.cars, poses, dt, matrices, near.map(() => false));
        return;
      }
      cabin.passengers(people, state.cars, poses, dt, matrices, near);
    },
    /**
     * The car a walker at `at` can board (waterfront/any-car): within `reach` metres of its body
     * and slower than `maxSpeed`. { id, d, speed, pose, door: {x, z} (the nearest side door point) } or null.
     */
    boardable(at, reach = 2.5, maxSpeed = 2) {
      let best = null;
      for (const c of state.cars) {
        const p = carPose(alignment, c);
        const dx = at.x - p.x, dz = at.z - p.z;
        const along = dx * p.tx + dz * p.tz, across = dx * -p.tz + dz * p.tx;
        const d = Math.hypot(Math.max(0, Math.abs(along) - SPEC.car.length / 2), Math.max(0, Math.abs(across) - HW));
        if (d > reach || Math.abs(c.v) >= maxSpeed || (best && d >= best.d)) continue;
        const a = Math.max(-SPEC.car.length / 2 + 1, Math.min(SPEC.car.length / 2 - 1, along)), side = across < 0 ? -1 : 1;
        best = { id: c.id, d, speed: c.v, pose: p, door: { x: p.x + p.tx * a - p.tz * side * (HW + 0.35), z: p.z + p.tz * a + p.tx * side * (HW + 0.35), y: p.y } };
      }
      return best;
    },
    /** The world pose and speed of one car ({...carPose, v}), or null. */
    pose(id) {
      const c = state.cars.find((k) => k.id === id);
      return c ? { ...carPose(alignment, c), v: c.v, mode: c.mode, hold: c.hold, s: c.s, leg: c.leg, trip: c.trip } : null;
    },
    halfWidth: HW,
    halfLength: SPEC.car.length / 2,
    /** Extra tyre height from the boarding island; combine with curbs.contact. */
    contact: (x, z) => islandContact(alignment, x, z),
    reset() {
      state = initialState(alignment);
      bodies = {};
      bells = [];
      lastRails = {};
      cabin.reset();
      draw();
    },
    setWeather(id) {
      // A lit interior reads through the glass; the glass itself only glows a little.
      glassMaterial.emissiveIntensity = id === 'clear' ? 0 : 0.06;
      cabin.setNight(id !== 'clear');
    },
    info() {
      const inside = cabin.info();
      return {
        cabin: inside,
        cars: serviceInfo(alignment, state),
        bells: bellCount,
        tick: state.tick,
        stepMs,
        peakStepMs,
        visible: group.visible,
        draws: group.visible ? 2 + 5 + Object.keys(signs).length + inside.draws : 0,
        carTriangles: triangles,
        trackTriangles: track.geometry.attributes.position.count / 3,
        overheadTriangles: overhead.geometry.attributes.position.count / 3,
        section: { edge: alignment.edge, from: LAYOUT.south, to: LAYOUT.north },
      };
    },
    cabin,
    dispose() {
      cabin.dispose();
      scene.remove(group);
      group.traverse((o) => {
        o.geometry?.dispose();
      });
      for (const m of [
        trackMaterial,
        overheadMaterial,
        paintMaterial,
        glassMaterial,
        metalMaterial,
        lightMaterial,
        ...Object.values(signs).map((s) => s.material),
      ]) {
        m.map?.dispose();
        m.dispose();
      }
    },
  };
  draw();
  return api;
}
