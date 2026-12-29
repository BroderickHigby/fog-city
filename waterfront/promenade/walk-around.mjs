// The way on foot between the cab and the sidewalk when a parked car stands in between (a fare's
// stop beside a parked row, journey.mjs openCurb): the shortest line around the bodies.
// Pure and deterministic, like the crowd that uses it.

/** Room (m) a walker keeps from a body. */
export const ROOM = 0.4;

const inBox = (box, p) => {
  const dx = p.x - box.x, dz = p.z - box.z, s = Math.sin(box.heading), c = Math.cos(box.heading);
  return { across: dx * c + dz * s, along: dx * s - dz * c };
};
/** Distance (m) from a point to a body's outline; negative inside it. */
export function clearance(box, p) {
  const { across, along } = inBox(box, p);
  const a = Math.abs(across) - box.hw, b = Math.abs(along) - box.hl;
  return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
}
/** How far a body's outline can grow as a rectangle before it reaches a point (`crosses` grows it that way). */
const roomAt = (box, p) => {
  const { across, along } = inBox(box, p);
  return Math.max(Math.abs(across) - box.hw, Math.abs(along) - box.hl);
};
function crosses(box, room, from, to) {
  const a = inBox(box, from), b = inBox(box, to);
  let lo = 0, hi = 1;
  for (const [start, end, half] of [[a.across, b.across, box.hw + room], [a.along, b.along, box.hl + room]]) {
    const d = end - start;
    if (Math.abs(d) < 1e-7) { if (Math.abs(start) >= half) return false; continue; }
    const u = (-half - start) / d, v = (half - start) / d;
    lo = Math.max(lo, Math.min(u, v));
    hi = Math.min(hi, Math.max(u, v));
  }
  return hi - lo > 1e-6;
}
/**
 * Points to walk through from `from` to `to` (`to` last) around `boxes` ({x,z,heading,hl,hw}).
 * An end that is already closer to a body than ROOM keeps the room it has. With no way around, straight on.
 */
export function wayAround(from, to, boxes, blocked = () => false) {
  const near = [];
  for (const box of boxes) {
    const room = Math.min(ROOM, roomAt(box, from) - .01, roomAt(box, to) - .01);
    if (room > -.02) near.push({ box, room });
  }
  // (a wall or a post on the way counts too, but not at the ends: a rider may wait right beside one)
  const open = (a, b) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .3);
    for (let i = 1; i < n; i++) if (blocked(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
    return true;
  };
  const free = (a, b) => !near.some(({ box, room }) => crosses(box, room, a, b)) && open(a, b);
  if (free(from, to)) return [{ x: to.x, z: to.z }];
  const nodes = [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];
  for (const { box, room } of near) {
    const s = Math.sin(box.heading), c = Math.cos(box.heading), w = box.hw + room + .02, l = box.hl + room + .02;
    for (const [i, j] of [[-w, -l], [-w, l], [w, -l], [w, l]]) {
      const p = { x: box.x + i * c + j * s, z: box.z + i * s - j * c };
      if (!near.some((o) => roomAt(o.box, p) < o.room) && !blocked(p.x, p.z)) nodes.push(p);
    }
  }
  const far = nodes.map((_, i) => (i ? Infinity : 0)), back = nodes.map(() => -1), done = nodes.map(() => false);
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && far[i] < Infinity && (at < 0 || far[i] < far[at])) at = i;
    if (at < 0) return [nodes[1]];
    if (at === 1) break;
    done[at] = true;
    for (let i = 1; i < nodes.length; i++) {
      const d = far[at] + Math.hypot(nodes[i].x - nodes[at].x, nodes[i].z - nodes[at].z);
      if (!done[i] && d < far[i] && free(nodes[at], nodes[i])) { far[i] = d; back[i] = at; }
    }
  }
  const way = [];
  for (let i = 1; i > 0; i = back[i]) way.unshift(nodes[i]);
  return way;
}

/** Middle of a walker to the middle of the player who stands on their line (m); they swing out over this much of the way (m). */
export const BODIES = .72, SWING = 1.7;
/**
 * The last word on a walker's place: (w.x, w.z) is a point of their own path along (tx, tz), and it moves to the
 * side while that line runs through the player on foot. For a crossing: on a sidewalk the crowd's own steering does it
 * (crowd.mjs giveRoom). `w.aside` (m) eases, so nobody jumps.
 */
export function aroundPlayer(w, player, tx, tz, floor, dt) {
  let want = 0, aside = w.aside ?? 0;
  if (player && Math.abs(player.speed ?? 0) < 2 && Math.abs((player.y ?? floor) - floor) < 1.8) {
    const dx = player.x - w.x, dz = player.z - w.z, along = dx * tx + dz * tz;
    if (Math.abs(along) < SWING) {
      const across = dz * tx - dx * tz, side = aside ? Math.sign(aside) : across > 0 ? -1 : 1;
      want = across + side * BODIES * Math.cos(Math.PI * along / (2 * SWING)) ** 2;
      if (want * side < 0 || Math.abs(across) >= BODIES) want = 0;
    }
  }
  if (!want && !aside) return;
  const most = Math.max(1.6, (w.v ?? 0) * 1.1) * dt;
  aside += Math.max(-most, Math.min(most, want - aside));
  w.aside = aside;
  w.x -= tz * aside; w.z += tx * aside;
}
