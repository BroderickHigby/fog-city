// The drawn body of a person who leaps, is knocked over or gets up (tumble.mjs): its skeleton follows the fourteen joints.
import { Vector3 } from 'three';
import { createRiderBody } from '../skateboard/body.js';
import { BODY, J, JOINTS, add, mix, sub, unit } from '../skateboard/points.mjs';

const NAMES = Object.entries({ shL: 'L_UpperArm', shR: 'R_UpperArm', hipL: 'L_Thigh', hipR: 'R_Thigh', elL: 'L_Forearm', haL: 'L_Hand', elR: 'R_Forearm', haR: 'R_Hand', knL: 'L_Calf', anL: 'L_Foot', knR: 'R_Calf', anR: 'R_Foot' });

const at = new Vector3();
/** The fourteen joints of a drawn body (public/models/crowd skeleton), or null. */
export function readPoints(root) {
  const joint = (name) => { const b = root.getObjectByName('Bip01_' + name); return b ? b.getWorldPosition(at).toArray() : null; };
  root.updateMatrixWorld(true);
  const P = Array(JOINTS), head = joint('Head');
  for (const [k, n] of NAMES) P[J[k]] = joint(n);
  if (!head || P.slice(2).some((p) => !p)) return null;
  const neck = mix(P[J.shL], P[J.shR], .5), up = unit(sub(head, neck));
  P[J.neck] = add(neck, up, BODY.neck); P[J.crown] = add(P[J.neck], up, BODY.head);
  return P;
}

/** One for each body that may fall. Call restore() before the body's own clip moves it, pose(root, w) after. */
export function createTumbleBody() {
  const body = createRiderBody();
  return {
    restore: body.restore,
    /** True while the skeleton is the tumble's. */
    pose(root, w, points = w.fall?.points) {
      const f = w.fall;
      if (!f || !points || !root) return false;
      root.updateMatrixWorld(true);
      const ahead = [Math.sin(w.heading), 0, -Math.cos(w.heading)];
      // (on their feet the shoes point ahead; in the air and on the ground they go with the shins, and as they get up
      // from the one to the other)
      const shoes = f.phase === 'air' || f.phase === 'lie' || (f.phase === 'up' && !(f.shoes > 0)) ? null : [ahead, ahead];
      return body.pose(root, points, f.look ?? null, shoes);
    },
  };
}
