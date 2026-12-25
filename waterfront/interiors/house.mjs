// A building the player can walk into, from one description in its own plan: where the rooms, doors, steps and
// solid things are. Pure numbers (Node runs it in the tests). README.md says what to give and what you get.
import { meshGroundHeight, nearbyBuildings, pointInPolygon, ROOF_STEP_M } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { createShopDoors } from '../pier39/shop-entrance.mjs';

export const rect = (u0, v0, u1, v1) => [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
export const box = (u, v, hu, hv = hu) => rect(u - hu, v - hv, u + hu, v + hv);
/** A rectangle with its corners cut by `k`. */
export const octagon = (u, v, hu, hv, k) => [[-hu + k, -hv], [-hu, -hv + k], [-hu, hv - k], [-hu + k, hv], [hu - k, hv], [hu, hv - k], [hu, -hv + k], [hu - k, -hv]].map(([a, b]) => [u + a, v + b]);
export const ellipse = (u, v, ru, rv, n = 24) => Array.from({ length: n }, (_, i) => [u + ru * Math.cos((i / n) * Math.PI * 2), v + rv * Math.sin((i / n) * Math.PI * 2)]);

const WALL = .11; // half its thickness, m
const OPEN = 1; // a door leaf turned further than this lets a walker by, rad

/** The parts of the rooms' outlines that no other room and no door opens: [[u0, v0, u1, v1], ...] */
export function outerWalls(rooms, doors) {
  const out = [], rings = Object.entries(rooms);
  for (const [name, ring] of rings) {
    const others = rings.filter(([n]) => n !== name).map(([, r]) => r);
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length], ex = bx - ax, ez = bz - az, long = Math.hypot(ex, ez), cuts = [0, 1];
      for (const r of others) r.forEach(([px, pz], j) => {
        const [qx, qz] = r[(j + 1) % r.length], fx = qx - px, fz = qz - pz, d = ex * fz - ez * fx;
        if (Math.abs(d) < 1e-9) return;
        const t = ((px - ax) * fz - (pz - az) * fx) / d, w = ((px - ax) * ez - (pz - az) * ex) / d;
        if (t > 0 && t < 1 && w >= 0 && w <= 1) cuts.push(t);
      });
      const gaps = doors.flatMap(({ at: [x, z], half }) => {
        const t = ((x - ax) * ex + (z - az) * ez) / long, off = Math.abs((x - ax) * ez - (z - az) * ex) / long;
        return off < .05 && t > 0 && t < long ? [[(t - half) / long, (t + half) / long]] : [];
      });
      for (const [a, b] of gaps) cuts.push(a, b);
      cuts.sort((m, n) => m - n);
      for (let k = 1; k < cuts.length; k++) {
        const a = Math.max(0, cuts[k - 1]), b = Math.min(1, cuts[k]), m = (a + b) / 2;
        if (b - a < 1e-6 || gaps.some(([p, q]) => m > p && m < q)) continue;
        if (others.some((r) => pointInPolygon(ax + ex * m, az + ez * m, r))) continue;
        out.push([ax + ex * a, az + ez * a, ax + ex * b, az + ez * b]);
      }
    });
  }
  return out;
}

