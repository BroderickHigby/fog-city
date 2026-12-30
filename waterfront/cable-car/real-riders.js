// The riders and the crew of the cable car beside the player, as real bodies (park-life/near-crowd.js). One car at
// a time: the nearest. Every other car, and every phone, keeps the simple people of index.js.
import * as T from 'three';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { Figures } from '../park-life/figures.js';
import { alive, crowdMember, livingCrowd } from '../park-life/near-crowd.js';
import { sitBench, stand } from '../park-life/moves.mjs';
import { rand } from '../park-life/rig.mjs';
import { CAR } from './model.js';

/** How near the car is when its people become real (m), and the most people on one car with its crew. */
export const RIDERS_M = 42, RIDERS_MAX = 24;
const SEAT_DROP = 0.56, SEAT_TOP = 1.13; // the bench over the feet, and over the rail
const CREW = ['Male_Adult_04', 'Male_Adult_03'].map((n) => CROWD_FILES.findIndex((f) => f.includes(n))); // dark jackets

/** The outer grab poles (model.js): where they stand along the car and how far out. */
const POLE_X = 1.26, POLES_Z = [CAR.open[0] + 0.2, -2.63, -1.43, CAR.open[1] + 0.07, CAR.rear[0] + 0.25];
/** The nearest pole for somebody on the running board at (x, z), as a point of the car at the height of the hand. */
export function poleFor(x, y, z) {
  return [Math.sign(x) * POLE_X, y + 1.28, POLES_Z.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a))];
}
/** A world point in the frame of somebody at (wx, wy, wz) who looks to `wh`: x right, y up, -z ahead. */
export function toOwn([x, y, z], { wx, wy, wz, wh }) {
  const c = Math.cos(wh), s = Math.sin(wh), dx = x - wx, dz = z - wz;
  return [dx * c + dz * s, y - wy, -dx * s + dz * c];
}
/** The hand on that side round the pole at `at` (own frame): the wrist stops a palm short of it, `nudge` corrects the reach. */
function poleHand(d, at, nudge = [0, 0]) {
  const s = at[0] > 0 ? 1 : -1, sh = s * d.shoulderHalf;
  const l = Math.hypot(at[0] - sh, at[2]) || 1, k = Math.max(0, l - 0.09) / l;
  return { ...stand(d), [s > 0 ? 'handR' : 'handL']: [sh + (at[0] - sh) * k + nudge[0], at[1], at[2] * k + nudge[1]], [s > 0 ? 'elbowR' : 'elbowL']: [s * 0.5, -1, 0.2] };
}
const palm = new T.Vector3(), upward = new T.Vector3();
/**
 * Close the hand `holds` ('wrL', 'wrR' or null) of a real body round a pole at `at` (own frame of `place`). A real arm is
 * a little longer or shorter than the solved one, so m.nudge [x, z] brings the closed hand to the pole over a few pictures.
 */
export function closeOn(near, m, holds, at, place) {
  if (m.holds !== holds || !m.nudge) { m.holds = holds; m.nudge = [0, 0]; }
  if (!at || !near?.held(m, holds, palm, upward)) return m.nudge;
  const have = toOwn([palm.x, palm.y, palm.z], place);
  if (Math.abs(at[1] - have[1]) < 0.4) m.nudge = [0, 2].map((i, n) => Math.max(-0.2, Math.min(0.2, m.nudge[n] + 0.3 * (at[i] - have[i]))));
  return m.nudge;
}
const gripHands = (d, t) => ({ ...stand(d), handR: { c: [-0.14, -0.3 + 0.03 * Math.sin(t * 0.9), -0.32] }, handL: { c: [0.14, -0.3 + 0.03 * Math.sin(t * 0.9), -0.32] }, cBend: 0.08 });
/** Where the two stand who turn the car on its table, in the car's frame [x, z]: outside the running board, between the last
 *  grab pole and the post of the corner, on the side from which the end has to go when the car turns clockwise. */
