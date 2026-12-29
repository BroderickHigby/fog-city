// A loose street object as one solid box: it slides, tips, tumbles and comes to rest by its weight, its
// size and where its center of mass sits. Pure and deterministic: no three.js, no clock, no random.
//
// Why not the wreck engine (physics/engine.mjs)? That is a 1.6 MB download made for cars that lands only
// in a race with rockets. Street objects are hit from the first minute, on phones too, a few at a time,
// so they get this: a box against the ground, corner by corner, with impulses and friction.
//
// State: { x, y, z center of mass; q [x, y, z, w]; vx vy vz; wx wy wz (world); half [hx, hy, hz];
// low (height of the center of mass over the base); kg; ix iy iz (moments); floor; rest; still }.

export const BODY = Object.freeze({
  gravity: 9.81,
  /** Rubber, steel and wood on concrete, and how little an object bounces. */
  friction: 0.62, bounce: 0.18,
  /** Steps a tick and rounds of the ground solver a step. */
  steps: 3, rounds: 5,
  /** Air and joints: the share of speed and of spin lost a second. */
  drag: 0.12, spinDrag: 0.9,
  /** Slower than this for `settle` seconds, it sleeps (m/s, rad/s). */
  slow: 0.16, slowSpin: 0.35, settle: 0.35,
  /** No object spins faster than this (rad/s), or is thrown up faster (m/s: some 6 ft high). */
  spinMost: 14, riseMost: 6,
});

const CORNERS = [];
for (const a of [-1, 1]) for (const b of [0, 1]) for (const c of [-1, 1]) CORNERS.push([a, b, c]);

/** A body standing at (x, base, z), turned `yaw` about +y (as its layer draws it). */
export function makeBody({ x, y = 0, z, yaw = 0, kg, size: [w, h, d], low }) {
  const cy = h * low, k = kg / 12;
  return {
    x, y: y + cy, z, q: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
    kg, half: [w / 2, h / 2, d / 2], cy, floor: y,
    // (thin things, a bike rack, still have some width to turn about)
    ix: k * (h * h + Math.max(d, 0.2) ** 2), iy: k * (Math.max(w, 0.2) ** 2 + Math.max(d, 0.2) ** 2), iz: k * (Math.max(w, 0.2) ** 2 + h * h),
    rest: false, still: 0,
  };
}

/** v turned by q. */
export function turn(q, x, y, z) {
  const [a, b, c, w] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
}
const back = (q, x, y, z) => turn([-q[0], -q[1], -q[2], q[3]], x, y, z);

/** I^-1 applied to a world vector. */
function ease(s, x, y, z) {
  const [a, b, c] = back(s.q, x, y, z);
  return turn(s.q, a / s.ix, b / s.iy, c / s.iz);
}

/** How much a unit push along n at r (from the center) moves that point: 1/m + the turning part. */
export function give(s, rx, ry, rz, nx, ny, nz) {
  const cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx;
  const [a, b, c] = ease(s, cx, cy, cz);
  return 1 / s.kg + a * cx + b * cy + c * cz;
}

/** An impulse (jx, jy, jz) at r from the center. Changes `s`. A sleeping body needs wake() too. */
export function push(s, rx, ry, rz, jx, jy, jz) {
  s.vx += jx / s.kg; s.vy += jy / s.kg; s.vz += jz / s.kg;
  const [a, b, c] = ease(s, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx);
  s.wx += a; s.wy += b; s.wz += c;
}

export function wake(s) { s.rest = false; s.still = 0; }

export const velocityAt = (s, rx, ry, rz) => [s.vx + s.wy * rz - s.wz * ry, s.vy + s.wz * rx - s.wx * rz, s.vz + s.wx * ry - s.wy * rx];

