import { nearbyBuildings } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';

// Local metres east and south of the hall centre. Heights are world metres.
export const X = -10586, Y = 10.2, Z = 1706;
export const SUTRO_VIEW = {
  name: 'Sutro Baths', place: 'Lands End · 1896', start: 'sutro-baths',
  streetEdge: 'c10544000', station: 203, streamFromEye: true,
  eye: [X-11.5, Y+3.4, Z+51], target: [X-8, Y+3, Z-10], fov: 64,
};
export const POOLS = [
  [-34,-51,-14,44],
  ...Array.from({length:6}, (_,i) => [-9,-51+i*16,10,-38+i*16]),
];

// [near z, far z, top Y] from the south doorway towards Point Lobos.
// Seven flights with level landings, then shallow terraces to the pavement.
export const STEPS = [];
for (let flight=0; flight<7; flight++) {
  const z = 55 + flight*6.8;
  for (let i=0; i<16; i++) {
    STEPS.push([z+i*.325, z+(i+1)*.325, Y+(flight*16+i+1)*.175]);
  }
  if (flight<6) STEPS.push([z+5.2, z+6.8, Y+(flight+1)*2.8]);
}
// The east side of the bluff is higher. Delay the descent for a metre
// to clear it and keep the final western edge within a step of the path.
STEPS.push([101,119,29.8]);
for (let i=0; i<6; i++) STEPS.push([119+i*2,121+i*2,29.8-(i+1)*.14]);
STEPS.push([131,132,28.8]);

export function sutroFloor(x,z) {
  const u = x-X, v = z-Z;
  if (v>=-55 && v<=55 && u>=-37 && u<24) return Y;
  if (v<=55 || v>132 || u<17 || u>23) return null;
  // Round each riser over 20 cm so a descent stays grounded even at
  // walking speed. The support at the middle of each tread is its top.
  const i = STEPS.findIndex(step => v<=step[1]);
  const [a,b,h] = STEPS[i];
  if (!i && v<a+.2) return Y + (h-Y)*(v-a)/.2;
  if (i && v<a+.1) return h + (STEPS[i-1][2]-h)*(a+.1-v)/.2;
  if (i+1<STEPS.length && v>b-.1) return h + (STEPS[i+1][2]-h)*(v-b+.1)/.2;
  return h;
}

function box(name, x0,z0,x1,z1, topY) {
  return { id: 'sutro-baths-'+name, baseY: 0, topY,
    footprint: [[X+x0,Z+z0],[X+x1,Z+z0],[X+x1,Z+z1],[X+x0,Z+z1]] };
}
const hall = box('hall', -37,-55,37,55, Y+24);
const stairs = box('approach', 17,55,23,132, 31);
const gate = [16.35,23.65].map(x => box('gate-'+x,x-.82,109.18,x+.82,110.82,35.5));

// No original building footprint exists on the surveyed basin shelf.
export function sutroExterior(world) {
  if (nearbyBuildings(world,X,Z,1).includes(hall)) return world;
  return replaceFootBuilding(world, hall, [hall,stairs,...gate]);
}

export function sutroWorld(world) {
  const exterior = sutroExterior(world);
  const parts = [
    box('west', -37,-55,-36.8,55, hall.topY),
    box('north', -37,-55,37,-54.8, hall.topY),
    box('gallery', 24,-55,37,55, hall.topY),
    box('south-west', -37,54.8,17,55, hall.topY),
    box('south-east', 23,54.8,24,55, hall.topY),
    // A running jump plus roof step must never land on a hidden lid over a tank.
    ...POOLS.map((bounds,i) => box('tank-'+i, ...bounds, Y+1.8)),
  ];
  // Match the stone plinths at ankle height, wider than the iron shafts.
  function post(u,v,radius) {
    const footprint = Array.from({ length: 12 }, (_,i) => {
      const a = i*Math.PI/6;
      return [X+u+radius*Math.cos(a), Z+v+radius*Math.sin(a)];
    });
    parts.push({ id: 'sutro-baths-column-'+u+'-'+v, footprint, baseY: Y, topY: hall.topY });
  }
  for (const u of [-37,-13,12]) for (let v=-45; v<=45; v+=10) post(u,v,.47);
  for (let v=-55; v<=55; v+=5) post(22,v,.238);
  for (const u of [17.12,22.88]) {
    for (let i=0; i<7; i++) {
      const z = 55+i*6.8;
      parts.push(box('rail-'+u+'-'+i, u-.075,z,u+.075,Math.min(101,z+6.8),Y+(i+1)*2.8+1.2));
    }
    parts.push(box('landing-'+u, u-.075,101,u+.075,132,31));
  }
  const walking = replaceFootBuilding(replaceFootBuilding(exterior,stairs,[]),hall,parts);
  return { ...walking, walkableGround: (x,z) => sutroFloor(x,z) ?? world.walkableGround?.(x,z) };
}