export const PUSHERS = [[-1.86, -3.91], [1.86, 3.83]];
/** The right hand round the pole at `at` (own frame), the left one on the corner post as far to the other side. */
const pushing = (d, t, m, at = null, nudge = [0, 0]) => {
  const step = Math.sin(t * 3.2 + m) * 0.2, hold = at && poleHand(d, at, nudge).handR;
  return { ...stand(d), hipY: d.hipY * 0.93, pBend: 0.3, cBend: 0.12, hNod: -0.3,
    handL: hold ? [-at[0], at[1] + 0.12, at[2] + 0.05] : { c: [0, 0.05, -0.5] }, handR: hold ?? { c: [0, 0.05, -0.5] },
    footL: [-0.1, d.ankleY + Math.max(0, Math.cos(t * 3.2 + m)) * 0.08, 0.2 - step], footR: [0.1, d.ankleY + Math.max(0, -Math.cos(t * 3.2 + m)) * 0.08, 0.2 + step] };
};

/** The pose of one place on the car: `kind` and `role` as in riderLayout(), t the clock, `at` the pole in their own frame. */
export function riderPose(d, kind, role, t, seed, at = null, nudge) {
  if (role === 'pusher') return pushing(d, t, seed, at, nudge);
  if (kind === 'sit') return alive(sitBench(d, { seat: SEAT_DROP }), t, seed);
  if (role === 'gripman') return alive(gripHands(d, t), t, seed);
  if (at) return alive(poleHand(d, at, nudge), t, seed);
  return alive(stand(d), t, seed);
}

/** The same question as livingCrowd() asks after this frame's draw: are the real ones up, seen from `eye`? */
export const shownFrom = (eye, centre) => Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, (eye.y ?? 0) - 150)) < RIDERS_M;

/** Feet of a place in the car's frame: a seated person's root is under the seat. */
export const footOf = (kind, y) => (kind === 'sit' ? SEAT_TOP - SEAT_DROP : y);

/**
 * `places()` gives the people of the nearest car: [{ id, kind, role, pole, wx, wy, wz, wh }], world metres and compass
 * heading at the feet, and the point of the pole they hold, and `centre` is a [x, z] that the caller moves with the car. Returns { crowd, shown(eye) } or null on a phone.
 */
export function createRealRiders(parent, places, centre) {
  const figures = new Figures(RIDERS_MAX);
  figures.group.name = 'cable car riders';
  parent.add(figures.group);
  const cast = new Map(), far = { visible: true };
  let crowd = null;
  const member = (p) => {
    let m = cast.get(p.id);
    if (!m) {
      const seed = 71000 + p.id * 1009, crew = p.role === 'gripman' || p.role === 'conductor' || p.role === 'pusher';
      m = crowdMember(crew ? 8 * (CROWD_FILES.length * (90 + p.id % 7) + CREW[p.role === 'conductor' || p.role === 'pusher' && p.id % 2 ? 1 : 0]) : seed,
        { slot: crew ? undefined : p.id, height: 1.6 + 0.24 * rand(seed, 1), build: 1.2 * rand(seed, 2) - 0.6 });
      cast.set(p.id, m);
    }
    return m;
  };
  crowd = livingCrowd(parent, figures, (t) => places().slice(0, RIDERS_MAX).map((p) => {
    const m = member(p);
    const at = p.pole ? toOwn(p.pole, p) : null;
    const holds = at ? (at[0] > 0 ? 'wrR' : 'wrL') : null; // (the fingers close round the pole)
    closeOn(crowd?.near, m, holds, at, p);
    return { m, wx: p.wx, wy: p.wy, wz: p.wz, wh: p.wh, pose: riderPose(m.d, p.kind, p.role, t, m.seed, at, m.nudge) };
  }), { centre, radius: RIDERS_M, far, shade: 0, max: 16, knock: false });
  return crowd && { crowd, shown: (eye) => shownFrom(eye, centre) };
}
