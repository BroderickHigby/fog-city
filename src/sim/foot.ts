// On foot: a walker (FootState in contract.ts) that turns with steer, jogs with throttle,
// sprints with Action.sprint (Shift) or the brake held, follows the terrain, and collides with buildings, cars,
// robots and people. Getting out of the car and back in is handled in step.ts with the
// helpers here (exitSpot, canEnterCar): never through a wall, and never into a building.
//
// Vertical (v3):
//  - The walker stands on the surface (surfaceHeight): the ground, or a roof within
//    ROOF_STEP_M of its feet, so from a hillside above a roof it walks onto the roof instead of
//    meeting an invisible wall, and a building blocks it only between its feet plus that step
//    and the top of its head (blocksBand).
//  - It follows the surface down while the drop over the tick stays within FOOT.maxGrade of
//    its travel (plus FOOT.dropTolerance); a steeper drop (a roof edge, a retaining wall, a
//    bluff) is walked off: it falls under gravity, keeps its horizontal speed with no control,
//    and lands when its feet reach the surface again.
//  - It cannot walk up ground that rises more than FOOT.maxGrade * FOOT.gradeReach within
//    FOOT.gradeReach ahead (a slope steeper than 1:1 that is taller than a metre); it slides
//    along such a bank instead. A short steep bank (a step) is climbed.
//  - Pushes out of buildings and bodies are capped at FOOT.maxPush a tick.
//  - Vehicle bodies (the boxes) are hard limits: nothing, not even a person overlapping the
//    walker, pushes it into one (keepOffVehicles). A step that would end in one is pushed out of
//    it in full, or, when that would put it in a building or across a wall, not taken.

import { Action, DT, type CarState, type FootState, type SimInput } from "./contract.ts";
import { approach, clamp, dcos, dsin, wrapAngle } from "./dmath.ts";
import { circleInBoxes, pushOutOfBoxes, resolveCircleAll, type Band, type Box, type Circle } from "./collide.ts";
import { CAR } from "./car.ts";
import { segmentCrossesWall } from "./boundary.ts";
import { ROOF_STEP_M, circleBlocked, meshGroundHeight, circleBlockedBand, segmentBlocked, surfaceHeight, type World } from "./world.ts";

export const FOOT = {
  /**
   * Default on-foot pace at full forward, m/s (v15): a brisk jog, as in GTA, not a stroll.
   * Partial stick throttle walks slower.
   */
  walk: 3.5,
  /** Sprinting speed (Action.sprint or the brake held), m/s (v15). */
  sprint: 8.0,
  /** Stepping backwards, m/s. */
  back: 1.4,
  /** m/s^2: a standing start reaches the jog in 0.35 s and the sprint in 0.8 s. */
  accel: 10,
  decel: 14,
  /** Turning rate at full steer, rad/s. */
  turnRate: 3.0,
  /** Turning is slower at a sprint, so a sprint carves a wide arc. */
  sprintTurnRate: 2.0,
  radius: 0.35,
  /** Uphill slows walking: speed / (1 + uphill * rise-per-metre). */
  uphill: 1.5,
  /** Gap between the car's side and the walker when getting out, metres. */
  exitGap: 0.45,
  /** Get back in when within this distance of the car's body, metres. */
  enterRange: 3.0,
  /** Above this speed (m/s) enterExit first brakes the car to a stop, then the player gets out. */
  exitSpeed: 2.5,
  /** Top of the head above the feet, metres: passes under a structure whose underside is higher. */
  height: 1.8,
  gravity: 9.81,
  jumpSpeed: 3.45,
  /** Steepest ground the walker walks up or down in control, rise per metre. */
  maxGrade: 1,
  /** How far ahead the walker looks for a bank too steep to climb, metres. */
  gradeReach: 1,
  /** Extra drop per tick still followed on foot (lattice corners, a kerb), metres. */
  dropTolerance: 0.02,
  /** Most the walker is pushed out of buildings and bodies in one tick, metres. */
  maxPush: 0.5,
} as const;

/** Sprinting: Action.sprint (Shift, held) or the brake (Space / LT) held, with forward. No stamina (design.md has none). */
export function wantsSprint(input: Readonly<SimInput>): boolean {
  return (input.brake > 0.5 || (input.actions & Action.sprint) !== 0) && input.throttle > 0.1;
}

export function makeFoot(x: number, y: number, z: number, heading: number): FootState {
  return { x, y, z, heading: wrapAngle(heading), speed: 0, sprint: false, vy: 0, grounded: true, dodge: null };
}

/** A grounded pedestrian may jump once and carries the current stride through the arc. */
export function jumpFoot(f: FootState): FootState {
  return f.grounded ? { ...f, grounded: false, vy: FOOT.jumpSpeed, dodge: null } : f;
}

