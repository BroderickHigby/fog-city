// People at Aquatic Park: about 35 park-life figures (park-life/figures.js), real bodies near the camera
// (park-life/near-crowd.js); on a phone they are posed once and left still. They
// sit on the bleachers and the beach steps, walk both promenades, sit and lie on towels on the sand and stand at
// the water's edge; four row the club boats (life-geometry.js BOATS). Fourteen instanced draws for all of them,
// inside the site's detail group, so they draw only near the cove.
//
//   const life = aquaticLife(); if (life) sites['aquatic-park'].detail.add(life.group);
import { Group } from 'three';
import { Figures } from '../park-life/figures.js';
import { alive, crowdMember, livingCrowd, thereAndBack } from '../park-life/near-crowd.js';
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

const PACE_M = 14;
/** Every person: { x, y, z, heading, pose(d), seed, height, walk? }. walk(s): the place s metres along the walk. Pure, for the spec. */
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
    const x = -2790 + r() * 300, s = shoreAt(x), [ux, uz] = along(x), dir = r() < .5 ? 1 : -1, ph = r(), off = 1.2 + r() * (s.walk - 2);
    const at = (m) => { const q = shoreAt(x + ux * dir * m); return [x + ux * dir * m, q.y, q.z + Math.min(off, q.walk - .6)]; };
    add(x, s.y, s.z + off, face(ux * dir, uz * dir), (d, m = 0) => walk(d, ph + m / (1.16 * d.H / 1.72)), { walk: at });
  }
  for (let i = 0; i < 5; i++) {
    const x = -2750 + r() * 250, s = shoreAt(x);
    if (s.lower < 1.5) continue;
    const [ux, uz] = along(x), dir = r() < .5 ? 1 : -1, ph = r();
    const part = .3 + .4 * r();
    const at = (m) => { const q = shoreAt(x + ux * dir * m); return [x + ux * dir * m, lowerWalkY(q), q.z - stair - q.lower * part]; };
    add(x, lowerWalkY(s), s.z - stair - s.lower * part, face(ux * dir, uz * dir), (d, m = 0) => walk(d, ph + m / (1.16 * d.H / 1.72)), { walk: at });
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

/** How far a walker gets before the walk ends or gets too narrow (m). */
function paceOf(p) {
  let m = 0;
  for (; m < PACE_M; m++) {
    const [ax, ay, az] = p.walk(m), [bx, by, bz] = p.walk(m + 1);
    if (Math.hypot(bx - ax, bz - az) > 1.3 || Math.abs(by - ay) > .12) break;
  }
  return m;
}

export function aquaticLife() {
  if (typeof document === 'undefined') return null;
  const group = new Group(); group.name = 'aquatic-park people';
  const figures = new Figures(40);
  figures.group.name = 'aquatic-park figures';
  group.add(figures.group);
  const cast = lifeSpots().map((p, slot) => {
    const m = crowdMember(p.seed, { slot, height: p.height, build: p.build }), pose = p.pose(m.d);
    return { m, p, still: pose, pace: p.walk ? paceOf(p) : 0, wx: p.x, wy: p.y + .01, wz: p.z, wh: p.heading, pose };
  });
  const people = (t) => {
    for (const e of cast) {
      const { p, m } = e;
      if (e.pace < 3) { e.pose = alive(p.walk ? stand(m.d) : e.still, t, p.seed); continue; }
      const go = thereAndBack(t + p.seed % 31, e.pace, 1.15), [x, y, z] = p.walk(go.s), [ax, , az] = p.walk(go.s + .5);
      e.wx = x; e.wy = y + .01; e.wz = z;
      e.wh = face(ax - x, az - z) + go.turn;
      e.pose = go.moving ? p.pose(m.d, go.metres) : alive(stand(m.d), t, p.seed);
    }
    return cast;
  };
  livingCrowd(group, figures, people, { centre: [-2660, -1240], radius: 230 });
  return { group, people: cast.length };
}
