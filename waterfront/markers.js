import * as T from 'three';
import { createFareArrows } from './fare-arrows.mjs';
export function createMarkers(scene, ground, fallbackRider) {
  const group = new T.Group();
  scene.add(group);
  const arrows = createFareArrows(group, ground);
  const paint = new T.MeshBasicMaterial({
    color: '#b4ffcf',
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  // The stop: a wide bright band (owner, 2026-12-03: "the pickup circle needs to be more clear and
  // bigger") over a faint filled disc, and a light column that reads from blocks away and over roofs.
  const ring = new T.Mesh(new T.RingGeometry(3.5, 4.2, 80), paint);
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);
  const fill = new T.MeshBasicMaterial({ color: '#b4ffcf', side: T.DoubleSide, transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const disc = new T.Mesh(new T.CircleGeometry(3.5, 64), fill);
  disc.rotation.x = -Math.PI / 2;
  group.add(disc);
  const COLUMN_H = 60;
  const glow = (opacity) => new T.MeshBasicMaterial({ color: '#b4ffcf', transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false });
  const column = new T.Group();
  for (const [r, o] of [[1.3, 0.22], [0.4, 0.6]]) {
    const m = new T.Mesh(new T.CylinderGeometry(r, r, COLUMN_H, 20, 1, true).translate(0, COLUMN_H / 2, 0), glow(o));
    m.renderOrder = 5;
    m.userData.opacity = o;
    column.add(m);
  }
  group.add(column);
  const halo = new T.Mesh(new T.RingGeometry(0.57, 0.65, 48), paint);
  halo.rotation.x = -Math.PI / 2;
  group.add(halo);
  const rider = new T.Group();
  group.add(rider);
  function shape(g, c, x, y, z) {
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ color: c }));
    m.position.set(x, y, z);
    rider.add(m);
  }
  shape(new T.CapsuleGeometry(0.21, 0.42, 4, 8), '#69988a', 0, 1.05, 0);
  shape(new T.SphereGeometry(0.15, 12, 8), '#b78e72', 0, 1.55, 0);
  for (const d of [-1, 1]) {
    shape(new T.CapsuleGeometry(0.074, 0.54, 3, 8), '#32444d', d * 0.1, 0.42, 0);
    shape(new T.CapsuleGeometry(0.065, 0.3, 3, 8), '#749b90', d * 0.235, 1.05, 0);
  }
  const beacon = new T.Mesh(new T.OctahedronGeometry(0.25), paint.clone());
  group.add(beacon);
  group.visible = false;
  return function show(fare, target, seconds, car) {
    group.visible = !!target;
    if (!target) return arrows(null);
    paint.color.set(fare.phase === 'pickup' ? '#97f0c7' : '#ffd58c');
    arrows(fare.streetRoute, target, car, paint.color);
    fill.color.copy(paint.color);
    const { x, z, heading } = target,
      y = ground(x, z);
    // Keep the destination legible on the approach, then clear the view of the
    // curb and the actual passenger while the driver lines up with the door.
    const distance = Math.hypot(car.x - x, car.z - z);
    const approach = T.MathUtils.smoothstep(distance, 7, 22);
    // (the band stays bright at the door; it pulses so it reads against white road paint)
    paint.opacity = 0.62 + 0.18 * approach + 0.12 * Math.sin(seconds * 4);
    fill.opacity = 0.12 + 0.1 * approach;
    beacon.material.opacity = 0.8 * approach;
    beacon.visible = approach > 0.01;
    ring.position.set(x, y + 0.224, z);
    disc.position.set(x, y + 0.22, z);
    // The column: full from afar, faded out in the last 40 m so it never hides the rider or the curb; it
    // widens with distance so it stays a line on the screen.
    const far = T.MathUtils.smoothstep(distance, 12, 40), w = Math.max(1, Math.min(5, distance / 150));
    column.visible = far > 0.01;
    column.position.set(x, y, z);
    column.scale.set(w, 1, w);
    for (const m of column.children) { m.material.color.copy(paint.color); m.material.opacity = m.userData.opacity * far; }
    beacon.position.set(x, y + 3.8 + Math.sin(seconds * 2.2) * 0.16, z);
    beacon.rotation.y = seconds * 0.8;
    beacon.material.color.copy(paint.color);
    const rx = x + Math.cos(heading) * 3.1,
      rz = z + Math.sin(heading) * 3.1,
      ry = ground(rx, rz) + 0.4;
    rider.visible = halo.visible = fallbackRider && fare.phase === 'pickup';
    rider.position.set(rx, ry, rz);
    rider.rotation.y = -heading - Math.PI / 2;
    halo.position.set(rx, ry + 0.02, rz);
  };
}