export function createHouse(h) {
  const { stairs = [], spirals = [], levels = [] } = h, decks = [...(h.decks ?? []), ...levels.flatMap((l) => l.decks.map((ring) => ({ ring, floor: l.floor, thick: l.thick })))];
  const a = (h.heading * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), { rooms, doors, plan, at } = h, { floor } = plan;
  /** Model frame (+x, +z of the landmark's glTF) to world [x, z], and back. */
  const toWorld = (u, v) => [at.x + u * c - v * s, at.z + u * s + v * c];
  const toPlan = (x, z) => { const dx = x - at.x, dz = z - at.z; return [dx * c + dz * s, dz * c - dx * s]; };
  const near = (x, z, more = 0) => Math.abs(x - at.x) < h.reach + more && Math.abs(z - at.z) < h.reach + more;
  const inRoom = (ring, u, v) => pointInPolygon(u, v, ring);
  const within = (all, u, v) => Object.values(all).some((ring) => inRoom(ring, u, v));
  const inside = (u, v) => within(rooms, u, v);
  /** In a room of the floor that feet at `height` stand on? (`inside` asks the ground floor only.) */
  const insideAt = (u, v, height) => {
    const level = levels.findLast((l) => height > l.floor - 1);
    return within(level?.rooms ?? rooms, u, v) || (level === levels[0] && inside(u, v));
  };
  /** [along the door, metres out of it] */
  const byDoor = ({ at: [x, z], out: [nx, nz] }, u, v) => [(u - x) * -nz + (v - z) * nx, (u - x) * nx + (v - z) * nz];
  const fromDoor = ({ at: [x, z], out: [nx, nz] }, along, out) => [x + along * -nz + out * nx, z + along * nx + out * nz];
  const inDoorway = (d, u, v, more = 0) => { const [along, out] = byDoor(d, u, v); return Math.abs(along) <= d.half + .1 + more && out >= -.5 - more && out <= .3 + more; };

  /** Height of the flight of stairs at a plan point, or null beside it. */
  function onStairs({ from: [u0, v0, h0], to: [u1, v1, h1], half }, u, v) {
    const long = Math.hypot(u1 - u0, v1 - v0), t = ((u - u0) * (u1 - u0) + (v - v0) * (v1 - v0)) / long, off = Math.abs((u - u0) * (v1 - v0) - (v - v0) * (u1 - u0)) / long;
    return off > half || t < 0 || t > long ? null : h0 + ((h1 - h0) * t) / long;
  }
  /** Heights of a round ramp at a plan point, one a turn. */
  function onSpiral({ at: [a, b], r0, r1, start, sweep, from, to }, u, v) {
    const r = Math.hypot(u - a, v - b), turn = 2 * Math.PI, out = [];
    if (r < r0 || r > r1) return out;
    for (let t = (((Math.atan2(v - b, u - a) - start) % turn) + turn) % turn; t <= sweep; t += turn) out.push(from + ((to - from) * t) / sweep);
    return out;
  }
  /** Floor height over the model's zero at a plan point, or null outside. `feet` (same zero): the highest floor a step from them, so a gallery can lie over a lobby. */
  function floorAt(u, v, feet = floor) {
    let best = groundFloor(u, v);
    const reach = feet + ROOF_STEP_M, take = (y) => { if (y !== null && y <= reach && (best === null || y > best)) best = y; };
    for (const flight of stairs) take(onStairs(flight, u, v));
    for (const way of spirals) for (const y of onSpiral(way, u, v)) take(y);
    for (const deck of decks) if (deck.floor <= reach && inRoom(deck.ring, u, v)) take(deck.floor);
    return best;
  }
  function groundFloor(u, v) {
    if (inside(u, v) || doors.some((d) => inDoorway(d, u, v))) return floor;
    for (const d of doors) {
      const [along, out] = byDoor(d, u, v);
      if (Math.abs(along) > (d.stepsHalf ?? 0) || out < -.1) continue;
      for (const [end, height] of d.steps ?? []) if (out <= end) return height;
    }
    return null;
  }
  const baseOf = (world) => h.ground ?? meshGroundHeight(world, at.x, at.z);
  /** (x, y, z) => is a walker with feet at y in the house? */
  const holds = (world) => (x, y, z) => near(x, z) && insideAt(...toPlan(x, z), y - baseOf(world));
  /** (x, z, feet) => the height of the floor or step there, or null. */
  function floorOf(world) {
    let base = null;
    return (x, z, feet) => {
      if (!near(x, z)) return null;
      base ??= baseOf(world);
      const height = floorAt(...toPlan(x, z), feet === undefined ? undefined : feet - base);
      return height === null ? null : base + height;
    };
  }

  /** The walker's world with the house open: walls, door heads and solid things in place of the closed record. The cars' world keeps the record. */
  function footWorld(world) {
    const [house, ...more] = nearbyBuildings(world, at.x, at.z, h.reach).filter((b) => h.records.includes(b.id));
    if (!house) return world;
    const base = baseOf(world);
    const part = (id, ring, top, under, bottom = -3) => ({ id: `${h.id}-${id}`, baseY: base + bottom, topY: base + top, footprint: ring.map(([u, v]) => toWorld(u, v)), ...(under === undefined ? {} : { underY: base + under }) });
    const walls = (name, all, gaps, top, under) => outerWalls(all, gaps).map(([ax, az, bx, bz], i) => {
      const l = Math.hypot(bx - ax, bz - az), ex = (bx - ax) / l, ez = (bz - az) / l, nx = ez * WALL, nz = -ex * WALL;
      return part(name + i, [[ax - ex * .1 + nx, az - ez * .1 + nz], [bx + ex * .1 + nx, bz + ez * .1 + nz], [bx + ex * .1 - nx, bz + ez * .1 - nz], [ax - ex * .1 - nx, az - ez * .1 - nz]], top, under);
    });
    const parts = walls('wall-', rooms, doors, h.wallTop);
    levels.forEach((l, i) => parts.push(...walls(`level-${i}-wall-`, l.rooms, [], l.wallTop, l.floor - .3)));
    doors.forEach((d, i) => parts.push(part('door-head-' + i, [[-d.half, .12], [d.half, .12], [d.half, -.12], [-d.half, -.12]].map(([k, o]) => fromDoor(d, k, o)), h.wallTop, floor + d.height)));
    for (const { id, ring, top, under, bottom } of h.solids) parts.push(part(id, ring, top, under, bottom));
    decks.forEach((deck, i) => parts.push(part('deck-' + i, deck.ring, deck.floor, deck.floor - (deck.thick ?? .3))));
    let open = replaceFootBuilding(world, house, parts);
    for (const b of more) open = replaceFootBuilding(open, b, []);
    const here = floorOf(world);
    return { ...open, houseFloor: (x, z, feet) => here(x, z, feet) ?? world.houseFloor?.(x, z, feet) ?? null, walkableGround: (x, z, feet) => here(x, z, feet) ?? world.walkableGround?.(x, z, feet) };
  }

  /** Two leaves a door swing in for a walker and shut behind them; `setAngle(door, angle)` turns the drawn ones. */
  function createDoors(setAngle) {
    const angles = doors.map(() => 0); // (a leaf that stands open is no wall: it held a player in the corner behind it)
    const all = doors.map((d, k) => createShopDoors((_, angle) => setAngle(k, angles[k] = angle), { centres: [0], leaf: d.half, swing: 1, near,
      local: (x, z) => { const [along, out] = byDoor(d, ...toPlan(x, z)); return [along, -out]; },
      point: (along, depth) => toWorld(...fromDoor(d, along, -depth)) }));
    return { step: (dt, people) => { for (const d of all) d.step(dt, people); }, nearby: (point) => (near(point.x, point.z) ? all.flatMap((d, k) => (angles[k] > OPEN ? [] : d.nearby(point))) : []) };
  }

  return { ...h, toWorld, toPlan, near, inRoom, inside, insideAt, holds, inDoorway, floorAt, floor: floorOf, footWorld, createDoors,
    outside: (d, out) => toWorld(...fromDoor(d, 0, out)) };
}
