// The web game's waterfront/park-life/near-crowd.js for the drive: the pieces every place's crowd shares.
// The game draws a place's people through createNearCrowd (on a computer the nearest as real bodies,
// everyone else as the park's figures) and, within FOLKS_M of the camera, makes each one a person the
// player's car can knock over: their persons go to `promenade.state.others` through crowdFolks(), the
// crowd's tumble throws them, and the next draw shows them where the fall has them. Here every one is a
// figure written by the game's own figures.js through the park life's part recorder, and those within
// FOLKS_M of the cab are persons the core's crowd tumbles, as on a computer.
//
// Word for word (the drift guard pins the lines): crowdMember, alive, thereAndBack and the draw's meet.
// One difference: the game's persons are numbered by a counter of the module (`let nextId = 8e6`) that
// every crowd of the page shares; here each drive core keeps its own (crowdIds()), shared by its crowds,
// so two drives in one process number theirs alike.
import { rand, bodyDims, solvePose } from '../../waterfront/park-life/rig.mjs';
import { jointsOf, pointsOf } from '../../waterfront/park-life/tumbled.mjs';
import { upright } from '../../waterfront/promenade/tumble.mjs';
import { characterFor, CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { lookLike } from './park-life.mjs';

const TAU = Math.PI * 2;
/** near-crowd.js: `const FOLKS_M = 70;` and `let nextId = 8e6`. */
export const NEAR_CROWD = Object.freeze({ folksM: 70, firstId: 8e6 });
const FOLKS_M = NEAR_CROWD.folksM;

/** The persons' numbers of one drive: every crowd of it takes the next. */
export const crowdIds = () => ({ next: NEAR_CROWD.firstId });

/**
 * near-crowd.js crowdMember: somebody of a crowd, the rig size and a look whose shirt matches the real body's.
 * `slot` is the place in the crowd's list: neighbors in the list never get the same person.
 */
export function crowdMember(seed, { slot, height, build, look = {} }) {
  const n = CROWD_FILES.length;
  if (slot !== undefined) seed += 8 * (n + characterFor(slot) - (seed >>> 3) % n); // (near-bodies.js picks the file from seed >>> 3)
  const m = { kind: 'adult', role: 'visitor', seed, d: bodyDims({ height, build }) };
  m.look = Object.assign(lookLike(m), look);
  return m;
}

/** near-crowd.js alive: adds breath and small turns of the head and the weight to a pose of somebody who stands or sits. */
export function alive(pose, t, seed) {
  const a = (seed % 97) / 97 * TAU, slow = Math.sin(t * 0.43 + a) + 0.6 * Math.sin(t * 0.171 + 2.3 * a);
  return { ...pose,
    cBend: (pose.cBend ?? 0) + 0.012 * Math.sin(t * 1.5 + a),
    cTurn: (pose.cTurn ?? 0) + 0.035 * slow,
    hTurn: (pose.hTurn ?? 0) + 0.2 * slow,
    hNod: (pose.hNod ?? 0) + 0.04 * Math.sin(t * 0.61 + 1.7 * a) };
}

/** near-crowd.js thereAndBack: walks `length` metres there and back, with a short stop at each end. Returns the place, the walked metres and the turn. */
export function thereAndBack(t, length, speed, stop = 1.6) {
  const leg = length / speed, half = leg + stop, k = ((t % (2 * half)) + 2 * half) % (2 * half);
  const back = k >= half, u = back ? k - half : k, moving = u < leg, done = moving ? u * speed : length;
  // the turn takes the stop
  const turning = Math.max(0, Math.min(1, (u - leg) / stop));
  const turn = Math.PI * turning * turning * (3 - 2 * turning);
  return { s: back ? length - done : done, metres: done, moving, turn: back ? Math.PI + turn : turn };
}

/**
 * The meeting with the car of near-crowd.js's createNearCrowd, for a place whose frame is the world's
 * (yaw 0): `ids` the drive's numbers, `floorAt(x, z)` the height the fallen lie on (main.js stepCrowds's
 * floor, `(x, z) => sidewalk(x, z) ?? ground(x, z)`). meet(e) is near-crowd.js's meet; begin() starts a
 * frame's persons; rest() lets them go (near-crowd.js rest: nobody near any more).
 */
export function createCrowdMeeting({ ids, floorAt = null }) {
  let folks = [];
  /** near-crowd.js meet: the entry of somebody the car can reach, as given, or where their fall has them. */
  function meet(e, yaw = 0) {
    const { m } = e;
    if (e.dist > FOLKS_M || m.kind !== 'adult') { if (m.person) m.person.fall = null; return e; }
    const w = m.person ??= { id: ids.next++, type: 'walker', knockable: true, v: 0, pointsNow: () => m.drawn && pointsOf(m.drawn.j, m.d, m.drawn.at) };
    const x = e.wx, y = e.wy, z = e.wz, heading = e.wh + yaw;
    folks.push(w);
    if (!w.fall) { w.x = x; w.y = y; w.z = z; w.heading = heading; return e; }
    Object.assign(w.fall.home, { x, z, heading });
    const floor = floorAt ? y + floorAt(w.x, w.z) - floorAt(x, z) : y, body = w.fall.points ?? upright(w, floor);
    return { ...e, wx: w.x, wy: floor, wz: w.z, wh: w.heading - yaw, pose: { ground: true }, body, at: { x: w.x, y: floor, z: w.z, heading: w.heading }, after: null };
  }
  return {
    meet,
    begin() { folks = []; },
    rest() { for (const w of folks) w.fall = null; folks = []; },
    /** The persons the car can knock over, as the last frame met them (near-crowd.js folks(), through crowdFolks()). */
    folks: () => folks,
  };
}

/**
 * near-crowd.js draw's figure of one entry, written by figures.js through `recorder` (core/park-life.mjs
 * partRecorder): drawn from its fall's points or its pose, the person told where it is drawn. Returns its parts.
 */
export function drawFigure(recorder, e) {
  const j = e.body ? jointsOf(e.body, e.m.d, e.at) : solvePose(e.m.d, e.pose);
  if (e.m.person) e.m.drawn = { j, at: e.at ?? { x: e.m.person.x, y: e.m.person.y, z: e.m.person.z, heading: e.m.person.heading } };
  recorder.fig.person([e.wx, e.wy, e.wz], e.wh, j, e.m.d, e.m.look);
  return recorder.take();
}

/** A place's crowd as a park group (core/park-life.mjs info()): its members' shapes and colours, standing. */
export function restLayout(recorder, members, stand) {
  return members.map((m) => { recorder.fig.person([0, 0, 0], 0, solvePose(m.d, stand(m.d)), m.d, m.look); return recorder.take().map(([shape, , , , , color]) => [shape, ...color]); });
}

/** A crowd's figures as core/park-life.mjs packed() writes a group's: 12 numbers a part from `origin`, zeros for those not drawn. */
export function packFigures(out, from, members, drawnParts, origin) {
  const [ox, oy, oz] = origin;
  let o = from;
  members.forEach((member, i) => {
    const p = drawnParts[i];
    if (!p) { for (let k = 0; k < member.length * 12; k++) out[o++] = 0; return; }
    for (const [, X, Y, Z, P] of p) {
      out[o++] = X[0]; out[o++] = X[1]; out[o++] = X[2];
      out[o++] = Y[0]; out[o++] = Y[1]; out[o++] = Y[2];
      out[o++] = Z[0]; out[o++] = Z[1]; out[o++] = Z[2];
      out[o++] = P[0] - ox; out[o++] = P[1] - oy; out[o++] = P[2] - oz;
    }
  });
  return out;
}

export { rand };
