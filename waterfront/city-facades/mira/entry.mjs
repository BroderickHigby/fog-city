import { replaceFootBuilding } from '../../foot-building.mjs';
import { cafe, coffeeRoom, grade, towerRing, elevation, roomCoordinates } from './site.mjs';
const edge = elevation(towerRing[0], towerRing[1]);
const coords = (u, d) => {
  const [x, , z] = edge.point(u, 0, d);
  return [x, z];
};
export function coffeeFloor(x, z) {
  const {u,d}=roomCoordinates(x,z);
  if (u >= cafe.from && u <= cafe.to && d <= coffeeRoom.front && d >= coffeeRoom.back)
    return grade + coffeeRoom.floor;
}
export function coffeeFootWorld(world) {
  const host = world.tiles
    .find((t) => t.tileId === 't0_1')
    ?.buildings.find((b) => b.id === '120-folsom-mira-tower');
  if (!host) return world;
  const { from, to, door } = cafe;
  const rect = (u, v, a, b) => [coords(u, a), coords(v, a), coords(v, b), coords(u, b)];
  const part = (id, footprint, topY = grade + 4.77) => ({
    ...host,
    id: host.id + '-' + id,
    footprint,
    topY,
  });
  // Retain the concave host and the floors over the shop. Only the short room
  // behind the two photographed doors is accessible from the sidewalk.
  const parts = [
    part(
      'body',
      [
        towerRing[0],
        coords(from, 0),
        coords(from, -6.45),
        coords(to, -6.45),
        coords(to, 0),
        ...towerRing.slice(1),
      ],
      host.topY,
    ),
    { ...part('overhead', rect(from, to, -6.45, 0), host.topY), underY: grade + 4.77 },
    part('glass-east', rect(from, door - 1, -0.06, 0.09)),
    part('glass-west', rect(door + 1, to, -0.71, -0.61)),
    part('glazed-return', rect(door + 0.96, door + 1.04, -0.66, 0.85)),
    part('door-east', rect(door - 1.02, door - 0.92, -0.09, 0.85)),
  ];
  for (const [i, u] of [from + 3.1, to - 1.5].entries())
    parts.push(part('tables-' + i, rect(u - 0.84, u + 0.84, -1.66, -0.94), grade + 0.81));
  const counter = Array.from({ length: 28 }, (_, i) =>
    coords(door - 0.35 + 1.5 * Math.cos((i * Math.PI) / 14), -3.8 + 1.5 * Math.sin((i * Math.PI) / 14)),
  );
  parts.push(part('counter', counter, grade + 1.0));
  return replaceFootBuilding(world, host, parts);
}