/** The walker's band for building checks: feet plus the step onto a roof, to the top of the head. */
function bandAt(y: number): Band {
  return { bottom: y + ROOF_STEP_M, top: y + FOOT.height };
}

/** Optional authored support such as a sloping gangway or floating boarding platform. */
export type FootSupport = (x: number, z: number, referenceY: number) => number | null;

function footHeight(world: World, x: number, z: number, feet: number, support?: FootSupport): number {
  const terrain = surfaceHeight(world, x, z, feet);
  const deck = support?.(x, z, feet);
  return deck != null && deck <= feet + ROOF_STEP_M ? Math.max(terrain, deck) : terrain;
}

/** Is the ground within FOOT.gradeReach of (x, z) along (dx, dz) (a unit vector) too steep to walk up from feet height y? */
function tooSteep(world: World, x: number, z: number, y: number, dx: number, dz: number, support?: FootSupport, maxGrade: number = FOOT.maxGrade): boolean {
  const r = FOOT.gradeReach;
  // (A hair of tolerance: exactly 1:1 is climbable whatever the rounding.)
  return footHeight(world, x + dx * r, z + dz * r, y, support) - y > maxGrade * r + 1e-9;
}

/**
 * Vehicle bodies are hard limits for a walker: a resolved step `res` from (x0, z0) that ends in a
 * box (a person overlapping the walker pushed it there after the box pass, or the push budget
 * ran out) is pushed out of every box in full; when that would put it in a building that blocks
 * its band or across a wall, or it is wedged between two, the walker stays where it was, or (when
 * that was in a box too) takes whichever of the three is least deep in one. The dodge
 * (src/sim/dodge.ts) counts a walker inside a vehicle's body as a contact, so no shove of the
 * walker's own may ever take it deeper into one.
 */
export function keepOffVehicles(
  world: World,
  x0: number,
  z0: number,
  res: { x: number; z: number; hit: boolean },
  r: number,
  boxes: ReadonlyArray<Readonly<Box>>,
  band: Readonly<Band>,
): { x: number; z: number; hit: boolean } {
  if (boxes.length === 0 || !circleInBoxes(res.x, res.z, r, boxes)) return res;
  const q = pushOutOfBoxes(res.x, res.z, r, boxes);
  const reachable = !circleBlockedBand(world, q.x, q.z, r, band.bottom, band.top) && !segmentCrossesWall(world.walls, x0, z0, q.x, q.z);
  if (q.clear && reachable) return { x: q.x, z: q.z, hit: true };
  if (!circleInBoxes(x0, z0, r, boxes)) return { x: x0, z: z0, hit: true };
  let best = { x: x0, z: z0, hit: true };
  let least = boxDepth(x0, z0, r, boxes);
  for (const c of reachable ? [res, q] : [res]) {
    const d = boxDepth(c.x, c.z, r, boxes);
    if (d < least) {
      least = d;
      best = { x: c.x, z: c.z, hit: true };
    }
  }
  return best;
}

/** How deep a circle is in the deepest of the boxes (0 when in none). */
function boxDepth(x: number, z: number, r: number, boxes: ReadonlyArray<Readonly<Box>>): number {
  let worst = 0;
  for (const b of boxes) {
    const fx = dsin(b.heading);
    const fz = -dcos(b.heading);
    const ox = x - b.x;
    const oz = z - b.z;
    const l = ox * -fz + oz * fx;
    const f = ox * fx + oz * fz;
    const dl = (l < 0 ? -l : l) - b.hw;
    const df = (f < 0 ? -f : f) - b.hl;
    const d = dl <= 0 && df <= 0 ? Math.max(dl, df) : Math.sqrt(Math.max(0, dl) * Math.max(0, dl) + Math.max(0, df) * Math.max(0, df));
    if (r - d > worst) worst = r - d;
  }
  return worst;
}

