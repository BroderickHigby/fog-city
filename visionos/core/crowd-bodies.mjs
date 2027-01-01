// The real bodies of a place's crowd, as the web game's waterfront/park-life/near-crowd.js
// createNearCrowd gives them on a computer: each crowd has its own pool of park-life/near-bodies.js
// skinned bodies (CROWD_NEAR_MAX), and in every frame its draw hands the pool the people nearest
// the camera (nearestInView: within CROWD_NEAR_M, everybody within near-bodies.js's CLOSE_M and at
// most FAR_BODIES beyond it, nearest first), the pool's choose() takes the first CROWD_NEAR_MAX of
// them whose outfit is ready, and each chosen one is posed in their body from the joints their
// figure would take (near.draw(e, j), the figure not drawn). Here every outfit is ready (the scene
// carries the crowd's bodies), and the eye sees all round: the game's nearestInView counts only
// those in the camera's view, but the rider can turn to any of them, so it is handed no direction
// (its own `l < 0.3`: everybody round the eye is seen), as the race's fans are chosen round the cab.
//
// Word for word (the drift guard pins the lines): nearestInView and its constants. A crowd makes one
// (createCrowdBodies), adds each person it draws in a frame (add(e, member), after its figure, so
// that the joints the figure took are the body's: near-crowd.js `e.m.drawn`), and ends the frame
// with end(eye); rows() are the chosen people as CROWD_BODY_ROW numbers for the app, which poses
// them in the near people's bodies (the kit's CrowdBodyPose) and hides their figures.
import { FAN_JOINTS, FAN_BODY_FLAGS } from './fans.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';

/** near-crowd.js: `export const CROWD_NEAR_MAX = 14, FAR_BODIES = 8, CROWD_NEAR_M = 45;`; near-bodies.js: `export const CLOSE_M = 12;` */
export const CROWD_BODIES = Object.freeze({ max: 14, far: 8, reach: 45, close: 12, firstId: 10e6 });
const CROWD_NEAR_MAX = CROWD_BODIES.max, FAR_BODIES = CROWD_BODIES.far, CROWD_NEAR_M = CROWD_BODIES.reach, CLOSE_M = CROWD_BODIES.close;

/**
 * A chosen person's numbers: their crowd (its park group's id) and their place in its cast, the near
 * body they wear (the crowd's file near-bodies.js outfitOf deals; -1 for one the scene lacks), where
 * they stand and face (the entry's wx, wy, wz, wh), bodyDims's H, the mouth, the switches pose()
 * reads (FAN_BODY_FLAGS), then the joints as FAN_JOINTS lays them (in their own frame).
 */
export const CROWD_BODY_HEAD = Object.freeze(['group', 'member', 'body', 'x', 'y', 'z', 'heading', 'H', 'mouth', 'flags']);
export const CROWD_BODY_ROW = CROWD_BODY_HEAD.length + FAN_JOINTS.reduce((n, [, k]) => n + k, 0);
/** near-bodies.js outfitOf, word for word: the crowd file a member's body wears. */
export const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];
/** The near people's id of a crowd's member in a body: their own, apart from every other person's. */
export const crowdBodyId = (group, member) => CROWD_BODIES.firstId + (group - 9000) * 1000 + member;

/** near-crowd.js nearestInView, word for word: the nearest people the camera can see, nearest first (those beside the player always count). */
export function nearestInView(entries, eye, dir, reach = CROWD_NEAR_M) {
  const l = Math.hypot(dir.x, dir.z);
  const seen = (e) => {
    if (e.dist < 5 || l < 0.3) return true;
    const dx = e.wx - eye.x, dz = e.wz - eye.z;
    return (dx * dir.x + dz * dir.z) / l > 0.5 * Math.hypot(dx, dz);
  };
  return entries.filter((e) => e.dist < reach && seen(e)).sort((a, b) => a.dist - b.dist)
    .filter((e, i) => e.dist < CLOSE_M || i < FAR_BODIES);
}

/** No direction: everybody round the eye is seen (nearestInView's `l < 0.3`). */
const ROUND = Object.freeze({ x: 0, z: 0 });

/** The switches near-bodies.js pose reads of an entry (FAN_BODY_FLAGS), and whether its look is a print. */
export function bodyFlags(e) {
  const F = FAN_BODY_FLAGS, p = e.pose ?? {};
  const upright = (e.m.role === 'dancer' || e.m.role === 'visitor') && !p.ground;
  return (upright ? F.upright : 0) | (p.pointL ? F.pointL : 0) | (p.pointR ? F.pointR : 0) | (p.ground ? F.ground : 0) | (e.m.look?.print ? F.print : 0);
}

/** One crowd's bodies. `group`: its park group's id. */
export function createCrowdBodies({ group }) {
  let list = [], out = new Float64Array(0), files = [], count = 0;
  const flat = Float64Array.of();
  return {
    /** A new frame: nobody added yet. */
    begin() { list = []; },
    /** Somebody drawn this frame (after their figure: their joints are `e.m.drawn.j`), `member` their place in the cast. */
    add(e, member) { if (e.m.drawn) list.push({ e, member }); },
    /** Chooses this frame's bodies round `eye` ({ x, y, z }: the entries' `dist` is from it). */
    end(eye) {
      const byEntry = new Map(list.map((a) => [a.e, a]));
      const chosen = nearestInView(list.map((a) => a.e), eye, ROUND, CROWD_NEAR_M).slice(0, CROWD_NEAR_MAX);
      if (out.length < chosen.length * CROWD_BODY_ROW) out = new Float64Array(CROWD_NEAR_MAX * CROWD_BODY_ROW);
      count = 0;
      for (const e of chosen) {
        const { member } = byEntry.get(e), j = e.m.drawn.j;
        let n = count * CROWD_BODY_ROW;
        files[count] = outfitOf(e.m);
        out[n++] = group; out[n++] = member; out[n++] = -1;
        out[n++] = e.wx; out[n++] = e.wy; out[n++] = e.wz; out[n++] = e.wh; out[n++] = e.m.d.H;
        out[n++] = j.mouth ?? 0; out[n++] = bodyFlags(e);
        for (const [k, size] of FAN_JOINTS) for (let i = 0; i < size; i++) out[n++] = j[k][i];
        count++;
      }
      list = [];
    },
    /** Nobody is drawn now: no bodies. */
    clear() { list = []; count = 0; },
    /** How many are in bodies now. */
    count: () => count,
    /**
     * The chosen people, CROWD_BODY_ROW numbers each, nearest first: `bodyOf(file)` the scene's near
     * body of a crowd file (-1 where it has none; the drive core's near record may come after the crowd).
     */
    rows(bodyOf = () => -1) {
      if (!count) return flat;
      const rows = out.slice(0, count * CROWD_BODY_ROW);
      for (let k = 0; k < count; k++) rows[k * CROWD_BODY_ROW + 2] = bodyOf(files[k]);
      return rows;
    },
    /** The files their bodies are, nearest first: for tests. */
    files: () => files.slice(0, count),
  };
}
