// The traffic on the other side of The Embarcadero: cars that drive south behind the palms, as on the photos. They have the
// parked cars' light shapes (parked.js) and no picture. Nobody can reach them: a barrier stands along the race.
import * as T from 'three';
import { shadeOnly } from '../caster.js';
import { shadowPicture } from '../cars.js';
import { carShapes, finish } from './parked.js';
import { createFlow } from './traffic-flow.mjs';
import LINE from './traffic.json';

const LIFT_M = .205, SEEN_M = 270, MOST = 18, SHADE_M = 75; // (18 cars: under 20,000 triangles)

/** Add them. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, renderer, ground, shadows = true, get }) {
  const shapes = await carShapes(get), flow = createFlow(LINE, ground, Object.keys(shapes)), group = new T.Group(), material = finish();
  group.name = 'phone-traffic';
  const many = (shape, mat, name, more) => { const mesh = Object.assign(new T.InstancedMesh(shape, mat, MOST), { name, count: 0, visible: false, frustumCulled: false, ...more }); mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(mesh); return mesh; };
  const drawn = new Map(Object.entries(shapes).map(([model, levels]) => { const mesh = many(levels[1], material, `phone-traffic:${model}`); mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(T.DynamicDrawUsage); return [model, mesh]; }));
  const under = many(new T.PlaneGeometry(2.6, 5.1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ name: 'phone-traffic-shadow', color: 0, alphaMap: shadowPicture(4), transparent: true, opacity: .85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 }), 'phone-traffic:under', { renderOrder: 5 });
  const shade = shadows ? many(shapes.sedan[1], shadeOnly(renderer), 'phone-traffic:shade', { castShadow: true }) : null; // (one shape for all of them)
  scene.add(group);
  const cars = flow.cars.map((car) => ({ ...car, color: new T.Color(car.paint), round: 0, hidden: false }));
  const ahead = new T.Vector3(), up = new T.Vector3(), right = new T.Vector3(), back = new T.Vector3(), m = new T.Matrix4(), axles = new Float32Array(6);
  let clock = 0, triangles = 0, seen = 0;
  const start = LINE.points[0];
  function update(dt, camera) {
    clock += dt; camera.getWorldDirection(ahead);
    const see = (x, z, far) => { const dx = x - camera.position.x, dz = z - camera.position.z, d = Math.hypot(dx, dz); return d < far && (d < 14 || dx * ahead.x + dz * ahead.z > d * .1); };
    const opens = see(start[0], start[1], SEEN_M); // (nobody begins his way before your eyes)
    for (const mesh of drawn.values()) mesh.count = 0;
    let thrown = 0; seen = 0;
    for (const car of cars) {
      const round = flow.round(car, clock); if (round !== car.round) { car.round = round; car.hidden = opens; }
      if (car.hidden || seen === MOST) continue;
      flow.axles(car, clock, axles);
      if (!see(axles[0], axles[2], SEEN_M)) continue;
      const mesh = drawn.get(car.model), [ax, ay, az, bx, by, bz] = axles;
      back.set(bx - ax, by - ay, bz - az).normalize(); right.set(-back.z, 0, back.x).negate().normalize(); up.crossVectors(back, right).normalize();
      m.makeBasis(right, up, back).setPosition((ax + bx) / 2, (ay + by) / 2 + LIFT_M, (az + bz) / 2);
      mesh.setMatrixAt(mesh.count, m); mesh.setColorAt(mesh.count++, car.color);
      if (shade && see(ax, az, SHADE_M)) shade.setMatrixAt(thrown++, m);
      m.elements[13] += .02; under.setMatrixAt(seen++, m);
    }
    under.count = seen; if (shade) shade.count = thrown; triangles = 0;
    for (const mesh of group.children) { mesh.visible = mesh.count > 0; if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; } triangles += mesh.count * mesh.geometry.index.count / 3; }
  }
  return { group, update, dispose() { group.removeFromParent(); for (const mesh of group.children) mesh.dispose(); material.dispose(); under.geometry.dispose(); under.material.dispose(); }, info: () => ({ cars: seen, draws: drawn.size + 1, triangles }) };
}
