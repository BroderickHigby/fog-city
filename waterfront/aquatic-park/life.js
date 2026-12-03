// People at Aquatic Park: about 35 park-life figures (park-life/figures.js), posed once and left still. They
// sit on the bleachers and the beach steps, walk both promenades, sit and lie on towels on the sand and stand at
// the water's edge; four row the club boats (life-geometry.js BOATS). Fourteen instanced draws for all of them,
// inside the site's detail group, so they draw only near the cove.
//
//   const life = aquaticLife(); if (life) sites['aquatic-park'].detail.add(life.group);
import { Figures, lookFor } from '../park-life/figures.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { lie, sit, sitBench, stand, walk } from '../park-life/moves.mjs';
import { seatingBanks, standPoint, standTop } from './stands-site.mjs';
import { STEPS, beachY, lowerWalkY, shoreAt } from './site.mjs';
import { BOATS, TOWELS, stream, towelSpot, waterEdge } from './life-geometry.js';

const face = (fx, fz) => Math.atan2(fx, -fz);
/** The shore's direction (east along the beach) at x. */
function along(x) {
  const a = shoreAt(x - 1), b = shoreAt(x + 1), dx = 2, dz = b.z - a.z, l = Math.hypot(dx, dz);
  return [dx / l, dz / l];
}

/** Every person: { x, y, z, heading, pose(d), seed, height }. Pure, for the spec. */
export function lifeSpots() {
  const r = stream(90210), spots = [];
  const add = (x, y, z, heading, pose, extra = {}) => spots.push({ x, y, z, heading, pose, seed: Math.floor(r() * 1e9), height: 1.58 + r() * .3, build: r() * 2 - 1, ...extra });
  const stair = STEPS.count * STEPS.run;
  // The bleachers, facing the bay: a seat on one tier, the feet on the tier below.
  for (const [bank, n] of [[seatingBanks[1], 5], [seatingBanks[2], 4], [seatingBanks[0], 1]]) {
    for (let i = 0; i < n; i++) {
      const s = .06 + .88 * r(), row = 1 + Math.floor(r() * (bank.rows - 2));
      const t = (row + .2) / bank.rows, [x, z] = standPoint(bank, s, t), [fx, fz] = standPoint(bank, s, 0);
      const [bx, bz] = standPoint(bank, s, 1);
      add(x, standTop(bank, row), z, face(fx - bx, fz - bz), (d) => sitBench(d, { seat: bank.rise, bend: .1 + r() * .1 }));
    }
  }
  // The upper and lower promenades, people walking both ways.
  for (let i = 0; i < 6; i++) {
    const x = -2790 + r() * 300, s = shoreAt(x), [ux, uz] = along(x), dir = r() < .5 ? 1 : -1, ph = r();
    add(x, s.y, s.z + 1.2 + r() * (s.walk - 2), face(ux * dir, uz * dir), (d) => walk(d, ph));
  }
  for (let i = 0; i < 5; i++) {
    const x = -2750 + r() * 250, s = shoreAt(x);
    if (s.lower < 1.5) continue;
    const [ux, uz] = along(x), dir = r() < .5 ? 1 : -1, ph = r();
    add(x, lowerWalkY(s), s.z - stair - s.lower * (.3 + .4 * r()), face(ux * dir, uz * dir), (d) => walk(d, ph));
  }
  // Sitting on the beach steps, looking out over the cove.
  for (let i = 0; i < 4; i++) {
    // Seat on tread j near its edge, feet on tread j + 1 below.
    const x = -2740 + r() * 200, s = shoreAt(x), j = Math.floor(r() * 3), [ux, uz] = along(x);
    add(x, s.y - (j + 2) * STEPS.rise, s.z - (j + 1) * STEPS.run + .25, face(uz, -ux), (d) => sitBench(d, { seat: STEPS.rise }));
  }
  // On the towels, and at the water's edge.
  for (const [k, t] of TOWELS.entries()) {
    const { x, z, turn, section, d } = towelSpot(t);
    const y = beachY(section, d);
    const pose = k % 3 === 0 ? (dd) => lie(dd, 'back') : k % 3 === 1 ? (dd) => sit(dd, 'knees') : (dd) => sit(dd, 'legs');
    add(x, y, z, turn + Math.PI / 2 + (k % 3 === 0 ? 0 : Math.PI), pose, { swim: true });
  }
  for (let i = 0; i < 3; i++) {
    const x = -2720 + r() * 200, s = shoreAt(x), z = waterEdge(x) + 1.5 + r() * 2;
    add(x, beachY(s, z - s.z), z, face(-.2 + r() * .4, -1), (d) => stand(d), { swim: i % 2 === 0 });
  }
  // The rowers, facing the stern.
  for (const b of BOATS) for (const seat of b.rowers) {
    const hx = Math.sin(b.heading), hz = -Math.cos(b.heading);
    add(b.x + hx * seat, .02, b.z + hz * seat, b.heading + Math.PI, (d) => ({ ...sitBench(d, { seat: .2, bend: .25 }), handL: undefined, handR: undefined }), { sport: true });
  }
  return spots;
}

export function aquaticLife() {
  if (typeof document === 'undefined') return null;
  const spots = lifeSpots();
  const figures = new Figures(spots.length + 4);
  figures.group.name = 'aquatic-park people';
  figures.begin();
  for (const p of spots) {
    const d = bodyDims({ height: p.height, build: p.build });
    const look = lookFor({ seed: p.seed, kind: 'adult', sport: p.sport });
    // Bathers on the sand: bare arms and legs.
    if (p.swim) Object.assign(look, { shorts: true, shortSleeve: true, skirt: false });
    figures.person([p.x, p.y + .01, p.z], p.heading, solvePose(d, p.pose(d)), d, look);
  }
  figures.end();
  return { group: figures.group, people: spots.length };
}