export function stepFoot(
  world: World,
  f: Readonly<FootState>,
  input: Readonly<SimInput>,
  boxes: ReadonlyArray<Readonly<Box>>,
  circles: readonly Circle[],
  support?: FootSupport, maxGrade: number = FOOT.maxGrade,
): FootState {
  const band = bandAt(f.y);
  if (!f.grounded) {
    // Falling: no control. Horizontal speed carries on along the heading; gravity pulls down.
    const fx = dsin(f.heading);
    const fz = -dcos(f.heading);
    const res = keepOffVehicles(
      world,
      f.x,
      f.z,
      resolveCircleAll(world, f.x + fx * f.speed * DT, f.z + fz * f.speed * DT, FOOT.radius, boxes, circles, f.x, f.z, band, FOOT.maxPush),
      FOOT.radius,
      boxes,
      band,
    );
    const vyB = f.vy - FOOT.gravity * DT;
    const yB = f.y + vyB * DT;
    const s1 = footHeight(world, res.x, res.z, f.y, support);
    // What it achieved along the heading, never more than it had: a push is not a stride.
    const speed = clamp(((res.x - f.x) * fx + (res.z - f.z) * fz) / DT, f.speed < 0 ? f.speed : 0, f.speed > 0 ? f.speed : 0);
    // Authored decks let a jumping walker rise through support before descending onto it.
    if (yB <= s1 && (!support || vyB <= 0)) return { x: res.x, y: s1, z: res.z, heading: f.heading, speed, sprint: f.sprint, vy: 0, grounded: true, dodge: null };
    return { x: res.x, y: yB, z: res.z, heading: f.heading, speed, sprint: f.sprint, vy: vyB, grounded: false, dodge: null };
  }

  const sprint = wantsSprint(input);
  const heading = wrapAngle(f.heading + input.steer * (sprint ? FOOT.sprintTurnRate : FOOT.turnRate) * DT);
  const fx = dsin(heading);
  const fz = -dcos(heading);

  let target = input.throttle > 0 ? input.throttle * (sprint ? FOOT.sprint : FOOT.walk) : input.throttle * FOOT.back;
  if (target !== 0) {
    const ahead = footHeight(world, f.x + fx * 0.5, f.z + fz * 0.5, f.y, support);
    const behind = footHeight(world, f.x - fx * 0.5, f.z - fz * 0.5, f.y, support);
    const rise = ((ahead - behind) / 1.0) * (target > 0 ? 1 : -1);
    if (rise > 0) target /= 1 + FOOT.uphill * rise;
  }
  const speedingUp = (target < 0 ? -target : target) > (f.speed < 0 ? -f.speed : f.speed);
  const speed0 = approach(f.speed, target, (speedingUp ? FOOT.accel : FOOT.decel) * DT);

  // The intended step, kept off banks too steep to climb: slide along one, or stop.
  let dx = fx * speed0 * DT;
  let dz = fz * speed0 * DT;
  const len = Math.sqrt(dx * dx + dz * dz);
  if (len > 0 && tooSteep(world, f.x, f.z, f.y, dx / len, dz / len, support, maxGrade)) {
    // Drop the uphill part of the step (the surface gradient's direction).
    const e = 0.5;
    const gx = footHeight(world, f.x + e, f.z, f.y, support) - footHeight(world, f.x - e, f.z, f.y, support);
    const gz = footHeight(world, f.x, f.z + e, f.y, support) - footHeight(world, f.x, f.z - e, f.y, support);
    const g = Math.sqrt(gx * gx + gz * gz);
    const up = g > 0 ? (dx * gx + dz * gz) / g : 0;
    if (up > 0) {
      dx -= (up * gx) / g;
      dz -= (up * gz) / g;
    }
    const l2 = Math.sqrt(dx * dx + dz * dz);
    if (l2 <= 1e-9 || tooSteep(world, f.x, f.z, f.y, dx / l2, dz / l2, support, maxGrade)) {
      dx = 0;
      dz = 0;
    }
  }

  const res = keepOffVehicles(world, f.x, f.z, resolveCircleAll(world, f.x + dx, f.z + dz, FOOT.radius, boxes, circles, f.x, f.z, band, FOOT.maxPush), FOOT.radius, boxes, band);
  // Report the speed actually achieved along the heading (pressing into a wall reads as 0), never
  // more than the walker's own: being pushed out of a building or a car is not walking.
  const speed = clamp(((res.x - f.x) * fx + (res.z - f.z) * fz) / DT, speed0 < 0 ? speed0 : 0, speed0 > 0 ? speed0 : 0);
  const mx = res.x - f.x;
  const mz = res.z - f.z;
  const moved = Math.sqrt(mx * mx + mz * mz);
  const s1 = footHeight(world, res.x, res.z, f.y, support);
  if (s1 < f.y - (maxGrade * moved + FOOT.dropTolerance)) {
    // Walked off a drop: start falling from here.
    const vy0 = f.vy < 0 ? f.vy : 0;
    const vyB = vy0 - FOOT.gravity * DT;
    const yB = f.y + vyB * DT;
    if (yB > s1) return { x: res.x, y: yB, z: res.z, heading, speed, sprint, vy: vyB, grounded: false, dodge: null };
  }
  // On the surface: its rise along the walk, as a rate, limited to what walking can climb.
  const lim = (moved / DT) * maxGrade;
  const vy = clamp((s1 - f.y) / DT, -lim, lim);
  return { x: res.x, y: s1, z: res.z, heading, speed, sprint, vy: vy + 0, grounded: true, dodge: null };
}

