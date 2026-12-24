// Street guidance is independent of the minimap and the race. Sample only the next
// block, measured back from the curb so a chevron stays put as the taxi moves.
import * as T from 'three';
import { realTurns } from './turn-ahead.mjs';

const SPACING = 12, COUNT = 9;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = T.MathUtils.smoothstep;

// The compass, minimap and street markers must agree through turns. A straight
// bearing across town could tell a player to leave the road too early.
export function fareDirection(route, stop, car, here = route.nearest(car.x, car.z)) {
  const dir = stop.s < here.s ? -1 : 1;
  const left = Math.abs(stop.s - here.s);
  const join = here.s + dir * SPACING;
  const next = left <= SPACING ? stop : route.at(join, dir * route.lane(join));
  const bearing = wrap(Math.atan2(next.x - car.x, car.z - next.z) - car.heading);
  return { bearing, dir, left, here, metres: Math.max(left, Math.hypot(stop.x - car.x, stop.z - car.z)) };
}

export function fareArrows(route, stop, car) {
  if (!route || !Number.isFinite(stop?.s)) return [];
  const distance = Math.hypot(stop.x - car.x, stop.z - car.z);
  if (distance < 9) return []; // leave the ring and the rider unobstructed

  const { here, dir, left, bearing } = fareDirection(route, stop, car);
  if (here.dist > Math.max(9, route.street(here.s).width / 2 + 3) || Math.abs(bearing) > 1.95) {
    // Don't paint a path through buildings. A single compass chevron in front
    // of the windshield points to the lane to rejoin, or back to a missed stop.
    return [{
      x: car.x + 6 * Math.sin(car.heading), z: car.z - 6 * Math.cos(car.heading),
      heading: car.heading, roll: -bearing, upright: true, scale: .61,
    }];
  }

  const arrows = [];
  const last = Math.floor(left / SPACING), turns = realTurns(route);
  for (let i = last; i > 0 && i > last - COUNT; i--) {
    const ahead = left - i * SPACING;
    if (ahead < 5) continue;
    const s = stop.s - dir * i * SPACING;
    const before = route.at(s - dir * SPACING / 2), after = route.at(s + dir * SPACING / 2);
    // (only a real turn points sideways; at a jog of the street line the arrow looks along the street)
    const bend = turns.find((t) => Math.abs(t.s - s) <= SPACING / 2), corner = Boolean(bend);
    const turn = corner ? dir * bend.angle : wrap(after.heading - before.heading);
    // Let a corner read from the next block, but avoid a pile of tiny arrows
    // at the vanishing point. Clear the closest one before it fills the view.
    const far = corner ? 1 - smooth(ahead, 80, SPACING * COUNT) : .85 * (1 - smooth(ahead, 12, 68));
    const scale = smooth(ahead, 5, 12) * far;
    if (scale < .08) continue;
    const p = route.at(s, dir * route.lane(s));
    // At the bend itself, face the approaching driver and point sideways.
    // A forward chevron seen edge-on is almost invisible at a right angle.
    let along = corner ? before.heading : p.heading;
    if (!corner && Math.abs(turn) > .2) {
      const a = route.at(s - 2 * SPACING), b = route.at(s + 2 * SPACING);
      along = Math.atan2(b.x - a.x, a.z - b.z);
    }
    let heading = along + (dir < 0 ? Math.PI : 0);
    if (!corner && i === 1) heading = Math.atan2(stop.x - p.x, p.z - stop.z);
    const roll = corner ? -Math.sign(turn) * Math.PI / 2 : 0;
    arrows.push({ x: p.x, z: p.z, heading, scale, upright: corner, roll });
    if (corner) break; // never point both ways at consecutive turns
  }
  return arrows;
}

// One opaque draw, including the dark outline, inset luminous face, bevel
// and extruded sides. Depth testing keeps cars and buildings in front of it.
function chevron() {
  const vertices = [], colors = [];
  function quad(a, b, c, d, value) {
    for (const v of [a,b,c, a,c,d]) {
      vertices.push(...v);
      colors.push(value, value, value);
    }
  }
  for (const side of [-1, 1]) {
    const layer = (inset, z) => [
      [0,.77 - inset,z], [side * (1 - inset),.09 - inset * .32,z],
      [side * (1 - inset),-.63 + inset * 1.68,z], [0,.05 + inset,z],
    ];
    const back = layer(0, -.15), edge = layer(0, 0), face = layer(.115, .045);
    for (let j = 0; j < 3; j++) {
      quad(back[j], back[j+1], edge[j+1], edge[j], .045);
      quad(edge[j], edge[j+1], face[j+1], face[j], .012);
    }
    quad(...back, .36);
    quad(...face, side < 0 ? 1.18 : 1);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  return geometry;
}

export function createFareArrows(group, ground) {
  const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false, fog: false });
  const mesh = new T.InstancedMesh(chevron(), material, COUNT);
  mesh.name = 'fare:route-arrows';
  mesh.frustumCulled = false; // transforms follow the driver, never a stale instance bound
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.visible = false;
  mesh.count = 0;
  group.add(mesh);
  const pose = new T.Object3D();
  return (route, target, car, color) => {
    if (!target && !mesh.visible) return;
    const arrows = fareArrows(route, target, car);
    mesh.count = arrows.length;
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    material.color.copy(color);
    for (const [i, arrow] of arrows.entries()) {
      const { x, z, scale, heading, roll, upright } = arrow;
      pose.position.set(x, ground(x, z) + (upright ? 3.35 : 4.15), z);
      pose.rotation.set(upright ? -.08 : -.91, -heading, roll, 'YXZ');
      pose.scale.setScalar(scale * (upright ? 1.18 : 1));
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
}
