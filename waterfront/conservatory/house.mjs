// The Conservatory of Flowers as a house to walk into. plan.json is the one plan: the model
// (assets/blender/models/conservatory.py) is drawn from it too.
import landmarks from '../../content/landmarks.json' with { type: 'json' };
import plan from './plan.json' with { type: 'json' };
import { toLocal } from '../../src/geo/project.ts';
import { box, createHouse, ellipse, octagon, rect } from '../interiors/house.mjs';

const entry = landmarks.landmarks.find((l) => l.id === 'conservatory-of-flowers');
const { rooms, door, floor } = plan, [u0, u1, v0, v1] = rooms.galleries, last = plan.steps.at(-1)[0];
const solids = [];
for (const side of [-1, 1]) {
  const edge = door.x + side * plan.stepsHalf, out = edge + side * .4;
  solids.push({ id: 'pilaster' + side, ring: box(door.x + side * 1.85, door.z - .1, .24, .3), top: 3.7 });
  solids.push({ id: 'step-wall' + side, ring: rect(Math.min(edge, out), last, Math.max(edge, out), door.z), top: floor + 1 });
}
// (beds: a meter over the floor, more than a step, so nobody climbs in; the camera passes over them)
for (const bed of plan.beds) solids.push({ id: 'bed-' + bed.id, ring: bed.poly ?? ellipse(...bed.ellipse), top: floor + 1 });
plan.columns.forEach(([u, v], i) => solids.push({ id: 'column-' + i, ring: box(u, v, .13), top: 8 }));
plan.benches.forEach(([u, v], i) => solids.push({ id: 'bench-' + i, ring: box(u, v, .85, .3), top: floor + .95 }));

export const conservatory = createHouse({
  id: 'conservatory', landmark: 'landmark:conservatory-of-flowers', at: toLocal(entry.lat, entry.lon), heading: plan.heading,
  model: 'models/conservatory-inside.glb', budget: { bytes: 2.6e6 }, reach: 46, wallTop: 4.4,
  records: ['201006.0001537', '201006.0001537-tower'],
  rooms: { rotunda: octagon(...rooms.rotunda), vestibule: octagon(...rooms.vestibule), galleries: rect(u0, v0, u1, v1), pond: octagon(...rooms.pond), flowers: octagon(...rooms.flowers) },
  doors: [{ at: [door.x, door.z], out: [0, -1], half: door.half, height: door.height, stepsHalf: plan.stepsHalf, steps: plan.steps.map(([v, h]) => [door.z - v, h]) }],
  // (what stood in for plants behind the glass while the house was shut)
  hide: ['Tropical foliage', 'Tropical planting mass', 'Palm trunk'],
  solids, plan,
});
