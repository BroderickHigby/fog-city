// The drawn body of a person who leaps, is knocked over or gets up (tumble.mjs): its skeleton follows the fourteen joints.
import { createRiderBody } from '../skateboard/body.js';

/** One for each body that may fall. Call restore() before the body's own clip moves it, pose(root, w) after. */
export function createTumbleBody() {
  const body = createRiderBody();
  return {
    restore: body.restore,
    /** True while the skeleton is the tumble's. */
    pose(root, w) {
      const f = w.fall;
      if (!f?.points || !root) return false;
      root.updateMatrixWorld(true);
      const ahead = [Math.sin(w.heading), 0, -Math.cos(w.heading)];
      // (on their feet the shoes point ahead; in the air and on the ground they go with the shins)
      return body.pose(root, f.points, null, f.phase === 'up' || f.phase === 'windup' ? [ahead, ahead] : null);
    },
  };
}
