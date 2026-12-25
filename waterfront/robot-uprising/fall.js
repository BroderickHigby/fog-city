// The player goes down (uprising.mjs FALL says when and for how long): his body falls with its own weight away from the
// robots, lies there a moment, and gets up over his hands and one knee. The same joints as the people of the city who are
// knocked over (promenade/fall-moves.mjs) and the skateboard's rider.
import { FALL } from './uprising.mjs';
import { brace, clamp, gettingUp, settle, smooth, thrown } from '../promenade/fall-moves.mjs';
import { createTumbleBody, readPoints } from '../promenade/tumble-body.js';
import { stepFall } from '../skateboard/ragdoll.mjs';

/** env: height(x, z), wall(x, z). */
export function createPlayerFall(env) {
  const body = createTumbleBody(); let rag = null, rise = null, points = null, t = 0, dir = null, heading = 0;
  const world = { wall: (x, z) => env.wall(x, z), height: (x, z) => env.height(x, z), things: [] };
  const api = {
    get on() { return Boolean(dir); },
    /** 0..1: how far the camera draws back. */
    get far() { return dir ? smooth(t / .5) * (1 - smooth((t - FALL.down - FALL.lie - FALL.up * .55) / (FALL.up * .45))) : 0; },
    /** The middle of the hips (world), or null. */
    get middle() { return points ? points[4].map((v, i) => (v + points[5][i]) / 2) : null; },
    get points() { return points; },
    /** He is pushed over, toward (x, z) (unit). The joints are read when he is drawn next. */
    start(x, z, facing) { dir = { x, z }; t = 0; rag = rise = points = null; heading = facing; },
    /** One tick. */
    step(dt) {
      if (!dir) return;
      t += dt;
      if (!points) return;
      if (t < FALL.down + FALL.lie) {
        rag ??= thrown(points, [dir.x * 2.1, 1.3, dir.z * 2.1], [dir.z * 2.6, .7, -dir.x * 2.6]);
        brace(rag, world.height, t < FALL.down ? smooth((t - .08) / .2) : 0);
        if (t > FALL.down) settle(rag);
        stepFall(rag, world); points = rag.p;
      } else { rise ??= gettingUp(points.map((p) => [...p]), world.height); points = rise.at(clamp((t - FALL.down - FALL.lie) / FALL.up, 0, 1)); }
    },
    /** Where he stands now: {x, z, heading}, or null when he never fell in sight. */
    stop() { const at = rise ? { x: rise.x, z: rise.z, heading: rise.heading } : null; dir = rag = rise = points = null; return at; },
    /** Before his own clip moves the bones. */
    begin() { body.restore(); },
    /** After his clip has: the fall's joints. False when there is nothing to do. */
    pose(root) {
      if (!dir || !root) return false;
      points ??= readPoints(root);
      if (!points) return false;
      const up = clamp((t - FALL.down - FALL.lie) / FALL.up, 0, 1);
      return body.pose(root, { fall: { points, phase: up > 0 ? 'up' : 'lie', shoes: up > .55 ? 1 : 0 }, heading: rise?.heading ?? heading }, points);
    },
  };
  return api;
}
