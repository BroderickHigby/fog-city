import { DRAWN_LIFT_M } from './plan.mjs';

/** Cross sections of a line: p(off, y) is the point `off` metres right of its middle, y over the road. */
export function sections(line) {
  let s = 0;
  return line.at.map((q, i, at) => {
    const a = at[Math.max(0, i - 1)], b = at[Math.min(at.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
    if (i) s += Math.hypot(q[0] - at[i - 1][0], q[1] - at[i - 1][1]);
    const y = q[2] + DRAWN_LIFT_M;
    return { x: q[0], z: q[1], y, s, dx, dz, left: q[3], right: q[4], drawLeft: q[5], drawRight: q[6], lanes: q[7], kind: q[8], wall: q[9],
      p: (off, up = 0) => [q[0] - dz * off, y + up, q[1] + dx * off] };
  });
}

/** Where the lane lines lie on a section: [offset, color, dashed]. */
export function laneLines(c) {
  const width = c.left + c.right, lane = Math.min(3.45, (width - .5) / c.lanes), rest = width - lane * c.lanes, first = -c.left + Math.min(1.25, rest * .3);
  return [[first, 'yellow', false], ...Array.from({ length: c.lanes - 1 }, (_, i) => [first + lane * (i + 1), 'white', true]), [first + lane * c.lanes, 'white', false]];
}