/** Distance from a point to the car's body rectangle (0 inside). */
export function distanceToCar(c: Readonly<Pick<CarState, "x" | "z" | "heading">>, x: number, z: number): number {
  const fx = dsin(c.heading);
  const fz = -dcos(c.heading);
  const ox = x - c.x;
  const oz = z - c.z;
  const l = ox * -fz + oz * fx;
  const f = ox * fx + oz * fz;
  const dl = Math.max(0, (l < 0 ? -l : l) - CAR.halfWidth);
  const df = Math.max(0, (f < 0 ? -f : f) - CAR.halfLength);
  return Math.sqrt(dl * dl + df * df);
}

/** The point of the car's body rectangle closest to (x, z) (the point itself when inside). */
export function closestOnCar(c: Readonly<Pick<CarState, "x" | "z" | "heading">>, x: number, z: number): { x: number; z: number } {
  const fx = dsin(c.heading);
  const fz = -dcos(c.heading);
  const ox = x - c.x;
  const oz = z - c.z;
  const l = clamp(ox * -fz + oz * fx, -CAR.halfWidth, CAR.halfWidth);
  const f = clamp(ox * fx + oz * fz, -CAR.halfLength, CAR.halfLength);
  return { x: c.x + fx * f - fz * l, z: c.z + fz * f + fx * l };
}

/**
 * Can a walker at (x, z) get into the car? Within FOOT.enterRange of its body, with a clear
 * line (no building in between) to the nearest point of the body or to its centre: nobody
 * gets in through a wall. Supplying feetY selects height-aware boarding for waterfront decks.
 */
export function canEnterCar(world: World, c: Readonly<Pick<CarState, "x" | "z" | "heading"> & Partial<Pick<CarState, "y">>>, x: number, z: number, feetY?: number): boolean {
  if (distanceToCar(c, x, z) > FOOT.enterRange) return false;
  const p = closestOnCar(c, x, z);
  if (segmentCrossesWall(world.walls, x, z, c.x, c.z)) return false;
  // The shared simulation uses footprint-only entry for replay compatibility.
  // A waterfront walker supplies its elevation to distinguish stacked levels.
  const band = feetY === undefined ? undefined : bandAt(feetY);
  if (feetY !== undefined) {
    const carY = c.y ?? meshGroundHeight(world, c.x, c.z);
    if (Math.abs(carY - feetY) > FOOT.height * .65) return false;
  }
  return !segmentBlocked(world, x, z, p.x, p.z, band) || !segmentBlocked(world, x, z, c.x, c.z, band);
}

/**
 * Where a player steps out of a parked car: the driver's (left) side, else the right, behind,
 * in front. The first spot that is clear of buildings and obstacles (`boxes`: every vehicle body
 * a walker collides with, robotaxis' drawn ones included; `circles`: people, robots, walkers),
 * that the player can reach from the car without crossing a building, and that `avoid` (when
 * given: step.ts rejects a spot a vehicle can reach this tick, with the dodge's clearance) does
 * not reject, wins. When none qualifies the player stays in the car (null): nobody is ever placed
 * inside or beyond a wall, or inside or in the way of a vehicle.
 */
export function exitSpot(
  world: World,
  c: Readonly<CarState>,
  boxes: ReadonlyArray<Readonly<Box>>,
  circles: readonly Circle[],
  avoid: ((x: number, z: number) => boolean) | null = null,
  support?: FootSupport,
): FootState | null {
  const fx = dsin(c.heading);
  const fz = -dcos(c.heading);
  const rx = -fz;
  const rz = fx;
  const side = CAR.halfWidth + FOOT.exitGap + FOOT.radius;
  const end = CAR.halfLength + FOOT.exitGap + FOOT.radius;
  const spots: Array<[number, number]> = [
    [c.x - rx * side, c.z - rz * side],
    [c.x + rx * side, c.z + rz * side],
    [c.x - fx * end, c.z - fz * end],
    [c.x + fx * end, c.z + fz * end],
  ];
  for (const [x, z] of spots) {
    const height = footHeight(world, x, z, c.y, support);
    if (support && Math.abs(c.y - height) > FOOT.height * .65) continue;
    // Shared replay worlds use the full building footprint. The waterfront supplies its walkable decks.
    const band = support ? bandAt(height) : undefined;
    if (band ? circleBlockedBand(world, x, z, FOOT.radius, band.bottom, band.top) : circleBlocked(world, x, z, FOOT.radius)) continue;
    if (segmentBlocked(world, c.x, c.z, x, z, band)) continue;
    if (segmentCrossesWall(world.walls, c.x, c.z, x, z)) continue;
    const res = resolveCircleAll(world, x, z, FOOT.radius, boxes, circles, x, z, band);
    if (res.hit) continue;
    if (avoid && avoid(x, z)) continue;
    return makeFoot(x, height, z, c.heading);
  }
  return null;
}
