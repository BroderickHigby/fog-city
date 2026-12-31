// Nobody walks through anybody, nor through a car. Each street's people keep their own paths
// (crowd.mjs, neighborhood-walks.mjs, the visitors of the parks and the shops), and each looks
// only at its own kind, so two of them could share a spot on a sidewalk, and someone stepping off
// the curb could stand inside a passing car. This last pass, once a tick after everyone has moved,
// takes the overlap out: two people too close step apart (a walker around someone standing still;
// two walkers head-on each step to their own right), and a person inside a car's outline steps out
// of it. The cab the player drives is not one of the cars here: people never hold it up, they step
// aside, leap or go over the hood (tumble.mjs), and that is drawn on purpose.
// Pure and deterministic: no clock, no Math.random.

/** Closest two people's centres come (m): shoulder to shoulder, not through each other. */
export const PERSON_GAP = 0.5;
/** Room (m) from a person's centre to a car's outline. */
export const CAR_ROOM = 0.3;
/** Most a person is moved apart from others in one tick (m), all their pairs together: an overlap is
 * taken out over several ticks, at up to 1.8 m/s at 60 ticks a second, never in one jump. (#815: at
 * 0.35 m in one tick, people twitched sideways by a third of a metre without a step.) */
export const MOST = 0.03;
/** Centres closer than this (m) are shoulders inside shoulders: that much is taken out faster, up to
 * MOST_INSIDE a tick, so a walker never stays inside someone while the rest of the gap opens slowly. */
export const INSIDE = .36, MOST_INSIDE = .07;
/** Most a person who cannot be shifted (see keepApart's kept) is moved in a tick (m). */
const WHOLE = .35;
/** Most a person is moved out of a car in one tick (m): across a whole car's half width and some. */
const CAR_MOST = 1.5;
/** Below this speed (m/s) a person is standing (talking, queueing, at a stall): the walker goes round them. */
const STILL = 0.12;

const speedOf = (p) => Math.abs(p.groundSpeed ?? p.v ?? p.speed ?? 0);
/** People this pass leaves alone: knocked over or leaping (tumble.mjs), aboard, or not drawn. */
export function skip(p) {
  return !p || p.visible === false || p.onFare || p.fall || p.dodge?.leap || p.seated || p.aboard || p.robot;
}
const levelApart = (a, b) => Number.isFinite(a.y) && Number.isFinite(b.y) && Math.abs(a.y - b.y) > 1.5;

/** Highest step (m) a nudge may carry someone up or down: a curb, not a wall or a ledge. */
const STEP = .45;
let floorAt = null, used = null, shiftBy = null, keptBy = null;
function move(p, dx, dz, blocked, most = MOST, cap = MOST) {
  let d = Math.hypot(dx, dz);
  if (d < 1e-6) return false;
  // Out of a car is not spread out (a car may be driving into them); apart from people is, from a
  // budget per person per tick shared by all their pairs.
  // Someone whose owner puts them back on their own spot every tick and who cannot be shifted gets the
  // whole push each tick (it is worked out again every tick, so it moves with them, not in a jump).
  const budget = used && most === MOST && (!keptBy || keptBy(p));
  if (used && most === MOST && !budget) most = WHOLE;
  if (budget) most = Math.max(0, cap - (used.get(p) ?? 0));
  if (most < 1e-6) return false;
  if (d > most) { dx *= most / d; dz *= most / d; d = most; }
  const x = p.x + dx, z = p.z + dz;
  if (blocked(x, z)) return false;
  // Someone who carries their own height (y) keeps their feet on the ground they are moved onto:
  // off a curb onto the road, or up onto it, never sunk into the pavement or floating above it.
  if (floorAt && Number.isFinite(p.y)) {
    const from = floorAt(p.x, p.z, p), to = floorAt(x, z, p);
    if (Number.isFinite(from) && Number.isFinite(to)) {
      if (Math.abs(to - from) > STEP) return false;
      p.y += to - from;
    }
  }
  // (an owner that sets x and z from its own state each tick takes the move into that state: shift)
  if (!shiftBy?.(p, dx, dz)) { p.x = x; p.z = z; }
  if (budget) used.set(p, (used.get(p) ?? 0) + d);
  return true;
}

/** Where (dx, dz) from a car's centre is, across and along it (heading: forward is (sin, -cos)). */
const inBox = (box, dx, dz) => {
  const s = Math.sin(box.heading), c = Math.cos(box.heading);
  return { across: dx * c + dz * s, along: dx * s - dz * c, s, c };
};

/** The step (dx, dz) that takes a person at (x, z) out of a car (a box {x,z,heading,hl,hw} or a circle {x,z,r}), or null. */
export function outOfCar(body, x, z, room = CAR_ROOM) {
  const dx = x - body.x, dz = z - body.z;
  if (Number.isFinite(body.r) && !Number.isFinite(body.hl)) {
    const d = Math.hypot(dx, dz), need = body.r + room;
    if (d >= need) return null;
    // (dead centre: out to the side of the box's own heading, else +x)
    const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
    return { dx: nx * (need - d), dz: nz * (need - d) };
  }
  const { across, along, s, c } = inBox(body, dx, dz);
  const outA = body.hw + room - Math.abs(across), outL = body.hl + room - Math.abs(along);
  if (outA <= 0 || outL <= 0) return null;
  // Out by the shorter way: off the side, or past the bumper.
  if (outA <= outL) {
    const k = (across >= 0 ? 1 : -1) * outA;
    return { dx: k * c, dz: k * s };
  }
  const k = (along >= 0 ? 1 : -1) * outL;
  return { dx: k * s, dz: -k * c };
}

