// The taxi over the California St crest and the climbing cable car, in node (the game's own car step through
// cablecar-jump/jump-sim.mjs jumpOver): for jump.spec-node.mjs and the tuning of index.js CALIFORNIA.
import { jumpOver } from '../cablecar-jump/jump-sim.mjs';
import { carPose, LINE } from './line.mjs';

/** The taxi's tyre-bottom clearance over the cable car's (pitched) roof along its flight, the car climbing so its
 *  centre is `under` m past the lip when the taxi is there. Returns jumpOver's record plus { clear, clearAt }. */
export function overCar({ world, route, ground, lip, v, lane = LINE.track, under, tow = 120, after = 120, roof = 3.2 }) {
  const r = jumpOver({ world, route, ground, lip, v, offset: lane, tow, after });
  // the time of each path sample from the lip (path samples are 1/60 s apart)
  const i0 = r.path.findIndex((q) => q.u >= under);
  let clear = Infinity, clearAt = null;
  r.path.forEach((q, i) => {
    const cu = under + LINE.speed * (i - i0) / 60, c = carPose(route, ground, lip + cu);
    const along = q.u - cu;
    if (Math.abs(along) > LINE.length / 2 + 2.3) return;
    const top = c.y + Math.tan(c.pitch) * Math.max(-LINE.length / 2, Math.min(LINE.length / 2, along)) + roof;
    if (q.y - top < clear) { clear = q.y - top; clearAt = +q.u.toFixed(1); }
  });
  return { ...r, clear, clearAt };
}