/** Half the box's reach along a level direction (x, z), and its lowest and highest point. */
export function reach(s, dx, dz) {
  let along = 0;
  const [hx, hy, hz] = s.half;
  for (const [x, y, z, h] of [[1, 0, 0, hx], [0, 1, 0, hy], [0, 0, 1, hz]]) {
    const [ax, , az] = turn(s.q, x, y, z);
    along += Math.abs(ax * dx + az * dz) * h;
  }
  return along;
}
export function middle(s) {
  const [x, y, z] = turn(s.q, 0, s.half[1] - s.cy, 0);
  return [s.x + x, s.y + y, s.z + z];
}
export function span(s) {
  let low = Infinity, high = -Infinity;
  for (const [a, b, c] of CORNERS) {
    const y = s.y + turn(s.q, a * s.half[0], b * 2 * s.half[1] - s.cy, c * s.half[2])[1];
    low = Math.min(low, y); high = Math.max(high, y);
  }
  return [low, high];
}
/** How far it has tipped from upright, 0 to pi. */
export const tiltOf = (s) => Math.acos(Math.max(-1, Math.min(1, turn(s.q, 0, 1, 0)[1])));

/** One tick on the ground at height `floor`. Changes `s`. */
export function moveBody(s, dt, floor = s.floor) {
  if (s.rest) return s;
  s.floor = floor;
  const h = dt / BODY.steps;
  let grounded = false;
  for (let k = 0; k < BODY.steps; k++) grounded = small(s, h, floor) || grounded;
  const slow = grounded && Math.hypot(s.vx, s.vy, s.vz) < BODY.slow && Math.hypot(s.wx, s.wy, s.wz) < BODY.slowSpin;
  s.still = slow ? s.still + dt : 0;
  if (s.still > BODY.settle) { s.rest = true; s.vx = s.vy = s.vz = s.wx = s.wy = s.wz = 0; }
  return s;
}

function small(s, h, floor) {
  s.vy -= BODY.gravity * h;
  const touching = [];
  for (const [a, b, c] of CORNERS) {
    const [rx, ry, rz] = turn(s.q, a * s.half[0], b * 2 * s.half[1] - s.cy, c * s.half[2]);
    const deep = floor - (s.y + ry);
    if (deep < -0.004) continue;
    const vn = velocityAt(s, rx, ry, rz)[1];
    // (a real fall bounces a little; what sank in is lifted out gently)
    const aim = Math.max(vn < -1 ? -vn * BODY.bounce : 0, Math.min(1.2, Math.max(0, deep - 0.004) * 0.2 / h));
    touching.push({ rx, ry, rz, aim, n: 0, tx: 0, tz: 0, up: give(s, rx, ry, rz, 0, 1, 0), gx: give(s, rx, ry, rz, 1, 0, 0), gz: give(s, rx, ry, rz, 0, 0, 1) });
  }
  for (let i = 0; i < BODY.rounds; i++) for (const c of touching) {
    let v = velocityAt(s, c.rx, c.ry, c.rz);
    const n = Math.max(0, c.n + (c.aim - v[1]) / c.up);
    push(s, c.rx, c.ry, c.rz, 0, n - c.n, 0); c.n = n;
    v = velocityAt(s, c.rx, c.ry, c.rz);
    let tx = c.tx - v[0] / c.gx, tz = c.tz - v[2] / c.gz;
    const most = BODY.friction * c.n, l = Math.hypot(tx, tz);
    if (l > most) { tx *= most / l; tz *= most / l; }
    push(s, c.rx, c.ry, c.rz, tx - c.tx, 0, tz - c.tz); c.tx = tx; c.tz = tz;
  }
  const keep = Math.exp(-BODY.drag * h), spin = Math.exp(-BODY.spinDrag * h);
  s.vx *= keep; s.vz *= keep; s.vy = Math.min(s.vy, BODY.riseMost);
  s.wx *= spin; s.wy *= spin; s.wz *= spin;
  const w = Math.hypot(s.wx, s.wy, s.wz);
  if (w > BODY.spinMost) { const k = BODY.spinMost / w; s.wx *= k; s.wy *= k; s.wz *= k; }
  s.x += s.vx * h; s.y += s.vy * h; s.z += s.vz * h;
  const [x, y, z, r] = s.q, a = s.wx * h / 2, b = s.wy * h / 2, c = s.wz * h / 2;
  const q = [x + a * r + b * z - c * y, y + b * r + c * x - a * z, z + c * r + a * y - b * x, r - a * x - b * y - c * z];
  const l = Math.hypot(...q);
  s.q = q.map((v) => v / l);
  return touching.length > 0;
}
