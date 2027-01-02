// The real bodies of the park's groups and the street acts, as the web game's
// waterfront/park-life/index.js gives them on a computer: one pool of park-life/near-bodies.js
// skinned bodies for all of them (places.mjs liveCaps: 14), and in every frame its update hands the
// pool the grown-ups nearest the camera (skinnedFirst: within a reach that is NEAR_M while the car
// goes faster than REACH_FROM and NEAR_FAR_M when it is slower, moving REACH_MPS a second between
// them (bodyReach); a street act's people within NEAR_M at most, and no more than ACT_NEAR_MAX of
// them beyond near-bodies.js's CLOSE_M; somebody tumbling first, then the nearest), the pool's
// choose() takes the first 14 whose outfit is ready, and each chosen one is posed in their body
// from the joints their figure would take, a cup closed in the hand that holds one
// (near.draw(e, j): `if (e.m.holds) grip(b, e.m.holds)`), the figure not drawn. Here every outfit is
// ready (the scene carries the crowd's bodies), and the eye sees all round (skinnedFirst handed no
// view, as index.js does on its low setting: nobody behind the camera gives up their body).
//
// Word for word (the drift guard pins the lines): bodyReach and skinnedFirst and their numbers.
// core/park-life.mjs makes one (createParkBodies), hands it each frame's draw list and the car's
// speed (choose), and asks it of each person it draws whether they are in a body (has); rows() are
// the chosen people as CROWD_BODY_ROW numbers for the app (their group the park group's id, below
// the place crowds' 9000s), which poses them in the near people's bodies (the kit's CrowdBodyPose)
// and hides their figures. What a chosen person holds or wears (index.js attachProp's `rec.near`
// branches: a cup in the closed hand, a phone in the palm, a hat lifted with the body) the core
// hands over as body props (core/park-life.mjs), for the app places them on the posed body.
import { FAN_JOINTS } from './fans.mjs';
import { CROWD_BODY_ROW, bodyFlags, outfitOf } from './crowd-bodies.mjs';

/**
 * index.js: `export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, NEAR_FAR_M = 60, SMALL_PROP_M = 120, ACT_NEAR_MAX = 5;`
 * and `export const REACH_FROM = 7, REACH_MPS = 25;`; near-bodies.js `export const CLOSE_M = 12;`; places.mjs
 * `liveCaps(low)`: `{ groups: 20, near: 14 }`. The first id is the near people's id of the park's bodies
 * (apart from the fans' 9e6 and the place crowds' 10e6): firstId + group * 64 + member.
 */
export const PARK_BODIES = Object.freeze({ max: 14, nearM: 26, nearFarM: 60, actNearMax: 5, reachFrom: 7, reachMps: 25, close: 12, firstId: 11e6 });
const NEAR_M = PARK_BODIES.nearM, NEAR_FAR_M = PARK_BODIES.nearFarM, ACT_NEAR_MAX = PARK_BODIES.actNearMax, CLOSE_M = PARK_BODIES.close;
const REACH_MPS = PARK_BODIES.reachMps;

/** What near-bodies.js grip closes a hand around (index.js: `const HELD_UPRIGHT = new Set(['cup', 'cone', 'bottle']);`). */
export const HELD_UPRIGHT = new Set(['cup', 'cone', 'bottle']);

/** The hand holding a cup, in a row's flags beside FAN_BODY_FLAGS: near-bodies.js grip(b, e.m.holds). */
export const PARK_BODY_FLAGS = Object.freeze({ holdL: 32, holdR: 64 });

/** index.js bodyReach, word for word. */
export const bodyReach = (was, moving, dt) => { const to = moving ? NEAR_M : NEAR_FAR_M; return was + Math.max(-REACH_MPS * dt, Math.min(REACH_MPS * dt, to - was)); };

/**
 * index.js skinnedFirst, word for word: the adults close enough for a skinned body, nearest first,
 * with at most ACT_NEAR_MAX of the street acts' people beyond CLOSE_M.
 */
export function skinnedFirst(list, reach = NEAR_M, view = null) {
  let acting = 0;
  const seen = (e) => !view || e.dist < 5 || (e.wx - view.x) * view.dx + (e.wz - view.z) * view.dz > 0.5 * Math.hypot(e.wx - view.x, e.wz - view.z);
  return list.filter((e) => e.m.kind === 'adult' && e.dist < (e.g.act ? Math.min(reach, NEAR_M) : reach) && seen(e)).sort((a, b) => !!b.body - !!a.body || a.dist - b.dist)
    .filter((e) => !e.g.act || acting++ < ACT_NEAR_MAX || e.dist < CLOSE_M);
}

/** The near people's id of a park group's member in a body. */
export const parkBodyId = (group, member) => PARK_BODIES.firstId + group * 64 + member;

/** The park's one pool of bodies. */
export function createParkBodies({ max = PARK_BODIES.max } = {}) {
  // (index.js: `let reach = NEAR_FAR_M;`)
  let reach = NEAR_FAR_M, chosen = new Set(), out = new Float64Array(0), files = [], count = 0;
  const flat = Float64Array.of();
  return {
    /**
     * This frame's bodies of the draw list (index.js `reach = bodyReach(reach, !onFoot && speed > REACH_FROM, dt);`
     * then `const nearSet = near.choose(skinnedFirst(drawList, low ? NEAR_M : reach, low ? null : view));`).
     */
    choose(drawList, moving, dt) {
      reach = bodyReach(reach, moving, dt);
      chosen = new Set();
      for (const e of skinnedFirst(drawList, reach, null)) {
        if (chosen.size >= max) break;
        chosen.add(e);
      }
      return chosen;
    },
    /** Whether an entry of this frame's draw list is in a body. */
    has: (e) => chosen.has(e),
    /** Writes the chosen people's rows, once each has the joints their figure takes (`joints`: entry to joints). */
    write(joints) {
      if (out.length < chosen.size * CROWD_BODY_ROW) out = new Float64Array(max * CROWD_BODY_ROW);
      count = 0;
      for (const e of chosen) {
        const j = joints.get(e);
        if (!j) continue;
        let n = count * CROWD_BODY_ROW;
        files[count] = outfitOf(e.m);
        out[n++] = e.g.id; out[n++] = e.i; out[n++] = -1;
        out[n++] = e.wx; out[n++] = e.wy; out[n++] = e.wz; out[n++] = e.wh; out[n++] = e.m.d.H;
        out[n++] = j.mouth ?? 0;
        out[n++] = bodyFlags(e) | (e.m.holds === 'wrL' ? PARK_BODY_FLAGS.holdL : e.m.holds === 'wrR' ? PARK_BODY_FLAGS.holdR : 0);
        for (const [k, size] of FAN_JOINTS) for (let i = 0; i < size; i++) out[n++] = j[k][i];
        count++;
      }
    },
    /** Nobody is drawn now: no bodies, and the reach as the game starts it. */
    clear() { chosen = new Set(); count = 0; },
    /** The reach now (m). */
    get reach() { return reach; },
    /** How many are in bodies now. */
    count: () => count,
    /**
     * The chosen people, CROWD_BODY_ROW numbers each, in skinnedFirst's order: `bodyOf(file)` the scene's
     * near body of a crowd file (-1 where it has none).
     */
    rows(bodyOf = () => -1) {
      if (!count) return flat;
      const rows = out.slice(0, count * CROWD_BODY_ROW);
      for (let k = 0; k < count; k++) rows[k * CROWD_BODY_ROW + 2] = bodyOf(files[k]);
      return rows;
    },
    /** The files their bodies are: for tests. */
    files: () => files.slice(0, count),
  };
}
