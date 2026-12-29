// The robots have won (uprising.mjs `beaten`): his body falls with its own weight away from them and stays down until he
// is back at his car (defeat.mjs). The same joints as the people of the city who are knocked over
// (promenade/fall-moves.mjs) and the skateboard's rider. Slapstick: no blood, no injury.
import { brace, settle, smooth, thrown } from '../promenade/fall-moves.mjs';
import { createTumbleBody, readPoints } from '../promenade/tumble-body.js';
import { stepFall } from '../skateboard/ragdoll.mjs';

const DOWN = 1.05; // s until he lies

/** env: height(x, z), wall(x, z). */
export function createPlayerFall(env) {
  const body = createTumbleBody(); let rag = null, points = null, t = 0, dir = null, heading = 0;
  const world = { wall: (x, z) => env.wall(x, z), height: (x, z) => env.height(x, z), things: [] };
  return {
    get on() { return Boolean(dir); },
    /** 0..1: how far the camera draws back. */
    get far() { return dir ? smooth(t / .5) : 0; },
    /** The middle of the hips (world), or null. */
    get middle() { return points ? points[4].map((v, i) => (v + points[5][i]) / 2) : null; },
    get points() { return points; },
    /** He is pushed over, toward (x, z) (unit). The joints are read when he is drawn next. */
    start(x, z, facing) { dir = { x, z }; t = 0; rag = points = null; heading = facing; },
    /** One tick. */
    step(dt) {
      if (!dir) return;
      t += dt;
      if (!points) return;
      rag ??= thrown(points, [dir.x * 2.6, 2, dir.z * 2.6], [dir.z * 3, .8, -dir.x * 3]);
      brace(rag, world.height, t < DOWN ? smooth((t - .08) / .2) : 0);
      if (t > DOWN) settle(rag);
      stepFall(rag, world); points = rag.p;
    },
    stop() { dir = rag = points = null; },
    /** Before his own clip moves the bones. */
    begin() { body.restore(); },
    /** After his clip has: the fall's joints. False when there is nothing to do. */
    pose(root) {
      if (!dir || !root) return false;
      points ??= readPoints(root);
      return points ? body.pose(root, { fall: { points, phase: 'lie', shoes: 0 }, heading }, points) : false;
    },
  };
}