/**
 * One tick's pass. `people`: the person objects as drawn (x, z, and v or groundSpeed; optional y,
 * heading). `cars(x, z)`: the cars near a spot, boxes {x,z,heading,hl,hw,y?} or circles {x,z,r,y?}.
 * `blocked(x, z)`: true where nobody can stand (a building, the bay). `floor(x, z, person)`: the
 * walking surface's height there (curbs included), so that someone with a y keeps their feet on it.
 * `shift(person, dx, dz)`: moves someone whose owner sets x and z from its own state every tick, and
 * returns true; false leaves the move to x and z. `kept(person)`: true when a move written to that person
 * stays to the next tick (shift takes them, or nobody resets x and z); only those are moved a little at a
 * time, the others get the whole push again every tick, as before (default: everyone is kept).
 * Moves people in place.
 * Returns how many were moved.
 */
export function keepApart(people, { cars = () => [], blocked = () => false, floor = null, shift = null, kept = null, gap = PERSON_GAP } = {}) {
  let moved = 0;
  floorAt = floor; used = new Map(); shiftBy = shift; keptBy = kept;
  const live = people.filter((p) => !skip(p) && Number.isFinite(p.x) && Number.isFinite(p.z));
  // People apart: a grid of 1 m cells, each pair once.
  const cells = new Map(), key = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);
  for (const p of live) {
    const k = key(Math.floor(p.x), Math.floor(p.z));
    let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(p);
  }
  const done = new Set();
  for (const a of live) {
    const cx = Math.floor(a.x), cz = Math.floor(a.z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = cells.get(key(cx + i, cz + j));
      if (c) for (const b of c) {
        if (b === a || done.has(b) || levelApart(a, b)) continue;
        let dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= gap) continue;
        const va = speedOf(a), vb = speedOf(b);
        // Who steps: a walker round someone standing; two walkers or two standers share it.
        let share = va < STILL && vb >= STILL ? 1 : vb < STILL && va >= STILL ? 0 : .5;
        let nx = d > 1e-6 ? dx / d : 0, nz = d > 1e-6 ? dz / d : 0;
        // Two walkers meeting head-on or nearly (or one dead on top of the other) step to the side, each to
        // their own right, rather than pushing back along their way.
        const ha = Number.isFinite(a.heading) ? a.heading : null;
        let push = gap - d;
        if (ha !== null && va >= STILL) {
          const fx = Math.sin(ha), fz = -Math.cos(ha);
          // (.3, not straight ahead only: the sidestep now takes a few ticks, and by the second the other
          // is a little to the side; it is still a sidestep, not a push back along the way.)
          if (d < 1e-6 || nx * fx + nz * fz > .3) {
            // (forward (sin, -cos) → right (cos, sin)). a moves by -n and b by +n: a steps right of b,
            // unless b is already a little to a's right, then a keeps left of b.
            const rx = Math.cos(ha), rz = Math.sin(ha);
            const bRight = d > 1e-6 && nx * rx + nz * rz > .05;
            nx = bRight ? rx : -rx; nz = bRight ? rz : -rz;
            // Sideways far enough that, still one ahead of the other, they are a gap apart.
            const ahead = dx * fx + dz * fz, aside = dx * nx + dz * nz;
            push = Math.max(0, Math.sqrt(Math.max(0, gap * gap - ahead * ahead)) - aside);
          }
        }
        if (d < 1e-6 && ha === null) { nx = 1; nz = 0; }
        // a goes -n, b goes +n; whoever cannot (a wall) leaves it to the other.
        const cap = d < INSIDE ? MOST_INSIDE : MOST;
        const am = share < 1 ? move(a, -nx * push * (1 - share), -nz * push * (1 - share), blocked, MOST, cap) : false;
        const bm = share > 0 ? move(b, nx * push * share, nz * push * share, blocked, MOST, cap) : false;
        if (share < 1 && !am && share > 0) move(b, nx * push * (1 - share), nz * push * (1 - share), blocked, MOST, cap);
        if (share > 0 && !bm && share < 1) move(a, -nx * push * share, -nz * push * share, blocked, MOST, cap);
        if (am || bm) moved++;
      }
    }
    done.add(a);
  }
  // Out of the cars.
  for (const p of live) {
    for (const body of cars(p.x, p.z)) {
      if (levelApart(p, body)) continue;
      const out = outOfCar(body, p.x, p.z);
      if (out && move(p, out.dx, out.dz, blocked, CAR_MOST)) moved++;
    }
  }
  floorAt = null; used = null; shiftBy = null; keptBy = null;
  return moved;
}
