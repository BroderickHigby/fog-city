// The speedboat of the heist, and the patrol boats behind it: how they move over the Bay.
// Pure: no three.js, no DOM. A boat is plain data, and a step returns a new one.
// Frame: metres, +x east, +z south; heading is a compass bearing in radians; y is the hull's height over flat water.
import { resolveCircleAll } from '../../src/sim/collide.ts';

export const BOAT = Object.freeze({
  top: 62, reverse: 7, thrust: 17, brake: 15, // m/s, m/s^2
  turnSlow: 1.25, turnFast: .62,              // rad/s at 12 m/s and at top speed
  slide: 1.9,                                 // per s: how fast a sideways slide dies (low: it carves wide)
  length: 9.4, beam: 2.7, radius: 2.4, gravity: 11,
});
/** The city's world for a boat: the shores and the piers, without the edge of the built streets, which runs over the Bay. */
export function bayWorld(world) {
  const { segments, cells } = world.walls, open = new Map();
  const wet = segments.map((w) => w.kind === 'shore' || w.kind === 'kerb');
  for (const [key, list] of cells) { const kept = list.filter((i) => wet[i]); if (kept.length) open.set(key, kept); }
  return { ...world, walls: { ...world.walls, cells: open } };
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const launch = ({ x, z, heading }, speed = 0) => ({ x, z, y: 0, heading, vx: Math.sin(heading) * speed, vz: -Math.cos(heading) * speed,
  vy: 0, yaw: 0, steer: 0, pitch: 0, roll: 0, air: false, deck: null, speed, slide: 0, t: 0 });

/**
 * The hulls in the way, for hullPush and wakeJump: { x, z, heading, speed, length, beam } each. Only the near ones.
 */
export const hullsNear = (hulls, x, z, range = 320) => hulls.filter((h) => Math.abs(h.x - x) < range && Math.abs(h.z - z) < range);

/** The shortest way out of a hull (a rounded box as long as the ship), or null when a boat of radius r is clear of it. */
export function hullPush(h, x, z, r) {
  const fx = Math.sin(h.heading), fz = -Math.cos(h.heading), half = Math.max(0, h.length / 2 - h.beam / 2), dx = x - h.x, dz = z - h.z;
  const a = clamp(dx * fx + dz * fz, -half, half), ex = dx - fx * a, ez = dz - fz * a, d = Math.hypot(ex, ez), reach = h.beam / 2 + r;
  if (d >= reach) return null;
  return d < 1e-6 ? { nx: -fz, nz: fx, push: reach } : { nx: ex / d, nz: ez / d, push: reach - d };
}

/** A floating ramp: metres long, wide, and high at its far end. */
export const RAMP = Object.freeze({ length: 15, beam: 14, height: 2.5 });
/** The ramp's height under a place (0 at its low end), or null beside it. */
export function rampHeight(r, x, z) {
  const fx = Math.sin(r.heading), fz = -Math.cos(r.heading), dx = x - r.x, dz = z - r.z, a = dx * fx + dz * fz;
  return Math.abs(a) > RAMP.length / 2 || Math.abs(-dx * fz + dz * fx) > RAMP.beam / 2 ? null : (a / RAMP.length + .5) * RAMP.height;
}

/** How far a point is inside (+) or outside (-) the V of a boat's wake, or null where that boat has none. */
function wakeSide(h, x, z) {
  if (h.speed < 2) return null;
  const fx = Math.sin(h.heading), fz = -Math.cos(h.heading), dx = x - h.x, dz = z - h.z, behind = h.length / 2 - (dx * fx + dz * fz);
  if (behind < 0 || behind > h.length * 1.6 + 40) return null;
  return h.beam / 2 + behind * .33 - Math.abs(-dx * fz + dz * fx);
}
/** The upward kick (m/s) of crossing a wake between two places: a big ship's wake is a real jump. */
export function wakeJump(hulls, x0, z0, x1, z1, speed) {
  if (speed < 22) return 0;
  let kick = 0;
  for (const h of hulls) {
    const a = wakeSide(h, x0, z0), b = wakeSide(h, x1, z1);
    if (a !== null && b !== null && (a > 0) !== (b > 0)) kick = Math.max(kick, (h.length > 100 ? 6 : 3.6) * Math.min(1, speed / 50));
  }
  return kick;
}

/**
 * One tick. input: { throttle -1..1, steer -1..1, brake 0..1 }; world: the sim's (its shore walls and piers), or null;
 * hulls: the near ships; ramps: { x, z, heading }; rocks(x, z, r): the island (island.mjs islandPush). events gets 'hit' (with speed), 'jump' and 'land'.
 */
export function stepBoat(boat, input, { world = null, hulls = [], ramps = [], rocks = null, top = BOAT.top, events = [] } = {}, dt = 1 / 60) {
  const b = { ...boat, t: boat.t + dt };
  let fx = Math.sin(b.heading), fz = -Math.cos(b.heading);
  let ahead = b.vx * fx + b.vz * fz, side = -b.vx * fz + b.vz * fx;
  const throttle = clamp(input.throttle || 0, -1, 1), brake = clamp(input.brake || 0, 0, 1), grip = b.air ? 0 : 1;
  b.steer += (clamp(input.steer || 0, -1, 1) - b.steer) * Math.min(1, dt * 7);

  // the water holds the hull back with the square of its speed; the engine reaches `top` against it
  let push = 0;
  if (throttle > 0) push += BOAT.thrust * throttle;
  else if (throttle < 0) push += ahead > .5 ? BOAT.brake * throttle : 6 * throttle * Math.max(0, 1 + ahead / BOAT.reverse);
  push -= BOAT.thrust * ahead * Math.abs(ahead) / (top * top) + (throttle > 0 ? 0 : .22 * ahead);
  ahead += push * dt * grip;
  if (brake && ahead > 0) ahead = Math.max(0, ahead - BOAT.brake * brake * dt * grip);

  // steering bites with speed; the bow comes round before the way does, so the boat slides wide
  const v = Math.abs(ahead), bite = Math.min(1, v / 7), fast = clamp((v - 12) / (BOAT.top - 12), 0, 1);
  const want = b.steer * (BOAT.turnSlow + (BOAT.turnFast - BOAT.turnSlow) * fast) * bite * (ahead < -.5 ? -1 : 1);
  b.yaw += (want - b.yaw) * Math.min(1, dt * (b.air ? .6 : 4.5));
  b.vx = fx * ahead - fz * side; b.vz = fz * ahead + fx * side;
  b.heading = turn(b.heading + b.yaw * dt);
  fx = Math.sin(b.heading); fz = -Math.cos(b.heading);
  ahead = b.vx * fx + b.vz * fz; side = -b.vx * fz + b.vz * fx;
  side *= Math.exp(-dt * BOAT.slide * grip);
  b.vx = fx * ahead - fz * side; b.vz = fz * ahead + fx * side;

  const x0 = b.x, z0 = b.z;
  b.x += b.vx * dt; b.z += b.vz * dt;
  const bounce = (nx, nz) => {
    const into = b.vx * nx + b.vz * nz;
    if (into >= 0) return;
    b.vx -= nx * into * 1.35; b.vz -= nz * into * 1.35;
    if (into < -3) { b.vx *= .82; b.vz *= .82; events.push({ type: 'hit', speed: -into }); }
  };
  for (const h of hulls) { const p = hullPush(h, b.x, b.z, BOAT.radius); if (p) { b.x += p.nx * p.push; b.z += p.nz * p.push; bounce(p.nx, p.nz); } }
  let deck = null;
  for (const r of ramps) {
    const h = b.y > RAMP.height + .3 ? null : rampHeight(r, b.x, b.z);
    if (h === null) continue;
    if (b.deck != null || h < RAMP.height * .35) { deck = h; continue; }
    const p = hullPush({ ...r, ...RAMP }, b.x, b.z, 0); // (from the side or the high end it is a wall)
    if (p) { b.x += p.nx * p.push; b.z += p.nz * p.push; bounce(p.nx, p.nz); }
  }
  const rock = rocks?.(b.x, b.z, BOAT.radius);
  if (rock) { b.x += rock.nx * rock.push; b.z += rock.nz * rock.push; bounce(rock.nx, rock.nz); }
  if (world) {
    const r = resolveCircleAll(world, b.x, b.z, BOAT.radius, [], [], x0, z0), dx = r.x - b.x, dz = r.z - b.z, d = Math.hypot(dx, dz);
    if (d > 1e-5) { b.x = r.x; b.z = r.z; bounce(dx / d, dz / d); }
  }

  b.speed = b.vx * fx + b.vz * fz;
  b.slide = -b.vx * fz + b.vz * fx;
  const off = boat.deck > RAMP.height * .5 && deck === null && !b.air; // (over the high end)
  const kick = b.air ? 0 : off ? Math.min(9.5, Math.abs(b.speed) * RAMP.height / RAMP.length) : wakeJump(hulls, x0, z0, b.x, b.z, Math.abs(b.speed));
  b.deck = b.air ? null : deck;
  if (kick) { b.vy = kick; b.air = true; events.push({ type: 'jump', speed: kick }); }
  // the hull climbs onto the water as it speeds up, and chatters over the chop
  const plane = clamp(b.speed / 26, 0, 1), chop = plane * (.07 * Math.sin(b.t * 9.1) + .05 * Math.sin(b.t * 14.7 + 1)), ride = .28 * plane * plane + chop;
  if (b.air) {
    b.vy -= BOAT.gravity * dt; b.y += b.vy * dt;
    if (b.y <= ride && b.vy < 0) { events.push({ type: 'land', speed: -b.vy }); b.air = false; b.y = ride; b.vy = 0; }
  } else if (deck !== null) b.y = Math.max(b.y - dt * 4, deck + .1);
  else b.y += (ride - b.y) * Math.min(1, dt * 9);
  const nose = b.air ? .03 + b.vy * .025 : deck !== null ? .16 : clamp(b.speed / 14, 0, 1) * (.11 - .07 * plane) + (push > 0 ? .02 : -.02) * plane + chop * .22;
  b.pitch += (nose - b.pitch) * Math.min(1, dt * 6);
  b.roll += (b.yaw * v * .008 - b.roll) * Math.min(1, dt * 6); // (+ leans to the right, into a right turn)
  return b;
}

// ---- the patrol boats ----
export const PATROL_BOAT = Object.freeze({ near: 58, far: 86, rush: 15, rushEvery: 11, rushFor: 4.5, reach: 15 });

/** Where the player has been: a patrol boat far behind follows that way, so the island is never between them. */
export function dropCrumb(crumbs, boat) {
  const last = crumbs.at(-1);
  if (!last || Math.hypot(boat.x - last.x, boat.z - last.z) > 25) { crumbs.push({ x: boat.x, z: boat.z }); if (crumbs.length > 80) crumbs.shift(); }
  return crumbs;
}

/**
 * Patrol boat i of n, one tick. It keeps a place beside or behind the player and, in turn with the others, rushes in.
 * A clean run stays ahead of them; a crash or a wide turn lets them close in.
 */
export function stepPatrol(p, i, n, player, { world, hulls, rocks, crumbs = [], others = [], t, dt = 1 / 60, events = [] }) {
  const d = Math.hypot(player.x - p.x, player.z - p.z), fx = Math.sin(player.heading), fz = -Math.cos(player.heading);
  let ax, az;
  if (d > 170 && crumbs.length > 1) {
    // (the last crumb within reach along the player's way)
    let k = 0, best = Infinity;
    crumbs.forEach((c, j) => { const e = (c.x - p.x) ** 2 + (c.z - p.z) ** 2; if (e < best) { best = e; k = j; } });
    const c = crumbs[Math.min(crumbs.length - 1, k + 3)]; ax = c.x; az = c.z;
  } else {
    const side = (i - (n - 1) / 2) * 13, back = 7 + 3 * i, lead = Math.min(1.2, d / 60);
    ax = player.x + player.vx * lead - fz * side - fx * back; az = player.z + player.vz * lead + fx * side - fz * back;
  }
  for (const o of others) { const ox = p.x - o.x, oz = p.z - o.z, od = Math.hypot(ox, oz); if (od < 16 && od > .01) { ax += ox / od * (16 - od) * 3; az += oz / od * (16 - od) * 3; } }
  const off = turn(Math.atan2(ax - p.x, -(az - p.z)) - p.heading);
  const cycle = PATROL_BOAT.rushEvery, rushing = ((t + i * cycle / n) % cycle) < PATROL_BOAT.rushFor;
  const top = clamp(PATROL_BOAT.near + (d - 60) * .13 + (rushing ? PATROL_BOAT.rush : 0), PATROL_BOAT.near - 3, PATROL_BOAT.far);
  // (beside the player it matches the player's speed, so it stays there and does not ram)
  const hold = d < 20 && p.speed > player.speed + 3;
  return stepBoat(p, { throttle: hold ? 0 : Math.abs(off) > 1.4 ? .45 : 1, steer: clamp(off * 2.4, -1, 1), brake: hold ? .3 : 0 }, { world, hulls, rocks, top, events }, dt);
}
